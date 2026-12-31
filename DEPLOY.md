# Deploying Blood Rite with Docker

Two stacks are provided:

| File | Frontend | Use |
|------|----------|-----|
| `docker-compose.yml` | built bundle served by **nginx** | production-style / demo |
| `docker-compose.dev.yml` | **Vite dev server** on node:20 (hot-reload) | local development |

Both build the **backend** from `backend/Dockerfile` (FastAPI · Python 3.12) and
persist its SQLite data (`telemetry.db`) in the `backend-data`
volume. The dev stack additionally sidesteps the "host Node 18 is too old for
Vite 8" problem by running Node 20 inside a container.

Prerequisites: Docker Engine + Compose v2 (`docker compose version`).

---

## 1. Configure

```bash
cp .env.example .env
```

Everything in `.env` is optional — with nothing set, the app runs fully and the
AI layer falls back to the on-device offline reflection. Compose reads `.env`
automatically. Key variables:

| Variable | Meaning | Default |
|----------|---------|---------|
| `WEB_PORT` | host port for the web app — same in dev & prod | `5173` |
| `AAE_ENV` | `development` or `production` (refuses to start if it is unsafe, see "Hardening for real production") | `development` |
| `AAE_AI_PROVIDER` | `auto` / `ollama` / `openai` / `kgirl` | `auto` |
| `OLLAMA_HOST` | Ollama endpoint the backend calls | `http://host.docker.internal:11434` |
| `AAE_OLLAMA_MODEL` | quick model | `qwen2.5:3b` |
| `AAE_AI_API_KEY`, `ELEVENLABS_API_KEY` | paid keys, for local use only. Production refuses to start with one | empty |
| `SE_EPHE_PATH` | Swiss Ephemeris `.se1` files path | empty (Moshier) |

### Ollama

`OLLAMA_HOST` is the single knob for local models. The backend runs in a
container, so `localhost` there is the container, not your machine — the default
`http://host.docker.internal:11434` reaches an Ollama running on the host (both
compose files map `host.docker.internal` via `extra_hosts`). Alternatives:

- Ollama as its own container/service → `OLLAMA_HOST=http://ollama:11434`.
- Remote Ollama box → `OLLAMA_HOST=http://10.0.0.5:11434`.

`OLLAMA_HOST` is wired to what the code reads (`AAE_OLLAMA_URL`) inside compose,
so you only ever set `OLLAMA_HOST`.

---

## 2. Development (hot-reload)

```bash
docker compose -f docker-compose.dev.yml up --build
```

- App → **http://localhost:${WEB_PORT:-5173}**
- API docs (Swagger) → **http://localhost:8787/docs**

`./backend` and `./frontend` are bind-mounted, so source edits reload live
(uvicorn `--reload`, Vite HMR). `node_modules` lives in a named volume, so the
host's Node-18-built modules never shadow the container's. First `up` installs
deps (slower); later starts are fast.

Stop: `Ctrl-C`, then `docker compose -f docker-compose.dev.yml down`.

---

## 3. Production-style (nginx)

```bash
docker compose up --build          # add -d to detach
```

- App → **http://localhost:${WEB_PORT:-5173}** (same port as dev)
- Landing page → **http://landing.localhost:${WEB_PORT:-5173}**
- `/api/*` is reverse-proxied by nginx to the backend (SSE streaming for
  `/api/ai-ask-stream` is unbuffered); the backend port is **not** published.

The frontend image is a multi-stage build (`node:20` builds the PWA →
`nginx:alpine` serves `dist`). It waits for the backend's healthcheck before
starting so the `/api` upstream is always resolvable.

### 3.1 Deploy layout — two origins (M4, decided 2026-08-11)

One nginx, one image, **two hostnames**:

| host | serves | root in image |
|---|---|---|
| `astra-arcana.com` (+ `www`) | the marketing landing page | `/usr/share/nginx/landing` |
| `app.astra-arcana.com` | the PWA + `/api/*` proxy | `/usr/share/nginx/html` |

The app block is also `default_server`, so an unrecognised `Host` — and a plain
local `docker compose up` — still reaches the app exactly as before.

**Why not one host with the app at `/app/`?** Two independent blockers, both
documented at the top of `frontend/nginx.conf`:

