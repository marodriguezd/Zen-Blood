/**
 * Generador de tests Blood desde los dorados de backup (L-09).
 *
 * Convierte harness/goldens/backup.json (salida del modo
 * "backup" de gen-goldens.mjs) en src/backup_tests.blood: un
 * test por escenario.
 *
 * Cada test siembra un MemStore (pares literales del dorado
 * y/o las siembras programáticas de seedGen, reconstruidas
 * con los builders del propio fichero generado: el texto
 * debe salir byte a byte el que el runner del arnés
 * construyó), lo envuelve en el LogStore de L-07 con los
 * fallos del escenario y ejecuta las ops en orden. Por op
 * afirma: el resultado (la CADENA exacta en export; el
 * objeto resultado en import/importExported — success, la
 * presencia y el valor de message, y la presencia y los
 * conteos de dropped —; el bool en restore), los contadores
 * de StoreEvents y el REGISTRO de escrituras de la op. Al
 * final, la foto ordenada del backend (en "summary", claves
 * y longitudes UTF-16).
 *
 * "importExported" importa la cadena que el export anterior
 * del mismo escenario produjo EN EL TEST (la variable expN
 * de esa op): como la cadena del export se afirma byte a
 * byte en su op, importar la del porte equivale a importar
 * la del oráculo, que es lo que el dorado registra.
 *
 * Los textos de "rawGen" se reconstruyen con los builders
 * backup_hist_count_text / backup_array_field_text /
 * backup_deep_extra_text del fichero generado, byte a byte
 * los que el runner del arnés expande.
 *
 * El reloj y la zona se inyectan como en las piezas
 * anteriores: el "now" de cada op y los resolvedores de
 * Europe/Madrid con prefijo backup_ (backup_offset_at en
 * SEGUNDOS para el saneado de L-06; backup_offset_min en
 * MINUTOS para la racha de L-08).
 *
 * DESVIACIONES: si un escenario trae bloque "deviation", el
 * test afirma contra los portOps/portFinal declarados en el
 * fichero de casos — el comportamiento del porte — y lleva
 * la marca de la desviación; el del oráculo queda en el
 * dorado.
 *
 * Uso:
 *   node gen_backup_tests.mjs <goldens.json> <out_tests.blood>
 */
import fs from 'node:fs';

