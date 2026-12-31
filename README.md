<h1 align="center">🩸 Blood Rite</h1>

<p align="center"><i>Read the sky. Draw the cards. Know your timing.</i></p>

<p align="center">A free astrology and tarot app that does the math: birth charts, transits, tarot and timing, computed from real planetary positions. Your birth details draw the chart and are then let go. They are <b>never written to a database or a log</b>.</p>

<p align="center"><a href="https://github.com/9x25dillon/aA_BLood_riTE/actions/workflows/ci.yml"><img src="https://github.com/9x25dillon/aA_BLood_riTE/actions/workflows/ci.yml/badge.svg" alt="CI"></a></p>

Blood Rite was called Astra Arcana, and grew out of
[astro_caster](https://github.com/9x25dillon/astro_caster). "Astra" is still the
voice of the readings. Every feature is free: no payments, tiers, accounts or
keys.

---

## What it looks like

<p align="center">
  <img src="docs/screenshots/01-threshold-first-visit.png" alt="A first visit: the live sky, computed now — no account, nothing to dismiss" width="90%">
</p>

<p align="center"><i>A first visit lands on the real sky over you, computed live. No account, no sign-up, nothing to dismiss.</i></p>

| | |
|---|---|
| ![The natal chart wheel](docs/screenshots/03-chart-wheel.png) | ![Reading — natal arcana and the oracle](docs/screenshots/04-reading-arcana.png) |
| **Chapter I · Chart**: the wheel, aspects, patterns and dignities. | **Chapter II · Reading** — the natal arcana signature, tarot draws, the Oracle report. |
| ![Timing — forecast, returns, eclipses](docs/screenshots/05-timing-forecast.png) | ![The Library — shelf, journal, vault](docs/screenshots/08-library-shelf-journal-vault.png) |
| **Chapter III · Timing** — transits, a sixty-day forecast, returns and eclipses. | **Chapter VIII · Library** — your shelf, journal and vault, all exportable. |
| ![Study — learning path and the Course](docs/screenshots/12-study-course-and-path.png) | ![Studio — deck art and plates](docs/screenshots/13-studio-deck-art.png) |
| **Chapter VI · Study** — the constellation learning path and the Course. | **Chapter VII · Studio** — deck-art prompts and rendered plates. |

<p align="center">
  <img src="docs/screenshots/09-birthplace-offline-gazetteer.png" alt="The birthplace picker: an offline gazetteer and a vendored world outline" width="70%">
</p>

<p align="center"><i>The birthplace picker searches <b>69,577 cities on your device</b> against a vendored GeoNames extract, over a Natural Earth outline. Choosing where you were born makes <b>zero network requests</b> — enforced by <code>e2e/no-external.spec.ts</code>.</i></p>

<p align="center">
  <img src="docs/screenshots/15-mobile-chart.png" alt="The observatory on a phone" width="30%">
  &nbsp;&nbsp;
  <img src="docs/screenshots/16-mobile-reading.png" alt="A reading on a phone" width="30%">
</p>

<p align="center"><i>Installable as a PWA, and the deterministic half keeps working in airplane mode.</i></p>

<sub>These screenshots predate the Blood Rite redesign, so colors and names differ. To retake them from the running app: <code>cd frontend && CAPTURE_SCREENSHOTS=1 npx playwright test e2e/capture-screenshots.spec.ts --project=desktop-chromium</code>.</sub>

---

## What you can do

- **Cast your birth chart.** Every planet, house, angle and aspect on a live wheel. Hover or tap anything for its meaning.
- **Watch your sky move.** The **Resonarium** (chapter V, Depths) sets today's planets turning against your birth chart, on a 4D torus or a flat bronze dial. You hear it too: your birth planets hold a chord, the moving planets glide over it, and a bell marks each exact aspect.
- **Draw tarot from your own chart.** Your placements weight every card. A seed makes each draw repeatable, and each card says why it came up.
- **See what is coming.** Day-by-day transits, eclipses that touch your chart, progressions and solar returns. Forecasts export to your calendar.
- **Read relationships.** Synastry, composite and Davison charts, plus a tarot spread for two.
- **Go deeper.** Harmonics, midpoint trees, fixed stars, the Hebrew letters on the torus, gematria, sigils, Life Path and natal arcana.
- **Get a written reading.** The Oracle report, Personal Report and Course are open to everyone. See [Written readings](#written-readings).
- **Keep your work.** Readings and journal entries stay in a library on your device. Export them as an encrypted vault.

> Astrology and tarot here are **mirrors for reflection, not predictions of the
> future.** Nothing Astra produces is a life sentence. It is a life poem.

---

## What makes it different

- **Private.** By default the server computes your chart, so your birth details travel to it over an encrypted connection. It holds them in memory for that one computation and keeps nothing. A test (`test_no_birth_data_reaches_the_log_stream`) fails the build if they ever reach a log. Questions are not kept either. Telemetry is anonymous counters.
- **Works offline.** With no signal or server, charts, tarot, forecasts, relationships, timing and eclipses are computed on your device. You can install it as a web app or an Android app.
- **Checked twice.** The math exists in Python and in TypeScript. Tests on every change hold the two to the same saved answers.
- **The sound comes from the chart.** A planet's position sets its pitch: `110 · 2^(λ/180)` Hz, one octave per 180°. So 15° of zodiac is one semitone and each major aspect is a musical interval: a sextile is a major third, a square a tritone, a trine a minor sixth, an opposition an octave.

---

## Quick start

You need Python 3.12 and Node 22.

```bash
make setup    # install everything
make dev      # backend on :8787, app on http://localhost:5173
```

A sample chart loads first, so there is always something on screen. API docs are
at http://localhost:8787/docs. `./run.sh --personal` starts a private copy with no
rate limits or telemetry; it refuses to run in production.

| Command | What it does |
|---|---|
| `make test` | Lint and all unit tests |
| `make parity` | Check that the Python and TypeScript engines agree |
| `make e2e` | Browser tests, desktop and phone sizes |
| `make build` | Production web build in `frontend/dist` |
| `make apk API_BASE=https://host/api/v1` | Android debug app (needs JDK 21 and Android SDK 36) |
| `make effects` | Test and rebuild the visual effects (needs Blood 0.0.28) |
| `make blood` | Tests for the Blood prototype (needs Blood 0.0.28) |
| `make clean` | Delete build output |

To host it, see [`DEPLOY.md`](DEPLOY.md).

---

## How it is built

```
  React · TypeScript · Vite (installable web app, Capacitor shell for Android)
    ├─ @astra/core    the engine on your device: chart, tarot, timing, sound seed
    ├─ Resonarium     geometry and sound (canvas, Web Audio)
    └─ rite.wasm      visual effects, written in Blood
          │  /api/v1/*
  FastAPI · Python 3.12
    ├─ ephemeris.py   Swiss Ephemeris, the reference engine
    ├─ tarot, forecast, synastry, predictive, advanced
    └─ ai.py          optional AI for written readings
          │
  parity/             saved answers both engines must match
```

- `backend/`: the API, the reference engine and the AI routing
- `frontend/`: the app; `android/` is the Android shell, `e2e/` the browser tests
- `packages/astra-core/`: the on-device engine
- `parity/`: the saved answers
- `resonarium/`: the seed engine behind the sound, in Python and JavaScript
- `effects/`: the visual effects. The built file is committed, so building the app does not need Blood
- `ops/`, `landing/`: deploy scripts and the landing page
- `docs/`: design notes and history. Older files describe the earlier paid version

The chart and tarot engines never use AI, and Blood draws visuals only.

### Two engines, one answer

`backend/tools/gen_parity_vectors.py` writes the Python engine's output to
`parity/`. The TypeScript engine must reproduce it within the limits in
`parity/tolerance.contract.json`. Tarot draws match exactly. Planet positions
match within a set tolerance, because the two use different astronomy libraries.
Never edit `parity/` or loosen a tolerance to make a test pass.

---

## Written readings

The chart, cards and timing never need AI. For longer prose there are three ways:

1. **Your own AI app.** "Ask with my AI app" hands the prompt to the AI app you already use. Nothing to set up.
2. **A model on your computer.** Run the backend with Ollama or kgirl.
3. **No AI.** The app writes a reading from your chart with built-in text.

In development you can also set a cloud key. **A production server refuses to
start if a paid AI key is set**, so a public copy can never run up a bill. Image
rendering for deck art needs an OpenAI key, so it works only in private copies;
the art prompts work everywhere.

[`docs/chatgpt-plan.md`](docs/chatgpt-plan.md) covers using a ChatGPT plan inside
the app. That is research, not a feature yet.

---

## Settings

All optional for local use. Put them in `backend/.env`, which git ignores.

| Variable | Default | Purpose |
|---|---|---|
| `AAE_ENV` | unset, meaning production | `development` for local work; `make dev` sets it |
| `AAE_CORS` | `*` | Web addresses allowed to call the API. Production needs an exact list |
| `AAE_PERSONAL_MODE` | off | Private copy: no rate limits or telemetry. Refused in production |
| `AAE_DEV_TOKEN` | unset | Opens the admin pages, outside production only |
| `SE_EPHE_PATH` | unset | Folder of Swiss Ephemeris files. Without it, a built-in model is used |
| `AAE_AI_PROVIDER` | `auto` | Which AI writes readings; `auto` tries local models first |
| `AAE_OLLAMA_URL`, `AAE_OLLAMA_MODEL` | see `ai.py` | Local Ollama server and model |
| `AAE_AI_API_KEY`, `AAE_ANTHROPIC_API_KEY`, `AAE_OPENAI_API_KEY`, `ELEVENLABS_API_KEY` | unset | Paid cloud services, outside production only |

`/api/health` shows which AI is in use.

---

## Contributing

Work on a branch and open a pull request. CI runs the unit tests, the parity
check, the browser tests, a secret scan and CodeQL. The Blood job also runs but
may fail without blocking. [`CLAUDE.md`](CLAUDE.md) lists the project rules.

## License

AGPL-3.0, see [LICENSE](LICENSE). Interpretation is symbolic and reflective: a
mirror for self-inquiry, not prediction.
