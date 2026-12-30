# Split Tank — Project Handoff

**Live site:** https://splittank.com
**Repo:** `Chidubem5/splittank`, connected to Vercel via GitHub (auto-deploys on push to `main`)
**Stack:** React 19 + Vite 6, no backend accounts. Every calculation lives in component state and (optionally) the shared URL

---

## What the app does

Split Tank calculates how much each person in a carpool owes for gas. The user enters a route (or types miles directly), picks their state (gas price auto-fills), selects a car from the FuelEconomy.gov database (or flips to Electric mode for EPA efficiency data), and sets the number of passengers. The total and per-person amount compute live as they type — no button press needed.

Passengers can be split evenly, have them cover the driver's full cost, or use custom per-passenger percentages. With 0 passengers the app just shows the solo trip cost.

Once the total appears, the driver's Venmo/Cash App/Zelle/Apple Pay info produces direct pay links and text-message payment requests. "Copy link" encodes the whole trip — including the driver's payment handles and any custom split — into the URL, so a passenger who opens the shared link sees a fully pre-filled, payable result.

There is no sign-in, no account system, and no server-side storage of user data — this was deliberately removed (see "Removed: sign-in / Firebase" below).

---

## Design ("Route")

Journal-style page: warm paper, Instrument Serif headings over Instrument Sans UI
(self-hosted via @fontsource — the CSP only allows `font-src 'self'`). Each section
is a numbered stop on a blue route line drawn in CSS (counters on `.card`).
Colour roles: **blue** = brand and the route itself; **green** = the accent for
every control (selected, on, primary, done); **yellow** = money and fuel (the total's
marker, the amount underline). Tokens live at the top of `App.css`, with a dark set
for night mode (7pm–6am).

## File structure

