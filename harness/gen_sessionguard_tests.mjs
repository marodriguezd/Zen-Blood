/**
 * Generador de tests Blood desde los dorados de
 * sessionguard (S-05).
 *
 * Convierte harness/goldens/sessionguard.json (salida del
 * modo "sessionguard" de gen-goldens.mjs) en
 * src/session_guard_tests.blood: un test por escenario.
 *
 * Es el primer generador de COMPOSICIÓN de la repo: cada
 * test crea los tres motores reales ya portados (S-01
 * respiración, S-02 hidro, S-03 el reto) sobre UN backend
 * compartido (MemStore envuelto en el LogStore de la
 * casa) más el guardia (session_guard.blood), y reproduce
 * la secuencia de operaciones del dorado componiendo las
 * piezas como el oráculo las compone:
 *
 * - Las ops de motor llaman a la función del motor
 *   correspondiente (frame dispara el rAF de respiración
 *   Y el del reto: comparten la misma cola en el bus).
 * - Las ops de guardia llaman a la función del guardia;
 *   los despachos 'zen-pause-session' que la op emita se
 *   DRENAN del guardia (guard_take_events) y se ENTREGAN
 *   a los tres motores en el orden de registro de los
 *   listeners (burbuja, hidro, reto), como la difusión
 *   síncrona y total de window.dispatchEvent: {exit} a los
 *   tres guard_exit; {pause} a los guard_pause (el reto
 *   solo recibe el de pausa en verdadero: su listener
 *   ignora {pause:false} y el porte ni lo invoca).
 * - Tras CADA op se ALIMENTA al guardia con lo que los
 *   motores publicaron durante la op, como el listener
 *   del shell: si el contador session_state de un motor
 *   subió, su slot toma el active de su foto final; la
 *   señal inmersiva se alimenta en orden burbuja → hidro
 *   → reto cuando la fase cambió (los wrappers de
 *   respiración/hidro derivan de la fase: el porte no los
 *   cuenta y el arnés los detecta por el cambio, como el
 *   efecto [phase]) o cuando el contador session_active
 *   del reto subió (su wrapper sí sale de su contador).
 *   En el montaje NO se alimenta: en el oráculo los
 *   efectos de los hijos corren antes que los del padre
 *   y las publicaciones iniciales se pierden — el shell
 *   nace con los slots a false, como el guardia —.
 * - Y tras cada op (salvo el montaje) con un subapp-sync
 *   nuevo de respiración/hidro se reproduce la REACCIÓN
 *   de sync de la cáscara: la App re-despacha el aviso
 *   como 'zen-sync' y el loadStats del hub carga el
 *   store de L-07, cuya carga reconcilia los historiales
 *   de módulo aún no absorbidos (un registro fechado en
 *   la época exacta, 0 ms, NO se absorbe: cae en el
 *   saneado de la carga — `parseDateMs` del store exige
 *   ms > 0 en todas sus ramas, así que la época exacta es
 *   fecha inválida y el registro se descarta al
 *   reconciliar; rareza medida del oráculo). En
 *   Blood la reacción es la carga a pelo; la foto de
 *   stats que loadStats computa es de L-12.
 *
 * Se afirma por op: las CUATRO fotos (el guardia y los
 * tres motores, json_stringify contra el dorado), los
 * despachos del guardia (pauseEvents), la estela de
 * efectos de cáscara del guardia (shellFx: tabChange y
 * keep-awake en su orden real), los keep-awake PROPIOS
 * del reto filtrados de su lista de señales (challengeFx:
 * en el oráculo salen de su stub nativo separado; en
 * Blood, de las señales del motor), los DELTAS de eventos
 * del bus (state = la suma de los session_state de los
 * tres motores; active = cambios de fase de
 * burbuja/hidro más el delta session_active del reto,
 * con el montaje contando las tres publicaciones
 * iniciales), el REGISTRO de escrituras de la op (el
 * dorado ya viene filtrado de las claves de la cáscara) y,
 * en las ops back, el booleano que el manejador devuelve.
 * Al final, la foto ordenada del backend (filtrada igual).
 *
 * Los resolvedores de Europe/Madrid van espejados con
 * prefijo sg_ (offset_at en SEGUNDOS para el saneado de
 * L-06; offset_min en MINUTOS para las rachas), como en
 * los generadores de S-01/S-03.
 *
 * Sin desviaciones en la pieza: un dorado con {threw} o
 * un escenario con "deviation" no son expresables aquí y
 * el generador los rechaza en voz alta.
 *
 * Uso:
 *   node gen_sessionguard_tests.mjs <goldens.json> <out_tests.blood>
 */
