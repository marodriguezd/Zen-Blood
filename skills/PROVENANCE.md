# Provenance

Vendored 2026-12-29 by the maintainer's order: this set is part of
the project (AGENTS.md, section "El set de skills del proyecto"),
not an external extra. The licence was verified against the source
at vendoring time, and the source is pinned at the exact revision
this repository is built against.

| Skills | Source | Revision | Licence |
|---|---|---|---|
| blood | Blood toolchain 0.0.26, `share/skill/` as shipped in the official `blood-0.0.26-linux-x86_64` toolchain (same content as `skills/blood/` in https://github.com/anomalyco/blood at tag `v0.0.26`) | v0.0.26 (`.version` inside the skill reads `0.0.26`) | MIT (LICENSE.blood) |

Notes:

- The copy is **byte-identical** to the toolchain's `share/skill/`
  directory — SKILL.md, `references/` (language, errors, traps,
  packages), `examples/`, and the `std.sig` / `pkg.sig` signature
  indexes — verified with `diff -rq` and sha256 at vendoring time
  (SKILL.md sha256 `28a198a72b8c481ac640843a2690ff8e10cbf7adb89543cc8ae1fc3d3c0b5d66`).
  Nothing was trimmed: the porte is written against the whole
  official skill, not an excerpt.
- Blood is pre-alpha (no back-compat before 1.0). This repository
  is pinned to 0.0.26; a toolchain bump is its own piece, with the
  skill re-vendored in the same change.

Update by re-vendoring from the new toolchain and bumping the
revision here; do not edit a vendored skill in place — local
adaptations belong in AGENTS.md or in a project-owned skill under
a different name.
