import { describe, it, expect } from 'vitest'
import { buildShareParams, parseShareParams, MAX_PASSENGERS } from './shareLink'
import { linkRateExpired, rateDetails } from './rates'

const trip = {
  country: 'US', currency: 'USD', totals: 'USD', units: 'us',
  miles: '448.8', state: 'Florida', isEV: false, efficiency: 31.285714, gasPrice: '3.06',
  electricityRate: '0.16', passengers: 2, splitMode: 'even', customShares: [], roundTrip: true,
  tolls: '6.54', venmo: 'alice', cashApp: '', perPerson: 17.0123,
}

describe('share links', () => {
  it('carries the gas price and MPG so the passenger can see a total', () => {
    const r = parseShareParams(buildShareParams(trip))
    expect(r).toMatchObject({
      miles: '448.8', state: 'Florida', isEV: false, efficiency: '31.2857', gasPrice: '3.06',
      passengers: 2, splitMode: 'even', roundTrip: true, tolls: '6.54', venmo: 'alice',
    })
  })

  it('reproduces a large gas cost to the cent with a blended MPG', () => {
    const cost = mpg => (5000 / mpg) * 5.25
    const r = parseShareParams(buildShareParams(trip))
    expect(cost(Number(r.efficiency)).toFixed(2)).toBe(cost(trip.efficiency).toFixed(2))
  })

  it('round-trips EV and custom-split trips', () => {
    const r = parseShareParams(buildShareParams({
      ...trip, isEV: true, efficiency: 3.87, splitMode: 'custom', customShares: ['60', 40],
    }))
    expect(r).toMatchObject({
      isEV: true, efficiency: '3.87', electricityRate: '0.16', gasPrice: '',
      splitMode: 'custom', customShares: ['60', '40'],
    })
  })

  it('still opens links made before gas links carried MPG', () => {
    const r = parseShareParams('?m=300&st=California&co=Los+Angeles+County&p=3&v=bob')
    expect(r).toMatchObject({ miles: '300', state: 'California', passengers: 3, efficiency: '', venmo: 'bob' })
  })

  it('carries the country, currency and units of a trip abroad', () => {
    const abroad = { ...trip, country: 'NG', currency: 'NGN', totals: 'NGN', units: 'metric', miles: '150', state: '', efficiency: 8.123456789, perPerson: 7300 }
    const params = buildShareParams(abroad)
    expect(parseShareParams(params)).toMatchObject({ country: 'NG', currency: 'NGN', totals: 'NGN', units: 'metric', miles: '150', efficiency: '8.12345679' })
    expect(params).toContain('pp=7300.00')
    expect(buildShareParams({ ...abroad, currency: 'JPY', totals: 'JPY', perPerson: 2923.33 })).toContain('pp=2923')
  })

  it('leaves US links as they were, and reads links without a currency as US trips', () => {
    expect(buildShareParams(trip)).toBe('m=448.8&st=Florida&mpg=31.2857&gp=3.06&p=2&rt=1&tl=6.54&v=alice&pp=17.01')
    expect(parseShareParams('?m=300&cc=ZZ&cur=naira&un=parsecs')).toMatchObject({ country: 'US', currency: 'USD', units: 'us' })
  })

  it('carries the exact rate behind converted totals', () => {
    const naira = { ...trip, country: 'NG', currency: 'NGN', totals: 'GBP', units: 'metric', state: '', perPerson: 12.344 }
    const params = buildShareParams({ ...naira, rate: { toTotals: 0.75 / 1487, toUSD: 1 / 1487, kind: 'street', date: '2026-12-30' } })
    const { currency, totals, rate } = parseShareParams(params)
    expect({ currency, totals }).toEqual({ currency: 'NGN', totals: 'GBP' })
    expect(rate).toMatchObject({ kind: 'street', date: '2026-12-30' })
    expect(5000000 * rate.toTotals).toBeCloseTo(5000000 * 0.75 / 1487, 4)
    expect(5000000 * rate.toUSD).toBeCloseTo(5000000 / 1487, 4)
    expect(params).toContain('pp=12.34')
  })

  it('names a street rate\'s sources and when a Mansa rate was read', () => {
    const naira = { ...trip, country: 'NG', currency: 'NGN', totals: 'USD', units: 'metric', venmo: '', perPerson: 4.91 }
    const params = buildShareParams({ ...naira, rate: { toTotals: 1 / 1487, toUSD: 1 / 1487, kind: 'street', date: '2026-12-30', sources: ['mansa'], takenAt: '2026-12-30T06:07:00Z' } })
    expect(params).toContain('&rs=mansa&ra=2026-12-30T06%3A07%3A00Z&pp=4.91')
    expect(parseShareParams(params).rate).toMatchObject({ sources: ['mansa'], takenAt: '2026-12-30T06:07:00Z' })
  })

  it('accepts a time with a UTC offset, and always writes it in Z', () => {
    expect(parseShareParams('?m=300&cur=NGN&rs=mansa&ra=2026-12-30T11%3A07%3A02.029%2B00%3A00').rate.takenAt).toBe('2026-12-30T11:07:02Z')
    expect(parseShareParams('?m=300&cur=NGN&rs=mansa&ra=2026-12-30T12%3A07%3A02%2B01%3A00').rate.takenAt).toBe('2026-12-30T11:07:02Z')
    expect(parseShareParams('?m=300&cur=NGN&rs=mansa&ra=2026-12-30T11%3A07%3A02').rate.takenAt).toBeNull()   // no zone: can't tell when
  })

  it('keeps a fresh Mansa rate, read in Mansa\'s real time format, all the way through a link', () => {
    const rates = { official: { NGN: { rate: 1400, date: '2026-12-30' } }, street: { NGN: { rate: 1487, date: '2026-12-30T11:07:02.029+00:00', source: 'mansa' } } }
    const details = rateDetails(rates, 'NGN', 'USD', 'street')
    const naira = { ...trip, country: 'NG', currency: 'NGN', totals: 'USD', units: 'metric', perPerson: 4.91 }
    const { rate } = parseShareParams(buildShareParams({ ...naira, rate: { toTotals: 1 / 1487, toUSD: 1 / 1487, kind: 'street', ...details } }))
    expect(rate.takenAt).toBe('2026-12-30T11:07:02Z')
    expect(linkRateExpired(rate, Date.parse('2026-12-30T12:07:02Z'))).toBe(false)
    expect(linkRateExpired(rate, Date.parse('2026-12-31T11:07:03Z'))).toBe(true)
  })

  it('leaves both out of official and typed rates', () => {
    const naira = { ...trip, country: 'NG', currency: 'NGN', totals: 'USD', units: 'metric' }
    for (const kind of ['official', 'own']) {
      expect(buildShareParams({ ...naira, rate: { toTotals: 1 / 1400, toUSD: 1 / 1400, kind, date: null } })).not.toMatch(/rs=|ra=/)
    }
  })

  it('drops made-up sources and times', () => {
    expect(parseShareParams('?m=300&cur=NGN&rs=mansa,evil,mansa&ra=%3Cb%3E').rate).toMatchObject({ sources: ['mansa'], takenAt: null })
    expect(parseShareParams('?m=300&cur=NGN&ra=2026-13-45T99:00:00Z').rate.takenAt).toBeNull()
    expect(parseShareParams('?m=300').rate).toMatchObject({ sources: [], takenAt: null })
  })

  it('makes US dollar links exactly as before', () => {
    expect(buildShareParams(trip)).toBe('m=448.8&st=Florida&mpg=31.2857&gp=3.06&p=2&rt=1&tl=6.54&v=alice&pp=17.01')
  })

  it('ignores totals in a currency the link has no rate for', () => {
    expect(parseShareParams('?m=300&cur=NGN&tc=USD')).toMatchObject({ currency: 'NGN', totals: 'NGN', rate: { toTotals: 1, toUSD: null } })
    expect(parseShareParams('?m=300&cur=NGN&tc=USD&tx=0.0007&rk=toString&rd=%3Cb%3E')).toMatchObject({ totals: 'USD', rate: { toTotals: 0.0007, kind: null, date: null } })
    expect(parseShareParams('?m=300')).toMatchObject({ totals: 'USD', rate: { toTotals: 1, toUSD: 1 } })
  })

  it('drops values that would produce a wrong total', () => {
    const r = parseShareParams('?m=-300&gp=abc&mpg=0&st=Narnia&p=999999999&sm=custom&cs=-5,400,x')
    expect(r).toMatchObject({
      miles: '', gasPrice: '', efficiency: '', state: '',
      passengers: MAX_PASSENGERS, customShares: ['0', '100', '0'],
    })
  })

  it('defaults to one passenger splitting evenly', () => {
    expect(parseShareParams('')).toMatchObject({ passengers: 1, splitMode: 'even', miles: '' })
    expect(parseShareParams('?p=0').passengers).toBe(0)
  })
})
