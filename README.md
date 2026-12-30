# rates-data

This branch holds data, not the site. A GitHub job (`.github/workflows/rates.yml` on `main`) writes `rates.json` here once a day with the official and World Bank exchange rates, and `api/rates.js` reads it as a backup. Don't edit it by hand.

`vercel.json` stops Vercel from deploying this branch.
