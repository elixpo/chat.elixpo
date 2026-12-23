# The API for Crumb in a terminal

A person signs in the Crumb on their own computer with their chat.elixpo account. It then uses the models of their plan, pays with their credits, and can go on with a code session from the website. Base address: `https://chat.elixpo.com/api/crumb/v1`. Code: `src/lib/code/devices.ts`, `gateway.ts` and `export.ts`.

## Signing in

This is the device flow of RFC 8628.

1. `POST /device/authorize` with `{"client_name", "device_name"}` as JSON. The answer has `device_code`, `user_code`, `verification_uri`, `verification_uri_complete`, `expires_in` (600) and `interval` (5). `device_name` is a label for the person, at most 60 characters.
2. The person opens the address, compares the code and says yes.
3. `POST /device/token` with `grant_type=urn:ietf:params:oauth:grant-type:device_code` and `device_code`, as JSON or a form. It answers 400 with `{"error"}` until then: `authorization_pending`, `slow_down` (wait 5 seconds longer from now on), `access_denied` or `expired_token`. Then it answers once with `access_token`, `token_type`, `expires_in` and `scope`.

A token starts with `crumb_`, lasts 90 days and is stored here only as a hash. There is no refresh token. A person can have 20 terminals and signs them out in Settings, under Account.

## Requests

All need `Authorization: Bearer <token>`.

| Request | Answer |
|---|---|
| `GET /me` | `user.name`, `plan`, `credits.daily`, `credits.extra`, `scope` |
| `DELETE /device` | Signs out the token that asks |
| `GET /models` | The packs and named models of the plan that support tools, each with `name`, `context_window` (may be null) and `capabilities` (`tools`, `vision`, `reasoning`) |
| `POST /chat/completions` | OpenAI format, with `tools` and `stream`. The usage comes in the last event when the provider sends it |
| `GET /sessions` | Up to 100 code sessions: `id`, `title`, `repo`, `branch`, `status`, `updated_at_ms` |
| `GET /sessions/{id}/export` | One Crumb session file, version 1 |

Errors are `{"error": {"code", "message"}}`, except from `/device/token`. A 429 has `Retry-After`.

| Status | Meaning |
|---|---|
| 400 | The model or the request is not valid |
| 401 | The token is missing, too old or signed out |
| 402 | Too few credits, or the model needs a higher plan |
| 404 | No such session, also when it belongs to someone else |
| 409 | The session is still working |
| 413 | A chat request over 4 MiB |
| 502, 503 | The model or its provider failed (`upstream_error`). A 401 or 402 is always about the caller, never about our account with the provider |
| 429 | Over 120 chat requests a minute, or 30 exports in ten minutes |

## What an export holds

- The person's requests and the text of the answers, with known kinds of keys removed. The newest turns are kept when it is over 3.5 MiB.
- For a GitHub session, the repository, the branch and the commit. After a push, these are the pushed ones.
- The list of changed files, and a note when changes were not pushed. The changes themselves are not in it.
- Not in it: what the tools printed, and any key.
