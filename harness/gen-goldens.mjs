/**
 * Generador de dorados de Zen-Blood (lado oráculo).
 *
 * Ejecuta el TypeScript REAL del Zen publicado (nunca una relectura)
 * sobre un corpus de casos y emite las salidas esperadas como JSON.
 * Receta de transpilación: la misma que la suite T5 del propio Zen
 * (tests/store/zen-store.test.js) y que el generador del piloto
 * Blood+Wasm: el `tsc` del propio oráculo, CommonJS/ES2020, emit-only.
 *
 * Uso:
 *   node gen-goldens.mjs <cases.json> <goldens-out.json>
 *
 * El fichero de casos declara: fn, source (ruta en el oráculo),
 * export (nombre exportado) y cases[] con {in} (un argumento) —
 * las piezas con más argumentos/storage/reloj añadirán su adaptador
 * en su PR, siguiendo el patrón del piloto (MockStorage + reloj
 * congelado V_NOW) que este script ya deja preparado abajo.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const ORACLE = process.env.ZEN_ORACLE || path.resolve(process.env.HOME, 'workspace/Zen-refresh');
const ORACLE_SHA = process.env.ZEN_ORACLE_SHA || '57bf2eb326ded2da858ba54022daef3810ab7730';

const require = createRequire(import.meta.url);
const tscBin = path.join(ORACLE, 'node_modules', '.bin', 'tsc');

function transpileToCjs(sourceFile) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-tsc-'));
  const inFile = path.join(dir, path.basename(sourceFile));
  fs.writeFileSync(inFile, fs.readFileSync(sourceFile, 'utf8'));
  execFileSync(tscBin, [inFile, '--module', 'commonjs', '--target', 'es2020',
    '--esModuleInterop', '--skipLibCheck', '--noCheck', '--ignoreConfig',
    '--outDir', dir], { stdio: 'pipe' });
  return path.join(dir, path.basename(sourceFile).replace(/\.ts$/, '.js'));
}

// Almacén en memoria con la misma forma que el del piloto: las piezas
// con persistencia lo instalan como globalThis.localStorage.
class MockStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
  clear() { this.map.clear(); }
  get length() { return this.map.size; }
  key(i) { return [...this.map.keys()][i] ?? null; }
}
globalThis.localStorage = new MockStorage();

const [casesPath, outPath] = process.argv.slice(2);
if (!casesPath || !outPath) {
  console.error('uso: node gen-goldens.mjs <cases.json> <goldens-out.json>');
  process.exit(2);
}
const spec = JSON.parse(fs.readFileSync(casesPath, 'utf8'));
const mod = require(transpileToCjs(path.join(ORACLE, spec.source)));
const fn = mod[spec.export];
if (typeof fn !== 'function') {
  console.error(`el oráculo no exporta ${spec.export} desde ${spec.source}`);
  process.exit(1);
}

const goldens = {
  fn: spec.fn,
  source: spec.source,
  oracle: 'marodriguezd/Zen',
  oracle_sha: ORACLE_SHA,
  generated_by: 'seed/harness/gen-goldens.mjs (TS real del oráculo, tsc del propio oráculo)',
  cases: spec.cases.map((c) => ({ in: c.in, out: fn(c.in) })),
};
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
console.log(`${spec.fn}: ${goldens.cases.length} dorados -> ${outPath}`);
