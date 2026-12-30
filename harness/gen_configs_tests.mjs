/**
 * Generador de tests Blood desde los dorados de configs
 * (L-10).
 *
 * Convierte harness/goldens/configs.json (salida del modo
 * "configs" de gen-goldens.mjs) en src/configs_tests.blood:
 * un test por escenario.
 *
 * Cada test siembra un MemStore con los pares literales del
 * dorado, lo envuelve en el LogStore de L-07 con los fallos
 * del escenario y ejecuta las ops en orden. Por op afirma:
 * el resultado y el REGISTRO de escrituras de la op. Al
 * final, la foto ordenada del backend.
 *
 * El resultado se afirma según la op:
 * - defaults / loadBreathing / loadHydro: la FORMA PLANA
 *   del objeto (json_stringify del porte contra el
 *   JSON.stringify del resultado del oráculo que el dorado
 *   guarda): fija valores, tipos que pasan tal cual y el
 *   orden de campos del literal.
 * - timings: el par {inhale, exhale}; un esperado null
 *   significa «no es un número finito» (undefined del
 *   prototipo, o Infinity/NaN de un customTime corrupto) y
 *   el test afirma que el valor del porte no es finito, sin
 *   distinguir cuál de los tres — la distinción vuelve a
 *   ser observable en la estimación.
 * - estimateBreathing / estimateHydro / normalize: la
 *   cadena exacta.
 * - ackRead*: el bool exacto.
 * - save* / ackWrite* / migrate: el oráculo devuelve void
 *   y el observable es la escritura; del bool que el porte
 *   devuelve (el de la fachada de L-04) se afirma lo que el
 *   registro ya determina: true si y solo si la escritura
 *   de la op entró.
 *
 * Un resultado {threw} del oráculo fuera de un escenario
 * de desviación hace fallar la generación: un lanzamiento
 * nuevo del oráculo es un hecho a declarar en el corpus,
 * no un dorado que el test aprenda en silencio.
 *
 * DESVIACIONES: si un escenario trae bloque "deviation",
 * el test afirma contra los portOps/portFinal declarados
 * en el fichero de casos — el comportamiento del porte —
 * y lleva la marca de la desviación; el del oráculo queda
 * en el dorado.
 *
 * Uso:
 *   node gen_configs_tests.mjs <goldens.json> <out_tests.blood>
 */
import fs from 'node:fs';

