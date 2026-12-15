// shareLink.js — turns a trip into URL query params and back.
//
// The link always carries the gas price and MPG that were actually used, so a
// passenger sees the same amount as the sender no matter what prices do later.
// middleware.js also reads m, p and pp to build the link preview.

import { STATE_GAS_PRICES } from '../data/gasPrices'
import { positive } from './number'

export const MAX_PASSENGERS = 20

export function buildShareParams(trip) {
  const p = new URLSearchParams()
  if (trip.miles) p.set('m', trip.miles)
  if (trip.state) p.set('st', trip.state)
  if (trip.isEV) p.set('ev', '1')
  // 4 decimals keeps a blended city/highway MPG exact to the cent
  if (trip.efficiency) p.set('mpg', String(Number(trip.efficiency.toFixed(4))))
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
  if (trip.perPerson != null) p.set('pp', trip.perPerson.toFixed(2))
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
  return {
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
