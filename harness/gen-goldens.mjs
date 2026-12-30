/**
 * Generador de dorados de Zen-Blood (lado oráculo).
 *
 * Ejecuta el TypeScript REAL del Zen publicado (nunca una relectura)
 * sobre un corpus de casos y emite las salidas esperadas como JSON.
 * Receta de transpilación: la misma que la suite T5 del propio Zen
 * (tests/store/zen-store.test.js) y que el generador del piloto
 * Blood+Wasm: el `tsc` del propio oráculo, CommonJS/ES2020, emit-only.
 *
 * Uso:
 *   node gen-goldens.mjs <cases.json> <goldens-out.json>
 *
 * PIN DEL ORÁCULO (arreglo F2 de la crítica de L-02): los dorados
 * solo valen contra UN commit del oráculo, así que el generador
 * lo hace cumplir en vez de fiarse de una constante: resuelve el
 * HEAD real con `git rev-parse HEAD` sobre el árbol del oráculo
 * y FALLA si no coincide con el pin declarado (constante
 * ORACLE_PIN de abajo, sobreescribible con ZEN_ORACLE_SHA) o si
 * el árbol tiene cambios sin commitar — un dorado generado de un
 * árbol movido o sucio quedaría estampado con un SHA falso, que
 * es exactamente lo que cazó la crítica. El `oracle_sha` que se
 * estampa es siempre el HEAD real ya verificado, nunca el pin a
 * secas. Si el oráculo no es un árbol git (una extracción con
 * `git archive`, p. ej.) no hay HEAD que resolver: solo se
 * acepta si el pin viene declarado en el entorno y se avisa en
 * voz alta de que no se ha podido verificar. Mover el pin es un
 * acto deliberado: se actualizan en el mismo cambio la constante
 * ORACLE_PIN, el README y el AGENTS de la repo, y se regenera
 * todo.
 *
 * El fichero de casos declara: fn, source (ruta en el oráculo),
 * export (nombre exportado) y cases[] con {in} (un argumento) —
 * las piezas con más argumentos/storage/reloj añadirán su adaptador
 * en su PR, siguiendo el patrón del piloto (MockStorage + reloj
 * congelado V_NOW) que este script ya deja preparado abajo.
 *
 * Adaptación L-02 (formatos): un fichero de casos puede declarar
 * además "extra_files" (rutas del oráculo que el fuente importa,
 * p. ej. el store del que cuelga useZenStats.ts) y "jsx": true
 * (fuentes .tsx: se añade --jsx react-jsx a la transpilación).
 * Con cualquiera de los dos, los ficheros se transpilan juntos
 * conservando su estructura relativa bajo src/ y los casos se
 * evalúan en un proceso hijo de Node con NODE_PATH apuntando al
 * node_modules del oráculo, para que los imports externos reales
 * (react, lucide-react) resuelvan contra el oráculo, nunca contra
 * una copia. El TS ejecutado sigue siendo el del oráculo, entero.
 *
 * Modo "json" (campo "mode": "json" en el fichero de casos): la
 * pieza bajo paridad no es una función del oráculo sino la
 * semántica JSON de su runtime (Node/V8: JSON.parse y
 * JSON.stringify reales, ejecutados aquí mismo). El fichero de
 * casos trae cuatro grupos de textos JSON: roundtrip[], deep_eq[]
 * (pares {a, b}), strip[] e invalid[]; los dorados guardan, por
 * caso, la forma canónica y la forma plana definidas abajo.
 *
 * Modo "streak" (campo "mode": "streak", pieza L-03): la pieza es
 * el algoritmo de racha de días civiles de src/services/streak.ts
 * (computeStreaks + civilDayNumber), cuya salida depende de la
 * zona horaria local. El fichero de casos declara "tz" (la del
 * porte: Europe/Madrid), "civil_export" y casos con {note, dates,
 * now}: cada fecha es una cadena ISO local sin sufijo (se analiza
 * como hora local bajo esa TZ, como en la Tier 6 del oráculo) o
 * un objeto {"ms": n} para instantes que una cadena no puede
 * expresar (la segunda 02:30 del día de otoño, p. ej.). TODA la
 * evaluación corre en un proceso hijo de Node con TZ fijada a la
 * declarada — el proceso padre no toca un solo Date — y el dorado
 * guarda por cada fecha (y por el «ahora») el registro
 * {ms, off, day}: el instante en ms, su offset local en minutos
 * en ese instante (-getTimezoneOffset(), con el signo de
 * «local = UTC + off») y el civilDayNumber del oráculo; una fecha
 * inválida (Invalid Date) se guarda con los tres campos a null.
 * Dos matices con ms crudo {"ms": n} (crítica de L-03): si el ms
 * es finito pero cae fuera del rango de Date, el registro
 * conserva el ms declarado con off 0 y day null — el lado Blood
 * debe filtrarlo por la cota de rango, no por NaN —; y si el ms
 * es fraccionario, el registro lo lleva tal cual, con el día y
 * el offset del Date real (que ya aplicó TimeClip): el lado
 * Blood reproduce el truncado hacia cero. Un tercer registro con
 * day null y el offset real es el Date válido cuyo día local
 * re-codificado cae fuera del rango (el mínimo en zonas de
 * offset negativo): civilDayNumber da NaN y el registro lo trae
 * tal cual, con su ms y su offset de verdad.
 * El lado Blood consume {ms, off} tal cual: nunca re-deriva la
 * zona, porque Blood no tiene base TZ — la cáscara futura aporta
 * el offset por instante, igual que aporta el reloj.
 *
 * Modo "storage" (campo "mode": "storage", pieza L-04): la pieza
 * es la capa síncrona de src/platform/storage.ts (fachada sobre
 * backend, migración omega_* -> zen_*, ayudantes JSON y el
 * MemoryBackend). Es una pieza CON ESTADO, así que el fichero de
 * casos declara escenarios: una siembra, una secuencia de
 * operaciones y el dorado guarda el resultado de cada operación
 * más el estado final ordenado del almacén (patrón Tier 5 del
 * propio oráculo: el TS real contra un MockStorage con inyección
 * de fallos). Dos clases de escenario:
 * - "facade": las operaciones corren contra las exportaciones
 *   reales de la fachada con un MockStorage como localStorage
 *   global (el espejo del de la Tier 5: setItem coacciona con
 *   String() y puede lanzar QuotaExceededError) al que el caso
 *   puede inyectar fallos por clave en get/set/remove
 *   ("faults": {get, set, remove, quotaSet}; quotaSet entra en
 *   set con el error de cuota del oráculo: la fachada lo aplana
 *   al mismo false). La siembra entra directa en el mapa del
 *   mock, sin pasar por los fallos. Entre escenarios se llama a
 *   __resetStorageBackend() y se instala un mock nuevo.
 * - "memory": las operaciones corren contra la clase
 *   MemoryBackend real. MemoryBackend e isAppStorageKey NO están
 *   exportados por el módulo: el arnés los alcanza con un shim
 *   de dos líneas añadido a la SALIDA transpilada en el dir
 *   temporal (module.exports.__MemoryBackend / __isAppStorageKey);
 *   el fuente del oráculo no se toca y el código ejecutado es el
 *   suyo, entero. Las claves/valores de un caso memory son
 *   valores etiquetados ({t:"str"|"num"|"bool", v} | {t:"null"} |
 *   {t:"undef"}) para poder pasar por la coerción String() real;
 *   el dorado guarda, por operación, los argumentos YA
 *   coaccionados que el lado Blood debe reproducir, porque en
 *   Blood la frontera ya es str. La única operación sin coerción
 *   en el oráculo es getItem (una clave no cadena no encuentra
 *   nada en JS): por eso un get de un caso memory exige clave
 *   {t:"str"} — el caso «get con clave no cadena» no es
 *   expresable en el porte y está declarado en src/storage.blood.
 * Los valores de getJson/setJson viajan como TEXTO JSON
 * (fallbackText / valueText) y el oráculo los analiza con su
 * JSON.parse: así un 1e999 del caso es el Infinity real y no el
 * null que el JSON del propio fichero de casos haría de él. El
 * resultado de un getJson se guarda por su forma canónica (la
 * definición de la casa, arriba).
 *
 * Modo "history" (campo "mode": "history", pieza L-05): la pieza
 * es la factoría createModuleHistory de src/platform/
 * historyStore.ts, ejecutada en COMPOSICIÓN REAL sobre el
 * storage.ts del oráculo (extra_files lo trae; la fachada
 * platformStorage es la de L-04, que aplana los fallos del
 * backend a bool/null y nunca lanza). Es una pieza CON ESTADO y
 * CON RELOJ: el fichero de casos declara escenarios {name, key,
 * app, seed, seedSeries, faults, ops}. La evaluación instala un
 * MockStorage con inyección de fallos por clave (get/set/remove;
 * "setOnce" falla solo el primer intento de set de la clave) como
 * localStorage global, un Date congelado (subclase cuyo now() y
 * cuyo constructor sin argumentos devuelven el ms fijado por la
 * operación) y una frontera de eventos mínima (window.
 * dispatchEvent cuenta las llamadas a dispatchSync por su evento
 * 'subapp-sync', uno por llamada; CustomEvent es un portador de
 * type/detail). Entre escenarios se instala un mock nuevo y se
 * llama a __resetStorageBackend() del módulo de storage real.
 * Las ops son load / add {sessionText, now} / update {id,
 * updatesText} / remove {id} / clear / dispatch; el dorado guarda
 * por op su resultado (la id de add; la forma canónica del array
 * en load; null en el resto) y el nº de dispatchSync que la op
 * disparó, más el estado final ordenado del almacén. Si una op
 * LANZA en el oráculo (el TypeError de update/remove al leer
 * `s.id` de una entrada null), el resultado registrado es
 * {threw: <nombre del error>} con los despachos que la op llegó
 * a hacer (ninguno: el lanzamiento precede a save). Las
 * sesiones y los updates viajan como TEXTO JSON (sessionText /
 * updatesText) analizado con el JSON.parse real, como en el modo
 * storage. "seedSeries": {count} siembra la clave del escenario
 * con un array de `count` entradas {"id":"s<i>","date":<ISO
 * fijo>,"n":<i>} generado por el propio arnés (la serie expandida
 * es lo que el dorado guarda como seed): es la siembra de los
 * escenarios del tope de 500, que escrita a mano sería ilegible.
 * "seedDeep": {depth, before, after} siembra la clave con el
 * array [...before, deep, ...after], donde deep es la entrada
 * {"id":"deep","date":<ISO fijo>,"v":<1 anidado en `depth`
 * arrays>} construida por el propio arnés: es la siembra de los
 * escenarios de anidamiento profundo (la ventana del MAX_DEPTH
 * de L-01 y la degradación vía JSON.stringify), que escrita a
 * mano sería imposible.
 * DESVIACIONES (campo "deviation" del escenario, con
 * {finding, note, portOps, portFinal}): el dorado registra el
 * comportamiento del ORÁCULO como siempre (ops y final), y el
 * bloque de desviación — declarado a mano en el fichero de
 * casos, que es donde la desviación se decide y se revisa —
 * viaja copiado al dorado con las referencias "@seed" de
 * portFinal resueltas al raw exacto sembrado en la clave del
 * escenario. portOps es paralelo a ops (mismo formato de
 * resultado y de despachos) y portFinal es la foto de estado
 * que el PORTE debe dejar: el generador de tests afirma contra
 * ellos, marcados como desviación, en vez de contra el oráculo.
 *
 * Modo "sanitize" (campo "mode": "sanitize", pieza L-06): la
 * pieza es la capa de saneado de src/services/zenStore.ts
 * (parseDateMs, los validadores primitivos, los tres sanitizers
 * de registro, challengeDays/badges contra plantillas,
 * sanitizeHistory y normalizeStoreData con su rotación y su
 * reporte de descartes). Son funciones puras Json -> Json, pero
 * parseDateMs depende de la zona horaria local (Date.parse), así
 * que TODA la evaluación corre en un proceso hijo con TZ fijada
 * a la declarada en el fichero de casos (la del porte:
 * Europe/Madrid), como en el modo streak. Las entradas viajan
 * como TEXTO JSON ("inText") analizado con el JSON.parse real en
 * el hijo: así un 1e999 del caso es el Infinity real. Varias
 * funciones del alcance NO están exportadas por el módulo
 * (finiteNumber, clampedNumber, los sanitizers...): el arnés las
 * alcanza con un shim añadido a la SALIDA transpilada en el dir
 * temporal (module.exports.__x = x), el patrón de L-04; el
 * fuente del oráculo no se toca y el código ejecutado es el
 * suyo, entero (zenStore se transpila con sus imports reales:
 * platform/storage y services/streak, vía extra_files).
 * Los grupos del fichero de casos: parseDateMs, finiteNumber,
 * clampedNumber {min, max}, sanitizeStringArray, sanitizeId
 * {fallback}, breathing/cold/pushup {idx}, challengeDays,
 * badges, history {sanitizer} y normalize. La salida de cada
 * caso: el número crudo o null (null cubre el null de JS y el
 * undefined de los validadores: cada grupo sabe cuál de los dos
 * es el suyo), {canon} con la forma canónica de la casa para
 * valores compuestos, {canon, dropped} en history y
 * {canon, report} en normalize. Casos con "gen" en vez de
 * "inText": la entrada se construye programáticamente en el
 * hijo (arrays de 1005/100001 elementos y las siembras de la
 * rotación de 5000, ilegibles a mano); en normalize, un caso
 * "gen" guarda {summary, report} en vez del canon entero: por
 * historial, longitud y canon del primer y último registro
 * (más el canon de challengeDays y badges), que es lo que fija
 * la rotación sin un dorado de medio megabyte.
 * DESVIACIONES en este modo (casos de parseDateMs con campo
 * "deviation" {finding, note, portOut}, adaptación del formato
 * de L-05 a funciones puras): el dorado registra el
 * comportamiento del ORÁCULO en "out" como siempre, y el bloque
 * de desviación — declarado a mano en el fichero de casos, que
 * es donde la desviación se decide y se revisa — viaja copiado
 * al dorado. portOut es el resultado que el PORTE debe dar: el
 * generador de tests afirma contra él, marcado como desviación
 * declarada, en vez de contra el "out" del oráculo.
 *
 * Modo "badges" (campo "mode": "badges", pieza L-08): la pieza
 * es computeStoreStreak, evaluateBadges y
 * evaluateAndPersistBadges de src/services/zenStore.ts, sobre el
 * store Json ya saneado por L-06. La evaluación corre en un
 * proceso hijo con TZ fijada a la del fichero de casos (la del
 * porte: Europe/Madrid), como en los modos streak y sanitize:
 * computeStoreStreak agrupa por día civil LOCAL vía el Date
 * real. El reloj se congela con la subclase FrozenDate del modo
 * history (Date.now() y new Date() sin argumentos devuelven el
 * "now" del escenario): es el instante que el oráculo lee para
 * unlockedAt y para anclar la racha. La frontera del evento
 * 'zen-badge-unlocked' se cuenta con stubs de window y
 * CustomEvent, como la de history cuenta 'subapp-sync'. El
 * store entra como TEXTO ("storeText") analizado con el
 * JSON.parse real en el hijo (un 1e999 del caso es el Infinity
 * real) y sale como JSON.stringify del store mutado: la FORMA
 * PLANA, que fija también el orden de campos — al desbloquear,
 * unlockedAt se añade al final del objeto insignia si no
 * estaba, o se sustituye en su posición si estaba —. Tres
 * clases de escenario: "evaluate" {streak, now} -> {changed,
 * storeText}; "streak" {now} -> {streak}; "persist" {streak?
 * (ausente = la calcula el oráculo), now, seed?, faults?:
 * claves cuyo setItem lanza QuotaExceededError} -> {changed,
 * storeText, final (los pares del mock en orden), events}. En
 * "persist" cada escenario instala un mock nuevo y llama a
 * __resetStorageBackend() del storage real, como en history.
 *
 * DESVIACIONES: un escenario puede traer el bloque
 * "deviation" {finding, note, portOut} — declarado a mano en
 * el fichero de casos, que es donde la desviación se decide y
 * se revisa — y viaja copiado al dorado. portOut es el
 * resultado que el PORTE debe dar: el generador de tests
 * afirma contra él, marcado como desviación declarada, en vez
 * de contra el "out" del oráculo, que queda registrado en el
 * dorado como la otra mitad de la divergencia (el patrón de
 * L-05/L-06; en esta pieza solo los escenarios "streak" lo
 * usan).
 *
 * Modo "store" (campo "mode": "store", pieza L-07): la pieza
 * es la región de persistencia de src/services/zenStore.ts
 * (acceso crudo con cuarentena, persistencia atómica, la
 * carga con migración/reconciliación, record/update, días de
 * reto y reset) en COMPOSICIÓN REAL sobre el storage.ts y el
 * streak.ts del oráculo (extra_files los trae). Es una pieza
 * CON ESTADO, CON RELOJ y CON SECUENCIA: el fichero de casos
 * declara escenarios {name, seed, seedGen, faults, summary,
 * deviation, ops} y el dorado guarda, POR OPERACIÓN, su
 * resultado (el store devuelto por load como forma plana; el
 * bool en el resto), el REGISTRO DE ESCRITURAS efectivas de
 * la operación (["set", clave, valor] / ["remove", clave] en
 * orden: un setItem que lanza no es una escritura y no se
 * anota) y los eventos despachados por nombre
 * ('zen-badge-unlocked', 'zen-sync', 'zen-store-update'),
 * más el estado final ordenado del almacén. La evaluación
 * corre en un proceso hijo con TZ fijada a la declarada (la
 * del porte: Europe/Madrid) y el reloj congelado por
 * operación (el "now" de la op: Date.now() y el new Date()
 * de la racha). El mock registrable inyecta fallos por clave
 * en get/set/remove y el fallo de set de un solo intento
 * ("setOnce", el de history). Entre escenarios se instala un
 * mock nuevo y se llama a __resetStorageBackend(); tras el
 * reset se fuerza una lectura de calentamiento que absorbe
 * la sonda '__zen_probe__' con la que la fachada construye
 * su backend síncrono, y el registro se limpia: el log de
 * cada op es solo de la operación. persistAtomically NO está
 * exportado por el módulo: el arnés lo alcanza con un shim
 * sobre la salida transpilada, el patrón de L-04/L-06.
 * "seedGen" construye siembras programáticas: "storeSeries"
 * {count, startMs, stepMs} (un store normalizado con `count`
 * registros breathing g<i> de fecha descendente y
 * first_breath desbloqueada), "bubbleSeries" (la clave
 * legacy de burbuja con `count` registros crudos mínimos) y
 * "deepStore" {depth} (un store con un campo extra anidado a
 * `depth` arrays, construido como TEXTO). Los escenarios
 * "summary" (las rotaciones de 5000) guardan por escritura
 * {op, key, len} en vez del valor, el resultado de load como
 * resumen {version, por historial len/head/tail en forma
 * canónica, challengeCanon, badgesCanon} y el final como
 * pares [clave, longitud]: la rotación queda fijada sin un
 * dorado de megabytes. La LONGITUD es siempre el `.length`
 * de JS (unidades de código UTF-16), la métrica nativa del
 * oráculo; el lado Blood la reproduce con su helper
 * `utf16_len` (el `len()` de Blood cuenta bytes UTF-8).
 * DESVIACIONES (campo "deviation" del escenario, con
 * {finding, note, portOps, portFinal}): como en history, el
 * dorado registra el comportamiento del ORÁCULO en ops y
 * final, y el bloque declarado viaja copiado con las
 * referencias "@seed" de portOps/portFinal resueltas al raw
 * exacto sembrado en la clave del store (el único escenario
 * de desviación de la pieza cuarentena ese raw). portOps es
 * paralelo a ops (mismo formato de resultado, escrituras y
 * eventos) y portFinal es la foto que el PORTE debe dejar.
 *
 * Modo "backup" (campo "mode": "backup", pieza L-09): la
 * pieza es la región de backup de src/services/zenStore.ts
 * (exportBackupJson, importBackupJson con su
 * findImportSizeViolation, restorePreviousStore y los dos
 * conversores a formato legacy) en COMPOSICIÓN REAL sobre el
 * storage.ts y el streak.ts del oráculo (extra_files los
 * trae), como el modo store, cuyo mock registrable, reloj
 * congelado por op, frontera de eventos por nombre, seedGen
 * y modo "summary" se espejan aquí. Las ops son "export"
 * {now} (el resultado es la CADENA exacta del export, pretty
 * de 2 espacios incluido), "import" {now, rawText | rawGen,
 * mode?} (el resultado es el objeto resultado del oráculo
 * con los undefined ya caídos por el paso a JSON: la
 * presencia de message/dropped es parte del observable),
 * "importExported" {now, mode?} (importa la cadena que el
 * export anterior DEL MISMO ESCENARIO produjo: la ida y
 * vuelta entre motores queda fijada afirmando primero la
 * cadena del export y después el import de esa misma
 * cadena) y "restore" {now} (el bool). "rawGen" construye
 * el texto de la copia programáticamente, idéntico en el
 * runner y en el generador de tests: "histCount" {field,
 * count} (una envoltura válida cuyo historial `field` trae
 * `count` registros mínimos g<i>), "arrayField" {history,
 * field, count} (un registro con el array `field` de
 * `count` elementos) y "deepExtra" {depth} (un campo extra
 * anidado a `depth` arrays dentro de data). Los bordes de
 * tamaño (100000 registros / 1000 elementos) se fijan con
 * rawGen: la violación en count+1 y la NO violación en
 * count, esta última en modo summary cuando el historial es
 * el de 100000. DESVIACIONES: como en store, el bloque
 * "deviation" {finding, note, portOps, portFinal} viaja
 * copiado con las referencias "@seed" resueltas; el único
 * escenario de desviación de la pieza es el import de una
 * copia anidada más allá del MAX_DEPTH de L-01 (el oráculo
 * la importa; el porte la rechaza como JSON no válido sin
 * tocar el backend).
 *
 * Modo "configs" (campo "mode": "configs", pieza L-10): la
 * pieza son las configs de los dos módulos
 * (src/components/breathing/config.ts y
 * src/components/hydro/config.ts: defaults, load/save contra
 * la fachada, SPEED_SETTINGS/HYDRO_PRESETS, getConfigTimings,
 * las estimaciones) en COMPOSICIÓN REAL sobre el storage.ts
 * del oráculo, con translations.ts (normalizeLanguage) y
 * lib/format.ts (formatEstimatedDuration) traídos por
 * extra_files. Es una pieza CON ESTADO pero SIN RELOJ ni
 * eventos: el fichero de casos declara escenarios {name,
 * seed, faults, deviation, ops} y el dorado guarda, POR
 * OPERACIÓN, su resultado y el REGISTRO DE ESCRITURAS
 * efectivas (el mock registrable de los modos store/backup,
 * espejado), más el estado final ordenado del almacén. Las
 * ops: "defaults" (las cuatro tablas — DEFAULT_*,
 * SPEED_SETTINGS, HYDRO_PRESETS — en forma plana), "loadBreathing"/
 * "loadHydro" (el objeto devuelto en forma plana; si el
 * oráculo LANZA — el texto guardado «null» hace que la
 * lectura de raw.language tire un TypeError — el resultado
 * registrado es {threw: <nombre>}), "saveBreathing"/
 * "saveHydro" {configText} (resultado null: la función es
 * void; el observable es la escritura), "timings"
 * {configText} (el par {inhale, exhale} extraído con null
 * donde el valor no es un número finito: un undefined — la
 * velocidad que golpea el prototipo de Object — y un
 * Infinity/NaN de un customTime corrupto se registran igual,
 * como null; la distinción vuelve a ser observable en la
 * estimación, que es cadena), "estimateBreathing"/
 * "estimateHydro" {configText} (la cadena exacta),
 * "normalize" {valueText} (normalizeLanguage del oráculo
 * sobre el valor analizado), "ackReadBreathing"/
 * "ackReadHydro" (el bool de `storageGetItem(SAFETY_ACK_KEY)
 * === 'true'` con la constante REAL exportada por cada
 * config.ts y la fachada real: la lectura del acuse vive en
 * las pantallas, no en config.ts, y el arnés fija su
 * semántica exacta) , "ackWriteBreathing"/"ackWriteHydro"
 * (el setItem de 'true' de las pantallas; resultado null) y
 * "migrate" (la llamada de arranque migrateLegacyStorageKeys
 * de L-04, para fijar que load NO migra: la migración corre
 * al importar storage.ts, contra el mock inicial vacío, y
 * después solo cuando la cáscara la invoca). Entre
 * escenarios se instala un mock nuevo y se llama a
 * __resetStorageBackend(), con el calentamiento que absorbe
 * la sonda '__zen_probe__' de la fachada, como en store.
 * DESVIACIONES (campo "deviation" del escenario, con
 * {finding, note, portOps, portFinal}): como en store, el
 * dorado registra el comportamiento del ORÁCULO en ops y
 * final, y el bloque declarado viaja copiado; portOps es
 * paralelo a ops con {result, writes} y portFinal es la
 * foto que el PORTE debe dejar.
 *
 * Modo "modulehistory" (campo "mode": "modulehistory", pieza
 * L-11): la pieza son las ligaduras de
 * src/components/breathing/history.ts e
 * src/components/hydro/history.ts (la factoría de L-05 ligada
 * a clave y app de cada módulo) más breathingStreaks,
 * hydroStreaks e historicalBestRetention, en COMPOSICIÓN
 * REAL sobre historyStore.ts, storage.ts, streak.ts y
 * zenStore.ts del oráculo (extra_files los trae y fuerza la
 * raíz común a src/). Es una pieza CON ESTADO, CON RELOJ y
 * CON ZONA: la evaluación corre en un proceso hijo con TZ
 * fijada a la declarada (la del porte: Europe/Madrid) y el
 * reloj congelado por operación (el "now" de la op), como en
 * store. El mock es el registrable de store/backup/configs
 * (fallos por clave y de un solo intento; el registro anota
 * solo escrituras EFECTIVAS) y la frontera de eventos anota,
 * por operación, los contadores por nombre
 * ('zen-badge-unlocked', 'zen-sync', 'zen-store-update') y la
 * lista ordenada de apps de los eventos 'subapp-sync' (el
 * detalle {type, app} de dispatchSync: es donde el nombre de
 * app ligado VIAJA, y lo que el contador sync_count de L-05
 * cuenta por struct). Las ops de módulo son loadB/loadH (el
 * resultado es la forma canónica del array), addB/addH
 * {sessionText, now} (la id), updateB/updateH {id,
 * updatesText} y removeB/removeH {id} (null, o {threw} si el
 * oráculo lanza — el TypeError de la entrada null —),
 * clearB/clearH y dispatchB/dispatchH (null). Las ops de
 * racha son streaksB/streaksH {entriesText, now}: las
 * entradas viajan como TEXTO JSON analizado con el
 * JSON.parse real (un 1e999 del caso es el Infinity real) y
 * el resultado es {current, longest} o {threw} (la entrada
 * null hace lanzar al map del oráculo). La op
 * "bestRetention" {now} ejecuta historicalBestRetention del
 * módulo de respiración ENTERO (su load interno del store
 * unificado corre con todas sus escrituras y eventos, que el
 * registro y los contadores de la op fijan) y el resultado
 * es el número, o la cadena "NaN" / "Infinity" / "-Infinity"
 * si no es finito (el transporte JSON no lleva esos
 * valores), o {threw} (la entrada null del historial de
 * módulo). Por operación el dorado guarda {result, writes,
 * syncApps, events}; al final, la foto ordenada del almacén.
 * DESVIACIONES (campo "deviation" del escenario, con
 * {finding, note, portOps, portFinal}): como en store, el
 * dorado registra el comportamiento del ORÁCULO y el bloque
 * declarado viaja copiado; portOps es paralelo a ops con el
 * registro completo de la op. Las desviaciones de la pieza
 * son las de la vía de cadena de las rachas (parse_date_ms
 * de L-06 frente a new Date: instantes <= 0 desde cadena,
 * cadenas numéricas leídas como ms y la indulgencia legada
 * SF-1): los escenarios de desviación son de una sola op de
 * racha, sin escrituras ni eventos en ningún lado.
 *
 * Modo "stats" (campo "mode": "stats", pieza L-12): la pieza
 * es el núcleo de agregación de src/hooks/useZenStats.ts
 * (loadStats: totales, «hoy» por día civil, racha combinada y
 * actividades recientes con sus textos) en COMPOSICIÓN REAL
 * sobre zenStore.ts, storage.ts y streak.ts del oráculo
 * (extra_files los trae). La cáscara React queda fuera como
 * frontera: el runner intercepta el require('react') del
 * módulo transpilado con un doble mínimo (useState captura el
 * objeto que loadStats entrega a setStats, useCallback es la
 * identidad y useEffect ejecuta el efecto al momento, como el
 * montaje); el código de agregación ejecutado es el del
 * oráculo, entero, y el estado inicial de la cáscara (todo a
 * cero) NO es salida de la pieza. Es una pieza CON ESTADO,
 * CON RELOJ y CON DICCIONARIO: el fichero de casos declara
 * escenarios {name, seed, seedGen, faults, ops} con ops
 * {"op": "stats", now, langDict?} y el dorado guarda, POR
 * OPERACIÓN, el objeto de stats en forma plana (el paso por
 * JSON deja caer los undefined, como el stringify que la UI
 * acabaría viendo: un sensations ausente no viaja), el
 * REGISTRO DE ESCRITURAS efectivas de la carga interna
 * (loadWimHofStore corre entero dentro de cada op: repara,
 * reconcilia y evalúa insignias, y eso se fija) y los eventos
 * por nombre, más el estado final ordenado del almacén. El
 * mock registrable, el reloj congelado por op, la siembra
 * seedGen y el calentamiento son los del modo store,
 * espejados. El «hoy» del oráculo es igualdad de día civil
 * local (getFullYear/getMonth/getDate contra new Date()), no
 * una ventana de milisegundos: este fichero no tiene ventanas
 * de 7/30 días ni mapa de calor, y la racha es la
 * computeStoreStreak de L-08 tal cual.
 * Una op puede LANZAR en el oráculo (el RangeError de
 * toISOString con una fecha fuera del rango de Date): el
 * runner lo captura por op como resultado {threw: <nombre>}
 * con las escrituras y los eventos que la carga interna
 * llegó a hacer, y el escenario sigue con el estado que
 * quedó. DESVIACIONES (campo "deviation" del escenario,
 * con {finding, note, portOps, portFinal}): como en
 * modulehistory, el dorado registra el comportamiento del
 * ORÁCULO en ops y final, y el bloque declarado viaja
 * copiado; portOps es paralelo a ops con el registro
 * completo de la op y portFinal, si lo hay, es la foto que
 * el PORTE debe dejar. La desviación de la pieza es la de
 * la fecha fuera del rango de Date (F1 de la crítica de
 * L-12): el oráculo lanza en toISOString y no entrega
 * stats; el porte devuelve las stats con la ISO que la
 * aritmética civil calcula.
 *
 * Modo "i18n" (campo "mode": "i18n", pieza L-13): la pieza es
 * src/translations.ts del oráculo — el diccionario
 * HUB_TRANSLATIONS como datos, SUPPORTED_LANGUAGES,
 * normalizeLanguage, la fusión initAllTranslations y el lookup
 * getActiveTranslation en composición sobre la fachada de
 * storage.ts. El dorado lleva, además de los escenarios, el
 * diccionario ENTERO extraído del módulo real (campo "hub") y
 * la lista de idiomas (campo "supported"): el dato en repo
 * (src/i18n_data.blood, generado desde este dorado por
 * gen_i18n_data.mjs) se verifica contra él byte a byte y clave
 * a clave en la batería, no por muestreo. Los escenarios
 * declaran "window": null (sin global window: getActive-
 * Translation devuelve el default sin tocar el almacén) o un
 * objeto con los textos JSON de window.translations /
 * bubbleTranslations / hydroTranslations (campo ausente =
 * global ausente). Las ops: normalize (valueText JSON),
 * supported, lookup (acceso crudo HUB[lang][key], null si
 * ausente), init (initAllTranslations sobre la ventana del
 * escenario; el resultado es un DIGESTO del fusionado — por
 * idioma: número de claves, primera y última clave en orden
 * de enumeración de JS y, por cada clave que algún diccionario
 * de entrada trae para ese idioma, si está y con qué valor —
 * porque el fusionado entero son los 326 del hub por idioma
 * y ya lo fija el campo "hub") y get (getActiveTranslation;
 * el resultado se registra como la cadena, o como
 * {other: <typeof>} si el oráculo devuelve algo que no es una
 * cadena: la familia del prototipo, desviación declarada).
 * La interpolación de marcadores ({day}, {seconds}, ...) NO
 * vive en este fichero: la hacen los llamantes con
 * String.replace sobre el valor devuelto, y los dorados lo
 * fijan devolviendo los valores con el marcador intacto.
 *
 * Modo "breathingsession" (campo "mode": "breathingsession",
 * pieza S-01): la pieza es la máquina de estados de
 * src/components/breathing/useBreathingSession.ts — el
 * primer motor de sesión del bloque S — en COMPOSICIÓN REAL
 * sobre config.ts (loadBreathingConfig/getConfigTimings),
 * history.ts (addBreathingSession/historicalBestRetention) y
 * todo lo que esos ficheros arrastran (historyStore, storage,
 * streak, zenStore, translations, lib/format), traídos por
 * extra_files. La cáscara queda fuera como frontera y el
 * runner la reduce a su mínimo ejecutable:
 * - React: un doble con slots de hook de verdad (useState con
 *   setters que marcan sucio, useRef, useCallback con
 *   identidad por dependencias y useEffect con limpieza y
 *   re-ejecución por dependencias Object.is). Cada operación
 *   invoca la acción del ÚLTIMO render o vacía una tanda de
 *   requestAnimationFrame, y después asienta (render +
 *   efectos hasta que nada cambia): las transiciones del
 *   oráculo salen de SUS efectos reales, no de una relectura.
 * - El tiempo: DOS relojes inyectados por operación — el
 *   "perf" (performance.now(), el reloj monotónico de los
 *   tres bucles: el oráculo deriva TODO de marcas, nunca
 *   cuenta ticks; cada op "frame" es UNA tanda de rAF a esa
 *   marca) y el "now" (Date congelado, el de la id/fecha del
 *   add final y el de la carga del store dentro de
 *   historicalBestRetention).
 * - El audio (services/zenAudioService): el módulo se
 *   intercepta en Module._load y se sustituye por un
 *   registrador: la RENDERIZACIÓN del sonido es cáscara,
 *   pero las DECISIONES de señal (qué suena, con qué
 *   argumentos y exactamente cuántas veces) son salidas de
 *   la máquina y el dorado las fija por operación.
 * - window: dispatchEvent cuenta por nombre ('zen-session-
 *   state' del efecto de estado de sesión, 'subapp-sync' y
 *   'zen-sync' del dispatchSync del historial, 'zen-badge-
 *   unlocked'/'zen-store-update' del store) y addEventListener
 *   captura el listener del guardia 'zen-pause-session', que
 *   la op "guard" dispara con su detalle {pause} o {exit}.
 * El fichero de casos declara escenarios {name, seed, faults,
 * deviation, ops}: la primera op registrada es siempre el
 * montaje ({op: "mount", perf, now}: el settle inicial, con
 * su despacho 'zen-session-state'), y las demás son start /
 * frame {perf} / togglePause / guard {pause|exit} / skip /
 * finishRetention / finishRecovery / finishEarly / reset /
 * showStats / hideStats, cada una con su perf y su now. El
 * dorado guarda, POR OPERACIÓN, la foto del estado devuelto
 * por el hook (config en forma plana y los 14 campos en el
 * orden del return del oráculo), la lista de señales de
 * audio [nombre, ...args], los contadores de eventos por
 * nombre, el REGISTRO de escrituras efectivas y, al final,
 * la foto ordenada del almacén. Si una op LANZA en el
 * oráculo (el TypeError de historicalBestRetention al leer
 * la entrada null del historial de módulo, dentro del
 * efecto de entrada en retención), el resultado registrado
 * es {threw: <nombre>} con las señales, eventos y
 * escrituras que la op llegó a producir, y el escenario
 * termina ahí. DESVIACIONES (campo "deviation" del
 * escenario, con {finding, note, portOps, portFinal}): como
 * en modulehistory/stats, el dorado registra el
 * comportamiento del ORÁCULO y el bloque declarado viaja
 * copiado; portOps es paralelo a ops con el registro
 * completo de la op (en la op del lanzamiento, el resultado
 * del porte es {failed: "NullEntry"}: su canal
 * HistoryFault) y portFinal es la foto que el PORTE debe
 * dejar.
 *
 * Modo "hydrosession" (campo "mode": "hydrosession", pieza
 * S-02): la pieza es la máquina de estados de
 * src/components/hydro/useHydroSession.ts en COMPOSICIÓN
 * REAL sobre config.ts (loadHydroConfig), history.ts
 * (addHydroSession) y lo que arrastran (historyStore,
 * storage, streak, translations, lib/format), traídos por
 * extra_files. La cáscara se reduce como en
 * breathingsession (el mismo doble de React con slots, el
 * mismo mock registrable, los dos relojes inyectados por
 * op), con las diferencias del motor, que son la pieza:
 * - El temporizador es UN setInterval de 200 ms, no rAF:
 *   la op "tick" dispara el callback registrado a la marca
 *   "perf" de la op; el cuerpo deriva el transcurrido de
 *   marcas (acumulado + (perf − inicio)), nunca cuenta
 *   disparos, y timeLeft solo se mueve en los disparos.
 * - El fin natural de la fase NO lo decide el tick: lo
 *   decide el efecto que observa timeLeft === 0 tras el
 *   asentamiento, así que la cascada de duraciones cero
 *   sale de los propios efectos del oráculo al asentar.
 * - El audio (services/zenAudioService) se intercepta
 *   igual, pero el stub devuelve una promesa resuelta:
 *   vibrate() del hook hace triggerHaptic(...).catch(...),
 *   y las decisiones de háptica (triggerHaptic con su
 *   patrón) se registran como señales más, en su orden.
 * - window cuenta 'zen-session-state', 'subapp-sync' y
 *   'zen-sync' (los demás contadores del formato quedan a
 *   cero: este motor no toca el store) y captura el
 *   listener del guardia 'zen-pause-session' para la op
 *   "guard".
 * El fichero de casos declara escenarios {name, seed,
 * faults, deviation, ops}: la primera op registrada es el
 * montaje y las demás son start / tick / togglePlaying /
 * guard {pause|exit} / skip / finishEarly / stop / reset /
 * showStats / hideStats, cada una con su perf y su now. El
 * dorado guarda, POR OPERACIÓN, la foto del estado (config
 * en forma plana y los 6 campos restantes en el orden del
 * return), la lista de señales [nombre, ...args], los
 * contadores de eventos, el REGISTRO de escrituras
 * efectivas y, al final, la foto ordenada del almacén. Si
 * una op LANZA en el oráculo, el resultado registrado es
 * {threw: <nombre>} con lo producido hasta el lanzamiento
 * y el escenario termina ahí. DESVIACIONES: el mismo
 * formato que en breathingsession ({finding, note,
 * portOps, portFinal} declarado en el caso y copiado al
 * dorado).
 *
 * Modo "challengesession" (campo "mode": "challengesession",
 * pieza S-03): la pieza es el motor de sesión del reto de
 * frío que vive DENTRO de la pantalla
 * src/components/ChallengesScreen.tsx (844 líneas: no es un
 * hook) en COMPOSICIÓN REAL sobre zenStore.ts
 * (loadWimHofStore / updateChallengeDay / recordColdSession /
 * resetChallenge) y platform/storage.ts, traídos por
 * extra_files. Es el único llamante de recordColdSession de
 * todo el oráculo (verificado en la crítica de S-02). La
 * cáscara se reduce como en los modos de sesión, con las
 * diferencias de esta pieza:
 * - El componente se ejecuta con el mismo doble de React con
 *   slots; el árbol JSX devuelto se materializa con un stub
 *   de react/jsx-runtime que produce objetos {type, props}
 *   sin invocar los componentes de UI (stub por módulo:
 *   ui/*, BreathingSphere, ExitConfirmModal, HexagonEmblem,
 *   lucide-react), y las ops de usuario BUSCAN el control en
 *   el árbol del último render y disparan su onClick real
 *   (el botón Continuar del héroe, las celdas de día, Entrar
 *   ya, la esfera, el ✕, el modal de salida, el reset con su
 *   window.confirm inyectado por la op): los manejadores que
 *   corren son los del fuente, con sus cierres de render.
 * - El tiempo: DOS relojes inyectados por op — el "perf"
 *   (performance.now(): el motor deriva el transcurrido de
 *   marcas monotónicas por etapa, con acumulador y segmento
 *   vivo; la pausa PLIEGA el segmento y conserva el resto
 *   sub-segundo) y el "now" (Date congelado: el completedAt
 *   de updateChallengeDay y la fecha/id del recordColdSession
 *   del cierre). La op "frame" vacía la tanda de rAF a la
 *   marca de la op, como en breathingsession.
 * - El audio (services/zenAudioService) y el servicio nativo
 *   (services/nativeService: keep-awake y háptica) se
 *   interceptan en UN solo registro de señales ordenado: las
 *   DECISIONES son salida del motor; su renderización, no.
 * - window cuenta 'zen-session-state' y 'zen-session-active'
 *   (los dos despachos de la pantalla) más el trío del store
 *   ('zen-store-update', 'zen-sync', 'zen-badge-unlocked';
 *   'subapp-sync' queda a cero: nada en esta composición lo
 *   despacha) y captura el listener del guardia
 *   'zen-pause-session' para la op "guard".
 * La foto por op se lee de los SLOTS del doble (los diez
 * useState y los nueve useRef del componente, en su orden de
 * declaración) más el día derivado (currentDayItem) y el
 * conteo de completados: es el estado observable de la
 * máquina sin pasar por el render. El fichero de casos
 * declara escenarios {name, seed, faults, deviation, ops}:
 * la primera op registrada es el montaje y las demás son
 * selectDay {day} / pressStart / ackSafety / cancelSafety /
 * frame / togglePlayPause / skipPrep / togglePacing /
 * requestExit / confirmExit / cancelExit / guard {pause|exit}
 * / resetChallenge {confirm}, cada una con su perf y su now.
 * El dorado guarda, POR OPERACIÓN, la foto, la lista de
 * señales, los contadores de eventos, el REGISTRO de
 * escrituras efectivas y, al final, la foto ordenada del
 * almacén. DESVIACIONES: el mismo formato que en
 * breathingsession ({finding, note, portOps, portFinal}).
 *
 * Modo "pushupformat" (campo "mode": "pushupformat", pieza
 * S-04): la séptima variante viva de formato m:ss — la
 * expresión EN LÍNEA de PushUpModal.tsx (el «Apnea activa»
 * del modal: `${Math.floor(seconds / 60)}:${(seconds % 60)
 * .toString().padStart(2, '0')}`), que NO es la gemela del
 * formatTimeDigital de hydro desde el re-pin a 18d921f7:
 * hydro rellena minutos Y segundos ("01:05") y el modal
 * solo rellena los segundos ("1:05"); la entrada que las
 * distingue es cualquier minutos < 10 (65 basta). Como la
 * expresión no está exportada, el dorado sale de EXTRAERLA
 * mecánicamente del fuente real: se busca en el texto de
 * PushUpModal.tsx el literal de plantilla que contiene
 * "Math.floor(seconds / 60)" (debe haber exactamente uno;
 * si no, el generador falla en voz alta) y se evalúa tal
 * cual con `seconds` ligado a cada entrada del corpus —
 * nunca una transcripción a mano —. El fichero de casos
 * declara {fn, source, cases:[{in}]} y el dorado guarda
 * {in, out} por caso, como en los demás formatos.
 *
 * Modo "pushupsession" (campo "mode": "pushupsession",
 * pieza S-04): la pieza es el motor del test de flexiones
 * en apnea que vive DENTRO del modal
 * src/components/PushUpModal.tsx (278 líneas) en
 * COMPOSICIÓN REAL sobre services/zenStore.ts
 * (recordPushUpSession, su único cierre) y
 * platform/storage.ts (el acuse de seguridad
 * zen_safety_ack_pushups, leído y escrito por la fachada),
 * traídos por extra_files. La cáscara se reduce como en
 * los modos de sesión, con las diferencias de esta pieza:
 * - El componente se ejecuta con el mismo doble de React
 *   con slots; el árbol JSX devuelto se materializa con el
 *   stub de jsx-runtime (ui/button y ui/dialog como
 *   identidades, lucide-react por proxy) y las ops de
 *   usuario BUSCAN el control en el árbol del último render
 *   y disparan su manejador real: el botón único de cada
 *   fase identificado por su TEXTO resuelto (el diccionario
 *   del escenario con sus suplentes ||: «Entendido»,
 *   «Comenzar Test en Apnea», «Terminar y Registrar
 *   Récord», «Cerrar y Ver Progreso» — hay exactamente un
 *   Button por fase y el buscador falla si no hay
 *   exactamente uno con esa etiqueta), el círculo de conteo
 *   (el div con role="button": su onClick y su onKeyDown
 *   con la tecla de la op), el onOpenChange(false) del
 *   Dialog (el backdrop: llama al onClose del padre) y el
 *   onEscapeKeyDown del DialogContent (que en el fuente
 *   solo hace preventDefault: la op fija que Escape NO
 *   cierra — sin señales, sin escrituras, sin onClose —).
 * - isOpen y onClose son PROPS: el arnés hace de padre —
 *   cuenta los onClose y, cuando el modal lo pide (backdrop
 *   o el botón de cierre), baja isOpen a false como haría
 *   el padre real; las ops open/closeProp mueven la prop
 *   directamente. langDict también es prop, declarada por
 *   escenario.
 * - El tiempo: DOS relojes inyectados por op — el "perf"
 *   (performance.now(): el motor acumula en ms por
 *   diferencia de marcas desde UN segmento; no hay pausa
 *   en este motor — la apnea no se pliega, se termina —) y
 *   el "now" (Date congelado: finishTest llama a Date.now()
 *   DOS veces, para la id «pushup-<now>» y para la fecha
 *   del registro; con el reloj congelado coinciden). La op
 *   "frame" vacía la tanda de rAF a la marca de la op.
 * - El audio (services/zenAudioService) y el servicio
 *   nativo (services/nativeService: keep-awake y háptica)
 *   se interceptan en UN solo registro de señales ordenado.
 * - window cuenta el trío del store ('zen-store-update',
 *   'zen-sync', 'zen-badge-unlocked'; 'subapp-sync' queda
 *   a cero: nada en esta composición lo despacha).
 * La foto por op se lee de los SLOTS del doble (los cuatro
 * useState y los cuatro useRef del componente, en su orden
 * de declaración: safetyAcked, phase, pushUps, seconds,
 * accumMs, segmentStart, lastChimeMinute — animFrameRef se
 * reduce a «rafArmed», si la cadena de rAF está viva —) más
 * lo derivado: isOpen, el total acumulado de onClose y el
 * TEXTO VISIBLE del DialogContent (la concatenación de sus
 * textos en orden de render: título, descripción y el panel
 * de la fase, con el formato m:ss del modal y los
 * replace('{time}'/'{count}'/'{seconds}') del fuente ya
 * aplicados; null si el modal está cerrado, que es cuando
 * Radix no monta el contenido). El fichero de casos declara
 * escenarios {name, seed, faults, deviation, isOpen,
 * langDict, ops}: la primera op registrada es el montaje y
 * las demás son open / closeProp / backdrop / escape / ack
 * / start / tap / tapKey {key} / finish / closeButton /
 * frame, cada una con su perf y su now. El dorado guarda,
 * POR OPERACIÓN, la foto, la lista de señales, los
 * contadores de eventos, el REGISTRO de escrituras
 * efectivas y, al final, la foto ordenada del almacén.
 * DESVIACIONES: el mismo formato que en breathingsession
 * ({finding, note, portOps, portFinal}).
 *
 * FORMA CANÓNICA de un valor JSON (definición de esta casa):
 * - objetos: claves ordenadas lexicográficamente por unidades de
 *   código UTF-16 (el orden de Array.prototype.sort aplicado a las
 *   claves), sin espacios, "clave":valor unidos por comas; si el
 *   texto repite una clave, JSON.parse conserva la última y la
 *   forma canónica también;
 * - arrays: orden conservado, sin espacios;
 * - cadenas: JSON.stringify de la cadena;
 * - números: JSON.stringify del número (semántica ECMAScript de
 *   Number::toString: -0 -> "0", enteros con |n| < 1e21 sin
 *   exponente, 1e21 -> "1e+21", 1e-7 -> "1e-7", y el infinito que
 *   produce un literal como 1e999 -> "null");
 * - true, false y null: los literales.
 * FORMA PLANA: JSON.stringify del valor analizado (claves en el
 * orden en que JSON.parse las conserva, números igual que arriba).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const ORACLE = process.env.ZEN_ORACLE || path.resolve(process.env.HOME, 'workspace/Zen-refresh');

// Pin del oráculo (ver «PIN DEL ORÁCULO» en la cabecera): el SHA
// declarado aquí o en ZEN_ORACLE_SHA debe coincidir con el HEAD
// real del árbol, verificado abajo con git; si no, no se genera.
const ORACLE_PIN = process.env.ZEN_ORACLE_SHA || 'ddcbcb46d94a84bfcd78fd925442b19b287a6483';
let oracleHead = null;
try {
  oracleHead = execFileSync('git', ['-C', ORACLE, 'rev-parse', 'HEAD'], { stdio: 'pipe' })
    .toString('utf8')
    .trim();
} catch {
  // Sin git no hay HEAD que resolver; se decide justo debajo.
}
let ORACLE_SHA;
if (oracleHead === null) {
  if (!process.env.ZEN_ORACLE_SHA) {
    console.error(
      `no se pudo resolver el HEAD del oráculo en ${ORACLE} y el pin no viene ` +
        'declarado en ZEN_ORACLE_SHA: no se genera sin saber contra qué commit.',
    );
    process.exit(1);
  }
  console.error(
    `aviso: ${ORACLE} no es un árbol git; se toma el pin del entorno ` +
      `(${ORACLE_PIN}) sin poder verificarlo contra un HEAD real.`,
  );
  ORACLE_SHA = ORACLE_PIN;
} else {
  if (oracleHead !== ORACLE_PIN) {
    console.error(
      `el oráculo no está en el pin: HEAD real ${oracleHead}, pin declarado ${ORACLE_PIN}. ` +
        'Si el oráculo se ha movido a propósito, mueve el pin (ORACLE_PIN, README y AGENTS) ' +
        'en el mismo cambio y regenera; no se estampa un SHA falso.',
    );
    process.exit(1);
  }
  const oracleDirty = execFileSync('git', ['-C', ORACLE, 'status', '--porcelain'], { stdio: 'pipe' })
    .toString('utf8')
    .trim();
  if (oracleDirty) {
    console.error(
      'el oráculo tiene cambios sin commitar; los dorados saldrían de un árbol no fijado:\n' +
        oracleDirty,
    );
    process.exit(1);
  }
  ORACLE_SHA = oracleHead;
}

const require = createRequire(import.meta.url);
const tscBin = path.join(ORACLE, 'node_modules', '.bin', 'tsc');

function commonDir(files) {
  const parts = files.map((f) => path.dirname(f).split(path.sep));
  // Cota visible: sin ella, con un solo fichero el every() compara
  // undefined === undefined más allá del final y el bucle no
  // termina nunca (cuelgue real cazado por el vigilante en L-02).
  const minLen = Math.min(...parts.map((p) => p.length));
  let i = 0;
  while (i < minLen && parts.every((p) => p[i] === parts[0][i])) i += 1;
  return parts[0].slice(0, i).join(path.sep) || path.sep;
}

// Transpila el fuente (más sus extra_files, si los declara) con el
// tsc del oráculo y devuelve la ruta del JS emitido del fuente.
// Con un solo fichero el resultado es el de siempre: dir/<base>.js.
function transpileToCjs(sourceFile, spec = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-tsc-'));
  const extra = (spec.extra_files || []).map((rel) => path.join(ORACLE, rel));
  const files = [sourceFile, ...extra];
  const args = [...files, '--module', 'commonjs', '--target', 'es2020',
    '--esModuleInterop', '--skipLibCheck', '--noCheck', '--ignoreConfig',
    '--outDir', dir];
  if (spec.jsx) args.push('--jsx', 'react-jsx');
  execFileSync(tscBin, args, { stdio: 'pipe' });
  const rel = path.relative(commonDir(files), sourceFile).replace(/\.tsx?$/, '.js');
  return path.join(dir, rel);
}

// Runner hijo para los casos cuyo módulo importa paquetes externos
// del oráculo: instala el mismo MockStorage y evalúa la función
// exportada sobre los inputs, imprimiendo los outputs como JSON.
const RUNNER_CJS = `
const fs = require('node:fs');
const map = new Map();
globalThis.localStorage = {
  getItem: (k) => (map.has(k) ? map.get(k) : null),
  setItem: (k, v) => { map.set(k, String(v)); },
  removeItem: (k) => { map.delete(k); },
  clear: () => { map.clear(); },
  key: (i) => [...map.keys()][i] ?? null,
  get length() { return map.size; },
};
const mod = require(process.argv[2]);
const fn = mod[process.argv[3]];
if (typeof fn !== 'function') {
  console.error('el oráculo no exporta ' + process.argv[3]);
  process.exit(1);
}
const inputs = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
process.stdout.write(JSON.stringify(inputs.map((x) => fn(x))));
`;

function runViaChild(emittedPath, exportName, inputs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-run-'));
  const runnerPath = path.join(dir, 'oracle-runner.cjs');
  const inputsPath = path.join(dir, 'inputs.json');
  fs.writeFileSync(runnerPath, RUNNER_CJS);
  fs.writeFileSync(inputsPath, JSON.stringify(inputs));
  const stdout = execFileSync(process.execPath, [runnerPath, emittedPath, exportName, inputsPath], {
    env: { ...process.env, NODE_PATH: path.join(ORACLE, 'node_modules') },
    stdio: 'pipe',
  });
  return JSON.parse(stdout.toString('utf8'));
}

// Almacén en memoria con la misma forma que el del piloto: las piezas
// con persistencia lo instalan como globalThis.localStorage.
class MockStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
  clear() { this.map.clear(); }
  get length() { return this.map.size; }
  key(i) { return [...this.map.keys()][i] ?? null; }
}
globalThis.localStorage = new MockStorage();

const [casesPath, outPath] = process.argv.slice(2);
if (!casesPath || !outPath) {
  console.error('uso: node gen-goldens.mjs <cases.json> <goldens-out.json>');
  process.exit(2);
}
const spec = JSON.parse(fs.readFileSync(casesPath, 'utf8'));

// ---------------------------------------------------------------------
// Modo "json": los dorados salen de JSON.parse / JSON.stringify
// reales de Node (ver la definición de forma canónica en la cabecera).
// ---------------------------------------------------------------------
if (spec.mode === 'json') {
  const VOLATILE = new Set(['unlockedAt', 'exportedAt']);
  function canonical(v) {
    if (v === null) return 'null';
    if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
    switch (typeof v) {
      case 'number':
      case 'boolean':
        return JSON.stringify(v);
      case 'string':
        return JSON.stringify(v);
      case 'object': {
        const keys = Object.keys(v).sort();
        return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
      }
      default:
        throw new Error(`valor no JSON: ${typeof v}`);
    }
  }
  function stripVolatile(v) {
    if (Array.isArray(v)) return v.map(stripVolatile);
    if (v !== null && typeof v === 'object') {
      const out = {};
      for (const k of Object.keys(v)) {
        if (!VOLATILE.has(k)) out[k] = stripVolatile(v[k]);
      }
      return out;
    }
    return v;
  }
  function mustParse(text, where) {
    try {
      return JSON.parse(text);
    } catch (e) {
      console.error(`el caso ${where} no analiza en el oráculo: ${e.message}`);
      process.exit(1);
    }
  }
  const goldens = {
    fn: spec.fn,
    mode: 'json',
    oracle: 'marodriguezd/Zen (runtime: Node/V8, JSON.parse/JSON.stringify reales)',
    oracle_sha: ORACLE_SHA,
    generated_by: 'harness/gen-goldens.mjs (modo json: JSON real de Node)',
    canonical_form: 'objetos con claves ordenadas (UTF-16), sin espacios; números como JSON.stringify',
    roundtrip: (spec.roundtrip || []).map((text, i) => {
      const v = mustParse(text, `roundtrip[${i}]`);
      return { in: text, canon: canonical(v), flat: JSON.stringify(v) };
    }),
    deep_eq: (spec.deep_eq || []).map((pair, i) => {
      const a = mustParse(pair.a, `deep_eq[${i}].a`);
      const b = mustParse(pair.b, `deep_eq[${i}].b`);
      return { a: pair.a, b: pair.b, eq: canonical(a) === canonical(b) };
    }),
    strip: (spec.strip || []).map((text, i) => {
      const v = mustParse(text, `strip[${i}]`);
      return { in: text, canon: canonical(stripVolatile(v)) };
    }),
    invalid: (spec.invalid || []).map((text) => {
      let valid = true;
      try {
        JSON.parse(text);
      } catch {
        valid = false;
      }
      if (valid) {
        console.error(`el caso invalid ${JSON.stringify(text)} sí analiza en el oráculo`);
        process.exit(1);
      }
      return { in: text };
    }),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  console.log(
    `json: ${goldens.roundtrip.length} roundtrip, ${goldens.deep_eq.length} deep_eq, ` +
      `${goldens.strip.length} strip, ${goldens.invalid.length} invalid -> ${outPath}`,
  );
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "streak": racha de días civiles (L-03). La evaluación entera
// corre en un proceso hijo con TZ fijada (ver la cabecera): el
// padre solo transpila el TS real y recoge los registros.
// ---------------------------------------------------------------------
if (spec.mode === 'streak') {
  const STREAK_RUNNER_CJS = `
const fs = require('node:fs');
const mod = require(process.argv[2]);
const spec = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const compute = mod[spec.export];
const civil = mod[spec.civil_export];
if (typeof compute !== 'function' || typeof civil !== 'function') {
  console.error('el oráculo no exporta ' + spec.export + ' / ' + spec.civil_export);
  process.exit(1);
}
const toDate = (d) => (typeof d === 'string' ? new Date(d) : new Date(d.ms));
// El ms crudo declarado en un caso {"ms": n}, si lo hay (ver rec).
const rawMs = (d) =>
  d !== null && typeof d === 'object' && typeof d.ms === 'number' ? d.ms : null;
const rec = (orig, d) => {
  const t = d.getTime();
  const raw = rawMs(orig);
  if (!Number.isFinite(t)) {
    // Invalid Date del oráculo. Si la entrada era un ms crudo
    // finito (fuera del rango de Date), el registro conserva el
    // ms declarado con off 0 y day null: el lado Blood debe
    // filtrarlo por la cota de rango, no por NaN (F1 de la
    // crítica de L-03). Si no, los tres campos van a null y el
    // test lo pasa como instante NaN.
    if (raw !== null && Number.isFinite(raw)) return { ms: raw, off: 0, day: null };
    return { ms: null, off: null, day: null };
  }
  // Con ms crudo declarado, el registro lleva el ms TAL CUAL:
  // conserva la fracción que TimeClip truncó al construir el
  // Date, y el día y el offset son los del Date real — el lado
  // Blood reproduce el truncado (F2 de la crítica). Sin ms
  // crudo, el registro lleva el getTime() del Date.
  return { ms: raw !== null ? raw : t, off: -d.getTimezoneOffset(), day: civil(d) };
};
const out = spec.cases.map((c) => {
  const rawDates = c.dates || [];
  const dates = rawDates.map(toDate);
  const now = toDate(c.now);
  const r = compute(dates, now);
  return {
    note: c.note || null,
    dates: dates.map((d, i) => rec(rawDates[i], d)),
    now: rec(c.now, now),
    out: { current: r.currentStreak, longest: r.longestStreak },
  };
});
process.stdout.write(JSON.stringify(out));
`;
  const emittedStreak = transpileToCjs(path.join(ORACLE, spec.source), spec);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-streak-'));
  const runnerPath = path.join(dir, 'streak-runner.cjs');
  fs.writeFileSync(runnerPath, STREAK_RUNNER_CJS);
  const tz = spec.tz || 'Europe/Madrid';
  const stdout = execFileSync(process.execPath, [runnerPath, emittedStreak, casesPath], {
    env: { ...process.env, TZ: tz },
    stdio: 'pipe',
  });
  const goldens = {
    fn: spec.fn,
    mode: 'streak',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo streak: TS real del oráculo en proceso hijo con TZ fijada)',
    tz,
    cases: JSON.parse(stdout.toString('utf8')),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  console.log(`streak: ${goldens.cases.length} casos (TZ=${tz}) -> ${outPath}`);
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "storage": almacenamiento lógico con estado (L-04). Ver la
// cabecera: escenarios facade (TS real + MockStorage con fallos)
// y memory (la clase MemoryBackend real vía shim sobre la salida
// transpilada). El padre ejecuta todo en proceso: no hay TZ ni
// reloj implicados en esta pieza.
// ---------------------------------------------------------------------
if (spec.mode === 'storage') {
  // La forma canónica de la casa (la misma definición que el
  // modo json aplica dentro de su bloque).
  function canonicalJson(v) {
    if (v === null) return 'null';
    if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
    switch (typeof v) {
      case 'number':
      case 'boolean':
        return JSON.stringify(v);
      case 'string':
        return JSON.stringify(v);
      case 'object': {
        const keys = Object.keys(v).sort();
        return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(',')}}`;
      }
      default:
        throw new Error(`valor no JSON: ${typeof v}`);
    }
  }

  const emittedStorage = transpileToCjs(path.join(ORACLE, spec.source), spec);
  fs.writeFileSync(
    emittedStorage,
    fs.readFileSync(emittedStorage, 'utf8') +
      '\n// Shim del arnés: expone dos internos no exportados del módulo\n' +
      '// (MemoryBackend e isAppStorageKey) sobre la salida transpilada.\n' +
      '// El fuente del oráculo no se toca; el código ejecutado es el suyo.\n' +
      'module.exports.__MemoryBackend = MemoryBackend;\n' +
      'module.exports.__isAppStorageKey = isAppStorageKey;\n',
  );
  // El localStorage global en este punto es el MockStorage vacío
  // instalado arriba: la migración de módulo del oráculo corre
  // sobre vacío al hacer require, como en la Tier 5.
  const mod = require(emittedStorage);
  if (typeof mod.__MemoryBackend !== 'function' || typeof mod.__isAppStorageKey !== 'function') {
    console.error('el shim no alcanzó los internos de storage.ts (¿cambió el oráculo?)');
    process.exit(1);
  }

  // El MockStorage de la fachada: espejo del de la Tier 5 del
  // oráculo (setItem coacciona con String() y su fallo es un
  // QuotaExceededError), extendido con fallos por clave también
  // en get/remove para cazar las ramas catch de la fachada.
  class FacadeMock {
    constructor(faults) {
      this.map = new Map();
      this.failGet = new Set(faults.get || []);
      this.failSet = new Set([...(faults.set || []), ...(faults.quotaSet || [])]);
      this.failRemove = new Set(faults.remove || []);
    }
    getItem(k) {
      if (this.failGet.has(k)) throw new Error('fallo de lectura inyectado');
      return this.map.has(k) ? this.map.get(k) : null;
    }
    setItem(k, v) {
      if (this.failSet.has(k)) {
        const err = new Error('Quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      this.map.set(String(k), String(v));
    }
    removeItem(k) {
      if (this.failRemove.has(k)) throw new Error('fallo de borrado inyectado');
      this.map.delete(k);
    }
    clear() {
      this.map.clear();
    }
    key(i) {
      return [...this.map.keys()][i] ?? null;
    }
    get length() {
      return this.map.size;
    }
  }

  const tagVal = (t) => {
    switch (t.t) {
      case 'str':
      case 'num':
      case 'bool':
        return t.v;
      case 'null':
        return null;
      case 'undef':
        return undefined;
      default:
        throw new Error(`etiqueta de valor desconocida: ${JSON.stringify(t)}`);
    }
  };

  function runFacade(sc) {
    const faults = sc.faults || {};
    const mock = new FacadeMock(faults);
    for (const [k, v] of sc.seed || []) mock.map.set(k, v);
    globalThis.localStorage = mock;
    mod.__resetStorageBackend();
    const ops = (sc.ops || []).map((op) => {
      switch (op.op) {
        case 'get':
          return { op: 'get', key: op.key, result: mod.storageGetItem(op.key) };
        case 'set':
          return { op: 'set', key: op.key, value: op.value, result: mod.storageSetItem(op.key, op.value) };
        case 'remove':
          mod.storageRemoveItem(op.key);
          return { op: 'remove', key: op.key, result: null };
        case 'migrate':
          mod.migrateLegacyStorageKeys();
          return { op: 'migrate', result: null };
        case 'getJson': {
          const v = mod.storageGetJson(op.key, JSON.parse(op.fallbackText));
          return { op: 'getJson', key: op.key, fallbackText: op.fallbackText, result: { canon: canonicalJson(v) } };
        }
        case 'setJson':
          return { op: 'setJson', key: op.key, valueText: op.valueText, result: mod.storageSetJson(op.key, JSON.parse(op.valueText)) };
        case 'isAppKey':
          return { op: 'isAppKey', key: op.key, result: mod.__isAppStorageKey(op.key) };
        default:
          throw new Error(`op de fachada desconocida: ${op.op}`);
      }
    });
    const bloodFaults = {
      get: faults.get || [],
      set: [...(faults.set || []), ...(faults.quotaSet || [])],
      remove: faults.remove || [],
    };
    const hasFaults = bloodFaults.get.length + bloodFaults.set.length + bloodFaults.remove.length > 0;
    return {
      name: sc.name,
      kind: 'facade',
      ...(hasFaults ? { faults: bloodFaults } : {}),
      seed: sc.seed || [],
      ops,
      final: [...mock.map.entries()],
    };
  }

  function runMemory(sc) {
    const be = new mod.__MemoryBackend();
    const seed = [];
    for (const [tk, tv] of sc.seed || []) {
      const k = tagVal(tk);
      const v = tagVal(tv);
      be.setItem(k, v);
      seed.push([String(k), String(v)]);
    }
    const ops = (sc.ops || []).map((op) => {
      switch (op.op) {
        case 'get': {
          if (!op.key || op.key.t !== 'str') {
            console.error(
              `caso memory "${sc.name}": un get exige clave {t:"str"} ` +
                '(getItem del oráculo no coacciona: el caso no es expresable en el porte)',
            );
            process.exit(1);
          }
          return { op: 'get', key: op.key.v, result: be.getItem(op.key.v) };
        }
        case 'set': {
          const k = tagVal(op.key);
          const v = tagVal(op.value);
          be.setItem(k, v);
          return { op: 'set', key: String(k), value: String(v), result: null };
        }
        case 'remove': {
          const k = tagVal(op.key);
          be.removeItem(k);
          return { op: 'remove', key: String(k), result: null };
        }
        case 'clear':
          be.clear();
          return { op: 'clear', result: null };
        case 'key':
          return { op: 'key', index: op.index, result: be.key(op.index) };
        case 'length':
          return { op: 'length', result: be.length };
        default:
          throw new Error(`op memory desconocida: ${op.op}`);
      }
    });
    const final = [];
    for (let i = 0; i < be.length; i++) {
      const k = be.key(i);
      final.push([k, be.getItem(k)]);
    }
    return { name: sc.name, kind: 'memory', seed, ops, final };
  }

  const scenarios = spec.scenarios.map((sc) => {
    if (sc.kind === 'facade') return runFacade(sc);
    if (sc.kind === 'memory') return runMemory(sc);
    console.error(`clase de escenario desconocida: ${sc.kind}`);
    process.exit(1);
  });
  const goldens = {
    fn: spec.fn,
    mode: 'storage',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo storage: TS real del oráculo; fachada contra MockStorage con inyección de fallos, MemoryBackend vía shim sobre la salida transpilada)',
    scenarios,
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  const totalOps = scenarios.reduce((n, s) => n + s.ops.length, 0);
  console.log(`storage: ${scenarios.length} escenarios, ${totalOps} operaciones -> ${outPath}`);
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "history": la factoría de historiales por módulo (L-05)
// en composición real sobre storage.ts. Ver la cabecera: estado,
// reloj congelado y frontera de eventos contada.
// ---------------------------------------------------------------------
if (spec.mode === 'history') {
  // La forma canónica de la casa (la misma definición que los
  // modos json/storage aplican dentro de sus bloques).
  function canonicalJson(v) {
    if (v === null) return 'null';
    if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
    switch (typeof v) {
      case 'number':
      case 'boolean':
        return JSON.stringify(v);
      case 'string':
        return JSON.stringify(v);
      case 'object': {
        const keys = Object.keys(v).sort();
        return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(',')}}`;
      }
      default:
        throw new Error(`valor no JSON: ${typeof v}`);
    }
  }

  // Reloj congelado: una subclase de Date cuyo now() y cuyo
  // constructor sin argumentos devuelven el ms fijado; con
  // argumentos se comporta como el Date real. historyStore solo
  // usa Date.now() y new Date().toISOString(), así que esto
  // fija ambos sin tocar el fuente.
  const RealDate = Date;
  let frozenMs = 0;
  class FrozenDate extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [frozenMs]));
    }
    static now() {
      return frozenMs;
    }
  }
  globalThis.Date = FrozenDate;

  // Frontera de eventos: dispatchSync emite dos eventos por
  // llamada ('subapp-sync' con el detalle y 'zen-sync'); se
  // cuentan las llamadas por su 'subapp-sync', una por llamada.
  let syncCalls = 0;
  globalThis.CustomEvent = class {
    constructor(type, opts) {
      this.type = type;
      this.detail = opts && opts.detail;
    }
  };
  globalThis.window = {
    dispatchEvent: (e) => {
      if (e && e.type === 'subapp-sync') syncCalls += 1;
      return true;
    },
  };

  // El MockStorage de la composición: el de la Tier 5 (setItem
  // coacciona con String() y su fallo es QuotaExceededError),
  // extendido con fallos por clave en get/remove y con el fallo
  // de set de un solo intento (setOnce) que pide el escenario de
  // «falla solo la primera vez».
  class HistoryMock {
    constructor(faults) {
      this.map = new Map();
      this.failGet = new Set(faults.get || []);
      this.failSet = new Set(faults.set || []);
      this.failRemove = new Set(faults.remove || []);
      this.failSetOnce = new Set(faults.setOnce || []);
    }
    getItem(k) {
      if (this.failGet.has(k)) throw new Error('fallo de lectura inyectado');
      return this.map.has(k) ? this.map.get(k) : null;
    }
    setItem(k, v) {
      if (this.failSetOnce.has(k)) {
        this.failSetOnce.delete(k);
        const err = new Error('Quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      if (this.failSet.has(k)) {
        const err = new Error('Quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      this.map.set(String(k), String(v));
    }
    removeItem(k) {
      if (this.failRemove.has(k)) throw new Error('fallo de borrado inyectado');
      this.map.delete(k);
    }
    clear() {
      this.map.clear();
    }
    key(i) {
      return [...this.map.keys()][i] ?? null;
    }
    get length() {
      return this.map.size;
    }
  }

  const emittedHistory = transpileToCjs(path.join(ORACLE, spec.source), spec);
  const storageMod = require(path.join(path.dirname(emittedHistory), 'storage.js'));
  const historyMod = require(emittedHistory);
  if (typeof historyMod.createModuleHistory !== 'function') {
    console.error('el oráculo no exporta createModuleHistory desde historyStore.ts');
    process.exit(1);
  }

  function expandSeed(sc) {
    const seed = [];
    if (sc.seedSeries) {
      const entries = [];
      for (let i = 0; i < sc.seedSeries.count; i++) {
        entries.push({ id: `s${i}`, date: '2024-01-01T00:00:00.000Z', n: i });
      }
      seed.push([sc.key, JSON.stringify(entries)]);
    }
    if (sc.seedDeep) {
      // El raw se construye como TEXTO, no con JSON.stringify de
      // un objeto anidado: a estas profundidades el propio
      // stringify lanzaría RangeError al sembrar (es justo el
      // fenómeno que el escenario mide dentro de persist).
      const deepText =
        `{"id":"deep","date":"2024-01-01T00:00:00.000Z","v":` +
        '['.repeat(sc.seedDeep.depth) +
        '1' +
        ']'.repeat(sc.seedDeep.depth) +
        '}';
      const parts = [
        ...(sc.seedDeep.before || []).map((e) => JSON.stringify(e)),
        deepText,
        ...(sc.seedDeep.after || []).map((e) => JSON.stringify(e)),
      ];
      seed.push([sc.key, `[${parts.join(',')}]`]);
    }
    for (const pair of sc.seed || []) seed.push(pair);
    return seed;
  }

  function runScenario(sc) {
    const faults = sc.faults || {};
    const mock = new HistoryMock(faults);
    const seed = expandSeed(sc);
    for (const [k, v] of seed) mock.map.set(k, v);
    globalThis.localStorage = mock;
    storageMod.__resetStorageBackend();
    const hist = historyMod.createModuleHistory(sc.key, sc.app);
    const ops = (sc.ops || []).map((op) => {
      const before = syncCalls;
      const rec = { op: op.op };
      if (op.op === 'add') {
        rec.sessionText = op.sessionText;
        rec.now = op.now;
      }
      if (op.op === 'update') {
        rec.id = op.id;
        rec.updatesText = op.updatesText;
      }
      if (op.op === 'remove') rec.id = op.id;
      try {
        switch (op.op) {
          case 'load': {
            const v = hist.load();
            rec.result = { canon: canonicalJson(v) };
            break;
          }
          case 'add': {
            frozenMs = op.now;
            rec.result = hist.add(JSON.parse(op.sessionText));
            break;
          }
          case 'update': {
            hist.update(op.id, JSON.parse(op.updatesText));
            rec.result = null;
            break;
          }
          case 'remove': {
            hist.remove(op.id);
            rec.result = null;
            break;
          }
          case 'clear': {
            hist.clear();
            rec.result = null;
            break;
          }
          case 'dispatch': {
            hist.dispatchSync();
            rec.result = null;
            break;
          }
          default:
            throw new Error(`op de history desconocida: ${op.op}`);
        }
      } catch (e) {
        // El lanzamiento ES el resultado de la op (el TypeError
        // de update/remove sobre una entrada null): se registra
        // con el nombre del error y los despachos hechos hasta
        // él, y el escenario sigue con el estado que quedó.
        rec.result = { threw: (e && e.name) || 'Error' };
      }
      rec.dispatches = syncCalls - before;
      return rec;
    });
    const bloodFaults = {
      get: faults.get || [],
      set: faults.set || [],
      remove: faults.remove || [],
      setOnce: faults.setOnce || [],
    };
    const hasFaults =
      bloodFaults.get.length + bloodFaults.set.length + bloodFaults.remove.length + bloodFaults.setOnce.length > 0;
    // El bloque de desviación declarado en el caso viaja al
    // dorado con las referencias "@seed" de portFinal resueltas
    // al raw exacto sembrado en la clave del escenario, para que
    // el dorado sea autocontenido.
    let deviation;
    if (sc.deviation) {
      const seedRaw = (seed.find(([k]) => k === sc.key) || [])[1];
      deviation = {
        finding: sc.deviation.finding,
        note: sc.deviation.note,
        portOps: sc.deviation.portOps,
        portFinal: (sc.deviation.portFinal || []).map(([k, v]) => [k, v === '@seed' ? seedRaw : v]),
      };
    }
    return {
      name: sc.name,
      key: sc.key,
      app: sc.app,
      ...(hasFaults ? { faults: bloodFaults } : {}),
      ...(deviation ? { deviation } : {}),
      seed,
      ops,
      final: [...mock.map.entries()],
    };
  }

  const scenarios = spec.scenarios.map(runScenario);
  const goldens = {
    fn: spec.fn,
    mode: 'history',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo history: TS real del oráculo en composición — historyStore sobre storage.ts — contra MockStorage con inyección de fallos, reloj congelado y frontera de eventos contada)',
    scenarios,
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  const totalOps = scenarios.reduce((n, s) => n + s.ops.length, 0);
  console.log(`history: ${scenarios.length} escenarios, ${totalOps} operaciones -> ${outPath}`);
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "sanitize": la capa de saneado de zenStore.ts (L-06). Ver
// la cabecera: evaluación en proceso hijo con TZ fijada, entradas
// como texto JSON, internos alcanzados por shim sobre la salida
// transpilada y casos "gen" construidos programáticamente.
// ---------------------------------------------------------------------
if (spec.mode === 'sanitize') {
  const SAN_RUNNER_CJS = `
const fs = require('node:fs');
// El módulo de storage del oráculo migra claves al importarse:
// se instala el mismo MockStorage de la casa como localStorage
// global antes de cargar nada (como en la Tier 5).
const map = new Map();
globalThis.localStorage = {
  getItem: (k) => (map.has(k) ? map.get(k) : null),
  setItem: (k, v) => { map.set(k, String(v)); },
  removeItem: (k) => { map.delete(k); },
  clear: () => { map.clear(); },
  key: (i) => [...map.keys()][i] ?? null,
  get length() { return map.size; },
};
const mod = require(process.argv[2]);
const spec = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const need = ['parseDateMs', 'normalizeStoreData', '__finiteNumber', '__clampedNumber',
  '__sanitizeStringArray', '__sanitizeId', '__sanitizeBreathingRecord', '__sanitizeColdRecord',
  '__sanitizePushUpRecord', '__sanitizeChallengeDays', '__sanitizeBadges', '__sanitizeHistory'];
for (const n of need) {
  if (typeof mod[n] !== 'function') { console.error('falta ' + n + ' (¿cambió el oráculo?)'); process.exit(1); }
}
function canonical(v) {
  // Los registros saneados llevan campos a undefined (sensations,
  // waterTemp...): la forma canónica los trata como JSON.stringify
  // — en objetos la clave desaparece; en arrays sería null.
  if (v === undefined) return 'null';
  if (v === null) return 'null';
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  switch (typeof v) {
    case 'number':
    case 'boolean':
    case 'string':
      return JSON.stringify(v);
    case 'object': {
      const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
      return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
    }
    default:
      throw new Error('valor no JSON: ' + typeof v);
  }
}
const parseIn = (c) => JSON.parse(c.inText);
function buildInput(c) {
  if (!c.gen) return parseIn(c);
  const g = c.gen;
  if (g.kind === 'strings') return Array.from({ length: g.count }, (_, i) => 's' + i);
  if (g.kind === 'retention') {
    return { date: 1705312800000, retentionTimes: Array.from({ length: g.count }, (_, i) => i + 1) };
  }
  if (g.kind === 'allInvalid') return Array.from({ length: g.count }, (_, i) => i);
  if (g.kind === 'validBeyondSlice') {
    const arr = Array.from({ length: 100000 }, (_, i) => i);
    arr.push({ id: 'late', date: 1705312800000, pushUps: 3, retentionSeconds: 4 });
    return arr;
  }
  // normalize: un store crudo con historiales generados.
  const raw = {};
  const validPushUp = (i) => ({ date: 1700000000000 + i * 60000, pushUps: 10, retentionSeconds: 30 });
  const validBreathing = (i) => ({ date: 1700000000000 + i * 60000 });
  const validCold = (i) => ({ date: 1700000000000 + i * 60000 });
  const build = (invalid, valid, make) => {
    const out = [];
    for (let i = 0; i < (invalid || 0); i++) out.push(i);
    for (let i = 0; i < (valid || 0); i++) out.push(make(i));
    return out;
  };
  if (g.pushUpValid !== undefined || g.pushUpInvalid !== undefined) {
    raw.pushUpHistory = build(g.pushUpInvalid, g.pushUpValid, validPushUp);
  }
  if (g.breathingValid !== undefined || g.breathingInvalid !== undefined) {
    raw.breathingHistory = build(g.breathingInvalid, g.breathingValid, validBreathing);
  }
  if (g.coldValid !== undefined || g.coldInvalid !== undefined) {
    raw.coldHistory = build(g.coldInvalid, g.coldValid, validCold);
  }
  return raw;
}
const numOrNull = (v) => (v === undefined || v === null ? null : v);
const canonOrNull = (v) => (v === undefined || v === null ? null : { canon: canonical(v) });
const groups = {};
const G = spec.groups || {};
groups.parseDateMs = (G.parseDateMs || []).map((c) => ({
  inText: c.inText, ...(c.deviation ? { deviation: c.deviation } : {}), out: numOrNull(mod.parseDateMs(parseIn(c))),
}));
groups.finiteNumber = (G.finiteNumber || []).map((c) => ({ inText: c.inText, out: numOrNull(mod.__finiteNumber(parseIn(c))) }));
groups.clampedNumber = (G.clampedNumber || []).map((c) => ({
  inText: c.inText, min: c.min, max: c.max, out: numOrNull(mod.__clampedNumber(parseIn(c), c.min, c.max)),
}));
groups.sanitizeStringArray = (G.sanitizeStringArray || []).map((c) => ({
  ...(c.gen ? { gen: c.gen } : { inText: c.inText }), out: canonOrNull(mod.__sanitizeStringArray(buildInput(c))),
}));
groups.sanitizeId = (G.sanitizeId || []).map((c) => ({
  inText: c.inText, fallback: c.fallback, out: mod.__sanitizeId(parseIn(c), c.fallback),
}));
const recordGroup = (fn) => (c) => ({
  ...(c.gen ? { gen: c.gen } : { inText: c.inText }), idx: c.idx, out: canonOrNull(fn(buildInput(c), c.idx)),
});
groups.breathing = (G.breathing || []).map(recordGroup(mod.__sanitizeBreathingRecord));
groups.cold = (G.cold || []).map(recordGroup(mod.__sanitizeColdRecord));
groups.pushup = (G.pushup || []).map(recordGroup(mod.__sanitizePushUpRecord));
groups.challengeDays = (G.challengeDays || []).map((c) => ({ inText: c.inText, out: { canon: canonical(mod.__sanitizeChallengeDays(parseIn(c))) } }));
groups.badges = (G.badges || []).map((c) => ({ inText: c.inText, out: { canon: canonical(mod.__sanitizeBadges(parseIn(c))) } }));
const SANITIZERS = { breathing: mod.__sanitizeBreathingRecord, cold: mod.__sanitizeColdRecord, pushup: mod.__sanitizePushUpRecord };
groups.history = (G.history || []).map((c) => {
  let dropped = 0;
  const out = mod.__sanitizeHistory(buildInput(c), SANITIZERS[c.sanitizer], () => { dropped += 1; });
  return { sanitizer: c.sanitizer, ...(c.gen ? { gen: c.gen } : { inText: c.inText }), out: { canon: canonical(out), dropped } };
});
groups.normalize = (G.normalize || []).map((c) => {
  const rep = { breathingDropped: 0, coldDropped: 0, pushUpsDropped: 0 };
  const store = mod.normalizeStoreData(buildInput(c), rep);
  if (c.gen) {
    const hist = (arr) => ({
      len: arr.length,
      head: arr.length ? canonical(arr[0]) : null,
      tail: arr.length ? canonical(arr[arr.length - 1]) : null,
    });
    return {
      gen: c.gen,
      out: {
        summary: {
          version: store.version,
          breathing: hist(store.breathingHistory),
          cold: hist(store.coldHistory),
          pushup: hist(store.pushUpHistory),
          challengeCanon: canonical(store.challengeDays),
          badgesCanon: canonical(store.badges),
        },
        report: rep,
      },
    };
  }
  return { inText: c.inText, out: { canon: canonical(store), report: rep } };
});
process.stdout.write(JSON.stringify(groups));
`;
  const emittedSan = transpileToCjs(path.join(ORACLE, spec.source), spec);
  fs.writeFileSync(
    emittedSan,
    fs.readFileSync(emittedSan, 'utf8') +
      '\n// Shim del arnés: expone los internos no exportados de la capa\n' +
      '// de saneado sobre la salida transpilada (patrón de L-04). El\n' +
      '// fuente del oráculo no se toca; el código ejecutado es el suyo.\n' +
      'module.exports.__finiteNumber = finiteNumber;\n' +
      'module.exports.__clampedNumber = clampedNumber;\n' +
      'module.exports.__sanitizeStringArray = sanitizeStringArray;\n' +
      'module.exports.__sanitizeId = sanitizeId;\n' +
      'module.exports.__sanitizeBreathingRecord = sanitizeBreathingRecord;\n' +
      'module.exports.__sanitizeColdRecord = sanitizeColdRecord;\n' +
      'module.exports.__sanitizePushUpRecord = sanitizePushUpRecord;\n' +
      'module.exports.__sanitizeChallengeDays = sanitizeChallengeDays;\n' +
      'module.exports.__sanitizeBadges = sanitizeBadges;\n' +
      'module.exports.__sanitizeHistory = sanitizeHistory;\n',
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-sanitize-'));
  const runnerPath = path.join(dir, 'sanitize-runner.cjs');
  fs.writeFileSync(runnerPath, SAN_RUNNER_CJS);
  const tz = spec.tz || 'Europe/Madrid';
  const stdout = execFileSync(process.execPath, [runnerPath, emittedSan, casesPath], {
    env: { ...process.env, TZ: tz },
    stdio: 'pipe',
    maxBuffer: 64 * 1024 * 1024,
  });
  const goldens = {
    fn: spec.fn,
    mode: 'sanitize',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo sanitize: TS real del oráculo en proceso hijo con TZ fijada; internos de saneado vía shim sobre la salida transpilada)',
    tz,
    groups: JSON.parse(stdout.toString('utf8')),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  const total = Object.values(goldens.groups).reduce((n, g) => n + g.length, 0);
  console.log(`sanitize: ${total} casos (TZ=${tz}) -> ${outPath}`);
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "badges": insignias y racha del store (L-08). Ver la
// cabecera: evaluación en proceso hijo con TZ fijada y reloj
// congelado; el store viaja como texto y sale como forma plana.
// ---------------------------------------------------------------------
if (spec.mode === 'badges') {
  const BADGES_RUNNER_CJS = `
const fs = require('node:fs');
// El módulo de storage del oráculo migra claves al importarse:
// se instala un mock como localStorage global antes de cargar
// nada (como en los modos history y sanitize). El mock inyecta
// fallos de set por clave (QuotaExceededError), los que pide el
// escenario de persistencia con backend que falla.
class BadgesMock {
  constructor(failSet) {
    this.map = new Map();
    this.failSet = new Set(failSet || []);
  }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) {
    if (this.failSet.has(k)) {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(String(k), String(v));
  }
  removeItem(k) { this.map.delete(k); }
  clear() { this.map.clear(); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}
globalThis.localStorage = new BadgesMock([]);
const mod = require(process.argv[2]);
const storageMod = require(process.argv[3]);
const spec = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
for (const n of ['computeStoreStreak', 'evaluateBadges', 'evaluateAndPersistBadges']) {
  if (typeof mod[n] !== 'function') { console.error('falta ' + n + ' (¿cambió el oráculo?)'); process.exit(1); }
}
// Reloj congelado: la subclase del modo history. Date.now() es
// el unlockedAt de evaluateBadges y new Date() sin argumentos
// ancla la racha de computeStreaks; ambos leen el "now" del
// escenario.
const RealDate = Date;
let frozenMs = 0;
class FrozenDate extends RealDate {
  constructor(...args) { super(...(args.length ? args : [frozenMs])); }
  static now() { return frozenMs; }
}
globalThis.Date = FrozenDate;
// Frontera de eventos: se cuentan los despachos de
// 'zen-badge-unlocked' (evaluateAndPersistBadges despacha uno
// por llamada con cambio, con el array de insignias en el
// detalle; el detalle es dato del store y no se graba).
let badgeEvents = 0;
globalThis.CustomEvent = class {
  constructor(type, opts) { this.type = type; this.detail = opts && opts.detail; }
};
globalThis.window = {
  dispatchEvent: (e) => { if (e && e.type === 'zen-badge-unlocked') badgeEvents += 1; return true; },
};
const out = spec.scenarios.map((sc) => {
  frozenMs = sc.now;
  const store = JSON.parse(sc.storeText);
  if (sc.kind === 'evaluate') {
    const changed = mod.evaluateBadges(store, sc.streak);
    return { name: sc.name, kind: sc.kind, storeText: sc.storeText, streak: sc.streak, now: sc.now,
      ...(sc.deviation ? { deviation: sc.deviation } : {}),
      out: { changed, storeText: JSON.stringify(store) } };
  }
  if (sc.kind === 'streak') {
    return { name: sc.name, kind: sc.kind, storeText: sc.storeText, now: sc.now,
      ...(sc.deviation ? { deviation: sc.deviation } : {}),
      out: { streak: mod.computeStoreStreak(store) } };
  }
  if (sc.kind === 'persist') {
    const mock = new BadgesMock(sc.faults || []);
    for (const [k, v] of sc.seed || []) mock.map.set(k, v);
    globalThis.localStorage = mock;
    storageMod.__resetStorageBackend();
    badgeEvents = 0;
    const changed = 'streak' in sc
      ? mod.evaluateAndPersistBadges(store, sc.streak)
      : mod.evaluateAndPersistBadges(store);
    return { name: sc.name, kind: sc.kind, storeText: sc.storeText, now: sc.now,
      ...('streak' in sc ? { streak: sc.streak } : {}),
      ...(sc.seed ? { seed: sc.seed } : {}),
      ...(sc.faults ? { faults: sc.faults } : {}),
      ...(sc.deviation ? { deviation: sc.deviation } : {}),
      out: { changed, storeText: JSON.stringify(store), final: [...mock.map.entries()], events: badgeEvents } };
  }
  console.error('clase de escenario badges desconocida: ' + sc.kind);
  process.exit(1);
});
process.stdout.write(JSON.stringify(out));
`;
  const emittedBadges = transpileToCjs(path.join(ORACLE, spec.source), spec);
  const storageEmitted = path.join(path.dirname(emittedBadges), '..', 'platform', 'storage.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-badges-'));
  const runnerPath = path.join(dir, 'badges-runner.cjs');
  fs.writeFileSync(runnerPath, BADGES_RUNNER_CJS);
  const tz = spec.tz || 'Europe/Madrid';
  const stdout = execFileSync(process.execPath, [runnerPath, emittedBadges, storageEmitted, casesPath], {
    env: { ...process.env, TZ: tz },
    stdio: 'pipe',
    maxBuffer: 64 * 1024 * 1024,
  });
  const goldens = {
    fn: spec.fn,
    mode: 'badges',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo badges: TS real del oráculo en proceso hijo con TZ fijada y reloj congelado; persistencia contra mock con inyección de fallos y frontera de eventos contada)',
    tz,
    scenarios: JSON.parse(stdout.toString('utf8')),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  console.log(`badges: ${goldens.scenarios.length} escenarios (TZ=${tz}) -> ${outPath}`);
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "store": la persistencia del store unificado (L-07) en
// composición real sobre storage.ts. Ver la cabecera: estado,
// secuencia de escrituras registrada, reloj congelado por op
// y frontera de eventos contada por nombre.
// ---------------------------------------------------------------------
if (spec.mode === 'store') {
  const STORE_RUNNER_CJS = `
const fs = require('node:fs');
// El mock registrable: espejo del de la Tier 5 (setItem
// coacciona con String() y su fallo es QuotaExceededError),
// extendido con fallos por clave en get/remove, el fallo de
// set de un solo intento (setOnce) y el REGISTRO de
// escrituras efectivas: un setItem/removeItem que lanza no
// anota nada, porque no escribió nada.
class StoreMock {
  constructor(faults) {
    this.map = new Map();
    this.log = [];
    this.failGet = new Set((faults && faults.get) || []);
    this.failSet = new Set((faults && faults.set) || []);
    this.failRemove = new Set((faults && faults.remove) || []);
    this.failSetOnce = new Set((faults && faults.setOnce) || []);
  }
  getItem(k) {
    if (this.failGet.has(k)) throw new Error('fallo de lectura inyectado');
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    if (this.failSetOnce.has(k)) {
      this.failSetOnce.delete(k);
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    if (this.failSet.has(k)) {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(String(k), String(v));
    this.log.push(['set', String(k), String(v)]);
  }
  removeItem(k) {
    if (this.failRemove.has(k)) throw new Error('fallo de borrado inyectado');
    this.map.delete(k);
    this.log.push(['remove', k]);
  }
  clear() { this.map.clear(); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}
// Se instala ANTES de cargar los módulos: el storage.ts del
// oráculo migra claves al importarse y construye su backend
// contra el localStorage presente.
let currentMock = new StoreMock({});
globalThis.localStorage = currentMock;
const mod = require(process.argv[2]);
const storageMod = require(process.argv[3]);
const spec = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
for (const n of ['loadWimHofStore', 'recordBreathingSession', 'updateBreathingSession',
  'recordColdSession', 'updateColdSession', 'recordPushUpSession', 'updateChallengeDay',
  'resetChallenge', '__persistAtomically']) {
  if (typeof mod[n] !== 'function') { console.error('falta ' + n + ' (¿cambió el oráculo?)'); process.exit(1); }
}
// Reloj congelado: la subclase de los modos history/badges.
const RealDate = Date;
let frozenMs = 0;
class FrozenDate extends RealDate {
  constructor(...args) { super(...(args.length ? args : [frozenMs])); }
  static now() { return frozenMs; }
}
globalThis.Date = FrozenDate;
// Frontera de eventos: se cuentan los despachos por nombre
// ('zen-badge-unlocked', 'zen-sync', 'zen-store-update').
let eventCounts = {};
globalThis.CustomEvent = class {
  constructor(type, opts) { this.type = type; this.detail = opts && opts.detail; }
};
globalThis.window = {
  dispatchEvent: (e) => {
    if (e && e.type) eventCounts[e.type] = (eventCounts[e.type] || 0) + 1;
    return true;
  },
};
// La forma canónica de la casa (para los resúmenes).
function canonical(v) {
  if (v === undefined) return 'null';
  if (v === null) return 'null';
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  switch (typeof v) {
    case 'number':
    case 'boolean':
    case 'string':
      return JSON.stringify(v);
    case 'object': {
      const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
      return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
    }
    default:
      throw new Error('valor no JSON: ' + typeof v);
  }
}
// Las plantillas del oráculo como texto: los días del reto y
// las insignias en su forma normalizada, para las siembras
// programáticas (el dorado verifica la cadena entera a
// través de las escrituras y el estado final).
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
  ['first_breath', 'badgeFirstBreath', 'badgeFirstBreathDesc', '\\u{1FAD1}', 'breathing'],
  ['first_ice', 'badgeFirstIce', 'badgeFirstIceDesc', '\\u{2744}\\u{FE0F}', 'cold'],
  ['retention_2m', 'badgeRetention2m', 'badgeRetention2mDesc', '\\u{23F1}\\u{FE0F}', 'breathing'],
  ['retention_3m', 'badgeRetention3m', 'badgeRetention3mDesc', '\\u{1F31F}', 'breathing'],
  ['pushup_apnea', 'badgePushUp', 'badgePushUpDesc', '\\u{1F4AA}', 'breathing'],
  ['ice_plunge', 'badgeIcePlunge', 'badgeIcePlungeDesc', '\\u{1F9CA}', 'cold'],
  ['streak_7', 'badgeStreak7', 'badgeStreak7Desc', '\\u{1F525}', 'streak'],
  ['streak_21', 'badgeStreak21', 'badgeStreak21Desc', '\\u{1F3C6}', 'streak'],
  ['challenge_week1', 'badgeChallengeW1', 'badgeChallengeW1Desc', '\\u{1F6E1}\\u{FE0F}', 'challenge'],
  ['challenge_completed', 'badgeChallengeDone', 'badgeChallengeDoneDesc', '\\u{1F451}', 'challenge'],
];
function badgesArray(unlocked) {
  return BADGE_DEFS.map(([id, tk, dk, icon, cat]) => {
    const o = { id, titleKey: tk, descKey: dk, icon, category: cat, unlocked: false };
    if (unlocked && id in unlocked) { o.unlocked = true; o.unlockedAt = unlocked[id]; }
    return o;
  });
}
const STORE_KEY = 'zen_wimhof_store';
const BUBBLE_KEY = 'bubbleBreathingHistory';
function expandSeed(sc) {
  const seed = [];
  for (const g of sc.seedGen || []) {
    if (g.kind === 'storeSeries') {
      const recs = [];
      for (let i = 0; i < g.count; i++) {
        recs.push({ id: 'g' + i, date: g.startMs + i * g.stepMs, rounds: 1, retentionTimes: [60], totalRetentionTime: 60, breathsPerRound: 30, pace: 'standard' });
      }
      const store = { version: 1, breathingHistory: recs, coldHistory: [], pushUpHistory: [], challengeDays: daysArray({}), badges: badgesArray({ first_breath: 1767225600000 }) };
      seed.push([g.key || STORE_KEY, JSON.stringify(store)]);
    } else if (g.kind === 'bubbleSeries') {
      const recs = [];
      for (let i = 0; i < g.count; i++) {
        recs.push({ id: 'g' + i, date: g.startMs + i * g.stepMs, retentionSeconds: 10 });
      }
      seed.push([g.key || BUBBLE_KEY, JSON.stringify(recs)]);
    } else if (g.kind === 'deepStore') {
      const text = '{"version":1,"breathingHistory":[],"coldHistory":[],"pushUpHistory":[],"challengeDays":[],"badges":[],"extra":'
        + '['.repeat(g.depth) + '1' + ']'.repeat(g.depth) + '}';
      seed.push([g.key || STORE_KEY, text]);
    } else {
      console.error('seedGen desconocido: ' + g.kind);
      process.exit(1);
    }
  }
  for (const pair of sc.seed || []) seed.push(pair);
  return seed;
}
function summarizeStore(store) {
  const hist = (arr) => ({
    len: arr.length,
    head: arr.length ? canonical(arr[0]) : null,
    tail: arr.length ? canonical(arr[arr.length - 1]) : null,
  });
  return {
    version: store.version,
    breathing: hist(store.breathingHistory),
    cold: hist(store.coldHistory),
    pushup: hist(store.pushUpHistory),
    challengeCanon: canonical(store.challengeDays),
    badgesCanon: canonical(store.badges),
  };
}
function runOp(sc, op) {
  frozenMs = op.now !== undefined ? op.now : 0;
  currentMock.log = [];
  eventCounts = {};
  let result;
  switch (op.op) {
    case 'load':
      result = { storeText: JSON.stringify(mod.loadWimHofStore()) };
      break;
    case 'recordBreathing':
      result = mod.recordBreathingSession(JSON.parse(op.sessionText));
      break;
    case 'updateBreathing':
      result = mod.updateBreathingSession(op.id, JSON.parse(op.updatesText));
      break;
    case 'recordCold':
      result = mod.recordColdSession(JSON.parse(op.sessionText));
      break;
    case 'updateCold':
      result = mod.updateColdSession(op.id, JSON.parse(op.updatesText));
      break;
    case 'recordPushUp':
      result = mod.recordPushUpSession(JSON.parse(op.recordText));
      break;
    case 'updateChallengeDay':
      result = 'actualSec' in op
        ? mod.updateChallengeDay(op.day, op.completed, op.actualSec)
        : mod.updateChallengeDay(op.day, op.completed);
      break;
    case 'resetChallenge':
      result = mod.resetChallenge();
      break;
    case 'persistAtomically':
      result = mod.__persistAtomically(op.entries.map((e) => ({ key: e.key, value: JSON.parse(e.valueText) })));
      break;
    default:
      console.error('op de store desconocida: ' + op.op);
      process.exit(1);
  }
  const events = {
    'zen-badge-unlocked': eventCounts['zen-badge-unlocked'] || 0,
    'zen-sync': eventCounts['zen-sync'] || 0,
    'zen-store-update': eventCounts['zen-store-update'] || 0,
  };
  const rec = { ...op };
  if (sc.summary) {
    rec.result = op.op === 'load' ? { summary: summarizeStore(JSON.parse(result.storeText)) } : result;
    rec.writes = currentMock.log.map((w) =>
      w[0] === 'set' ? { op: 'set', key: w[1], len: w[2].length } : { op: 'remove', key: w[1] });
  } else {
    rec.result = result;
    rec.writes = currentMock.log.map((w) => [...w]);
  }
  rec.events = events;
  return rec;
}
const out = spec.scenarios.map((sc) => {
  const mock = new StoreMock(sc.faults || {});
  const seed = expandSeed(sc);
  for (const [k, v] of seed) mock.map.set(k, v);
  currentMock = mock;
  globalThis.localStorage = mock;
  storageMod.__resetStorageBackend();
  // Calentamiento: la primera llamada a la fachada construye
  // el backend síncrono y sondea el localStorage con
  // '__zen_probe__' (set+remove). Se fuerza aquí y se limpia
  // el registro: esa sonda es de la capa frontera (L-04), no
  // de la operación bajo medida.
  storageMod.storageGetItem('__zen_warmup__');
  mock.log = [];
  const ops = (sc.ops || []).map((op) => runOp(sc, op));
  let deviation;
  if (sc.deviation) {
    const byKey = new Map(seed);
    const resolveSeed = (v) => (v === '@seed' ? byKey.get('zen_wimhof_store') : v);
    deviation = {
      finding: sc.deviation.finding,
      note: sc.deviation.note,
      portOps: (sc.deviation.portOps || []).map((po) => ({
        ...po,
        writes: (po.writes || []).map((w) => (w[0] === 'set' ? ['set', w[1], resolveSeed(w[2])] : w)),
      })),
      portFinal: (sc.deviation.portFinal || []).map(([k, v]) => [k, resolveSeed(v)]),
    };
  }
  return {
    name: sc.name,
    ...(sc.faults ? { faults: sc.faults } : {}),
    ...(sc.seedGen ? { seedGen: sc.seedGen } : {}),
    ...(sc.summary ? { summary: true } : {}),
    ...(deviation ? { deviation } : {}),
    seed: sc.seed || [],
    ops,
    final: sc.summary
      ? [...mock.map.entries()].map(([k, v]) => [k, v.length])
      : [...mock.map.entries()],
  };
});
process.stdout.write(JSON.stringify(out));
`;
  const emittedStore = transpileToCjs(path.join(ORACLE, spec.source), spec);
  fs.writeFileSync(
    emittedStore,
    fs.readFileSync(emittedStore, 'utf8') +
      '\n// Shim del arnés: expone persistAtomically, no exportado\n' +
      '// por el módulo, sobre la salida transpilada (patrón de\n' +
      '// L-04/L-06). El fuente del oráculo no se toca.\n' +
      'module.exports.__persistAtomically = persistAtomically;\n',
  );
  const storageEmitted = path.join(path.dirname(emittedStore), '..', 'platform', 'storage.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-store-'));
  const runnerPath = path.join(dir, 'store-runner.cjs');
  fs.writeFileSync(runnerPath, STORE_RUNNER_CJS);
  const tz = spec.tz || 'Europe/Madrid';
  const stdout = execFileSync(process.execPath, [runnerPath, emittedStore, storageEmitted, casesPath], {
    env: { ...process.env, TZ: tz },
    stdio: 'pipe',
    maxBuffer: 256 * 1024 * 1024,
  });
  const goldens = {
    fn: spec.fn,
    mode: 'store',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo store: TS real del oráculo en composición — zenStore sobre storage.ts — en proceso hijo con TZ fijada y reloj congelado por op; mock registrable con inyección de fallos y frontera de eventos contada por nombre)',
    tz,
    scenarios: JSON.parse(stdout.toString('utf8')),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  const totalOps = goldens.scenarios.reduce((n, s) => n + s.ops.length, 0);
  console.log(`store: ${goldens.scenarios.length} escenarios, ${totalOps} operaciones -> ${outPath}`);
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "backup": export/import/restore del store (L-09) en
// composición real sobre storage.ts. Ver la cabecera: el
// mismo mock registrable y reloj que el modo store, con las
// ops export/import/importExported/restore y el rawGen.
// ---------------------------------------------------------------------
if (spec.mode === 'backup') {
  const BACKUP_RUNNER_CJS = `
const fs = require('node:fs');
// El mock registrable del modo store, espejado: setItem
// coacciona con String() y su fallo es QuotaExceededError;
// fallos por clave en get/set/remove y el de set de un solo
// intento; el registro anota solo las escrituras EFECTIVAS.
class StoreMock {
  constructor(faults) {
    this.map = new Map();
    this.log = [];
    this.failGet = new Set((faults && faults.get) || []);
    this.failSet = new Set((faults && faults.set) || []);
    this.failRemove = new Set((faults && faults.remove) || []);
    this.failSetOnce = new Set((faults && faults.setOnce) || []);
  }
  getItem(k) {
    if (this.failGet.has(k)) throw new Error('fallo de lectura inyectado');
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    if (this.failSetOnce.has(k)) {
      this.failSetOnce.delete(k);
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    if (this.failSet.has(k)) {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(String(k), String(v));
    this.log.push(['set', String(k), String(v)]);
  }
  removeItem(k) {
    if (this.failRemove.has(k)) throw new Error('fallo de borrado inyectado');
    this.map.delete(k);
    this.log.push(['remove', k]);
  }
  clear() { this.map.clear(); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}
let currentMock = new StoreMock({});
globalThis.localStorage = currentMock;
const mod = require(process.argv[2]);
const storageMod = require(process.argv[3]);
const spec = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
for (const n of ['exportBackupJson', 'importBackupJson', 'restorePreviousStore']) {
  if (typeof mod[n] !== 'function') { console.error('falta ' + n + ' (¿cambió el oráculo?)'); process.exit(1); }
}
const RealDate = Date;
let frozenMs = 0;
class FrozenDate extends RealDate {
  constructor(...args) { super(...(args.length ? args : [frozenMs])); }
  static now() { return frozenMs; }
}
globalThis.Date = FrozenDate;
let eventCounts = {};
globalThis.CustomEvent = class {
  constructor(type, opts) { this.type = type; this.detail = opts && opts.detail; }
};
globalThis.window = {
  dispatchEvent: (e) => {
    if (e && e.type) eventCounts[e.type] = (eventCounts[e.type] || 0) + 1;
    return true;
  },
};
// Las plantillas del oráculo como texto, para las siembras
// programáticas: espejo de las del modo store (la siembra
// espejo deliberada que la crítica de L-07 dejó anotada:
// los días del reto y las insignias en su forma
// normalizada).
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
  ['first_breath', 'badgeFirstBreath', 'badgeFirstBreathDesc', '\\u{1FAD1}', 'breathing'],
  ['first_ice', 'badgeFirstIce', 'badgeFirstIceDesc', '\\u{2744}\\u{FE0F}', 'cold'],
  ['retention_2m', 'badgeRetention2m', 'badgeRetention2mDesc', '\\u{23F1}\\u{FE0F}', 'breathing'],
  ['retention_3m', 'badgeRetention3m', 'badgeRetention3mDesc', '\\u{1F31F}', 'breathing'],
  ['pushup_apnea', 'badgePushUp', 'badgePushUpDesc', '\\u{1F4AA}', 'breathing'],
  ['ice_plunge', 'badgeIcePlunge', 'badgeIcePlungeDesc', '\\u{1F9CA}', 'cold'],
  ['streak_7', 'badgeStreak7', 'badgeStreak7Desc', '\\u{1F525}', 'streak'],
  ['streak_21', 'badgeStreak21', 'badgeStreak21Desc', '\\u{1F3C6}', 'streak'],
  ['challenge_week1', 'badgeChallengeW1', 'badgeChallengeW1Desc', '\\u{1F6E1}\\u{FE0F}', 'challenge'],
  ['challenge_completed', 'badgeChallengeDone', 'badgeChallengeDoneDesc', '\\u{1F451}', 'challenge'],
];
function badgesArray(unlocked) {
  return BADGE_DEFS.map(([id, tk, dk, icon, cat]) => {
    const o = { id, titleKey: tk, descKey: dk, icon, category: cat, unlocked: false };
    if (unlocked && id in unlocked) { o.unlocked = true; o.unlockedAt = unlocked[id]; }
    return o;
  });
}
const STORE_KEY = 'zen_wimhof_store';
const BUBBLE_KEY = 'bubbleBreathingHistory';
function expandSeed(sc) {
  const seed = [];
  for (const g of sc.seedGen || []) {
    if (g.kind === 'storeSeries') {
      const recs = [];
      for (let i = 0; i < g.count; i++) {
        recs.push({ id: 'g' + i, date: g.startMs + i * g.stepMs, rounds: 1, retentionTimes: [60], totalRetentionTime: 60, breathsPerRound: 30, pace: 'standard' });
      }
      const store = { version: 1, breathingHistory: recs, coldHistory: [], pushUpHistory: [], challengeDays: daysArray({}), badges: badgesArray({ first_breath: 1767225600000 }) };
      seed.push([g.key || STORE_KEY, JSON.stringify(store)]);
    } else if (g.kind === 'bubbleSeries') {
      const recs = [];
      for (let i = 0; i < g.count; i++) {
        recs.push({ id: 'g' + i, date: g.startMs + i * g.stepMs, retentionSeconds: 10 });
      }
      seed.push([g.key || BUBBLE_KEY, JSON.stringify(recs)]);
    } else if (g.kind === 'deepStore') {
      const text = '{"version":1,"breathingHistory":[],"coldHistory":[],"pushUpHistory":[],"challengeDays":[],"badges":[],"extra":'
        + '['.repeat(g.depth) + '1' + ']'.repeat(g.depth) + '}';
      seed.push([g.key || STORE_KEY, text]);
    } else {
      console.error('seedGen desconocido: ' + g.kind);
      process.exit(1);
    }
  }
  for (const pair of sc.seed || []) seed.push(pair);
  return seed;
}
// El texto crudo de un import: el literal del caso o el que
// rawGen construye (idéntico en el generador de tests).
const ENVELOPE_A = '{"appName":"Zen Wim Hof Method Suite","exportedAt":"2026-01-15T00:00:00.000Z","version":1,"data":{';
function expandRaw(op) {
  if (op.rawText !== undefined) return op.rawText;
  const g = op.rawGen;
  if (!g) { console.error('op import sin rawText ni rawGen'); process.exit(1); }
  if (g.kind === 'histCount') {
    const recs = [];
    for (let i = 0; i < g.count; i++) {
      recs.push('{"id":"g' + i + '","date":1767225600000,"pushUps":5,"retentionSeconds":30}');
    }
    const parts = { breathingHistory: '[]', coldHistory: '[]', pushUpHistory: '[]' };
    parts[g.field] = '[' + recs.join(',') + ']';
    return ENVELOPE_A + '"breathingHistory":' + parts.breathingHistory + ',"coldHistory":' + parts.coldHistory
      + ',"pushUpHistory":' + parts.pushUpHistory + ',"challengeDays":[],"badges":[]}}';
  }
  if (g.kind === 'arrayField') {
    const elem = g.field === 'sensations' ? '"x"' : '1';
    const elems = [];
    for (let i = 0; i < g.count; i++) elems.push(elem);
    const recText = '{"id":"big","date":1767225600000,"' + g.field + '":[' + elems.join(',') + ']}';
    const parts = { breathingHistory: '[]', coldHistory: '[]' };
    parts[g.history] = '[' + recText + ']';
    return ENVELOPE_A + '"breathingHistory":' + parts.breathingHistory + ',"coldHistory":' + parts.coldHistory
      + ',"pushUpHistory":[],"challengeDays":[],"badges":[]}}';
  }
  if (g.kind === 'deepExtra') {
    const deep = '['.repeat(g.depth) + '1' + ']'.repeat(g.depth);
    return ENVELOPE_A + '"breathingHistory":[],"coldHistory":[],"pushUpHistory":[],"challengeDays":[],"badges":[],"extra":' + deep + '}}';
  }
  console.error('rawGen desconocido: ' + g.kind);
  process.exit(1);
}
function runOp(sc, op, state) {
  frozenMs = op.now !== undefined ? op.now : 0;
  currentMock.log = [];
  eventCounts = {};
  let result;
  switch (op.op) {
    case 'export':
      result = mod.exportBackupJson();
      state.lastExport = result;
      break;
    case 'import':
      result = mod.importBackupJson(expandRaw(op), op.mode || 'merge');
      break;
    case 'importExported':
      if (state.lastExport === null) { console.error('importExported sin export previo en el escenario'); process.exit(1); }
      result = mod.importBackupJson(state.lastExport, op.mode || 'merge');
      break;
    case 'restore':
      result = mod.restorePreviousStore();
      break;
    default:
      console.error('op de backup desconocida: ' + op.op);
      process.exit(1);
  }
  const events = {
    'zen-badge-unlocked': eventCounts['zen-badge-unlocked'] || 0,
    'zen-sync': eventCounts['zen-sync'] || 0,
    'zen-store-update': eventCounts['zen-store-update'] || 0,
  };
  const rec = { ...op };
  if (sc.summary) {
    rec.result = op.op === 'export' ? { len: result.length } : JSON.parse(JSON.stringify(result));
    rec.writes = currentMock.log.map((w) =>
      w[0] === 'set' ? { op: 'set', key: w[1], len: w[2].length } : { op: 'remove', key: w[1] });
  } else {
    rec.result = (op.op === 'import' || op.op === 'importExported')
      ? JSON.parse(JSON.stringify(result))
      : result;
    rec.writes = currentMock.log.map((w) => [...w]);
  }
  rec.events = events;
  return rec;
}
const out = spec.scenarios.map((sc) => {
  const mock = new StoreMock(sc.faults || {});
  const seed = expandSeed(sc);
  for (const [k, v] of seed) mock.map.set(k, v);
  currentMock = mock;
  globalThis.localStorage = mock;
  storageMod.__resetStorageBackend();
  storageMod.storageGetItem('__zen_warmup__');
  mock.log = [];
  const state = { lastExport: null };
  const ops = (sc.ops || []).map((op) => runOp(sc, op, state));
  let deviation;
  if (sc.deviation) {
    const byKey = new Map(seed);
    const resolveSeed = (v) => (v === '@seed' ? byKey.get('zen_wimhof_store') : v);
    deviation = {
      finding: sc.deviation.finding,
      note: sc.deviation.note,
      portOps: (sc.deviation.portOps || []).map((po) => ({
        ...po,
        writes: (po.writes || []).map((w) => (w[0] === 'set' ? ['set', w[1], resolveSeed(w[2])] : w)),
      })),
      portFinal: (sc.deviation.portFinal || []).map(([k, v]) => [k, resolveSeed(v)]),
    };
  }
  return {
    name: sc.name,
    ...(sc.faults ? { faults: sc.faults } : {}),
    ...(sc.seedGen ? { seedGen: sc.seedGen } : {}),
    ...(sc.summary ? { summary: true } : {}),
    ...(deviation ? { deviation } : {}),
    seed: sc.seed || [],
    ops,
    final: sc.summary
      ? [...mock.map.entries()].map(([k, v]) => [k, v.length])
      : [...mock.map.entries()],
  };
});
process.stdout.write(JSON.stringify(out));
`;
  const emittedBackup = transpileToCjs(path.join(ORACLE, spec.source), spec);
  const storageEmitted = path.join(path.dirname(emittedBackup), '..', 'platform', 'storage.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-backup-'));
  const runnerPath = path.join(dir, 'backup-runner.cjs');
  fs.writeFileSync(runnerPath, BACKUP_RUNNER_CJS);
  const tz = spec.tz || 'Europe/Madrid';
  const stdout = execFileSync(process.execPath, [runnerPath, emittedBackup, storageEmitted, casesPath], {
    env: { ...process.env, TZ: tz },
    stdio: 'pipe',
    maxBuffer: 256 * 1024 * 1024,
  });
  const goldens = {
    fn: spec.fn,
    mode: 'backup',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo backup: TS real del oráculo en composición — zenStore sobre storage.ts — en proceso hijo con TZ fijada y reloj congelado por op; mock registrable con inyección de fallos y frontera de eventos contada por nombre; el export se afirma como cadena exacta)',
    tz,
    scenarios: JSON.parse(stdout.toString('utf8')),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  const totalOps = goldens.scenarios.reduce((n, s) => n + s.ops.length, 0);
  console.log(`backup: ${goldens.scenarios.length} escenarios, ${totalOps} operaciones -> ${outPath}`);
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "configs": las configs de respiración y frío (L-10) en
// composición real sobre storage.ts, con translations.ts y
// lib/format.ts. Ver la cabecera: el mismo mock registrable
// de store/backup, sin reloj ni eventos; ops de carga y
// guardado, funciones puras (tiempos, estimaciones,
// normalizeLanguage), los acuses de seguridad con la
// constante real de cada módulo y la migración como llamada
// explícita.
// ---------------------------------------------------------------------
if (spec.mode === 'configs') {
  const CONFIGS_RUNNER_CJS = `
const fs = require('node:fs');
// El mock registrable de los modos store/backup, espejado:
// setItem coacciona con String() y su fallo es
// QuotaExceededError; fallos por clave en get/set/remove y
// el de set de un solo intento; el registro anota solo las
// escrituras EFECTIVAS.
class StoreMock {
  constructor(faults) {
    this.map = new Map();
    this.log = [];
    this.failGet = new Set((faults && faults.get) || []);
    this.failSet = new Set((faults && faults.set) || []);
    this.failRemove = new Set((faults && faults.remove) || []);
    this.failSetOnce = new Set((faults && faults.setOnce) || []);
  }
  getItem(k) {
    if (this.failGet.has(k)) throw new Error('fallo de lectura inyectado');
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    if (this.failSetOnce.has(k)) {
      this.failSetOnce.delete(k);
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    if (this.failSet.has(k)) {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(String(k), String(v));
    this.log.push(['set', String(k), String(v)]);
  }
  removeItem(k) {
    if (this.failRemove.has(k)) throw new Error('fallo de borrado inyectado');
    this.map.delete(k);
    this.log.push(['remove', k]);
  }
  clear() { this.map.clear(); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}
// Se instala ANTES de cargar los módulos: el storage.ts del
// oráculo migra claves al importarse y construye su backend
// contra el localStorage presente.
let currentMock = new StoreMock({});
globalThis.localStorage = currentMock;
const breathingMod = require(process.argv[2]);
const hydroMod = require(process.argv[3]);
const storageMod = require(process.argv[4]);
const translationsMod = require(process.argv[5]);
const spec = JSON.parse(fs.readFileSync(process.argv[6], 'utf8'));
for (const n of ['loadBreathingConfig', 'saveBreathingConfig', 'getConfigTimings', 'estimateSessionTime']) {
  if (typeof breathingMod[n] !== 'function') { console.error('falta breathing.' + n + ' (¿cambió el oráculo?)'); process.exit(1); }
}
for (const n of ['loadHydroConfig', 'saveHydroConfig', 'estimateHydroTime']) {
  if (typeof hydroMod[n] !== 'function') { console.error('falta hydro.' + n + ' (¿cambió el oráculo?)'); process.exit(1); }
}
if (typeof translationsMod.normalizeLanguage !== 'function') {
  console.error('falta translations.normalizeLanguage (¿cambió el oráculo?)');
  process.exit(1);
}
function runOp(sc, op) {
  currentMock.log = [];
  let result;
  switch (op.op) {
    case 'defaults':
      result = {
        breathing: breathingMod.DEFAULT_BREATHING_CONFIG,
        hydro: hydroMod.DEFAULT_HYDRO_CONFIG,
        speedSettings: breathingMod.SPEED_SETTINGS,
        hydroPresets: hydroMod.HYDRO_PRESETS,
      };
      break;
    case 'loadBreathing':
      try {
        result = breathingMod.loadBreathingConfig();
      } catch (e) {
        result = { threw: (e && e.name) || 'Error' };
      }
      break;
    case 'loadHydro':
      try {
        result = hydroMod.loadHydroConfig();
      } catch (e) {
        result = { threw: (e && e.name) || 'Error' };
      }
      break;
    case 'saveBreathing':
      breathingMod.saveBreathingConfig(JSON.parse(op.configText));
      result = null;
      break;
    case 'saveHydro':
      hydroMod.saveHydroConfig(JSON.parse(op.configText));
      result = null;
      break;
    case 'timings': {
      const r = breathingMod.getConfigTimings(JSON.parse(op.configText));
      // El par extraído: null donde el valor no es un número
      // (el undefined de la velocidad que golpea el
      // prototipo); el transporte JSON además aplana
      // Infinity y NaN a null.
      result = {
        inhale: r && typeof r.inhale === 'number' ? r.inhale : null,
        exhale: r && typeof r.exhale === 'number' ? r.exhale : null,
      };
      break;
    }
    case 'estimateBreathing':
      result = breathingMod.estimateSessionTime(JSON.parse(op.configText));
      break;
    case 'estimateHydro':
      result = hydroMod.estimateHydroTime(JSON.parse(op.configText));
      break;
    case 'normalize':
      result = translationsMod.normalizeLanguage(JSON.parse(op.valueText));
      break;
    case 'ackReadBreathing':
      result = storageMod.storageGetItem(breathingMod.SAFETY_ACK_KEY) === 'true';
      break;
    case 'ackWriteBreathing':
      storageMod.storageSetItem(breathingMod.SAFETY_ACK_KEY, 'true');
      result = null;
      break;
    case 'ackReadHydro':
      result = storageMod.storageGetItem(hydroMod.SAFETY_ACK_KEY) === 'true';
      break;
    case 'ackWriteHydro':
      storageMod.storageSetItem(hydroMod.SAFETY_ACK_KEY, 'true');
      result = null;
      break;
    case 'migrate':
      storageMod.migrateLegacyStorageKeys();
      result = null;
      break;
    default:
      console.error('op de configs desconocida: ' + op.op);
      process.exit(1);
  }
  const rec = { ...op };
  rec.result = result;
  rec.writes = currentMock.log.map((w) => [...w]);
  return rec;
}
const out = spec.scenarios.map((sc) => {
  const mock = new StoreMock(sc.faults || {});
  for (const [k, v] of sc.seed || []) mock.map.set(k, v);
  currentMock = mock;
  globalThis.localStorage = mock;
  storageMod.__resetStorageBackend();
  // Calentamiento: absorbe la sonda '__zen_probe__' con la
  // que la fachada construye su backend síncrono, como en
  // los modos store/backup.
  storageMod.storageGetItem('__zen_warmup__');
  mock.log = [];
  const ops = (sc.ops || []).map((op) => runOp(sc, op));
  return {
    name: sc.name,
    ...(sc.faults ? { faults: sc.faults } : {}),
    ...(sc.deviation ? { deviation: sc.deviation } : {}),
    seed: sc.seed || [],
    ops,
    final: [...mock.map.entries()],
  };
});
process.stdout.write(JSON.stringify(out));
`;
  const emittedBreathing = transpileToCjs(path.join(ORACLE, spec.source), spec);
  const emittedDir = path.dirname(emittedBreathing);
  const hydroEmitted = path.join(emittedDir, '..', 'hydro', 'config.js');
  const storageEmitted = path.join(emittedDir, '..', '..', 'platform', 'storage.js');
  const translationsEmitted = path.join(emittedDir, '..', '..', 'translations.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-configs-'));
  const runnerPath = path.join(dir, 'configs-runner.cjs');
  fs.writeFileSync(runnerPath, CONFIGS_RUNNER_CJS);
  const stdout = execFileSync(
    process.execPath,
    [runnerPath, emittedBreathing, hydroEmitted, storageEmitted, translationsEmitted, casesPath],
    { stdio: 'pipe', maxBuffer: 256 * 1024 * 1024 },
  );
  const goldens = {
    fn: spec.fn,
    mode: 'configs',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo configs: TS real del oráculo en composición — breathing/config.ts e hydro/config.ts sobre storage.ts, con translations.ts y lib/format.ts — en proceso hijo; mock registrable con inyección de fallos)',
    scenarios: JSON.parse(stdout.toString('utf8')),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  const totalOps = goldens.scenarios.reduce((n, s) => n + s.ops.length, 0);
  console.log(`configs: ${goldens.scenarios.length} escenarios, ${totalOps} operaciones -> ${outPath}`);
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "modulehistory": las ligaduras de módulo de L-11
// (breathing/history.ts e hydro/history.ts) en composición
// real. Ver la cabecera: proceso hijo con TZ fijada, reloj
// congelado por op, mock registrable y frontera de eventos
// con la lista de apps de 'subapp-sync'.
// ---------------------------------------------------------------------
if (spec.mode === 'modulehistory') {
  const MH_RUNNER_CJS = `
const fs = require('node:fs');
// El mock registrable de los modos store/backup/configs,
// espejado: setItem coacciona con String() y su fallo es
// QuotaExceededError; fallos por clave en get/set/remove y
// el de set de un solo intento; el registro anota solo las
// escrituras EFECTIVAS (un set/remove que lanza no escribió
// nada).
class StoreMock {
  constructor(faults) {
    this.map = new Map();
    this.log = [];
    this.failGet = new Set((faults && faults.get) || []);
    this.failSet = new Set((faults && faults.set) || []);
    this.failRemove = new Set((faults && faults.remove) || []);
    this.failSetOnce = new Set((faults && faults.setOnce) || []);
  }
  getItem(k) {
    if (this.failGet.has(k)) throw new Error('fallo de lectura inyectado');
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    if (this.failSetOnce.has(k)) {
      this.failSetOnce.delete(k);
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    if (this.failSet.has(k)) {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(String(k), String(v));
    this.log.push(['set', String(k), String(v)]);
  }
  removeItem(k) {
    if (this.failRemove.has(k)) throw new Error('fallo de borrado inyectado');
    this.map.delete(k);
    this.log.push(['remove', k]);
  }
  clear() { this.map.clear(); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}
// Se instala ANTES de cargar los módulos: el storage.ts del
// oráculo migra claves al importarse y construye su backend
// contra el localStorage presente.
let currentMock = new StoreMock({});
globalThis.localStorage = currentMock;
const breathingMod = require(process.argv[2]);
const hydroMod = require(process.argv[3]);
const storageMod = require(process.argv[4]);
const spec = JSON.parse(fs.readFileSync(process.argv[5], 'utf8'));
for (const n of ['loadBreathingHistory', 'addBreathingSession', 'updateBreathingSession',
  'removeBreathingSession', 'clearBreathingHistory', 'dispatchBreathingSync',
  'breathingStreaks', 'historicalBestRetention']) {
  if (typeof breathingMod[n] !== 'function') { console.error('falta breathing.' + n + ' (¿cambió el oráculo?)'); process.exit(1); }
}
for (const n of ['loadHydroHistory', 'addHydroSession', 'updateHydroSession',
  'removeHydroSession', 'clearHydroHistory', 'dispatchHydroSync', 'hydroStreaks']) {
  if (typeof hydroMod[n] !== 'function') { console.error('falta hydro.' + n + ' (¿cambió el oráculo?)'); process.exit(1); }
}
// Reloj congelado: la subclase de los modos history/store.
// Fija Date.now() y el new Date() sin argumentos (la id y el
// date de add, el now por defecto de computeStreaks y el
// Date.now() de la evaluación de insignias del load interno
// de historicalBestRetention).
const RealDate = Date;
let frozenMs = 0;
class FrozenDate extends RealDate {
  constructor(...args) { super(...(args.length ? args : [frozenMs])); }
  static now() { return frozenMs; }
}
globalThis.Date = FrozenDate;
// Frontera de eventos: contadores por nombre y la lista
// ordenada de apps de los 'subapp-sync' (el detalle
// {type: 'history', app} de dispatchSync).
let eventCounts = {};
let syncApps = [];
globalThis.CustomEvent = class {
  constructor(type, opts) { this.type = type; this.detail = opts && opts.detail; }
};
globalThis.window = {
  dispatchEvent: (e) => {
    if (e && e.type) {
      eventCounts[e.type] = (eventCounts[e.type] || 0) + 1;
      if (e.type === 'subapp-sync' && e.detail) syncApps.push(e.detail.app);
    }
    return true;
  },
};
// La forma canónica de la casa (para el resultado de load).
function canonical(v) {
  if (v === undefined) return 'null';
  if (v === null) return 'null';
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  switch (typeof v) {
    case 'number':
    case 'boolean':
    case 'string':
      return JSON.stringify(v);
    case 'object': {
      const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
      return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
    }
    default:
      throw new Error('valor no JSON: ' + typeof v);
  }
}
function runOp(sc, op) {
  frozenMs = op.now !== undefined ? op.now : 0;
  currentMock.log = [];
  eventCounts = {};
  syncApps = [];
  let result;
  const attempt = (fn) => {
    try { return fn(); } catch (e) { return { threw: (e && e.name) || 'Error' }; }
  };
  switch (op.op) {
    case 'loadB':
      result = { canon: canonical(breathingMod.loadBreathingHistory()) };
      break;
    case 'loadH':
      result = { canon: canonical(hydroMod.loadHydroHistory()) };
      break;
    case 'addB':
      result = breathingMod.addBreathingSession(JSON.parse(op.sessionText));
      break;
    case 'addH':
      result = hydroMod.addHydroSession(JSON.parse(op.sessionText));
      break;
    case 'updateB':
      result = attempt(() => { breathingMod.updateBreathingSession(op.id, JSON.parse(op.updatesText)); return null; });
      break;
    case 'updateH':
      result = attempt(() => { hydroMod.updateHydroSession(op.id, JSON.parse(op.updatesText)); return null; });
      break;
    case 'removeB':
      result = attempt(() => { breathingMod.removeBreathingSession(op.id); return null; });
      break;
    case 'removeH':
      result = attempt(() => { hydroMod.removeHydroSession(op.id); return null; });
      break;
    case 'clearB':
      breathingMod.clearBreathingHistory();
      result = null;
      break;
    case 'clearH':
      hydroMod.clearHydroHistory();
      result = null;
      break;
    case 'dispatchB':
      breathingMod.dispatchBreathingSync();
      result = null;
      break;
    case 'dispatchH':
      hydroMod.dispatchHydroSync();
      result = null;
      break;
    case 'streaksB':
      result = attempt(() => {
        const r = breathingMod.breathingStreaks(JSON.parse(op.entriesText));
        return { current: r.currentStreak, longest: r.longestStreak };
      });
      break;
    case 'streaksH':
      result = attempt(() => {
        const r = hydroMod.hydroStreaks(JSON.parse(op.entriesText));
        return { current: r.currentStreak, longest: r.longestStreak };
      });
      break;
    case 'bestRetention':
      result = attempt(() => {
        const v = breathingMod.historicalBestRetention();
        return Number.isNaN(v) ? 'NaN' : v === Infinity ? 'Infinity' : v === -Infinity ? '-Infinity' : v;
      });
      break;
    default:
      console.error('op de modulehistory desconocida: ' + op.op);
      process.exit(1);
  }
  const rec = { ...op };
  rec.result = result;
  rec.writes = currentMock.log.map((w) => [...w]);
  rec.syncApps = [...syncApps];
  rec.events = {
    'zen-badge-unlocked': eventCounts['zen-badge-unlocked'] || 0,
    'zen-sync': eventCounts['zen-sync'] || 0,
    'zen-store-update': eventCounts['zen-store-update'] || 0,
  };
  return rec;
}
const out = spec.scenarios.map((sc) => {
  const mock = new StoreMock(sc.faults || {});
  for (const [k, v] of sc.seed || []) mock.map.set(k, v);
  currentMock = mock;
  globalThis.localStorage = mock;
  storageMod.__resetStorageBackend();
  // Calentamiento: absorbe la sonda '__zen_probe__' con la
  // que la fachada construye su backend síncrono, como en
  // los modos store/backup/configs.
  storageMod.storageGetItem('__zen_warmup__');
  mock.log = [];
  const ops = (sc.ops || []).map((op) => runOp(sc, op));
  return {
    name: sc.name,
    ...(sc.faults ? { faults: sc.faults } : {}),
    ...(sc.deviation ? { deviation: sc.deviation } : {}),
    seed: sc.seed || [],
    ops,
    final: [...mock.map.entries()],
  };
});
process.stdout.write(JSON.stringify(out));
`;
  const emittedBreathing = transpileToCjs(path.join(ORACLE, spec.source), spec);
  const emittedDir = path.dirname(emittedBreathing);
  const hydroEmitted = path.join(emittedDir, '..', 'hydro', 'history.js');
  const storageEmitted = path.join(emittedDir, '..', '..', 'platform', 'storage.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-modulehistory-'));
  const runnerPath = path.join(dir, 'modulehistory-runner.cjs');
  fs.writeFileSync(runnerPath, MH_RUNNER_CJS);
  const tz = spec.tz || 'Europe/Madrid';
  const stdout = execFileSync(
    process.execPath,
    [runnerPath, emittedBreathing, hydroEmitted, storageEmitted, casesPath],
    { env: { ...process.env, TZ: tz }, stdio: 'pipe', maxBuffer: 256 * 1024 * 1024 },
  );
  const goldens = {
    fn: spec.fn,
    mode: 'modulehistory',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo modulehistory: TS real del oráculo en composición — breathing/history.ts e hydro/history.ts sobre historyStore.ts, storage.ts, streak.ts y zenStore.ts — en proceso hijo con TZ fijada y reloj congelado por op; mock registrable con inyección de fallos y frontera de eventos con la lista de apps de subapp-sync)',
    tz,
    scenarios: JSON.parse(stdout.toString('utf8')),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  const totalOps = goldens.scenarios.reduce((n, s) => n + s.ops.length, 0);
  console.log(`modulehistory: ${goldens.scenarios.length} escenarios, ${totalOps} operaciones -> ${outPath}`);
  process.exit(0);
}

if (spec.mode === 'stats') {
  const STATS_RUNNER_CJS = `
const fs = require('node:fs');
const Module = require('node:module');
// La frontera de React (ver la cabecera del modo): el doble
// mínimo que deja ejecutar el loadStats REAL del oráculo sin
// montar el hook. useState devuelve el estado inicial y un
// setStats que CAPTURA el objeto calculado (esa captura es el
// resultado de la op); useCallback es la identidad; useEffect
// ejecuta el efecto en el acto, como el montaje (el efecto
// llama a loadStats y suscribe los listeners de window, que
// aquí son no-ops: la suscripción es cáscara, no cálculo).
let capturedStats = null;
const fakeReact = {
  useState: (init) => [init, (v) => { capturedStats = v; }],
  useCallback: (fn) => fn,
  useEffect: (fn) => { fn(); },
};
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'react') return fakeReact;
  return origLoad.call(this, request, parent, isMain);
};
// El mock registrable del modo store, espejado: setItem
// coacciona con String() y su fallo es QuotaExceededError;
// fallos por clave en get/set/remove y el de set de un solo
// intento; el registro anota solo las escrituras EFECTIVAS.
class StoreMock {
  constructor(faults) {
    this.map = new Map();
    this.log = [];
    this.failGet = new Set((faults && faults.get) || []);
    this.failSet = new Set((faults && faults.set) || []);
    this.failRemove = new Set((faults && faults.remove) || []);
    this.failSetOnce = new Set((faults && faults.setOnce) || []);
  }
  getItem(k) {
    if (this.failGet.has(k)) throw new Error('fallo de lectura inyectado');
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    if (this.failSetOnce.has(k)) {
      this.failSetOnce.delete(k);
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    if (this.failSet.has(k)) {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(String(k), String(v));
    this.log.push(['set', String(k), String(v)]);
  }
  removeItem(k) {
    if (this.failRemove.has(k)) throw new Error('fallo de borrado inyectado');
    this.map.delete(k);
    this.log.push(['remove', k]);
  }
  clear() { this.map.clear(); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}
// Se instala ANTES de cargar los módulos: el storage.ts del
// oráculo migra claves al importarse y construye su backend
// contra el localStorage presente.
let currentMock = new StoreMock({});
globalThis.localStorage = currentMock;
const mod = require(process.argv[2]);
const storageMod = require(process.argv[3]);
const spec = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
if (typeof mod.useZenStats !== 'function') {
  console.error('falta useZenStats (¿cambió el oráculo?)');
  process.exit(1);
}
// Reloj congelado: la subclase de los modos history/badges.
const RealDate = Date;
let frozenMs = 0;
class FrozenDate extends RealDate {
  constructor(...args) { super(...(args.length ? args : [frozenMs])); }
  static now() { return frozenMs; }
}
globalThis.Date = FrozenDate;
// Frontera de eventos: se cuentan los despachos por nombre;
// los addEventListener de la cáscara son no-ops.
let eventCounts = {};
globalThis.CustomEvent = class {
  constructor(type, opts) { this.type = type; this.detail = opts && opts.detail; }
};
globalThis.window = {
  dispatchEvent: (e) => {
    if (e && e.type) eventCounts[e.type] = (eventCounts[e.type] || 0) + 1;
    return true;
  },
  addEventListener: () => {},
  removeEventListener: () => {},
};
// Las plantillas del oráculo como texto y la siembra
// programática, espejadas del modo store (storeSeries /
// bubbleSeries / deepStore, byte a byte las mismas).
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
  ['first_breath', 'badgeFirstBreath', 'badgeFirstBreathDesc', '\\u{1FAD1}', 'breathing'],
  ['first_ice', 'badgeFirstIce', 'badgeFirstIceDesc', '\\u{2744}\\u{FE0F}', 'cold'],
  ['retention_2m', 'badgeRetention2m', 'badgeRetention2mDesc', '\\u{23F1}\\u{FE0F}', 'breathing'],
  ['retention_3m', 'badgeRetention3m', 'badgeRetention3mDesc', '\\u{1F31F}', 'breathing'],
  ['pushup_apnea', 'badgePushUp', 'badgePushUpDesc', '\\u{1F4AA}', 'breathing'],
  ['ice_plunge', 'badgeIcePlunge', 'badgeIcePlungeDesc', '\\u{1F9CA}', 'cold'],
  ['streak_7', 'badgeStreak7', 'badgeStreak7Desc', '\\u{1F525}', 'streak'],
  ['streak_21', 'badgeStreak21', 'badgeStreak21Desc', '\\u{1F3C6}', 'streak'],
  ['challenge_week1', 'badgeChallengeW1', 'badgeChallengeW1Desc', '\\u{1F6E1}\\u{FE0F}', 'challenge'],
  ['challenge_completed', 'badgeChallengeDone', 'badgeChallengeDoneDesc', '\\u{1F451}', 'challenge'],
];
function badgesArray(unlocked) {
  return BADGE_DEFS.map(([id, tk, dk, icon, cat]) => {
    const o = { id, titleKey: tk, descKey: dk, icon, category: cat, unlocked: false };
    if (unlocked && id in unlocked) { o.unlocked = true; o.unlockedAt = unlocked[id]; }
    return o;
  });
}
const STORE_KEY = 'zen_wimhof_store';
const BUBBLE_KEY = 'bubbleBreathingHistory';
function expandSeed(sc) {
  const seed = [];
  for (const g of sc.seedGen || []) {
    if (g.kind === 'storeSeries') {
      const recs = [];
      for (let i = 0; i < g.count; i++) {
        recs.push({ id: 'g' + i, date: g.startMs + i * g.stepMs, rounds: 1, retentionTimes: [60], totalRetentionTime: 60, breathsPerRound: 30, pace: 'standard' });
      }
      const store = { version: 1, breathingHistory: recs, coldHistory: [], pushUpHistory: [], challengeDays: daysArray({}), badges: badgesArray({ first_breath: 1767225600000 }) };
      seed.push([g.key || STORE_KEY, JSON.stringify(store)]);
    } else if (g.kind === 'bubbleSeries') {
      const recs = [];
      for (let i = 0; i < g.count; i++) {
        recs.push({ id: 'g' + i, date: g.startMs + i * g.stepMs, retentionSeconds: 10 });
      }
      seed.push([g.key || BUBBLE_KEY, JSON.stringify(recs)]);
    } else if (g.kind === 'deepStore') {
      const text = '{"version":1,"breathingHistory":[],"coldHistory":[],"pushUpHistory":[],"challengeDays":[],"badges":[],"extra":'
        + '['.repeat(g.depth) + '1' + ']'.repeat(g.depth) + '}';
      seed.push([g.key || STORE_KEY, text]);
    } else {
      console.error('seedGen desconocido: ' + g.kind);
      process.exit(1);
    }
  }
  for (const pair of sc.seed || []) seed.push(pair);
  return seed;
}
function runOp(op) {
  frozenMs = op.now !== undefined ? op.now : 0;
  currentMock.log = [];
  eventCounts = {};
  capturedStats = null;
  // La llamada al hook con el doble de React ejecuta el
  // efecto (loadStats) en el acto; el resultado de la op es
  // el objeto que loadStats entregó a setStats, pasado por
  // JSON (los undefined caen, como en el stringify final).
  // Si loadStats LANZA (el RangeError de toISOString con una
  // fecha fuera del rango de Date), el lanzamiento ES el
  // resultado de la op — {threw: <nombre>} — con las
  // escrituras y los eventos que la carga interna llegó a
  // hacer, como en modulehistory.
  let threw = null;
  try {
    mod.useZenStats(op.langDict || {});
  } catch (e) {
    threw = (e && e.name) || 'Error';
  }
  if (threw === null && capturedStats === null) {
    console.error('useZenStats no entregó stats a setStats');
    process.exit(1);
  }
  const events = {
    'zen-badge-unlocked': eventCounts['zen-badge-unlocked'] || 0,
    'zen-sync': eventCounts['zen-sync'] || 0,
    'zen-store-update': eventCounts['zen-store-update'] || 0,
  };
  return {
    ...op,
    result: threw !== null ? { threw } : JSON.parse(JSON.stringify(capturedStats)),
    writes: currentMock.log.map((w) => [...w]),
    events,
  };
}
const out = spec.scenarios.map((sc) => {
  const mock = new StoreMock(sc.faults || {});
  const seed = expandSeed(sc);
  for (const [k, v] of seed) mock.map.set(k, v);
  currentMock = mock;
  globalThis.localStorage = mock;
  storageMod.__resetStorageBackend();
  // Calentamiento: absorbe la sonda '__zen_probe__' de la
  // fachada, como en el modo store, y limpia el registro.
  storageMod.storageGetItem('__zen_warmup__');
  mock.log = [];
  const ops = (sc.ops || []).map((op) => runOp(op));
  return {
    name: sc.name,
    ...(sc.faults ? { faults: sc.faults } : {}),
    ...(sc.seedGen ? { seedGen: sc.seedGen } : {}),
    // El bloque de desviación declarado en el caso viaja
    // copiado al dorado, como en modulehistory.
    ...(sc.deviation ? { deviation: sc.deviation } : {}),
    seed: sc.seed || [],
    ops,
    final: [...mock.map.entries()],
  };
});
process.stdout.write(JSON.stringify(out));
`;
  const emittedStats = transpileToCjs(path.join(ORACLE, spec.source), spec);
  const storageEmitted = path.join(path.dirname(emittedStats), '..', 'platform', 'storage.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-stats-'));
  const runnerPath = path.join(dir, 'stats-runner.cjs');
  fs.writeFileSync(runnerPath, STATS_RUNNER_CJS);
  const tz = spec.tz || 'Europe/Madrid';
  const stdout = execFileSync(process.execPath, [runnerPath, emittedStats, storageEmitted, casesPath], {
    env: { ...process.env, TZ: tz },
    stdio: 'pipe',
    maxBuffer: 256 * 1024 * 1024,
  });
  const goldens = {
    fn: spec.fn,
    mode: 'stats',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo stats: TS real del oráculo en composición — useZenStats sobre zenStore/storage/streak — en proceso hijo con TZ fijada y reloj congelado por op; la cáscara React reducida a un doble que captura el setStats de loadStats; mock registrable con inyección de fallos y frontera de eventos contada por nombre)',
    tz,
    scenarios: JSON.parse(stdout.toString('utf8')),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  const totalOps = goldens.scenarios.reduce((n, s) => n + s.ops.length, 0);
  console.log(`stats: ${goldens.scenarios.length} escenarios, ${totalOps} operaciones -> ${outPath}`);
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "i18n": translations.ts en composición sobre storage.ts
// (ver la cabecera). Proceso hijo con el mock registrable de
// store/configs, la ventana instalada por escenario y el
// diccionario entero en el dorado.
// ---------------------------------------------------------------------
if (spec.mode === 'i18n') {
  const I18N_RUNNER_CJS = `
const fs = require('node:fs');
// El mock registrable de los modos store/configs, espejado:
// setItem coacciona con String() y su fallo es
// QuotaExceededError; fallos por clave en get/set/remove y
// el de set de un solo intento; el registro anota solo las
// escrituras EFECTIVAS.
class StoreMock {
  constructor(faults) {
    this.map = new Map();
    this.log = [];
    this.failGet = new Set((faults && faults.get) || []);
    this.failSet = new Set((faults && faults.set) || []);
    this.failRemove = new Set((faults && faults.remove) || []);
    this.failSetOnce = new Set((faults && faults.setOnce) || []);
  }
  getItem(k) {
    if (this.failGet.has(k)) throw new Error('fallo de lectura inyectado');
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    if (this.failSetOnce.has(k)) {
      this.failSetOnce.delete(k);
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    if (this.failSet.has(k)) {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(String(k), String(v));
    this.log.push(['set', String(k), String(v)]);
  }
  removeItem(k) {
    if (this.failRemove.has(k)) throw new Error('fallo de borrado inyectado');
    this.map.delete(k);
    this.log.push(['remove', k]);
  }
  clear() { this.map.clear(); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}
// Se instala ANTES de cargar los módulos: el storage.ts del
// oráculo migra claves al importarse y construye su backend
// contra el localStorage presente.
let currentMock = new StoreMock({});
globalThis.localStorage = currentMock;
const translationsMod = require(process.argv[2]);
const storageMod = require(process.argv[3]);
const spec = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
for (const n of ['normalizeLanguage', 'initAllTranslations', 'getActiveTranslation']) {
  if (typeof translationsMod[n] !== 'function') {
    console.error('falta translations.' + n + ' (¿cambió el oráculo?)');
    process.exit(1);
  }
}
if (!translationsMod.HUB_TRANSLATIONS || !Array.isArray(translationsMod.SUPPORTED_LANGUAGES)) {
  console.error('falta HUB_TRANSLATIONS o SUPPORTED_LANGUAGES (¿cambió el oráculo?)');
  process.exit(1);
}
// La ventana del escenario: null = sin global (el typeof
// window === 'undefined' del oráculo); un objeto instala los
// globales cuyos textos trae (campo ausente = global
// ausente).
function installWindow(w) {
  if (w === null || w === undefined) {
    delete globalThis.window;
    return;
  }
  const win = {};
  if (w.translationsText !== undefined) win.translations = JSON.parse(w.translationsText);
  if (w.bubbleText !== undefined) win.bubbleTranslations = JSON.parse(w.bubbleText);
  if (w.hydroText !== undefined) win.hydroTranslations = JSON.parse(w.hydroText);
  globalThis.window = win;
}
// El digesto del fusionado de initAllTranslations (ver la
// cabecera del modo): el fusionado entero es el hub ya
// fijado por el campo "hub"; lo que la fusión decide —
// precedencia, cierre de idiomas, spreads y orden de
// enumeración — se fija por idioma con el conteo, la
// primera y la última clave y el destino de cada clave que
// algún diccionario de entrada trae para ese idioma.
function digestMerged(merged, winSpec) {
  const inputs = [winSpec && winSpec.bubbleText, winSpec && winSpec.hydroText, winSpec && winSpec.translationsText]
    .map((t) => (t === undefined ? undefined : JSON.parse(t)));
  const langs = Object.keys(merged);
  const per = {};
  for (const lang of langs) {
    const obj = merged[lang];
    const keys = Object.keys(obj);
    const probeKeys = [];
    for (const src of inputs) {
      if (src === undefined || src === null) continue;
      const d = src[lang];
      if (d === undefined || d === null) continue;
      for (const k of Object.keys(Object(d))) {
        if (!probeKeys.includes(k)) probeKeys.push(k);
      }
    }
    const probes = probeKeys.map((k) => {
      const present = Object.prototype.hasOwnProperty.call(obj, k);
      return [k, present ? 1 : 0, present ? obj[k] : null];
    });
    per[lang] = {
      count: keys.length,
      first: keys.length ? keys[0] : null,
      last: keys.length ? keys[keys.length - 1] : null,
      probes,
    };
  }
  return { langs, per };
}
function runOp(sc, op) {
  currentMock.log = [];
  let result;
  switch (op.op) {
    case 'normalize':
      result = translationsMod.normalizeLanguage(JSON.parse(op.valueText));
      break;
    case 'supported':
      result = [...translationsMod.SUPPORTED_LANGUAGES];
      break;
    case 'lookup': {
      const v = translationsMod.HUB_TRANSLATIONS[op.lang]?.[op.key];
      result = v === undefined ? null : v;
      break;
    }
    case 'init':
      translationsMod.initAllTranslations();
      result = digestMerged(globalThis.window.translations, sc.window);
      break;
    case 'get': {
      const r = translationsMod.getActiveTranslation(op.key, op.default);
      // Lo que no es una cadena (la familia del prototipo:
      // una función heredada, un número indexado de una
      // cadena) se registra por su typeof: es el observable
      // que la desviación declarada fija.
      result = typeof r === 'string' ? r : { other: typeof r };
      break;
    }
    default:
      console.error('op de i18n desconocida: ' + op.op);
      process.exit(1);
  }
  const rec = { ...op };
  rec.result = result;
  rec.writes = currentMock.log.map((w) => [...w]);
  return rec;
}
const out = spec.scenarios.map((sc) => {
  const mock = new StoreMock(sc.faults || {});
  for (const [k, v] of sc.seed || []) mock.map.set(k, v);
  currentMock = mock;
  globalThis.localStorage = mock;
  storageMod.__resetStorageBackend();
  // Calentamiento: absorbe la sonda '__zen_probe__' de la
  // fachada, como en los modos store/configs.
  storageMod.storageGetItem('__zen_warmup__');
  mock.log = [];
  installWindow(sc.window === undefined ? {} : sc.window);
  const ops = (sc.ops || []).map((op) => runOp(sc, op));
  return {
    name: sc.name,
    ...(sc.faults ? { faults: sc.faults } : {}),
    ...(sc.deviation ? { deviation: sc.deviation } : {}),
    ...(sc.window !== undefined ? { window: sc.window } : {}),
    seed: sc.seed || [],
    ops,
    final: [...mock.map.entries()],
  };
});
const payload = {
  hub: translationsMod.HUB_TRANSLATIONS,
  supported: [...translationsMod.SUPPORTED_LANGUAGES],
  scenarios: out,
};
process.stdout.write(JSON.stringify(payload));
`;
  const emittedTranslations = transpileToCjs(path.join(ORACLE, spec.source), spec);
  const storageEmitted = path.join(path.dirname(emittedTranslations), 'platform', 'storage.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-i18n-'));
  const runnerPath = path.join(dir, 'i18n-runner.cjs');
  fs.writeFileSync(runnerPath, I18N_RUNNER_CJS);
  const stdout = execFileSync(process.execPath, [runnerPath, emittedTranslations, storageEmitted, casesPath], {
    stdio: 'pipe',
    maxBuffer: 256 * 1024 * 1024,
  });
  const payload = JSON.parse(stdout.toString('utf8'));
  const goldens = {
    fn: spec.fn,
    mode: 'i18n',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo i18n: TS real del oráculo en composición — translations.ts sobre storage.ts — en proceso hijo; el diccionario entero extraído del módulo real, mock registrable con inyección de fallos y la ventana instalada por escenario)',
    hub: payload.hub,
    supported: payload.supported,
    scenarios: payload.scenarios,
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  const totalOps = goldens.scenarios.reduce((n, s) => n + s.ops.length, 0);
  const hubKeys = Object.values(goldens.hub).reduce((n, d) => n + Object.keys(d).length, 0);
  console.log(
    `i18n: ${goldens.scenarios.length} escenarios, ${totalOps} operaciones, ` +
      `diccionario de ${Object.keys(goldens.hub).length} idiomas y ${hubKeys} entradas -> ${outPath}`,
  );
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "breathingsession": la máquina de estados de
// useBreathingSession (ver la cabecera). Proceso hijo con el
// doble de React con slots, los dos relojes inyectados, el
// audio interceptado como registrador de señales, el mock
// registrable y la ventana contadora de eventos.
// ---------------------------------------------------------------------
if (spec.mode === 'breathingsession') {
  const BS_RUNNER_CJS = `
const fs = require('node:fs');
const Module = require('node:module');
// El mock registrable del modo store, espejado: setItem
// coacciona con String() y su fallo es QuotaExceededError;
// fallos por clave en get/set/remove y el de set de un solo
// intento; el registro anota solo las escrituras EFECTIVAS.
class StoreMock {
  constructor(faults) {
    this.map = new Map();
    this.log = [];
    this.failGet = new Set((faults && faults.get) || []);
    this.failSet = new Set((faults && faults.set) || []);
    this.failRemove = new Set((faults && faults.remove) || []);
    this.failSetOnce = new Set((faults && faults.setOnce) || []);
  }
  getItem(k) {
    if (this.failGet.has(k)) throw new Error('fallo de lectura inyectado');
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    if (this.failSetOnce.has(k)) {
      this.failSetOnce.delete(k);
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    if (this.failSet.has(k)) {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(String(k), String(v));
    this.log.push(['set', String(k), String(v)]);
  }
  removeItem(k) {
    if (this.failRemove.has(k)) throw new Error('fallo de borrado inyectado');
    this.map.delete(k);
    this.log.push(['remove', k]);
  }
  clear() { this.map.clear(); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}
// Se instala ANTES de cargar los módulos: el storage.ts del
// oráculo migra claves al importarse y construye su backend
// contra el localStorage presente.
let currentMock = new StoreMock({});
globalThis.localStorage = currentMock;
// --- La frontera de audio: las DECISIONES de señal son
// salidas de la máquina; su renderización, cáscara. El
// módulo real se intercepta y cada llamada queda registrada
// con sus argumentos.
let cueLog = [];
const audioStub = new Proxy({}, {
  get: (t, prop) => {
    if (typeof prop !== 'string') return undefined;
    return (...args) => { cueLog.push([prop, ...args]); };
  },
});
// --- El doble de React: slots de hook con la semántica que
// la máquina observa (setters con bail-out Object.is,
// identidad de useCallback por dependencias, efectos con
// limpieza y re-ejecución por dependencias). El cuerpo del
// hook REAL se re-ejecuta en cada render; las acciones que
// las ops invocan son las del último render, como en la UI.
let slots = [];
let hookIndex = 0;
let latest = null;
let renderDirty = false;
const depsEqual = (a, b) =>
  Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
  a.every((v, i) => Object.is(v, b[i]));
const fakeReact = {
  useState: (init) => {
    const idx = hookIndex++;
    let slot = slots[idx];
    if (!slot) {
      slot = { kind: 'state', value: typeof init === 'function' ? init() : init };
      slots[idx] = slot;
    }
    const set = (v) => {
      const nv = typeof v === 'function' ? v(slot.value) : v;
      if (!Object.is(nv, slot.value)) {
        slot.value = nv;
        renderDirty = true;
      }
    };
    return [slot.value, set];
  },
  useRef: (init) => {
    const idx = hookIndex++;
    let slot = slots[idx];
    if (!slot) {
      slot = { kind: 'ref', current: init };
      slots[idx] = slot;
    }
    return slot;
  },
  useCallback: (fn, deps) => {
    const idx = hookIndex++;
    let slot = slots[idx];
    if (!slot || !depsEqual(slot.deps, deps)) {
      slot = { kind: 'callback', deps, fn };
      slots[idx] = slot;
    }
    return slot.fn;
  },
  useEffect: (fn, deps) => {
    const idx = hookIndex++;
    let slot = slots[idx];
    if (!slot) {
      slot = { kind: 'effect', deps: undefined, cleanup: null, nextFn: null, nextDeps: undefined };
      slots[idx] = slot;
    }
    slot.nextFn = fn;
    slot.nextDeps = deps;
  },
};
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'react') return fakeReact;
  if (request.endsWith('zenAudioService')) return audioStub;
  return origLoad.call(this, request, parent, isMain);
};
const mod = require(process.argv[2]);
const storageMod = require(process.argv[3]);
const spec = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
if (typeof mod.useBreathingSession !== 'function') {
  console.error('falta useBreathingSession (¿cambió el oráculo?)');
  process.exit(1);
}
// Los dos relojes: Date congelado (el "now" de la op) y
// performance.now() (el "perf" de la op, el monotónico del
// que los tres bucles derivan todo por marcas).
const RealDate = Date;
let frozenMs = 0;
class FrozenDate extends RealDate {
  constructor(...args) { super(...(args.length ? args : [frozenMs])); }
  static now() { return frozenMs; }
}
globalThis.Date = FrozenDate;
let perfNow = 0;
globalThis.performance = { now: () => perfNow };
// requestAnimationFrame controlado: la op "frame" vacía la
// tanda pendiente a la marca de la op; cada tick se
// re-registra a sí mismo si el bucle sigue vivo.
let rafSeq = 1;
let rafPending = new Map();
globalThis.requestAnimationFrame = (cb) => {
  const id = rafSeq++;
  rafPending.set(id, cb);
  return id;
};
globalThis.cancelAnimationFrame = (id) => { rafPending.delete(id); };
// La ventana: despachos contados por nombre y el listener
// del guardia capturado para la op "guard".
let eventCounts = {};
let listeners = {};
globalThis.CustomEvent = class {
  constructor(type, opts) { this.type = type; this.detail = opts && opts.detail; }
};
globalThis.window = {
  dispatchEvent: (e) => {
    if (e && e.type) eventCounts[e.type] = (eventCounts[e.type] || 0) + 1;
    return true;
  },
  addEventListener: (type, fn) => { listeners[type] = fn; },
  removeEventListener: (type) => { delete listeners[type]; },
};
function render() {
  hookIndex = 0;
  latest = mod.useBreathingSession();
}
function flushEffects() {
  for (const slot of slots) {
    if (!slot || slot.kind !== 'effect') continue;
    if (slot.deps === undefined || !depsEqual(slot.deps, slot.nextDeps)) {
      if (slot.cleanup) {
        const c = slot.cleanup;
        slot.cleanup = null;
        c();
      }
      slot.deps = slot.nextDeps;
      const cl = slot.nextFn();
      slot.cleanup = typeof cl === 'function' ? cl : null;
    }
  }
}
// Asentar: render + efectos hasta que ningún setter mueva
// nada, como el ciclo de commits de React.
function settle() {
  let guard = 0;
  do {
    renderDirty = false;
    render();
    flushEffects();
    guard += 1;
    if (guard > 100) {
      console.error('el settle no converge');
      process.exit(1);
    }
  } while (renderDirty);
}
function resetHook() {
  slots = [];
  latest = null;
  renderDirty = false;
  rafPending = new Map();
  listeners = {};
}
// La foto del estado devuelto: los campos del return del
// hook, en su orden, con la config en forma plana (el paso
// por JSON deja caer los undefined, como el stringify que
// la UI acabaría viendo).
function snapshot() {
  const r = latest;
  return JSON.parse(JSON.stringify({
    config: r.config,
    phase: r.phase,
    currentRound: r.currentRound,
    currentBreath: r.currentBreath,
    retentionTime: r.retentionTime,
    isPlaying: r.isPlaying,
    isPaused: r.isPaused,
    breathSubPhase: r.breathSubPhase,
    recoverySubPhase: r.recoverySubPhase,
    roundResults: r.roundResults,
    isNewPb: r.isNewPb,
    recoveryDisplay: r.recoveryDisplay,
    recoveryProgress: r.recoveryProgress,
    sessionDuration: r.sessionDuration,
    savedSessionId: r.savedSessionId,
  }));
}
function runOp(op) {
  if (op.now !== undefined) frozenMs = op.now;
  if (op.perf !== undefined) perfNow = op.perf;
  currentMock.log = [];
  eventCounts = {};
  cueLog = [];
  let threw = null;
  try {
    switch (op.op) {
      case 'mount':
        break;
      case 'start':
        latest.start();
        break;
      case 'frame': {
        const cbs = [...rafPending.values()];
        rafPending.clear();
        for (const cb of cbs) cb();
        break;
      }
      case 'togglePause':
        latest.togglePause();
        break;
      case 'guard': {
        const fn = listeners['zen-pause-session'];
        if (!fn) {
          console.error('la op guard llegó sin listener del guardia registrado');
          process.exit(1);
        }
        fn(new CustomEvent('zen-pause-session', {
          detail: op.exit ? { exit: true } : { pause: !!op.pause },
        }));
        break;
      }
      case 'skip':
        latest.skipToRetention();
        break;
      case 'finishRetention':
        latest.finishRetention();
        break;
      case 'finishRecovery':
        latest.finishRecovery();
        break;
      case 'finishEarly':
        latest.finishEarly();
        break;
      case 'reset':
        latest.resetSession();
        break;
      case 'showStats':
        latest.showStats();
        break;
      case 'hideStats':
        latest.hideStats();
        break;
      default:
        console.error('op desconocida: ' + op.op);
        process.exit(1);
    }
    settle();
  } catch (e) {
    threw = (e && e.name) || 'Error';
    // Tras el lanzamiento la cáscara real quedaría rota; el
    // dorado registra la foto de los slots tal cual quedó
    // (un render más, sin efectos) y el escenario termina.
    try { render(); } catch { /* ni el render sale: queda el último */ }
  }
  const events = {
    'zen-session-state': eventCounts['zen-session-state'] || 0,
    'subapp-sync': eventCounts['subapp-sync'] || 0,
    'zen-sync': eventCounts['zen-sync'] || 0,
    'zen-badge-unlocked': eventCounts['zen-badge-unlocked'] || 0,
    'zen-store-update': eventCounts['zen-store-update'] || 0,
  };
  return {
    ...op,
    result: threw !== null ? { threw } : snapshot(),
    cues: cueLog.map((c) => [...c]),
    events,
    writes: currentMock.log.map((w) => [...w]),
  };
}
const out = spec.scenarios.map((sc) => {
  const mock = new StoreMock(sc.faults || {});
  for (const [k, v] of sc.seed || []) mock.map.set(k, v);
  currentMock = mock;
  globalThis.localStorage = mock;
  storageMod.__resetStorageBackend();
  // Calentamiento: absorbe la sonda '__zen_probe__' de la
  // fachada, como en el modo store, y limpia el registro.
  storageMod.storageGetItem('__zen_warmup__');
  mock.log = [];
  resetHook();
  const mountOp = { op: 'mount', perf: sc.perf || 0, now: sc.now !== undefined ? sc.now : 0 };
  const ops = [mountOp, ...(sc.ops || [])].map((op) => runOp(op));
  return {
    name: sc.name,
    ...(sc.faults ? { faults: sc.faults } : {}),
    // El bloque de desviación declarado en el caso viaja
    // copiado al dorado, como en modulehistory.
    ...(sc.deviation ? { deviation: sc.deviation } : {}),
    seed: sc.seed || [],
    ops,
    final: [...mock.map.entries()],
  };
});
process.stdout.write(JSON.stringify(out));
`;
  const emittedSession = transpileToCjs(path.join(ORACLE, spec.source), spec);
  const storageEmitted = path.join(
    path.dirname(emittedSession),
    '..',
    '..',
    'platform',
    'storage.js',
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-bs-'));
  const runnerPath = path.join(dir, 'bs-runner.cjs');
  fs.writeFileSync(runnerPath, BS_RUNNER_CJS);
  const tz = spec.tz || 'Europe/Madrid';
  const stdout = execFileSync(process.execPath, [runnerPath, emittedSession, storageEmitted, casesPath], {
    env: { ...process.env, TZ: tz },
    stdio: 'pipe',
    maxBuffer: 256 * 1024 * 1024,
  });
  const goldens = {
    fn: spec.fn,
    mode: 'breathingsession',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo breathingsession: TS real del oráculo en composición — useBreathingSession sobre config/history/historyStore/storage/streak/zenStore — en proceso hijo con TZ fijada; la cáscara reducida a un doble de React con slots y efectos por dependencias, dos relojes inyectados por op — performance.now() para los bucles por marcas y Date congelado —, el audio interceptado como registrador de señales y la ventana como contadora de eventos con el listener del guardia capturado; mock registrable con inyección de fallos)',
    tz,
    scenarios: JSON.parse(stdout.toString('utf8')),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  const totalOps = goldens.scenarios.reduce((n, s) => n + s.ops.length, 0);
  console.log(`breathingsession: ${goldens.scenarios.length} escenarios, ${totalOps} operaciones -> ${outPath}`);
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "hydrosession": la máquina de estados de
// useHydroSession (ver la cabecera). El mismo andamiaje que
// breathingsession — doble de React con slots, dos relojes
// inyectados, audio interceptado, mock registrable, ventana
// contadora — con el intervalo en el lugar del rAF y el
// stub de audio devolviendo promesas (triggerHaptic).
// ---------------------------------------------------------------------
if (spec.mode === 'hydrosession') {
  const HS_RUNNER_CJS = `
