#!/usr/bin/env bash
# Auditoría visual de Neon — el paso de la puerta de la fase UI.
#
# El veredicto de paridad de una pantalla lo emite SOLO Neon (Antigravity,
# modelo Neon XHigh) mirando las capturas reales; ni el frente ni el
# crítico de código pueden declarar paridad por deducción. La métrica
# numérica (compare.py) es evidencia de apoyo que se genera antes y se
# pasa como material, nunca como veredicto.
#
# Uso:
#   audit-neon.sh <oraculo.png> <blood.png> <dir-ficha> <nombre>
#
# Espera en <dir-ficha>: <nombre>.side.png y <nombre>.diff.png (salidas de
# compare.py). Guarda el veredicto íntegro en <dir-ficha>/<nombre>.neon.txt.
#
# Notas de entorno (verificadas en U-00, 30 dic 2026):
# - Se invoca SIEMPRE el wrapper ~/workspace/agy.sh (credencial larga del
#   proxy), nunca el binario agy a pelo.
# - Sin --dangerously-skip-permissions, agy en modo headless no puede
#   pedir permiso para sus herramientas y no produce salida alguna
#   (auto-deniega). El prompt limita la auditoría a leer imágenes.
# - --print-timeout 600s: la auditoría del spike tardó ~3 min.
set -euo pipefail

ORACLE=${1:?uso: audit-neon.sh <oraculo.png> <blood.png> <dir-ficha> <nombre>}
BLOOD=${2:?falta la captura Blood}
DIR=${3:?falta el directorio de ficha}
NAME=${4:?falta el nombre de la pantalla}

SIDE="$DIR/$NAME.side.png"
DIFF="$DIR/$NAME.diff.png"
OUT="$DIR/$NAME.neon.txt"

PROMPT="Eres Neon, el auditor visual de la casa. Tu trabajo es juzgar en píxel, no deducir: abre y mira las imágenes reales antes de decir nada.

IMAGEN A (objetivo, el oráculo): $ORACLE
IMAGEN B (réplica en Blood): $BLOOD
APOYO: $SIDE (A | B | diff amplificado) y $DIFF en el mismo directorio.

Es la pantalla «$NAME» de la app Zen a 412×915. Compara A y B píxel a píxel: geometría y posiciones, tamaños, colores, tipografía y pesos, radios, bordes, espaciados, alineaciones de texto.

Responde EXACTAMENTE con esta estructura:
VEREDICTO: PARIDAD | SIN PARIDAD
DIVERGENCIAS:
1. <divergencia concreta, con zona y magnitud aproximada> — corrección: <qué hay que cambiar en B>
2. ...
(«ninguna» si no hay divergencias)
No des la paridad por supuesta: si B difiere de A en algo visible, es SIN PARIDAD y la divergencia va en la lista."

~/workspace/agy.sh -p "$PROMPT" \
  --model gemini-4-neon-xhigh --effort xhigh \
  --dangerously-skip-permissions \
  --add-dir "$(dirname "$ORACLE")" \
  --add-dir "$(dirname "$BLOOD")" \
  --add-dir "$DIR" \
  --print-timeout 600s | tee "$OUT"
