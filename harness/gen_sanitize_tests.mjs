/**
 * Generador de tests Blood desde los dorados de saneado
 * (lado Blood).
 *
 * Convierte harness/goldens/sanitize.json (salida del modo
 * "sanitize" de gen-goldens.mjs) en src/sanitize_tests.blood:
 * un test por grupo de la capa de saneado, que reproduce cada
 * caso contra el porte afirmando el resultado exacto del
 * dorado: el número crudo o la ausencia (parseDateMs,
 * finiteNumber, clampedNumber), la cadena (sanitizeId) o la
 * forma canónica de la casa (registros, arrays, challengeDays,
 * badges, historiales y el store de normalize, con su reporte
 * de descartes).
 *
 * Los casos de parseDateMs con bloque "deviation" en el dorado
 * (desviaciones declaradas, el formato de L-05 adaptado a
 * funciones puras) afirman el portOut del bloque — el
 * comportamiento declarado del porte — con la marca
 * DESVIACIÓN DECLARADA y su nota, no el "out" del oráculo, que
 * queda registrado en el dorado.
 *
 * Las entradas viajan en el dorado como texto JSON (inText) y
 * aquí se analizan con el JSON.parse real y se emiten como
 * expresiones Json de Blood en el orden de claves de JS, como
 * en gen_history_tests.mjs. Los casos "gen" del dorado (arrays
 * gigantes y siembras de rotación) se reconstruyen en el test
 * con los ayudantes gen_* del propio fichero generado, con la
 * misma receta que el runner del arnés.
 *
 * La zona horaria del porte se inyecta: los tests pasan
 * madrid_offset_at, el resolvedor de Europe/Madrid definido en
 * el fichero generado (LMT -884 s antes de 1901, +1 h en el
 * tramo 1901-1995 del corpus — solo fechas locales de
 * invierno — y la regla UE de último domingo desde 1996).
 * Es el espejo del TZ=Europe/Madrid del proceso hijo que
 * generó los dorados.
 *
 * Uso:
 *   node gen_sanitize_tests.mjs <goldens.json> <out_tests.blood>
 */
import fs from 'node:fs';

const [goldensPath, outPath] = process.argv.slice(2);
if (!goldensPath || !outPath) {
  console.error('uso: node gen_sanitize_tests.mjs <goldens.json> <out.blood>');
  process.exit(2);
}
const g = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
if (g.mode !== 'sanitize') {
  console.error(`se esperaban dorados en modo sanitize, llegó modo ${g.mode}`);
  process.exit(1);
}

const esc = (s) =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
const lit = (s) => `"${esc(s)}"`;
const nn = (i) => String(i + 1).padStart(2, '0');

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

function jsonExpr(v) {
  if (v === null) return 'Json.Null';
  if (typeof v === 'boolean') return `Json.Bool(${v})`;
  if (typeof v === 'number') {
    if (Number.isFinite(v)) return `Json.Num(${fmtNum(v)})`;
    if (v > 0) {
      needsInf = true;
      return 'Json.Num(san_pos_inf())';
    }
    needsNegInf = true;
    return 'Json.Num(san_neg_inf())';
  }
  if (typeof v === 'string') return `Json.Str(${lit(v)})`;
  if (Array.isArray(v)) return `Json.Arr([${v.map(jsonExpr).join(', ')}])`;
  const fields = Object.keys(v).map(
    (k) => `JsonField { key: ${lit(k)}, value: ${jsonExpr(v[k])} }`,
  );
  return `Json.Obj([${fields.join(', ')}])`;
}

const inExpr = (c) => jsonExpr(JSON.parse(c.inText));
const optNum = (out) => (out === null ? '.None' : `.Some(${fmtNum(out)})`);
const canonLit = (out) => (out === null ? '"<null>"' : lit(out.canon));

const SAN_FN = {
  breathing: 'sanitize_breathing_record',
  cold: 'sanitize_cold_record',
  pushup: 'sanitize_pushup_record',
};

