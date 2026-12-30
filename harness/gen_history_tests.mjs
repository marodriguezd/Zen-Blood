/**
 * Generador de tests Blood desde los dorados de historyStore
 * (lado Blood).
 *
 * Convierte harness/goldens/history.json (salida del modo
 * "history" de gen-goldens.mjs) en src/history_tests.blood: un
 * test por escenario, que siembra el backend (MemStore, un
 * FailStore con las listas de fallo del dorado, o el OnceStore
 * definido en el propio fichero de tests cuando el dorado trae
 * fallos de un solo intento), crea el ModuleHistory con la
 * clave y la app del escenario, reproduce la secuencia de
 * operaciones afirmando el resultado y el nº de dispatchSync de
 * cada una contra el dorado y cierra afirmando el estado final
 * ordenado del almacén.
 *
 * Las sesiones y los updates llegan al dorado como texto JSON
 * (sessionText / updatesText): aquí se analizan con el
 * JSON.parse real y se emiten como expresiones Json de Blood en
 * el orden de claves de JS, como en gen_storage_tests.mjs. El
 * resultado de un load se afirma por su forma canónica (la
 * definición de la casa en gen-goldens.mjs).
 *
 * Si el resultado dorado de una op es {threw: <nombre>} (el
 * oráculo lanzó: el TypeError de update/remove sobre una
 * entrada null), el test envuelve la llamada en un try y afirma
 * que el porte falla por su canal (HistoryFault), sin persistir
 * ni despachar — lo cual fijan las afirmaciones de despachos y
 * de estado final de esa misma op y del escenario.
 *
 * DESVIACIONES: si el escenario trae bloque "deviation"
 * (declarado en el fichero de casos y copiado al dorado), el
 * test NO afirma contra el oráculo: afirma contra los portOps
 * y el portFinal declarados — el comportamiento del porte —
 * y el test lleva la marca de la desviación con su hallazgo y
 * su nota. El comportamiento del oráculo queda registrado en
 * el dorado (ops y final) como la otra mitad de la divergencia.
 *
 * Uso:
 *   node gen_history_tests.mjs <goldens.json> <out_tests.blood>
 */
import fs from 'node:fs';

const [goldensPath, outPath] = process.argv.slice(2);
if (!goldensPath || !outPath) {
  console.error('uso: node gen_history_tests.mjs <goldens.json> <out.blood>');
  process.exit(2);
}
const g = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
if (g.mode !== 'history') {
  console.error(`se esperaban dorados en modo history, llegó modo ${g.mode}`);
  process.exit(1);
}

// Escape para un literal de cadena de Blood (el de la casa:
// comillas, barra y los controles con letra).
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

const entriesLit = (pairs) =>
  `[${pairs.map(([k, v]) => `(${lit(k)}, ${lit(v)})`).join(', ')}]`;

const fl = (xs) => `[${xs.map(lit).join(', ')}]`;

function scenarioTest(sc, idx) {
  const dev = sc.deviation || null;
  const lines = [`test "history ${nn(idx)}: ${esc(sc.name)}" {`];
  if (dev) {
    lines.push(`    // DESVIACIÓN DECLARADA (${dev.finding}): este test afirma el comportamiento`);
    lines.push('    // del PORTE declarado en el fichero de casos, no el del oráculo; el del');
    lines.push('    // oráculo queda registrado en el dorado (ops y final del escenario).');
    lines.push(`    // ${dev.note}`);
  }
  lines.push('    let inner = MemStore.new()');
  for (const [k, v] of sc.seed) {
    lines.push(`    inner.set_item(${lit(k)}, ${lit(v)})?`);
  }
  const f = sc.faults || { get: [], set: [], remove: [], setOnce: [] };
  const hasPlain = f.get.length + f.set.length + f.remove.length > 0;
  const hasOnce = (f.setOnce || []).length > 0;
  if (hasPlain && hasOnce) {
    throw new Error(`escenario "${sc.name}": mezcla fallos normales y de un solo intento (no soportado)`);
  }
  if (hasOnce) {
    lines.push(`    let store = OnceStore.new(move inner, ${fl(f.setOnce)})`);
  } else if (hasPlain) {
    lines.push(`    let store = FailStore.new(move inner, ${fl(f.get)}, ${fl(f.set)}, ${fl(f.remove)})`);
  } else {
    lines.push('    let store = inner');
  }
  lines.push(`    let h = ModuleHistory.new(${lit(sc.key)}, ${lit(sc.app)})`);
  sc.ops.forEach((op, i) => {
    // En un escenario de desviación, lo esperado es lo declarado
    // para el porte (portOps); si no, lo que el oráculo hizo.
    const exp = dev ? dev.portOps[i] : op;
    if (!exp) throw new Error(`escenario "${sc.name}": falta el portOps ${i} de la desviación`);
    const threw = exp.result && typeof exp.result === 'object' && 'threw' in exp.result;
    lines.push(`    let d_${i} = h.sync_count`);
    if (threw) {
      // El oráculo lanzó en esta op: el porte debe fallar por su
      // canal de fallo, sin persistir ni despachar (los despachos
      // y el estado final de abajo lo fijan).
      if (op.op !== 'update' && op.op !== 'remove') {
        throw new Error(`escenario "${sc.name}": threw en una op sin canal de fallo: ${op.op}`);
      }
      const call =
        op.op === 'update'
          ? `history_update(mut h, mut store, ${lit(op.id)}, ${jsonExpr(JSON.parse(op.updatesText))})`
          : `history_remove(mut h, mut store, ${lit(op.id)})`;
      lines.push(`    let threw_${i} = match try ${call} {`);
      lines.push('        .Ok(_) => false');
      lines.push('        .Err(_) => true');
      lines.push('    }');
      lines.push(`    assert threw_${i}`);
    } else {
      switch (op.op) {
        case 'load':
          lines.push(
            `    assert json_canonical(Json.Arr(history_load(h, mut store))) == ${lit(exp.result.canon)}`,
          );
          break;
        case 'add': {
          const session = jsonExpr(JSON.parse(op.sessionText));
          lines.push(`    let got_id_${i} = history_add(mut h, mut store, ${session}, ${op.now})`);
          lines.push(`    assert got_id_${i} == ${lit(exp.result)}`);
          break;
        }
        case 'update': {
          const updates = jsonExpr(JSON.parse(op.updatesText));
          lines.push(`    history_update(mut h, mut store, ${lit(op.id)}, ${updates})?`);
          break;
        }
        case 'remove':
          lines.push(`    history_remove(mut h, mut store, ${lit(op.id)})?`);
          break;
        case 'clear':
          lines.push('    history_clear(mut h, mut store)');
          break;
        case 'dispatch':
          lines.push('    history_dispatch_sync(mut h)');
          break;
        default:
          throw new Error(`op de history desconocida en el dorado: ${op.op}`);
      }
    }
    lines.push(`    assert h.sync_count - d_${i} == ${exp.dispatches}`);
  });
  lines.push(`    assert_history_entries(store.entries(), ${entriesLit(dev ? dev.portFinal : sc.final)})`);
  lines.push('}', '');
  return lines;
}

