#!/usr/bin/env python3
"""Comparación de capturas de la fase UI de Zen-Blood (evidencia, no veredicto).

Uso:
    python3 compare.py ORACULO.png BLOOD.png [--out DIR] [--name NOMBRE]

Produce en --out (por defecto, junto a la captura Blood):
    <nombre>.diff.png    diferencia amplificada ×4 con los píxeles que
                         superan el umbral marcados en rojo puro
    <nombre>.side.png    oráculo | blood | diff, lado a lado
y escribe las métricas en stdout y en <nombre>.metrics.txt:
    pct_diff_umbral  % de píxeles con max|Δcanal| > 8
    pct_diff_fuerte  % de píxeles con max|Δcanal| > 32
    mae              error absoluto medio por canal (0..255)
    rmse             raíz del error cuadrático medio por canal
    max_delta        máximo max|Δcanal|

La métrica APOYA el juicio visual de Neon; no decide la paridad.
Requiere Pillow y numpy (presentes en la VM; ImageMagick no).
"""
import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("oracle")
    ap.add_argument("blood")
    ap.add_argument("--out")
    ap.add_argument("--name", default="comparacion")
    args = ap.parse_args()

    a = Image.open(args.oracle).convert("RGB")
    b = Image.open(args.blood).convert("RGB")
    if a.size != b.size:
        print(f"TAMAÑOS DISTINTOS: oráculo {a.size} vs blood {b.size}", file=sys.stderr)
        return 2

    x = np.asarray(a).astype(np.int32)
    y = np.asarray(b).astype(np.int32)
    delta = np.abs(x - y)
    maxd = delta.max(axis=2)
    total = maxd.size
    metrics = {
        "pct_diff_umbral": 100.0 * float((maxd > 8).sum()) / total,
        "pct_diff_fuerte": 100.0 * float((maxd > 32).sum()) / total,
        "mae": float(delta.mean()),
        "rmse": float(np.sqrt((delta.astype(np.float64) ** 2).mean())),
        "max_delta": int(maxd.max()),
    }

    out = Path(args.out) if args.out else Path(args.blood).parent
    out.mkdir(parents=True, exist_ok=True)
    amp = np.clip(delta * 4, 0, 255).astype(np.uint8)
    amp[maxd > 8] = (255, 0, 0)
    Image.fromarray(amp).save(out / f"{args.name}.diff.png")
    side = Image.new("RGB", (a.width * 3 + 8, a.height), (255, 255, 0))
    side.paste(a, (0, 0))
    side.paste(b, (a.width + 4, 0))
    side.paste(Image.fromarray(amp), (a.width * 2 + 8, 0))
    side.save(out / f"{args.name}.side.png")

    lines = [f"{k}: {v:.4f}" if isinstance(v, float) else f"{k}: {v}" for k, v in metrics.items()]
    text = "\n".join(lines) + "\n"
    (out / f"{args.name}.metrics.txt").write_text(text)
    print(text, end="")
    return 0


if __name__ == "__main__":
    sys.exit(main())