```
src/
  App.jsx                  — the whole calculator UI + orchestration (single page)
  App.css                  — all styles
  main.jsx                 — React entry point

  api/
    fuelEconomy.js         — FuelEconomy.gov API (year/make/model/MPG/EV cascade); falls back to public/vehicles/ when it's down
    gasPrice.js            — AAA/EIA gas price resolution + county→metro-area mapping

  data/
    gasPrices.js            — static 2024 fallback gas prices by state
    electricityRates.js     — static 2024 residential electricity rates by state
    tollRates.js             — per-state toll event base rates (2024 calibration)
    countries.js             — each country's currency and default units, and whether it says "gas" or "fuel"
    acronyms.js               — place-name expansion for address autocomplete (e.g. "UCF")

  components/
    RoadHero.jsx            — child-like SVG road scene (car with four riders, trees,
                               utility poles); night variant via the `night` prop
    RoadGallery.jsx          — three serif "journal lines" at the bottom
    SRoadLogo.jsx            — the "S Road" logo mark (header); same art as public/favicon.svg
    SharedTripCard.jsx        — what a passenger sees first on a shared link: amount owed + pay buttons
    PassengerPicker.jsx       — "Which passenger are you?" for custom splits
    PaymentButtons.jsx        — Venmo / Cash App / Zelle / Apple Pay deep-link buttons
    Combobox.jsx               — typeahead input used for year/make/model/trim
    StateLookup.jsx            — menu under both maps that reads out one state's price
    UnitsMenu.jsx              : header menu for the currency totals show in, the currency prices are typed in (both searchable by code, currency name or country, including names like UK and USA from
  `countryNames()`; picking an option is what changes them), and units
    RatePicker.jsx             : shows the rate behind converted totals, with Street, Official and My own rate buttons
    RateCredits.jsx            : the linked credit each street source asks for (RATE_CREDITS in utils/rates.js)
    CurrencyConverter.jsx      : converts any amount between two currencies; also opens at splittank.com/#converter
    CurrencySearch.jsx         : searchable currency box (code, currency name or country) used by the header menu and the converter
    NumberInput.jsx            — number box that ignores scrolling, decimal keypad on phones
    PlaceAutocomplete.jsx      — Mapbox-backed address autocomplete for the route fields
    GasPriceMap.jsx / ElectricityRateMap.jsx — lazy-loaded 50-state heat maps

  utils/
    computeSplit.js          — pure function: total cost + split mode → per-passenger amounts
    shareLink.js               — trip ↔ shared link query params, with validation
    units.js                   — miles/km, gallons/litres, mpg/L per 100 km; typed numbers keep the units they were typed in
    money.js                   — formats every amount; handles currencies without cents
    region.js                  — starting country (IP, then browser language) and the person's saved picks
    number.js                  — parses numbers that only make sense above zero
    rates.js                   : starting rate for each pair, conversion, and the wording around rates
    sms.js                    — cross-platform sms: deep-link builder (iOS uses &body=, not ?body=)
    stateLookup.js             — point-in-state lookup for route detection (topojson + d3-geo)
    trimPopularity.js          — scores trim strings so the picker defaults to the volume trim
    *.test.js                  — Vitest unit tests for the files above

tests/server.test.js          — tests for api/context.js and middleware.js (kept out of api/, where
                                 Vercel would deploy it as a function)
.github/workflows/test.yml    — runs the tests and a build on every pull request
tests/rates.test.js           : choosing each rate, reading each source, and retrying a failed source
tests/check-rates.test.js     : the weekly rate check
.github/workflows/rates.yml   : saves the official and World Bank rates to the rates-data branch each day
.github/workflows/check-rates.yml : weekly check of /api/rates; opens or updates one GitHub issue

lib/                          : rate code shared by api/rates.js and the scripts
  rateSources.js               : reads each rate source into one shape, always units per US dollar
  combineRates.js              : picks which source to use for each currency (no network, fully tested)

scripts/
  save-rates.mjs               : writes rates.json for the rates-data branch
  check-rates.mjs              : the weekly check; takes an address or a saved copy
  report-rates-issue.sh        : opens the check's issue, or comments on it while it's open

e2e/                          : browser checks with every outside service replaced by fixed answers.
                                 Build origin/main and this branch, serve them on ports 4101 and 4102
                                 with `vite preview`, then `npm run test:browser` (us.mjs, money.mjs).
                                 abroad.mjs covers trips outside the US. Needs `npx playwright install chromium`

api/                          — Vercel serverless functions (Node runtime)
  context.js                   — the visitor's country, from the header Vercel adds; stores nothing
  gas-prices.js                — AAA daily price scrape, proxied server-side (CORS)
  electricity.js                — EIA monthly residential electricity rates, proxied
  geocode.js                     — Census Bureau geocoder proxy (CORS)
  tolls.js                        — TomTom routing API toll detection (TOMTOM_KEY stays server-side)
  rates.js                        : today's exchange rates from every source, combined; caches each source

middleware.js                  — Vercel Edge Middleware: serves link-preview bots (iMessage,
                                   Discord, Slack, …) a static HTML page with OG tags reflecting
                                   the shared trip's amount; search engines are excluded so they
                                   index the real app (see comments in the file)

public/
  favicon.svg / favicon.ico / favicon-32.png, apple-touch-icon.png,
  logo-192/512.png, maskable-192/512.png   — the "S Road" logo in every size
  share-card.jpg                         — the link preview (coin photo + lettering), used by
                                           index.html, middleware.js and the Share button.
                                           Previewers cache by image URL: when the image changes,
                                           bump ?v= in index.html and SHARE_CARD_VERSION in
                                           middleware.js

---

## Removed: sign-in / Firebase

The app used to support signing in with Google/Facebook/Apple (Firebase Auth) to save your car,
payment handles, and a friends list that pre-filled a driver's info automatically. That whole
layer — `contexts/AuthContext.jsx`, `firebase/`, `components/AuthModal.jsx`,
`ProfileModal.jsx`, `FriendsPanel.jsx` — was removed:

- Sign-in wasn't necessary for the app's core purpose (splitting a trip's cost).
- The Firestore security rules only checked `request.auth != null` for reads, so any signed-in
  user could read any other user's full profile — including Venmo/Cash App/Zelle/Apple Pay
  contact info — the moment they were added as a friend, with no consent required from the
  other side. Removing the feature removed the exposure entirely rather than patching around it.

Saving a car and payment info is now done with `localStorage` (`src/utils/remembered.js`).

---

## Environment variables

Copy `.env.local.example` to `.env.local` for local dev. Set the same keys in the Vercel
dashboard under Project → Settings → Environment Variables.

| Variable | Where to get it | Required? |
|---|---|---|
| `VITE_EIA_API_KEY` | https://www.eia.gov/opendata/register.php (free) | For EIA-sourced live gas/electricity prices — AAA prices and static fallbacks work without it |
| `VITE_MAPBOX_TOKEN` | https://account.mapbox.com/access-tokens | Improves address/POI autocomplete — OSM/Census geocoding works without it |
| `TOMTOM_KEY` | Vercel dashboard only, never exposed to the browser | For toll detection via TomTom's routing API — falls back to OSM toll-booth detection without it |
| `EXCHANGERATE_API_KEY` | https://www.exchangerate-api.com (free plan, 1,500 requests a month). Vercel only | Second official rate source. Without it, Frankfurter alone covers every currency |
| `MANSA_API_KEY` | https://mansaapi.com (free plan, 100 requests a day). Vercel only | Street rates for 24 African currencies. Without it, the naira street rate comes from tradeNAIRA and the others show the official rate |

The app runs fully with none of these set, using static fallback data and OSM/Census geocoding.
`vercel dev` only loads keys set for Development, and keys marked Sensitive can't be used there, so
check the two rate keys on a preview's `/api/rates` instead.

---

## How the calculator works

All computation is a live IIFE in `App.jsx` that calls the pure `computeSplit()` helper in
`src/utils/computeSplit.js` — no calculate button, no result state:

```js
const liveResult = (() => {
  const m = parseFloat(miles)
  // ... resolve gallons/kWh, gasCost, tollAmount, totalCost from trip + car state ...
  const split = computeSplit({ totalCost, passengers, splitMode, customShares })
  return { ...trip fields, perPerson: split.perPerson, customAmounts, driverAmount, ... }
})()
```

`liveResult` is `null` until miles + gas price (or electricity rate) + MPG (or mi/kWh) are all
filled. The Total section and payment buttons only render when it's non-null.

`computeSplit()` is unit-tested directly (`computeSplit.test.js`) — it's the one place a
per-passenger-amount bug would show up, since it used to return a single `perPerson` number
that every passenger's payment request read, even in custom-split mode. Passengers with
different custom percentages now each get their own amount, both in the results UI and in the
"Request from passengers" text messages.

---

## Countries, currencies and units

`country` in `App.jsx` is where the fuel is bought. It sets the currency and units, and people can
change either in the header menu (saved in `localStorage` by `src/utils/region.js`; the currency is
saved per country). The calculator itself always works in miles, US gallons and mpg, because the car
data and state prices come that way.

- **Typed numbers** are stored as `{ text, units, currency }`, exactly as typed, and converted for
  display. Switching units and back never changes them.
- **Prices are never relabelled.** A price typed in one currency counts as blank in another, so
  ₦18,500 can never turn into $18,500. Amounts only move between currencies through a rate (see
  "Exchange rates" below).
- **Totals can show in another currency.** `totals` is the currency the visitor sees totals in. It
  starts as the normal currency of `home`, the country their IP address points to (never the one
  picked for typing prices), so someone in the US
  planning a trip in Nigeria types naira and sees dollars. "Show totals in" in the header menu
  changes it. Once the person starts typing, a slow IP answer changes neither `country` nor `home`.
- **Live state prices and toll estimates** only apply when the country is the US and the currency is
  dollars (`usPrices`). Everyone else types the pump price and any tolls.
- **Venmo, Cash App and Zelle** read any number as US dollars. On a trip in another currency the
  handle boxes still show, with a note that these apps only send dollars. Once the driver adds a
  handle, each share is turned into dollars at the trip's rate, and that dollar amount is what the
  pay buttons, links and text messages ask for. With no rate (all sources down and none typed) the
  pay buttons stay hidden rather than send the local number as dollars.

---

## Exchange rates

`api/rates.js` combines every source into one answer: `official` and `street` rates per currency,
always in units per US dollar, plus `sources`, the state of each source (`ok`, `no key` or
`failed: …`). Each source is cached in Vercel's shared cache, so it's asked once per period however
many people visit. A failed source keeps its last answer for up to 23 hours. The free sources are
retried after 10 minutes, the two keyed ones after an hour, so an outage can't use up their limits.

| Source | Used for | Key |
|---|---|---|
| Frankfurter | Official rates, main source | None |
| ExchangeRate-API | Official rates, second check | `EXCHANGERATE_API_KEY` |
| Mansa API | Street rates, 24 African currencies, hourly. Free plan confirmed by Mansa on Dec 30, 2026 for the trip converter and the converter box, with "Data by MansaAPI" linked to mansaapi.com wherever its rates show (shared trips included). No copy kept over 24 hours, and a shared link keeps its rate for 24 hours at most | `MANSA_API_KEY` |
| tradeNAIRA | Naira street rate when Mansa is down. Needs its credit link | None |
| DolarAPI | Street rates for Argentina, Bolivia and Venezuela | None |
| World Bank | Monthly estimates for Somalia, South Sudan and Yemen, via the saved copy | None |

Rules (`lib/combineRates.js`, all unit-tested):

- Frankfurter wins unless its rate is over 7 days old; then ExchangeRate-API, then the saved copy,
  with its date shown. ExchangeRate-API stamps every rate with today's date, even wrong ones, so
  being newer is never a reason to prefer it. A note shows when the two differ by over 2%.
- A street rate is dropped if it's too old, if buy is above sell, or if it's far from the official
  rate. Outside naira, a street rate only shows when it's over 2% from the official one.
- Naira starts on the street rate (the middle of buy and sell). Other currencies start on official,
  unless street and official are over 50% apart; then the page asks which one the person got.
- The page always asks for CUP, ERN, ETB, IRR, KPW, LYD, MMK, MWK, SDG, SYP, TMT and ZWG, whose
  street price is known to be far off with no source to trust.

**Saved copy:** `.github/workflows/rates.yml` runs `scripts/save-rates.mjs` daily and commits
`rates.json` to the `rates-data` branch, which holds only that file, a `vercel.json` that turns off
deploys, and a README. `api/rates.js` reads it from raw.githubusercontent.com for the World Bank
rates, and for official rates if every live source is down. Mansa and tradeNAIRA are never saved.

**Weekly check:** `.github/workflows/check-rates.yml` runs `scripts/check-rates.mjs` against
splittank.com/api/rates every Monday. It reports any currency with no official rate or one over 10
days old, any source that isn't `ok`, and a missing naira street rate, in one GitHub issue. Run it on
a saved copy with `node scripts/check-rates.mjs path/to/rates.json`.

**Converter:** `CurrencyConverter.jsx` converts any amount between any two currencies with the same
rates and the same Street, Official and My own rate buttons as the trip.

---

## Payment buttons and requests

`src/components/PaymentButtons.jsx` shows Venmo, Cash App, an iMessage/SMS button (via
`appleContact`), and a Zelle "copy contact" button. In custom-split mode there's no per-user
login to know which passenger is viewing the page, so a "Which passenger are you?" picker
appears above the button so the right amount shows.

- **Venmo:** opens `https://venmo.com/u/{handle}?txn=pay&amount={amount}&note=Split%20Tank`
- **Cash App:** opens `https://cash.app/${handle}/{amount}`
- **SMS/iMessage:** built via `src/utils/sms.js`'s `buildSmsUrl()` — iOS's Messages handler only
  pre-fills the body when it's joined with `&`, not the spec-correct `?`; getting this wrong
  silently opens Messages with an empty draft. Android uses the standard `?body=`.