1. The app's service worker registers with **scope `/`**. It would own the
   whole origin and answer navigations to `/` from its precached shell,
   swallowing the landing page for every returning visitor.
2. `frontend/dist` is also Capacitor's `webDir`, bundled inside the **signed**
   APK and served from the WebView's root. Rebasing Vite to `/app/` makes the
   APK fetch `/app/assets/*` against a root with no such prefix.

Separate origins also keep the app's "zero off-origin requests" invariant
(`no-external.spec.ts`) out of reach of anything later added to the pitch.

⚠️ **Installed apps link to the apex.** Android app 1.0.10 and earlier open
`https://astra-arcana.com/#support`, and that address cannot be changed in
copies already installed. Keep the landing page at the apex and keep its
`#support` anchor.

**DNS (Cloudflare, proxied — the D4 ratified posture):**

```
A     astra-arcana.com       <vps-ipv4>    proxied
A     app.astra-arcana.com   <vps-ipv4>    proxied
A     www.astra-arcana.com   <vps-ipv4>    proxied
```

Universal SSL covers the apex and one subdomain level, so all three are
covered with no cert work. Set SSL mode **Full (strict)** with an origin
certificate, or Full with the origin behind the firewall; nginx listens on
plain 80 and Cloudflare terminates TLS. Add a redirect rule for
`www` → apex if you want a single canonical name — it is deliberately *not*
done in nginx, to keep the header drift-lock reading one block per host.

Publish the web container on a port Cloudflare will talk to — set `WEB_PORT=80`
on the host (the `5173` default is a local-dev convenience, not a prod value).

**Firewall the origin — this is a budget control, not just hygiene.** Both
hostnames resolve to the same IP and the app is the default server, so anyone
hitting the raw IP reaches the app while bypassing Cloudflare. That matters
more than usual here: with `AAE_TRUST_PROXY=1`, `backend/clientip.py` believes
`CF-Connecting-IP`, so a direct-to-origin caller can forge that header and mint
themselves an unlimited number of per-IP budget buckets. Restrict 80/443 to
Cloudflare's published ranges.

For the record on why the per-IP buckets work at all through two hops: nginx
rewrites `X-Forwarded-For` but passes `CF-Connecting-IP` through untouched, and
`client_ip()` prefers it precisely because it is a single address that does not
shift when the proxy chain grows a link.

With two origins, set `AAE_CORS` to the **app** origin **and the Android
WebView's origin**:

```
AAE_CORS=https://app.astra-arcana.com,https://localhost
```

The landing page never calls the API, so it is deliberately absent. The
`https://localhost` entry is not a development leftover: Capacitor serves the
APK's bundle from that origin (`androidScheme: "https"`), so every request the
Android app makes carries `Origin: https://localhost`. Omit it and the app's
API calls fail CORS — which presents as the app silently falling back to
on-device compute, not as an error.

### 3.2 The live infrastructure (provisioned 2026-08-11)

| | |
|---|---|
| origin | Hetzner Cloud `astra`, cpx22 (2 vCPU / 4 GB / 80 GB), `nbg1` Nuremberg |
| OS | Ubuntu 24.04 LTS · Docker + compose plugin · 2 GB swap · root login and password auth disabled |
| access | `ssh -i ~/.ssh/astra_hetzner astra@$ORIGIN_IP` |
| firewall | Hetzner `astra-edge` — 22 from the operator's IP; 80/443 from Cloudflare ranges only |
| backups | on, +20%, nightly 14–18 UTC |
| DNS | Cloudflare zone `astra-arcana.com`, **active**; `aryanna`/`camilo.ns.cloudflare.com` set at Namecheap |
| records | `@`, `www`, `app` → the origin, all **proxied** (origin IP not public) |

**The origin's IP is deliberately not written down in this repo.** Every DNS
record is proxied so the address stays unpublished, and this repo is public —
the Hetzner firewall is the real control, but naming the address here would
discard a layer of defence for nothing. It lives in `ops/origin.env`
(gitignored) and in the Hetzner console:

```bash
cp ops/origin.env.example ops/origin.env   # then fill in ORIGIN_IP
```

