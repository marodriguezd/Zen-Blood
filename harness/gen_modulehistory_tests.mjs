/**
 * Generador de tests Blood desde los dorados de modulehistory
 * (L-11).
 *
 * Convierte harness/goldens/modulehistory.json (salida del
 * modo "modulehistory" de gen-goldens.mjs) en
 * src/module_history_tests.blood: un test por escenario, que
 * siembra un MemStore con los pares del dorado, lo envuelve
 * en el LogStore de L-07 con los fallos del escenario, crea
 * las dos ligaduras (new_breathing_history /
 * new_hydro_history) y reproduce la secuencia de operaciones
 * afirmando por op: el resultado, el REGISTRO de escrituras
 * (el log del LogStore, limpiado antes de cada op) y la
 * lista de apps despachadas (el delta de sync_count de cada
 * struct traducido a su nombre de app: es el observable del
 * porte para los 'subapp-sync' del oráculo, cuyo detalle
 * {type, app} es lo que el dorado registra en syncApps).
 * Al final, la foto ordenada del backend.
 *
 * FRONTERA DE EVENTOS: los contadores zen-* del dorado solo
 * se afirman en las ops bestRetention, donde el porte sí
 * tiene frontera (el StoreEvents que historical_best_retention
 * enhebra en el load del store). En las ops de módulo y de
 * racha el 'zen-sync' del dorado es el segundo despacho del
 * dispatchSync del oráculo (dispatcha 'subapp-sync' Y
 * 'zen-sync'), ya abstraído por L-05 como la cuenta
 * sync_count: su delta por op es exactamente el nº de
 * despachos, y syncApps fija qué módulo despachó.
 *
 * RESULTADOS: load -> la forma canónica del array devuelto;
 * add -> la id (cadena); update/remove -> null, o {threw}
 * si el oráculo lanzó (el porte debe fallar por su canal
 * HistoryFault, sin persistir ni despachar: lo fijan el
 * registro y los despachos de esa op); streaks -> el par
 * {current, longest} o {threw} (la entrada null); la op
 * bestRetention -> el número, o las cadenas "NaN" /
 * "Infinity" / "-Infinity" con las que el dorado transporta
 * los no finitos, o {threw}.
 *
 * El reloj y la zona se inyectan como en las piezas
 * anteriores: el "now" de cada op y los resolvedores de
 * Europe/Madrid del propio fichero (mh_offset_at en
 * SEGUNDOS para el parse_date_ms de L-06; mh_offset_min en
 * MINUTOS para la racha de L-03), con prefijo mh_ para no
 * colisionar en el namespace.
 *
 * DESVIACIONES: si un escenario trae bloque "deviation"
 * (declarado en el fichero de casos y copiado al dorado),
 * el test NO afirma contra el oráculo: afirma contra los
 * portOps (y el portFinal, si lo hay) declarados — el
 * comportamiento del porte — y el test lleva la marca de
 * la desviación con su hallazgo y su nota. El
 * comportamiento del oráculo queda registrado en el dorado
 * (ops y final del escenario).
 *
 * Uso:
 *   node gen_modulehistory_tests.mjs <goldens.json> <out_tests.blood>
 */
import fs from 'node:fs';

