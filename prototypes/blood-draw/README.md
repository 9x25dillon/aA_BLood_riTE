# Tarot draw engine in Blood (prototype)

A port of the seeded tarot draw from `packages/astra-core`. The app does not use it.

- `main.blood`: SHA-256 seeding, Python-compatible MT19937, weighted draw.
- `main_tests.blood`: every case from `parity/mt19937.json` (exact float bits) and
  `parity/tarot-draw.json` (cards, positions, reversals).

Written with Blood 0.0.28. Blood is pre-alpha, so newer versions may not compile this.

    blood test
    blood run

On Linux arm64, set `BLOOD_CPU=generic`.