Reproduce or amend with the two scripts in `ops/`. Both **preflight by default
and change nothing** until given `--create` / `--apply`:

```bash
ops/provision_hetzner.sh          # then --create
ops/cloudflare_dns.sh             # then --apply
```

Namecheap's email-forwarding `MX` + SPF `TXT` records were imported by
Cloudflare's scan and **deliberately kept** — deleting them silently breaks
mail for the domain.

### ⚠️ 3.3 TLS to the origin — unresolved, and it will 502

Cloudflare's SSL mode for the zone is **`full`**, which means Cloudflare
connects to the origin over **HTTPS on 443**. `frontend/nginx.conf` listens on
**80 only**. Nothing is broken today because nothing is deployed yet — but the
moment the stack comes up, every request becomes a 502 until this is resolved.
`ops/cloudflare_dns.sh` deliberately does **not** touch the ssl setting, so the
choice stays explicit rather than being made silently by a script.

Pick one before deploying:

1. **Origin certificate + a 443 listener** (recommended). Generate a Cloudflare
   Origin CA cert, mount it into the frontend container, add `listen 443 ssl` to
   the app server block, publish 443 in `docker-compose.yml`. Then Cloudflare
   can be set to `strict`. Adding a second listener means re-checking
   `backend/tests/test_edge_headers.py`, which gates the header set per server
   block.
2. **`ssl=flexible`** — Cloudflare talks HTTP to the origin. Works with today's
   config and no code change, but traffic between Cloudflare and the origin
   crosses the public internet in clear text. The Hetzner firewall limits *who*
   can reach the origin, not whether the hop is encrypted. Acceptable only as a
   short bring-up step: birth details would cross that hop unencrypted.

### Two Hetzner facts worth knowing before you buy anything

- **The price list is not a stock list.** `GET /server_types` quotes types the
  API cannot place: `cx23`/`cx33` list at \$6.49/\$8.99 and are provisionable in
  **no** EU location, and `fsn1` reported zero available types of any kind. The
  only reliable signal is `GET /datacenters` →
  `datacenters[].server_types.available` (a list of type IDs). Without checking
  it, the first symptom is `error during placement` from the create call, after
  the SSH key and firewall already exist. `ops/provision_hetzner.sh` checks it
  in preflight for exactly this reason.
- **Prices are USD**, despite the EU locations — confirm with `GET /pricing` →
  `currency`. US locations cost roughly **5.8×** EU for equivalent specs
  (cpx21 \$37.49 vs a 4 GB EU box at \$22.99).

### Hardening for real production

```dotenv
AAE_ENV=production
AAE_CORS=https://app.example.com,https://localhost
```

With `AAE_ENV=production` the backend refuses to start when:

- a paid AI key is set. Every feature is free, so any visitor could spend it
- `AAE_DEV_TOKEN` or `AAE_PERSONAL_MODE` is set
- `AAE_CORS` is missing or `*`

Also:

- Terminate TLS in front (the app already emits HSTS/CSP headers).

---

## 4. Operate

```bash
docker compose ps                 # status + health
docker compose logs -f backend    # follow backend logs
docker compose down               # stop (keeps the data volume)
docker compose down -v            # stop AND delete backend-data (telemetry, and any old receipts)
```

Backend data persists in the `backend-data` volume across `up`/`down`. Rebuild
after dependency changes with `--build`.

---

## 5. Troubleshooting

- **Frontend build fails resolving `@astra/core`** — the frontend image builds
  from the **repo root** (`context: .`, `dockerfile: frontend/Dockerfile`)
  because the build needs `../packages`. Run compose from the repo root.
- **AI always "offline"** — expected with no provider configured. Set
  `OLLAMA_HOST` (and pull a model: `ollama pull qwen2.5:3b`) or `AAE_AI_API_KEY`.
- **Ollama unreachable from the container** — confirm Ollama listens on all
  interfaces (`OLLAMA_HOST=0.0.0.0 ollama serve`) so `host.docker.internal` can
  reach it; on native Linux the `extra_hosts` gateway mapping is what resolves it.
- **Backend exits immediately in production** — that is the startup guard. The
  log names the setting to fix.
