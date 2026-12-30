import { describe, expect, it } from 'vitest'
import { dollarRate, formatRate, linkRateExpired, pairRate, quoteOrder, rateDetails, rateKind, rateOptions, tripRates } from './rates'

const date = '2026-12-29'
const rates = {
  official: {
    USD: { rate: 1, date }, NGN: { rate: 1400, date }, EUR: { rate: 0.85, date }, GBP: { rate: 0.75, date: '2026-12-28' }, KES: { rate: 130, date },
    ZAR: { rate: 17.8, date }, SOS: { rate: 571, date }, SDG: { rate: 600, date }, XOF: { rate: 560, date, differs: 0.04 },
  },
  street: {
    NGN: { rate: 1487, date: '2026-12-30T06:07:00Z', source: 'mansa' }, KES: { rate: 130.2, date: '2026-12-30T06:07:00Z', source: 'mansa' },
    ZAR: { rate: 18.9, date: '2026-12-30T06:07:00Z', source: 'mansa' }, SOS: { rate: 35087, date: '2026-12-01', source: 'worldBank', monthly: true },
  },
}
const none = { official: {}, street: {} }
const start = (a, b, from = rates) => rateOptions(from, a, b).start

describe('which rate to start on', () => {
  it('starts naira on the street rate and other currencies on the official one', () => {
    expect(start('NGN', 'USD')).toBe('street')
    expect(start('GBP', 'NGN')).toBe('street')
    expect(start('ZAR', 'USD')).toBe('official')
    expect(start('EUR', 'GBP')).toBe('official')
  })

  it('falls back to the official naira rate when there is no street one', () => {
    expect(start('NGN', 'USD', { ...rates, street: {} })).toBe('official')
  })

  it('asks when the two are over 50% apart, or when the street rate is unknown', () => {
    expect(start('SOS', 'USD')).toBeNull()
    expect(rateOptions(rates, 'SDG', 'EUR')).toEqual({ official: true, street: false, unknown: 'SDG', start: null })
  })

  it('asks for a typed rate when there are no rates at all', () => {
    expect(rateOptions(none, 'NGN', 'USD')).toMatchObject({ official: false, start: null })
  })

  it('only offers a street rate that is over 2% away, except for naira', () => {
    expect(rateOptions(rates, 'KES', 'USD').street).toBe(false)
    expect(rateOptions(rates, 'ZAR', 'USD').street).toBe(true)
    expect(rateOptions({ ...rates, street: { NGN: { rate: 1401, date } } }, 'NGN', 'USD').street).toBe(true)
  })

  it('ignores a pick that this pair does not have', () => {
    expect(rateKind(rateOptions(rates, 'EUR', 'USD'), { kind: 'street' })).toBe('official')
    expect(rateKind(rateOptions(rates, 'NGN', 'USD'), { kind: 'official' })).toBe('official')
    expect(rateKind(rateOptions(none, 'NGN', 'USD'), { kind: 'own' })).toBe('own')
  })
})

describe('converting', () => {
  it('goes through the dollar', () => {
    expect(50000 * pairRate(rates, 'NGN', 'USD', 'street')).toBeCloseTo(33.62, 2)
    expect(50000 * pairRate(rates, 'NGN', 'USD', 'official')).toBeCloseTo(35.71, 2)
    expect(100 * pairRate(rates, 'GBP', 'NGN', 'street')).toBeCloseTo(198266.67, 2)
    expect(pairRate(rates, 'EUR', 'EUR', null)).toBe(1)
    expect(pairRate(rates, 'EUR', 'USD', null)).toBeNull()
  })

  it('reads a typed rate in the order it is shown, whichever way the money goes', () => {
    expect(quoteOrder(rates, 'NGN', 'USD')).toEqual(['USD', 'NGN'])
    expect(quoteOrder(none, 'NGN', 'USD')).toEqual(['USD', 'NGN'])
    expect(pairRate(rates, 'NGN', 'USD', 'own', 1500)).toBeCloseTo(1 / 1500, 10)
    expect(pairRate(rates, 'USD', 'NGN', 'own', 1500)).toBe(1500)
    expect(pairRate(rates, 'USD', 'NGN', 'own', null)).toBeNull()
  })

  it('gives a trip its totals rate and its dollar rate', () => {
    expect(tripRates(rates, 'NGN', 'USD', 'street')).toEqual({ toTotals: 1 / 1487, toUSD: 1 / 1487 })
    expect(tripRates(rates, 'NGN', 'NGN', 'street')).toEqual({ toTotals: 1, toUSD: 1 / 1487 })
    expect(tripRates(rates, 'USD', 'NGN', 'street')).toEqual({ toTotals: 1487, toUSD: 1 })
    const pounds = tripRates(rates, 'NGN', 'GBP', 'street')
    expect(pounds.toTotals).toBeCloseTo(0.75 / 1487, 10)
    expect(pounds.toUSD).toBeCloseTo(1 / 1487, 10)
    expect(tripRates(rates, 'SOS', 'USD', null)).toBeNull()
    expect(tripRates(none, 'NGN', 'GBP', 'own', 2000)).toMatchObject({ toUSD: null })
  })
})

