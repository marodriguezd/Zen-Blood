# Zen-Blood — Manual mínimo

Banco de pruebas: reescritura de Zen en **Blood nativo 0.0.26**, función a función y elemento a elemento, con **paridad por dorados** contra el Zen publicado. El Zen publicado (`marodriguezd/Zen`, fijado en \`ddcbcb4\` para los dorados; el generador verifica el pin contra el HEAD real y falla si no coincide) es el oráculo y **no se toca**.

## Lectura obligada antes de cada PR

**`skills/blood/SKILL.md`** — la skill oficial de Blood 0.0.26, vendorizada íntegra en esta repo (con `references/` — lenguaje, errores, trampas, paquetes — y `examples/`). Todo el porte se escribe como el lenguaje está diseñado según esa skill, no de memoria ni por analogía con otros lenguajes. Procedencia y pin en `skills/PROVENANCE.md`; la skill vendorizada **no se edita in situ**: se re-vendora al subir el toolchain.

## El método (paridad por dorados)

1. Cada pieza es un PR: una función, un motor de sesión o un elemento de UI.
2. Antes del porte, la pieza tiene corpus de casos (`harness/cases/`) y dorados generados ejecutando el TS real del oráculo (`harness/goldens/`, generador en `harness/gen-goldens.mjs`; diseño en el workspace del loop, `ARNES.md`).
3. La batería Blood generada desde los dorados es la puerta del PR: `blood test` en verde con el 100 % de los asserts. Los dorados nunca se editan a mano: se regeneran.
4. Crítico fresco por pieza: APTA solo con 0 CRITICAL y 0 HIGH.
5. Orden: **lógica primero** (funciones puras y motor de sesión), UI después.

## Toolchain

Blood **0.0.26** fijado para esta repo (`blood toolchain use 0.0.26`). No cambies el toolchain por defecto global de la máquina: el resto de la flota sigue en 0.0.25. Blood es pre-alfa y sin compatibilidad hacia atrás hasta 1.0: una subida de versión es una pieza propia, con re-vendado de la skill en el mismo cambio.

## Puerta de cierre de cada pieza

La de la skill oficial: en el bucle interno, `blood test`; al cerrar, `blood check` + `blood lint` (y `blood build` si la pieza produce binario), además de la batería de dorados en verde.
