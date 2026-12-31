# Blood Rite, open edition

Formerly Astra Arcana. "Astra" is still the voice of the readings, and the app id
(`com.astraarcana.observatory`), storage keys (`aae.*`) and file names keep the old
name so installed copies update in place.

A free astrology and tarot app. The backend is Python; the frontend and the
on-device engine are TypeScript. Most of docs/, TESTING.md and some code comments
still describe an older paid version, so trust the code over them.

## Rules

1. Every feature stays free. Add no payments, tiers, accounts or unlock keys.
2. The chart and tarot engines stay AI-free and work offline.
3. Keep the "symbolic mirror" disclaimer on every response that has it now.
4. Never edit `parity/` or loosen a tolerance to make a test pass.
5. If a result turns out invalid, leave its files in place and unedited. Tag
   which metrics are invalid and why, rerun into a new folder, diff against the
   old output, and count only the rerun as passing.
6. Never commit secrets or signing keys. Production must keep refusing to start
   when a paid AI key is set.
7. Work on a branch and open a PR. Ask before deploying or changing DNS.

## Commands

| Command | What it does |
|---|---|
| `make setup` | Install backend, engine and frontend dependencies |
| `make dev` | Run backend on :8787 and frontend on :5173 (through `run.sh`) |
| `make test` | Lint and all unit tests |
| `make parity` | Check that the Python and TypeScript engines agree |
| `make e2e` | Playwright browser tests; ports 8787 and 5173 must be free |
| `make build` | Production web build in `frontend/dist` |
| `make apk API_BASE=https://host/api/v1` | Debug APK; the phone must be able to reach the address |
| `make effects` | Test and rebuild the visual effects (needs Blood 0.0.28) |
| `make blood` | Tests for the Blood prototype (needs Blood 0.0.28) |
| `make clean` | Delete build output; keeps dependencies, data and `.env` files |

Needs Python 3.12 and Node 22. The APK also needs JDK 21 and Android SDK 36.
Every target installs missing project dependencies first.

## Repo map

- `backend/`: FastAPI app (`main.py`), engines (`ephemeris.py`, `tarot.py`), AI
  routing (`ai.py`), production startup guard (`entitlements.py`)
- `backend/evals/`: replayed quality checks on saved AI readings, no live calls
- `backend/tools/`: parity checks, gazetteer and backup tools
- `frontend/`: React and Vite app; `android/` is the Capacitor shell, `e2e/` the
  browser tests
- `packages/astra-core/`: the on-device engine in TypeScript
- `parity/`: saved results that both engines must match
- `resonarium/`: seed engine kept identical in Python and JavaScript
- `effects/`: the app's visual effects, written in Blood. The built file
  `frontend/src/effects/rite.wasm` is committed, so building the app needs no Blood
- `prototypes/blood-draw/`: tarot draw in Blood, not used by the app
- `ops/`, `landing/`: deploy scripts and the landing page

## Good to know

- Blood is for visuals only. The chart and tarot engines never use it.
- The Resonarium view (chapter V) is `frontend/src/components/Resonarium.tsx`, with
  its maths, drawing and sound in `frontend/src/lib/resonarium*.ts`.
- Don't edit files while `make e2e` runs: Vite reloads the page and tests fail.
- Colors and sizes live in `frontend/src/tokens.css`. No text below 15px.
- Unit tests never reach an AI model: `backend/tests/conftest.py` blanks paid
  keys and points Ollama and kgirl at a closed port.
- `run.sh` force-kills whatever uses ports 8787 and 5173. `make dev` stops with
  a message instead.
