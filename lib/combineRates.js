// lib/combineRates.js — picks the rate to show for each currency from whatever
// sources answered. No network here, so every rule can be tested.
//
// Returns { official: { NGN: { rate, date, differs? } },
//           street:   { NGN: { rate, date, source, buy?, sell?, monthly? } },
//           savedOn:  '2026-12-28' when the live official sources were all down }

const DAY = 24 * 60 * 60 * 1000

// How old each street source may be. DolarAPI's markets close for weekends and
// holidays, so its last quote stays good for longer.
const STREET_SOURCES = [
  { name: 'mansa',      maxAge: 1 * DAY },
  { name: 'tradeNaira', maxAge: 1.5 * DAY },   // updated about once a day
  { name: 'dolarApi',   maxAge: 4 * DAY },
  { name: 'worldBank',  maxAge: 100 * DAY, monthly: true },
]

export function combineRates({ frankfurter, exchangeRateApi, saved, now = Date.now(), ...street }) {
  const age = date => now - Date.parse(date)
  const live = { ...exchangeRateApi, ...frankfurter }
  const official = {}

  for (const code of new Set([...Object.keys(live), ...Object.keys(saved?.official ?? {})])) {
    const first  = frankfurter?.[code]
    const second = exchangeRateApi?.[code]
    // The first source dates each rate, so an old one is easy to spot. The second
    // stamps every rate with today's date, even wrong ones, so being newer isn't
    // a reason to prefer it.
    const best = first && age(first.date) <= 7 * DAY ? first : second ?? first ?? saved.official[code]
    official[code] = { rate: best.rate, date: best.date }
    if (first && second) {
      const differs = Math.abs(first.rate / second.rate - 1)
      if (differs > 0.02) official[code].differs = Number(differs.toFixed(3))
    }
  }

  const chosen = {}
  for (const { name, maxAge, monthly } of STREET_SOURCES) {
    const table = name === 'worldBank' ? saved?.worldBank : street[name]
    for (const [code, quote] of Object.entries(table ?? {})) {
      const base = official[code]?.rate
      // Far below the official rate, or absurdly far above it, means the source
      // is quoting a different thing (such as notes from before zeros were dropped)
      const plausible = base && quote.rate > base * 0.8 && quote.rate < base * 90
      if (chosen[code] || quote.crossed || !plausible || !(age(quote.date) <= maxAge)) continue
      const { rate, date, buy, sell } = quote
      chosen[code] = { rate, date, source: name, ...(buy && sell ? { buy, sell } : {}), ...(monthly ? { monthly } : {}) }
    }
  }

  return {
    official,
    street: chosen,
    ...(Object.keys(live).length ? {} : { savedOn: saved?.saved?.slice(0, 10) }),
  }
}
