/**
 * Generador de tests Blood desde los dorados de i18n
 * (L-13).
 *
 * Convierte harness/goldens/i18n.json (salida del modo
 * "i18n" de gen-goldens.mjs) en src/i18n_tests.blood: un
 * test del dato y un test por escenario.
 *
 * EL TEST DEL DATO afirma el diccionario ENTERO, no una
 * muestra: el texto de HUB_TRANSLATIONS_JSON byte a byte
 * contra el texto compacto del dorado, su análisis
 * reproducido byte a byte por json_stringify, la lista de
 * idiomas soportados en su orden, y el recorrido clave a
 * clave de los 6 idiomas por hub_translation contra el
 * dorado analizado (con el conteo por idioma y el total
 * afirmados). Si el oráculo cambia una sola traducción y
 * los dorados se regeneran sin regenerar el dato, este
 * test cae: el dato en repo y el oráculo no pueden
 * divergir en silencio.
 *
 * CADA TEST DE ESCENARIO siembra un MemStore con los pares
 * del dorado, lo envuelve en el LogStore de L-07 con los
 * fallos del escenario y modela la ventana con tres
 * valores: win (el window.translations vigente: .None =
 * no hay ventana, .Some(Json.Null) = ventana sin
 * translations) y cur/bub/hyd (los tres globales que la
 * fusión lee; Json.Null = global ausente). Por op afirma
 * el resultado y el registro de escrituras de la op; al
 * final, la foto ordenada del backend. La op init afirma
 * el DIGESTO del fusionado (orden de idiomas, y por
 * idioma: conteo, primera y última clave en orden de
 * enumeración de JS, y el destino de cada clave sonda) y
 * deja el fusionado instalado como translations vigente,
 * como hace el oráculo.
 *
 * Un resultado {other} del oráculo (un get que devolvió
 * algo que no es una cadena: la familia del prototipo)
 * fuera de un escenario de desviación hace fallar la
 * generación: es un hecho a declarar en el corpus, no un
 * dorado que el test aprenda en silencio.
 *
 * DESVIACIONES: si un escenario trae bloque "deviation",
 * el test afirma contra los portOps/portFinal declarados
 * en el fichero de casos — el comportamiento del porte —
 * y lleva la marca de la desviación; el del oráculo queda
 * en el dorado.
 *
 * Uso:
 *   node gen_i18n_tests.mjs <goldens.json> <out_tests.blood>
 */
import fs from 'node:fs';

