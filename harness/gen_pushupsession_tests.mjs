/**
 * Generador de tests Blood desde los dorados de
 * pushupsession (S-04).
 *
 * Convierte harness/goldens/pushupsession.json (salida del
 * modo "pushupsession" de gen-goldens.mjs) en
 * src/pushup_session_tests.blood: un test por escenario.
 *
 * Cada test siembra un MemStore con los pares del dorado,
 * lo envuelve en el LogStore de la casa con los fallos del
 * escenario, crea la máquina (pushup_session_new) y
 * reproduce la secuencia de operaciones — la primera es
 * siempre el montaje, que además fija las props del
 * escenario (isOpen y el diccionario como Json) —
 * afirmando por op: la foto del estado (json_stringify
 * contra la forma plana del dorado, texto visible
 * incluido), la lista de señales de la op (audio y
 * servicio nativo, en su orden compartido), los DELTAS de
 * los cuatro contadores de eventos y el REGISTRO de
 * escrituras de la op. Al final, la foto ordenada del
 * backend.
 *
 * La composición con el store (el record del finish)
 * recibe los resolvedores de Europe/Madrid de los tests
 * del store (pu_offset_at en SEGUNDOS para el saneado de
 * L-06; pu_offset_min en MINUTOS para la racha de L-08),
 * espejados aquí con prefijo propio.
 *
 * DESVIACIONES: si un escenario trae bloque "deviation"
 * {finding, note, portOps, portFinal}, el test afirma los
 * portOps/portFinal declarados — el comportamiento del
 * PORTE — y el del oráculo queda registrado en el dorado.
 * Las ops de esta máquina no fallan (ninguna pieza de la
 * composición lanza sobre el dominio saneado): un portOps
 * con {failed} o un dorado con {threw} no son expresables
 * aquí y el generador los rechaza en voz alta.
 *
 * Uso:
 *   node gen_pushupsession_tests.mjs <goldens.json> <out_tests.blood>
 */
import fs from 'node:fs';

const [goldensPath, outPath] = process.argv.slice(2);
if (!goldensPath || !outPath) {
  console.error('uso: node gen_pushupsession_tests.mjs <goldens.json> <out.blood>');
  process.exit(2);
}
const g = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
if (g.mode !== 'pushupsession') {
  console.error(`se esperaban dorados en modo pushupsession, llegó modo ${g.mode}`);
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

// El diccionario del escenario como Json de Blood: un Obj
// con los pares en el orden del caso ({} si no hay).
const dictLit = (dict) => {
  const fields = Object.entries(dict || {}).map(
    ([k, v]) => `JsonField { key: ${lit(k)}, value: Json.Str(${lit(v)}) }`,
  );
  return `Json.Obj([${fields.join(', ')}])`;
};

function opCall(op, effPerf, effNow, sc) {
  const perf = fmtNum(effPerf);
  const now = Math.trunc(effNow);
  const base = `mut session, mut backend, ${perf}, ${now}, pu_offset_at, pu_offset_min`;
  switch (op.op) {
    case 'mount':
      return `pushup_mount(${base}, ${sc.isOpen === false ? 'false' : 'true'}, ${dictLit(sc.langDict)})`;
    case 'open':
      return `pushup_open(${base})`;
    case 'closeProp':
      return `pushup_close_prop(${base})`;
    case 'backdrop':
      return `pushup_backdrop(${base})`;
    case 'escape':
      return `pushup_escape(${base})`;
    case 'closeButton':
      return `pushup_close_button(${base})`;
    case 'ack':
      return `pushup_ack(${base})`;
    case 'start':
      return `pushup_start(${base})`;
    case 'tap':
      return `pushup_tap(${base})`;
    case 'tapKey':
      return `pushup_tap_key(${base}, ${lit(op.key)})`;
    case 'finish':
      return `pushup_finish(${base})`;
    case 'frame':
      return `pushup_frame(${base})`;
    default:
      throw new Error(`op desconocida en el dorado: ${op.op}`);
  }
}

function opLines(op, exp, idx, effPerf, effNow, sc, lines) {
  if (exp.result && typeof exp.result === 'object' && 'failed' in exp.result) {
    throw new Error(
      'un portOps con {failed} no es expresable en pushupsession: las ops de la máquina no fallan',
    );
  }
  if (exp.result && typeof exp.result === 'object' && 'threw' in exp.result) {
    throw new Error(
      'un dorado con {threw} no es expresable en pushupsession: el oráculo no lanza en este corpus',
    );
  }
  const ev = `evp${idx}`;
  lines.push('    backend.clear_log()');
  lines.push(`    let ${ev} = pushup_events(session)`);
  lines.push(`    ${opCall(op, effPerf, effNow, sc)}`);
  lines.push(
    `    assert json_stringify(pushup_snapshot(session)) == ${lit(JSON.stringify(exp.result))}`,
  );
  lines.push(
    `    assert json_stringify(Json.Arr(pushup_take_cues(mut session))) == ${lit(JSON.stringify(exp.cues))}`,
  );
  const e = exp.events;
  lines.push(
    `    assert_pu_events(session, ${ev}, ${e['zen-badge-unlocked']}, ${e['zen-sync']}, ${e['zen-store-update']}, ${e['subapp-sync']})`,
  );
  lines.push(`    assert_pu_log(backend.log_entries(), ${writesLit(exp.writes)})`);
}

function scenarioTest(sc, idx) {
  const dev = sc.deviation || null;
  const lines = [`test "pushupsession ${nn(idx)}: ${esc(sc.name)}" {`];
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
  lines.push('    let session = pushup_session_new()');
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
    opLines(op, expectedOps[i], i, effPerf, effNow, sc, lines);
  });
  const fin = dev && dev.portFinal ? dev.portFinal : sc.final;
  lines.push(`    assert_pu_entries(backend.entries(), ${entriesLit(fin)})`);
  lines.push('}', '');
  return lines;
}

