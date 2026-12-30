/**
 * Generador de tests Blood desde los dorados de
 * breathingsession (S-01).
 *
 * Convierte harness/goldens/breathingsession.json (salida
 * del modo "breathingsession" de gen-goldens.mjs) en
 * src/breathing_session_tests.blood: un test por escenario.
 *
 * Cada test siembra un MemStore con los pares del dorado,
 * lo envuelve en el LogStore de la casa con los fallos del
 * escenario, crea la máquina (breathing_session_new, con
 * los resolvedores de Europe/Madrid del propio fichero) y
 * reproduce la secuencia de operaciones — la primera es
 * siempre el montaje — afirmando por op: la foto del
 * estado (json_stringify contra la forma plana del
 * dorado), la lista de señales de audio de la op, los
 * DELTAS de los cinco contadores de eventos y el REGISTRO
 * de escrituras de la op. Al final, la foto ordenada del
 * backend.
 *
 * DESVIACIONES: si un escenario trae bloque "deviation"
 * {finding, note, portOps, portFinal}, el test afirma los
 * portOps/portFinal declarados — el comportamiento del
 * PORTE — y el del oráculo queda registrado en el dorado.
 * En la op cuyo portOps trae {failed: "NullEntry"} la
 * llamada va envuelta en try y se afirma el fallo por el
 * canal HistoryFault, con la foto, las señales, los
 * eventos y las escrituras de DESPUÉS del fallo.
 *
 * Uso:
 *   node gen_breathingsession_tests.mjs <goldens.json> <out_tests.blood>
 */
import fs from 'node:fs';

