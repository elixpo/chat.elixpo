<!--
  ELIXPO README - follows the canonical Elixpo README template (STANDARDS.md §4).
  Keep the section order. The "Exclusive" section is "None" for this repo.
-->

<p align="center">
  <img src="public/chat.elixpo.png" alt="Elixpo Chat" width="100%" />
</p>

<h1 align="center">Elixpo Chat</h1>

<p align="center">
  <strong>Ask, search the web, make media and build small apps in one workspace.</strong><br/>
  Free and open source, part of the Elixpo ecosystem built by a global community of 45+ contributors.
</p>

<p align="center">
  <a href="https://chat.elixpo.com">Live site</a> ·
  <a href="https://elixpo.com">Elixpo</a> ·
  <a href="https://github.com/orgs/elixpo/discussions">Discussions</a> ·
  <a href="https://github.com/elixpo/elixpo_chapter">Monorepo</a> ·
  <a href="https://github.com/sponsors/Circuit-Overtime">Sponsor</a>
</p>

---

## About

**Elixpo Chat** ([chat.elixpo.com](https://chat.elixpo.com)) is a workspace where one
conversation can search the web, read files, make images, video, speech and music, and
build documents and small apps. News, podcast and weather pages come with it.

It includes everything that was in `art.elixpo`, whose commit history is part of this
repository.

| Area | What it does | Where |
| --- | --- | --- |
| **Chat** | An agent with tools, sources, artifacts, dictation and sharing | `src/lib/agent`, `src/components/chat` |
| **Studio** | Direct image, video, speech and music creation with recipes and styles | `src/lib/studio`, `src/components/app/studio.tsx` |
| **Library and projects** | Files you made or attached, and shared files and instructions | `src/components/app` |
| **Models** | The live Pollinations catalogue with health, price and changes | `src/lib/models` |
| **Plans** | Daily credits, with payment through Elixpo Pay | `src/lib/billing` |
| **News, podcast, weather** | Daily spoken news, episodes and forecasts | `src/lib/pipeline`, `src/lib/weather.ts` |

Read next: [architecture](docs/ARCHITECTURE.md), [file storage](docs/STORAGE.md),
[feature comparison](docs/FEATURE_GAPS.md), [migrations](migrations/README.md),
[going live](docs/LAUNCH.md).

### Running locally

Needs Node 22.13 or later. No keys are needed: the mock answers for Pollinations and Cloudinary.

```bash
npm install
npm run db:migrate
npm run mock            # in a second terminal
```

Put this in `.env.development.local`, then run `npm run dev`:

```bash
DEV_SKIP_AUTH=true
POLLINATIONS_BASE_URL=http://127.0.0.1:4010
CLOUDINARY_BASE_URL=http://127.0.0.1:4010
CLOUDINARY_CLOUD_NAME=platform
CLOUDINARY_API_KEY=key
CLOUDINARY_API_SECRET=platform-secret
```

Ask it to "search", "draw", "build an app" or "speak" to see each tool. For real models,
copy `.env.example` to `.env.local` and fill it in.

| Command | What it does |
| --- | --- |
| `npm test` | Tests, with no network |
| `npm run typecheck` | TypeScript |
| `./biome.sh` | Formats and fixes. `./biome.sh ci` only checks |
| `npm run models:check` | Says whether the committed model list is out of date |
| `npm run preview` | Cloudflare build and local Worker |
| `npm run deploy` | Cloudflare build and deploy |
| `npm run generate` | News and podcast pipeline |

## The ecosystem

| Tool | What it does | Link |
| --- | --- | --- |
| ✍️ **Elixpo Blogs** | A rich, modern writing and publishing space | [blogs.elixpo.com](https://blogs.elixpo.com) |
| 🖊️ **LixSketch** | A hand-drawn style whiteboard for ideas and diagrams | [sketch.elixpo.com](https://sketch.elixpo.com) |
| 💬 **Elixpo Chat** | Chat, search, media and artifacts, including the former Elixpo Art _(under dev)_ | [chat.elixpo.com](https://chat.elixpo.com) |
| 🔎 **Elixpo Search** | Fast, AI-assisted search | [search.elixpo.com](https://search.elixpo.com) |
| 👤 **Elixpo Accounts** | One identity (SSO) across the ecosystem | [accounts.elixpo.com](https://accounts.elixpo.com) |
| 🔗 **lixrl** | Our flagship URL shortener | [lixrl.com](https://lixrl.com) |
| 🪪 **Portfolios** | Personal pages to showcase your work | [me.elixpo.com](https://me.elixpo.com) |
| 🐼 **Oreo** | The mascot's home | [oreo.elixpo.com](https://oreo.elixpo.com) |

Developers can drop our editors into their own projects with the
**`@elixpo/lixsketch`** and **`@elixpo/lixeditor`** packages, on npm and as VS
Code extensions.

## Architecture

Everything runs on **Cloudflare**. Three shared platform services back the
ecosystem, and products are either **SSO-backed SaaS**, **standalone**, or our
**flagship**:

- **`accounts.elixpo`** - single sign-on / identity
- **`mails.elixpo`** - shared mailing infrastructure
- **`payouts.elixpo`** - shared payments / payouts

SaaS products (Blogs, Chat, Sketch, Search) and the flagship **lixrl.com**
all authenticate through Accounts (SSO) and share the Mail and Payouts infra.
The public, login-free surfaces (**elixpo.com**, **oreo.elixpo**, **me.elixpo**)
are standalone. **admin.elixpo** is the operations dashboard and
**status.elixpo** is monitoring.

```mermaid
graph TB
  classDef shared fill:#1d1d1d,stroke:#DEDBC8,color:#E1E0CC;
  classDef saas fill:#141414,stroke:#9a9a9a,color:#E1E0CC;
  classDef flag fill:#2a2410,stroke:#FFBE1E,color:#ffffff;
  classDef solo fill:#141414,stroke:#00B4A5,color:#E1E0CC;
  classDef ops fill:#141414,stroke:#FF5D68,color:#E1E0CC;

  subgraph SHARED["Shared platform"]
    ACC["accounts.elixpo<br/>SSO / Identity"]:::shared
    MAIL["mails.elixpo<br/>Mail infra"]:::shared
    PAY["payouts.elixpo<br/>Payments"]:::shared
  end

  subgraph PRODUCTS["SaaS products - require login"]
    BLOGS["blogs.elixpo"]:::saas
    CHAT["chat.elixpo (under dev)"]:::saas
    SKETCH["sketch.elixpo"]:::saas
    SEARCH["search.elixpo"]:::saas
  end

  LIXRL["lixrl.com<br/>URL shortener · flagship"]:::flag

  subgraph SOLO["Standalone - no login"]
    HOME["elixpo.com"]:::solo
    OREO["oreo.elixpo"]:::solo
    ME["me.elixpo"]:::solo
  end

  subgraph OPS["Operations"]
    ADMIN["admin.elixpo<br/>Dashboard"]:::ops
    STATUS["status.elixpo<br/>Monitoring"]:::ops
  end

  BLOGS & CHAT & SKETCH & SEARCH & LIXRL --> ACC
  BLOGS & CHAT & SKETCH & SEARCH & LIXRL --> MAIL
  BLOGS & CHAT & SKETCH & SEARCH & LIXRL --> PAY
  ADMIN -.- ACC
  STATUS -.- MAIL
```

A rendered, interactive version lives at **[elixpo.com/architecture](https://elixpo.com/architecture)**.

## Built by the community

Elixpo is made by people, in the open. **45+ contributors** have shaped these
tools, with a small core team steering the way:

- **Ayushman Bhattacharya** - Founder & Lead ([@Circuit-Overtime](https://github.com/Circuit-Overtime))
- **Vivek Yadav** - Lead Co-Dev ([@ez-vivek](https://github.com/ez-vivek))
- **Anwesha Chakraborty** - Core Maintainer ([@anwe-ch](https://github.com/anwe-ch))

Everyone is welcome. See **[CONTRIBUTING.md](CONTRIBUTING.md)** and our
**[Code of Conduct](CODE_OF_CONDUCT.md)**.

## Recognition & programs

Elixpo has taken part in and been supported by **GSSOC**, **Hacktoberfest**,
**Pollinations.AI**, **MS Startup Foundations**, and **OSCI**.

## Get involved

- 💬 **Join the conversation** in [GitHub Discussions](https://github.com/orgs/elixpo/discussions).
- 🚀 **Submit your project** to be featured across the ecosystem.
- 🛠️ **Contribute** - browse good first issues in the [monorepo](https://github.com/elixpo/elixpo_chapter).
- ❤️ **Support us** via [GitHub Sponsors](https://github.com/sponsors/Circuit-Overtime).

## Brand assets

Brand-ready marks and per-service icons live under [`public/`](public/), and the
brand source of truth (mascot, palette, rules) is maintained in the
[elixpo](https://github.com/elixpo) repository. A browsable kit is at
**[elixpo.com/assets](https://elixpo.com/assets)**.

## License

Elixpo uses one **licensing standard** across every repository:

- **Code** - [MIT](LICENSES/preferred/MIT) (with the [Oreo-trademarks exception](LICENSES/exceptions/Oreo-trademarks)).
- **Brand & visual assets** - [CC-BY-4.0](LICENSES/preferred/CC-BY-4.0) (with the same exception).

The Oreo mascot, the chest E-badge, and the "Elixpo" and "Oreo" names, domains,
and palette are reserved - this protects the brand and its royalties while
keeping the code and assets free. See [`LICENSE`](LICENSE) and the per-product
notice board, [`NOTICE`](LICENSES/NOTICE).

## Exclusive

> Per-repo "exclusive" artifacts (an npm package, a VS Code extension, a hosted
> SaaS, a paid tier) are declared here and in [`NOTICE`](LICENSES/NOTICE).

**This repository:** None - it is the source for a hosted SaaS product (the
source is MIT).

---

<p align="center">
  <sub>Made in the open, together. © 2023-2026 Elixpo.</sub>
</p>