const [goldensPath, outPath] = process.argv.slice(2);
if (!goldensPath || !outPath) {
  console.error('uso: node gen_i18n_tests.mjs <goldens.json> <out.blood>');
  process.exit(2);
}
const g = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
if (g.mode !== 'i18n') {
  console.error(`se esperaban dorados en modo i18n, llegó modo ${g.mode}`);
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
const optStr = (s) => (s === null || s === undefined ? '.None' : `.Some(${lit(s)})`);
const optJsonText = (v) => (v === undefined ? '.None' : `.Some(${lit(JSON.stringify(v))})`);

// El texto JSON de un global de la ventana del escenario
// (null = el global no está instalado).
function windowGlobal(sc, field) {
  if (!sc.window || sc.window[field] === undefined) return null;
  return sc.window[field];
}

function opLines(sc, op, exp, idx, lines) {
  const v = `r${idx}`;
  lines.push('    backend.clear_log()');
  switch (op.op) {
    case 'normalize':
      lines.push(`    let ${v} = normalize_language(i18n_parse(${lit(op.valueText)}))`);
      lines.push(`    assert ${v} == ${lit(exp.result)}`);
      break;
    case 'supported':
      lines.push(`    let ${v} = supported_languages()`);
      lines.push(`    assert ${v}.len() == ${exp.result.length}`);
      exp.result.forEach((lang, i) => {
        lines.push(`    assert ${v}[${i}] == ${lit(lang)}`);
      });
      break;
    case 'lookup':
      lines.push(`    let ${v} = hub_translation(${lit(op.lang)}, ${lit(op.key)})`);
      lines.push(`    assert_i18n_opt_str(${v}, ${optStr(exp.result)})`);
      break;
    case 'get':
      if (typeof exp.result !== 'string') {
        throw new Error(
          `un get devolvió ${JSON.stringify(exp.result)} en el escenario «${sc.name}» sin bloque de ` +
            'desviación: un observable nuevo se declara en el corpus, no se aprende en silencio',
        );
      }
      lines.push(
        `    let ${v} = get_active_translation(backend, win, ${lit(op.key)}, ${lit(op.default)})`,
      );
      lines.push(`    assert ${v} == ${lit(exp.result)}`);
      break;
    case 'init': {
      const m = `merged${idx}`;
      lines.push(`    let ${m} = init_all_translations(cur, bub, hyd)`);
      lines.push(`    cur = ${m}.clone()`);
      // El fusionado queda instalado como translations
      // vigente, como en el oráculo; la asignación solo se
      // emite si alguna op get lo lee después (si no, el
      // lint caza el local sin uso).
      if (sc.ops.some((o) => o.op === 'get')) {
        lines.push(`    win = .Some(${m}.clone())`);
      }
      const langs = exp.result.langs;
      lines.push(`    assert_i18n_keys(${m}, ${fl(langs)})`);
      for (const lang of langs) {
        const d = exp.result.per[lang];
        lines.push(
          `    assert_i18n_lang_digest(${m}, ${lit(lang)}, ${d.count}, ${optStr(d.first)}, ${optStr(d.last)})`,
        );
        for (const [k, present, value] of d.probes) {
          lines.push(
            `    assert_i18n_probe(${m}, ${lit(lang)}, ${lit(k)}, ${present ? optJsonText(value) : '.None'})`,
          );
        }
      }
      break;
    }
    default:
      throw new Error(`op desconocida en el dorado: ${op.op}`);
  }
  lines.push(`    assert_i18n_log(backend.log_entries(), ${writesLit(exp.writes)})`);
}

function scenarioTest(sc, idx) {
  const dev = sc.deviation || null;
  const lines = [`test "i18n ${nn(idx + 1)}: ${esc(sc.name)}" {`];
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
  // La ventana del escenario modelada, solo en la medida
  // en que las ops la leen (el lint caza los locales sin
  // uso): win es el translations vigente — lo leen get e
  // init — y cur/bub/hyd los globales que la fusión lee
  // (Json.Null = global ausente) — solo los lee init.
  const needsWin = sc.ops.some((o) => o.op === 'get');
  const needsGlobals = sc.ops.some((o) => o.op === 'init');
  if (needsWin) {
    if (sc.window === null) {
      lines.push('    let win: Option<Json> = .None');
    } else {
      const t = windowGlobal(sc, 'translationsText');
      lines.push(
        t === null
          ? '    let win: Option<Json> = .Some(Json.Null)'
          : `    let win: Option<Json> = .Some(i18n_parse(${lit(t)}))`,
      );
    }
  }
  if (needsGlobals) {
    const t = windowGlobal(sc, 'translationsText');
    lines.push(
      t === null ? '    let cur: Json = Json.Null' : `    let cur: Json = i18n_parse(${lit(t)})`,
    );
    const b = windowGlobal(sc, 'bubbleText');
    lines.push(b === null ? '    let bub: Json = Json.Null' : `    let bub: Json = i18n_parse(${lit(b)})`);
    const h = windowGlobal(sc, 'hydroText');
    lines.push(h === null ? '    let hyd: Json = Json.Null' : `    let hyd: Json = i18n_parse(${lit(h)})`);
  }
  const expectedOps = dev ? dev.portOps : sc.ops;
  sc.ops.forEach((op, i) => opLines(sc, op, expectedOps[i], i, lines));
  const fin = dev ? dev.portFinal : sc.final;
  lines.push(`    assert_i18n_entries(backend.entries(), ${entriesLit(fin)})`);
  lines.push('}', '');
  return lines;
}

// ---------------------------------------------------------------------
// El test del dato
// ---------------------------------------------------------------------
function dataTest() {
  const compact = JSON.stringify(g.hub);
  const langs = Object.keys(g.hub);
  const counts = langs.map((l) => Object.keys(g.hub[l]).length);
  const total = counts.reduce((a, b) => a + b, 0);
  const lines = [
    'test "i18n 00: el diccionario como datos — el texto, el análisis y el recorrido entero" {',
    '    // El texto del dato, byte a byte contra el dorado: el',
    '    // JSON.stringify del HUB_TRANSLATIONS real del oráculo.',
    `    assert HUB_TRANSLATIONS_JSON == ${lit(compact)}`,
    '    // La lista cerrada de idiomas, en su orden.',
    '    let sup = supported_languages()',
    `    assert sup.len() == ${langs.length}`,
    ...langs.map((l, i) => `    assert sup[${i}] == ${lit(l)}`),
    '    // El análisis del dato reproduce el texto compacto byte',
    '    // a byte por la forma plana: valores y orden de claves',
    '    // de cada idioma, tal como el oráculo los inserta.',
    '    let hub = hub_translations()',
    `    assert json_stringify(hub) == ${lit(compact)}`,
    '    // El recorrido entero: idioma a idioma y clave a clave,',
    '    // cada entrada del dorado contra el acceso crudo del',
    '    // porte — las ' + total + ' entradas, sin muestreo.',
    `    let golden = i18n_parse(${lit(compact)})`,
    '    let total: u64 = 0',
  ];
  langs.forEach((lang, i) => {
    lines.push(`    total += assert_i18n_dict_walk(golden, ${lit(lang)}, ${counts[i]})`);
  });
  lines.push(`    assert total == ${total}`);
  lines.push('}', '');
  return lines;
}

const body = [];
body.push(...dataTest());
g.scenarios.forEach((sc, i) => body.push(...scenarioTest(sc, i)));

const lines = [
  '/// GENERATED by harness/gen_i18n_tests.mjs — do not edit by hand.',
  `/// Parity goldens for the module i18n (${g.source}), produced by running the REAL`,
  '/// oracle TS in composition over its storage layer in a child process with a',
  '/// recording mock with fault injection and a per-scenario installed window. The',
  '/// first test pins the dictionary AS DATA whole (byte-for-byte text, byte-for-byte',
  '/// re-serialization, and a full key-by-key walk of every language); each scenario',
  '/// test asserts, per op, the result and the exact write log, plus the final',
  '/// backend state. init is asserted by digest (language order; per language the',
  '/// key count, first and last key in JS enumeration order, and the fate of every',
  '/// probe key an input dictionary brings).',
  `/// Oracle: ${g.oracle} @ ${g.oracle_sha}.`,
  'namespace zenblood',
  '',
  '/// Compara dos fotos de estado (pares en orden de inserción).',
  'priv fn assert_i18n_entries(actual: Vec<(str, str)>, expected: Vec<(str, str)>) {',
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
  'priv fn assert_i18n_log(actual: Vec<(str, Option<str>)>, expected: Vec<(str, Option<str>)>) {',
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
  '/// Una Option<str> contra su esperada.',
  'priv fn assert_i18n_opt_str(actual: Option<str>, expected: Option<str>) {',
  '    match expected {',
  '        .Some(e) => {',
  '            match actual {',
  '                .Some(a) => {',
  '                    assert a == e',
  '                }',
  '                .None => {',
  '                    assert false',
  '                }',
  '            }',
  '        }',
  '        .None => {',
  '            assert actual is .None',
  '        }',
  '    }',
  '}',
  '',
  '/// Las claves de un objeto, en orden, contra las esperadas.',
  'priv fn assert_i18n_keys(v: Json, expected: Vec<str>) {',
  '    match v {',
  '        Json.Obj(fs) => {',
  '            assert fs.len() == expected.len()',
  '            let i: u64 = 0',
  '            while i < expected.len() {',
  '                assert fs[i].key == expected[i]',
  '                i += 1',
  '            }',
  '        }',
  '        _ => {',
  '            assert false',
  '        }',
  '    }',
  '}',
  '',
  '/// El digesto de un idioma del fusionado: el conteo de',
  '/// claves y la primera y la última en orden de',
  '/// enumeración de JS.',
  'priv fn assert_i18n_lang_digest(dict: Json, lang: str, count: u64, first: Option<str>, last: Option<str>) {',
  '    let d = match json_get(dict, lang) {',
  '        .Some(v) => v',
  '        .None => {',
  '            assert false',
  '            Json.Null',
  '        }',
  '    }',
  '    match d {',
  '        Json.Obj(fs) => {',
  '            assert fs.len() == count',
  '            if fs.len() > 0 {',
  '                match first {',
  '                    .Some(f) => {',
  '                        assert fs[0].key == f',
  '                    }',
  '                    .None => {}',
  '                }',
  '                match last {',
  '                    .Some(l) => {',
  '                        assert fs[fs.len() - 1].key == l',
  '                    }',
  '                    .None => {}',
  '                }',
  '            }',
  '        }',
  '        _ => {',
  '            assert false',
  '        }',
  '    }',
  '}',
  '',
  '/// Una clave sonda del fusionado: presente con el valor',
  '/// cuya forma compacta se espera, o ausente (.None).',
  'priv fn assert_i18n_probe(dict: Json, lang: str, key: str, expected: Option<str>) {',
  '    let got: Option<Json> = match json_get(dict, lang) {',
  '        .Some(d) => json_get(d, key)',
  '        .None => .None',
  '    }',
  '    match expected {',
  '        .Some(e) => {',
  '            match got {',
  '                .Some(v) => {',
  '                    assert json_stringify(v) == e',
  '                }',
  '                .None => {',
  '                    assert false',
  '                }',
  '            }',
  '        }',
  '        .None => {',
  '            assert got is .None',
  '        }',
  '    }',
  '}',
  '',
  '/// El recorrido de un idioma del diccionario dorado:',
  '/// cada clave contra hub_translation, con el conteo',
  '/// afirmado; devuelve el número de entradas recorridas.',
  'priv fn assert_i18n_dict_walk(golden: Json, lang: str, expected_count: u64) -> u64 {',
  '    let d = match json_get(golden, lang) {',
  '        .Some(v) => v',
  '        .None => {',
  '            assert false',
  '            Json.Null',
  '        }',
  '    }',
  '    let count: u64 = 0',
  '    match d {',
  '        Json.Obj(fs) => {',
  '            for f in fs {',
  '                match f.value {',
  '                    Json.Str(e) => {',
  '                        assert_i18n_opt_str(hub_translation(lang, f.key), .Some(e.clone()))',
  '                    }',
  '                    _ => {',
  '                        assert false',
  '                    }',
  '                }',
  '                count += 1',
  '            }',
  '        }',
  '        _ => {',
  '            assert false',
  '        }',
  '    }',
  '    assert count == expected_count',
  '    count',
  '}',
  '',
  '/// El JSON.parse de los textos del corpus (valueText y',
  '/// los globales de la ventana): todos analizan; si uno',
  '/// no analizara, el test cae aquí y no en un .None',
  '/// disfrazado.',
  'priv fn i18n_parse(text: str) -> Json {',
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
console.log(`i18n: ${g.scenarios.length + 1} tests, ${totalOps} operaciones -> ${outPath}`);