const [goldensPath, outPath] = process.argv.slice(2);
if (!goldensPath || !outPath) {
  console.error('uso: node gen_breathingsession_tests.mjs <goldens.json> <out.blood>');
  process.exit(2);
}
const g = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
if (g.mode !== 'breathingsession') {
  console.error(`se esperaban dorados en modo breathingsession, llegó modo ${g.mode}`);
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

const fl = (xs) => `[${(xs || []).map(lit).join(', ')}]`;
const entriesLit = (pairs) =>
  `[${pairs.map(([k, v]) => `(${lit(k)}, ${lit(v)})`).join(', ')}]`;
const writesLit = (writes) =>
  `[${writes
    .map((w) => (w[0] === 'set' ? `(${lit(w[1])}, .Some(${lit(w[2])}))` : `(${lit(w[1])}, .None)`))
    .join(', ')}]`;

function opCall(op, effPerf, effNow) {
  const perf = fmtNum(effPerf);
  const now = Math.trunc(effNow);
  const base = `mut session, mut backend, ${perf}, ${now}, bs_offset_at, bs_offset_min`;
  switch (op.op) {
    case 'mount':
      return `breathing_mount(${base})`;
    case 'start':
      return `breathing_start(${base})`;
    case 'frame':
      return `breathing_frame(${base})`;
    case 'togglePause':
      return `breathing_toggle_pause(${base})`;
    case 'guard':
      return op.exit
        ? `breathing_guard_exit(${base})`
        : `breathing_guard_pause(${base}, ${op.pause ? 'true' : 'false'})`;
    case 'skip':
      return `breathing_skip_to_retention(${base})`;
    case 'finishRetention':
      return `breathing_finish_retention(${base})`;
    case 'finishRecovery':
      return `breathing_finish_recovery(${base})`;
    case 'finishEarly':
      return `breathing_finish_early(${base})`;
    case 'reset':
      return `breathing_reset(${base})`;
    case 'showStats':
      return `breathing_show_stats(${base})`;
    case 'hideStats':
      return `breathing_hide_stats(${base})`;
    default:
      throw new Error(`op desconocida en el dorado: ${op.op}`);
  }
}

function opLines(op, exp, idx, effPerf, effNow, lines) {
  const ev = `evb${idx}`;
  lines.push('    backend.clear_log()');
  lines.push(`    let ${ev} = breathing_events(session)`);
  const failed = exp.result && typeof exp.result === 'object' && 'failed' in exp.result;
  if (failed) {
    lines.push(`    let threw_${idx} = match try ${opCall(op, effPerf, effNow)} {`);
    lines.push('        .Ok(_) => false');
    lines.push('        .Err(_) => true');
    lines.push('    }');
    lines.push(`    assert threw_${idx}`);
  } else {
    lines.push(`    ${opCall(op, effPerf, effNow)}?`);
    lines.push(
      `    assert json_stringify(breathing_snapshot(session)) == ${lit(JSON.stringify(exp.result))}`,
    );
  }
  lines.push(
    `    assert json_stringify(Json.Arr(breathing_take_cues(mut session))) == ${lit(JSON.stringify(exp.cues))}`,
  );
  const e = exp.events;
  lines.push(
    `    assert_bs_events(session, ${ev}, ${e['zen-session-state']}, ${e['subapp-sync']}, ${e['zen-sync']}, ${e['zen-badge-unlocked']}, ${e['zen-store-update']})`,
  );
  lines.push(`    assert_bs_log(backend.log_entries(), ${writesLit(exp.writes)})`);
}

function scenarioTest(sc, idx) {
  const dev = sc.deviation || null;
  const lines = [`test "breathingsession ${nn(idx)}: ${esc(sc.name)}" {`];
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
  lines.push('    let session = breathing_session_new(backend)');
  const expectedOps = dev ? dev.portOps : sc.ops;
  if (!expectedOps) {
    throw new Error(`escenario "${sc.name}": la desviación no trae portOps (¿medidos ya sobre el porte?)`);
  }
  // Los dos relojes del runner PERSISTEN entre ops (solo se
  // mueven cuando la op los trae): la llamada generada lleva
  // siempre el valor efectivo, como el arnés lo congela.
  let effPerf = 0;
  let effNow = 0;
  sc.ops.forEach((op, i) => {
    if (!expectedOps[i]) throw new Error(`escenario "${sc.name}": falta el registro ${i} esperado`);
    if (op.perf !== undefined) effPerf = op.perf;
    if (op.now !== undefined) effNow = op.now;
    opLines(op, expectedOps[i], i, effPerf, effNow, lines);
  });
  const fin = dev && dev.portFinal ? dev.portFinal : sc.final;
  lines.push(`    assert_bs_entries(backend.entries(), ${entriesLit(fin)})`);
  lines.push('}', '');
  return lines;
}

const body = [];
g.scenarios.forEach((sc, i) => body.push(...scenarioTest(sc, i)));

const lines = [
  '/// GENERATED by harness/gen_breathingsession_tests.mjs — do not edit by hand.',
  `/// Parity goldens for the breathing session engine of useBreathingSession (${g.source}),`,
  '/// produced by running the REAL oracle TS in composition over config/history/',
  '/// historyStore/storage/streak/zenStore in a child process with a fixed timezone,',
  '/// two injected clocks per op (performance.now() for the mark-driven loops and a',
  '/// frozen Date), a minimal React double with hook slots and dependency-driven',
  '/// effects, the audio module intercepted as a cue recorder and a recording mock',
  '/// with fault injection. Each test asserts, per op, the returned state snapshot',
  '/// (flat JSON form), the audio cue list, the event counter deltas and the exact',
  '/// write log, plus the final backend state.',
  `/// Oracle: ${g.oracle} @ ${g.oracle_sha}.`,
  'namespace zenblood',
  '',
  '/// Compara dos fotos de estado (pares en orden de inserción).',
  'priv fn assert_bs_entries(actual: Vec<(str, str)>, expected: Vec<(str, str)>) {',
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
  'priv fn assert_bs_log(actual: Vec<(str, Option<str>)>, expected: Vec<(str, Option<str>)>) {',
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
  '/// Los deltas de los cinco contadores de eventos de la',
  '/// sesión desde la foto `before`: session-state,',
  '/// subapp-sync, zen-sync, badge-unlocked y store-update.',
  'priv fn assert_bs_events(s: BreathingSession, before: BreathingEvents, ss: u64, sub: u64, zs: u64, badge: u64, upd: u64) {',
  '    let now = breathing_events(s)',
  '    assert now.session_state - before.session_state == ss',
  '    assert now.subapp_sync - before.subapp_sync == sub',
  '    assert now.zen_sync - before.zen_sync == zs',
  '    assert now.badge_unlocked - before.badge_unlocked == badge',
  '    assert now.store_update - before.store_update == upd',
  '}',
  '',
  '/// El resolvedor de Europe/Madrid de los tests de la',
  '/// sesión, en SEGUNDOS (el del saneado de L-06): antes de',
  '/// 1901, la hora media local (-884 s); de 1901 a 1995,',
  '/// +1 h (el corpus solo trae fechas locales de invierno',
  '/// en ese tramo); desde 1996, la regla UE.',
  'priv fn bs_offset_at(utc_ms: i64) -> i64 {',
  '    if utc_ms < -2177452800000 {',
  '        -884',
  '    } else if utc_ms < 820857600000 {',
  '        3600',
  '    } else if bs_is_cest(utc_ms) {',
  '        7200',
  '    } else {',
  '        3600',
  '    }',
  '}',
  '',
  '/// El mismo resolvedor en MINUTOS (el de la racha de',
  '/// L-08 y el mejor histórico de L-11).',
  'priv fn bs_offset_min(utc_ms: f64) -> f64 {',
  '    let ms = utc_ms.floor().to_i64()',
  '    if ms < 820857600000 {',
  '        60.0',
  '    } else if bs_is_cest(ms) {',
  '        120.0',
  '    } else {',
  '        60.0',
  '    }',
  '}',
  '',
  'priv fn bs_is_cest(utc_ms: i64) -> bool {',
  '    let (y, _, _) = civil_from_days(floor_div(utc_ms, 86400000))',
  '    let start = bs_last_sunday_ms(y, 3)',
  '    let end = bs_last_sunday_ms(y, 10)',
  '    utc_ms >= start && utc_ms < end',
  '}',
  '',
  '/// El instante (01:00 UTC) del último domingo del mes dado.',
  'priv fn bs_last_sunday_ms(y: i64, month: i64) -> i64 {',
  '    let z = days_from_civil(y, month, 31)',
  '    let dow = ((z % 7) + 11) % 7',
  '    (z - dow) * 86400000 + 3600000',
  '}',
  '',
];
lines.push(...body);
fs.writeFileSync(outPath, lines.join('\n'));
const totalOps = g.scenarios.reduce((n, s) => n + s.ops.length, 0);
console.log(`breathingsession: ${g.scenarios.length} tests, ${totalOps} operaciones -> ${outPath}`);