- Without a handle, Venmo/Cash App buttons open the app homepage instead.

The driver can also text each passenger a payment request directly from "Request from
passengers" — each row uses that passenger's own custom-split amount (or the plain per-person
amount outside custom mode), not a single shared number.

---

## Shared links

`src/utils/shareLink.js` builds and reads the query params: `m` (miles), `st` (state), `p`
(passengers), `sm` (split mode), `cs` (custom share percentages), `rt` (round trip), `tl` (tolls),
`mpg` (the efficiency actually used, MPG or mi/kWh), `gp` (gas price), `ev`/`er` (electric mode and
rate), `cc`/`cur`/`un` (country, currency and units, left out for a US trip in dollars and miles),
`tc` (the currency totals show in, when it isn't `cur`), the exact rate the driver used: `tx` (totals
per unit of `cur`), `fx` (US dollars per unit of `cur`, for Venmo and Cash App), `rk` (`street`,
`official` or `own`) and `rd` (its date), so the passenger pays the same amount however rates move.
A street rate also carries `rs` (its sources, for their credit links) and, from Mansa, `ra` (when
Mansa's rate was read). Mansa's terms let a link keep its rate for 24 hours: after that the page
ignores `tx`, `fx` and `pp`, works the amount out again from the local prices at today's street
rate (or the official one, saying so; or local money with no pay buttons when there are no rates),
and says "The driver's rate has expired, so this uses today's rate." The link preview
(`middleware.js`) shows no amount for an expired link. Official, typed and dollar rates never expire,
and US dollar links are unchanged.
The old rate stays in the link's text after 24 hours; Mansa confirmed by email on Dec 30, 2026 that
this is fine as long as the page stops using and showing it. Street sources send times in their own
form (Mansa and tradeNAIRA use `+00:00`), so `utcTime()` in `src/utils/rates.js` turns each into
UTC `Z` when it's read, drops a rate whose time can't be read, and also reads `ra` in links.
`v`/`ca` (driver's Venmo/Cash App handles), and `pp` (the headline amount, used by
`middleware.js` for the link preview). The price and MPG are always included so the passenger sees
the sender's amount to the cent. Invalid values are dropped, and older links still open.

Payment handles are included deliberately — a shared link is meant to let a passenger pay
immediately.

Multi-state route detection (`detectRouteStates()`) resolves each sampled route point to a US
state via `src/utils/stateLookup.js`, a client-side point-in-polygon lookup against the same US
states topology `GasPriceMap.jsx` renders — not a per-point reverse-geocode call. The old
approach fired up to 14 parallel requests at Nominatim, whose usage policy caps at 1 req/sec; it
falls back to that Nominatim approach only if the topology fails to load.

---

## Deployment

**Host:** Vercel (auto-deploy from GitHub `main` branch)
**Domain:** splittank.com (Namecheap DNS)

DNS records on Namecheap (BasicDNS mode, not custom nameservers):
- A record: `@` → `76.76.21.21`
- CNAME: `www` → `cname.vercel-dns.com`

The `rates-data` branch is data only: its `vercel.json` turns Vercel deploys off, and the daily job
commits with `[skip ci]` so Cloudflare Pages skips it too. Never merge it into `main`.

To redeploy: push to `main`. Vercel picks it up automatically within ~30 seconds.

To update environment variables: Vercel Dashboard → Project → Settings → Environment Variables →
add/edit → trigger a manual redeploy for changes to take effect.

---

## Known gaps / future work

- **EIA state coverage:** Some states don't have individual weekly data in the EIA API and will
  fall back to 2024 static averages (AAA daily prices cover all 50 states and are tried first).
- **No persistence across devices:** `src/utils/remembered.js` saves the car and payment info in
  `localStorage` when the driver opts in. It is never read or written on a shared link, so a
  passenger's own handles can't replace the driver's.
- **Bundle size:** removing Firebase dropped the largest JS chunk from >500 kB to ~335 kB
  (gzipped ~105 kB) — no more Vite bundle-size warning, but worth watching as features are added.
- **Test coverage:** Vitest covers the pure helpers in `src/utils/` and `normalizeCounty`; the
  route/toll/geocoding logic in `App.jsx` itself is still untested (would need mocking several
  external APIs).
- **`prop-types` looks unused but is required:** no source file imports it directly, but
  `react-simple-maps` declares it as a peer dependency and `require()`s it at runtime — removing
  it from `package.json` breaks the gas/electricity heat maps.