describe('describing a rate', () => {
  it('gives the oldest date and every street source', () => {
    expect(rateDetails(rates, 'GBP', 'EUR', 'official')).toEqual({ date: '2026-12-28', sources: [], takenAt: null, monthly: false, differs: 0 })
    expect(rateDetails(rates, 'NGN', 'USD', 'street')).toMatchObject({ date: '2026-12-30', sources: ['mansa'] })
    expect(rateDetails(rates, 'SOS', 'NGN', 'street')).toMatchObject({ date: '2026-12-01', sources: ['worldBank', 'mansa'], monthly: true })
    expect(rateDetails(rates, 'XOF', 'USD', 'official').differs).toBe(0.04)
  })

  it('says when a Mansa rate was read, the oldest if there are two', () => {
    expect(rateDetails(rates, 'NGN', 'USD', 'street').takenAt).toBe('2026-12-30T06:07:00Z')
    expect(rateDetails({ ...rates, street: { ...rates.street, ZAR: { ...rates.street.ZAR, date: '2026-12-30T05:00:00Z' } } }, 'NGN', 'ZAR', 'street').takenAt).toBe('2026-12-30T05:00:00Z')
    expect(rateDetails(rates, 'NGN', 'USD', 'official').takenAt).toBeNull()
    expect(rateDetails(rates, 'SOS', 'USD', 'street').takenAt).toBeNull()   // World Bank has no time limit
  })

  it('keeps enough digits at any size', () => {
    expect([1487, 35087.4, 130.24, 17.8346, 0.0005432].map(formatRate)).toEqual(['1,487', '35,087.4', '130.24', '17.835', '0.0005432'])
  })
})

describe('dollarRate', () => {
  it('lets a dollar trip pay in dollars before rates arrive or after they fail', () => {
    expect(dollarRate('USD', null)).toBe(1)
    expect(dollarRate('USD', undefined)).toBe(1)
  })

  it('uses the trip rate when there is one, and nothing otherwise', () => {
    expect(dollarRate('NGN', { toUSD: 1 / 1487, toTotals: 1 / 1487 })).toBeCloseTo(1 / 1487)
    expect(dollarRate('NGN', null)).toBeNull()
  })
})

describe('when a shared link stops using its rate', () => {
  const read = Date.parse('2026-12-30T06:07:00Z')
  const mansa = { kind: 'street', sources: ['mansa'], takenAt: '2026-12-30T06:07:00Z' }
  const minute = 60 * 1000, day = 24 * 60 * minute

  it('keeps a Mansa rate for just under 24 hours and drops it after', () => {
    expect(linkRateExpired(mansa, read + day - minute)).toBe(false)
    expect(linkRateExpired(mansa, read + day)).toBe(true)
    expect(linkRateExpired(mansa, read + day + minute)).toBe(true)
  })

  it('drops a Mansa rate with no time, or a broken one', () => {
    expect(linkRateExpired({ ...mansa, takenAt: null }, read)).toBe(true)
    expect(linkRateExpired({ ...mansa, takenAt: 'soon' }, read)).toBe(true)
  })

  it('never drops official, typed, other street or dollar rates, or old links', () => {
    const later = read + 365 * day
    expect(linkRateExpired({ kind: 'official', sources: [], takenAt: null }, later)).toBe(false)
    expect(linkRateExpired({ kind: 'own', sources: [] }, later)).toBe(false)
    expect(linkRateExpired({ kind: 'street', sources: ['tradeNaira'], takenAt: null }, later)).toBe(false)
    expect(linkRateExpired({ toTotals: 1, toUSD: 1, kind: null }, later)).toBe(false)
    expect(linkRateExpired(undefined, later)).toBe(false)
  })
})
