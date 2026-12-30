/**
 * Generador de tests Blood desde los dorados de
 * audioservice (A-01).
 *
 * Convierte harness/goldens/audioservice.json (salida
 * del modo "audioservice" de gen-goldens.mjs) en
 * src/audio_service_tests.blood: un test por escenario.
 *
 * Cada test crea el servicio con el AudioEnv del
 * escenario y reproduce la secuencia de operaciones
 * afirmando por op: la secuencia de primitivas emitidas
 * (json_stringify de la lista recogida contra la forma
 * plana del dorado) y la foto del servicio (ctx, state,
 * los dos relojes y los timeouts pendientes).
 *
 * El mapeo de llamadas espeja la superficie TS: los
 * argumentos por defecto de TS (la duración de
 * inhale/exhale, los parciales de bowl) seleccionan la
 * variante Blood con defecto cuando el caso los omite,
 * y los parámetros que el oráculo ignora (_minuteCount,
 * _milestoneSec) se descartan aquí — el caso los trae y
 * el dorado fija que no cambian nada —. Los especiales
 * "NaN"/"Infinity"/"-Infinity" de un caso se emiten
 * como los cocientes de la casa (0.0/0.0, 1.0/0.0,
 * -1.0/0.0).
 *
 * Uso:
 *   node gen_audioservice_tests.mjs <goldens.json> <out_tests.blood>
 */
import fs from 'node:fs';

