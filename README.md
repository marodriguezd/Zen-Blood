# Zen-Blood

**Banco de pruebas.** Esta repo es una reescritura experimental de [Zen](https://github.com/marodriguezd/Zen) en **Blood nativo** (Blood 0.0.26), función a función y elemento a elemento, con paridad demostrada contra el original. No es la app publicada ni la sustituye: el Zen de verdad vive en su repo y no se toca.

## Método: paridad por dorados

Cada pieza (una función, un motor de sesión, un elemento de UI) se porta en su propio PR y solo entra si reproduce **exactamente** el comportamiento del original:

1. El Zen original, ejecutándose, genera las salidas doradas de la pieza (corpus de casos en `harness/cases/`, dorados en `harness/goldens/`, con el SHA del oráculo en la cabecera).
2. El porte en Blood consume esos dorados como batería de tests (`blood test`).
3. Un crítico fresco revisa cada pieza: APTA solo con 0 hallazgos CRITICAL y 0 HIGH.

El orden es **lógica primero**: motor de sesión y funciones puras, pieza a pieza; los elementos de UI llegan después de la lógica.

## Oráculo

- Zen publicado: `marodriguezd/Zen`, fijado para los dorados en el commit \`ddcbcb46d94a84bfcd78fd925442b19b287a6483\`. El generador de dorados verifica este pin contra el HEAD real del oráculo y se niega a generar si no coincide (ver «PIN DEL ORÁCULO» en `harness/gen-goldens.mjs`).
- Si el oráculo avanza, los dorados se regeneran y el cambio se registra.

## Toolchain

Blood **0.0.26**, fijado para esta repo (`blood toolchain use 0.0.26` dentro del paquete). Convive con el 0.0.25 del resto de la flota; no cambies el toolchain por defecto global.

La skill oficial de Blood 0.0.26 y su documentación viven vendorizadas en `skills/blood/` (procedencia en `skills/PROVENANCE.md`): es lectura obligada antes de cada PR del porte, como fija el `AGENTS.md` de esta repo.

## Licencia

GPL-3.0 — ver `LICENSE`. Zen es GPL-3.0 y esta reescritura hereda su licencia. Los módulos originales de respiración y frío de Zen derivan de proyectos Apache-2.0 (Bubble-Breathing e Hydrocicle); su atribución vive en el repo de Zen (`THIRD-PARTY-NOTICES.md`) y se traerá aquí cuando esas piezas se porten.
