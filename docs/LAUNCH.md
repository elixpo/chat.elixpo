# Going live

Do these in order. Nothing here has been done yet.

1. **Pollinations key.** Set a working `POLLINATIONS_API_KEY`. The one in the encrypted `.env` is rejected with HTTP 401.
2. **Database.** Follow "First production run" in `migrations/README.md`, then `npm run db:migrate:prod`. Export a backup first: `npx wrangler d1 export elixpochat --remote --output backup.sql`.
3. **Storage.** Follow [STORAGE.md](STORAGE.md).
4. **Accounts.** Register the redirect `https://chat.elixpo.com/api/auth/callback`. Add a webhook to `/api/webhooks/accounts` for `user.updated`, `user.deleted` and `app.revoked`, and set `ELIXPO_ACCOUNTS_WEBHOOK_SECRET`.
5. **Payments.** Confirm the prices in `src/lib/billing/plans.ts`. Create the `chat` product in Elixpo Pay, send `billing/catalog.json` to its `POST /v1/sync`, add a webhook to `/api/webhooks/pay`, and set `ELIXPO_PAY_API_KEY` and `ELIXPO_PAY_WEBHOOK_SECRET`.
6. **Mail.** Create the welcome and plan templates, and set `MAILS_SIGNING_SECRET`, `MAILS_WELCOME_URL` and `MAILS_PLAN_URL`.
7. **Cron.** Set `CRON_SECRET`. The model list then refreshes every six hours.
8. **Model pull requests.** In the repository settings, allow Actions to create pull requests.
9. **Deploy.** `npm run preview` first, then `npm run deploy`.
10. **Check with real models.** One search, one image, one artifact, one dictation, one payment in test mode.
