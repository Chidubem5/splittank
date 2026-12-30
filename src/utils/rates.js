// rates.js — works out exchange rates for the converter and for trips.
//
// `rates` is what api/rates.js returns. Some currencies have two prices: the
// official one banks and cards use, and the street one people pay for cash.
// Everything is quoted per US dollar, so other pairs go through the dollar.

// The street price is known to be far from the official one here, but no source
// can be trusted for it (checked December 30, 2026), so the site asks.
const NO_STREET_SOURCE = new Set(['CUP', 'ERN', 'ETB', 'IRR', 'KPW', 'LYD', 'MMK', 'MWK', 'SDG', 'SYP', 'TMT', 'ZWG'])

const streetGap = (rates, code) => {
  const street = rates.street[code]?.rate
  return street ? street / rates.official[code].rate - 1 : 0
}

// Naira always offers its street rate. Elsewhere it has to be over 2% away from
// the official one to be worth a choice.
const hasStreet = (rates, code) => Boolean(rates.street[code]) && (code === 'NGN' || Math.abs(streetGap(rates, code)) > 0.02)

// Units of a currency per US dollar, or null.
const perUSD = (rates, code, kind) => code === 'USD' ? 1
  : (kind === 'street' && hasStreet(rates, code) ? rates.street[code].rate : rates.official[code]?.rate) ?? null

// What can be used between two currencies, and what to start on. `start` is null
// when the prices are too far apart to guess, so the person has to say which
// they got. `unknown` names a currency whose street price we can't look up.
export function rateOptions(rates, a, b) {
  const pair     = [a, b].filter(code => code !== 'USD')
  const official = pair.every(code => rates.official[code])
  const street   = official && pair.some(code => hasStreet(rates, code))
  const unknown  = pair.find(code => NO_STREET_SOURCE.has(code) && !rates.street[code]) ?? null
  const farApart = pair.some(code => code !== 'NGN' && streetGap(rates, code) > 0.5)
  const start = !official || unknown || farApart ? null
    : pair.includes('NGN') && street ? 'street' : 'official'
  return { official, street, unknown, start }
}

// Rates read best as "1 strong = many weak": 1 USD = 1,484 NGN, never
// 1 NGN = 0.00067 USD. Own rates are typed the same way round.
export function quoteOrder(rates, a, b) {
  const [x, y] = [perUSD(rates, a, 'official'), perUSD(rates, b, 'official')]
  if (x === null || y === null) return a === 'USD' || b !== 'USD' ? [a, b] : [b, a]
  return x <= y ? [a, b] : [b, a]
}

// Units of `to` for one unit of `from`, or null. kind: 'official', 'street' or
// 'own'. `own` is the typed number, in quoteOrder.
export function pairRate(rates, from, to, kind, own) {
  if (from === to) return 1
  if (kind === 'own') {
    if (!own) return null
    return quoteOrder(rates, from, to)[0] === from ? own : 1 / own
  }
  const [x, y] = [perUSD(rates, from, kind), perUSD(rates, to, kind)]
  return kind && x && y ? y / x : null
}

// What a trip bought in `local` needs: how many units of the totals currency,
// and how many US dollars, one local unit is worth. Venmo and Cash App only send
// dollars, so that rate matters even when the totals stay in local currency.
export function tripRates(rates, local, totals, kind, own) {
  const target = totals === local ? 'USD' : totals
  const rate   = pairRate(rates, local, target, kind, own)
  if (!rate) return null
  const targetPerUSD = perUSD(rates, target, kind === 'own' ? 'official' : kind)
  const toUSD = local === 'USD' ? 1 : target === 'USD' ? rate : targetPerUSD && rate / targetPerUSD
  return { toTotals: totals === local ? 1 : rate, toUSD: toUSD || null }
}

// Where the rate for a pair came from: the oldest date, and each street source used.
export function rateDetails(rates, a, b, kind) {
  const used = [a, b].filter(code => code !== 'USD')
    .map(code => (kind === 'street' && hasStreet(rates, code) ? rates.street[code] : rates.official[code]))
    .filter(Boolean)
  return {
    date:    used.map(q => q.date.slice(0, 10)).sort()[0] ?? null,
    sources: [...new Set(used.map(q => q.source).filter(Boolean))],
    monthly: used.some(q => q.monthly),
    differs: kind === 'official' ? Math.max(0, ...used.map(q => q.differs ?? 0)) : 0,
  }
}

// "1,484" or "0.9366": enough digits to be useful at any size.
export const formatRate = rate => rate.toLocaleString('en-US', rate >= 100
  ? { maximumFractionDigits: 2 }
  : { maximumSignificantDigits: 5 })

export const formatDay = date => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
export const formatMonth = date => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })

// The person's pick for a pair. `own` is text, straight from the box.
export const NO_CHOICE = { kind: null, own: '' }

// The kind of rate in use: what they picked, if it exists for this pair, or the start.
export const rateKind = (options, choice) =>
  (choice.kind === 'own' || options[choice.kind] ? choice.kind : options.start)

// Dollars per unit of the trip's money, or null when there is no rate yet. A
// trip in dollars needs none, even while rates load or after they fail.
export const dollarRate = (currency, tripRate) => tripRate?.toUSD ?? (currency === 'USD' ? 1 : null)

export const KIND_NAMES = { official: 'official rate', street: 'street rate', own: 'driver’s own rate' }