const fs = require('node:fs');
const Module = require('node:module');
// El mock registrable del modo store, espejado: setItem
// coacciona con String() y su fallo es QuotaExceededError;
// fallos por clave en get/set/remove y el de set de un solo
// intento; el registro anota solo las escrituras EFECTIVAS.
class StoreMock {
  constructor(faults) {
    this.map = new Map();
    this.log = [];
    this.failGet = new Set((faults && faults.get) || []);
    this.failSet = new Set((faults && faults.set) || []);
    this.failRemove = new Set((faults && faults.remove) || []);
    this.failSetOnce = new Set((faults && faults.setOnce) || []);
  }
  getItem(k) {
    if (this.failGet.has(k)) throw new Error('fallo de lectura inyectado');
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    if (this.failSetOnce.has(k)) {
      this.failSetOnce.delete(k);
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    if (this.failSet.has(k)) {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(String(k), String(v));
    this.log.push(['set', String(k), String(v)]);
  }
  removeItem(k) {
    if (this.failRemove.has(k)) throw new Error('fallo de borrado inyectado');
    this.map.delete(k);
    this.log.push(['remove', k]);
  }
  clear() { this.map.clear(); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}
// Se instala ANTES de cargar los módulos: el storage.ts del
// oráculo migra claves al importarse y construye su backend
// contra el localStorage presente.
let currentMock = new StoreMock({});
globalThis.localStorage = currentMock;
// --- La frontera de audio: las DECISIONES de señal son
// salidas de la máquina; su renderización, cáscara. El
// módulo real se intercepta y cada llamada queda registrada
// con sus argumentos. El stub devuelve una promesa resuelta
// porque vibrate() del hook hace triggerHaptic(...).catch():
// sin promesa, el propio doble rompería el hook.
let cueLog = [];
const audioStub = new Proxy({}, {
  get: (t, prop) => {
    if (typeof prop !== 'string') return undefined;
    return (...args) => { cueLog.push([prop, ...args]); return Promise.resolve(); };
  },
});
// --- El doble de React: slots de hook con la semántica que
// la máquina observa (setters con bail-out Object.is,
// identidad de useCallback por dependencias, efectos con
// limpieza y re-ejecución por dependencias). El cuerpo del
// hook REAL se re-ejecuta en cada render; las acciones que
// las ops invocan son las del último render, como en la UI.
let slots = [];
let hookIndex = 0;
let latest = null;
let renderDirty = false;
const depsEqual = (a, b) =>
  Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
  a.every((v, i) => Object.is(v, b[i]));
const fakeReact = {
  useState: (init) => {
    const idx = hookIndex++;
    let slot = slots[idx];
    if (!slot) {
      slot = { kind: 'state', value: typeof init === 'function' ? init() : init };
      slots[idx] = slot;
    }
    const set = (v) => {
      const nv = typeof v === 'function' ? v(slot.value) : v;
      if (!Object.is(nv, slot.value)) {
        slot.value = nv;
        renderDirty = true;
      }
    };
    return [slot.value, set];
  },
  useRef: (init) => {
    const idx = hookIndex++;
    let slot = slots[idx];
    if (!slot) {
      slot = { kind: 'ref', current: init };
      slots[idx] = slot;
    }
    return slot;
  },
  useCallback: (fn, deps) => {
    const idx = hookIndex++;
    let slot = slots[idx];
    if (!slot || !depsEqual(slot.deps, deps)) {
      slot = { kind: 'callback', deps, fn };
      slots[idx] = slot;
    }
    return slot.fn;
  },
  useEffect: (fn, deps) => {
    const idx = hookIndex++;
    let slot = slots[idx];
    if (!slot) {
      slot = { kind: 'effect', deps: undefined, cleanup: null, nextFn: null, nextDeps: undefined };
      slots[idx] = slot;
    }
    slot.nextFn = fn;
    slot.nextDeps = deps;
  },
};
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'react') return fakeReact;
  if (request.endsWith('zenAudioService')) return audioStub;
  return origLoad.call(this, request, parent, isMain);
};
const mod = require(process.argv[2]);
const storageMod = require(process.argv[3]);
const spec = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
if (typeof mod.useHydroSession !== 'function') {
  console.error('falta useHydroSession (¿cambió el oráculo?)');
  process.exit(1);
}
// Los dos relojes: Date congelado (el "now" de la op) y
// performance.now() (el "perf" de la op, el monotónico del
// que el bucle deriva todo por marcas).
const RealDate = Date;
let frozenMs = 0;
class FrozenDate extends RealDate {
  constructor(...args) { super(...(args.length ? args : [frozenMs])); }
  static now() { return frozenMs; }
}
globalThis.Date = FrozenDate;
let perfNow = 0;
globalThis.performance = { now: () => perfNow };
// El intervalo controlado: el hook arma UNO vía
// window.setInterval y lo desarma con el clearInterval
// global; la op "tick" dispara el callback registrado, una
// vez, a la marca de la op — el cuerpo deriva de marcas,
// así que la cadencia real de 200 ms no es observable —.
let intervalCb = null;
const fakeSetInterval = (cb, _ms) => { intervalCb = cb; return 1; };
const fakeClearInterval = (_id) => { intervalCb = null; };
globalThis.setInterval = fakeSetInterval;
globalThis.clearInterval = fakeClearInterval;
// La ventana: despachos contados por nombre, el intervalo y
// el listener del guardia capturado para la op "guard".
let eventCounts = {};
let listeners = {};
globalThis.CustomEvent = class {
  constructor(type, opts) { this.type = type; this.detail = opts && opts.detail; }
};
globalThis.window = {
  dispatchEvent: (e) => {
    if (e && e.type) eventCounts[e.type] = (eventCounts[e.type] || 0) + 1;
    return true;
  },
  addEventListener: (type, fn) => { listeners[type] = fn; },
  removeEventListener: (type) => { delete listeners[type]; },
  setInterval: fakeSetInterval,
  clearInterval: fakeClearInterval,
};
function render() {
  hookIndex = 0;
  latest = mod.useHydroSession();
}
function flushEffects() {
  for (const slot of slots) {
    if (!slot || slot.kind !== 'effect') continue;
    if (slot.deps === undefined || !depsEqual(slot.deps, slot.nextDeps)) {
      if (slot.cleanup) {
        const c = slot.cleanup;
        slot.cleanup = null;
        c();
      }
      slot.deps = slot.nextDeps;
      const cl = slot.nextFn();
      slot.cleanup = typeof cl === 'function' ? cl : null;
    }
  }
}
// Asentar: render + efectos hasta que ningún setter mueva
// nada, como el ciclo de commits de React.
function settle() {
  let guard = 0;
  do {
    renderDirty = false;
    render();
    flushEffects();
    guard += 1;
    if (guard > 100) {
      console.error('el settle no converge');
      process.exit(1);
    }
  } while (renderDirty);
}
function resetHook() {
  slots = [];
  latest = null;
  renderDirty = false;
  intervalCb = null;
  listeners = {};
}
// La foto del estado devuelto: los campos del return del
// hook, en su orden, con la config en forma plana (el paso
// por JSON deja caer los undefined, como el stringify que
// la UI acabaría viendo; un timeLeft NaN sale null).
function snapshot() {
  const r = latest;
  return JSON.parse(JSON.stringify({
    config: r.config,
    phase: r.phase,
    currentRound: r.currentRound,
    timeLeft: r.timeLeft,
    isPlaying: r.isPlaying,
    roundResults: r.roundResults,
    savedSessionId: r.savedSessionId,
  }));
}
function runOp(op) {
  if (op.now !== undefined) frozenMs = op.now;
  if (op.perf !== undefined) perfNow = op.perf;
  currentMock.log = [];
  eventCounts = {};
  cueLog = [];
  let threw = null;
  try {
    switch (op.op) {
      case 'mount':
        break;
      case 'start':
        latest.start();
        break;
      case 'tick': {
        const cb = intervalCb;
        if (cb) cb();
        break;
      }
      case 'togglePlaying':
        latest.togglePlaying();
        break;
      case 'guard': {
        const fn = listeners['zen-pause-session'];
        if (!fn) {
          console.error('la op guard llegó sin listener del guardia registrado');
          process.exit(1);
        }
        fn(new CustomEvent('zen-pause-session', {
          detail: op.exit ? { exit: true } : { pause: !!op.pause },
        }));
        break;
      }
      case 'skip':
        latest.skipPhase();
        break;
      case 'finishEarly':
        latest.finishEarly();
        break;
      case 'stop':
        latest.stopSession();
        break;
      case 'reset':
        latest.resetSession();
        break;
      case 'showStats':
        latest.showStats();
        break;
      case 'hideStats':
        latest.hideStats();
        break;
      default:
        console.error('op desconocida: ' + op.op);
        process.exit(1);
    }
    settle();
  } catch (e) {
    threw = (e && e.name) || 'Error';
    // Tras el lanzamiento la cáscara real quedaría rota; el
    // dorado registra la foto de los slots tal cual quedó
    // (un render más, sin efectos) y el escenario termina.
    try { render(); } catch { /* ni el render sale: queda el último */ }
  }
  const events = {
    'zen-session-state': eventCounts['zen-session-state'] || 0,
    'subapp-sync': eventCounts['subapp-sync'] || 0,
    'zen-sync': eventCounts['zen-sync'] || 0,
    'zen-badge-unlocked': eventCounts['zen-badge-unlocked'] || 0,
    'zen-store-update': eventCounts['zen-store-update'] || 0,
  };
  return {
    ...op,
    result: threw !== null ? { threw } : snapshot(),
    cues: cueLog.map((c) => [...c]),
    events,
    writes: currentMock.log.map((w) => [...w]),
  };
}
const out = spec.scenarios.map((sc) => {
  const mock = new StoreMock(sc.faults || {});
  for (const [k, v] of sc.seed || []) mock.map.set(k, v);
  currentMock = mock;
  globalThis.localStorage = mock;
  storageMod.__resetStorageBackend();
  // Calentamiento: absorbe la sonda '__zen_probe__' de la
  // fachada, como en el modo store, y limpia el registro.
  storageMod.storageGetItem('__zen_warmup__');
  mock.log = [];
  resetHook();
  const mountOp = { op: 'mount', perf: sc.perf || 0, now: sc.now !== undefined ? sc.now : 0 };
  const ops = [mountOp, ...(sc.ops || [])].map((op) => runOp(op));
  return {
    name: sc.name,
    ...(sc.faults ? { faults: sc.faults } : {}),
    // El bloque de desviación declarado en el caso viaja
    // copiado al dorado, como en modulehistory.
    ...(sc.deviation ? { deviation: sc.deviation } : {}),
    seed: sc.seed || [],
    ops,
    final: [...mock.map.entries()],
  };
});
process.stdout.write(JSON.stringify(out));
`;
  const emittedSession = transpileToCjs(path.join(ORACLE, spec.source), spec);
  const storageEmitted = path.join(
    path.dirname(emittedSession),
    '..',
    '..',
    'platform',
    'storage.js',
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-hs-'));
  const runnerPath = path.join(dir, 'hs-runner.cjs');
  fs.writeFileSync(runnerPath, HS_RUNNER_CJS);
  const tz = spec.tz || 'Europe/Madrid';
  const stdout = execFileSync(process.execPath, [runnerPath, emittedSession, storageEmitted, casesPath], {
    env: { ...process.env, TZ: tz },
    stdio: 'pipe',
    maxBuffer: 256 * 1024 * 1024,
  });
  const goldens = {
    fn: spec.fn,
    mode: 'hydrosession',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo hydrosession: TS real del oráculo en composición — useHydroSession sobre config/history/historyStore/storage/streak/translations — en proceso hijo con TZ fijada; la cáscara reducida a un doble de React con slots y efectos por dependencias, dos relojes inyectados por op — performance.now() para el bucle por marcas y Date congelado —, el intervalo reducido a disparos de la op tick, el audio interceptado como registrador de señales con promesas y la ventana como contadora de eventos con el listener del guardia capturado; mock registrable con inyección de fallos)',
    tz,
    scenarios: JSON.parse(stdout.toString('utf8')),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  const totalOps = goldens.scenarios.reduce((n, s) => n + s.ops.length, 0);
  console.log(`hydrosession: ${goldens.scenarios.length} escenarios, ${totalOps} operaciones -> ${outPath}`);
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "challengesession": el motor de sesión del reto
// dentro de ChallengesScreen.tsx (ver la cabecera). El
// andamiaje de los modos de sesión — doble de React con
// slots, dos relojes inyectados, mock registrable — con el
// árbol JSX materializado por un stub de jsx-runtime y las
// ops disparando los onClick reales del árbol.
// ---------------------------------------------------------------------
if (spec.mode === 'challengesession') {
  const CS_RUNNER_CJS = `
const fs = require('node:fs');
const Module = require('node:module');
// El mock registrable de los modos de sesión, espejado.
class StoreMock {
  constructor(faults) {
    this.map = new Map();
    this.log = [];
    this.failGet = new Set((faults && faults.get) || []);
    this.failSet = new Set((faults && faults.set) || []);
    this.failRemove = new Set((faults && faults.remove) || []);
    this.failSetOnce = new Set((faults && faults.setOnce) || []);
  }
  getItem(k) {
    if (this.failGet.has(k)) throw new Error('fallo de lectura inyectado');
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    if (this.failSetOnce.has(k)) {
      this.failSetOnce.delete(k);
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    if (this.failSet.has(k)) {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(String(k), String(v));
    this.log.push(['set', String(k), String(v)]);
  }
  removeItem(k) {
    if (this.failRemove.has(k)) throw new Error('fallo de borrado inyectado');
    this.map.delete(k);
    this.log.push(['remove', k]);
  }
  clear() { this.map.clear(); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}
let currentMock = new StoreMock({});
globalThis.localStorage = currentMock;
// --- Las fronteras de señal: audio y servicio nativo
// comparten UN registro ordenado (las decisiones del motor
// son salida; su renderización, cáscara).
let cueLog = [];
const cueStub = new Proxy({}, {
  get: (t, prop) => {
    if (typeof prop !== 'string') return undefined;
    return (...args) => { cueLog.push([prop, ...args]); };
  },
});
// --- Los componentes de UI: identidades estables que el
// stub de jsx-runtime coloca en el árbol sin invocarlos.
function StubBadge() { return null; }
function StubButton() { return null; }
function StubCard() { return null; }
function StubCardContent() { return null; }
function StubProgress() { return null; }
function StubSphere() { return null; }
function StubExitModal() { return null; }
function StubHex() { return null; }
const lucideCache = {};
const lucideStub = new Proxy({}, {
  get: (t, prop) => {
    if (typeof prop !== 'string') return undefined;
    if (!lucideCache[prop]) lucideCache[prop] = function LucideIcon() { return null; };
    return lucideCache[prop];
  },
});
const jsxStub = {
  jsx: (type, props) => ({ __el: true, type, props: props || {} }),
  jsxs: (type, props) => ({ __el: true, type, props: props || {} }),
  Fragment: 'zen-fragment',
};
// --- El doble de React (el de los modos de sesión).
let slots = [];
let hookIndex = 0;
let viewTree = null;
let renderDirty = false;
const depsEqual = (a, b) =>
  Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
  a.every((v, i) => Object.is(v, b[i]));
const fakeReact = {
  useState: (init) => {
    const idx = hookIndex++;
    let slot = slots[idx];
    if (!slot) {
      slot = { kind: 'state', value: typeof init === 'function' ? init() : init };
      slots[idx] = slot;
    }
    const set = (v) => {
      const nv = typeof v === 'function' ? v(slot.value) : v;
      if (!Object.is(nv, slot.value)) {
        slot.value = nv;
        renderDirty = true;
      }
    };
    return [slot.value, set];
  },
  useRef: (init) => {
    const idx = hookIndex++;
    let slot = slots[idx];
    if (!slot) {
      slot = { kind: 'ref', current: init };
      slots[idx] = slot;
    }
    return slot;
  },
  useCallback: (fn, deps) => {
    const idx = hookIndex++;
    let slot = slots[idx];
    if (!slot || !depsEqual(slot.deps, deps)) {
      slot = { kind: 'callback', deps, fn };
      slots[idx] = slot;
    }
    return slot.fn;
  },
  useEffect: (fn, deps) => {
    const idx = hookIndex++;
    let slot = slots[idx];
    if (!slot) {
      slot = { kind: 'effect', deps: undefined, cleanup: null, nextFn: null, nextDeps: undefined };
      slots[idx] = slot;
    }
    slot.nextFn = fn;
    slot.nextDeps = deps;
  },
};
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'react') return fakeReact;
  if (request === 'react/jsx-runtime') return jsxStub;
  if (request === 'lucide-react') return lucideStub;
  if (request.endsWith('services/zenAudioService')) return cueStub;
  if (request.endsWith('services/nativeService')) return cueStub;
  if (request.endsWith('/ui/badge')) return { Badge: StubBadge };
  if (request.endsWith('/ui/button')) return { Button: StubButton };
  if (request.endsWith('/ui/card')) return { Card: StubCard, CardContent: StubCardContent };
  if (request.endsWith('/ui/progress')) return { Progress: StubProgress };
  if (request.endsWith('/BreathingSphere')) return { BreathingSphere: StubSphere };
  if (request.endsWith('/ExitConfirmModal')) return { ExitConfirmModal: StubExitModal };
  if (request.endsWith('/HexagonEmblem')) return { HexagonEmblem: StubHex };
  return origLoad.call(this, request, parent, isMain);
};
const mod = require(process.argv[2]);
const storageMod = require(process.argv[3]);
const spec = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
if (typeof mod.ChallengesScreen !== 'function') {
  console.error('falta ChallengesScreen (¿cambió el oráculo?)');
  process.exit(1);
}
// Los dos relojes inyectados por op.
const RealDate = Date;
let frozenMs = 0;
class FrozenDate extends RealDate {
  constructor(...args) { super(...(args.length ? args : [frozenMs])); }
  static now() { return frozenMs; }
}
globalThis.Date = FrozenDate;
let perfNow = 0;
globalThis.performance = { now: () => perfNow };
let rafSeq = 1;
let rafPending = new Map();
globalThis.requestAnimationFrame = (cb) => {
  const id = rafSeq++;
  rafPending.set(id, cb);
  return id;
};
globalThis.cancelAnimationFrame = (id) => { rafPending.delete(id); };
// La ventana: despachos contados, listeners capturados y
// el confirm que la op de reset inyecta.
let eventCounts = {};
let listeners = {};
let confirmResult = true;
globalThis.CustomEvent = class {
  constructor(type, opts) { this.type = type; this.detail = opts && opts.detail; }
};
globalThis.window = {
  dispatchEvent: (e) => {
    if (e && e.type) eventCounts[e.type] = (eventCounts[e.type] || 0) + 1;
    return true;
  },
  addEventListener: (type, fn) => { listeners[type] = fn; },
  removeEventListener: (type) => { delete listeners[type]; },
  confirm: () => confirmResult,
};
function render() {
  hookIndex = 0;
  viewTree = mod.ChallengesScreen({ langDict: {} });
}
function flushEffects() {
  for (const slot of slots) {
    if (!slot || slot.kind !== 'effect') continue;
    if (slot.deps === undefined || !depsEqual(slot.deps, slot.nextDeps)) {
      if (slot.cleanup) {
        const c = slot.cleanup;
        slot.cleanup = null;
        c();
      }
      slot.deps = slot.nextDeps;
      const cl = slot.nextFn();
      slot.cleanup = typeof cl === 'function' ? cl : null;
    }
  }
}
function settle() {
  let guard = 0;
  do {
    renderDirty = false;
    render();
    flushEffects();
    guard += 1;
    if (guard > 100) {
      console.error('el settle no converge');
      process.exit(1);
    }
  } while (renderDirty);
}
function resetHook() {
  slots = [];
  viewTree = null;
  renderDirty = false;
  rafPending = new Map();
  listeners = {};
}
// --- El árbol: búsqueda de controles por su firma en el
// render (los manejadores son los del fuente).
function* walk(node) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const n of node) yield* walk(n);
    return;
  }
  if (node.__el) {
    yield node;
    yield* walk(node.props && node.props.children);
  }
}
function hasExactText(node, t) {
  if (node === t) return true;
  if (Array.isArray(node)) return node.some((n) => hasExactText(n, t));
  if (node && node.__el) return hasExactText(node.props && node.props.children, t);
  return false;
}
function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node.__el) return textOf(node.props && node.props.children);
  return '';
}
// La celda de un día en la rejilla: un button cuyo hijo
// span trae el texto "D<n>" (el JSX lo parte en "D" y el
// número: se compara el texto concatenado del span).
function isDayCell(el, day) {
  if (el.type !== 'button') return false;
  const kids = Array.isArray(el.props.children) ? el.props.children : [el.props.children];
  return kids.some((k) => k && k.__el && textOf(k) === 'D' + day);
}
function findEl(pred, what) {
  for (const el of walk(viewTree)) if (pred(el)) return el;
  console.error('no se encontró el control: ' + what);
  process.exit(1);
}
// La foto: los slots del doble en el orden de declaración
// del componente — estados 0..9 (storeData, selectedDay,
// pendingSafetyDay, isSessionActive, isPlaying,
// sessionStage, prepCountdown, timeLeft, isPacingActive,
// showExitConfirm) y refs 12..18 (stage, segmentStart,
// prepAccumMs, coldAccumMs, lastMilestoneSec, lastPrepSec,
// lastCountdownSec) — más lo derivado del render.
function snapshot() {
  const storeData = slots[0].value;
  const days = storeData.challengeDays;
  const currentDay = days.find((d) => d.day === slots[1].value) || days[0];
  return JSON.parse(JSON.stringify({
    selectedDay: slots[1].value,
    pendingSafetyDay: slots[2].value ? slots[2].value.day : null,
    isSessionActive: slots[3].value,
    isPlaying: slots[4].value,
    sessionStage: slots[5].value,
    stageRef: slots[12].current,
    prepCountdown: slots[6].value,
    timeLeft: slots[7].value,
    isPacingActive: slots[8].value,
    showExitConfirm: slots[9].value,
    segmentStart: slots[13].current,
    prepAccumMs: slots[14].current,
    coldAccumMs: slots[15].current,
    lastMilestoneSec: slots[16].current,
    lastPrepSec: slots[17].current,
    lastCountdownSec: slots[18].current,
    currentDay,
    completedCount: days.filter((d) => d.completed).length,
    challengeDays: days,
  }));
}
function runOp(op) {
  if (op.now !== undefined) frozenMs = op.now;
  if (op.perf !== undefined) perfNow = op.perf;
  currentMock.log = [];
  eventCounts = {};
  cueLog = [];
  let threw = null;
  try {
    switch (op.op) {
      case 'mount':
        break;
      case 'selectDay':
        findEl((el) => isDayCell(el, op.day), 'celda del día ' + op.day).props.onClick();
        break;
      case 'pressStart':
        findEl(
          (el) => el.type === StubButton && el.props.size === 'lg-pill-bold',
          'botón Continuar del héroe',
        ).props.onClick();
        break;
      case 'ackSafety':
        findEl(
          (el) => el.type === StubButton && el.props.size === 'pill-bold',
          'botón Entendido del aviso de seguridad',
        ).props.onClick();
        break;
      case 'cancelSafety':
        findEl(
          (el) => el.type === StubButton && el.props.variant === 'outline',
          'botón Continuar del aviso de seguridad',
        ).props.onClick();
        break;
      case 'frame': {
        const cbs = [...rafPending.values()];
        rafPending.clear();
        for (const cb of cbs) cb();
        break;
      }
      case 'togglePlayPause':
        findEl((el) => el.type === StubSphere, 'la esfera (play/pausa)').props.onClick();
        break;
      case 'skipPrep':
        findEl(
          (el) => el.type === 'button' && hasExactText(el, 'Entrar ya'),
          'botón Entrar ya',
        ).props.onClick();
        break;
      case 'togglePacing':
        findEl(
          (el) => el.type === 'button' &&
            el.props.title === 'Ritmo 4s/6s activo para calmar el reflejo de jadeo',
          'interruptor de ritmo 4s/6s',
        ).props.onClick();
        break;
      case 'requestExit':
        findEl(
          (el) => el.type === 'button' && el.props.title === '¿Salir de la sesión activa?',
          'botón ✕ de salida guardada',
        ).props.onClick();
        break;
      case 'confirmExit':
        findEl((el) => el.type === StubExitModal, 'modal de salida').props.onConfirm();
        break;
      case 'cancelExit':
        findEl((el) => el.type === StubExitModal, 'modal de salida').props.onCancel();
        break;
      case 'guard': {
        const fn = listeners['zen-pause-session'];
        if (!fn) {
          console.error('la op guard llegó sin listener del guardia registrado');
          process.exit(1);
        }
        fn(new CustomEvent('zen-pause-session', {
          detail: op.exit ? { exit: true } : { pause: true },
        }));
        break;
      }
      case 'resetChallenge': {
        confirmResult = op.confirm !== false;
        findEl(
          (el) => el.type === 'button' && hasExactText(el, 'Reiniciar Reto al Día 1'),
          'botón de reinicio del reto',
        ).props.onClick();
        break;
      }
      default:
        console.error('op desconocida: ' + op.op);
        process.exit(1);
    }
    settle();
  } catch (e) {
    threw = (e && e.name) || 'Error';
    try { render(); } catch { /* ni el render sale: queda el último */ }
  }
  const events = {
    'zen-session-state': eventCounts['zen-session-state'] || 0,
    'zen-session-active': eventCounts['zen-session-active'] || 0,
    'subapp-sync': eventCounts['subapp-sync'] || 0,
    'zen-sync': eventCounts['zen-sync'] || 0,
    'zen-badge-unlocked': eventCounts['zen-badge-unlocked'] || 0,
    'zen-store-update': eventCounts['zen-store-update'] || 0,
  };
  return {
    ...op,
    result: threw !== null ? { threw } : snapshot(),
    cues: cueLog.map((c) => [...c]),
    events,
    writes: currentMock.log.map((w) => [...w]),
  };
}
const out = spec.scenarios.map((sc) => {
  const mock = new StoreMock(sc.faults || {});
  for (const [k, v] of sc.seed || []) mock.map.set(k, v);
  currentMock = mock;
  globalThis.localStorage = mock;
  storageMod.__resetStorageBackend();
  storageMod.storageGetItem('__zen_warmup__');
  mock.log = [];
  resetHook();
  const mountOp = { op: 'mount', perf: sc.perf || 0, now: sc.now !== undefined ? sc.now : 0 };
  const ops = [mountOp, ...(sc.ops || [])].map((op) => runOp(op));
  return {
    name: sc.name,
    ...(sc.faults ? { faults: sc.faults } : {}),
    ...(sc.deviation ? { deviation: sc.deviation } : {}),
    seed: sc.seed || [],
    ops,
    final: [...mock.map.entries()],
  };
});
process.stdout.write(JSON.stringify(out));
`;
  const emittedScreen = transpileToCjs(path.join(ORACLE, spec.source), spec);
  const storageEmitted = path.join(path.dirname(emittedScreen), '..', 'platform', 'storage.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-cs-'));
  const runnerPath = path.join(dir, 'cs-runner.cjs');
  fs.writeFileSync(runnerPath, CS_RUNNER_CJS);
  const tz = spec.tz || 'Europe/Madrid';
  const stdout = execFileSync(process.execPath, [runnerPath, emittedScreen, storageEmitted, casesPath], {
    env: { ...process.env, TZ: tz },
    stdio: 'pipe',
    maxBuffer: 256 * 1024 * 1024,
  });
  const goldens = {
    fn: spec.fn,
    mode: 'challengesession',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo challengesession: TSX real del oráculo en composición — ChallengesScreen sobre zenStore/storage — en proceso hijo con TZ fijada; la cáscara reducida a un doble de React con slots y efectos por dependencias, el árbol JSX materializado por un stub de jsx-runtime con los componentes de UI sustituidos por identidades, dos relojes inyectados por op — performance.now() para el motor por marcas y Date congelado —, el audio y el servicio nativo interceptados como un solo registro de señales, la ventana como contadora de eventos con el listener del guardia capturado y el confirm inyectado; mock registrable con inyección de fallos)',
    tz,
    scenarios: JSON.parse(stdout.toString('utf8')),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  const totalOps = goldens.scenarios.reduce((n, s) => n + s.ops.length, 0);
  console.log(`challengesession: ${goldens.scenarios.length} escenarios, ${totalOps} operaciones -> ${outPath}`);
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "sessionguard" (pieza S-05): el guardia de sesión
// — la política de src/App.tsx (slots por app del bus
// 'zen-session-state', interceptación de la navegación,
// modal de salida con pestaña pendiente, botón atrás) y
// su segundo emisor (el ✕ de BreathingSessionHeader) —
// en composición REAL con los tres motores: el runner
// monta CUATRO raíces sobre UN bus de ventana síncrono
// de verdad (dispatchEvent ejecuta a los listeners en
// orden de registro, como el DOM): la BreathingApp real
// (con la cabecera real invocada dentro de su raíz: es
// quien expone la sesión y el segundo modal), la
// HydroApp real, la ChallengesScreen real (la maquinaria
// del modo challengesession) y la App real, con los
// hijos de cáscara (Dashboard, barras, pantallas de
// módulo, modales) reducidos a identidades cuyos props
// son los manejadores reales del shell. El montaje sigue
// el orden de efectos de React (hijos antes que el
// padre): los motores se asientan antes que la App, así
// que sus publicaciones iniciales se pierden antes de
// que el shell registre su listener, como en el
// oráculo. Las fotos: el guardia se lee de los slots de
// la App (pendingTabRef 6, sessionStatesRef 11,
// immersive 13 — con chequeos de cordura que fallan en
// voz alta si el oráculo mueve sus hooks) y de los props
// del árbol (activeTab en BottomNav, isOpen en el
// modal); respiración, de la sesión que la cabecera
// recibe; hidro, de los slots 0..6 de su raíz (la
// HydroApp no expone la sesión en idle/stats); el reto,
// de sus slots como en su modo. Por op se registra: las
// cuatro fotos, los details 'zen-pause-session' en
// orden, los efectos de cáscara en orden real
// ({tabChange} y {keepAwake} en un solo registro), los
// conteos de despacho de 'zen-session-state' y
// 'zen-session-active', y las escrituras FILTRADAS de
// las claves de la cáscara de tema/zoom/config que los
// efectos ajenos al guardia escriben al montar
// (zen_zoom, zen_theme, zen_language,
// bubbleBreathingConfig, hydrocicleConfig): la frontera
// declarada de la pieza. El estado final se filtra
// igual. Las señales de audio no se afirman aquí (son
// de S-01/S-02/S-03; la composición afirma el bus).
// ---------------------------------------------------------------------
if (spec.mode === 'sessionguard') {
  const SG_RUNNER_CJS = `
