#!/usr/bin/env bash
# Auditoría visual de Neon — el paso de la puerta de la fase UI.
#
# El veredicto de paridad de una pantalla lo emite SOLO Neon (Antigravity)
# mirando las capturas reales; ni el frente ni el crítico de código
# pueden declarar paridad por deducción. La métrica numérica
# (compare.py) es evidencia de apoyo que se genera antes y se pasa como
# material, nunca como veredicto.
#
# Protocolo de niveles (Miguel, 1 ene 2027, corrección de las 11:30
# que sustituye a la de las 11:22): TODO va en Neon High — auditorías
# iterativas Y pasada de cierre de cada pantalla (esta última parte
# de la lista de divergencias de las iterativas, que se le pasa con
# NEON_DIVERGENCIAS=<fichero>). XHigh queda SOLO como escalada
# excepcional cuando una pasada de cierre en High sale dudosa o
# ambigua (p. ej. Neon marca y desmarca la misma divergencia), nunca
# por defecto. Los renders van en High (Medium para explorar
# variantes). La auditoría visual no se delega a Helium/Hydrogen y
# Carbon no se usa para ahorrar (es más caro). Base medida: XHigh
# consume 4,24× los tokens de pensamiento de High por +2 puntos de
# índice general, sin ningún dato de que detecte más divergencias de
# píxel. El cero de Neon para cerrar no cambia.
#
# Uso:
#   audit-neon.sh <oraculo.png> <blood.png> <dir-ficha> <nombre> [high|xhigh]
#   NEON_DIVERGENCIAS=<fichero> audit-neon.sh ...          # cierre en High
#   audit-neon.sh ... xhigh                                # solo escalada excepcional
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
NIVEL=${5:-high}

case "$NIVEL" in
  high)  MODEL=gemini-4-neon-high;  EFFORT=high ;;
  xhigh) MODEL=gemini-4-neon-xhigh; EFFORT=xhigh ;;
  *) echo "nivel no válido: $NIVEL (usa high o xhigh)" >&2; exit 2 ;;
esac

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

if [[ -n "${NEON_DIVERGENCIAS:-}" ]]; then
  PROMPT="$PROMPT

LISTA DE DIVERGENCIAS DE LA PASADA HIGH (verifícalas una a una en las imágenes: si alguna sigue presente, va en tu lista; si está resuelta, no la menciones):"
  PROMPT="$PROMPT
$(cat "$NEON_DIVERGENCIAS")"
fi

~/workspace/agy.sh -p "$PROMPT" \
  --model "$MODEL" --effort "$EFFORT" \
  --dangerously-skip-permissions \
  --add-dir "$(dirname "$ORACLE")" \
  --add-dir "$(dirname "$BLOOD")" \
  --add-dir "$DIR" \
  --print-timeout 600s | tee "$OUT"
