/**
 * Generador de tests Blood desde los dorados de badges (L-08).
 *
 * Convierte harness/goldens/badges.json (salida del modo
 * "badges" de gen-goldens.mjs) en src/badges_tests.blood: un
 * test por escenario.
 *
 * - "evaluate": construye el store desde el storeText del
 *   dorado (JSON.parse real -> expresión Json en el orden de
 *   claves de JS, como en gen_history_tests.mjs), llama a
 *   evaluate_badges con la racha y el now del escenario y
 *   afirma `changed` y que json_stringify del store devuelto
 *   es byte a byte el storeText dorado — la forma plana fija
 *   también el orden de campos al desbloquear —.
 * - "streak": afirma compute_store_streak contra el dorado,
 *   con el resolvedor de Europe/Madrid en MINUTOS definido en
 *   el propio fichero (badge_madrid_offset_min: la regla UE
 *   desde 1996, +60 fuera de ella en el corpus; nombres con
 *   prefijo badge_ para no colisionar con los de
 *   sanitize_tests en el mismo namespace).
 * - "persist": siembra un MemStore con los pares del
 *   escenario (lo envuelve un FailStore si el dorado trae
 *   faults de set), llama a evaluate_and_persist_badges con
 *   la racha dada (.Some) o sin dar (.None: la calcula el
 *   porte) y afirma changed, el storeText devuelto, el
 *   contador de eventos y el estado final ordenado del
 *   backend.
 *
 * DESVIACIONES: si un escenario "streak" trae bloque
 * "deviation" (declarado en el fichero de casos y copiado al
 * dorado), el test NO afirma contra el oráculo: afirma contra
 * el portOut declarado — el comportamiento del porte — y el
 * test lleva la marca de la desviación con su hallazgo y su
 * nota. El comportamiento del oráculo queda registrado en el
 * dorado (el "out" del escenario) como la otra mitad de la
 * divergencia. Una desviación en otra clase de escenario no
 * está soportada y el generador falla.
 *
 * Uso:
 *   node gen_badges_tests.mjs <goldens.json> <out_tests.blood>
 */
import fs from 'node:fs';

const [goldensPath, outPath] = process.argv.slice(2);
if (!goldensPath || !outPath) {
  console.error('uso: node gen_badges_tests.mjs <goldens.json> <out.blood>');
  process.exit(2);
}
const g = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
if (g.mode !== 'badges') {
  console.error(`se esperaban dorados en modo badges, llegó modo ${g.mode}`);
  process.exit(1);
}

// Escape para un literal de cadena de Blood (el de la casa).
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
// expandido y ".0" en los enteros (la regla de la casa).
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

