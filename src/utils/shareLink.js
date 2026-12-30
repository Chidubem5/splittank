// shareLink.js — turns a trip into URL query params and back.
//
// The link always carries the gas price and MPG that were actually used, so a
// passenger sees the same amount as the sender no matter what prices do later.
// middleware.js also reads m, p, pp, cur, tc and un to build the link preview.
//
// Every number is in the units (un) and currency (cur) of the link. Without
// those it's a US trip in dollars and miles, as all links used to be.
//
// When totals show in another currency (tc), or the driver takes Venmo or Cash
// App on a trip that isn't in dollars, the link also holds the exact rate used:
// tx is totals per unit of cur, fx is US dollars per unit of cur, rk is the kind
// of rate and rd its date. A street rate also names its sources (rs), and one
// from Mansa says when it was read (ra): Mansa lets a link keep its rate for 24
// hours, after which the page works the amount out again at today's rate.

import { STATE_GAS_PRICES } from '../data/gasPrices'
import { isCountry, isCurrency, isUnits } from '../data/countries'
import { plainAmount } from './money'
import { positive } from './number'
import { KIND_NAMES, RATE_CREDITS } from './rates'

export const MAX_PASSENGERS = 20

export function buildShareParams(trip) {
  const p = new URLSearchParams()
  if (trip.country !== 'US') p.set('cc', trip.country)
  if (trip.currency !== 'USD') p.set('cur', trip.currency)
  if (trip.totals !== trip.currency) p.set('tc', trip.totals)
  if (trip.units !== 'us') p.set('un', trip.units)
  if (trip.miles) p.set('m', trip.miles)
  if (trip.state) p.set('st', trip.state)
  if (trip.isEV) p.set('ev', '1')
  // 4 decimals keeps a blended city/highway MPG exact to the cent. Naira or won
  // totals run to far bigger numbers, so they need more.
  const decimals = trip.currency === 'USD' && trip.totals === 'USD' && trip.units === 'us' ? 4 : 8
  if (trip.efficiency) p.set('mpg', String(Number(trip.efficiency.toFixed(decimals))))
  if (trip.isEV) p.set('er', trip.electricityRate)
  else if (trip.gasPrice) p.set('gp', trip.gasPrice)
  if (trip.passengers !== 1) p.set('p', String(trip.passengers))
  if (trip.splitMode !== 'even') p.set('sm', trip.splitMode)
  if (trip.splitMode === 'custom' && trip.customShares.length) {
    p.set('cs', trip.customShares.slice(0, trip.passengers).join(','))
  }
  if (trip.roundTrip) p.set('rt', '1')
  if (trip.tolls) p.set('tl', trip.tolls)
  // Without a handle the link is a number the passenger can't act on
  if (trip.venmo) p.set('v', trip.venmo)
  if (trip.cashApp) p.set('ca', trip.cashApp)
  if (trip.rate) {
    if (trip.totals !== trip.currency) p.set('tx', trip.rate.toTotals.toPrecision(10))
    if (trip.currency !== 'USD' && trip.rate.toUSD) p.set('fx', trip.rate.toUSD.toPrecision(10))
    p.set('rk', trip.rate.kind)
    if (trip.rate.date) p.set('rd', trip.rate.date)
    if (trip.rate.sources?.length) p.set('rs', trip.rate.sources.join(','))
    if (trip.rate.takenAt) p.set('ra', trip.rate.takenAt)
  }
  if (trip.perPerson != null) p.set('pp', plainAmount(trip.perPerson, trip.totals))
  return p.toString()
}

// Anyone can edit a link, so every value is checked; a bad one is dropped
// ('' or the default) rather than shown as a wrong total.
export function parseShareParams(search) {
  const p = new URLSearchParams(search)
  const number = key => (positive(p.get(key)) === null ? '' : String(positive(p.get(key))))
  const count = parseInt(p.get('p') ?? '1', 10)
  const passengers = Number.isNaN(count) ? 1 : Math.min(MAX_PASSENGERS, Math.max(0, count))
  const mode = p.get('sm')
  const splitMode = mode === 'cover' || mode === 'custom' ? mode : 'even'
  const state = p.get('st')
  const customShares = splitMode === 'custom' && p.get('cs')
    ? p.get('cs').split(',').slice(0, passengers).map(s => String(Math.min(100, positive(s) ?? 0)))
    : []
  const currency = isCurrency(p.get('cur')) ? p.get('cur') : 'USD'
  const toTotals = positive(p.get('tx'))
  return {
    country:  isCountry(p.get('cc'))   ? p.get('cc')  : 'US',
    currency,
    // Without its rate, a total in another currency can't be worked out
    totals: isCurrency(p.get('tc')) && toTotals ? p.get('tc') : currency,
    rate: {
      toTotals: toTotals ?? 1,
      toUSD: currency === 'USD' ? 1 : positive(p.get('fx')),
      kind: Object.hasOwn(KIND_NAMES, p.get('rk') ?? '') ? p.get('rk') : null,
      date: /^\d{4}-\d\d-\d\d$/.test(p.get('rd') ?? '') ? p.get('rd') : null,
      sources: [...new Set((p.get('rs') ?? '').split(',').filter(source => Object.hasOwn(RATE_CREDITS, source)))],
      takenAt: /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(p.get('ra') ?? '') && !Number.isNaN(Date.parse(p.get('ra'))) ? p.get('ra') : null,
    },
    units:    isUnits(p.get('un'))     ? p.get('un')  : 'us',
    miles: number('m'),
    state: Object.hasOwn(STATE_GAS_PRICES, state ?? '') ? state : '',
    isEV: p.get('ev') === '1',
    efficiency: number('mpg'),
    electricityRate: number('er'),
    gasPrice: number('gp'),
    passengers,
    splitMode,
    customShares,
    roundTrip: p.get('rt') === '1',
    tolls: number('tl'),
    venmo: p.get('v') ?? '',
    cashApp: p.get('ca') ?? '',
  }
}
