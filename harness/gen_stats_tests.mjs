/**
 * Generador de tests Blood desde los dorados de stats (L-12).
 *
 * Convierte harness/goldens/stats.json (salida del modo
 * "stats" de gen-goldens.mjs) en src/stats_tests.blood: un
 * test por escenario.
 *
 * Cada test siembra un MemStore (pares literales del dorado
 * y/o las siembras programáticas de seedGen, reconstruidas
 * con los builders stats_series_text /
 * stats_bubble_series_text / stats_deep_text del propio
 * fichero generado, espejados de los del modo store), lo
 * envuelve en el LogStore de la casa con los fallos del
 * escenario y ejecuta las ops en orden. Por op afirma: el
 * resultado (el objeto de stats como forma plana —
 * json_stringify contra el texto del dorado —), los
 * contadores de StoreEvents y el REGISTRO de escrituras de
 * la op (la carga interna de loadStats corre entera dentro
 * de cada op y sus efectos se fijan). Al final, la foto
 * ordenada del backend.
 *
 * El reloj y la zona se inyectan como en las piezas
 * vecinas: el "now" de cada op y los resolvedores de
 * Europe/Madrid del propio fichero (stats_offset_at en
 * SEGUNDOS para el saneado de L-06; stats_offset_min en
 * MINUTOS para la racha de L-08 y el «hoy» civil), con
 * nombres de prefijo stats_ para no colisionar en el
 * namespace con los de store/badges.
 *
 * DESVIACIONES: si un escenario trae bloque "deviation"
 * {finding, note, portOps, portFinal?}, el test generado
 * afirma los portOps (y el portFinal, si lo hay)
 * declarados — el comportamiento del PORTE — y el del
 * oráculo (que en esta pieza LANZA: su resultado por op es
 * {threw}) queda registrado en el dorado. Es el patrón de
 * gen_modulehistory_tests.mjs.
 *
 * Uso:
 *   node gen_stats_tests.mjs <goldens.json> <out_tests.blood>
 */
import fs from 'node:fs';

