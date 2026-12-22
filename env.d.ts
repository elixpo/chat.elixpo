interface CloudflareEnv {
  DB: D1Database;
  KV: KVNamespace;
  MEDIA: R2Bucket;
  ASSETS: Fetcher;
  APP_URL?: string;
  CORS_ORIGIN?: string;
  POLLINATIONS_API_KEY?: string;
  POLLINATIONS_BASE_URL?: string;
  NEXT_PUBLIC_ELIXPO_ACCOUNTS_CLIENT_ID?: string;
  NEXT_PUBLIC_ELIXPO_ACCOUNTS_BASE_URL?: string;
  ELIXPO_OAUTH_CLIENT_SECRET?: string;
  ELIXPO_ACCOUNTS_WEBHOOK_SECRET?: string;
  ELIXPO_PAY_API_KEY?: string;
  ELIXPO_PAY_BASE_URL?: string;
  ELIXPO_PAY_WEBHOOK_SECRET?: string;
  ELIXPO_PAY_APP?: string;
  MAILS_SIGNING_SECRET?: string;
  MAILS_WELCOME_URL?: string;
  MAILS_PLAN_URL?: string;
  CRON_SECRET?: string;
}