// Un valor JS (del JSON.parse de un storeText del dorado) como
// expresión Json de Blood, con las claves en el orden de JS.
function jsonExpr(v) {
  if (v === null) return 'Json.Null';
  if (typeof v === 'boolean') return `Json.Bool(${v})`;
  if (typeof v === 'number') {
    if (Number.isFinite(v)) return `Json.Num(${fmtNum(v)})`;
    if (v > 0) {
      needsInf = true;
      return 'Json.Num(badge_pos_inf())';
    }
    needsNegInf = true;
    return 'Json.Num(badge_neg_inf())';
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
  if (dev && sc.kind !== 'streak') {
    throw new Error(`escenario "${sc.name}": desviación en clase ${sc.kind} no soportada (solo streak)`);
  }
  const lines = [`test "badges ${nn(idx)}: ${esc(sc.name)}" {`];
  if (dev) {
    lines.push(`    // DESVIACIÓN DECLARADA (${dev.finding}): este test afirma el comportamiento`);
    lines.push('    // del PORTE declarado en el fichero de casos, no el del oráculo; el del');
    lines.push('    // oráculo queda registrado en el dorado (el "out" del escenario).');
    lines.push(`    // ${dev.note}`);
  }
  const storeExpr = jsonExpr(JSON.parse(sc.storeText));
  if (sc.kind === 'evaluate') {
    lines.push(`    let store = ${storeExpr}`);
    lines.push(`    let (out_store, changed) = evaluate_badges(store, ${sc.streak}, ${sc.now})`);
    lines.push(`    assert changed == ${sc.out.changed}`);
    lines.push(`    assert json_stringify(out_store) == ${lit(sc.out.storeText)}`);
  } else if (sc.kind === 'streak') {
    lines.push(`    let store = ${storeExpr}`);
    lines.push(
      `    assert compute_store_streak(store, ${sc.now}, badge_madrid_offset_min) == ${dev ? dev.portOut : sc.out.streak}`,
    );
  } else if (sc.kind === 'persist') {
    lines.push('    let inner = MemStore.new()');
    for (const [k, v] of sc.seed || []) {
      lines.push(`    inner.set_item(${lit(k)}, ${lit(v)})?`);
    }
    if ((sc.faults || []).length > 0) {
      lines.push(`    let backend = FailStore.new(move inner, [], ${fl(sc.faults)}, [])`);
    } else {
      lines.push('    let backend = inner');
    }
    lines.push('    let events = BadgeEvents.new()');
    lines.push(`    let store = ${storeExpr}`);
    const streakArg = 'streak' in sc ? `.Some(${sc.streak})` : '.None';
    lines.push(
      `    let (out_store, changed) = evaluate_and_persist_badges(store, mut backend, ${streakArg}, ${sc.now}, badge_madrid_offset_min, mut events)`,
    );
    lines.push(`    assert changed == ${sc.out.changed}`);
    lines.push(`    assert json_stringify(out_store) == ${lit(sc.out.storeText)}`);
    lines.push(`    assert events.count == ${sc.out.events}`);
    lines.push(`    assert_badge_entries(backend.entries(), ${entriesLit(sc.out.final)})`);
  } else {
    throw new Error(`clase de escenario desconocida en el dorado: ${sc.kind}`);
  }
  lines.push('}', '');
  return lines;
}

// Los tests se construyen antes que la cabecera porque jsonExpr
// anota si hacen falta los ayudantes de infinito.
const body = [];
g.scenarios.forEach((sc, i) => body.push(...scenarioTest(sc, i)));

const lines = [
  '/// GENERATED by harness/gen_badges_tests.mjs — do not edit by hand.',
  `/// Parity goldens for the badge evaluation of the unified store (${g.source}), produced`,
  '/// by running the REAL oracle TS in a child process with a fixed timezone, a frozen',
  '/// clock, fault injection on the persistence mock and a counted event boundary.',
  `/// Oracle: ${g.oracle} @ ${g.oracle_sha}.`,
  'namespace zenblood',
  '',
  '/// Compara dos fotos de estado (pares en orden de inserción).',
  'priv fn assert_badge_entries(actual: Vec<(str, str)>, expected: Vec<(str, str)>) {',
  '    assert actual.len() == expected.len()',
  '    let i: u64 = 0',
  '    while i < expected.len() {',
  '        assert actual[i].0 == expected[i].0',
  '        assert actual[i].1 == expected[i].1',
  '        i += 1',
  '    }',
  '}',
  '',
  '/// El resolvedor de Europe/Madrid de los tests de insignias:',
  '/// desplazamiento local en MINUTOS para un instante UTC en ms',
  '/// (el signo de -getTimezoneOffset(): local = UTC + offset).',
  '/// Desde 1996, la regla UE: +120 del último domingo de marzo',
  '/// a las 01:00 UTC al último domingo de octubre a las 01:00',
  '/// UTC; antes, +60 (el corpus solo trae instantes de 1970 y',
  '/// de 2026, ambos de invierno fuera del tramo UE).',
  'priv fn badge_madrid_offset_min(utc_ms: f64) -> f64 {',
  '    let ms = utc_ms.floor().to_i64()',
  '    if ms < 820857600000 {',
  '        60.0',
  '    } else if badge_madrid_is_cest(ms) {',
  '        120.0',
  '    } else {',
  '        60.0',
  '    }',
  '}',
  '',
  'priv fn badge_madrid_is_cest(utc_ms: i64) -> bool {',
  '    let (y, _, _) = civil_from_days(floor_div(utc_ms, 86400000))',
  '    let start = badge_madrid_last_sunday_ms(y, 3)',
  '    let end = badge_madrid_last_sunday_ms(y, 10)',
  '    utc_ms >= start && utc_ms < end',
  '}',
  '',
  '/// El instante (01:00 UTC) del último domingo del mes dado.',
  'priv fn badge_madrid_last_sunday_ms(y: i64, month: i64) -> i64 {',
  '    let z = days_from_civil(y, month, 31)',
  '    let dow = ((z % 7) + 11) % 7',
  '    (z - dow) * 86400000 + 3600000',
  '}',
  '',
];
if (needsInf) {
  lines.push(
    '/// El infinito positivo como f64, construido con una división',
    '/// en tiempo de ejecución, no un literal.',
    'priv fn badge_pos_inf() -> f64 {',
    '    let zero = 0.0',
    '    1.0 / zero',
    '}',
    '',
  );
}
if (needsNegInf) {
  lines.push(
    '/// El infinito negativo como f64 (ver badge_pos_inf).',
    'priv fn badge_neg_inf() -> f64 {',
    '    let zero = 0.0',
    '    -1.0 / zero',
    '}',
    '',
  );
}
lines.push(...body);
fs.writeFileSync(outPath, lines.join('\n'));
const counts = g.scenarios.reduce((acc, s) => {
  acc[s.kind] = (acc[s.kind] || 0) + 1;
  return acc;
}, {});
console.log(
  `badges: ${g.scenarios.length} tests (${counts.evaluate || 0} evaluate, ` +
    `${counts.streak || 0} streak, ${counts.persist || 0} persist) -> ${outPath}`,
);
