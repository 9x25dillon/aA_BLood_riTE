# Blood Rite: one command per job. `make` lists them.
# Every target installs what it needs first, and all are safe under `make -j`.

SHELL := bash
.DEFAULT_GOAL := help

# Use a side-by-side Node 22 and JDK 21 when present, so the system versions
# stay as they are. Otherwise Node comes from PATH and Java from JAVA_HOME.
TOOLCHAIN ?= $(HOME)/.local/share/astra-toolchain
ifneq ($(wildcard $(TOOLCHAIN)/node22/bin/node),)
export PATH := $(TOOLCHAIN)/node22/bin:$(PATH)
endif
JDK21 ?= $(or $(lastword $(sort $(wildcard $(HOME)/.jdks/jdk-21*))),$(JAVA_HOME))
ANDROID_SDK ?= $(or $(ANDROID_HOME),$(HOME)/Android/Sdk)

PY    := .venv/bin/python
VENV  := backend/.venv/.astra-stamp
CORE  := packages/astra-core/node_modules/.astra-stamp
FRONT := frontend/node_modules/.astra-stamp
SEED  ?= $(shell date +%s)
BLOOD_VERSION := 0.0.28

.PHONY: help setup dev test lint test-backend evals gazetteer test-core \
        test-frontend resonarium parity parity-vectors parity-boundary \
        parity-property parity-ratchet e2e build apk effects blood clean ports-free

help: ## List the commands
	@grep -hE '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  make %-8s %s\n", $$1, $$2}'

# --- Setup -------------------------------------------------------------------

setup: $(VENV) $(CORE) $(FRONT) ## Install backend, engine and frontend dependencies

$(VENV): backend/requirements.txt
	cd backend && if command -v uv >/dev/null; then \
	  { [ -x $(PY) ] || uv venv --seed --python 3.12 .venv; } && uv pip install --python $(PY) -r requirements.txt ruff; \
	else \
	  { [ -x $(PY) ] || python3.12 -m venv .venv; } && $(PY) -m pip install -r requirements.txt ruff; \
	fi
	@touch $@

$(CORE): packages/astra-core/package-lock.json
	cd packages/astra-core && npm ci
	@touch $@

$(FRONT): frontend/package-lock.json
	cd frontend && npm ci
	@touch $@

# --- Run ---------------------------------------------------------------------

# run.sh force-kills whatever holds these ports, and Playwright would silently
# test a server left over from another checkout. Stop and say so instead.
ports-free:
	@busy=$$(ss -Hltnp 'sport = :8787 or sport = :5173'); \
	if [ -n "$$busy" ]; then echo "Port 8787 or 5173 is already in use. Stop that program first:"; echo "$$busy"; exit 1; fi

dev: setup ports-free ## Start backend (:8787) and frontend (:5173); Ctrl-C stops both
	./run.sh

# --- Checks ------------------------------------------------------------------

test: lint test-backend evals gazetteer test-core test-frontend resonarium ## Lint and all unit tests

lint: $(VENV)
	cd backend && .venv/bin/ruff check .

test-backend: $(VENV)
	cd backend && AAE_ENV=test $(PY) -m pytest -q

evals: $(VENV)
	cd backend && AAE_ENV=test $(PY) -m evals.runner

gazetteer: $(VENV)
	cd backend && $(PY) tools/gen_gazetteer.py --check

test-core: $(CORE)
	cd packages/astra-core && npm run typecheck && npm test

test-frontend: $(FRONT) $(CORE)
	cd frontend && npm test

resonarium: $(VENV)
	backend/$(PY) -m unittest discover -s resonarium/tests

parity: parity-vectors parity-boundary parity-property parity-ratchet ## Prove the Python and TypeScript engines agree

parity-vectors: $(VENV)
	cd backend && $(PY) tools/gen_parity_vectors.py --check

parity-boundary: $(VENV) $(CORE)
	cd backend && $(PY) tools/parity_boundary.py

parity-property: $(VENV) $(CORE)
	cd backend && $(PY) tools/parity_property.py --n 2000 --seed $(SEED)

parity-ratchet: $(VENV)
	cd backend && $(PY) tools/check_tolerance_ratchet.py

e2e: setup ports-free ## Browser tests, desktop and phone sizes
	cd frontend && npx playwright install chromium && npm run e2e

# --- Build -------------------------------------------------------------------

build: $(FRONT) $(CORE) ## Production web build in frontend/dist
	cd frontend && npm run build

apk: $(FRONT) $(CORE) ## Debug APK: make apk API_BASE=https://host/api/v1
	@[ -n "$(API_BASE)" ] || { echo "Set API_BASE to a backend the phone can reach, e.g. make apk API_BASE=https://host/api/v1"; exit 1; }
	@"$(JDK21)/bin/java" -version 2>&1 | grep -q 'version "21' || { echo "JDK 21 not found. Run: make apk JDK21=/path/to/jdk21"; exit 1; }
	@[ -d "$(ANDROID_SDK)/platforms/android-36" ] || { echo "Android SDK 36 not found in $(ANDROID_SDK). Set ANDROID_SDK."; exit 1; }
	cd frontend && VITE_READER_MODE=1 VITE_API_BASE="$(API_BASE)" npm run build && ASTRA_WEBVIEW_DEBUG=1 npx cap sync android
	cd frontend/android && JAVA_HOME="$(JDK21)" ANDROID_HOME="$(ANDROID_SDK)" sh ./gradlew --no-daemon assembleDebug
	@ls -lh frontend/android/app/build/outputs/apk/debug/*.apk

# Not part of `test` or `build`: Blood is pre-alpha and the app does not use it.
blood effects: export PATH := $(PATH):$(HOME)/.blood/bin
effects: ## Test and rebuild the app's visual effects (needs Blood 0.0.28)
	@command -v blood >/dev/null || { echo "Blood is not installed. You only need it to change effects/; the app uses the committed build."; exit 1; }
	@blood --version 2>&1 | grep -qF "$(BLOOD_VERSION)" || { echo "Need Blood $(BLOOD_VERSION), found: $$(blood --version 2>&1 | head -1)"; exit 1; }
	cd effects && blood test && blood build rite.root -o ../frontend/src/effects/rite.wasm --emit cdylib --target wasm32-unknown-unknown --opt z
	chmod 644 frontend/src/effects/rite.wasm

blood: ## Test the Blood tarot prototype (needs Blood 0.0.28)
	@command -v blood >/dev/null || { echo "Blood is not installed. This prototype needs version $(BLOOD_VERSION)."; exit 1; }
	@blood --version 2>&1 | grep -qF "$(BLOOD_VERSION)" || { echo "Need Blood $(BLOOD_VERSION), found: $$(blood --version 2>&1 | head -1)"; exit 1; }
	cd prototypes/blood-draw && blood test

clean: ## Delete build output (keeps dependencies, data and .env files)
	rm -rf frontend/dist frontend/dev-dist frontend/test-results frontend/playwright-report
	rm -rf frontend/android/build frontend/android/app/build frontend/android/.gradle
	find backend resonarium -name .venv -prune -o \( -name __pycache__ -o -name .pytest_cache -o -name .ruff_cache \) -type d -prune -exec rm -rf {} +