import fs from 'node:fs';

const [goldensPath, outPath] = process.argv.slice(2);
if (!goldensPath || !outPath) {
  console.error('uso: node gen_sessionguard_tests.mjs <goldens.json> <out.blood>');
  process.exit(2);
}
const g = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
if (g.mode !== 'sessionguard') {
  console.error(`se esperaban dorados en modo sessionguard, llegó modo ${g.mode}`);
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

function opCalls(op, effPerf, effNow, idx, lines) {
  const perf = fmtNum(effPerf);
  const now = Math.trunc(effNow);
  const bb = `mut bub, mut backend, ${perf}, ${now}, sg_offset_at, sg_offset_min`;
  const hb = `mut hyd, mut backend, ${perf}, ${now}`;
  const cb = `mut cha, mut backend, ${perf}, ${now}, sg_offset_at, sg_offset_min`;
  switch (op.op) {
    case 'mount':
      lines.push(`    breathing_mount(${bb})?`);
      lines.push(`    hydro_mount(${hb})`);
      lines.push(`    challenge_mount(${cb})`);
      lines.push('    guard_mount(mut guard)');
      break;
    case 'selectTab':
      lines.push(`    guard_select_tab(mut guard, ${lit(op.tab)})`);
      break;
    case 'dashNav':
      lines.push(`    guard_dashboard_navigate(mut guard, ${lit(op.tab)})`);
      break;
    case 'modalConfirm':
      lines.push('    guard_confirm_exit(mut guard)');
      break;
    case 'modalCancel':
      lines.push('    guard_cancel_exit(mut guard)');
      break;
    case 'back':
      lines.push(`    let back${idx} = guard_back_button(mut guard)`);
      break;
    case 'headerRequest':
      lines.push('    guard_header_request_exit(mut guard)');
      break;
    case 'headerConfirm':
      lines.push('    guard_header_confirm_exit(mut guard)');
      break;
    case 'headerCancel':
      lines.push('    guard_header_cancel_exit(mut guard)');
      break;
    case 'bStart':
      lines.push(`    breathing_start(${bb})?`);
      break;
    case 'bTogglePause':
      lines.push(`    breathing_toggle_pause(${bb})?`);
      break;
    case 'bSkip':
      lines.push(`    breathing_skip_to_retention(${bb})?`);
      break;
    case 'bFinishRetention':
      lines.push(`    breathing_finish_retention(${bb})?`);
      break;
    case 'bFinishRecovery':
      lines.push(`    breathing_finish_recovery(${bb})?`);
      break;
    case 'bFinishEarly':
      lines.push(`    breathing_finish_early(${bb})?`);
      break;
    case 'bReset':
      lines.push(`    breathing_reset(${bb})?`);
      break;
    case 'bShowStats':
      lines.push(`    breathing_show_stats(${bb})?`);
      break;
    case 'bHideStats':
      lines.push(`    breathing_hide_stats(${bb})?`);
      break;
    case 'frame':
      // El rAF es UNA cola compartida: la comparten el
      // bucle de respiración y el del reto (orden de
      // montaje: respiración primero).
      lines.push(`    breathing_frame(${bb})?`);
      lines.push(`    challenge_frame(${cb})`);
      break;
    case 'tick':
      lines.push(`    hydro_tick(${hb})`);
      break;
    case 'hStart':
      lines.push(`    hydro_start(${hb})`);
      break;
    case 'hShowStats':
      lines.push(`    hydro_show_stats(${hb})`);
      break;
    case 'hTogglePlaying':
      lines.push(`    hydro_toggle_playing(${hb})`);
      break;
    case 'hSkip':
      lines.push(`    hydro_skip(${hb})`);
      break;
    case 'hFinishEarly':
      lines.push(`    hydro_finish_early(${hb})`);
      break;
    case 'hStop':
      lines.push(`    hydro_stop(${hb})`);
      break;
    case 'hReset':
      lines.push(`    hydro_reset(${hb})`);
      break;
    case 'hExitRequest':
      // El cableado literal de App.tsx:
      // onExitRequest={() => handleSelectTab('hub')}.
      lines.push('    guard_select_tab(mut guard, "hub")');
      break;
    case 'cSelectDay':
      lines.push(`    challenge_select_day(${cb}, ${Math.trunc(op.day)})`);
      break;
    case 'cPressStart':
      lines.push(`    challenge_press_start(${cb})`);
      break;
    case 'cAckSafety':
      lines.push(`    challenge_ack_safety(${cb})`);
      break;
    case 'cCancelSafety':
      lines.push(`    challenge_cancel_safety(${cb})`);
      break;
    case 'cTogglePlayPause':
      lines.push(`    challenge_toggle_play_pause(${cb})`);
      break;
    case 'cSkipPrep':
      lines.push(`    challenge_skip_prep(${cb})`);
      break;
    case 'cRequestExit':
      lines.push(`    challenge_request_exit(${cb})`);
      break;
    case 'cConfirmExit':
      lines.push(`    challenge_confirm_exit(${cb})`);
      break;
    case 'cCancelExit':
      lines.push(`    challenge_cancel_exit(${cb})`);
      break;
    case 'cReset':
      lines.push(`    challenge_reset(${cb}, ${op.confirm !== false ? 'true' : 'false'})`);
      break;
    default:
      throw new Error(`op desconocida en el dorado: ${op.op}`);
  }
}

function opLines(op, exp, idx, effPerf, effNow, lines) {
  if (exp.result && typeof exp.result === 'object' && 'threw' in exp.result) {
    throw new Error(
      'un dorado con {threw} no es expresable en sessionguard: el oráculo no lanza en este corpus',
    );
  }
  const perf = fmtNum(effPerf);
  const now = Math.trunc(effNow);
  const isMount = op.op === 'mount';
  lines.push('    backend.clear_log()');
  lines.push(`    let evb${idx} = breathing_events(bub)`);
  lines.push(`    let evh${idx} = hydro_events(hyd)`);
  lines.push(`    let evc${idx} = challenge_events(cha)`);
  opCalls(op, effPerf, effNow, idx, lines);
  if (op.op === 'back') {
    lines.push(`    assert back${idx} == ${exp.result.back ? 'true' : 'false'}`);
  }
  // La entrega del bus: drena los despachos del guardia
  // y los entrega a los tres motores en orden de
  // registro, como la difusión síncrona del oráculo.
  lines.push(
    `    let evs${idx} = sg_deliver(mut guard, mut bub, mut hyd, mut cha, mut backend, ${perf}, ${now})?`,
  );
  lines.push(
    `    assert json_stringify(Json.Arr(evs${idx})) == ${lit(JSON.stringify(exp.pauseEvents))}`,
  );
  // La reacción de sync de la cáscara (fuera del
  // montaje, donde sus listeners aún no existen): un
  // subapp-sync de respiración/hidro con type hace que
  // la App re-despache 'zen-sync' y que el loadStats del
  // hub cargue el store — y la carga RECONCILIA los
  // historiales de módulo aún no absorbidos (con sus
  // escrituras y su evaluación de insignias). En Blood
  // la reacción es la carga de L-07 a pelo: lo que
  // loadStats computa de más es la foto de L-12, ya
  // fijada en su pieza.
  if (!isMount) {
    lines.push(
      `    if breathing_events(bub).subapp_sync > evb${idx}.subapp_sync || hydro_events(hyd).subapp_sync > evh${idx}.subapp_sync { let _absorbed${idx} = load_wim_hof_store(mut backend, ${now}, sg_offset_at, sg_offset_min, mut StoreEvents.new()) }`,
    );
  }
  // La alimentación del shell tras la op (en el montaje
  // no: las publicaciones iniciales se pierden) y la
  // cuenta de despachos inmersivos de la op.
  lines.push(`    let bph${idx} = sg_str_field(breathing_snapshot(bub), "phase")`);
  lines.push(`    let hph${idx} = sg_str_field(hydro_snapshot(hyd), "phase")`);
  lines.push(`    let act${idx}: u64 = 0`);
  lines.push(`    if bph${idx} != prev_b_phase { act${idx} += 1 }`);
  lines.push(`    if hph${idx} != prev_h_phase { act${idx} += 1 }`);
  lines.push(
    `    act${idx} += challenge_events(cha).session_active - evc${idx}.session_active`,
  );
  if (!isMount) {
    lines.push(
      `    if breathing_events(bub).session_state > evb${idx}.session_state { guard_publish_state(mut guard, "bubble", sg_bubble_active(breathing_snapshot(bub))) }`,
    );
    lines.push(
      `    if hydro_events(hyd).session_state > evh${idx}.session_state { guard_publish_state(mut guard, "hydro", sg_hydro_active(hydro_snapshot(hyd))) }`,
    );
    lines.push(
      `    if challenge_events(cha).session_state > evc${idx}.session_state { guard_publish_state(mut guard, "challenge", sg_bool_field(challenge_snapshot(cha), "isSessionActive")) }`,
    );
    lines.push(
      `    if bph${idx} != prev_b_phase { guard_publish_active(mut guard, sg_bubble_active(breathing_snapshot(bub))) }`,
    );
    lines.push(
      `    if hph${idx} != prev_h_phase { guard_publish_active(mut guard, sg_hydro_active(hydro_snapshot(hyd))) }`,
    );
    lines.push(
      `    if challenge_events(cha).session_active > evc${idx}.session_active { guard_publish_active(mut guard, sg_bool_field(challenge_snapshot(cha), "isSessionActive")) }`,
    );
  }
  lines.push(`    prev_b_phase = bph${idx}`);
  lines.push(`    prev_h_phase = hph${idx}`);
  // Las fotos y las estelas.
  lines.push(
    `    assert json_stringify(Json.Arr(guard_take_fx(mut guard))) == ${lit(JSON.stringify(exp.shellFx))}`,
  );
  lines.push(
    `    assert json_stringify(Json.Arr(sg_keep_awake_fx(challenge_take_cues(mut cha)))) == ${lit(JSON.stringify(exp.challengeFx))}`,
  );
  lines.push(
    `    assert json_stringify(guard_snapshot(guard)) == ${lit(JSON.stringify(exp.result.guard))}`,
  );
  lines.push(
    `    assert json_stringify(breathing_snapshot(bub)) == ${lit(JSON.stringify(exp.result.bubble))}`,
  );
  lines.push(
    `    assert json_stringify(hydro_snapshot(hyd)) == ${lit(JSON.stringify(exp.result.hydro))}`,
  );
  lines.push(
    `    assert json_stringify(challenge_snapshot(cha)) == ${lit(JSON.stringify(exp.result.challenge))}`,
  );
  lines.push(
    `    assert (breathing_events(bub).session_state - evb${idx}.session_state) + (hydro_events(hyd).session_state - evh${idx}.session_state) + (challenge_events(cha).session_state - evc${idx}.session_state) == ${exp.events.state}`,
  );
  lines.push(`    assert act${idx} == ${exp.events.active}`);
  lines.push(`    assert_sg_log(backend.log_entries(), ${writesLit(exp.writes)})`);
}

function scenarioTest(sc, idx) {
  if (sc.deviation) {
    throw new Error(
      `escenario "${sc.name}": sessionguard no declara desviaciones; un "deviation" no es expresable`,
    );
  }
  const lines = [`test "sessionguard ${nn(idx)}: ${esc(sc.name)}" {`];
  lines.push('    let inner = MemStore.new()');
  for (const [k, v] of sc.seed || []) {
    lines.push(`    inner.set_item(${lit(k)}, ${lit(v)})?`);
  }
  const f = sc.faults || {};
  lines.push(
    `    let backend = LogStore.new(move inner, ${fl(f.get)}, ${fl(f.set)}, ${fl(f.remove)}, ${fl(f.setOnce)})`,
  );
  lines.push('    let bub = breathing_session_new(backend)');
  lines.push('    let hyd = hydro_session_new(backend)');
  lines.push('    let cha = challenge_session_new()');
  lines.push('    let guard = guard_new()');
  lines.push('    let prev_b_phase = ""');
  lines.push('    let prev_h_phase = ""');
  // Los dos relojes del runner PERSISTEN entre ops (solo
  // se mueven cuando la op los trae): la llamada generada
  // lleva siempre el valor efectivo, como el arnés lo
  // congela.
  let effPerf = 0;
  let effNow = 0;
  sc.ops.forEach((op, i) => {
    if (op.perf !== undefined) effPerf = op.perf;
    if (op.now !== undefined) effNow = op.now;
    opLines(op, op, i, effPerf, effNow, lines);
  });
  lines.push(`    assert_sg_entries(sg_public_entries(backend.entries()), ${entriesLit(sc.final)})`);
  lines.push('}', '');
  return lines;
}

const body = [];
g.scenarios.forEach((sc, i) => body.push(...scenarioTest(sc, i)));

const lines = [
  '/// GENERATED by harness/gen_sessionguard_tests.mjs — do not edit by hand.',
  `/// Parity goldens for the session guard (${g.source}), produced by running the`,
  '/// REAL oracle App in composition with the real BreathingApp, HydroApp and',
  '/// ChallengesScreen over ONE synchronous window bus in a child process with a',
  '/// fixed timezone, a per-root React double (children mounted before the',
  '/// parent, like React effects), two injected clocks per op, the native',
  '/// service captured (shell keep-awake trail separate from the challenge',
  "/// screen's own) and the shell theme/zoom/config writes filtered out.",
  '/// Each test rebuilds the composition in Blood — the three ported engines',
  '/// over one shared backend plus the guard — and asserts, per op, the four',
  '/// snapshots, the guard dispatches and their delivery to the engines, the',
  '/// shell fx trail, the bus event deltas, the write log and the final',
  '/// backend state.',
  `/// Oracle: ${g.oracle} @ ${g.oracle_sha}.`,
  'namespace zenblood',
  '',
  '/// Lee un campo cadena de una foto Json ("" si no está).',
  'priv fn sg_str_field(j: Json, key: str) -> str {',
  '    match json_get(j, key) {',
  '        .Some(Json.Str(s)) => s',
  '        _ => ""',
  '    }',
  '}',
  '',
  '/// Lee un campo booleano de una foto Json (false si no',
  '/// está).',
  'priv fn sg_bool_field(j: Json, key: str) -> bool {',
  '    match json_get(j, key) {',
  '        .Some(Json.Bool(b)) => b',
  '        _ => false',
  '    }',
  '}',
  '',
  '/// El active que el publicador de respiración deriva de',
  '/// su fase (y el que su wrapper inmersivo deriva igual):',
  '/// fase en breathing/retention/recovery.',
  'priv fn sg_bubble_active(snap: Json) -> bool {',
  '    let p = sg_str_field(snap, "phase")',
  '    p == "breathing" || p == "retention" || p == "recovery"',
  '}',
  '',
  '/// El active de hidro: fase en hot/cold.',
  'priv fn sg_hydro_active(snap: Json) -> bool {',
  '    let p = sg_str_field(snap, "phase")',
  '    p == "hot" || p == "cold"',
  '}',
  '',
  '/// Un efecto keep-awake en la forma del registro de',
  '/// cáscara: {"keepAwake": bool}.',
  'priv fn sg_ka(on: bool) -> Json {',
  '    let fields: Vec<JsonField> = Vec.new()',
  '    fields.push(JsonField { key: "keepAwake", value: Json.Bool(on) })',
  '    Json.Obj(fields)',
  '}',
  '',
  '/// Filtra las señales del reto a sus keep-awake propios',
  '/// (enableKeepAwake/disableKeepAwake), en la forma del',
  '/// registro separado del oráculo.',
  'priv fn sg_keep_awake_fx(cues: Vec<Json>) -> Vec<Json> {',
  '    let out: Vec<Json> = Vec.new()',
  '    let i: u64 = 0',
  '    while i < cues.len() {',
  '        match json_as_arr(cues[i]) {',
  '            .Some(parts) => {',
  '                if parts.len() > 0 {',
  '                    match parts[0] {',
  '                        Json.Str(name) => {',
  '                            if name == "enableKeepAwake" {',
  '                                out.push(sg_ka(true))',
  '                            } else if name == "disableKeepAwake" {',
  '                                out.push(sg_ka(false))',
  '                            }',
  '                        }',
  '                        _ => {}',
  '                    }',
  '                }',
  '            }',
  '            .None => {}',
  '        }',
  '        i += 1',
  '    }',
  '    out',
  '}',
  '',
  '/// La difusión del bus: drena los despachos',
  "/// 'zen-pause-session' del guardia y los entrega a los",
  '/// tres motores en el orden de registro de sus',
  '/// listeners (burbuja, hidro, reto), síncrono y total',
  '/// como window.dispatchEvent. Un detail con exit va a',
  '/// los tres guard_exit; uno de pausa, a los guard_pause',
  '/// (el reto solo recibe la pausa en verdadero: su',
  '/// listener ignora {pause:false}). Devuelve los details',
  '/// entregados, en orden.',
  'priv fn sg_deliver(',
  '    mut guard: SessionGuard,',
  '    mut bub: BreathingSession,',
  '    mut hyd: HydroSession,',
  '    mut cha: ChallengeSession,',
  '    mut backend: LogStore,',
  '    perf: f64,',
  '    now_ms: i64,',
  ') -> Vec<Json> fails { HistoryFault } {',
  '    let evs = guard_take_events(mut guard)',
  '    let i: u64 = 0',
  '    while i < evs.len() {',
  '        let ev = evs[i]',
  '        match json_get(ev, "exit") {',
  '            .Some(_) => {',
  '                breathing_guard_exit(mut bub, mut backend, perf, now_ms, sg_offset_at, sg_offset_min)?',
  '                hydro_guard_exit(mut hyd, mut backend, perf, now_ms)',
  '                challenge_guard_exit(mut cha, mut backend, perf, now_ms, sg_offset_at, sg_offset_min)',
  '            }',
  '            .None => {',
  '                if sg_bool_field(ev, "pause") {',
  '                    breathing_guard_pause(mut bub, mut backend, perf, now_ms, sg_offset_at, sg_offset_min, true)?',
  '                    hydro_guard_pause(mut hyd, mut backend, perf, now_ms, true)',
  '                    challenge_guard_pause(mut cha, mut backend, perf, now_ms, sg_offset_at, sg_offset_min)',
  '                } else {',
  '                    breathing_guard_pause(mut bub, mut backend, perf, now_ms, sg_offset_at, sg_offset_min, false)?',
  '                    hydro_guard_pause(mut hyd, mut backend, perf, now_ms, false)',
  '                }',
  '            }',
  '        }',
  '        i += 1',
  '    }',
  '    evs',
  '}',
  '',
  '/// La foto pública del backend: sin las claves de la',
  '/// cáscara (tema, zoom, idioma y las dos configs), que',
  '/// el dorado también filtra — en el oráculo las',
  '/// escriben los efectos de tema/config de la App',
  '/// (frontera); en Blood quedan con su valor sembrado —.',
  'priv fn sg_public_entries(entries: Vec<(str, str)>) -> Vec<(str, str)> {',
  '    let out: Vec<(str, str)> = Vec.new()',
  '    let i: u64 = 0',
  '    while i < entries.len() {',
  '        let k = entries[i].0',
  '        if k != "zen_zoom" && k != "zen_theme" && k != "zen_language" && k != "bubbleBreathingConfig" && k != "hydrocicleConfig" {',
  '            out.push((entries[i].0.clone(), entries[i].1.clone()))',
  '        }',
  '        i += 1',
  '    }',
  '    out',
  '}',
  '',
  '/// Compara dos fotos de estado (pares en orden de inserción).',
  'priv fn assert_sg_entries(actual: Vec<(str, str)>, expected: Vec<(str, str)>) {',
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
  'priv fn assert_sg_log(actual: Vec<(str, Option<str>)>, expected: Vec<(str, Option<str>)>) {',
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
  '/// El resolvedor de Europe/Madrid de los tests del store,',
  '/// en SEGUNDOS (el del saneado de L-06): antes de 1901, la',
  '/// hora media local (-884 s); de 1901 a 1995, +1 h (el',
  '/// corpus solo trae fechas locales de invierno en ese',
  '/// tramo); desde 1996, la regla UE.',
  'priv fn sg_offset_at(utc_ms: i64) -> i64 {',
  '    if utc_ms < -2177452800000 {',
  '        -884',
  '    } else if utc_ms < 820857600000 {',
  '        3600',
  '    } else if sg_is_cest(utc_ms) {',
  '        7200',
  '    } else {',
  '        3600',
  '    }',
  '}',
  '',
  '/// El mismo resolvedor en MINUTOS (el de la racha de',
  '/// L-08).',
  'priv fn sg_offset_min(utc_ms: f64) -> f64 {',
  '    let ms = utc_ms.floor().to_i64()',
  '    if ms < 820857600000 {',
  '        60.0',
  '    } else if sg_is_cest(ms) {',
  '        120.0',
  '    } else {',
  '        60.0',
  '    }',
  '}',
  '',
  'priv fn sg_is_cest(utc_ms: i64) -> bool {',
  '    let (y, _, _) = civil_from_days(floor_div(utc_ms, 86400000))',
  '    let start = sg_last_sunday_ms(y, 3)',
  '    let end = sg_last_sunday_ms(y, 10)',
  '    utc_ms >= start && utc_ms < end',
  '}',
  '',
  '/// El instante (01:00 UTC) del último domingo del mes dado.',
  'priv fn sg_last_sunday_ms(y: i64, month: i64) -> i64 {',
  '    let z = days_from_civil(y, month, 31)',
  '    let dow = ((z % 7) + 11) % 7',
  '    (z - dow) * 86400000 + 3600000',
  '}',
  '',
];
lines.push(...body);
fs.writeFileSync(outPath, lines.join('\n'));
const totalOps = g.scenarios.reduce((n, s) => n + s.ops.length, 0);
console.log(`sessionguard: ${g.scenarios.length} tests, ${totalOps} operaciones -> ${outPath}`);
