/**
 * Generador de tests Blood desde los dorados de
 * hydrosession (S-02).
 *
 * Convierte harness/goldens/hydrosession.json (salida del
 * modo "hydrosession" de gen-goldens.mjs) en
 * src/hydro_session_tests.blood: un test por escenario.
 *
 * Cada test siembra un MemStore con los pares del dorado,
 * lo envuelve en el LogStore de la casa con los fallos del
 * escenario, crea la máquina (hydro_session_new) y
 * reproduce la secuencia de operaciones — la primera es
 * siempre el montaje — afirmando por op: la foto del
 * estado (json_stringify contra la forma plana del
 * dorado), la lista de señales de la op (audio y háptica,
 * en su orden), los DELTAS de los tres contadores de
 * eventos y el REGISTRO de escrituras de la op. Al final,
 * la foto ordenada del backend.
 *
 * DESVIACIONES: si un escenario trae bloque "deviation"
 * {finding, note, portOps, portFinal}, el test afirma los
 * portOps/portFinal declarados — el comportamiento del
 * PORTE — y el del oráculo queda registrado en el dorado.
 * Las ops de esta máquina no fallan (history_add no tiene
 * canal de fallo y ninguna otra pieza de la composición
 * lanza): un portOps con {failed} no es expresable aquí y
 * el generador lo rechaza en voz alta.
 *
 * Uso:
 *   node gen_hydrosession_tests.mjs <goldens.json> <out_tests.blood>
 */
import fs from 'node:fs';

const [goldensPath, outPath] = process.argv.slice(2);
if (!goldensPath || !outPath) {
  console.error('uso: node gen_hydrosession_tests.mjs <goldens.json> <out.blood>');
  process.exit(2);
}
const g = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
if (g.mode !== 'hydrosession') {
  console.error(`se esperaban dorados en modo hydrosession, llegó modo ${g.mode}`);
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
  const base = `mut session, mut backend, ${perf}, ${now}`;
  switch (op.op) {
    case 'mount':
      return `hydro_mount(${base})`;
    case 'start':
      return `hydro_start(${base})`;
    case 'tick':
      return `hydro_tick(${base})`;
    case 'togglePlaying':
      return `hydro_toggle_playing(${base})`;
    case 'guard':
      return op.exit
        ? `hydro_guard_exit(${base})`
        : `hydro_guard_pause(${base}, ${op.pause ? 'true' : 'false'})`;
    case 'skip':
      return `hydro_skip(${base})`;
    case 'finishEarly':
      return `hydro_finish_early(${base})`;
    case 'stop':
      return `hydro_stop(${base})`;
    case 'reset':
      return `hydro_reset(${base})`;
    case 'showStats':
      return `hydro_show_stats(${base})`;
    case 'hideStats':
      return `hydro_hide_stats(${base})`;
    default:
      throw new Error(`op desconocida en el dorado: ${op.op}`);
  }
}

function opLines(op, exp, idx, effPerf, effNow, lines) {
  if (exp.result && typeof exp.result === 'object' && 'failed' in exp.result) {
    throw new Error(
      'un portOps con {failed} no es expresable en hydrosession: las ops de la máquina no fallan',
    );
  }
  const ev = `evh${idx}`;
  lines.push('    backend.clear_log()');
  lines.push(`    let ${ev} = hydro_events(session)`);
  lines.push(`    ${opCall(op, effPerf, effNow)}`);
  lines.push(
    `    assert json_stringify(hydro_snapshot(session)) == ${lit(JSON.stringify(exp.result))}`,
  );
  lines.push(
    `    assert json_stringify(Json.Arr(hydro_take_cues(mut session))) == ${lit(JSON.stringify(exp.cues))}`,
  );
  const e = exp.events;
  lines.push(
    `    assert_hs_events(session, ${ev}, ${e['zen-session-state']}, ${e['subapp-sync']}, ${e['zen-sync']})`,
  );
  lines.push(`    assert_hs_log(backend.log_entries(), ${writesLit(exp.writes)})`);
}

function scenarioTest(sc, idx) {
  const dev = sc.deviation || null;
  const lines = [`test "hydrosession ${nn(idx)}: ${esc(sc.name)}" {`];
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
  lines.push('    let session = hydro_session_new(backend)');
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
  lines.push(`    assert_hs_entries(backend.entries(), ${entriesLit(fin)})`);
  lines.push('}', '');
  return lines;
}

const body = [];
g.scenarios.forEach((sc, i) => body.push(...scenarioTest(sc, i)));

const lines = [
  '/// GENERATED by harness/gen_hydrosession_tests.mjs — do not edit by hand.',
  `/// Parity goldens for the contrast session engine of useHydroSession (${g.source}),`,
  '/// produced by running the REAL oracle TS in composition over config/history/',
  '/// historyStore/storage/streak/translations in a child process with a fixed',
  '/// timezone, two injected clocks per op (performance.now() for the mark-driven',
  '/// interval body and a frozen Date), a minimal React double with hook slots and',
  '/// dependency-driven effects, the interval reduced to tick ops, the audio module',
  '/// intercepted as a cue recorder and a recording mock with fault injection.',
  '/// Each test asserts, per op, the returned state snapshot (flat JSON form), the',
  '/// cue list (audio and haptics, in order), the event counter deltas and the',
  '/// exact write log, plus the final backend state.',
  `/// Oracle: ${g.oracle} @ ${g.oracle_sha}.`,
  'namespace zenblood',
  '',
  '/// Compara dos fotos de estado (pares en orden de inserción).',
  'priv fn assert_hs_entries(actual: Vec<(str, str)>, expected: Vec<(str, str)>) {',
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
  'priv fn assert_hs_log(actual: Vec<(str, Option<str>)>, expected: Vec<(str, Option<str>)>) {',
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
  '/// Los deltas de los tres contadores de eventos de la',
  '/// sesión desde la foto `before`: session-state,',
  '/// subapp-sync y zen-sync (este motor no toca el store:',
  '/// ni badge-unlocked ni store-update salen de él).',
  'priv fn assert_hs_events(s: HydroSession, before: HydroEvents, ss: u64, sub: u64, zs: u64) {',
  '    let now = hydro_events(s)',
  '    assert now.session_state - before.session_state == ss',
  '    assert now.subapp_sync - before.subapp_sync == sub',
  '    assert now.zen_sync - before.zen_sync == zs',
  '}',
  '',
];
lines.push(...body);
fs.writeFileSync(outPath, lines.join('\n'));
const totalOps = g.scenarios.reduce((n, s) => n + s.ops.length, 0);
console.log(`hydrosession: ${g.scenarios.length} tests, ${totalOps} operaciones -> ${outPath}`);