const [goldensPath, outPath] = process.argv.slice(2);
if (!goldensPath || !outPath) {
  console.error('uso: node gen_backup_tests.mjs <goldens.json> <out.blood>');
  process.exit(2);
}
const g = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
if (g.mode !== 'backup') {
  console.error(`se esperaban dorados en modo backup, llegó modo ${g.mode}`);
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
const writesSummaryLit = (writes) =>
  `[${writes
    .map((w) => (w.op === 'set' ? `(${lit(w.key)}, ${w.len})` : `(${lit(w.key)}, -1)`))
    .join(', ')}]`;
const finalSummaryLit = (pairs) => `[${pairs.map(([k, len]) => `(${lit(k)}, ${len})`).join(', ')}]`;

function resultAssert(v, result) {
  const lines = [];
  const msg = 'message' in result ? `.Some(${lit(result.message)})` : '.None';
  const drop =
    'dropped' in result
      ? `.Some((${result.dropped.breathingDropped}, ${result.dropped.coldDropped}, ${result.dropped.pushUpsDropped}))`
      : '.None';
  lines.push(`    assert_backup_result(${v}, ${result.success}, ${msg}, ${drop})`);
  return lines;
}

function rawExpr(op) {
  if (op.rawText !== undefined) return lit(op.rawText);
  const rg = op.rawGen;
  if (rg.kind === 'histCount') return `backup_hist_count_text(${lit(rg.field)}, ${rg.count})`;
  if (rg.kind === 'arrayField') return `backup_array_field_text(${lit(rg.history)}, ${lit(rg.field)}, ${rg.count})`;
  if (rg.kind === 'deepExtra') return `backup_deep_extra_text(${rg.depth})`;
  throw new Error(`rawGen desconocido en el dorado: ${rg.kind}`);
}

function opLines(sc, op, exp, idx, lines, state) {
  const v = `r${idx}`;
  const ev = `ev${idx}`;
  lines.push('    backend.clear_log()');
  lines.push(`    let ${ev} = StoreEvents.new()`);
  const now = op.now !== undefined ? op.now : 0;
  const args = `mut backend, ${now}, backup_offset_at, backup_offset_min, mut ${ev}`;
  const mode = op.mode === 'overwrite' ? 'ImportMode.Overwrite' : 'ImportMode.Merge';
  switch (op.op) {
    case 'export': {
      const ev2 = `exp${idx}`;
      lines.push(`    let ${ev2} = export_backup_json(${args})`);
      state.lastExport = ev2;
      if (sc.summary) {
        lines.push(`    assert backup_utf16_len(${ev2}) == ${exp.result.len}`);
      } else {
        lines.push(`    assert ${ev2} == ${lit(exp.result)}`);
      }
      break;
    }
    case 'import':
      lines.push(`    let ${v} = import_backup_json(mut backend, ${rawExpr(op)}, ${mode}, ${now}, backup_offset_at, backup_offset_min, mut ${ev})`);
      lines.push(...resultAssert(v, exp.result));
      break;
    case 'importExported':
      if (!state.lastExport) throw new Error('importExported sin export previo en el escenario');
      lines.push(`    let ${v} = import_backup_json(mut backend, ${state.lastExport}, ${mode}, ${now}, backup_offset_at, backup_offset_min, mut ${ev})`);
      lines.push(...resultAssert(v, exp.result));
      break;
    case 'restore':
      lines.push(`    let ${v} = restore_previous_store(${args})`);
      lines.push(`    assert ${v} == ${exp.result}`);
      break;
    default:
      throw new Error(`op desconocida en el dorado: ${op.op}`);
  }
  const evExp = exp.events;
  lines.push(
    `    assert_backup_events(${ev}, ${evExp['zen-badge-unlocked']}, ${evExp['zen-sync']}, ${evExp['zen-store-update']})`,
  );
  if (sc.summary) {
    lines.push(`    assert_backup_log_summary(backend.log_entries(), ${writesSummaryLit(exp.writes)})`);
  } else {
    lines.push(`    assert_backup_log(backend.log_entries(), ${writesLit(exp.writes)})`);
  }
}

function scenarioTest(sc, idx) {
  const dev = sc.deviation || null;
  const lines = [`test "backup ${nn(idx)}: ${esc(sc.name)}" {`];
  if (dev) {
    lines.push(`    // DESVIACIÓN DECLARADA (${dev.finding}): este test afirma el comportamiento`);
    lines.push('    // del PORTE declarado en el fichero de casos, no el del oráculo; el del');
    lines.push('    // oráculo queda registrado en el dorado (las ops y el final del escenario).');
    lines.push(`    // ${dev.note}`);
  }
  lines.push('    let inner = MemStore.new()');
  // El orden de instalación espeja el expandSeed del runner:
  // primero seedGen y después los pares de seed.
  for (const gen of sc.seedGen || []) {
    if (gen.kind === 'storeSeries') {
      lines.push(
        `    inner.set_item(${lit(gen.key || 'zen_wimhof_store')}, backup_series_text(${gen.count}, ${gen.startMs}, ${gen.stepMs}))?`,
      );
    } else if (gen.kind === 'bubbleSeries') {
      lines.push(
        `    inner.set_item(${lit(gen.key || 'bubbleBreathingHistory')}, backup_bubble_series_text(${gen.count}, ${gen.startMs}, ${gen.stepMs}))?`,
      );
    } else if (gen.kind === 'deepStore') {
      lines.push(
        `    inner.set_item(${lit(gen.key || 'zen_wimhof_store')}, backup_deep_text(${gen.depth}))?`,
      );
    } else {
      throw new Error(`seedGen desconocido en el dorado: ${gen.kind}`);
    }
  }
  for (const [k, v] of sc.seed || []) {
    lines.push(`    inner.set_item(${lit(k)}, ${lit(v)})?`);
  }
  const f = sc.faults || {};
  lines.push(
    `    let backend = LogStore.new(move inner, ${fl(f.get)}, ${fl(f.set)}, ${fl(f.remove)}, ${fl(f.setOnce)})`,
  );
  const expectedOps = dev ? dev.portOps : sc.ops;
  const state = { lastExport: null };
  sc.ops.forEach((op, i) => opLines(sc, op, expectedOps[i], i, lines, state));
  if (sc.summary) {
    const fin = dev ? dev.portFinal : sc.final;
    lines.push(`    assert_backup_entries_summary(backend.entries(), ${finalSummaryLit(fin)})`);
  } else {
    const fin = dev ? dev.portFinal : sc.final;
    lines.push(`    assert_backup_entries(backend.entries(), ${entriesLit(fin)})`);
  }
  lines.push('}', '');
  return lines;
}

// Las plantillas del oráculo para el builder de series:
// espejo de las del runner del arnés (la siembra espejo
// deliberada que la crítica de L-07 dejó anotada).
function daysArray(completedDays) {
  const days = [];
  for (let d = 1; d <= 20; d++) {
    const t = d <= 5 ? 15 : d <= 10 ? 30 : d <= 15 ? 45 : 60;
    const o = { day: d, targetSec: t, completed: false };
    const c = (completedDays || {})[d];
    if (c) {
      o.completed = true;
      if (c.completedAt !== undefined) o.completedAt = c.completedAt;
      if (c.actualSec !== undefined) o.actualSec = c.actualSec;
    }
    days.push(o);
  }
  return days;
}
const BADGE_DEFS = [
  ['first_breath', 'badgeFirstBreath', 'badgeFirstBreathDesc', '\u{1FAD1}', 'breathing'],
  ['first_ice', 'badgeFirstIce', 'badgeFirstIceDesc', '\u{2744}\u{FE0F}', 'cold'],
  ['retention_2m', 'badgeRetention2m', 'badgeRetention2mDesc', '\u{23F1}\u{FE0F}', 'breathing'],
  ['retention_3m', 'badgeRetention3m', 'badgeRetention3mDesc', '\u{1F31F}', 'breathing'],
  ['pushup_apnea', 'badgePushUp', 'badgePushUpDesc', '\u{1F4AA}', 'breathing'],
  ['ice_plunge', 'badgeIcePlunge', 'badgeIcePlungeDesc', '\u{1F9CA}', 'cold'],
  ['streak_7', 'badgeStreak7', 'badgeStreak7Desc', '\u{1F525}', 'streak'],
  ['streak_21', 'badgeStreak21', 'badgeStreak21Desc', '\u{1F3C6}', 'streak'],
  ['challenge_week1', 'badgeChallengeW1', 'badgeChallengeW1Desc', '\u{1F6E1}\u{FE0F}', 'challenge'],
  ['challenge_completed', 'badgeChallengeDone', 'badgeChallengeDoneDesc', '\u{1F451}', 'challenge'],
];
function badgesArray(unlocked) {
  return BADGE_DEFS.map(([id, tk, dk, icon, cat]) => {
    const o = { id, titleKey: tk, descKey: dk, icon, category: cat, unlocked: false };
    if (unlocked && id in unlocked) { o.unlocked = true; o.unlockedAt = unlocked[id]; }
    return o;
  });
}
const SERIES_DAYS = JSON.stringify(daysArray({}));
const SERIES_BADGES = JSON.stringify(badgesArray({ first_breath: 1767225600000 }));

const body = [];
g.scenarios.forEach((sc, i) => body.push(...scenarioTest(sc, i)));

const lines = [
  '/// GENERATED by harness/gen_backup_tests.mjs — do not edit by hand.',
  `/// Parity goldens for the backup region of the unified store (${g.source}), produced`,
  '/// by running the REAL oracle TS in composition over its storage layer in a child',
  '/// process with a fixed timezone, a frozen per-op clock, a recording mock with fault',
  '/// injection and an event boundary counted by name. Each test asserts, per op, the',
  '/// result (the exact export string; the import result object with the presence of',
  '/// message/dropped; the restore bool), the event counters and the exact write log,',
  '/// plus the final backend state.',
  `/// Oracle: ${g.oracle} @ ${g.oracle_sha}.`,
  'namespace zenblood',
  '',
  '/// Compara dos fotos de estado (pares en orden de inserción).',
  'priv fn assert_backup_entries(actual: Vec<(str, str)>, expected: Vec<(str, str)>) {',
  '    assert actual.len() == expected.len()',
  '    let i: u64 = 0',
  '    while i < expected.len() {',
  '        assert actual[i].0 == expected[i].0',
  '        assert actual[i].1 == expected[i].1',
  '        i += 1',
  '    }',
  '}',
  '',
  '/// La longitud de una cadena en unidades de código UTF-16',
  '/// (la métrica del `.length` de JS que el dorado registra',
  '/// en los escenarios resumen).',
  'priv fn backup_utf16_len(s: str) -> u64 {',
  '    let n: u64 = 0',
  '    for c in s.chars() {',
  '        if c > 0xFFFF {',
  '            n += 2',
  '        } else {',
  '            n += 1',
  '        }',
  '    }',
  '    n',
  '}',
  '',
  '/// La foto de estado de un escenario resumen: claves en',
  '/// orden y longitud de cada valor en unidades UTF-16.',
  'priv fn assert_backup_entries_summary(actual: Vec<(str, str)>, expected: Vec<(str, u64)>) {',
  '    assert actual.len() == expected.len()',
  '    let i: u64 = 0',
  '    while i < expected.len() {',
  '        assert actual[i].0 == expected[i].0',
  '        assert backup_utf16_len(actual[i].1) == expected[i].1',
  '        i += 1',
  '    }',
  '}',
  '',
  '/// Compara el registro de escrituras de una operación.',
  'priv fn assert_backup_log(actual: Vec<(str, Option<str>)>, expected: Vec<(str, Option<str>)>) {',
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
  '/// El registro de un escenario resumen: (clave, longitud',
  '/// UTF-16) por set y (clave, -1) por remove.',
  'priv fn assert_backup_log_summary(actual: Vec<(str, Option<str>)>, expected: Vec<(str, i64)>) {',
  '    assert actual.len() == expected.len()',
  '    let i: u64 = 0',
  '    while i < expected.len() {',
  '        assert actual[i].0 == expected[i].0',
  '        if expected[i].1 < 0 {',
  '            assert actual[i].1 is .None',
  '        } else {',
  '            match actual[i].1 {',
  '                .Some(v) => {',
  '                    assert backup_utf16_len(v) == expected[i].1.to_u64()',
  '                }',
  '                .None => {',
  '                    assert false',
  '                }',
  '            }',
  '        }',
  '        i += 1',
  '    }',
  '}',
  '',
  '/// Los tres contadores de la frontera de eventos.',
  'priv fn assert_backup_events(ev: StoreEvents, badge: u64, sync: u64, upd: u64) {',
  '    assert ev.badge_unlocked == badge',
  '    assert ev.sync == sync',
  '    assert ev.store_update == upd',
  '}',
  '',
  '/// El resultado de un import: success, la presencia y el',
  '/// valor de message, y la presencia y los conteos de',
  '/// dropped (la tupla es (breathing, cold, pushUps)).',
  'priv fn assert_backup_result(r: ImportResult, success: bool, message: Option<str>, dropped: Option<(u64, u64, u64)>) {',
  '    assert r.success == success',
  '    match (r.message, message) {',
  '        (.Some(a), .Some(e)) => assert a == e',
  '        (.None, .None) => {}',
  '        _ => assert false',
  '    }',
  '    match (r.dropped, dropped) {',
  '        (.Some(rep), .Some((bd, cd, pd))) => {',
  '            assert rep.breathing_dropped == bd',
  '            assert rep.cold_dropped == cd',
  '            assert rep.pushups_dropped == pd',
  '        }',
  '        (.None, .None) => {}',
  '        _ => assert false',
  '    }',
  '}',
  '',
  '/// El resolvedor de Europe/Madrid en SEGUNDOS (el del',
  '/// saneado de L-06).',
  'priv fn backup_offset_at(utc_ms: i64) -> i64 {',
  '    if utc_ms < -2177452800000 {',
  '        -884',
  '    } else if utc_ms < 820857600000 {',
  '        3600',
  '    } else if backup_is_cest(utc_ms) {',
  '        7200',
  '    } else {',
  '        3600',
  '    }',
  '}',
  '',
  '/// El mismo resolvedor en MINUTOS (el de la racha de L-08).',
  'priv fn backup_offset_min(utc_ms: f64) -> f64 {',
  '    let ms = utc_ms.floor().to_i64()',
  '    if ms < 820857600000 {',
  '        60.0',
  '    } else if backup_is_cest(ms) {',
  '        120.0',
  '    } else {',
  '        60.0',
  '    }',
  '}',
  '',
  'priv fn backup_is_cest(utc_ms: i64) -> bool {',
  '    let (y, _, _) = civil_from_days(floor_div(utc_ms, 86400000))',
  '    let start = backup_last_sunday_ms(y, 3)',
  '    let end = backup_last_sunday_ms(y, 10)',
  '    utc_ms >= start && utc_ms < end',
  '}',
  '',
  'priv fn backup_last_sunday_ms(y: i64, month: i64) -> i64 {',
  '    let z = days_from_civil(y, month, 31)',
  '    let dow = ((z % 7) + 11) % 7',
  '    (z - dow) * 86400000 + 3600000',
  '}',
  '',
  '/// Las plantillas que el runner del arnés siembra en las',
  '/// series, como texto.',
  `priv const BACKUP_SERIES_DAYS: str = ${lit(SERIES_DAYS)}`,
  `priv const BACKUP_SERIES_BADGES: str = ${lit(SERIES_BADGES)}`,
  '',
  '/// seedGen "storeSeries": el texto de un store normalizado',
  '/// con `count` registros breathing g<i>, byte a byte el que',
  '/// construye el runner del arnés.',
  'priv fn backup_series_text(count: u64, start_ms: i64, step_ms: i64) -> str {',
  '    let s = ""',
  '    s.push("{\\"version\\":1,\\"breathingHistory\\":[")',
  '    let i: u64 = 0',
  '    while i < count {',
  '        if i > 0 {',
  '            s.push(",")',
  '        }',
  '        s.push("{\\"id\\":\\"g")',
  '        s.push(std.text.show(i))',
  '        s.push("\\",\\"date\\":")',
  '        std.text.push_i64(mut s, start_ms + i.to_i64() * step_ms)',
  '        s.push(",\\"rounds\\":1,\\"retentionTimes\\":[60],\\"totalRetentionTime\\":60,\\"breathsPerRound\\":30,\\"pace\\":\\"standard\\"}")',
  '        i += 1',
  '    }',
  '    s.push("],\\"coldHistory\\":[],\\"pushUpHistory\\":[],\\"challengeDays\\":")',
  '    s.push(BACKUP_SERIES_DAYS)',
  '    s.push(",\\"badges\\":")',
  '    s.push(BACKUP_SERIES_BADGES)',
  '    s.push("}")',
  '    s',
  '}',
  '',
  '/// seedGen "bubbleSeries": la clave legacy de burbuja con',
  '/// `count` registros crudos mínimos g<i>.',
  'priv fn backup_bubble_series_text(count: u64, start_ms: i64, step_ms: i64) -> str {',
  '    let s = ""',
  '    s.push("[")',
  '    let i: u64 = 0',
  '    while i < count {',
  '        if i > 0 {',
  '            s.push(",")',
  '        }',
  '        s.push("{\\"id\\":\\"g")',
  '        s.push(std.text.show(i))',
  '        s.push("\\",\\"date\\":")',
  '        std.text.push_i64(mut s, start_ms + i.to_i64() * step_ms)',
  '        s.push(",\\"retentionSeconds\\":10}")',
  '        i += 1',
  '    }',
  '    s.push("]")',
  '    s',
  '}',
  '',
  '/// seedGen "deepStore": un store con un campo extra',
  '/// anidado a `depth` arrays.',
  'priv fn backup_deep_text(depth: u64) -> str {',
  '    let s = ""',
  '    s.push("{\\"version\\":1,\\"breathingHistory\\":[],\\"coldHistory\\":[],\\"pushUpHistory\\":[],\\"challengeDays\\":[],\\"badges\\":[],\\"extra\\":")',
  '    let i: u64 = 0',
  '    while i < depth {',
  '        s.push("[")',
  '        i += 1',
  '    }',
  '    s.push("1")',
  '    i = 0',
  '    while i < depth {',
  '        s.push("]")',
  '        i += 1',
  '    }',
  '    s.push("}")',
  '    s',
  '}',
  '',
  '/// La envoltura que los builders de rawGen comparten.',
  'priv const BACKUP_ENVELOPE_A: str = "{\\"appName\\":\\"Zen Wim Hof Method Suite\\",\\"exportedAt\\":\\"2026-01-15T00:00:00.000Z\\",\\"version\\":1,\\"data\\":{"',
  '',
  '/// rawGen "histCount": una envoltura válida cuyo historial',
  '/// `field` trae `count` registros mínimos g<i> (con',
  '/// pushUps/retentionSeconds para que los tres historiales',
  '/// los acepten), byte a byte la del runner del arnés.',
  'priv fn backup_hist_count_text(field: str, count: u64) -> str {',
  '    let recs = ""',
  '    let i: u64 = 0',
  '    while i < count {',
  '        if i > 0 {',
  '            recs.push(",")',
  '        }',
  '        recs.push("{\\"id\\":\\"g")',
  '        recs.push(std.text.show(i))',
  '        recs.push("\\",\\"date\\":1767225600000,\\"pushUps\\":5,\\"retentionSeconds\\":30}")',
  '        i += 1',
  '    }',
  '    let arr = "["',
  '    arr.push(recs)',
  '    arr.push("]")',
  '    let b = "[]"',
  '    let c = "[]"',
  '    let p = "[]"',
  '    if field == "breathingHistory" {',
  '        b = arr',
  '    } else if field == "coldHistory" {',
  '        c = arr',
  '    } else {',
  '        p = arr',
  '    }',
  '    let s = BACKUP_ENVELOPE_A',
  '    s.push("\\"breathingHistory\\":")',
  '    s.push(b)',
  '    s.push(",\\"coldHistory\\":")',
  '    s.push(c)',
  '    s.push(",\\"pushUpHistory\\":")',
  '    s.push(p)',
  '    s.push(",\\"challengeDays\\":[],\\"badges\\":[]}}")',
  '    s',
  '}',
  '',
  '/// rawGen "arrayField": una envoltura con un registro cuyo',
  '/// array `field` trae `count` elementos (1 en numéricos,',
  '/// "x" en sensations), byte a byte la del runner.',
  'priv fn backup_array_field_text(history: str, field: str, count: u64) -> str {',
  '    let elem = if field == "sensations" { "\\"x\\"" } else { "1" }',
  '    let elems = ""',
  '    let i: u64 = 0',
  '    while i < count {',
  '        if i > 0 {',
  '            elems.push(",")',
  '        }',
  '        elems.push(elem)',
  '        i += 1',
  '    }',
  '    let rec = "{\\"id\\":\\"big\\",\\"date\\":1767225600000,\\""',
  '    rec.push(field)',
  '    rec.push("\\":[")',
  '    rec.push(elems)',
  '    rec.push("]}")',
  '    let b = "[]"',
  '    let c = "[]"',
  '    if history == "breathingHistory" {',
  '        b = "["',
  '        b.push(rec)',
  '        b.push("]")',
  '    } else {',
  '        c = "["',
  '        c.push(rec)',
  '        c.push("]")',
  '    }',
  '    let s = BACKUP_ENVELOPE_A',
  '    s.push("\\"breathingHistory\\":")',
  '    s.push(b)',
  '    s.push(",\\"coldHistory\\":")',
  '    s.push(c)',
  '    s.push(",\\"pushUpHistory\\":[],\\"challengeDays\\":[],\\"badges\\":[]}}")',
  '    s',
  '}',
  '',
  '/// rawGen "deepExtra": una envoltura con un campo extra',
  '/// anidado a `depth` arrays dentro de data.',
  'priv fn backup_deep_extra_text(depth: u64) -> str {',
  '    let s = BACKUP_ENVELOPE_A',
  '    s.push("\\"breathingHistory\\":[],\\"coldHistory\\":[],\\"pushUpHistory\\":[],\\"challengeDays\\":[],\\"badges\\":[],\\"extra\\":")',
  '    let i: u64 = 0',
  '    while i < depth {',
  '        s.push("[")',
  '        i += 1',
  '    }',
  '    s.push("1")',
  '    i = 0',
  '    while i < depth {',
  '        s.push("]")',
  '        i += 1',
  '    }',
  '    s.push("}}")',
  '    s',
  '}',
  '',
];
lines.push(...body);
fs.writeFileSync(outPath, lines.join('\n'));
const totalOps = g.scenarios.reduce((n, s) => n + s.ops.length, 0);
console.log(`backup: ${g.scenarios.length} tests, ${totalOps} operaciones -> ${outPath}`);