- **Port already in use** — change `WEB_PORT` (applies to both dev and prod) or
  the backend `8787:8787` mapping (dev).

---

## 6. Secret rotation runbook (Phase 2.3)

Rotate on schedule (quarterly), on any suspected exposure, and always **before
first public deploy**.

| Secret | Rotate with | Blast radius |
|---|---|---|
| `AAE_DEV_TOKEN` | `openssl rand -hex 24` → `backend/.env` → restart | Only your own access to the admin pages. Never set in production: the server refuses to start. |
| `AAE_ANTHROPIC_API_KEY` | Anthropic console → revoke old, issue new → `dev.py ai set` → `ai check` | None (server-side only). |
| `AAE_OPENAI_API_KEY` | OpenAI dashboard → revoke old, issue new → `.env` → restart | None (server-side only). |
| `ELEVENLABS_API_KEY` | ElevenLabs dashboard → `.env` → restart | None. |

After any rotation: restart the backend (env is read at boot) and verify the old value is dead (a request
bearing it must fail). Secrets live **only** in `backend/.env` (gitignored)
or the host's secret store — never in images, compose files, or the repo.

**Drill log:** 2026-07-20 — `AAE_SECRET` + `AAE_DEV_TOKEN` rotated per this
runbook; old dev token verified dead (`/api/admin/stats` → 403), new token
live (200), smoke 24/24 green. API keys (Anthropic/OpenAI/ElevenLabs) rotate
at their consoles as part of the pre-deploy sweep.

---

## 7. Backups & restore drill (Phase 3.5)

All server-side state lives in two places (the browser side is covered by the
Library's Vault export):

- `backend/data/*.db` — telemetry counters, plus `receipts.db` on servers that
  ran the old paid version (keep it: it is the record of past orders)
- `backend/.env` — the secrets

`backend/tools/backup.py` gathers both into one tar.gz and encrypts it
(Fernet: AES-128-CBC + HMAC-SHA256; key derived from a passphrase via scrypt
with a random per-file salt). The output is safe to copy off-box — a
truncated or tampered file fails the HMAC on restore instead of restoring
garbage. Keep the passphrase in the host's secret store as
`AAE_BACKUP_PASSPHRASE`, **never** in the repo or the backup itself; losing it
means losing the backups.

```bash
# create — writes backups/aae-backup-<utc-timestamp>.enc
AAE_BACKUP_PASSPHRASE=… backend/.venv/bin/python backend/tools/backup.py create --out backups/

# restore — decrypts into a directory (inspect before overwriting live state)
AAE_BACKUP_PASSPHRASE=… backend/.venv/bin/python backend/tools/backup.py restore backups/aae-backup-<ts>.enc --into /tmp/restore

# drill — in-memory round-trip self-check, touches nothing
AAE_BACKUP_PASSPHRASE=… backend/.venv/bin/python backend/tools/backup.py drill
```

`backups/` and `*.enc` are gitignored. Schedule `create` with a **systemd
timer** (or cron) on the host and push the resulting file to encrypted
off-box storage:

```ini
# /etc/systemd/system/aae-backup.service   (Type=oneshot)
[Service]
Type=oneshot
Environment=AAE_BACKUP_PASSPHRASE=…            # or EnvironmentFile= a 600 file
WorkingDirectory=/opt/astra
ExecStart=/opt/astra/backend/.venv/bin/python backend/tools/backup.py create --out /var/backups/astra
ExecStartPost=/usr/local/bin/ship-offbox.sh   # rclone/rsync to remote

# /etc/systemd/system/aae-backup.timer
[Timer]
OnCalendar=daily
Persistent=true
[Install]
WantedBy=timers.target
```

**Restore drill log:** 2026-07-20 — performed against live state (receipts.db,
telemetry.db, .env). `create` → `restore` into a temp dir → both DBs opened
as valid SQLite (`pragma integrity_check` = `ok`; 1 and 5 tables), `.env`
byte-identical, and a wrong passphrase correctly rejected on restore
(`ValueError: decryption failed`). The `drill` subcommand (in-memory
round-trip + wrong-passphrase check) is wired into CI via
`tests/test_backup.py`. Re-run the on-host drill after the first staging
deploy against real production volumes.
