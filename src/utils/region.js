// region.js — the country the page starts in, and the currency and units the
// person picked, which are kept in this browser only.

import { isCountry, isCurrency, isUnits } from '../data/countries'

const KEY = 'splittank_region_v1'

// units: their pick, or null to use each country's own.
// currencies: their pick for a country, e.g. { LB: 'USD' } for someone who pays
// for fuel in dollars in Lebanon.
// totals: the currency to show results in, or null for the visitor's own.
export function loadPrefs() {
  let saved
  try { saved = JSON.parse(localStorage.getItem(KEY)) } catch { /* storage blocked or unreadable */ }
  return {
    units: isUnits(saved?.units) ? saved.units : null,
    totals: isCurrency(saved?.totals) ? saved.totals : null,
    currencies: Object.fromEntries(
      Object.entries(saved?.currencies ?? {}).filter(([country, currency]) => isCountry(country) && isCurrency(currency))),
  }
}

export function savePrefs(prefs) {
  try { localStorage.setItem(KEY, JSON.stringify(prefs)) } catch { /* the choice lasts until the page closes */ }
}

// A first guess from the browser's language ("en-GB" → UK), so the page rarely
// has to change once the server answers. Falls back to the US.
export function guessCountry(language = globalThis.navigator?.language) {
  try {
    const { region } = new Intl.Locale(language)
    return isCountry(region) ? region : 'US'
  } catch {
    return 'US'
  }
}

// The country this visit comes from (see api/context.js), or null.
export async function detectCountry() {
  try {
    const { country } = await (await fetch('/api/context')).json()
    return isCountry(country) ? country : null
  } catch {
    return null
  }
}
