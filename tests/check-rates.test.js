import { describe, expect, it } from 'vitest'
import { checkRates, report } from '../scripts/check-rates.mjs'

const now = Date.parse('2026-12-30T12:00:00Z')
const codes = ['EUR', 'KES', 'NGN', 'USD']
const sources = { frankfurter: 'ok', exchangeRateApi: 'ok', mansa: 'ok', tradeNaira: 'ok', dolarApi: 'ok', saved: 'ok' }
const good = () => ({
  official: { EUR: { rate: 0.94, date: '2026-12-30' }, KES: { rate: 129, date: '2026-12-29' }, NGN: { rate: 1394, date: '2026-12-30' } },
  street: { NGN: { rate: 1487, date: '2026-12-30T06:00:00Z', source: 'mansa' } },
  sources: { ...sources },
})
const check = rates => checkRates(rates, { codes, now })

describe('the weekly rate check', () => {
  it('passes a complete, fresh answer', () => {
    expect(check(good())).toEqual([])
  })

  it('reports a currency with no official rate', () => {
    const rates = good(); delete rates.official.KES
    expect(check(rates)).toEqual(['No official rate for 1 currency: KES'])
  })

  it('reports an official rate over 10 days old, or with no date', () => {
    const rates = good()
    rates.official.EUR.date = '2026-12-19'
    delete rates.official.KES.date
    expect(check(rates)).toEqual(['Official rate over 10 days old for EUR (2026-12-19), KES (no date)'])
    rates.official.EUR.date = '2026-12-20'
    rates.official.KES.date = '2026-12-20'
    expect(check(rates)).toEqual([])
  })

  it('reports every source that is not ok', () => {
    const rates = good()
    rates.sources.mansa = 'no key'
    rates.sources.saved = 'failed: HTTP 404'
    expect(check(rates)).toEqual(['Source mansa: no key', 'Source saved: failed: HTTP 404'])
  })

  it('reports a missing naira street rate', () => {
    const rates = good(); rates.street = {}
    expect(check(rates)).toEqual(['No naira street rate'])
  })

  it('reports an empty or broken answer instead of passing it', () => {
    expect(check({})).toEqual(['No official rate for 3 currencies: EUR, KES, NGN', 'The answer lists no sources', 'No naira street rate'])
    expect(check(null)).toHaveLength(3)
  })

  it('writes one line per problem', () => {
    expect(report('saved.json', ['No naira street rate'])).toBe('The exchange rate check found 1 problem in saved.json:\n\n- No naira street rate\n')
  })
})