const [goldensPath, outPath] = process.argv.slice(2);
if (!goldensPath || !outPath) {
  console.error('uso: node gen_audioservice_tests.mjs <goldens.json> <out.blood>');
  process.exit(2);
}
const g = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
if (g.mode !== 'audioservice') {
  console.error(`se esperaban dorados en modo audioservice, llegó modo ${g.mode}`);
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

// Un argumento numérico de un caso como expresión Blood:
// los especiales viajan como cadenas en el corpus.
const numExpr = (v) => {
  if (v === 'NaN') return '(0.0 / 0.0)';
  if (v === 'Infinity') return '(1.0 / 0.0)';
  if (v === '-Infinity') return '(-1.0 / 0.0)';
  return fmtNum(v);
};

// Un valor JSON cualquiera como expresión Json de Blood
// (para el patrón de triggerHaptic a pelo).
const jsonExpr = (v) => {
  if (v === null || v === undefined) return 'Json.Null';
  if (typeof v === 'number') return `Json.Num(${numExpr(v)})`;
  if (typeof v === 'string') {
    if (v === 'NaN' || v === 'Infinity' || v === '-Infinity') return `Json.Num(${numExpr(v)})`;
    return `Json.Str(${lit(v)})`;
  }
  if (typeof v === 'boolean') return `Json.Bool(${v})`;
  if (Array.isArray(v)) return `Json.Arr([${v.map(jsonExpr).join(', ')}])`;
  throw new Error(`valor no expresable como Json: ${JSON.stringify(v)}`);
};

const partialsExpr = (arr) =>
  `[${arr.map((p) => `AudioPartial { ratio: ${numExpr(p.ratio)}, gain: ${numExpr(p.gain)} }`).join(', ')}]`;

// La llamada Blood que espeja la llamada TS del caso.
const callExpr = (op) => {
  const a = op.args || [];
  switch (op.fn) {
    case 'playSingingBowl':
      if (a.length === 3) {
        return `audio_play_singing_bowl_default(mut s, ${numExpr(a[0])}, ${numExpr(a[1])}, ${numExpr(a[2])})`;
      }
      return `audio_play_singing_bowl(mut s, ${numExpr(a[0])}, ${numExpr(a[1])}, ${numExpr(a[2])}, ${partialsExpr(a[3])})`;
    case 'playInhaleCue':
      return a.length === 1
        ? `audio_play_inhale_cue(mut s, ${numExpr(a[0])})`
        : `audio_play_inhale_cue_ms(mut s, ${numExpr(a[0])}, ${numExpr(a[1])})`;
    case 'playExhaleCue':
      return a.length === 1
        ? `audio_play_exhale_cue(mut s, ${numExpr(a[0])})`
        : `audio_play_exhale_cue_ms(mut s, ${numExpr(a[0])}, ${numExpr(a[1])})`;
    case 'playLastBreathCue':
      return `audio_play_last_breath_cue(mut s, ${numExpr(a[0])})`;
    case 'playLastBreathWarningCue':
      return `audio_play_last_breath_warning_cue(mut s, ${numExpr(a[0])})`;
    case 'playRetentionMinuteCue':
      // El segundo argumento (_minuteCount) se ignora en
      // el oráculo: no llega al porte.
      return `audio_play_retention_minute_cue(mut s, ${numExpr(a[0])})`;
    case 'playRecoveryCue':
      return `audio_play_recovery_cue(mut s, ${numExpr(a[0])})`;
    case 'playTransitionCue':
      return `audio_play_transition_cue(mut s, ${lit(a[0])}, ${numExpr(a[1])})`;
    case 'playCompletionFanfare':
      return `audio_play_completion_fanfare(mut s, ${numExpr(a[0])})`;
    case 'playCountdownBeep':
      return `audio_play_countdown_beep(mut s, ${numExpr(a[0])}, ${numExpr(a[1])})`;
    case 'playWaterMilestoneCue':
      // El segundo argumento (_milestoneSec) se ignora
      // en el oráculo: no llega al porte.
      return `audio_play_water_milestone_cue(mut s, ${numExpr(a[0])})`;
    case 'playPrepCountdownCue':
      return `audio_play_prep_countdown_cue(mut s, ${numExpr(a[0])}, ${numExpr(a[1])})`;
    case 'playTargetReachedCue':
      return `audio_play_target_reached_cue(mut s, ${numExpr(a[0])})`;
    case 'playPersonalBestCue':
      return `audio_play_personal_best_cue(mut s, ${numExpr(a[0])})`;
    case 'triggerHaptic':
      return `audio_trigger_haptic(mut s, ${lit(a[0])}, ${a.length > 1 ? jsonExpr(a[1]) : 'Json.Null'})`;
    default:
      throw new Error(`función del catálogo sin mapeo Blood: ${op.fn}`);
  }
};

const opStmt = (op) => {
  switch (op.op) {
    case 'call':
      return callExpr(op);
    case 'time':
      return `audio_set_ctx_time(mut s, ${fmtNum(op.t)})`;
    case 'wall':
      return `audio_advance_wall(mut s, ${fmtNum(op.ms)})`;
    case 'ended':
      return 'audio_flush_ended(mut s)';
    case 'suspend':
      return 'audio_suspend_ctx(mut s)';
    default:
      throw new Error(`op sin mapeo Blood: ${op.op}`);
  }
};

const envExpr = (env) => {
  const e = {
    window: true,
    standard: true,
    webkit: true,
    ctorThrows: false,
    initialState: 'running',
    resumeRejects: false,
    startTime: 0,
    ...(env || {}),
  };
  return (
    `AudioEnv { window: ${e.window}, standard: ${e.standard}, webkit: ${e.webkit}, ` +
    `ctor_throws: ${e.ctorThrows}, initial_state: ${lit(e.initialState)}, ` +
    `resume_rejects: ${e.resumeRejects}, start_time: ${fmtNum(e.startTime)} }`
  );
};

const lines = [];
lines.push('/// GENERATED by harness/gen_audioservice_tests.mjs — do not edit by hand.');
lines.push('/// Parity goldens for the audio service (src/services/zenAudioService.ts),');
lines.push('/// produced by running the REAL oracle TS against a recording WebAudio');
lines.push('/// backend: a mock AudioContext whose nodes and params log every primitive');
lines.push('/// op in order, a fake setTimeout on a wall clock advanced by op, and the');
lines.push('/// context clock injected per op. Each test asserts, per op, the emitted');
lines.push('/// primitive sequence (flat JSON form) and the service snapshot.');
lines.push(`/// Oracle: marodriguezd/Zen @ ${g.oracle_sha}.`);
lines.push('namespace zenblood');
lines.push('');

g.scenarios.forEach((sc, i) => {
  lines.push(`test "audioservice ${nn(i)} ${sc.name}" {`);
  lines.push(`    let s = audio_service_new(${envExpr(sc.env)})`);
  for (const op of sc.ops) {
    lines.push(`    ${opStmt(op)}`);
    lines.push(
      `    assert json_stringify(Json.Arr(audio_take_ops(mut s))) == ${lit(JSON.stringify(op.out))}`,
    );
    lines.push(`    assert json_stringify(audio_snapshot(s)) == ${lit(JSON.stringify(op.snap))}`);
  }
  lines.push('}');
  lines.push('');
});

fs.mkdirSync(new URL('.', `file://${outPath}`).pathname, { recursive: true });
fs.writeFileSync(outPath, lines.join('\n'));
console.log(`audioservice tests: ${g.scenarios.length} tests -> ${outPath}`);
