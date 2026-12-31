# Hand-off — Blood Rite, open edition (repo aA_BLood_riTE)

## Resume here
**Newest close:** 30 December 2026, 20:50 PST · Claude Code / Opus 5.6 · session `2a611e42`
**Where things stand:** Blood Rite is live. The new landing page and free app replaced the old paid
version at 20:29 PST, and everything is on `main` (`af4f526`) with CI green. The Resonarium shows and
sounds a birth chart against the moving sky. The Android app people download is still the old 1.0.10.
Correction to the 29 November hand-off (archived): Edition O and its three paid PDFs are gone, and
the site stayed on Hetzner. The move to this computer was not used.
**Decision needed:** none to keep running. To ship the phone app: `make a signed 1.1.0 release`.
**Start with:**
1. `curl -s https://app.astra-arcana.com/api/v1/health | grep -o '"open_access":true'`: the site is up
   and free.
2. `landing/index.html`: the APK button and source link still point at `astro_caster`. Fix with step 1
   of "Next steps".
3. Ask the owner how the Resonarium feels on the Samsung. "Blood Rite dev" on it has the smooth build.

## Progress track (newest first)
| Date | Session | Shipped (hash / PR) | State after |
|---|---|---|---|
| 2026-12-30 | Opus 5.6 `2a611e42` | Live deploy of `af4f526` | Site is Blood Rite; old version kept for rollback |
| 2026-12-30 | Opus 5.6 `2a611e42` | #15: stutter fix, README, leftovers removed; carried #13 and #14 to main | All on main |
| 2026-12-30 | Opus 5.6 `2a611e42` | #12 one-command build · #13 gothic redesign and new name · #14 Resonarium, cleanup, Blood CI, ChatGPT research | The six phases of the brief are done |
| 2026-12-30 | earlier | `6ec118f` Astra Arcana open edition | New repo, payments removed |
| 2026-11-29 | Opus 5.5 `019f434a` | Edition O in `astro_caster` (#292) | Superseded by the open edition |
| 2026-09-16 and before | various | Sessions 1–42 | `Hand_off-2026-09-16-claude-opus.md` |

## In flight
- **Android release:** debug build works on the Samsung. Left: raise `versionCode` (still 10, same as
  the installed app) and `versionName` in `frontend/android/app/build.gradle`, sign with the owner's
  key, publish. It must be the same key as 1.0.10 or installed copies can't update.
- **ChatGPT plan inside the app:** research only, `docs/chatgpt-plan.md`. The hosted site needs
  OpenAI's agreement. Never reuse another app's client ID.

## Decisions (why things are the way they are)
- 2026-12-30 (owner) **Everything free.** All former Oracle features stay; guarded by
  `backend/tests/test_everything_free.py`.
- 2026-12-30 (owner) **Name:** Blood Rite is the app, Astra is the voice. App id, `aae.*` storage keys
  and the domain keep the old name so installed copies update in place.
- 2026-12-30 **Blood draws visuals only**, and its built file is committed, so nobody needs Blood to
  build the app. CI compares what two builds draw (`effects/same_output.mjs`), because their bytes
  depend on the machine's linker.
- 2026-12-30 **New folder on the server** (`~/blood-rite`), not a pull into `~/astro-aae`: the open
  edition is a separate repo, and the old folder makes rollback one command.
- 2026-12-30 **No AI model on the server.** Readers get built-in text or their own AI app.
- 2026-12-30 (owner) **Keep `receipts.db`**, the record of past orders.

## Dead ends (don't retry without new information)
- Editing any file while `make e2e` runs: Vite reloads the page and unrelated tests time out (8
  failures, 6 of them false).
- Judging smoothness from a desktop browser with a new birth date. The stutter only appeared for births
  over 80 years ago. Measure on the phone, through the WebView's debugging port.
- Comparing Blood builds byte for byte across machines: always differs.
- Merging stacked PRs bottom-up without retargeting: #13 and #14 landed in dead branches, not main.

## Open questions (settle these first)
- Are all Stripe subscriptions cancelled? The site's own records show all three ended. Settle: look in
  the Stripe dashboard.
- Do returning visitors get the new version? Their old copy is cached for about two loads. Settle: open
  the app in a browser that used the old site.
- Does the Resonarium stay smooth with sound on, over many minutes, on the phone? Only short silent
  runs were measured.

## State (verified 20:29–20:50 PST)
- **Repo** (PUBLIC) `main` @ `af4f526`, CI and CodeQL green. The owner's own checkout is 17 commits
  behind; `git pull` there first.
- **Live:** Hetzner, Docker, from `~/blood-rite`. No paid keys, precise planet data, all four hosts 200.
- **Rollback:** `~/rollback-to-paid.sh` on the server.
- **Update:** on the server, `cd ~/blood-rite && git pull && docker compose up -d --build`.
- **Backup:** `~/astra-hetzner-backup` on the owner's computer. It holds old keys; keep it private.
- **SSH** is allowed from one home address. If it times out, run `ops/ssh_allow_my_ip.sh`.
- **Don't delete `~/astro-aae` on the server:** the vibecoder site is served from it.
- **Owner's computer:** the unused `cloudflared` tunnel and Ollama relay services still run.

## Project health
- Checks: PASS 7 · FAIL 0 · SKIP 0 (`checks.sh --run`, 20:47 PST). Browser tests: 242 pass, 20 skip.
- Phone: 58–60 fps, processor half idle, one 50 ms blip.
- Open PRs: 11 from Dependabot (#1–#11). Capacitor 9 (#4, #6, #9) is a major version and must be
  taken together, with a phone test.
- Fragile spots: `ops/deploy_frontend.sh`, `ops/production_report.sh` and the `backup` step of
  `ops/home_host.sh` still use the old server folder. `ops/home_host.sh:23` publishes the server's
  address in this public repo, which DEPLOY.md says to avoid; the firewall is the real protection.
- Cloudflare injects a Web Analytics script. The app blocks it, but it should be switched off.

## Next steps, in order
1. Signed Android release: `make a signed 1.1.0 release`. Then point the landing page's APK button at
   it and the source link at this repo, and deploy (ask first). The license (AGPL) expects the source
   link to match the running version.
2. Owner: revoke the old OpenRouter, Anthropic, OpenAI, ElevenLabs and Stripe keys once rollback is no
   longer wanted, and turn off Cloudflare Web Analytics.
3. Point the three `ops/` scripts at `~/blood-rite` and take the server address out of the repo.
4. Dependabot: small ones together, Capacitor 9 separately.
5. Rewrite or archive the docs that still describe the paid version (`docs/progress` pricing and tome
   files), and the tier wording in code comments.

## One-shot check
    bash ~/.claude/skills/hanoffed/scripts/scan.sh --root ~/aA_BLood_riTE --fetch
    bash ~/.claude/skills/hanoffed/scripts/checks.sh ~/aA_BLood_riTE --run

## Rules that still apply
- `CLAUDE.md` has the seven project rules: everything free, engines AI-free, never edit `parity/`.
- Agents open draft PRs and stop. The owner merges. No force pushes.
- Ask before every deploy, DNS change or firewall change. A past yes covers that one time only.
- Never commit birth data, a person's name, keys or the server's address; the repo is public.
- `agy` is read-only, and never gets `.env` files or keys.
- A setting missing from `docker-compose.yml` `environment:` never reaches the container.
- On the phone, touch only "Blood Rite dev". The owner's real app is separate.

## Vocabulary so far
**memoization**, **rollback** (Opus 5.6, today) · precondition, cascading failure (29 Nov). Full list:
`~/.claude/skills/hanoffed/vocabulary.md`

## Opening prompt for next session (edit the brackets)
> Read `docs/progress/Hand_off.md` and run its one-shot check. Then make a signed Android release
> [version] with my key at [path], and test it on my Samsung, which is unlocked. Open a draft PR for
> the landing page links. Ask before publishing or deploying. When we wrap up: /hanoffed.