const body = [];
g.scenarios.forEach((sc, i) => body.push(...scenarioTest(sc, i)));

const lines = [
  '/// GENERATED by harness/gen_pushupsession_tests.mjs — do not edit by hand.',
  `/// Parity goldens for the push-up apnea test engine inside PushUpModal (${g.source}),`,
  '/// produced by running the REAL oracle TSX in composition over zenStore/storage',
  '/// in a child process with a fixed timezone, a minimal React double with hook',
  '/// slots and dependency-driven effects, the rendered JSX tree materialized by a',
  '/// jsx-runtime stub so the ops fire the real handlers (the phase button found by',
  '/// its resolved text, the count circle, the Dialog onOpenChange, the',
  '/// DialogContent onEscapeKeyDown), the harness acting as the parent that owns',
  '/// the isOpen/onClose/langDict props, two injected clocks per op',
  '/// (performance.now() for the mark-driven engine and a frozen Date), the audio',
  '/// and native services intercepted as one ordered cue log, and a recording mock',
  '/// with fault injection.',
  '/// Each test asserts, per op, the state snapshot read from the hook slots',
  '/// (flat JSON form, visible text included), the cue list, the event counter',
  '/// deltas and the exact write log, plus the final backend state.',
  `/// Oracle: ${g.oracle} @ ${g.oracle_sha}.`,
  'namespace zenblood',
  '',
  '/// Compara dos fotos de estado (pares en orden de inserción).',
  'priv fn assert_pu_entries(actual: Vec<(str, str)>, expected: Vec<(str, str)>) {',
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
  'priv fn assert_pu_log(actual: Vec<(str, Option<str>)>, expected: Vec<(str, Option<str>)>) {',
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
  '/// Los deltas de los cuatro contadores de eventos de la',
  '/// sesión desde la foto `before`: badge-unlocked,',
  '/// zen-sync, store-update y subapp-sync (siempre cero',
  '/// aquí).',
  'priv fn assert_pu_events(',
  '    s: PushUpSession,',
  '    before: PushUpEvents,',
  '    bu: u64,',
  '    zs: u64,',
  '    su: u64,',
  '    sub: u64,',
  ') {',
  '    let now = pushup_events(s)',
  '    assert now.badge_unlocked - before.badge_unlocked == bu',
  '    assert now.sync - before.sync == zs',
  '    assert now.store_update - before.store_update == su',
  '    assert now.subapp_sync - before.subapp_sync == sub',
  '}',
  '',
  '/// El resolvedor de Europe/Madrid de los tests del store,',
  '/// en SEGUNDOS (el del saneado de L-06): antes de 1901, la',
  '/// hora media local (-884 s); de 1901 a 1995, +1 h (el',
  '/// corpus solo trae fechas locales de invierno en ese',
  '/// tramo); desde 1996, la regla UE.',
  'priv fn pu_offset_at(utc_ms: i64) -> i64 {',
  '    if utc_ms < -2177452800000 {',
  '        -884',
  '    } else if utc_ms < 820857600000 {',
  '        3600',
  '    } else if pu_is_cest(utc_ms) {',
  '        7200',
  '    } else {',
  '        3600',
  '    }',
  '}',
  '',
  '/// El mismo resolvedor en MINUTOS (el de la racha de',
  '/// L-08).',
  'priv fn pu_offset_min(utc_ms: f64) -> f64 {',
  '    let ms = utc_ms.floor().to_i64()',
  '    if ms < 820857600000 {',
  '        60.0',
  '    } else if pu_is_cest(ms) {',
  '        120.0',
  '    } else {',
  '        60.0',
  '    }',
  '}',
  '',
  'priv fn pu_is_cest(utc_ms: i64) -> bool {',
  '    let (y, _, _) = civil_from_days(floor_div(utc_ms, 86400000))',
  '    let start = pu_last_sunday_ms(y, 3)',
  '    let end = pu_last_sunday_ms(y, 10)',
  '    utc_ms >= start && utc_ms < end',
  '}',
  '',
  '/// El instante (01:00 UTC) del último domingo del mes dado.',
  'priv fn pu_last_sunday_ms(y: i64, month: i64) -> i64 {',
  '    let z = days_from_civil(y, month, 31)',
  '    let dow = ((z % 7) + 11) % 7',
  '    (z - dow) * 86400000 + 3600000',
  '}',
  '',
];
lines.push(...body);
fs.writeFileSync(outPath, lines.join('\n'));
const totalOps = g.scenarios.reduce((n, s) => n + s.ops.length, 0);
console.log(`pushupsession: ${g.scenarios.length} tests, ${totalOps} operaciones -> ${outPath}`);