const fs = require('node:fs');
const Module = require('node:module');
// El mock registrable de los modos de sesión, espejado.
class StoreMock {
  constructor(faults) {
    this.map = new Map();
    this.log = [];
    this.failGet = new Set((faults && faults.get) || []);
    this.failSet = new Set((faults && faults.set) || []);
    this.failRemove = new Set((faults && faults.remove) || []);
    this.failSetOnce = new Set((faults && faults.setOnce) || []);
  }
  getItem(k) {
    if (this.failGet.has(k)) throw new Error('fallo de lectura inyectado');
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    if (this.failSetOnce.has(k)) {
      this.failSetOnce.delete(k);
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    if (this.failSet.has(k)) {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(String(k), String(v));
    this.log.push(['set', String(k), String(v)]);
  }
  removeItem(k) {
    if (this.failRemove.has(k)) throw new Error('fallo de borrado inyectado');
    this.map.delete(k);
    this.log.push(['remove', k]);
  }
  clear() { this.map.clear(); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}
let currentMock = new StoreMock({});
globalThis.localStorage = currentMock;
// --- Los efectos de cáscara en UN registro ordenado:
// {tabChange} lo empuja el bus al despachar
// 'zen-tab-change' y {keepAwake} el stub nativo al ser
// llamado: el orden entre ambos es el real.
let fxLog = [];
let challengeFxLog = [];
let backHandler = null;
// El servicio nativo, separado por importador: el
// keep-awake de la App va al registro de efectos de
// cáscara y el de la ChallengesScreen (su disable al
// salir por el bus) a un registro propio — en Blood
// sale de las señales del motor del reto —. El resto
// de funciones del servicio se tragan.
function makeNativeStub(sinkOf) {
  return new Proxy({}, {
    get: (t, prop) => {
      if (prop === 'enableKeepAwake') return () => { sinkOf().push({ keepAwake: true }); };
      if (prop === 'disableKeepAwake') return () => { sinkOf().push({ keepAwake: false }); };
      if (prop === 'registerBackButtonHandler') {
        return (fn) => {
          backHandler = fn;
          return () => { if (backHandler === fn) backHandler = null; };
        };
      }
      if (typeof prop !== 'string') return undefined;
      return () => {};
    },
  });
}
// El sumidero se lee por binding en cada llamada:
// runOp reasigna fxLog/challengeFxLog por operación y
// el stub tiene que empujar al array VIGENTE, no al
// inicial que capturaría por valor.
const nativeStub = makeNativeStub(() => fxLog);
const challengeNativeStub = makeNativeStub(() => challengeFxLog);
// El audio: tragado (sus decisiones son de los motores,
// ya fijadas en sus piezas; aquí manda el bus).
let audioLog = [];
const audioStub = new Proxy({}, {
  get: (t, prop) => {
    if (typeof prop !== 'string') return undefined;
    // El servicio real es asíncrono: sus consumidores
    // cuelgan .catch de lo devuelto (el vibrate local
    // de hidro, sin ir más lejos).
    return (...args) => { audioLog.push([prop, ...args]); return Promise.resolve(); };
  },
});
globalThis.Audio = class {
  constructor() { this.loop = false; this.src = ''; this.volume = 1; }
  play() { return Promise.resolve(); }
  pause() {}
};
globalThis.document = {
  documentElement: {
    style: { setProperty: () => {}, zoom: '' },
    setAttribute: () => {},
    lang: '',
  },
};
// --- Componentes de cáscara: identidades estables.
function StubBottomNav() { return null; }
function StubRail() { return null; }
function StubDashboard() { return null; }
function StubProgressScreen() { return null; }
function StubChallenge() { return null; }
function StubExitModal() { return null; }
function StubBadge() { return null; }
function StubButton() { return null; }
function StubCard() { return null; }
function StubCardContent() { return null; }
function StubProgress() { return null; }
function StubSphere() { return null; }
function StubHex() { return null; }
function StubScreen() { return null; }
const lucideCache = {};
const lucideStub = new Proxy({}, {
  get: (t, prop) => {
    if (typeof prop !== 'string') return undefined;
    if (!lucideCache[prop]) lucideCache[prop] = function LucideIcon() { return null; };
    return lucideCache[prop];
  },
});
const jsxStub = {
  jsx: (type, props) => ({ __el: true, type, props: props || {} }),
  jsxs: (type, props) => ({ __el: true, type, props: props || {} }),
  Fragment: 'zen-fragment',
};
// --- El doble de React, multirraíz: cada raíz tiene sus
// slots; los setters marcan sucia a SU raíz; el asiento
// recorre las raíces en orden (hijos antes que el
// padre) hasta que ninguna está sucia.
let roots = [];
let cur = null;
let hookIndex = 0;
const depsEqual = (a, b) =>
  Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
  a.every((v, i) => Object.is(v, b[i]));
const fakeReact = {
  useState: (init) => {
    const idx = hookIndex++;
    let slot = cur.slots[idx];
    if (!slot) {
      slot = { kind: 'state', value: typeof init === 'function' ? init() : init, root: cur };
      cur.slots[idx] = slot;
    }
    const set = (v) => {
      const nv = typeof v === 'function' ? v(slot.value) : v;
      if (!Object.is(nv, slot.value)) {
        slot.value = nv;
        slot.root.dirty = true;
      }
    };
    return [slot.value, set];
  },
  useRef: (init) => {
    const idx = hookIndex++;
    let slot = cur.slots[idx];
    if (!slot) {
      slot = { kind: 'ref', current: init, root: cur };
      cur.slots[idx] = slot;
    }
    return slot;
  },
  useCallback: (fn, deps) => {
    const idx = hookIndex++;
    let slot = cur.slots[idx];
    if (!slot || !depsEqual(slot.deps, deps)) {
      slot = { kind: 'callback', deps, fn, root: cur };
      cur.slots[idx] = slot;
    }
    return slot.fn;
  },
  useEffect: (fn, deps) => {
    const idx = hookIndex++;
    let slot = cur.slots[idx];
    if (!slot) {
      slot = { kind: 'effect', deps: undefined, cleanup: null, nextFn: null, nextDeps: undefined, root: cur };
      cur.slots[idx] = slot;
    }
    slot.nextFn = fn;
    slot.nextDeps = deps;
  },
  lazy: () => {
    const StubLazy = function StubLazy() { return null; };
    return StubLazy;
  },
  Suspense: 'zen-suspense',
  Fragment: 'zen-fragment',
};
fakeReact.default = fakeReact;
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'react') return fakeReact;
  if (request === 'react/jsx-runtime') return jsxStub;
  if (request === 'lucide-react') return lucideStub;
  if (request.endsWith('.css')) return {};
  if (request.endsWith('services/zenAudioService')) return audioStub;
  if (request.endsWith('services/nativeService')) {
    return parent && parent.filename.endsWith('ChallengesScreen.js') ? challengeNativeStub : nativeStub;
  }
  if (request === './components/ChallengesScreen' && parent && parent.filename.endsWith('App.js')) {
    return { ChallengesScreen: StubChallenge };
  }
  if (request.endsWith('components/BottomNav')) return { BottomNav: StubBottomNav };
  if (request.endsWith('components/NavigationRail')) return { NavigationRail: StubRail };
  if (request.endsWith('components/Dashboard')) return { Dashboard: StubDashboard };
  if (request.endsWith('components/ProgressScreen')) return { ProgressScreen: StubProgressScreen };
  if (request.endsWith('/ExitConfirmModal')) return { ExitConfirmModal: StubExitModal };
  if (request.endsWith('/BreathingSphere')) return { BreathingSphere: StubSphere };
  if (request.endsWith('/HexagonEmblem')) return { HexagonEmblem: StubHex };
  if (request.endsWith('/ui/badge')) return { Badge: StubBadge };
  if (request.endsWith('/ui/button')) return { Button: StubButton };
  if (request.endsWith('/ui/card')) return { Card: StubCard, CardContent: StubCardContent };
  if (request.endsWith('/ui/progress')) return { Progress: StubProgress };
  if (request.endsWith('/BreathingConfigScreen')) return { BreathingConfigScreen: StubScreen };
  if (request.endsWith('/BreathingExerciseScreen')) return { BreathingExerciseScreen: StubScreen };
  if (request.endsWith('/BreathingRecoveryScreen')) return { BreathingRecoveryScreen: StubScreen };
  if (request.endsWith('/BreathingResultsScreen')) return { BreathingResultsScreen: StubScreen };
  if (request.endsWith('/BreathingRetentionScreen')) return { BreathingRetentionScreen: StubScreen };
  if (request.endsWith('/BreathingStatsScreen')) return { BreathingStatsScreen: StubScreen };
  if (request.endsWith('/HydroConfigScreen')) return { HydroConfigScreen: StubScreen };
  if (request.endsWith('/HydroResultsScreen')) return { HydroResultsScreen: StubScreen };
  if (request.endsWith('/HydroShowerScreen')) return { HydroShowerScreen: StubScreen };
  if (request.endsWith('/HydroStatsScreen')) return { HydroStatsScreen: StubScreen };
  return origLoad.call(this, request, parent, isMain);
};
const appMod = require(process.argv[2]);
const breathingAppMod = require(process.argv[3]);
const hydroAppMod = require(process.argv[4]);
const challengeMod = require(process.argv[5]);
const storageMod = require(process.argv[6]);
const spec = JSON.parse(fs.readFileSync(process.argv[7], 'utf8'));
if (typeof appMod.App !== 'function' || typeof breathingAppMod.default !== 'function' ||
    typeof hydroAppMod.default !== 'function' || typeof challengeMod.ChallengesScreen !== 'function') {
  console.error('faltan exportaciones (¿cambió el oráculo?)');
  process.exit(1);
}
// Los dos relojes inyectados por op.
const RealDate = Date;
let frozenMs = 0;
class FrozenDate extends RealDate {
  constructor(...args) { super(...(args.length ? args : [frozenMs])); }
  static now() { return frozenMs; }
}
globalThis.Date = FrozenDate;
let perfNow = 0;
globalThis.performance = { now: () => perfNow };
let rafSeq = 1;
let rafPending = new Map();
globalThis.requestAnimationFrame = (cb) => {
  const id = rafSeq++;
  rafPending.set(id, cb);
  return id;
};
globalThis.cancelAnimationFrame = (id) => { rafPending.delete(id); };
let intervalCb = null;
const fakeSetInterval = (cb) => { intervalCb = cb; return 1; };
const fakeClearInterval = () => { intervalCb = null; };
globalThis.setInterval = fakeSetInterval;
globalThis.clearInterval = fakeClearInterval;
// --- El bus de ventana: síncrono y total, como el DOM.
let listeners = new Map();
let eventCounts = {};
let pauseLog = [];
let confirmResult = true;
globalThis.CustomEvent = class {
  constructor(type, opts) { this.type = type; this.detail = opts && opts.detail; }
};
globalThis.window = {
  dispatchEvent: (e) => {
    if (e && e.type) {
      eventCounts[e.type] = (eventCounts[e.type] || 0) + 1;
      if (e.type === 'zen-pause-session') {
        pauseLog.push(e.detail === undefined ? null : JSON.parse(JSON.stringify(e.detail)));
      }
      if (e.type === 'zen-tab-change') {
        fxLog.push({ tabChange: e.detail && e.detail.tab });
      }
      const fns = listeners.get(e.type) || [];
      for (const fn of [...fns]) fn(e);
    }
    return true;
  },
  addEventListener: (type, fn) => {
    const a = listeners.get(type) || [];
    a.push(fn);
    listeners.set(type, a);
  },
  removeEventListener: (type, fn) => {
    const a = listeners.get(type) || [];
    const i = a.indexOf(fn);
    if (i >= 0) a.splice(i, 1);
  },
  confirm: () => confirmResult,
  setInterval: fakeSetInterval,
  clearInterval: fakeClearInterval,
};
// --- Árboles: búsqueda de controles (la maquinaria de
// los modos de sesión).
function* walk(node) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const n of node) yield* walk(n);
    return;
  }
  if (node.__el) {
    yield node;
    yield* walk(node.props && node.props.children);
  }
}
function hasExactText(node, t) {
  if (node === t) return true;
  if (Array.isArray(node)) return node.some((n) => hasExactText(n, t));
  if (node && node.__el) return hasExactText(node.props && node.props.children, t);
  return false;
}
function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node.__el) return textOf(node.props && node.props.children);
  return '';
}
function isDayCell(el, day) {
  if (el.type !== 'button') return false;
  const kids = Array.isArray(el.props.children) ? el.props.children : [el.props.children];
  return kids.some((k) => k && k.__el && textOf(k) === 'D' + day);
}
function findElIn(tree, pred, what) {
  for (const el of walk(tree)) if (pred(el)) return el;
  console.error('no se encontró el control: ' + what);
  process.exit(1);
}
function findElOpt(tree, pred) {
  for (const el of walk(tree)) if (pred(el)) return el;
  return null;
}
// --- Las raíces. Orden de asiento: los hijos (motores)
// antes que el padre (la App), como los efectos de
// React en el montaje.
function makeRoot(name, render) {
  const r = { name, slots: [], dirty: true, tree: null, render, session: null, headerTree: null };
  roots.push(r);
  return r;
}
function renderRoot(r) {
  cur = r;
  hookIndex = 0;
  r.tree = r.render();
  cur = null;
}
function flushRoot(r) {
  cur = r;
  for (const slot of r.slots) {
    if (!slot || slot.kind !== 'effect') continue;
    if (slot.deps === undefined || !depsEqual(slot.deps, slot.nextDeps)) {
      if (slot.cleanup) {
        const c = slot.cleanup;
        slot.cleanup = null;
        c();
      }
      slot.deps = slot.nextDeps;
      const cl = slot.nextFn();
      slot.cleanup = typeof cl === 'function' ? cl : null;
    }
  }
  cur = null;
}
function settle() {
  let guard = 0;
  let any = true;
  while (any) {
    any = false;
    for (const r of roots) {
      if (r.dirty) {
        r.dirty = false;
        renderRoot(r);
        flushRoot(r);
        any = true;
      }
    }
    guard += 1;
    if (guard > 300) {
      console.error('el settle no converge');
      process.exit(1);
    }
  }
}
let bubbleRoot = null;
let hydroRoot = null;
let challengeRoot = null;
let appRoot = null;
function buildRoots() {
  roots = [];
  bubbleRoot = makeRoot('bubble', () => {
    const tree = breathingAppMod.default({ langDict: {} });
    const headerEl = findElIn(tree, (el) => el.type && el.type.name === 'BreathingSessionHeader', 'la cabecera de respiración');
    bubbleRoot.session = headerEl.props.session;
    bubbleRoot.headerTree = headerEl.type(headerEl.props);
    return tree;
  });
  hydroRoot = makeRoot('hydro', () => hydroAppMod.default({
    langDict: {},
    onExitRequest: () => {
      const el = findElIn(appRoot.tree, (n) => n.type && n.type.name === 'StubLazy' && typeof n.props.onExitRequest === 'function', 'el hueco lazy de hidro en la App');
      el.props.onExitRequest();
    },
  }));
  challengeRoot = makeRoot('challenge', () => challengeMod.ChallengesScreen({ langDict: {} }));
  appRoot = makeRoot('app', () => appMod.App({}));
}
// --- Las fotos.
function bubbleSnap() {
  const r = bubbleRoot.session;
  return JSON.parse(JSON.stringify({
    config: r.config,
    phase: r.phase,
    currentRound: r.currentRound,
    currentBreath: r.currentBreath,
    retentionTime: r.retentionTime,
    isPlaying: r.isPlaying,
    isPaused: r.isPaused,
    breathSubPhase: r.breathSubPhase,
    recoverySubPhase: r.recoverySubPhase,
    roundResults: r.roundResults,
    isNewPb: r.isNewPb,
    recoveryDisplay: r.recoveryDisplay,
    recoveryProgress: r.recoveryProgress,
    sessionDuration: r.sessionDuration,
    savedSessionId: r.savedSessionId,
  }));
}
function hydroSnap() {
  const s = hydroRoot.slots;
  return JSON.parse(JSON.stringify({
    config: s[0].value,
    phase: s[1].value,
    currentRound: s[2].value,
    timeLeft: s[3].value,
    isPlaying: s[4].value,
    roundResults: s[5].value,
    savedSessionId: s[6].value,
  }));
}
function challengeSnap() {
  const slots = challengeRoot.slots;
  const storeData = slots[0].value;
  const days = storeData.challengeDays;
  const currentDay = days.find((d) => d.day === slots[1].value) || days[0];
  return JSON.parse(JSON.stringify({
    selectedDay: slots[1].value,
    pendingSafetyDay: slots[2].value ? slots[2].value.day : null,
    isSessionActive: slots[3].value,
    isPlaying: slots[4].value,
    sessionStage: slots[5].value,
    stageRef: slots[12].current,
    prepCountdown: slots[6].value,
    timeLeft: slots[7].value,
    isPacingActive: slots[8].value,
    showExitConfirm: slots[9].value,
    segmentStart: slots[13].current,
    prepAccumMs: slots[14].current,
    coldAccumMs: slots[15].current,
    lastMilestoneSec: slots[16].current,
    lastPrepSec: slots[17].current,
    lastCountdownSec: slots[18].current,
    currentDay,
    completedCount: days.filter((d) => d.completed).length,
    challengeDays: days,
  }));
}
function guardSnap() {
  const s = appRoot.slots;
  const states = s[11] && s[11].current;
  if (!states || typeof states.bubble !== 'boolean' || typeof states.hydro !== 'boolean' ||
      typeof states.challenge !== 'boolean') {
    console.error('sessionStatesRef no está en el slot 11 de la App (¿cambió el oráculo?)');
    process.exit(1);
  }
  const modalEl = findElIn(appRoot.tree, (el) => el.type === StubExitModal, 'modal de la App');
  const headerModalEl = findElOpt(bubbleRoot.headerTree, (el) => el.type === StubExitModal);
  return JSON.parse(JSON.stringify({
    activeTab: s[1].value,
    bubble: states.bubble,
    hydro: states.hydro,
    challenge: states.challenge,
    immersive: s[13].value,
    showExitModal: modalEl.props.isOpen,
    pendingTab: s[6].current,
    headerModal: headerModalEl ? headerModalEl.props.isOpen : false,
  }));
}
const SHELL_KEYS = new Set(['zen_zoom', 'zen_theme', 'zen_language', 'bubbleBreathingConfig', 'hydrocicleConfig']);
function runOp(op) {
  if (op.now !== undefined) frozenMs = op.now;
  if (op.perf !== undefined) perfNow = op.perf;
  currentMock.log = [];
  eventCounts = {};
  pauseLog = [];
  fxLog = [];
  challengeFxLog = [];
  audioLog = [];
  let threw = null;
  let backResult;
  try {
    switch (op.op) {
      case 'mount':
        break;
      case 'selectTab':
        findElIn(appRoot.tree, (el) => el.type === StubBottomNav, 'BottomNav').props.onSelectTab(op.tab);
        break;
      case 'dashNav':
        findElIn(appRoot.tree, (el) => el.type === StubDashboard, 'Dashboard').props.onNavigate(op.tab);
        break;
      case 'modalConfirm':
        findElIn(appRoot.tree, (el) => el.type === StubExitModal, 'modal de la App').props.onConfirm();
        break;
      case 'modalCancel':
        findElIn(appRoot.tree, (el) => el.type === StubExitModal, 'modal de la App').props.onCancel();
        break;
      case 'back':
        if (!backHandler) {
          console.error('la op back llegó sin manejador registrado');
          process.exit(1);
        }
        backResult = backHandler();
        break;
      case 'headerRequest':
        findElIn(bubbleRoot.headerTree, (el) => el.type === 'button', 'el ✕ de la cabecera').props.onClick();
        break;
      case 'headerConfirm':
        findElIn(bubbleRoot.headerTree, (el) => el.type === StubExitModal, 'modal de la cabecera').props.onConfirm();
        break;
      case 'headerCancel':
        findElIn(bubbleRoot.headerTree, (el) => el.type === StubExitModal, 'modal de la cabecera').props.onCancel();
        break;
      case 'bStart': bubbleRoot.session.start(); break;
      case 'bTogglePause': bubbleRoot.session.togglePause(); break;
      case 'bSkip': bubbleRoot.session.skipToRetention(); break;
      case 'bFinishRetention': bubbleRoot.session.finishRetention(); break;
      case 'bFinishRecovery': bubbleRoot.session.finishRecovery(); break;
      case 'bFinishEarly': bubbleRoot.session.finishEarly(); break;
      case 'bReset': bubbleRoot.session.resetSession(); break;
      case 'bShowStats': bubbleRoot.session.showStats(); break;
      case 'bHideStats': bubbleRoot.session.hideStats(); break;
      case 'frame': {
        const cbs = [...rafPending.values()];
        rafPending.clear();
        for (const cb of cbs) cb();
        break;
      }
      case 'tick': {
        const cb = intervalCb;
        if (cb) cb();
        break;
      }
      case 'hStart':
        findElIn(hydroRoot.tree, (el) => el.type === StubScreen && el.props.onStart, 'la config de hidro').props.onStart();
        break;
      case 'hShowStats':
        findElIn(hydroRoot.tree, (el) => el.type === StubScreen && el.props.onShowStats, 'la config de hidro').props.onShowStats();
        break;
      case 'hTogglePlaying':
        findElIn(hydroRoot.tree, (el) => el.type === StubScreen && el.props.session, 'la ducha de hidro').props.session.togglePlaying();
        break;
      case 'hSkip':
        findElIn(hydroRoot.tree, (el) => el.type === StubScreen && el.props.session, 'la ducha de hidro').props.session.skipPhase();
        break;
      case 'hFinishEarly':
        findElIn(hydroRoot.tree, (el) => el.type === StubScreen && el.props.session, 'la ducha de hidro').props.session.finishEarly();
        break;
      case 'hStop':
        findElIn(hydroRoot.tree, (el) => el.type === StubScreen && el.props.session, 'la ducha de hidro').props.session.stopSession();
        break;
      case 'hReset':
        findElIn(hydroRoot.tree, (el) => el.type === StubScreen && el.props.session, 'la pantalla de hidro con sesión').props.session.resetSession();
        break;
      case 'hExitRequest':
        findElIn(hydroRoot.tree, (el) => el.type === StubScreen && el.props.onExitRequest, 'la ducha de hidro').props.onExitRequest();
        break;
      case 'cSelectDay':
        findElIn(challengeRoot.tree, (el) => isDayCell(el, op.day), 'celda del día ' + op.day).props.onClick();
        break;
      case 'cPressStart':
        findElIn(challengeRoot.tree, (el) => el.type === StubButton && el.props.size === 'lg-pill-bold', 'botón Continuar del héroe').props.onClick();
        break;
      case 'cAckSafety':
        findElIn(challengeRoot.tree, (el) => el.type === StubButton && el.props.size === 'pill-bold', 'botón Entendido del aviso').props.onClick();
        break;
      case 'cCancelSafety':
        findElIn(challengeRoot.tree, (el) => el.type === StubButton && el.props.variant === 'outline', 'botón Continuar del aviso').props.onClick();
        break;
      case 'cTogglePlayPause':
        findElIn(challengeRoot.tree, (el) => el.type === StubSphere, 'la esfera').props.onClick();
        break;
      case 'cSkipPrep':
        findElIn(challengeRoot.tree, (el) => el.type === 'button' && hasExactText(el, 'Entrar ya'), 'botón Entrar ya').props.onClick();
        break;
      case 'cRequestExit':
        findElIn(challengeRoot.tree, (el) => el.type === 'button' && el.props.title === '¿Salir de la sesión activa?', 'botón ✕ del reto').props.onClick();
        break;
      case 'cConfirmExit':
        findElIn(challengeRoot.tree, (el) => el.type === StubExitModal, 'modal del reto').props.onConfirm();
        break;
      case 'cCancelExit':
        findElIn(challengeRoot.tree, (el) => el.type === StubExitModal, 'modal del reto').props.onCancel();
        break;
      case 'cReset': {
        confirmResult = op.confirm !== false;
        findElIn(challengeRoot.tree, (el) => el.type === 'button' && hasExactText(el, 'Reiniciar Reto al Día 1'), 'botón de reinicio del reto').props.onClick();
        break;
      }
      default:
        console.error('op desconocida: ' + op.op);
        process.exit(1);
    }
    settle();
  } catch (e) {
    threw = (e && e.name) || 'Error';
  }
  const result = threw !== null ? { threw } : {
    guard: guardSnap(),
    bubble: bubbleSnap(),
    hydro: hydroSnap(),
    challenge: challengeSnap(),
    ...(op.op === 'back' ? { back: backResult } : {}),
  };
  return {
    ...op,
    result,
    pauseEvents: pauseLog,
    shellFx: fxLog,
    challengeFx: challengeFxLog,
    events: {
      state: eventCounts['zen-session-state'] || 0,
      active: eventCounts['zen-session-active'] || 0,
    },
    writes: currentMock.log.filter((w) => !SHELL_KEYS.has(w[1])).map((w) => [...w]),
  };
}
const out = spec.scenarios.map((sc) => {
  const mock = new StoreMock(sc.faults || {});
  for (const [k, v] of sc.seed || []) mock.map.set(k, v);
  currentMock = mock;
  globalThis.localStorage = mock;
  storageMod.__resetStorageBackend();
  storageMod.storageGetItem('__zen_warmup__');
  mock.log = [];
  listeners = new Map();
  rafPending = new Map();
  intervalCb = null;
  backHandler = null;
  confirmResult = true;
  frozenMs = 0;
  perfNow = 0;
  buildRoots();
  const mountOp = { op: 'mount', perf: sc.perf || 0, now: sc.now !== undefined ? sc.now : 0 };
  const ops = [mountOp, ...(sc.ops || [])].map((op) => runOp(op));
  return {
    name: sc.name,
    ...(sc.faults ? { faults: sc.faults } : {}),
    ...(sc.deviation ? { deviation: sc.deviation } : {}),
    seed: sc.seed || [],
    ops,
    final: [...mock.map.entries()].filter(([k]) => !SHELL_KEYS.has(k)),
  };
});
process.stdout.write(JSON.stringify(out));
`;
  const emittedApp = transpileToCjs(path.join(ORACLE, spec.source), spec);
  const dir0 = path.dirname(emittedApp);
  // Las Apps emiten `import.meta.env` (las URLs de los
  // assets): sin un package.json que lo fije, la
  // detección de sintaxis de Node cargaría esos .js como
  // ESM y el require CommonJS del runner moriría. Se
  // deja el árbol emitido como CommonJS, que es lo que
  // tsc produjo.
  fs.writeFileSync(path.join(dir0, 'package.json'), '{"type":"commonjs"}\n');
  // Y la constante en sí no parsea en CommonJS:
  // `import.meta.env` es la constante de compilación de
  // Vite para las URLs de assets (frontera de audio: el
  // valor solo alimenta la ruta de un .mp3 que la
  // cáscara reproduce). Se sustituye en la SALIDA
  // emitida por su valor de producción — el mismo gesto
  // declarado que el shim del modo storage sobre su
  // salida transpilada; el fuente del oráculo no se
  // toca —.
  for (const rel of fs.readdirSync(dir0, { recursive: true })) {
    if (!rel.endsWith('.js')) continue;
    const p = path.join(dir0, rel);
    const text = fs.readFileSync(p, 'utf8');
    if (text.includes('import.meta.env')) {
      fs.writeFileSync(p, text.split('import.meta.env').join("({ BASE_URL: '/' })"));
    }
  }
  const breathingAppPath = path.join(dir0, 'components', 'breathing', 'BreathingApp.js');
  const hydroAppPath = path.join(dir0, 'components', 'hydro', 'HydroApp.js');
  const challengePath = path.join(dir0, 'components', 'ChallengesScreen.js');
  const storageEmitted = path.join(dir0, 'platform', 'storage.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-sg-'));
  const runnerPath = path.join(dir, 'sg-runner.cjs');
  fs.writeFileSync(runnerPath, SG_RUNNER_CJS);
  const tz = spec.tz || 'Europe/Madrid';
  const stdout = execFileSync(process.execPath, [runnerPath, emittedApp, breathingAppPath, hydroAppPath, challengePath, storageEmitted, casesPath], {
    env: { ...process.env, TZ: tz },
    stdio: 'pipe',
    maxBuffer: 256 * 1024 * 1024,
  });
  const goldens = {
    fn: spec.fn,
    mode: 'sessionguard',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo sessionguard: la App real del oráculo en composición con la BreathingApp, la HydroApp y la ChallengesScreen reales sobre UN bus de ventana síncrono y total, en proceso hijo con TZ fijada; cuatro raíces con un doble de React de slots por raíz y asiento hijos-antes-que-el-padre, los hijos de cáscara reducidos a identidades cuyos props son los manejadores reales, dos relojes inyectados por op, el servicio nativo capturado (keep-awake en el registro de efectos de cáscara y el manejador del botón atrás invocable), las escrituras y el estado final filtrados de las claves de la cáscara de tema/zoom/config; mock registrable con inyección de fallos)',
    tz,
    scenarios: JSON.parse(stdout.toString('utf8')),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  const totalOps = goldens.scenarios.reduce((n, s) => n + s.ops.length, 0);
  console.log(`sessionguard: ${goldens.scenarios.length} escenarios, ${totalOps} operaciones -> ${outPath}`);
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "pushupformat": la expresión m:ss EN LÍNEA de
// PushUpModal.tsx, extraída mecánicamente del fuente real
// (ver la cabecera). No está exportada: se localiza el
// literal de plantilla que contiene "Math.floor(seconds /
// 60)" en el texto del TSX y se evalúa tal cual.
// ---------------------------------------------------------------------
if (spec.mode === 'pushupformat') {
  const srcText = fs.readFileSync(path.join(ORACLE, spec.source), 'utf8');
  const literals = srcText.match(/`[^`]*Math\.floor\(seconds \/ 60\)[^`]*`/g) || [];
  if (literals.length !== 1) {
    console.error(
      `pushupformat: se esperaba exactamente 1 literal de plantilla con ` +
        `"Math.floor(seconds / 60)" en ${spec.source} y hay ${literals.length}; ` +
        'el oráculo cambió la expresión en línea: hay que mirarla a mano.',
    );
    process.exit(1);
  }
  const fn = new Function('seconds', `return ${literals[0]};`);
  const goldens = {
    fn: spec.fn,
    mode: 'pushupformat',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo pushupformat: la expresión en línea extraída mecánicamente del TSX real del oráculo y evaluada tal cual; nunca transcrita)',
    cases: spec.cases.map((c) => ({ in: c.in, out: fn(c.in) })),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  console.log(`pushupformat: ${goldens.cases.length} casos -> ${outPath}`);
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "pushupsession": el motor del test de flexiones en
// apnea dentro de PushUpModal.tsx (ver la cabecera). El
// andamiaje de los modos de sesión — doble de React con
// slots, dos relojes inyectados, mock registrable — con el
// árbol JSX materializado por un stub de jsx-runtime, las
// ops disparando los manejadores reales del árbol y el
// arnés haciendo de padre (props isOpen/onClose/langDict).
// ---------------------------------------------------------------------
if (spec.mode === 'pushupsession') {
  const PU_RUNNER_CJS = `
