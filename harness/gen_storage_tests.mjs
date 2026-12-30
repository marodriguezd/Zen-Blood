/**
 * Generador de tests Blood desde los dorados de almacenamiento
 * (lado Blood).
 *
 * Convierte harness/goldens/storage.json (salida del modo
 * "storage" de gen-goldens.mjs) en src/storage_tests.blood: un
 * test por escenario, que siembra el backend (MemStore, o un
 * FailStore con las listas de fallo del dorado), reproduce la
 * secuencia de operaciones afirmando el resultado de cada una
 * contra el dorado y cierra afirmando el estado final ordenado.
 *
 * En los escenarios facade la siembra entra directa en el
 * MemStore interior, antes de envolverlo en el FailStore: es el
 * espejo de sembrar el mapa del MockStorage del oráculo sin
 * pasar por sus fallos inyectados.
 *
 * Los valores de getJson/setJson llegan al dorado como texto
 * JSON (fallbackText / valueText): aquí se analizan con el
 * JSON.parse real y se emiten como expresiones Json de Blood en
 * el orden de claves de JS. Un número no finito (el 1e999 del
 * corpus) se emite como Json.Num(pos_inf()/neg_inf()), con los
 * ayudantes generados solo si hacen falta.
 *
 * Uso:
 *   node gen_storage_tests.mjs <goldens.json> <out_tests.blood>
 */
import fs from 'node:fs';

const [goldensPath, outPath] = process.argv.slice(2);
if (!goldensPath || !outPath) {
  console.error('uso: node gen_storage_tests.mjs <goldens.json> <out.blood>');
  process.exit(2);
}
const g = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
if (g.mode !== 'storage') {
  console.error(`se esperaban dorados en modo storage, llegó modo ${g.mode}`);
  process.exit(1);
}

// Escape para un literal de cadena de Blood (el mismo de
// gen_json_tests.mjs: comillas, barra y los controles con letra).
const esc = (s) =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
const lit = (s) => `"${esc(s)}"`;
const nn = (i) => String(i + 1).padStart(2, '0');

// Literales f64: la forma más corta de JS, con el exponente
// expandido a dígitos completos y ".0" en los enteros (la regla
// de gen_streak_tests.mjs desde L-03).
const fmtNum = (x) => {
  let s = JSON.stringify(x);
  if (s.includes('e') || s.includes('E')) {
    const [mant, expStr] = s.split(/[eE]/);
    const exp = parseInt(expStr, 10);
    const neg = mant.startsWith('-');
    const mantAbs = neg ? mant.slice(1) : mant;
    const digits = mantAbs.replace('.', '');
    const point = mantAbs.split('.')[0].length + exp;
    let out;
    if (point <= 0) out = `0.${'0'.repeat(-point)}${digits}`;
    else if (point >= digits.length) out = digits + '0'.repeat(point - digits.length);
    else out = `${digits.slice(0, point)}.${digits.slice(point)}`;
    s = (neg ? '-' : '') + out;
  }
  return /^-?\d+$/.test(s) ? `${s}.0` : s;
};

let needsInf = false;
let needsNegInf = false;

// Un valor JS (del JSON.parse de un *Text del dorado) como
// expresión Json de Blood, con las claves en el orden de JS.
function jsonExpr(v) {
  if (v === null) return 'Json.Null';
  if (typeof v === 'boolean') return `Json.Bool(${v})`;
  if (typeof v === 'number') {
    if (Number.isFinite(v)) return `Json.Num(${fmtNum(v)})`;
    if (v > 0) {
      needsInf = true;
      return 'Json.Num(pos_inf())';
    }
    needsNegInf = true;
    return 'Json.Num(neg_inf())';
  }
  if (typeof v === 'string') return `Json.Str(${lit(v)})`;
  if (Array.isArray(v)) return `Json.Arr([${v.map(jsonExpr).join(', ')}])`;
  const fields = Object.keys(v).map(
    (k) => `JsonField { key: ${lit(k)}, value: ${jsonExpr(v[k])} }`,
  );
  return `Json.Obj([${fields.join(', ')}])`;
}

const optAssert = (indent, gotExpr, result) => {
  if (result === null) return [`${indent}assert ${gotExpr} is .None`];
  return [`${indent}assert ${gotExpr} == .Some(${lit(result)})`];
};

const entriesLit = (pairs) =>
  `[${pairs.map(([k, v]) => `(${lit(k)}, ${lit(v)})`).join(', ')}]`;

