# Can readers use their own ChatGPT plan?

Research only, no code. Read on 30 December 2026 from OpenAI's
[Sign in with ChatGPT docs](https://developers.openai.com/siwc/llms.txt).
It is a preview, so check again before building.

## Short answer

| Where Blood Rite runs | Possible? |
|---|---|
| On the reader's own computer (`make dev` or `./run.sh`) | **Yes, now.** Open-source, locally hosted apps are what this is for |
| The hosted website | **Not without OpenAI's agreement.** Remotely hosted apps go through an interest form |
| The Android app | **Not as documented.** See below |
| Any copy, with no setup | **Already works:** "Ask with my AI app" hands the prompt to ChatGPT and takes the reply back by paste |

**Recommendation:** keep "Ask with my AI app" for everyone. If you want the
direct version, build it for local copies only, as an optional way to write
readings. Send the interest form if you want it on the website.

## What it does

A reader with ChatGPT **Plus or Pro** signs in with OpenAI and lets the app use
their plan. The app gets a token and calls OpenAI's Responses API with it. Usage
counts against their plan, not ours. It does not open their chats or API keys.

For Plus, the five-hour limit is shared by every app they connect. They can cap or
remove each app at <https://chatgpt.com/settings/usage>.

## Our client ID

**Never reuse another app's client ID**, including Codex's.

There is nothing to request in advance for the open-source route. The first
sign-in uses the public starting value `dynamic_agent_client` with our own app
name, `Blood Rite`. OpenAI then returns a new client ID for that reader and
workspace. The app saves that ID and uses it from then on. There is no client
secret.

The hosted route is different: one client ID, registered on OpenAI's dashboard and
reviewed. That dashboard page is only open to selected partners today.

## How sign-in works on a local copy

1. Create a random ID for this computer once and keep it (`ext_agent_host_id`,
   for example `urn:uuid:…`). It must not contain an email or name.
2. Listen on `http://127.0.0.1:<port>/auth/callback`. It has to be `127.0.0.1`, not
   `localhost`. The port may change between sign-ins; the path may not.
3. Open the system browser at `https://auth.openai.com/api/accounts/authorize` with
   PKCE, a fresh `state` and `nonce`, and these scopes: `openid profile email
   offline_access resource.invoke chatgpt.tokens.use.direct`.
4. Check `state`, then trade the code for tokens.
5. Verify the ID token, and check that `chatgpt.tokens.use.direct` was granted. A
   reader can sign in and still say no to plan use.

Access tokens last one hour. Refresh tokens last 30 days, and each refresh replaces
the old one, so only one refresh may run at a time.

## Limits that affect our readings

- Requests must send `store: false` and `stream: true`.
- `temperature`, `top_p`, `max_output_tokens`, `metadata` and `user` are rejected.
  Length has to be asked for in the prompt.
- System messages are rejected; use `instructions`.
- **No image generation**, so deck art cannot use it.
- The model list comes from the reader's account. Do not hard-code a model.
- A reading counts as finished only on `response.completed`. A usage limit can
  arrive in the middle of one, so the offline reading must still take over.

## Against our rules

| Rule | Fits? |
|---|---|
| Everything stays free | Yes, if it is optional and every reading still works without it. Blood Rite charges nothing, but the reader needs their own Plus or Pro plan |
| No accounts | **Your decision.** Blood Rite would have no account of its own, but the reader signs in to OpenAI and the app holds their tokens |
| Chart and tarot engines stay AI-free and offline | Yes. Only the written reading would use it |
| "Symbolic mirror" disclaimer | Must be added to these replies like every other |
| No secrets in the repo | Yes. No client secret exists; tokens stay on the reader's computer |
| Production refuses paid AI keys | Yes. This is a reader's token, not our key. Keep the check as it is, and do not offer this in production |

## Why not Android

The open-source sign-in only returns to a `127.0.0.1` address on the same device.
OpenAI's Android guide uses a different method, an app link with a registered and
reviewed client. A phone app could in theory listen on `127.0.0.1`, but the docs
do not describe it, so treat it as unsupported until OpenAI says otherwise.
OpenAI also says not to sign in inside a web view, which is what our app is.

## If you decide to build it

1. Put it in the local backend, not the browser. OpenAI says to keep tokens out of
   browser storage.
2. Store tokens in a file only the reader can open (`0600`), outside the repo.
   Never log them.
3. Add it to `backend/ai.py` as one more provider that is never chosen
   automatically, and refuse it when `AAE_ENV` is production.
4. Follow OpenAI's wording: **Continue with ChatGPT** on the button, **Using
   ChatGPT plan** while it is in use, and a **Manage usage** link.
5. On sign-out, cancel the token with OpenAI, then delete the file.
6. Test with a fake server. Unit tests must still never reach a real model.

## Questions for OpenAI

- Does a free, open-source app that we host count as open source, or as remotely
  hosted? The docs point to the interest form.
- Is a `127.0.0.1` callback allowed from an Android app?

## Pages used

[Quickstart](https://developers.openai.com/siwc/quickstart) ·
[Client IDs](https://developers.openai.com/siwc/request-client-id) ·
[Plan usage for open source](https://developers.openai.com/siwc/token-sharing-open-source) ·
[Sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) ·
[Accounts and sessions](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions) ·
[Models](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) ·
[Limits](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) ·
[Tokens](https://developers.openai.com/siwc/token-sharing-open-source/token-reference) ·
[Android and iOS](https://developers.openai.com/siwc/native-mobile) ·
[Design rules](https://developers.openai.com/siwc/ui-ux-guidelines)