const fs = require('node:fs');
const Module = require('node:module');
// El mock registrable de los modos de sesión, espejado.
class StoreMock {
  constructor(faults) {
    this.map = new Map();
    this.log = [];
    this.failGet = new Set((faults && faults.get) || []);
    this.failSet = new Set((faults && faults.set) || []);
    this.failRemove = new Set((faults && faults.remove) || []);
    this.failSetOnce = new Set((faults && faults.setOnce) || []);
  }
  getItem(k) {
    if (this.failGet.has(k)) throw new Error('fallo de lectura inyectado');
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    if (this.failSetOnce.has(k)) {
      this.failSetOnce.delete(k);
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    if (this.failSet.has(k)) {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(String(k), String(v));
    this.log.push(['set', String(k), String(v)]);
  }
  removeItem(k) {
    if (this.failRemove.has(k)) throw new Error('fallo de borrado inyectado');
    this.map.delete(k);
    this.log.push(['remove', k]);
  }
  clear() { this.map.clear(); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}
let currentMock = new StoreMock({});
globalThis.localStorage = currentMock;
// --- La frontera de señal: audio y servicio nativo
// comparten UN registro ordenado (las decisiones del motor
// son salida; su renderización, cáscara).
let cueLog = [];
const cueStub = new Proxy({}, {
  get: (t, prop) => {
    if (typeof prop !== 'string') return undefined;
    return (...args) => { cueLog.push([prop, ...args]); };
  },
});
// --- Los componentes de UI: identidades estables que el
// stub de jsx-runtime coloca en el árbol sin invocarlos.
function StubButton() { return null; }
function StubDialog() { return null; }
function StubDialogContent() { return null; }
function StubDialogDescription() { return null; }
function StubDialogTitle() { return null; }
const lucideCache = {};
const lucideStub = new Proxy({}, {
  get: (t, prop) => {
    if (typeof prop !== 'string') return undefined;
    if (!lucideCache[prop]) lucideCache[prop] = function LucideIcon() { return null; };
    return lucideCache[prop];
  },
});
const jsxStub = {
  jsx: (type, props) => ({ __el: true, type, props: props || {} }),
  jsxs: (type, props) => ({ __el: true, type, props: props || {} }),
  Fragment: 'zen-fragment',
};
// --- El doble de React (el de los modos de sesión).
let slots = [];
let hookIndex = 0;
let viewTree = null;
let renderDirty = false;
const depsEqual = (a, b) =>
  Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
  a.every((v, i) => Object.is(v, b[i]));
const fakeReact = {
  useState: (init) => {
    const idx = hookIndex++;
    let slot = slots[idx];
    if (!slot) {
      slot = { kind: 'state', value: typeof init === 'function' ? init() : init };
      slots[idx] = slot;
    }
    const set = (v) => {
      const nv = typeof v === 'function' ? v(slot.value) : v;
      if (!Object.is(nv, slot.value)) {
        slot.value = nv;
        renderDirty = true;
      }
    };
    return [slot.value, set];
  },
  useRef: (init) => {
    const idx = hookIndex++;
    let slot = slots[idx];
    if (!slot) {
      slot = { kind: 'ref', current: init };
      slots[idx] = slot;
    }
    return slot;
  },
  useCallback: (fn, deps) => {
    const idx = hookIndex++;
    let slot = slots[idx];
    if (!slot || !depsEqual(slot.deps, deps)) {
      slot = { kind: 'callback', deps, fn };
      slots[idx] = slot;
    }
    return slot.fn;
  },
  useEffect: (fn, deps) => {
    const idx = hookIndex++;
    let slot = slots[idx];
    if (!slot) {
      slot = { kind: 'effect', deps: undefined, cleanup: null, nextFn: null, nextDeps: undefined };
      slots[idx] = slot;
    }
    slot.nextFn = fn;
    slot.nextDeps = deps;
  },
};
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'react') return fakeReact;
  if (request === 'react/jsx-runtime') return jsxStub;
  if (request === 'lucide-react') return lucideStub;
  if (request.endsWith('services/zenAudioService')) return cueStub;
  if (request.endsWith('services/nativeService')) return cueStub;
  if (request.endsWith('/ui/button')) return { Button: StubButton };
  if (request.endsWith('/ui/dialog')) {
    return {
      Dialog: StubDialog,
      DialogContent: StubDialogContent,
      DialogDescription: StubDialogDescription,
      DialogTitle: StubDialogTitle,
    };
  }
  return origLoad.call(this, request, parent, isMain);
};
const mod = require(process.argv[2]);
const storageMod = require(process.argv[3]);
const spec = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
if (typeof mod.PushUpModal !== 'function') {
  console.error('falta PushUpModal (¿cambió el oráculo?)');
  process.exit(1);
}
// Los dos relojes inyectados por op.
const RealDate = Date;
let frozenMs = 0;
class FrozenDate extends RealDate {
  constructor(...args) { super(...(args.length ? args : [frozenMs])); }
  static now() { return frozenMs; }
}
globalThis.Date = FrozenDate;
let perfNow = 0;
globalThis.performance = { now: () => perfNow };
let rafSeq = 1;
let rafPending = new Map();
globalThis.requestAnimationFrame = (cb) => {
  const id = rafSeq++;
  rafPending.set(id, cb);
  return id;
};
globalThis.cancelAnimationFrame = (id) => { rafPending.delete(id); };
// La ventana: despachos contados (el trío del store).
let eventCounts = {};
globalThis.CustomEvent = class {
  constructor(type, opts) { this.type = type; this.detail = opts && opts.detail; }
};
globalThis.window = {
  dispatchEvent: (e) => {
    if (e && e.type) eventCounts[e.type] = (eventCounts[e.type] || 0) + 1;
    return true;
  },
  addEventListener: () => {},
  removeEventListener: () => {},
};
// --- El padre: las props del modal. onClose cuenta y,
// cuando el modal lo pide (backdrop o botón de cierre), el
// padre baja isOpen — lo modela la propia op tras disparar
// el manejador, como haría el padre real —.
let curOpen = true;
let curDict = {};
let onCloseTotal = 0;
function render() {
  hookIndex = 0;
  viewTree = mod.PushUpModal({
    isOpen: curOpen,
    onClose: () => { onCloseTotal += 1; },
    langDict: curDict,
  });
}
function flushEffects() {
  for (const slot of slots) {
    if (!slot || slot.kind !== 'effect') continue;
    if (slot.deps === undefined || !depsEqual(slot.deps, slot.nextDeps)) {
      if (slot.cleanup) {
        const c = slot.cleanup;
        slot.cleanup = null;
        c();
      }
      slot.deps = slot.nextDeps;
      const cl = slot.nextFn();
      slot.cleanup = typeof cl === 'function' ? cl : null;
    }
  }
}
function settle() {
  let guard = 0;
  do {
    renderDirty = false;
    render();
    flushEffects();
    guard += 1;
    if (guard > 100) {
      console.error('el settle no converge');
      process.exit(1);
    }
  } while (renderDirty);
}
function resetHook() {
  slots = [];
  viewTree = null;
  renderDirty = false;
  rafPending = new Map();
  onCloseTotal = 0;
}
// --- El árbol: búsqueda de controles por su firma en el
// render (los manejadores son los del fuente).
function* walk(node) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const n of node) yield* walk(n);
    return;
  }
  if (node.__el) {
    yield node;
    yield* walk(node.props && node.props.children);
  }
}
function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node.__el) return textOf(node.props && node.props.children);
  return '';
}
function findEl(pred, what) {
  for (const el of walk(viewTree)) if (pred(el)) return el;
  console.error('no se encontró el control: ' + what);
  process.exit(1);
}
// El botón de una fase: hay exactamente UN Button en el
// árbol por fase y se identifica por su texto resuelto (el
// diccionario con sus suplentes ||). Si no hay exactamente
// uno con esa etiqueta, el oráculo cambió: fuera en voz alta.
function clickButton(label, what) {
  const matches = [...walk(viewTree)].filter(
    (el) => el.type === StubButton && textOf(el) === label,
  );
  if (matches.length !== 1) {
    console.error('se esperaba exactamente 1 botón «' + label + '» (' + what + ') y hay ' + matches.length);
    process.exit(1);
  }
  matches[0].props.onClick();
}
const dictText = (key, def) => curDict[key] || def;
// La foto: los slots del doble en el orden de declaración
// del componente — estados 0..3 (safetyAcked, phase,
// pushUps, seconds) y refs 4, 5 y 7 (accumMs,
// segmentStart, lastChimeMinute; el 6, animFrameRef, se
// reduce a rafArmed) — más lo derivado: isOpen, el total de
// onClose y el texto visible del contenido (null si el
// modal está cerrado: Radix no lo monta).
function snapshot() {
  let viewText = null;
  if (curOpen) {
    const content = findEl((el) => el.type === StubDialogContent, 'DialogContent');
    viewText = textOf(content);
  }
  return JSON.parse(JSON.stringify({
    safetyAcked: slots[0].value,
    phase: slots[1].value,
    pushUps: slots[2].value,
    seconds: slots[3].value,
    accumMs: slots[4].current,
    segmentStart: slots[5].current,
    lastChimeMinute: slots[7].current,
    rafArmed: rafPending.size > 0,
    isOpen: curOpen,
    onCloseTotal,
    viewText,
  }));
}
function runOp(op) {
  if (op.now !== undefined) frozenMs = op.now;
  if (op.perf !== undefined) perfNow = op.perf;
  currentMock.log = [];
  eventCounts = {};
  cueLog = [];
  let threw = null;
  try {
    switch (op.op) {
      case 'mount':
        break;
      case 'open':
        curOpen = true;
        break;
      case 'closeProp':
        curOpen = false;
        break;
      case 'backdrop': {
        const dlg = findEl((el) => el.type === StubDialog, 'Dialog');
        dlg.props.onOpenChange(false);
        curOpen = false;
        break;
      }
      case 'escape': {
        const content = findEl((el) => el.type === StubDialogContent, 'DialogContent');
        if (typeof content.props.onEscapeKeyDown !== 'function') {
          console.error('DialogContent ya no trae onEscapeKeyDown: el oráculo cambió');
          process.exit(1);
        }
        content.props.onEscapeKeyDown({ preventDefault: () => {} });
        break;
      }
      case 'ack':
        clickButton(dictText('safetyAckBtn', 'Entendido'), 'botón Entendido del aviso');
        break;
      case 'start':
        clickButton(dictText('startPushUpBtn', 'Comenzar Test en Apnea'), 'botón Comenzar');
        break;
      case 'tap':
        findEl((el) => el.props && el.props.role === 'button', 'círculo de conteo').props.onClick();
        break;
      case 'tapKey':
        findEl((el) => el.props && el.props.role === 'button', 'círculo de conteo')
          .props.onKeyDown({ key: op.key, preventDefault: () => {} });
        break;
      case 'finish':
        clickButton(dictText('recordPushUpBtn', 'Terminar y Registrar Récord'), 'botón Terminar');
        break;
      case 'closeButton':
        clickButton(dictText('pushUpCloseBtn', 'Cerrar y Ver Progreso'), 'botón Cerrar');
        curOpen = false;
        break;
      case 'frame': {
        const cbs = [...rafPending.values()];
        rafPending.clear();
        for (const cb of cbs) cb();
        break;
      }
      default:
        console.error('op desconocida: ' + op.op);
        process.exit(1);
    }
    settle();
  } catch (e) {
    threw = (e && e.name) || 'Error';
    try { render(); } catch { /* ni el render sale: queda el último */ }
  }
  const events = {
    'zen-badge-unlocked': eventCounts['zen-badge-unlocked'] || 0,
    'zen-sync': eventCounts['zen-sync'] || 0,
    'zen-store-update': eventCounts['zen-store-update'] || 0,
    'subapp-sync': eventCounts['subapp-sync'] || 0,
  };
  return {
    ...op,
    result: threw !== null ? { threw } : snapshot(),
    cues: cueLog.map((c) => [...c]),
    events,
    writes: currentMock.log.map((w) => [...w]),
  };
}
const out = spec.scenarios.map((sc) => {
  const mock = new StoreMock(sc.faults || {});
  for (const [k, v] of sc.seed || []) mock.map.set(k, v);
  currentMock = mock;
  globalThis.localStorage = mock;
  storageMod.__resetStorageBackend();
  storageMod.storageGetItem('__zen_warmup__');
  mock.log = [];
  resetHook();
  curOpen = sc.isOpen !== false;
  curDict = sc.langDict || {};
  const mountOp = { op: 'mount', perf: sc.perf || 0, now: sc.now !== undefined ? sc.now : 0 };
  const ops = [mountOp, ...(sc.ops || [])].map((op) => runOp(op));
  return {
    name: sc.name,
    ...(sc.faults ? { faults: sc.faults } : {}),
    ...(sc.deviation ? { deviation: sc.deviation } : {}),
    ...(sc.isOpen === false ? { isOpen: false } : {}),
    ...(sc.langDict ? { langDict: sc.langDict } : {}),
    seed: sc.seed || [],
    ops,
    final: [...mock.map.entries()],
  };
});
process.stdout.write(JSON.stringify(out));
`;
  const emittedModal = transpileToCjs(path.join(ORACLE, spec.source), spec);
  const storageEmitted = path.join(path.dirname(emittedModal), '..', 'platform', 'storage.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-pu-'));
  const runnerPath = path.join(dir, 'pu-runner.cjs');
  fs.writeFileSync(runnerPath, PU_RUNNER_CJS);
  const tz = spec.tz || 'Europe/Madrid';
  const stdout = execFileSync(process.execPath, [runnerPath, emittedModal, storageEmitted, casesPath], {
    env: { ...process.env, TZ: tz },
    stdio: 'pipe',
    maxBuffer: 256 * 1024 * 1024,
  });
  const goldens = {
    fn: spec.fn,
    mode: 'pushupsession',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo pushupsession: TSX real del oráculo en composición — PushUpModal sobre zenStore/storage — en proceso hijo con TZ fijada; la cáscara reducida a un doble de React con slots y efectos por dependencias, el árbol JSX materializado por un stub de jsx-runtime con los componentes de UI sustituidos por identidades, el arnés haciendo de padre con las props isOpen/onClose/langDict, dos relojes inyectados por op — performance.now() para el motor por marcas y Date congelado —, el audio y el servicio nativo interceptados como un solo registro de señales; mock registrable con inyección de fallos)',
    tz,
    scenarios: JSON.parse(stdout.toString('utf8')),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  const totalOps = goldens.scenarios.reduce((n, s) => n + s.ops.length, 0);
  console.log(`pushupsession: ${goldens.scenarios.length} escenarios, ${totalOps} operaciones -> ${outPath}`);
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "audioservice" (campo "mode": "audioservice", pieza
// A-01): la pieza es el servicio de audio entero,
// src/services/zenAudioService.ts — el sintetizador de
// cuenco, el chime de respiración y el catálogo de cues
// — ejecutado contra un backend WebAudio GRABADOR: un
// MockAudioContext cuyos nodos y parámetros anotan cada
// operación primitiva en orden (crear contexto/gain/
// oscilador, automatización con tiempos absolutos,
// conexiones, start/stop, onended), un setTimeout falso
// sobre un reloj de pared que la op "wall" avanza
// disparando los vencidos en orden de marca e inserción,
// y el reloj del contexto como valor inyectado que la op
// "time" fija (la síntesis de una nota diferida lo lee al
// disparar, no al programarla: los dos relojes son
// independientes, como en el oráculo). La háptica de
// plataforma que el servicio importa se intercepta con
// un stub que registra la llamada (tipo y patrón) y
// devuelve promesa resuelta; la ventana y las clases
// disponibles salen del "env" del escenario (sin window,
// solo webkit, constructor que lanza, estado inicial
// suspendido, resume rechazado). El módulo se recarga
// por escenario (su singleton de contexto es estado del
// módulo). Los argumentos especiales "NaN"/"Infinity"/
// "-Infinity" de un caso se decodifican a los números JS
// antes de llamar; el dorado guarda, por op, la
// secuencia de primitivas emitidas y la foto del
// servicio {ctx, state, time, wall, pending}.
// ---------------------------------------------------------------------
if (spec.mode === 'audioservice') {
  const AS_RUNNER_CJS = `
