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
 *
 * Modo "json" (campo "mode": "json" en el fichero de casos): la
 * pieza bajo paridad no es una función del oráculo sino la
 * semántica JSON de su runtime (Node/V8: JSON.parse y
 * JSON.stringify reales, ejecutados aquí mismo). El fichero de
 * casos trae cuatro grupos de textos JSON: roundtrip[], deep_eq[]
 * (pares {a, b}), strip[] e invalid[]; los dorados guardan, por
 * caso, la forma canónica y la forma plana definidas abajo.
 *
 * FORMA CANÓNICA de un valor JSON (definición de esta casa):
 * - objetos: claves ordenadas lexicográficamente por unidades de
 *   código UTF-16 (el orden de Array.prototype.sort aplicado a las
 *   claves), sin espacios, "clave":valor unidos por comas; si el
 *   texto repite una clave, JSON.parse conserva la última y la
 *   forma canónica también;
 * - arrays: orden conservado, sin espacios;
 * - cadenas: JSON.stringify de la cadena;
 * - números: JSON.stringify del número (semántica ECMAScript de
 *   Number::toString: -0 -> "0", enteros con |n| < 1e21 sin
 *   exponente, 1e21 -> "1e+21", 1e-7 -> "1e-7", y el infinito que
 *   produce un literal como 1e999 -> "null");
 * - true, false y null: los literales.
 * FORMA PLANA: JSON.stringify del valor analizado (claves en el
 * orden en que JSON.parse las conserva, números igual que arriba).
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

// ---------------------------------------------------------------------
// Modo "json": los dorados salen de JSON.parse / JSON.stringify
// reales de Node (ver la definición de forma canónica en la cabecera).
// ---------------------------------------------------------------------
if (spec.mode === 'json') {
  const VOLATILE = new Set(['unlockedAt', 'exportedAt']);
  function canonical(v) {
    if (v === null) return 'null';
    if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
    switch (typeof v) {
      case 'number':
      case 'boolean':
        return JSON.stringify(v);
      case 'string':
        return JSON.stringify(v);
      case 'object': {
        const keys = Object.keys(v).sort();
        return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
      }
      default:
        throw new Error(`valor no JSON: ${typeof v}`);
    }
  }
  function stripVolatile(v) {
    if (Array.isArray(v)) return v.map(stripVolatile);
    if (v !== null && typeof v === 'object') {
      const out = {};
      for (const k of Object.keys(v)) {
        if (!VOLATILE.has(k)) out[k] = stripVolatile(v[k]);
      }
      return out;
    }
    return v;
  }
  function mustParse(text, where) {
    try {
      return JSON.parse(text);
    } catch (e) {
      console.error(`el caso ${where} no analiza en el oráculo: ${e.message}`);
      process.exit(1);
    }
  }
  const goldens = {
    fn: spec.fn,
    mode: 'json',
    oracle: 'marodriguezd/Zen (runtime: Node/V8, JSON.parse/JSON.stringify reales)',
    oracle_sha: ORACLE_SHA,
    generated_by: 'harness/gen-goldens.mjs (modo json: JSON real de Node)',
    canonical_form: 'objetos con claves ordenadas (UTF-16), sin espacios; números como JSON.stringify',
    roundtrip: (spec.roundtrip || []).map((text, i) => {
      const v = mustParse(text, `roundtrip[${i}]`);
      return { in: text, canon: canonical(v), flat: JSON.stringify(v) };
    }),
    deep_eq: (spec.deep_eq || []).map((pair, i) => {
      const a = mustParse(pair.a, `deep_eq[${i}].a`);
      const b = mustParse(pair.b, `deep_eq[${i}].b`);
      return { a: pair.a, b: pair.b, eq: canonical(a) === canonical(b) };
    }),
    strip: (spec.strip || []).map((text, i) => {
      const v = mustParse(text, `strip[${i}]`);
      return { in: text, canon: canonical(stripVolatile(v)) };
    }),
    invalid: (spec.invalid || []).map((text) => {
      let valid = true;
      try {
        JSON.parse(text);
      } catch {
        valid = false;
      }
      if (valid) {
        console.error(`el caso invalid ${JSON.stringify(text)} sí analiza en el oráculo`);
        process.exit(1);
      }
      return { in: text };
    }),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  console.log(
    `json: ${goldens.roundtrip.length} roundtrip, ${goldens.deep_eq.length} deep_eq, ` +
      `${goldens.strip.length} strip, ${goldens.invalid.length} invalid -> ${outPath}`,
  );
  process.exit(0);
}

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
