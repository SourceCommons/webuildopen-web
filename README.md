# We Build Open

A place to stop building everything alone. People show their projects, ask for what they are missing, share code, data
and models, and gather in communities. The site is in French and English: https://webuildopen.com

It runs on Cloudflare Workers with React Router, and on Supabase for accounts and data. Every page works without JavaScript.

## Run it

You need [Node.js](https://nodejs.org) 22.22 or later.

```bash
npm install
npm run dev
```

The site is then at http://localhost:5173, in demo mode: no account, no service and no variable to fill in.

## Check it

| Command | What it does |
| --- | --- |
| `npm run check` | types, lint, tests and build |
| `npm test` | rules of the site, texts, and access rules of the database, in an in-memory PostgreSQL |
| `npm run test:e2e` | complete journeys in a real browser, accessibility, weight of the pages |
| `npm run test:supabase` | the same journeys in real mode, against a local stand-in for Supabase |

Before the first `test:e2e`, run `npx playwright install chromium`. The last command also needs PostgreSQL and
PostgREST: see the top of `tests/supabase/local-supabase.ts`.

## Find your way

- `app/routes`: one page per file. `app/content`: the texts, in French and in English.
- `app/lib/services.server.ts`: the only place that chooses between the demo and the real site.
- `supabase/migrations`: the tables and the access rules.
- `AGENTS.md`: where to start before changing the site, with or without an AI assistant.
- `DECISIONS.md`: the choices to respect and the words of the site. Read it before you change anything.
- `docs/PRODUCTION.md`: the settings of a live site.

## Contribute

Pull requests are welcome, in English. For a new important feature, start with a draft pull request: make a first small
commit, describe the idea in a few lines, and wait for the agreement of the owner of the site before you build the rest.

## Put your own copy online

Sign in to Cloudflare with `npx cf auth login`, then:

```bash
npm run deploy -- --secrets-file secrets.json
```

`secrets.json` holds one secret of at least 32 characters, `{ "SESSION_SECRET": "…" }`. Keep it out of Git. On its own,
this puts the demo online. For a real site:

1. Create a Supabase project and run the files of `supabase/migrations` in order.
2. Write the values of your site in a `live.env` file: `DOMAIN`, `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`.
   `POSTHOG_HOST`, `POSTHOG_TOKEN` and `SIGN_IN_WITH_X` are optional.
3. Replace what names us: the contact address and the link to the code in `app/lib/i18n/paths.ts`, the company in
   `about.who` and the legal pages, `app/content/legal.fr.json` and `app/content/legal.en.json`.

[docs/PRODUCTION.md](docs/PRODUCTION.md) explains sign-in, automatic deployment and the database.

## Licence

Copyright 2026 Source Commons Inc. The code is under the [GNU AGPL 3.0](LICENSE): use it, change it and share it. If
you run a modified version for others, share its code with them.

The typeface is [Bricolage Grotesque](https://github.com/ateliertriay/bricolage), under the SIL Open Font License. The
animals come from [PhyloPic](https://www.phylopic.org), free of rights. What people publish on the site belongs to them
and is not part of this repository.