const [goldensPath, outPath] = process.argv.slice(2);
if (!goldensPath || !outPath) {
  console.error('uso: node gen_configs_tests.mjs <goldens.json> <out.blood>');
  process.exit(2);
}
const g = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
if (g.mode !== 'configs') {
  console.error(`se esperaban dorados en modo configs, llegó modo ${g.mode}`);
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

const fl = (xs) => `[${(xs || []).map(lit).join(', ')}]`;
const entriesLit = (pairs) =>
  `[${pairs.map(([k, v]) => `(${lit(k)}, ${lit(v)})`).join(', ')}]`;
const writesLit = (writes) =>
  `[${writes
    .map((w) => (w[0] === 'set' ? `(${lit(w[1])}, .Some(${lit(w[2])}))` : `(${lit(w[1])}, .None)`))
    .join(', ')}]`;
// Un esperado de timings: null -> .None (no finito); un
// número -> .Some con literal f64 de Blood.
const numOpt = (n) =>
  n === null ? '.None' : `.Some(${Number.isInteger(n) ? `${n}.0` : String(n)})`;

function opLines(sc, op, exp, idx, lines) {
  const v = `r${idx}`;
  lines.push('    backend.clear_log()');
  const wrote = exp.writes.length > 0;
  switch (op.op) {
    case 'defaults':
      lines.push('    let df: Vec<JsonField> = []');
      lines.push('    df.push(JsonField { key: "breathing", value: default_breathing_config() })');
      lines.push('    df.push(JsonField { key: "hydro", value: default_hydro_config() })');
      lines.push('    df.push(JsonField { key: "speedSettings", value: speed_settings() })');
      lines.push('    df.push(JsonField { key: "hydroPresets", value: hydro_presets() })');
      lines.push(`    let ${v} = Json.Obj(df)`);
      lines.push(`    assert json_stringify(${v}) == ${lit(JSON.stringify(exp.result))}`);
      break;
    case 'loadBreathing':
      lines.push(`    let ${v} = load_breathing_config(backend)`);
      lines.push(`    assert json_stringify(${v}) == ${lit(JSON.stringify(exp.result))}`);
      break;
    case 'loadHydro':
      lines.push(`    let ${v} = load_hydro_config(backend)`);
      lines.push(`    assert json_stringify(${v}) == ${lit(JSON.stringify(exp.result))}`);
      break;
    case 'saveBreathing':
      lines.push(`    let ${v} = save_breathing_config(mut backend, configs_parse(${lit(op.configText)}))`);
      lines.push(`    assert ${v} == ${wrote}`);
      break;
    case 'saveHydro':
      lines.push(`    let ${v} = save_hydro_config(mut backend, configs_parse(${lit(op.configText)}))`);
      lines.push(`    assert ${v} == ${wrote}`);
      break;
    case 'timings':
      lines.push(`    let ${v} = get_config_timings(configs_parse(${lit(op.configText)}))`);
      lines.push(
        `    assert_configs_timings(${v}, ${numOpt(exp.result.inhale)}, ${numOpt(exp.result.exhale)})`,
      );
      break;
    case 'estimateBreathing':
      lines.push(`    let ${v} = estimate_session_time(configs_parse(${lit(op.configText)}))`);
      lines.push(`    assert ${v} == ${lit(exp.result)}`);
      break;
    case 'estimateHydro':
      lines.push(`    let ${v} = estimate_hydro_time(configs_parse(${lit(op.configText)}))`);
      lines.push(`    assert ${v} == ${lit(exp.result)}`);
      break;
    case 'normalize':
      lines.push(`    let ${v} = normalize_language(configs_parse(${lit(op.valueText)}))`);
      lines.push(`    assert ${v} == ${lit(exp.result)}`);
      break;
    case 'ackReadBreathing':
      lines.push(`    let ${v} = breathing_safety_acked(backend)`);
      lines.push(`    assert ${v} == ${exp.result}`);
      break;
    case 'ackWriteBreathing':
      lines.push(`    let ${v} = ack_breathing_safety(mut backend)`);
      lines.push(`    assert ${v} == ${wrote}`);
      break;
    case 'ackReadHydro':
      lines.push(`    let ${v} = cold_safety_acked(backend)`);
      lines.push(`    assert ${v} == ${exp.result}`);
      break;
    case 'ackWriteHydro':
      lines.push(`    let ${v} = ack_cold_safety(mut backend)`);
      lines.push(`    assert ${v} == ${wrote}`);
      break;
    case 'migrate':
      lines.push('    migrate_legacy_storage_keys(mut backend)');
      break;
    default:
      throw new Error(`op desconocida en el dorado: ${op.op}`);
  }
  lines.push(`    assert_configs_log(backend.log_entries(), ${writesLit(exp.writes)})`);
}

function scenarioTest(sc, idx) {
  const dev = sc.deviation || null;
  if (!dev) {
    for (const op of sc.ops) {
      if (op.result && typeof op.result === 'object' && 'threw' in op.result) {
        throw new Error(
          `el oráculo lanzó ${op.result.threw} en el escenario «${sc.name}» sin bloque de desviación: ` +
            'un lanzamiento nuevo se declara en el corpus, no se aprende en silencio',
        );
      }
    }
  }
  const lines = [`test "configs ${nn(idx)}: ${esc(sc.name)}" {`];
  if (dev) {
    lines.push(`    // DESVIACIÓN DECLARADA (${dev.finding}): este test afirma el comportamiento`);
    lines.push('    // del PORTE declarado en el fichero de casos, no el del oráculo; el del');
    lines.push('    // oráculo queda registrado en el dorado (las ops y el final del escenario).');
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
  const expectedOps = dev ? dev.portOps : sc.ops;
  sc.ops.forEach((op, i) => opLines(sc, op, expectedOps[i], i, lines));
  const fin = dev ? dev.portFinal : sc.final;
  lines.push(`    assert_configs_entries(backend.entries(), ${entriesLit(fin)})`);
  lines.push('}', '');
  return lines;
}

const body = [];
g.scenarios.forEach((sc, i) => body.push(...scenarioTest(sc, i)));

const lines = [
  '/// GENERATED by harness/gen_configs_tests.mjs — do not edit by hand.',
  `/// Parity goldens for the module configs (${g.source} and`,
  '/// src/components/hydro/config.ts), produced by running the REAL oracle TS in',
  '/// composition over its storage layer (with translations.ts and lib/format.ts) in a',
  '/// child process with a recording mock with fault injection. Each test asserts, per',
  '/// op, the result (the flat form of a load or of the default tables; the timings',
  '/// pair, with null meaning "not a finite number"; the exact estimate/normalize',
  '/// string; the ack bool) and the exact write log, plus the final backend state.',
  `/// Oracle: ${g.oracle} @ ${g.oracle_sha}.`,
  'namespace zenblood',
  '',
  '/// Compara dos fotos de estado (pares en orden de inserción).',
  'priv fn assert_configs_entries(actual: Vec<(str, str)>, expected: Vec<(str, str)>) {',
  '    assert actual.len() == expected.len()',
  '    let i: u64 = 0',
  '    while i < expected.len() {',
  '        assert actual[i].0 == expected[i].0',
  '        assert actual[i].1 == expected[i].1',
  '        i += 1',
  '    }',
  '}',
  '',
  '/// Compara el registro de escrituras de una operación.',
  'priv fn assert_configs_log(actual: Vec<(str, Option<str>)>, expected: Vec<(str, Option<str>)>) {',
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
  '/// Un número de unos tiempos contra su esperado: un',
  '/// esperado .None significa «no es un número finito» (el',
  '/// undefined del prototipo, o Infinity/NaN).',
  'priv fn assert_configs_num(actual: f64, expected: Option<f64>) {',
  '    match expected {',
  '        .Some(e) => {',
  '            assert actual == e',
  '        }',
  '        .None => {',
  '            assert actual != actual || actual == 1.0 / 0.0 || actual == -1.0 / 0.0',
  '        }',
  '    }',
  '}',
  '',
  '/// El par {inhale, exhale} de get_config_timings contra',
  '/// sus esperados.',
  'priv fn assert_configs_timings(t: Json, inhale: Option<f64>, exhale: Option<f64>) {',
  '    let i = match json_get(t, "inhale") {',
  '        .Some(Json.Num(n)) => n',
  '        _ => 0.0 / 0.0',
  '    }',
  '    let e = match json_get(t, "exhale") {',
  '        .Some(Json.Num(n)) => n',
  '        _ => 0.0 / 0.0',
  '    }',
  '    assert_configs_num(i, inhale)',
  '    assert_configs_num(e, exhale)',
  '}',
  '',
  '/// El JSON.parse de los textos del corpus (configText y',
  '/// valueText): todos analizan; si uno no analizara, el',
  '/// test cae aquí y no en un .None disfrazado.',
  'priv fn configs_parse(text: str) -> Json {',
  '    match json_parse(text) {',
  '        .Some(v) => v',
  '        .None => {',
  '            assert false',
  '            Json.Null',
  '        }',
  '    }',
  '}',
  '',
];
lines.push(...body);
fs.writeFileSync(outPath, lines.join('\n'));
const totalOps = g.scenarios.reduce((n, s) => n + s.ops.length, 0);
console.log(`configs: ${g.scenarios.length} tests, ${totalOps} operaciones -> ${outPath}`);