// La expresión Blood que reconstruye la entrada de un caso
// "gen" (la misma receta que el runner del arnés).
function genExpr(c) {
  const gen = c.gen;
  if (gen.kind === 'strings') return `gen_strings(${gen.count})`;
  if (gen.kind === 'retention') return `gen_retention(${gen.count})`;
  if (gen.kind === 'allInvalid') return `gen_numbers(${gen.count})`;
  if (gen.kind === 'validBeyondSlice') return 'gen_beyond_slice()';
  // normalize: (breathingInvalid, breathingValid, coldInvalid,
  // coldValid, pushUpInvalid, pushUpValid); lo no sembrado va a
  // (0, 0), que equivale a historial vacío o ausente.
  return (
    `gen_store(${gen.breathingInvalid || 0}, ${gen.breathingValid || 0}, ` +
    `${gen.coldInvalid || 0}, ${gen.coldValid || 0}, ` +
    `${gen.pushUpInvalid || 0}, ${gen.pushUpValid || 0})`
  );
}

function groupTests() {
  const G = g.groups;
  const lines = [];
  const test = (name, asserts) => {
    lines.push(`test "sanitize ${name}" {`, ...asserts, '}', '');
  };

  test(
    'parseDateMs',
    G.parseDateMs.flatMap((c) => {
      const assertLine = `    assert opt_eq_f64(parse_date_ms(${inExpr(c)}, madrid_offset_at), ${optNum(c.deviation ? c.deviation.portOut : c.out)})`;
      if (!c.deviation) return [assertLine];
      return [
        `    // DESVIACIÓN DECLARADA (${c.deviation.finding}): este test afirma el comportamiento`,
        '    // del PORTE declarado en el fichero de casos, no el del oráculo; el del',
        '    // oráculo queda registrado en el dorado (el "out" del caso).',
        `    // ${c.deviation.note}`,
        assertLine,
      ];
    }),
  );
  test(
    'finiteNumber',
    G.finiteNumber.map(
      (c) => `    assert opt_eq_f64(finite_number(${inExpr(c)}), ${optNum(c.out)})`,
    ),
  );
  test(
    'clampedNumber',
    G.clampedNumber.map(
      (c) =>
        `    assert opt_eq_f64(clamped_number(${inExpr(c)}, ${fmtNum(c.min)}, ${fmtNum(c.max)}), ${optNum(c.out)})`,
    ),
  );
  test(
    'sanitizeStringArray',
    G.sanitizeStringArray.map((c) => {
      const input = c.gen ? genExpr(c) : inExpr(c);
      return `    assert str_arr_canon(sanitize_string_array(${input})) == ${canonLit(c.out)}`;
    }),
  );
  test(
    'sanitizeId',
    G.sanitizeId.map(
      (c) => `    assert sanitize_id(${inExpr(c)}, ${lit(c.fallback)}) == ${lit(c.out)}`,
    ),
  );
  for (const [grp, fn] of [
    ['breathing', 'sanitize_breathing_record'],
    ['cold', 'sanitize_cold_record'],
    ['pushup', 'sanitize_pushup_record'],
  ]) {
    test(
      grp,
      G[grp].map((c) => {
        const input = c.gen ? genExpr(c) : inExpr(c);
        return `    assert rec_canon(${fn}(${input}, ${c.idx}, madrid_offset_at)) == ${canonLit(c.out)}`;
      }),
    );
  }
  test(
    'challengeDays',
    G.challengeDays.map(
      (c) =>
        `    assert json_canonical(sanitize_challenge_days(${inExpr(c)}, madrid_offset_at)) == ${lit(c.out.canon)}`,
    ),
  );
  test(
    'badges',
    G.badges.map(
      (c) =>
        `    assert json_canonical(sanitize_badges(${inExpr(c)}, madrid_offset_at)) == ${lit(c.out.canon)}`,
    ),
  );
  test(
    'history',
    G.history.map((c) => {
      const input = c.gen ? genExpr(c) : inExpr(c);
      return [
        `    let (hist_${c.sanitizer}_${G.history.indexOf(c)}, dropped_${c.sanitizer}_${G.history.indexOf(c)}) = sanitize_history(${input}, ${SAN_FN[c.sanitizer]}, madrid_offset_at)`,
        `    assert json_canonical(hist_${c.sanitizer}_${G.history.indexOf(c)}) == ${lit(c.out.canon)}`,
        `    assert dropped_${c.sanitizer}_${G.history.indexOf(c)} == ${c.out.dropped}`,
      ].join('\n');
    }),
  );
  const normAsserts = [];
  G.normalize.forEach((c, i) => {
    const input = c.gen ? genExpr(c) : inExpr(c);
    normAsserts.push(`    let (store_${i}, rep_${i}) = normalize_store_data(${input}, madrid_offset_at)`);
    if (c.gen) {
      const s = c.out.summary;
      normAsserts.push(`    assert json_canonical(json_get(store_${i}, "version") ?? Json.Null) == ${lit(JSON.stringify(s.version))}`);
      for (const [key, hk] of [
        ['breathingHistory', 'breathing'],
        ['coldHistory', 'cold'],
        ['pushUpHistory', 'pushup'],
      ]) {
        const h = s[hk];
        normAsserts.push(`    let (len_${i}_${hk}, head_${i}_${hk}, tail_${i}_${hk}) = hist_summary(store_${i}, ${lit(key)})`);
        normAsserts.push(`    assert len_${i}_${hk} == ${h.len}`);
        normAsserts.push(`    assert head_${i}_${hk} == ${h.head === null ? '"<null>"' : lit(h.head)}`);
        normAsserts.push(`    assert tail_${i}_${hk} == ${h.tail === null ? '"<null>"' : lit(h.tail)}`);
      }
      normAsserts.push(
        `    assert json_canonical(json_get(store_${i}, "challengeDays") ?? Json.Null) == ${lit(s.challengeCanon)}`,
      );
      normAsserts.push(
        `    assert json_canonical(json_get(store_${i}, "badges") ?? Json.Null) == ${lit(s.badgesCanon)}`,
      );
    } else {
      normAsserts.push(`    assert json_canonical(store_${i}) == ${lit(c.out.canon)}`);
    }
    normAsserts.push(`    assert rep_${i}.breathing_dropped == ${c.out.report.breathingDropped}`);
    normAsserts.push(`    assert rep_${i}.cold_dropped == ${c.out.report.coldDropped}`);
    normAsserts.push(`    assert rep_${i}.pushups_dropped == ${c.out.report.pushUpsDropped}`);
  });
  test('normalize', normAsserts);
  return lines;
}

