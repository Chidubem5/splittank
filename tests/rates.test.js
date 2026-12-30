import { afterEach, describe, expect, it, vi } from 'vitest'
import { combineRates } from '../lib/combineRates'
import { dolarApi, exchangeRateApi, frankfurter, mansa, tradeNaira } from '../lib/rateSources'

const now = Date.parse('2026-12-30T12:00:00Z')
const ngn = (rate, date = '2026-12-29') => ({ NGN: { rate, date } })
const saved = { saved: '2026-12-29T05:23:00Z', official: ngn(1390, '2026-12-28'), worldBank: { SOS: { rate: 35087, date: '2026-12-01' } } }

describe('choosing the official rate', () => {
  it('uses the first source, and says so when the second is over 2% away', () => {
    expect(combineRates({ now, frankfurter: ngn(1400), exchangeRateApi: ngn(1402, '2026-12-30') }).official.NGN).toEqual({ rate: 1400, date: '2026-12-29' })
    expect(combineRates({ now, frankfurter: ngn(1400), exchangeRateApi: ngn(1500, '2026-12-30') }).official.NGN).toEqual({ rate: 1400, date: '2026-12-29', differs: 0.067 })
  })

  it('moves to the second source when the first is a week old or down', () => {
    expect(combineRates({ now, frankfurter: ngn(1300, '2026-12-20'), exchangeRateApi: ngn(1402) }).official.NGN.rate).toBe(1402)
    expect(combineRates({ now, frankfurter: null, exchangeRateApi: ngn(1402) }).official.NGN.rate).toBe(1402)
  })

  it('falls back to the saved copy, with its date, only when both are down', () => {
    const rates = combineRates({ now, saved })
    expect(rates.official.NGN).toEqual({ rate: 1390, date: '2026-12-28' })
    expect(rates.savedOn).toBe('2026-12-29')
    expect(combineRates({ now, saved, frankfurter: ngn(1400) }).savedOn).toBeUndefined()
  })

  it('has nothing to show when nothing answered', () => {
    expect(combineRates({ now })).toEqual({ official: {}, street: {}, savedOn: undefined })
  })
})

describe('choosing the street rate', () => {
  const official = ngn(1400)
  const fresh = { rate: 1487, buy: 1476, sell: 1498, date: '2026-12-30T06:07:00Z' }
  const backup = { rate: 1499, date: '2026-12-30T00:15:00Z' }
  const street = sources => combineRates({ now, frankfurter: official, ...sources }).street.NGN

  it('prefers Mansa, then tradeNAIRA', () => {
    expect(street({ mansa: { NGN: fresh }, tradeNaira: { NGN: backup } })).toMatchObject({ rate: 1487, source: 'mansa' })
    expect(street({ mansa: null, tradeNaira: { NGN: backup } })).toMatchObject({ rate: 1499, source: 'tradeNaira' })
    expect(street({})).toBeUndefined()
  })

  it('skips a rate that is over a day old, crossed, undated or implausible', () => {
    for (const bad of [{ date: '2026-12-29T06:00:00Z' }, { crossed: true }, { date: undefined }, { rate: 14 }, { rate: 1487000 }]) {
      expect(street({ mansa: { NGN: { ...fresh, ...bad } }, tradeNaira: { NGN: backup } }).source).toBe('tradeNaira')
    }
  })

  it('marks World Bank rates as monthly', () => {
    const rates = combineRates({ now, frankfurter: { SOS: { rate: 571, date: '2026-12-29' } }, saved })
    expect(rates.street.SOS).toEqual({ rate: 35087, date: '2026-12-01', source: 'worldBank', monthly: true })
  })
})

