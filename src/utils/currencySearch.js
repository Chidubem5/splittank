// currencySearch.js: finds currencies by code, currency name or the name of a
// country that uses them ("ngn", "naira", "Nigeria", "UK", "Senegal").
//
// Best matches first: the exact code, then an exact currency or country name,
// then a code or any word that starts with the search, then the search anywhere.
// Ties stay in code order.

import { COUNTRY_CODES, countryNames, currencyOf } from '../data/countries.js'
import { currencyName } from './money.js'

// Lower case, without accents, so "cote" finds Côte d’Ivoire
const plain = text => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[’']/g, '').trim()

let index
function buildIndex() {
  const byCurrency = new Map()
  for (const country of COUNTRY_CODES) {
    const code = currencyOf(country)
    if (!byCurrency.has(code)) byCurrency.set(code, [currencyName(code)])
    byCurrency.get(code).push(...countryNames(country))
  }
  return [...byCurrency.keys()].sort().map(code => ({ code, code_: code.toLowerCase(), names: byCurrency.get(code).map(plain) }))
}

function rank({ code_, names }, q) {
  if (code_ === q) return 0
  if (names.includes(q)) return 1
  if (code_.startsWith(q) || names.some(n => n.split(/[\s&().,-]+/).some(word => word.startsWith(q)))) return 2
  if (names.some(n => n.includes(q))) return 3
  return null
}

// Currency codes matching `text`, best first. An empty search returns them all.
export function searchCurrencies(text) {
  index ??= buildIndex()
  const q = plain(text)
  if (!q) return index.map(c => c.code)
  return index
    .map(c => ({ code: c.code, score: rank(c, q) }))
    .filter(c => c.score !== null)
    .sort((a, b) => a.score - b.score)
    .map(c => c.code)
}
