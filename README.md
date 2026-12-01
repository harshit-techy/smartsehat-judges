# SmartSehat

SmartSehat helps Anganwadi workers use roll call to find due growth checks, plan meals from available ingredients, and follow up when a child misses a full portion. The demo contains fictional records. [Open the live demo](https://centrebook-medcoders.vercel.app/)

## Try the demo

1. In **Register**, select **Mark all present**. Open **Dashboard** to see the checks and meal follow-ups due for the children who are present.
2. In **Service board**, log a missed meal for Dev. Use **Too few portions prepared** as the reason.
3. In **Kitchen planner**, compare **Rice & dal only**, which covers two children, with **Mixed menu**, which covers all three. Save the three portions.
4. Return to **Service board**, select Dev and confirm his full portion. The session receipt records the original meal gap and shows that it closed.

The web app supports English, Hindi and Odia. The Hindi and Odia text is a draft for native-speaker review. After a first online load, the app can open offline and queue changes for later sync. [Read-only sample](https://centrebook-medcoders.vercel.app/sample.html)

## Run locally

Use Node.js 22, Bun and Python 3.

```sh
bun install --frozen-lockfile
npm test
npm run build
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open [localhost:8000](http://127.0.0.1:8000/). The static demo saves its records in browser storage. To enable cloud sync on Vercel, set a server-side `DATABASE_URL` for PostgreSQL and run `npm run db:migrate` with that connection before deploying.

| Area | Implementation |
| --- | --- |
| Browser app | Static HTML, CSS, vanilla JavaScript, and a service worker for offline access |
| Ration planning | [Kitchen model](kitchen-model.js) calculates available portions and missing ingredients |
| Growth screening | [WHO reference calculations and sources](docs/GROWTH_STANDARDS.md) |
| Cloud sync | [Vercel API](api/state.js), PostgreSQL, and [SQL migrations](db/) |

Growth checks support screening and referral. Clinical assessment determines a diagnosis. The supervisor view uses fictional sample centres. Third-party licence notices are in [assets](assets/).