describe('reading the sources', () => {
  const answer = (body, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))
  afterEach(() => vi.unstubAllGlobals())

  it('reads Mansa, leaving out currencies whose offers disagree', async () => {
    // Fields from the sample on mansaapi.com/stablecoin-fx-api, with the time as the
    // live API really sends it (an offset, not Z; seen December 30, 2026)
    const row = { currency: 'NGN', stablecoin: 'USDT', buy: 1433.32, sell: 1469.57, mid: 1451.45, official: 1393.62, premium_pct: 4.15, confidence: 'ok', as_of: '2026-12-30T11:07:02.029+00:00' }
    answer({ success: true, data: [row, { ...row, currency: 'GHS', mid: null, confidence: 'none' }, { ...row, currency: 'KES', confidence: 'low' }, { ...row, currency: 'ZAR', buy: 19, sell: 18, mid: 18.5 }, { ...row, currency: 'UGX', mid: 3700, as_of: 'yesterday' }] })
    expect(await mansa('key')).toEqual({
      NGN: { rate: 1451.45, date: '2026-12-30T11:07:02Z', buy: 1433.32, sell: 1469.57, crossed: false },
      ZAR: { rate: 18.5, date: '2026-12-30T11:07:02Z', buy: 19, sell: 18, crossed: true },
    })
    expect(fetch.mock.calls[0][1].headers).toEqual({ Authorization: 'Bearer key' })
  })

  it('turns the other street sources\' times into UTC too, as they really send them', async () => {
    answer({ parallel: { USD: 1495 }, updated: '2026-12-30T12:13:13+00:00' })
    expect(await tradeNaira()).toEqual({ NGN: { rate: 1495, date: '2026-12-30T12:13:13Z' } })
    answer({ parallel: { USD: 1495 }, updated: 'soon' })
    await expect(tradeNaira()).rejects.toThrow('no usable rates')
    answer({ compra: 1400, venta: 1420, fechaActualizacion: '2026-12-30T21:02:00.000Z' })
    expect((await dolarApi()).ARS).toEqual({ rate: 1410, date: '2026-12-30T21:02:00Z', buy: 1400, sell: 1420 })
  })

  it('fails clearly when an answer has no rates in it', async () => {
    answer({ success: false }, 401)
    await expect(mansa('key')).rejects.toThrow('HTTP 401')
    answer({ success: true, data: { items: [] } })
    await expect(mansa('key')).rejects.toThrow('unexpected answer with items')
    answer({ result: 'error', 'error-type': 'quota-reached' })
    await expect(exchangeRateApi('key')).rejects.toThrow('quota-reached')
  })

  it('leaves out the wrong Zimbabwe rate, and adds the dollar to Frankfurter', async () => {
    answer({ result: 'success', time_last_update_unix: 1798588801, conversion_rates: { USD: 1, NGN: 1401.8, ZWG: 2, XYZ: 5 } })
    expect(Object.keys(await exchangeRateApi('key'))).toEqual(['USD', 'NGN'])
    answer([{ date: '2026-12-29', base: 'USD', quote: 'NGN', rate: 1403.43 }])
    expect(await frankfurter()).toMatchObject({ NGN: { rate: 1403.43, date: '2026-12-29' }, USD: { rate: 1 } })
  })
})

describe('api/rates', () => {
  const ask = async () => {
    vi.resetModules()
    const { default: handler } = await import('../api/rates')
    const out = { headers: {} }
    const res = { setHeader: (k, v) => { out.headers[k] = v }, status: code => { out.code = code; return res }, json: body => { out.body = body } }
    await handler({}, res)
    return out
  }
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('never shows a key, even when a request fails with one in its message', async () => {
    vi.stubEnv('EXCHANGERATE_API_KEY', 'secret-one')
    vi.stubEnv('MANSA_API_KEY', 'secret-two\n')
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      if (url.includes('frankfurter')) return new Response(JSON.stringify([{ date: new Date().toISOString().slice(0, 10), quote: 'NGN', rate: 1400 }]))
      throw new TypeError(`Failed to fetch ${url} ${options.headers?.Authorization}`)
    }))
    const { code, body } = await ask()
    expect(code).toBe(200)
    expect(body.official.NGN.rate).toBe(1400)
    expect(body.sources).toMatchObject({ frankfurter: 'ok', exchangeRateApi: 'failed: TypeError', mansa: 'failed: TypeError' })
    expect(JSON.stringify(body)).not.toContain('secret')
  })
})

describe('asking a failed source again', () => {
  const HOUR = 3600
  const memory = () => { const m = new Map(); return { get: async k => m.get(k), set: async (k, v) => { m.set(k, v) } } }

  async function requestsInADay(source) {
    const { load } = await import('../api/rates.js')
    const read = vi.fn(async () => { throw new Error('down') })
    const cache = memory()
    for (let t = 0; t < 24 * HOUR; t += 60) await load('test', { ...source, read }, cache, t)
    return read.mock.calls.length
  }

  it('retries the keyed sources once an hour at most', async () => {
    const { SOURCES } = await import('../api/rates.js')
    for (const name of ['exchangeRateApi', 'mansa']) {
      expect(SOURCES[name].retry).toBeGreaterThanOrEqual(HOUR)
      expect(await requestsInADay(SOURCES[name])).toBeLessThanOrEqual(24)
    }
  })

  it('still retries the free sources every ten minutes', async () => {
    const { SOURCES } = await import('../api/rates.js')
    expect(await requestsInADay(SOURCES.frankfurter)).toBe(144)
  })
})