const [goldensPath, outPath] = process.argv.slice(2);
if (!goldensPath || !outPath) {
  console.error('uso: node gen_modulehistory_tests.mjs <goldens.json> <out.blood>');
  process.exit(2);
}
const g = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
if (g.mode !== 'modulehistory') {
  console.error(`se esperaban dorados en modo modulehistory, llegó modo ${g.mode}`);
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

// Un valor JS (del JSON.parse de un *Text del dorado) como
// expresión Json de Blood, con las claves en el orden de JS.
function jsonExpr(v) {
  if (v === null) return 'Json.Null';
  if (typeof v === 'boolean') return `Json.Bool(${v})`;
  if (typeof v === 'number') {
    if (Number.isFinite(v)) return `Json.Num(${fmtNum(v)})`;
    if (v > 0) {
      needsInf = true;
      return 'Json.Num(mh_pos_inf())';
    }
    needsNegInf = true;
    return 'Json.Num(mh_neg_inf())';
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
const appsLit = (apps) => `[${apps.map(lit).join(', ')}]`;

function opLines(op, exp, idx, lines) {
  const now = op.now !== undefined ? op.now : 0;
  const threw = exp.result && typeof exp.result === 'object' && 'threw' in exp.result;
  lines.push('    backend.clear_log()');
  lines.push(`    let sb_${idx} = hb.sync_count`);
  lines.push(`    let sh_${idx} = hh.sync_count`);
  const mod = op.op.endsWith('B') ? 'hb' : op.op.endsWith('H') ? 'hh' : null;
  switch (op.op) {
    case 'loadB':
    case 'loadH':
      lines.push(
        `    assert json_canonical(Json.Arr(history_load(${mod}, mut backend))) == ${lit(exp.result.canon)}`,
      );
      break;
    case 'addB':
    case 'addH': {
      const session = jsonExpr(JSON.parse(op.sessionText));
      lines.push(`    let got_id_${idx} = history_add(mut ${mod}, mut backend, ${session}, ${now})`);
      lines.push(`    assert got_id_${idx} == ${lit(exp.result)}`);
      break;
    }
    case 'updateB':
    case 'updateH':
    case 'removeB':
    case 'removeH': {
      const isUpdate = op.op.startsWith('update');
      const call = isUpdate
        ? `history_update(mut ${mod}, mut backend, ${lit(op.id)}, ${jsonExpr(JSON.parse(op.updatesText))})`
        : `history_remove(mut ${mod}, mut backend, ${lit(op.id)})`;
      if (threw) {
        lines.push(`    let threw_${idx} = match try ${call} {`);
        lines.push('        .Ok(_) => false');
        lines.push('        .Err(_) => true');
        lines.push('    }');
        lines.push(`    assert threw_${idx}`);
      } else {
        lines.push(`    ${call}?`);
      }
      break;
    }
    case 'clearB':
    case 'clearH':
      lines.push(`    history_clear(mut ${mod}, mut backend)`);
      break;
    case 'dispatchB':
    case 'dispatchH':
      lines.push(`    history_dispatch_sync(mut ${mod})`);
      break;
    case 'streaksB':
    case 'streaksH': {
      const fn = op.op === 'streaksB' ? 'breathing_streaks' : 'hydro_streaks';
      const parsed = JSON.parse(op.entriesText);
      if (!Array.isArray(parsed)) throw new Error(`entriesText no es un array: ${op.entriesText}`);
      const entries = `[${parsed.map(jsonExpr).join(', ')}]`;
      const call = `${fn}(${entries}, ${now}, mh_offset_at, mh_offset_min)`;
      if (threw) {
        lines.push(`    let threw_${idx} = match try ${call} {`);
        lines.push('        .Ok(_) => false');
        lines.push('        .Err(_) => true');
        lines.push('    }');
        lines.push(`    assert threw_${idx}`);
      } else {
        lines.push(`    let (cur_${idx}, lon_${idx}) = ${call}?`);
        lines.push(`    assert cur_${idx} == ${exp.result.current}`);
        lines.push(`    assert lon_${idx} == ${exp.result.longest}`);
      }
      break;
    }
    case 'bestRetention': {
      const ev = `ev_${idx}`;
      lines.push(`    let ${ev} = StoreEvents.new()`);
      const call = `historical_best_retention(mut backend, ${now}, mh_offset_at, mh_offset_min, mut ${ev})`;
      if (threw) {
        lines.push(`    let threw_${idx} = match try ${call} {`);
        lines.push('        .Ok(_) => false');
        lines.push('        .Err(_) => true');
        lines.push('    }');
        lines.push(`    assert threw_${idx}`);
      } else {
        lines.push(`    let got_${idx} = ${call}?`);
        if (exp.result === 'NaN') {
          lines.push(`    assert mh_is_nan(got_${idx})`);
        } else if (exp.result === 'Infinity') {
          lines.push(`    assert got_${idx} == mh_pos_inf()`);
          needsInf = true;
        } else if (exp.result === '-Infinity') {
          lines.push(`    assert got_${idx} == mh_neg_inf()`);
          needsNegInf = true;
        } else {
          lines.push(`    assert got_${idx} == ${fmtNum(exp.result)}`);
        }
      }
      const evExp = exp.events;
      lines.push(
        `    assert_mh_events(${ev}, ${evExp['zen-badge-unlocked']}, ${evExp['zen-sync']}, ${evExp['zen-store-update']})`,
      );
      break;
    }
    default:
      throw new Error(`op de modulehistory desconocida en el dorado: ${op.op}`);
  }
  lines.push(`    assert_mh_log(backend.log_entries(), ${writesLit(exp.writes)})`);
  lines.push(
    `    assert_mh_apps(mh_apps_since(hb, sb_${idx}, hh, sh_${idx}), ${appsLit(exp.syncApps)})`,
  );
}

function scenarioTest(sc, idx) {
  const dev = sc.deviation || null;
  const lines = [`test "modulehistory ${nn(idx)}: ${esc(sc.name)}" {`];
  if (dev) {
    lines.push(`    // DESVIACIÓN DECLARADA (${dev.finding}): este test afirma el comportamiento`);
    lines.push('    // del PORTE declarado en el fichero de casos, no el del oráculo; el del');
    lines.push('    // oráculo queda registrado en el dorado (ops y final del escenario).');
    lines.push(`    // ${dev.note}`);
  }
  lines.push('    let inner = MemStore.new()');
  for (const [k, v] of sc.seed || []) {
    lines.push(`    inner.set_item(${lit(k)}, ${lit(v)})?`);
  }
  const f = sc.faults || {};
  lines.push(
    `    let backend = LogStore.new(move inner, ${fl(f.get)}, ${fl(f.set)}, ${fl(f.remove)}, ${fl(f.setOnce)})`,
  );
  lines.push('    let hb = new_breathing_history()');
  lines.push('    let hh = new_hydro_history()');
  const expectedOps = dev ? dev.portOps : sc.ops;
  sc.ops.forEach((op, i) => {
    if (!expectedOps[i]) throw new Error(`escenario "${sc.name}": falta el portOps ${i} de la desviación`);
    opLines(op, expectedOps[i], i, lines);
  });
  const fin = dev && dev.portFinal ? dev.portFinal : sc.final;
  lines.push(`    assert_mh_entries(backend.entries(), ${entriesLit(fin)})`);
  lines.push('}', '');
  return lines;
}

// Los tests se construyen antes que la cabecera porque
// jsonExpr anota si hacen falta los ayudantes de infinito.
const body = [];
g.scenarios.forEach((sc, i) => body.push(...scenarioTest(sc, i)));

const lines = [
  '/// GENERATED by harness/gen_modulehistory_tests.mjs — do not edit by hand.',
  `/// Parity goldens for the per-module history bindings (${g.source} and the hydro`,
  '/// twin), produced by running the REAL oracle TS in composition (breathing/history.ts',
  '/// and hydro/history.ts over historyStore.ts, storage.ts, streak.ts and zenStore.ts)',
  '/// in a child process with a fixed timezone, a frozen per-op clock, a recording mock',
  '/// with fault injection and an event boundary that records the subapp-sync app list.',
  '/// Each test asserts, per op, the result, the exact write log and the dispatched app',
  '/// list (from the sync_count deltas of the bindings), plus the final backend state;',
  '/// the zen-* event counters are asserted on the bestRetention ops, where the port',
  '/// threads a StoreEvents through the internal store load.',
  `/// Oracle: ${g.oracle} @ ${g.oracle_sha}.`,
  'namespace zenblood',
  '',
  '/// Compara dos fotos de estado (pares en orden de inserción).',
  'priv fn assert_mh_entries(actual: Vec<(str, str)>, expected: Vec<(str, str)>) {',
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
  'priv fn assert_mh_log(actual: Vec<(str, Option<str>)>, expected: Vec<(str, Option<str>)>) {',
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
  '/// La lista de apps despachadas desde una foto de los dos',
  '/// sync_count: tantas copias del nombre de app de cada',
  '/// módulo como despachos suyos haya habido. Una op solo',
  '/// despacha su propio módulo (y bestRetention no despacha',
  '/// ninguno: su load es lectura), así que el orden entre',
  '/// módulos no se ejercita.',
  'priv fn mh_apps_since(hb: ModuleHistory, before_b: u64, hh: ModuleHistory, before_h: u64) -> Vec<str> {',
  '    let apps: Vec<str> = Vec.new()',
  '    let i: u64 = 0',
  '    while i < hb.sync_count - before_b {',
  '        apps.push(BREATHING_APP.clone())',
  '        i += 1',
  '    }',
  '    i = 0',
  '    while i < hh.sync_count - before_h {',
  '        apps.push(HYDRO_APP.clone())',
  '        i += 1',
  '    }',
  '    apps',
  '}',
  '',
  '/// Compara dos listas de apps despachadas, en orden.',
  'priv fn assert_mh_apps(actual: Vec<str>, expected: Vec<str>) {',
  '    assert actual.len() == expected.len()',
  '    let i: u64 = 0',
  '    while i < expected.len() {',
  '        assert actual[i] == expected[i]',
  '        i += 1',
  '    }',
  '}',
  '',
  '/// Los tres contadores de la frontera de eventos del store',
  '/// (solo las ops bestRetention la enhebran).',
  'priv fn assert_mh_events(ev: StoreEvents, badge: u64, sync: u64, upd: u64) {',
  '    assert ev.badge_unlocked == badge',
  '    assert ev.sync == sync',
  '    assert ev.store_update == upd',
  '}',
  '',
  '/// El NaN como valor: un f64 que no es igual a sí mismo.',
  'priv fn mh_is_nan(x: f64) -> bool {',
  '    x != x',
  '}',
  '',
  '/// El resolvedor de Europe/Madrid de los tests de módulo,',
  '/// en SEGUNDOS (el del saneado de L-06, que parse_date_ms',
  '/// consume): antes de 1901, la hora media local (-884 s);',
  '/// de 1901 a 1995, +1 h (el corpus solo trae fechas locales',
  '/// de invierno en ese tramo); desde 1996, la regla UE.',
  'priv fn mh_offset_at(utc_ms: i64) -> i64 {',
  '    if utc_ms < -2177452800000 {',
  '        -884',
  '    } else if utc_ms < 820857600000 {',
  '        3600',
  '    } else if mh_is_cest(utc_ms) {',
  '        7200',
  '    } else {',
  '        3600',
  '    }',
  '}',
  '',
  '/// El mismo resolvedor en MINUTOS (el de la racha de L-03).',
  'priv fn mh_offset_min(utc_ms: f64) -> f64 {',
  '    let ms = utc_ms.floor().to_i64()',
  '    if ms < 820857600000 {',
  '        60.0',
  '    } else if mh_is_cest(ms) {',
  '        120.0',
  '    } else {',
  '        60.0',
  '    }',
  '}',
  '',
  'priv fn mh_is_cest(utc_ms: i64) -> bool {',
  '    let (y, _, _) = civil_from_days(floor_div(utc_ms, 86400000))',
  '    let start = mh_last_sunday_ms(y, 3)',
  '    let end = mh_last_sunday_ms(y, 10)',
  '    utc_ms >= start && utc_ms < end',
  '}',
  '',
  '/// El instante (01:00 UTC) del último domingo del mes dado.',
  'priv fn mh_last_sunday_ms(y: i64, month: i64) -> i64 {',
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
    'priv fn mh_pos_inf() -> f64 {',
    '    let zero = 0.0',
    '    1.0 / zero',
    '}',
    '',
  );
}
if (needsNegInf) {
  lines.push(
    '/// El infinito negativo como f64 (ver mh_pos_inf).',
    'priv fn mh_neg_inf() -> f64 {',
    '    let zero = 0.0',
    '    -1.0 / zero',
    '}',
    '',
  );
}
lines.push(...body);
fs.writeFileSync(outPath, lines.join('\n'));
const totalOps = g.scenarios.reduce((n, s) => n + s.ops.length, 0);
console.log(`modulehistory: ${g.scenarios.length} tests, ${totalOps} operaciones -> ${outPath}`);