const [goldensPath, outPath] = process.argv.slice(2);
if (!goldensPath || !outPath) {
  console.error('uso: node gen_stats_tests.mjs <goldens.json> <out.blood>');
  process.exit(2);
}
const g = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
if (g.mode !== 'stats') {
  console.error(`se esperaban dorados en modo stats, llegó modo ${g.mode}`);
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

// Un valor JS (del JSON.parse de un texto del dorado) como
// expresión Json de Blood, con las claves en el orden de JS.
function jsonExpr(v) {
  if (v === null) return 'Json.Null';
  if (typeof v === 'boolean') return `Json.Bool(${v})`;
  if (typeof v === 'number') {
    if (Number.isFinite(v)) return `Json.Num(${fmtNum(v)})`;
    if (v > 0) {
      needsInf = true;
      return 'Json.Num(stats_pos_inf())';
    }
    needsNegInf = true;
    return 'Json.Num(stats_neg_inf())';
  }
  if (typeof v === 'string') return `Json.Str(${lit(v)})`;
  if (Array.isArray(v)) return `Json.Arr([${v.map(jsonExpr).join(', ')}])`;
  const fields = Object.keys(v).map(
    (k) => `JsonField { key: ${lit(k)}, value: ${jsonExpr(v[k])} }`,
  );
  return `Json.Obj([${fields.join(', ')}])`;
}

const fl = (xs) => `[${(xs || []).map(lit).join(', ')}]`;
const entriesLit = (pairs) =>
  `[${pairs.map(([k, v]) => `(${lit(k)}, ${lit(v)})`).join(', ')}]`;
const writesLit = (writes) =>
  `[${writes
    .map((w) => (w[0] === 'set' ? `(${lit(w[1])}, .Some(${lit(w[2])}))` : `(${lit(w[1])}, .None)`))
    .join(', ')}]`;

function opLines(op, exp, idx, lines) {
  const v = `r${idx}`;
  const ev = `ev${idx}`;
  lines.push('    backend.clear_log()');
  lines.push(`    let ${ev} = StoreEvents.new()`);
  const now = op.now !== undefined ? op.now : 0;
  const lang = op.langDict !== undefined ? jsonExpr(op.langDict) : 'Json.Obj([])';
  lines.push(
    `    let ${v} = load_zen_stats(mut backend, ${now}, stats_offset_at, stats_offset_min, mut ${ev}, ${lang})`,
  );
  lines.push(`    assert json_stringify(${v}) == ${lit(JSON.stringify(exp.result))}`);
  const evExp = exp.events;
  lines.push(
    `    assert_stats_events(${ev}, ${evExp['zen-badge-unlocked']}, ${evExp['zen-sync']}, ${evExp['zen-store-update']})`,
  );
  lines.push(`    assert_stats_log(backend.log_entries(), ${writesLit(exp.writes)})`);
}

function scenarioTest(sc, idx) {
  const dev = sc.deviation || null;
  const lines = [`test "stats ${nn(idx)}: ${esc(sc.name)}" {`];
  if (dev) {
    lines.push(`    // DESVIACIÓN DECLARADA (${dev.finding}): este test afirma el comportamiento`);
    lines.push('    // del PORTE declarado en el fichero de casos, no el del oráculo; el del');
    lines.push('    // oráculo queda registrado en el dorado (ops y final del escenario).');
    lines.push(`    // ${dev.note}`);
  }
  lines.push('    let inner = MemStore.new()');
  // El orden de instalación espeja el expandSeed del runner
  // del arnés: primero las siembras de seedGen y después los
  // pares de seed — el estado final del mock va en orden de
  // inserción y el dorado lo fija así.
  for (const gen of sc.seedGen || []) {
    if (gen.kind === 'storeSeries') {
      lines.push(
        `    inner.set_item(${lit(gen.key || 'zen_wimhof_store')}, stats_series_text(${gen.count}, ${gen.startMs}, ${gen.stepMs}))?`,
      );
    } else if (gen.kind === 'bubbleSeries') {
      lines.push(
        `    inner.set_item(${lit(gen.key || 'bubbleBreathingHistory')}, stats_bubble_series_text(${gen.count}, ${gen.startMs}, ${gen.stepMs}))?`,
      );
    } else if (gen.kind === 'deepStore') {
      lines.push(
        `    inner.set_item(${lit(gen.key || 'zen_wimhof_store')}, stats_deep_text(${gen.depth}))?`,
      );
    } else {
      throw new Error(`seedGen desconocido en el dorado: ${gen.kind}`);
    }
  }
  for (const [k, v] of sc.seed || []) {
    lines.push(`    inner.set_item(${lit(k)}, ${lit(v)})?`);
  }
  const f = sc.faults || {};
  lines.push(
    `    let backend = LogStore.new(move inner, ${fl(f.get)}, ${fl(f.set)}, ${fl(f.remove)}, ${fl(f.setOnce)})`,
  );
  const expectedOps = dev ? dev.portOps : sc.ops;
  sc.ops.forEach((op, i) => {
    if (!expectedOps[i]) throw new Error(`escenario "${sc.name}": falta el portOps ${i} de la desviación`);
    opLines(op, expectedOps[i], i, lines);
  });
  const fin = dev && dev.portFinal ? dev.portFinal : sc.final;
  lines.push(`    assert_stats_entries(backend.entries(), ${entriesLit(fin)})`);
  lines.push('}', '');
  return lines;
}

// Las plantillas del oráculo para el builder de series: los
// días del reto y las insignias con first_breath
// desbloqueada, en su forma normalizada (las mismas
// funciones que el runner del arnés usa para sembrar; el
// icono de first_breath es el 🫑 de la serie, espejado del
// modo store: la carga lo repara a 🫁 y el dorado lo fija).
function daysArray(completedDays) {
  const days = [];
  for (let d = 1; d <= 20; d++) {
    const t = d <= 5 ? 15 : d <= 10 ? 30 : d <= 15 ? 45 : 60;
    const o = { day: d, targetSec: t, completed: false };
    const c = (completedDays || {})[d];
    if (c) {
      o.completed = true;
      if (c.completedAt !== undefined) o.completedAt = c.completedAt;
      if (c.actualSec !== undefined) o.actualSec = c.actualSec;
    }
    days.push(o);
  }
  return days;
}
const BADGE_DEFS = [
  ['first_breath', 'badgeFirstBreath', 'badgeFirstBreathDesc', '\u{1FAD1}', 'breathing'],
  ['first_ice', 'badgeFirstIce', 'badgeFirstIceDesc', '\u{2744}\u{FE0F}', 'cold'],
  ['retention_2m', 'badgeRetention2m', 'badgeRetention2mDesc', '\u{23F1}\u{FE0F}', 'breathing'],
  ['retention_3m', 'badgeRetention3m', 'badgeRetention3mDesc', '\u{1F31F}', 'breathing'],
  ['pushup_apnea', 'badgePushUp', 'badgePushUpDesc', '\u{1F4AA}', 'breathing'],
  ['ice_plunge', 'badgeIcePlunge', 'badgeIcePlungeDesc', '\u{1F9CA}', 'cold'],
  ['streak_7', 'badgeStreak7', 'badgeStreak7Desc', '\u{1F525}', 'streak'],
  ['streak_21', 'badgeStreak21', 'badgeStreak21Desc', '\u{1F3C6}', 'streak'],
  ['challenge_week1', 'badgeChallengeW1', 'badgeChallengeW1Desc', '\u{1F6E1}\u{FE0F}', 'challenge'],
  ['challenge_completed', 'badgeChallengeDone', 'badgeChallengeDoneDesc', '\u{1F451}', 'challenge'],
];
function badgesArray(unlocked) {
  return BADGE_DEFS.map(([id, tk, dk, icon, cat]) => {
    const o = { id, titleKey: tk, descKey: dk, icon, category: cat, unlocked: false };
    if (unlocked && id in unlocked) { o.unlocked = true; o.unlockedAt = unlocked[id]; }
    return o;
  });
}
const SERIES_DAYS = JSON.stringify(daysArray({}));
const SERIES_BADGES = JSON.stringify(badgesArray({ first_breath: 1767225600000 }));

// Los tests se construyen antes que la cabecera porque
// jsonExpr anota si hacen falta los ayudantes de infinito.
const body = [];
g.scenarios.forEach((sc, i) => body.push(...scenarioTest(sc, i)));

const lines = [
  '/// GENERATED by harness/gen_stats_tests.mjs — do not edit by hand.',
  `/// Parity goldens for the stats aggregation of useZenStats (${g.source}), produced by`,
  '/// running the REAL oracle TS in composition over zenStore/storage/streak in a child',
  '/// process with a fixed timezone, a frozen per-op clock, a recording mock with fault',
  '/// injection and an event boundary counted by name; the React shell is reduced to a',
  '/// double that captures the object loadStats hands to setStats. Each test asserts,',
  '/// per op, the stats object (flat JSON form), the event counters and the exact write',
  '/// log of the internal load, plus the final backend state.',
  `/// Oracle: ${g.oracle} @ ${g.oracle_sha}.`,
  'namespace zenblood',
  '',
  '/// Compara dos fotos de estado (pares en orden de inserción).',
  'priv fn assert_stats_entries(actual: Vec<(str, str)>, expected: Vec<(str, str)>) {',
  '    assert actual.len() == expected.len()',
  '    let i: u64 = 0',
  '    while i < expected.len() {',
  '        assert actual[i].0 == expected[i].0',
  '        assert actual[i].1 == expected[i].1',
  '        i += 1',
  '    }',
  '}',
  '',
  '/// Compara el registro de escrituras de una operación:',
  '/// (clave, .Some(valor)) por set y (clave, .None) por',
  '/// remove, en orden.',
  'priv fn assert_stats_log(actual: Vec<(str, Option<str>)>, expected: Vec<(str, Option<str>)>) {',
  '    assert actual.len() == expected.len()',
  '    let i: u64 = 0',
  '    while i < expected.len() {',
  '        assert actual[i].0 == expected[i].0',
  '        match expected[i].1 {',
  '            .Some(v) => {',
  '                match actual[i].1 {',
  '                    .Some(av) => {',
  '                        assert av == v',
  '                    }',
  '                    .None => {',
  '                        assert false',
  '                    }',
  '                }',
  '            }',
  '            .None => {',
  '                assert actual[i].1 is .None',
  '            }',
  '        }',
  '        i += 1',
  '    }',
  '}',
  '',
  '/// Los tres contadores de la frontera de eventos.',
  'priv fn assert_stats_events(ev: StoreEvents, badge: u64, sync: u64, upd: u64) {',
  '    assert ev.badge_unlocked == badge',
  '    assert ev.sync == sync',
  '    assert ev.store_update == upd',
  '}',
  '',
  '/// El resolvedor de Europe/Madrid de los tests de stats,',
  '/// en SEGUNDOS (el del saneado de L-06): antes de 1901, la',
  '/// hora media local (-884 s); de 1901 a 1995, +1 h (el',
  '/// corpus solo trae fechas locales de invierno en ese',
  '/// tramo); desde 1996, la regla UE.',
  'priv fn stats_offset_at(utc_ms: i64) -> i64 {',
  '    if utc_ms < -2177452800000 {',
  '        -884',
  '    } else if utc_ms < 820857600000 {',
  '        3600',
  '    } else if stats_is_cest(utc_ms) {',
  '        7200',
  '    } else {',
  '        3600',
  '    }',
  '}',
  '',
  '/// El mismo resolvedor en MINUTOS (el de la racha de',
  '/// L-08 y el «hoy» civil de esta pieza).',
  'priv fn stats_offset_min(utc_ms: f64) -> f64 {',
  '    let ms = utc_ms.floor().to_i64()',
  '    if ms < 820857600000 {',
  '        60.0',
  '    } else if stats_is_cest(ms) {',
  '        120.0',
  '    } else {',
  '        60.0',
  '    }',
  '}',
  '',
  'priv fn stats_is_cest(utc_ms: i64) -> bool {',
  '    let (y, _, _) = civil_from_days(floor_div(utc_ms, 86400000))',
  '    let start = stats_last_sunday_ms(y, 3)',
  '    let end = stats_last_sunday_ms(y, 10)',
  '    utc_ms >= start && utc_ms < end',
  '}',
  '',
  '/// El instante (01:00 UTC) del último domingo del mes dado.',
  'priv fn stats_last_sunday_ms(y: i64, month: i64) -> i64 {',
  '    let z = days_from_civil(y, month, 31)',
  '    let dow = ((z % 7) + 11) % 7',
  '    (z - dow) * 86400000 + 3600000',
  '}',
  '',
  '/// Las plantillas que el runner del arnés siembra en las',
  '/// series: los días del reto y las insignias con',
  '/// first_breath desbloqueada, como texto.',
  `priv const STATS_SERIES_DAYS: str = ${lit(SERIES_DAYS)}`,
  `priv const STATS_SERIES_BADGES: str = ${lit(SERIES_BADGES)}`,
  '',
  '/// seedGen "storeSeries": el texto de un store normalizado',
  '/// con `count` registros breathing g<i> de fecha',
  '/// descendente (startMs + i*stepMs), byte a byte el que',
  '/// construye el runner del arnés.',
  'priv fn stats_series_text(count: u64, start_ms: i64, step_ms: i64) -> str {',
  '    let s = ""',
  '    s.push("{\\"version\\":1,\\"breathingHistory\\":[")',
  '    let i: u64 = 0',
  '    while i < count {',
  '        if i > 0 {',
  '            s.push(",")',
  '        }',
  '        s.push("{\\"id\\":\\"g")',
  '        s.push(std.text.show(i))',
  '        s.push("\\",\\"date\\":")',
  '        std.text.push_i64(mut s, start_ms + i.to_i64() * step_ms)',
  '        s.push(",\\"rounds\\":1,\\"retentionTimes\\":[60],\\"totalRetentionTime\\":60,\\"breathsPerRound\\":30,\\"pace\\":\\"standard\\"}")',
  '        i += 1',
  '    }',
  '    s.push("],\\"coldHistory\\":[],\\"pushUpHistory\\":[],\\"challengeDays\\":")',
  '    s.push(STATS_SERIES_DAYS)',
  '    s.push(",\\"badges\\":")',
  '    s.push(STATS_SERIES_BADGES)',
  '    s.push("}")',
  '    s',
  '}',
  '',
  '/// seedGen "bubbleSeries": el texto de la clave legacy de',
  '/// burbuja con `count` registros crudos mínimos g<i>.',
  'priv fn stats_bubble_series_text(count: u64, start_ms: i64, step_ms: i64) -> str {',
  '    let s = ""',
  '    s.push("[")',
  '    let i: u64 = 0',
  '    while i < count {',
  '        if i > 0 {',
  '            s.push(",")',
  '        }',
  '        s.push("{\\"id\\":\\"g")',
  '        s.push(std.text.show(i))',
  '        s.push("\\",\\"date\\":")',
  '        std.text.push_i64(mut s, start_ms + i.to_i64() * step_ms)',
  '        s.push(",\\"retentionSeconds\\":10}")',
  '        i += 1',
  '    }',
  '    s.push("]")',
  '    s',
  '}',
  '',
  '/// seedGen "deepStore": el texto de un store con un campo',
  '/// extra anidado a `depth` arrays.',
  'priv fn stats_deep_text(depth: u64) -> str {',
  '    let s = ""',
  '    s.push("{\\"version\\":1,\\"breathingHistory\\":[],\\"coldHistory\\":[],\\"pushUpHistory\\":[],\\"challengeDays\\":[],\\"badges\\":[],\\"extra\\":")',
  '    let i: u64 = 0',
  '    while i < depth {',
  '        s.push("[")',
  '        i += 1',
  '    }',
  '    s.push("1")',
  '    i = 0',
  '    while i < depth {',
  '        s.push("]")',
  '        i += 1',
  '    }',
  '    s.push("}")',
  '    s',
  '}',
  '',
];
if (needsInf) {
  lines.push(
    '/// El infinito positivo como f64, construido con una división',
    '/// en tiempo de ejecución, no un literal.',
    'priv fn stats_pos_inf() -> f64 {',
    '    let zero = 0.0',
    '    1.0 / zero',
    '}',
    '',
  );
}
if (needsNegInf) {
  lines.push(
    '/// El infinito negativo como f64 (ver stats_pos_inf).',
    'priv fn stats_neg_inf() -> f64 {',
    '    let zero = 0.0',
    '    -1.0 / zero',
    '}',
    '',
  );
}
lines.push(...body);
fs.writeFileSync(outPath, lines.join('\n'));
const totalOps = g.scenarios.reduce((n, s) => n + s.ops.length, 0);
console.log(`stats: ${g.scenarios.length} tests, ${totalOps} operaciones -> ${outPath}`);
