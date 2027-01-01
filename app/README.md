# OTC Dose

An installable web app that helps community pharmacists in Egypt find the OTC dose, frequency and suitable strength for a patient. It runs on Cloudflare Workers with a D1 database. There is no build step.

Drug data: *Egyptian Drug Database (eg-drugs) by Mahmoud Mohamed*, CC BY 4.0, read from `../data/eg_drugs.json`.

## How doses get approved

Claude drafted the dose rules in `seed/content.mjs` from the references listed on each rule. They are stored as drafts. **Pharmacists see nothing from a rule until an admin approves it** under Admin, Doses. Editing an approved rule turns it back into a draft until it is approved again.

## Run it locally

```sh
npm install
echo 'SETUP_CODE=local-code' > .dev.vars
npm run db:local
npm run dev
```

Open `http://localhost:8787/#/setup` and enter the setup code to create the first admin. Run `npm test` for the tests.

## Deploy

```sh
npx wrangler d1 create otc-dose      # put the id in wrangler.jsonc
npm run db:remote
npm run deploy
npx wrangler secret put SETUP_CODE   # a long random code, used once at /#/setup
```

If the static asset upload is refused (for example behind a proxy that rewrites the authorization header), use `npm run deploy:embedded`. It puts the page files inside the Worker.

Setup closes for good once an admin exists.

## Update the data

- `npm run catalog` rebuilds `public/catalog.json` after `eg_drugs.json` changes.
- `npm run seed` checks `seed/content.mjs` and rewrites `migrations/0002_drafts.sql`. That migration runs once, so after launch change doses in the admin dashboard.

## Where things are

| Path | What it does |
|---|---|
| `src/worker.js`, `src/auth.js` | API, accounts, sessions |
| `public/engine.js` | Dose calculation and safety checks |
| `public/*.js` | Screens |
| `scripts/` | Catalog and draft builders, product name parser |
| `migrations/` | D1 schema and draft doses |

Patient details stay in the browser page and are never sent or stored.
