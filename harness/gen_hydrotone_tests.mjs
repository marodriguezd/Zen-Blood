/**
 * Generador de tests Blood desde los dorados de
 * hydrotone (A-02).
 *
 * Convierte harness/goldens/hydrotone.json (salida del
 * modo "hydrotone" de gen-goldens.mjs) en
 * src/hydro_tone_tests.blood: un test por escenario.
 *
 * Cada test crea el tono con el ToneEnv del escenario y
 * reproduce la secuencia de operaciones afirmando por
 * op: la secuencia de primitivas emitidas (json_stringify
 * de la lista recogida contra la forma plana del dorado)
 * y la foto del tono (ctx, state y su reloj). Los
 * escenarios de composición crean ADEMÁS el servicio de
 * A-01 con su entorno fijo (el mismo startTime del
 * escenario): las ops con svc "audio" se dirigen a él,
 * por op se afirma también que el mundo NO dirigido no
 * emitió nada (su recogida sale vacía) y se afirman las
 * fotos de ambos — la coexistencia de los dos contextos,
 * cada uno perezoso y ajeno al otro, queda fijada ahí —.
 *
 * El mapeo de llamadas espeja la superficie TS: el tipo
 * por defecto de playTone (tres argumentos) selecciona
 * la variante Blood con defecto. Los especiales
 * "NaN"/"Infinity"/"-Infinity" de un caso se emiten como
 * los cocientes de la casa (0.0/0.0, 1.0/0.0, -1.0/0.0).
 * Las llamadas al servicio en composición se limitan a
 * las que el corpus usa (playInhaleCue y
 * playCountdownBeep, con el mapeo de A-01).
 *
 * Uso:
 *   node gen_hydrotone_tests.mjs <goldens.json> <out_tests.blood>
 */
import fs from 'node:fs';