function facadeTest(sc, idx) {
  const lines = [`test "storage facade ${nn(idx)}: ${esc(sc.name)}" {`];
  lines.push('    let inner = MemStore.new()');
  for (const [k, v] of sc.seed) {
    lines.push(`    inner.set_item(${lit(k)}, ${lit(v)})?`);
  }
  if (sc.faults) {
    const fl = (xs) => `[${xs.map(lit).join(', ')}]`;
    lines.push(
      `    let store = FailStore.new(move inner, ${fl(sc.faults.get)}, ${fl(sc.faults.set)}, ${fl(sc.faults.remove)})`,
    );
  } else {
    lines.push('    let store = inner');
  }
  for (const op of sc.ops) {
    switch (op.op) {
      case 'get':
        lines.push(`    let got = storage_get_item(store, ${lit(op.key)})`);
        lines.push(...optAssert('    ', 'got', op.result));
        break;
      case 'set':
        lines.push(
          `    assert storage_set_item(mut store, ${lit(op.key)}, ${lit(op.value)}) == ${op.result}`,
        );
        break;
      case 'remove':
        lines.push(`    storage_remove_item(mut store, ${lit(op.key)})`);
        break;
      case 'migrate':
        lines.push('    migrate_legacy_storage_keys(mut store)');
        break;
      case 'getJson': {
        const fb = jsonExpr(JSON.parse(op.fallbackText));
        lines.push(
          `    assert json_canonical(storage_get_json(store, ${lit(op.key)}, ${fb})) == ${lit(op.result.canon)}`,
        );
        break;
      }
      case 'setJson': {
        const val = jsonExpr(JSON.parse(op.valueText));
        lines.push(
          `    assert storage_set_json(mut store, ${lit(op.key)}, ${val}) == ${op.result}`,
        );
        break;
      }
      case 'isAppKey':
        lines.push(`    assert is_app_storage_key(${lit(op.key)}) == ${op.result}`);
        break;
      default:
        throw new Error(`op de fachada desconocida en el dorado: ${op.op}`);
    }
  }
  lines.push(`    assert_entries(store.entries(), ${entriesLit(sc.final)})`);
  lines.push('}', '');
  return lines;
}

function memoryTest(sc, idx) {
  const lines = [`test "storage memory ${nn(idx)}: ${esc(sc.name)}" {`];
  lines.push('    let store = MemStore.new()');
  for (const [k, v] of sc.seed) {
    lines.push(`    store.set_item(${lit(k)}, ${lit(v)})?`);
  }
  for (const op of sc.ops) {
    switch (op.op) {
      case 'get':
        lines.push(`    let got = store.get_item(${lit(op.key)})?`);
        lines.push(...optAssert('    ', 'got', op.result));
        break;
      case 'set':
        lines.push(`    store.set_item(${lit(op.key)}, ${lit(op.value)})?`);
        break;
      case 'remove':
        lines.push(`    store.remove_item(${lit(op.key)})?`);
        break;
      case 'clear':
        lines.push('    store.clear()?');
        break;
      case 'key':
        lines.push(...optAssert('    ', `store.key_at(${op.index})`, op.result));
        break;
      case 'length':
        lines.push(`    assert store.length() == ${op.result}`);
        break;
      default:
        throw new Error(`op memory desconocida en el dorado: ${op.op}`);
    }
  }
  lines.push(`    assert_entries(store.entries(), ${entriesLit(sc.final)})`);
  lines.push('}', '');
  return lines;
}

// Los tests se construyen antes que la cabecera porque jsonExpr
// anota si hacen falta los ayudantes de infinito.
const body = [];
let facadeCount = 0;
let memoryCount = 0;
for (const sc of g.scenarios) {
  if (sc.kind === 'facade') body.push(...facadeTest(sc, facadeCount++));
  else body.push(...memoryTest(sc, memoryCount++));
}

const lines = [
  '/// GENERATED by harness/gen_storage_tests.mjs — do not edit by hand.',
  `/// Parity goldens for the storage module (${g.source}), produced by running the`,
  '/// REAL oracle TS: the facade against a MockStorage with fault injection,',
  '/// MemoryBackend directly. Oracle: ' + `${g.oracle} @ ${g.oracle_sha}.`,
  'namespace zenblood',
  '',
  '/// Compara dos fotos de estado (pares en orden de inserción).',
  'priv fn assert_entries(actual: Vec<(str, str)>, expected: Vec<(str, str)>) {',
  '    assert actual.len() == expected.len()',
  '    let i: u64 = 0',
  '    while i < expected.len() {',
  '        assert actual[i].0 == expected[i].0',
  '        assert actual[i].1 == expected[i].1',
  '        i += 1',
  '    }',
  '}',
  '',
];
if (needsInf) {
  lines.push(
    '/// El infinito positivo como f64 (el 1e999 de un caso setJson),',
    '/// construido con una división en tiempo de ejecución, no un literal.',
    'priv fn pos_inf() -> f64 {',
    '    let zero = 0.0',
    '    1.0 / zero',
    '}',
    '',
  );
}
if (needsNegInf) {
  lines.push(
    '/// El infinito negativo como f64 (ver pos_inf).',
    'priv fn neg_inf() -> f64 {',
    '    let zero = 0.0',
    '    -1.0 / zero',
    '}',
    '',
  );
}
lines.push(...body);
fs.writeFileSync(outPath, lines.join('\n'));
const totalOps = g.scenarios.reduce((n, s) => n + s.ops.length, 0);
console.log(
  `storage: ${g.scenarios.length} tests (${facadeCount} facade, ${memoryCount} memory), ${totalOps} operaciones -> ${outPath}`,
);