const body = groupTests();

const lines = [
  '/// GENERATED by harness/gen_sanitize_tests.mjs — do not edit by hand.',
  `/// Parity goldens for the store sanitizing layer (${g.source}), produced by running the`,
  '/// REAL oracle TS in a child process with TZ=Europe/Madrid, reaching the non-exported',
  '/// sanitizers through a shim on the transpiled output. The port receives the same',
  '/// timezone through the injected madrid_offset_at resolver below.',
  `/// Oracle: ${g.oracle} @ ${g.oracle_sha}.`,
  'namespace zenblood',
  '',
  '/// La igualdad de Option<f64> sin NaN de por medio (los dorados',
  '/// representan el NaN del oráculo como ausencia).',
  'priv fn opt_eq_f64(a: Option<f64>, b: Option<f64>) -> bool {',
  '    match a {',
  '        .Some(x) => match b {',
  '            .Some(y) => x == y',
  '            .None => false',
  '        }',
  '        .None => match b {',
  '            .None => true',
  '            .Some(_) => false',
  '        }',
  '    }',
  '}',
  '',
  '/// La forma canónica de un registro saneado, o "<null>" si el',
  '/// sanitizer lo descartó.',
  'priv fn rec_canon(a: Option<Json>) -> str {',
  '    match a {',
  '        .Some(v) => json_canonical(v)',
  '        .None => "<null>"',
  '    }',
  '}',
  '',
  '/// La forma canónica de un array de cadenas saneado, o "<null>"',
  '/// si quedó vacío (el undefined del TS).',
  'priv fn str_arr_canon(a: Option<Vec<str>>) -> str {',
  '    match a {',
  '        .Some(xs) => {',
  '            let arr: Vec<Json> = []',
  '            for x in xs {',
  '                arr.push(Json.Str(x.clone()))',
  '            }',
  '            json_canonical(Json.Arr(arr))',
  '        }',
  '        .None => "<null>"',
  '    }',
  '}',
  '',
  '/// (longitud, canon de la cabeza, canon de la cola) de un',
  '/// historial del store; "<null>" en cabeza/cola si está vacío.',
  'priv fn hist_summary(store: Json, key: str) -> (u64, str, str) {',
  '    match json_get(store, key) {',
  '        .Some(Json.Arr(items)) => {',
  '            if items.len() == 0 {',
  '                (0, "<null>", "<null>")',
  '            } else {',
  '                (items.len(), json_canonical(items[0].clone()), json_canonical(items[items.len() - 1].clone()))',
  '            }',
  '        }',
  '        _ => (0, "<null>", "<null>")',
  '    }',
  '}',
  '',
  '/// El resolvedor de Europe/Madrid de los tests: desplazamiento',
  '/// local en SEGUNDOS para un instante UTC en ms. Antes de 1901,',
  '/// la hora media local (-884 s); de 1901 a 1995, +1 h (el corpus',
  '/// legado solo trae fechas locales de invierno en ese tramo);',
  '/// desde 1996, la regla UE: +2 h del último domingo de marzo a',
  '/// las 01:00 UTC al último domingo de octubre a las 01:00 UTC.',
  'priv fn madrid_offset_at(utc_ms: i64) -> i64 {',
  '    if utc_ms < -2177452800000 {',
  '        -884',
  '    } else if utc_ms < 820857600000 {',
  '        3600',
  '    } else if madrid_is_cest(utc_ms) {',
  '        7200',
  '    } else {',
  '        3600',
  '    }',
  '}',
  '',
  'priv fn madrid_is_cest(utc_ms: i64) -> bool {',
  '    let (y, _, _) = civil_from_days(floor_div(utc_ms, 86400000))',
  '    let start = madrid_last_sunday_ms(y, 3)',
  '    let end = madrid_last_sunday_ms(y, 10)',
  '    utc_ms >= start && utc_ms < end',
  '}',
  '',
  '/// El instante (01:00 UTC) del último domingo del mes dado.',
  'priv fn madrid_last_sunday_ms(y: i64, month: i64) -> i64 {',
  '    let z = days_from_civil(y, month, 31)',
  '    let dow = ((z % 7) + 11) % 7',
  '    (z - dow) * 86400000 + 3600000',
  '}',
  '',
  '/// gen "strings": n cadenas "s0".."s(n-1)".',
  'priv fn gen_strings(n: u64) -> Json {',
  '    let arr: Vec<Json> = []',
  '    let i: u64 = 0',
  '    while i < n {',
  '        let s = ""',
  '        s.push("s")',
  '        s.push(std.text.show(i))',
  '        arr.push(Json.Str(s))',
  '        i += 1',
  '    }',
  '    Json.Arr(arr)',
  '}',
  '',
  '/// gen "retention": un registro breathing con retentionTimes',
  '/// 1..=n.',
  'priv fn gen_retention(n: u64) -> Json {',
  '    let times: Vec<Json> = []',
  '    let i: u64 = 0',
  '    while i < n {',
  '        times.push(Json.Num((i + 1).to_f64()))',
  '        i += 1',
  '    }',
  '    let fields: Vec<JsonField> = []',
  '    fields.push(JsonField { key: "date", value: Json.Num(1705312800000.0) })',
  '    fields.push(JsonField { key: "retentionTimes", value: Json.Arr(times) })',
  '    Json.Obj(fields)',
  '}',
  '',
  '/// gen "allInvalid": n números (ninguno es un registro).',
  'priv fn gen_numbers(n: u64) -> Json {',
  '    let arr: Vec<Json> = []',
  '    let i: u64 = 0',
  '    while i < n {',
  '        arr.push(Json.Num(i.to_f64()))',
  '        i += 1',
  '    }',
  '    Json.Arr(arr)',
  '}',
  '',
  '/// gen "validBeyondSlice": 100000 números y un registro válido',
  '/// DESPUÉS del corte de MAX_HISTORY_RECORDS.',
  'priv fn gen_beyond_slice() -> Json {',
  '    let arr: Vec<Json> = []',
  '    let i: u64 = 0',
  '    while i < 100000 {',
  '        arr.push(Json.Num(i.to_f64()))',
  '        i += 1',
  '    }',
  '    let fields: Vec<JsonField> = []',
  '    fields.push(JsonField { key: "id", value: Json.Str("late") })',
  '    fields.push(JsonField { key: "date", value: Json.Num(1705312800000.0) })',
  '    fields.push(JsonField { key: "pushUps", value: Json.Num(3.0) })',
  '    fields.push(JsonField { key: "retentionSeconds", value: Json.Num(4.0) })',
  '    arr.push(Json.Obj(fields))',
  '    Json.Arr(arr)',
  '}',
  '',
  '/// gen de normalize: un store crudo con los historiales',
  '/// sembrados (inválidos primero — números — y luego válidos con',
  '/// fecha 1700000000000 + i*60000, la receta del runner).',
  'priv fn gen_store(b_inv: u64, b_val: u64, c_inv: u64, c_val: u64, p_inv: u64, p_val: u64) -> Json {',
  '    let fields: Vec<JsonField> = []',
  '    fields.push(JsonField { key: "breathingHistory", value: gen_hist(b_inv, b_val, 0) })',
  '    fields.push(JsonField { key: "coldHistory", value: gen_hist(c_inv, c_val, 1) })',
  '    fields.push(JsonField { key: "pushUpHistory", value: gen_hist(p_inv, p_val, 2) })',
  '    Json.Obj(fields)',
  '}',
  '',
  '/// kind: 0 = breathing (solo fecha), 1 = cold (solo fecha),',
  '/// 2 = push-up (fecha, pushUps 10, retentionSeconds 30).',
  'priv fn gen_hist(invalid: u64, valid: u64, kind: u64) -> Json {',
  '    let arr: Vec<Json> = []',
  '    let i: u64 = 0',
  '    while i < invalid {',
  '        arr.push(Json.Num(i.to_f64()))',
  '        i += 1',
  '    }',
  '    let j: u64 = 0',
  '    while j < valid {',
  '        let date = (1700000000000 + j * 60000).to_f64()',
  '        let fields: Vec<JsonField> = []',
  '        fields.push(JsonField { key: "date", value: Json.Num(date) })',
  '        if kind == 2 {',
  '            fields.push(JsonField { key: "pushUps", value: Json.Num(10.0) })',
  '            fields.push(JsonField { key: "retentionSeconds", value: Json.Num(30.0) })',
  '        }',
  '        arr.push(Json.Obj(fields))',
  '        j += 1',
  '    }',
  '    Json.Arr(arr)',
  '}',
  '',
];
if (needsInf) {
  lines.push(
    '/// El infinito positivo como f64, construido con una división',
    '/// en tiempo de ejecución, no un literal.',
    'priv fn san_pos_inf() -> f64 {',
    '    let zero = 0.0',
    '    1.0 / zero',
    '}',
    '',
  );
}
if (needsNegInf) {
  lines.push(
    '/// El infinito negativo como f64 (ver san_pos_inf).',
    'priv fn san_neg_inf() -> f64 {',
    '    let zero = 0.0',
    '    -1.0 / zero',
    '}',
    '',
  );
}
lines.push(...body);
fs.writeFileSync(outPath, lines.join('\n'));
const total = Object.values(g.groups).reduce((n, arr) => n + arr.length, 0);
console.log(`sanitize: ${Object.keys(g.groups).length} grupos, ${total} casos -> ${outPath}`);
