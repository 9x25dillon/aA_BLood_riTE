<h1 align="center">🩸 Blood Rite</h1>

<p align="center"><i>Read the sky. Draw the cards. Know your timing.</i></p>

<p align="center">
  <img src="docs/screenshots/17-resonarium-torus.png" alt="The Resonarium as a 4D torus inside a bronze zodiac rim" width="44%">
  &nbsp;
  <img src="docs/screenshots/18-resonarium-dial.png" alt="The Resonarium as a flat dial: birth chart inside, today's planets outside" width="44%">
</p>

<p align="center">A free astrology and tarot app that works out your real chart, then lets you watch and hear it move.<br>
No payments, no accounts, no ads. It works offline.</p>

<p align="center"><a href="https://github.com/9x25dillon/aA_BLood_riTE/actions/workflows/ci.yml"><img src="https://github.com/9x25dillon/aA_BLood_riTE/actions/workflows/ci.yml/badge.svg" alt="CI"></a></p>

## What's inside

The app is a dial of eight chapters.

| Chapter | What you do there |
|---|---|
| **I · Chart** | See your birth chart: planets, houses, angles and aspects. Tap anything for its meaning |
| **II · Reading** | Draw tarot weighted by your chart. Every card says why it came up |
| **III · Timing** | Look ahead: transits, eclipses, progressions and solar returns. Export to your calendar |
| **IV · Relations** | Compare two people: synastry, composite, Davison and a tarot spread for two |
| **V · Depths** | Play the Resonarium. Explore harmonics, midpoints, fixed stars and the Hebrew letters on the torus |
| **VI · Study** | Follow a learning path through your own cards, or compose a course |
| **VII · Studio** | Write art prompts for your own deck |
| **VIII · Library** | Keep readings and a journal on your device. Export them as an encrypted vault |

You will also find gematria, sigils, Life Path, natal arcana and a card for each day.

| | |
|---|---|
| ![The birth chart wheel](docs/screenshots/03-chart-wheel.png) | ![A tarot reading](docs/screenshots/04-reading-arcana.png) |
| ![Upcoming transits](docs/screenshots/05-timing-forecast.png) | ![The Engine Room, home of the Resonarium](docs/screenshots/07-depths.png) |

<p align="center">
  <img src="docs/screenshots/15-mobile-chart.png" alt="The chart on a phone" width="30%">
  &nbsp;&nbsp;
  <img src="docs/screenshots/16-mobile-reading.png" alt="A reading on a phone" width="30%">
</p>

### The Resonarium

Your birth chart holds still while today's planets turn against it, on a 4D torus
or a flat bronze dial. Press play, drag to any date, or jump to the next exact
aspect.

The sound comes from the chart. A planet's position sets its pitch, one octave
per 180° of zodiac, so every major aspect is a musical interval: a sextile is a
major third, a square a tritone, a trine a minor sixth. Your birth planets hold a
chord, the moving planets glide over it, and a bell marks each exact aspect.

> Astrology and tarot here are **mirrors for reflection, not predictions of the
> future.** Nothing here is a life sentence. It is a life poem.

## Your privacy

- **Birth details are never saved on the server.** By default it computes your chart over an encrypted connection, then forgets the details. A test fails the build if they ever reach a log.
- **Offline, everything is worked out on your device:** charts, tarot, timing and relationships.
- **Finding your birthplace makes no network request.** 69,577 cities ship with the app.
- **Usage counts are anonymous.** They never include your chart or your questions.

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

## Contributing

Work on a branch and open a pull request. CI runs the unit tests, the parity
check, the browser tests, a secret scan and CodeQL. The Blood job also runs but
may fail without blocking. [`CLAUDE.md`](CLAUDE.md) lists the project rules.

## Where it came from

Blood Rite was called Astra Arcana and grew out of
[astro_caster](https://github.com/9x25dillon/astro_caster). "Astra" is still the
voice of the readings.

## License

AGPL-3.0, see [LICENSE](LICENSE). Interpretation is symbolic and reflective: a
mirror for self-inquiry, not prediction.