const [goldensPath, outPath] = process.argv.slice(2);
if (!goldensPath || !outPath) {
  console.error('uso: node gen_hydrotone_tests.mjs <goldens.json> <out.blood>');
  process.exit(2);
}
const g = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
if (g.mode !== 'hydrotone') {
  console.error(`se esperaban dorados en modo hydrotone, llegó modo ${g.mode}`);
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

// La llamada Blood que espeja la llamada TS a playTone.
const toneCallExpr = (op) => {
  const a = op.args || [];
  if (op.fn !== 'playTone') throw new Error(`función de tone sin mapeo Blood: ${op.fn}`);
  if (a.length === 3) {
    return `tone_play_default(mut t, ${numExpr(a[0])}, ${numExpr(a[1])}, ${numExpr(a[2])})`;
  }
  return `tone_play(mut t, ${numExpr(a[0])}, ${numExpr(a[1])}, ${numExpr(a[2])}, ${lit(a[3])})`;
};

// La llamada Blood que espeja la llamada TS al servicio
// (solo las que el corpus de composición usa, con el
// mapeo de A-01).
const audioCallExpr = (op) => {
  const a = op.args || [];
  switch (op.fn) {
    case 'playInhaleCue':
      return a.length === 1
        ? `audio_play_inhale_cue(mut a, ${numExpr(a[0])})`
        : `audio_play_inhale_cue_ms(mut a, ${numExpr(a[0])}, ${numExpr(a[1])})`;
    case 'playCountdownBeep':
      return `audio_play_countdown_beep(mut a, ${numExpr(a[0])}, ${numExpr(a[1])})`;
    default:
      throw new Error(`función del servicio sin mapeo en composición: ${op.fn}`);
  }
};

const opStmt = (op) => {
  const audio = op.svc === 'audio';
  switch (op.op) {
    case 'call':
      return audio ? audioCallExpr(op) : toneCallExpr(op);
    case 'time':
      return audio
        ? `audio_set_ctx_time(mut a, ${fmtNum(op.t)})`
        : `tone_set_ctx_time(mut t, ${fmtNum(op.t)})`;
    case 'wall':
      if (!audio) throw new Error('op wall dirigida a tone: tone no tiene reloj de pared');
      return `audio_advance_wall(mut a, ${fmtNum(op.ms)})`;
    case 'ended':
      if (!audio) throw new Error('op ended dirigida a tone: tone no registra onended');
      return 'audio_flush_ended(mut a)';
    case 'suspend':
      return audio ? 'audio_suspend_ctx(mut a)' : 'tone_suspend_ctx(mut t)';
    default:
      throw new Error(`op sin mapeo Blood: ${op.op}`);
  }
};

const mergedEnv = (env) => ({
  window: true,
  standard: true,
  webkit: true,
  ctorThrows: false,
  oscThrows: false,
  gainThrows: false,
  initialState: 'running',
  resumeRejects: false,
  startTime: 0,
  ...(env || {}),
});

const toneEnvExpr = (env) => {
  const e = mergedEnv(env);
  return (
    `ToneEnv { window: ${e.window}, standard: ${e.standard}, webkit: ${e.webkit}, ` +
    `ctor_throws: ${e.ctorThrows}, osc_throws: ${e.oscThrows}, gain_throws: ${e.gainThrows}, ` +
    `initial_state: ${lit(e.initialState)}, resume_rejects: ${e.resumeRejects}, ` +
    `start_time: ${fmtNum(e.startTime)} }`
  );
};

// El entorno fijo del servicio en composición: ventana
// completa y sin fallos, con el reloj arrancando donde
// arranca el del tono del escenario.
const audioEnvExpr = (env) => {
  const e = mergedEnv(env);
  return (
    `AudioEnv { window: true, standard: true, webkit: true, ctor_throws: false, ` +
    `initial_state: "running", resume_rejects: false, start_time: ${fmtNum(e.startTime)} }`
  );
};

const lines = [];
lines.push('/// GENERATED by harness/gen_hydrotone_tests.mjs — do not edit by hand.');
lines.push('/// Parity goldens for the hydro tone (src/components/hydro/tone.ts),');
lines.push('/// produced by running the REAL oracle TS against a recording WebAudio');
lines.push('/// backend: a mock AudioContext whose nodes and params log every primitive');
lines.push('/// op in order, and the context clock injected per op. Each test asserts,');
lines.push('/// per op, the emitted primitive sequence (flat JSON form) and the tone');
lines.push('/// snapshot. The composition scenarios also create the A-01 audio service');
lines.push('/// against a second, independent backend and assert both snapshots and');
lines.push('/// that the unaddressed world emitted nothing.');
lines.push(`/// Oracle: marodriguezd/Zen @ ${g.oracle_sha}.`);
lines.push('namespace zenblood');
lines.push('');

g.scenarios.forEach((sc, i) => {
  lines.push(`test "hydrotone ${nn(i)} ${sc.name}" {`);
  lines.push(`    let t = tone_new(${toneEnvExpr(sc.env)})`);
  if (sc.compose) {
    lines.push(`    let a = audio_service_new(${audioEnvExpr(sc.env)})`);
  }
  for (const op of sc.ops) {
    const audio = op.svc === 'audio';
    lines.push(`    ${opStmt(op)}`);
    lines.push(
      `    assert json_stringify(Json.Arr(${audio ? 'audio_take_ops(mut a)' : 'tone_take_ops(mut t)'})) == ${lit(JSON.stringify(op.out))}`,
    );
    if (sc.compose) {
      lines.push(
        `    assert json_stringify(Json.Arr(${audio ? 'tone_take_ops(mut t)' : 'audio_take_ops(mut a)'})) == "[]"`,
      );
    }
    lines.push(`    assert json_stringify(tone_snapshot(t)) == ${lit(JSON.stringify(op.snap))}`);
    if (sc.compose) {
      lines.push(`    assert json_stringify(audio_snapshot(a)) == ${lit(JSON.stringify(op.asnap))}`);
    }
  }
  lines.push('}');
  lines.push('');
});

fs.mkdirSync(new URL('.', `file://${outPath}`).pathname, { recursive: true });
fs.writeFileSync(outPath, lines.join('\n'));
console.log(`hydrotone tests: ${g.scenarios.length} tests -> ${outPath}`);