const fs = require('node:fs');
const Module = require('node:module');
// Portador del registro actual: todos los dobles
// escriben en H.sink, que el runner vacía al inicio de
// cada op y recoge al final.
const H = { sink: [] };
// El doble de la háptica de plataforma: el servicio la
// re-exporta y las cues la llaman tras el audio; aquí es
// un sumidero que registra la llamada con sus
// argumentos (el patrón ausente sale como null).
const hapticsStub = {
  triggerHaptic: (type, pattern) => {
    H.sink.push(['haptic', type, pattern === undefined ? null : pattern]);
    return Promise.resolve();
  },
};
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request.endsWith('platform/haptics')) return hapticsStub;
  return origLoad.call(this, request, parent, isMain);
};
// El aviso de getAudioContext cuando el constructor
// lanza: se registra con el nombre del error.
console.warn = (...a) => {
  const e = a.length > 1 ? a[1] : null;
  H.sink.push(['warn', e && e.name ? e.name : 'warn']);
};
// Estado del escenario (se reinicia por escenario).
let env = null;
let clock = { now: 0 };
let wall = 0;
let timers = [];
let timerSeq = 0;
let gainSeq = 0;
let oscSeq = 0;
let oscList = [];
let ctxInstance = null;
// El setTimeout falso: registra la programación con su
// retardo y guarda el callback contra el reloj de pared.
globalThis.setTimeout = (cb, delay) => {
  timerSeq += 1;
  const id = 't' + timerSeq;
  timers.push({ id: id, fireAt: wall + delay, seq: timerSeq, cb: cb });
  H.sink.push(['timeout', id, delay]);
  return id;
};
class MockParam {
  constructor(nodeId, name) { this.nodeId = nodeId; this.name = name; }
  setValueAtTime(v, t) { H.sink.push(['param', this.nodeId + '.' + this.name, 'set', v, t]); }
  linearRampToValueAtTime(v, t) { H.sink.push(['param', this.nodeId + '.' + this.name, 'lin', v, t]); }
  exponentialRampToValueAtTime(v, t) { H.sink.push(['param', this.nodeId + '.' + this.name, 'exp', v, t]); }
}
class MockGain {
  constructor(id) { this.id = id; this.gain = new MockParam(id, 'gain'); }
  connect(dest) { H.sink.push(['connect', this.id, dest && dest.__dest ? 'destination' : dest.id]); }
  disconnect() { H.sink.push(['disconnect', this.id]); }
}
class MockOsc {
  constructor(id) {
    this.id = id;
    this.frequency = new MockParam(id, 'frequency');
    this._type = 'sine';
    this._onended = null;
    this.stopTime = null;
    this.fired = false;
  }
  set type(v) { this._type = v; H.sink.push(['type', this.id, v]); }
  get type() { return this._type; }
  set onended(fn) { this._onended = fn; H.sink.push(['onended', this.id]); }
  get onended() { return this._onended; }
  connect(dest) { H.sink.push(['connect', this.id, dest && dest.__dest ? 'destination' : dest.id]); }
  disconnect() { H.sink.push(['disconnect', this.id]); }
  start(when) { H.sink.push(['start', this.id, when]); }
  stop(when) { this.stopTime = when; H.sink.push(['stop', this.id, when]); }
}
function makeCtxClass(kind) {
  return class MockAudioContext {
    constructor() {
      if (env.ctorThrows) {
        const e = new Error('AudioContext no disponible (mock)');
        e.name = 'NotSupportedError';
        throw e;
      }
      this.state = env.initialState;
      this.destination = { __dest: true };
      ctxInstance = this;
      H.sink.push(['ctx_new', kind]);
    }
    get currentTime() { return clock.now; }
    resume() {
      H.sink.push(['ctx_resume']);
      if (env.resumeRejects) return Promise.reject(new Error('resume rechazado (mock)'));
      this.state = 'running';
      return Promise.resolve();
    }
    createGain() { gainSeq += 1; const id = 'g' + gainSeq; H.sink.push(['gain', id]); return new MockGain(id); }
    createOscillator() { oscSeq += 1; const id = 'o' + oscSeq; H.sink.push(['osc', id]); const o = new MockOsc(id); oscList.push(o); return o; }
  };
}
const emitted = process.argv[2];
const spec = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
function decode(v) {
  if (v === 'NaN') return NaN;
  if (v === 'Infinity') return Infinity;
  if (v === '-Infinity') return -Infinity;
  if (Array.isArray(v)) return v.map(decode);
  if (v !== null && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v)) o[k] = decode(v[k]);
    return o;
  }
  return v;
}
function snapshot() {
  return {
    ctx: ctxInstance !== null,
    state: ctxInstance ? ctxInstance.state : null,
    time: clock.now,
    wall: wall,
    pending: timers.length,
  };
}
function fireTimers() {
  for (;;) {
    let best = -1;
    for (let i = 0; i < timers.length; i++) {
      const t = timers[i];
      if (t.fireAt <= wall && (best < 0 || t.fireAt < timers[best].fireAt ||
          (t.fireAt === timers[best].fireAt && t.seq < timers[best].seq))) best = i;
    }
    if (best < 0) return;
    const t = timers.splice(best, 1)[0];
    H.sink.push(['fire', t.id]);
    t.cb();
  }
}
function flushEnded() {
  for (;;) {
    let best = null;
    for (const o of oscList) {
      if (o._onended && !o.fired && o.stopTime !== null && o.stopTime <= clock.now) {
        if (!best || o.stopTime < best.stopTime) best = o;
      }
    }
    if (!best) return;
    best.fired = true;
    H.sink.push(['ended', best.id]);
    best._onended();
  }
}
function runScenario(sc) {
  env = Object.assign(
    { window: true, standard: true, webkit: true, ctorThrows: false,
      initialState: 'running', resumeRejects: false, startTime: 0 },
    sc.env || {},
  );
  clock = { now: env.startTime };
  wall = 0;
  timers = [];
  timerSeq = 0;
  gainSeq = 0;
  oscSeq = 0;
  oscList = [];
  ctxInstance = null;
  if (!env.window) {
    globalThis.window = undefined;
  } else {
    const w = {};
    if (env.standard) w.AudioContext = makeCtxClass('standard');
    if (env.webkit) w.webkitAudioContext = makeCtxClass('webkit');
    globalThis.window = w;
  }
  // El singleton del contexto es estado del módulo: se
  // recarga el módulo real por escenario.
  const resolved = require.resolve(emitted);
  delete require.cache[resolved];
  const mod = require(resolved);
  const opsOut = [];
  for (const op of sc.ops) {
    H.sink = [];
    if (op.op === 'call') {
      const fn = mod[op.fn];
      if (typeof fn !== 'function') {
        console.error('el oráculo no exporta ' + op.fn);
        process.exit(1);
      }
      fn(...(op.args || []).map(decode));
    } else if (op.op === 'time') {
      clock.now = op.t;
    } else if (op.op === 'wall') {
      wall += op.ms;
      fireTimers();
    } else if (op.op === 'ended') {
      flushEnded();
    } else if (op.op === 'suspend') {
      if (ctxInstance) ctxInstance.state = 'suspended';
    } else {
      console.error('op desconocida: ' + op.op);
      process.exit(1);
    }
    opsOut.push({ ...op, out: H.sink, snap: snapshot() });
  }
  return { name: sc.name, env: sc.env || {}, ops: opsOut };
}
const out = spec.scenarios.map(runScenario);
process.stdout.write(JSON.stringify(out));
`;
  const emitted = transpileToCjs(path.join(ORACLE, spec.source), {
    extra_files: ['src/platform/haptics.ts'],
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-as-'));
  const runnerPath = path.join(dir, 'as-runner.cjs');
  fs.writeFileSync(runnerPath, AS_RUNNER_CJS);
  const stdout = execFileSync(process.execPath, [runnerPath, emitted, casesPath], {
    stdio: 'pipe',
    maxBuffer: 256 * 1024 * 1024,
  });
  const goldens = {
    fn: spec.fn,
    mode: 'audioservice',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo audioservice: TS real del oráculo — zenAudioService entero — en proceso hijo contra un backend WebAudio grabador con ids deterministas, un setTimeout falso sobre reloj de pared y el reloj del contexto inyectado por op; la háptica de plataforma interceptada como registrador de llamadas; el módulo recargado por escenario y el entorno — ventana, clases, constructor, estado inicial, resume — declarado por escenario)',
    scenarios: JSON.parse(stdout.toString('utf8')),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  const totalOps = goldens.scenarios.reduce((n, s) => n + s.ops.length, 0);
  console.log(`audioservice: ${goldens.scenarios.length} escenarios, ${totalOps} operaciones -> ${outPath}`);
  process.exit(0);
}

// ---------------------------------------------------------------------
// Modo "hydrotone" (campo "mode": "hydrotone", pieza
// A-02): la pieza es playTone de
// src/components/hydro/tone.ts — la receta vendorizada
// de TimerContext (ganancia volumen×2 con decaimiento
// exponencial a 0.001) sobre su PROPIO singleton de
// AudioContext, independiente del de zenAudioService —
// ejecutada contra un backend WebAudio GRABADOR: un
// MockAudioContext cuyos nodos y parámetros anotan cada
// operación primitiva en orden (crear contexto, resume,
// crear oscilador/gain, el tipo y la frecuencia por
// asignación directa — la frecuencia NO usa
// setValueAtTime: el parámetro la anota como 'value' —,
// la automatización de la ganancia con tiempos
// absolutos, conexiones, start sin argumento — anotado
// como null: sin instante explícito — y stop). El
// entorno del escenario declara la ventana y sus clases
// (estándar, solo webkit, ninguna), el estado inicial,
// si resume() se rechaza y tres fallos inyectados: el
// constructor que lanza y createOscillator/createGain
// que lanzan A MITAD de la secuencia (el catch entero de
// playTone traga el fallo con un console.warn: la
// secuencia parcial ya emitida y el singleton ya creado
// quedan en el dorado). El reloj del contexto es un
// valor inyectado que la op "time" fija; la op "suspend"
// suspende el contexto desde fuera. El módulo se recarga
// por escenario (su singleton es estado del módulo).
// Los escenarios con "compose": true cargan ADEMÁS
// zenAudioService contra un SEGUNDO backend completo e
// independiente (el del modo audioservice: háptica
// interceptada, setTimeout falso sobre reloj de pared,
// onended), con sus propios ids y su propio reloj: las
// ops con "svc": "audio" se dirigen a ese mundo y el
// dorado guarda, por op, la secuencia del mundo dirigido
// y las fotos de AMBOS (snap la de tone, asnap la del
// servicio) — la coexistencia de los dos contextos, cada
// uno perezoso y ajeno al otro, queda fijada ahí. Los
// argumentos especiales "NaN"/"Infinity"/"-Infinity" de
// un caso se decodifican a los números JS antes de
// llamar. (playTone, a diferencia del servicio, llama a
// resume() sin .catch: el runner instala un manejador
// vacío de rechazos no manejados para que un resume
// rechazado — ruido de consola en el navegador, nunca
// una primitiva — no mate al proceso hijo.)
// ---------------------------------------------------------------------
if (spec.mode === 'hydrotone') {
  const HT_RUNNER_CJS = `