// Los tests se construyen antes que la cabecera porque jsonExpr
// anota si hacen falta los ayudantes de infinito, y porque la
// cabecera declara el OnceStore solo si algún escenario lo usa.
const body = [];
g.scenarios.forEach((sc, i) => body.push(...scenarioTest(sc, i)));
const needsOnce = g.scenarios.some((sc) => sc.faults && (sc.faults.setOnce || []).length > 0);

const lines = [
  '/// GENERATED by harness/gen_history_tests.mjs — do not edit by hand.',
  `/// Parity goldens for the module history factory (${g.source}), produced by running the`,
  '/// REAL oracle TS in composition (historyStore over storage.ts) against a MockStorage',
  '/// with fault injection, a frozen clock and a counted event boundary. Oracle: ' +
    `${g.oracle} @ ${g.oracle_sha}.`,
  'namespace zenblood',
  '',
  '/// Compara dos fotos de estado (pares en orden de inserción).',
  'priv fn assert_history_entries(actual: Vec<(str, str)>, expected: Vec<(str, str)>) {',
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
    '/// El infinito positivo como f64, construido con una división',
    '/// en tiempo de ejecución, no un literal.',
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
if (needsOnce) {
  lines.push(
    '/// Doble de tests: envuelve un MemStore y falla SOLO el primer',
    '/// intento de set de cada clave nombrada (el espejo del fallo',
    '/// de un solo intento del MockStorage del arnés). Vive en el',
    '/// fichero de tests porque es un doble, no un backend del porte.',
    'pub struct OnceStore {',
    '    inner: MemStore',
    '    fail_set_once: Vec<str>',
    '    already_failed: Vec<str>',
    '}',
    '',
    '/// Envuelve `inner` con las claves cuyo primer set debe fallar.',
    'pub fn OnceStore.new(move inner: MemStore, move fail_set_once: Vec<str>) -> OnceStore {',
    '    OnceStore { inner: inner, fail_set_once: fail_set_once, already_failed: [] }',
    '}',
    '',
    '/// Los pares del backend envuelto, en orden de inserción.',
    'pub fn OnceStore.entries(s: OnceStore) -> Vec<(str, str)> {',
    '    s.inner.entries()',
    '}',
    '',
    'impl StorageBackend for OnceStore {',
    '    fn get_item(b: OnceStore, key: str) -> Option<str> fails { StorageFault } {',
    '        b.inner.get_item(key)?',
    '    }',
    '    fn set_item(mut b: OnceStore, key: str, value: str) -> () fails { StorageFault } {',
    '        if b.fail_set_once.contains(key) && !b.already_failed.contains(key) {',
    '            b.already_failed.push(key.clone())',
    '            fail .Failed',
    '        }',
    '        b.inner.set_item(key, value)?',
    '    }',
    '    fn remove_item(mut b: OnceStore, key: str) -> () fails { StorageFault } {',
    '        b.inner.remove_item(key)?',
    '    }',
    '    fn clear(mut b: OnceStore) -> () fails { StorageFault } {',
    '        b.inner.clear()?',
    '    }',
    '    fn key_at(b: OnceStore, index: u64) -> Option<str> {',
    '        b.inner.key_at(index)',
    '    }',
    '    fn length(b: OnceStore) -> u64 {',
    '        b.inner.length()',
    '    }',
    '}',
    '',
  );
}
lines.push(...body);
fs.writeFileSync(outPath, lines.join('\n'));
const totalOps = g.scenarios.reduce((n, s) => n + s.ops.length, 0);
console.log(`history: ${g.scenarios.length} tests, ${totalOps} operaciones -> ${outPath}`);