const fs = require('node:fs');
const Module = require('node:module');
// El mundo activo: console.warn y la háptica escriben
// en su registro. Cada mundo (tone y, en composición, el
// servicio) tiene el suyo: backend, reloj, contadores y
// singleton independientes.
let active = null;
console.warn = (...a) => {
  const e = a.length > 1 ? a[1] : null;
  if (active) active.sink.push(['warn', e && e.name ? e.name : 'warn']);
};
// playTone llama a resume() a pelo, sin .catch (el
// servicio de A-01 sí lo traga: resume().catch(...)): un
// resume rechazado queda como rechazo no manejado, que
// en el navegador es ruido de consola y en Node mataría
// al hijo. Se instala un manejador vacío: el rechazo no
// es una primitiva WebAudio y no entra en el registro.
process.on('unhandledRejection', () => {});
// El doble de la háptica de plataforma (solo lo usa el
// servicio, en los escenarios de composición).
const hapticsStub = {
  triggerHaptic: (type, pattern) => {
    if (active) active.sink.push(['haptic', type, pattern === undefined ? null : pattern]);
    return Promise.resolve();
  },
};
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request.endsWith('platform/haptics')) return hapticsStub;
  return origLoad.call(this, request, parent, isMain);
};
class MockParam {
  constructor(world, nodeId, name) {
    this.world = world; this.nodeId = nodeId; this.name = name; this._value = 0;
  }
  set value(v) {
    this.world.sink.push(['param', this.nodeId + '.' + this.name, 'value', v]);
    this._value = v;
  }
  get value() { return this._value; }
  setValueAtTime(v, t) { this.world.sink.push(['param', this.nodeId + '.' + this.name, 'set', v, t]); }
  linearRampToValueAtTime(v, t) { this.world.sink.push(['param', this.nodeId + '.' + this.name, 'lin', v, t]); }
  exponentialRampToValueAtTime(v, t) { this.world.sink.push(['param', this.nodeId + '.' + this.name, 'exp', v, t]); }
}
class MockGain {
  constructor(world, id) { this.world = world; this.id = id; this.gain = new MockParam(world, id, 'gain'); }
  connect(dest) { this.world.sink.push(['connect', this.id, dest && dest.__dest ? 'destination' : dest.id]); }
  disconnect() { this.world.sink.push(['disconnect', this.id]); }
}
class MockOsc {
  constructor(world, id) {
    this.world = world; this.id = id;
    this.frequency = new MockParam(world, id, 'frequency');
    this._type = 'sine'; this._onended = null; this.stopTime = null; this.fired = false;
  }
  set type(v) { this._type = v; this.world.sink.push(['type', this.id, v]); }
  get type() { return this._type; }
  set onended(fn) { this._onended = fn; this.world.sink.push(['onended', this.id]); }
  get onended() { return this._onended; }
  connect(dest) { this.world.sink.push(['connect', this.id, dest && dest.__dest ? 'destination' : dest.id]); }
  disconnect() { this.world.sink.push(['disconnect', this.id]); }
  start(when) { this.world.sink.push(['start', this.id, when === undefined ? null : when]); }
  stop(when) { this.stopTime = when; this.world.sink.push(['stop', this.id, when]); }
}
function makeWorld() {
  const world = {
    sink: [], clock: { now: 0 }, wall: 0, timers: [], timerSeq: 0,
    gainSeq: 0, oscSeq: 0, oscList: [], ctxInstance: null, env: null,
    windowObj: undefined, setTimeoutImpl: null,
  };
  world.setTimeoutImpl = (cb, delay) => {
    world.timerSeq += 1;
    const id = 't' + world.timerSeq;
    world.timers.push({ id: id, fireAt: world.wall + delay, seq: world.timerSeq, cb: cb });
    world.sink.push(['timeout', id, delay]);
    return id;
  };
  return world;
}
function makeCtxClass(world, kind) {
  return class MockAudioContext {
    constructor() {
      if (world.env.ctorThrows) {
        const e = new Error('AudioContext no disponible (mock)');
        e.name = 'NotSupportedError';
        throw e;
      }
      this.state = world.env.initialState;
      this.destination = { __dest: true };
      world.ctxInstance = this;
      world.sink.push(['ctx_new', kind]);
    }
    get currentTime() { return world.clock.now; }
    resume() {
      world.sink.push(['ctx_resume']);
      if (world.env.resumeRejects) return Promise.reject(new Error('resume rechazado (mock)'));
      this.state = 'running';
      return Promise.resolve();
    }
    createGain() {
      if (world.env.gainThrows) throw new Error('createGain no disponible (mock)');
      world.gainSeq += 1; const id = 'g' + world.gainSeq;
      world.sink.push(['gain', id]);
      return new MockGain(world, id);
    }
    createOscillator() {
      if (world.env.oscThrows) throw new Error('createOscillator no disponible (mock)');
      world.oscSeq += 1; const id = 'o' + world.oscSeq;
      world.sink.push(['osc', id]);
      const o = new MockOsc(world, id);
      world.oscList.push(o);
      return o;
    }
  };
}
function buildWindow(world) {
  if (!world.env.window) { world.windowObj = undefined; return; }
  const w = {};
  if (world.env.standard) w.AudioContext = makeCtxClass(world, 'standard');
  if (world.env.webkit) w.webkitAudioContext = makeCtxClass(world, 'webkit');
  world.windowObj = w;
}
function activate(world) {
  active = world;
  globalThis.window = world.windowObj;
  globalThis.setTimeout = world.setTimeoutImpl;
}
function fireTimers(world) {
  for (;;) {
    let best = -1;
    for (let i = 0; i < world.timers.length; i++) {
      const t = world.timers[i];
      if (t.fireAt <= world.wall && (best < 0 || t.fireAt < world.timers[best].fireAt ||
          (t.fireAt === world.timers[best].fireAt && t.seq < world.timers[best].seq))) best = i;
    }
    if (best < 0) return;
    const t = world.timers.splice(best, 1)[0];
    world.sink.push(['fire', t.id]);
    t.cb();
  }
}
function flushEnded(world) {
  for (;;) {
    let best = null;
    for (const o of world.oscList) {
      if (o._onended && !o.fired && o.stopTime !== null && o.stopTime <= world.clock.now) {
        if (!best || o.stopTime < best.stopTime) best = o;
      }
    }
    if (!best) return;
    best.fired = true;
    world.sink.push(['ended', best.id]);
    best._onended();
  }
}
function decode(v) {
  if (v === 'NaN') return NaN;
  if (v === 'Infinity') return Infinity;
  if (v === '-Infinity') return -Infinity;
  if (Array.isArray(v)) return v.map(decode);
  if (v !== null && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v)) o[k] = decode(v[k]);
    return o;
  }
  return v;
}
function toneSnap(world) {
  return {
    ctx: world.ctxInstance !== null,
    state: world.ctxInstance ? world.ctxInstance.state : null,
    time: world.clock.now,
  };
}
function audioSnap(world) {
  return {
    ctx: world.ctxInstance !== null,
    state: world.ctxInstance ? world.ctxInstance.state : null,
    time: world.clock.now,
    wall: world.wall,
    pending: world.timers.length,
  };
}
const tonePath = process.argv[2];
const audioPath = process.argv[3];
const spec = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
function runScenario(sc) {
  const env = Object.assign(
    { window: true, standard: true, webkit: true, ctorThrows: false,
      oscThrows: false, gainThrows: false, initialState: 'running',
      resumeRejects: false, startTime: 0 },
    sc.env || {},
  );
  const tone = makeWorld();
  tone.env = env;
  tone.clock.now = env.startTime;
  buildWindow(tone);
  let audio = null;
  if (sc.compose) {
    audio = makeWorld();
    audio.env = { window: true, standard: true, webkit: true, ctorThrows: false,
      oscThrows: false, gainThrows: false, initialState: 'running',
      resumeRejects: false, startTime: env.startTime };
    audio.clock.now = env.startTime;
    buildWindow(audio);
  }
  // Los singletones son estado del módulo: se recargan
  // los módulos reales por escenario.
  activate(tone);
  const toneResolved = require.resolve(tonePath);
  delete require.cache[toneResolved];
  const toneMod = require(toneResolved);
  let audioMod = null;
  if (audio) {
    activate(audio);
    const audioResolved = require.resolve(audioPath);
    delete require.cache[audioResolved];
    audioMod = require(audioResolved);
  }
  const opsOut = [];
  for (const op of sc.ops) {
    const svc = op.svc || 'tone';
    const world = svc === 'audio' ? audio : tone;
    if (!world) {
      console.error('op dirigida al servicio en un escenario sin compose');
      process.exit(1);
    }
    activate(world);
    world.sink = [];
    if (op.op === 'call') {
      const mod = svc === 'audio' ? audioMod : toneMod;
      const fn = mod[op.fn];
      if (typeof fn !== 'function') {
        console.error('el oráculo no exporta ' + op.fn);
        process.exit(1);
      }
      fn(...(op.args || []).map(decode));
    } else if (op.op === 'time') {
      world.clock.now = op.t;
    } else if (op.op === 'wall') {
      world.wall += op.ms;
      fireTimers(world);
    } else if (op.op === 'ended') {
      flushEnded(world);
    } else if (op.op === 'suspend') {
      if (world.ctxInstance) world.ctxInstance.state = 'suspended';
    } else {
      console.error('op desconocida: ' + op.op);
      process.exit(1);
    }
    const rec = { ...op, out: world.sink, snap: toneSnap(tone) };
    if (audio) rec.asnap = audioSnap(audio);
    opsOut.push(rec);
  }
  const out = { name: sc.name, env: sc.env || {}, ops: opsOut };
  if (sc.compose) out.compose = true;
  return out;
}
const out = spec.scenarios.map(runScenario);
process.stdout.write(JSON.stringify(out));
`;
  const toneEmitted = transpileToCjs(path.join(ORACLE, spec.source));
  const audioEmitted = transpileToCjs(path.join(ORACLE, 'src/services/zenAudioService.ts'), {
    extra_files: ['src/platform/haptics.ts'],
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zenblood-ht-'));
  const runnerPath = path.join(dir, 'ht-runner.cjs');
  fs.writeFileSync(runnerPath, HT_RUNNER_CJS);
  const stdout = execFileSync(process.execPath, [runnerPath, toneEmitted, audioEmitted, casesPath], {
    stdio: 'pipe',
    maxBuffer: 256 * 1024 * 1024,
  });
  const goldens = {
    fn: spec.fn,
    mode: 'hydrotone',
    source: spec.source,
    oracle: 'marodriguezd/Zen',
    oracle_sha: ORACLE_SHA,
    generated_by:
      'harness/gen-goldens.mjs (modo hydrotone: TS real del oráculo — playTone de tone.ts — en proceso hijo contra un backend WebAudio grabador con ids deterministas y el reloj del contexto inyectado por op; el entorno — ventana, clases, constructor, estado inicial, resume y los fallos de creación de nodos — declarado por escenario; los escenarios de composición cargan además zenAudioService contra un segundo backend independiente y guardan las fotos de ambos contextos)',
    scenarios: JSON.parse(stdout.toString('utf8')),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
  const totalOps = goldens.scenarios.reduce((n, s) => n + s.ops.length, 0);
  console.log(`hydrotone: ${goldens.scenarios.length} escenarios, ${totalOps} operaciones -> ${outPath}`);
  process.exit(0);
}

const emitted = transpileToCjs(path.join(ORACLE, spec.source), spec);
const inputs = spec.cases.map((c) => c.in);
let outs;
if (Array.isArray(spec.extra_files) || spec.jsx === true) {
  outs = runViaChild(emitted, spec.export, inputs);
} else {
  const mod = require(emitted);
  const fn = mod[spec.export];
  if (typeof fn !== 'function') {
    console.error(`el oráculo no exporta ${spec.export} desde ${spec.source}`);
    process.exit(1);
  }
  outs = inputs.map((x) => fn(x));
}

const goldens = {
  fn: spec.fn,
  source: spec.source,
  oracle: 'marodriguezd/Zen',
  oracle_sha: ORACLE_SHA,
  generated_by: 'harness/gen-goldens.mjs (TS real del oráculo, tsc del propio oráculo)',
  cases: spec.cases.map((c, i) => ({ in: c.in, out: outs[i] })),
};
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(goldens, null, 2) + '\n');
console.log(`${spec.fn}: ${goldens.cases.length} dorados -> ${outPath}`);
