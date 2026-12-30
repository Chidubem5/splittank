import { describe, expect, it } from 'vitest'
import { CURRENCY_CODES } from '../data/countries'
import { searchCurrencies } from './currencySearch'

const first = text => searchCurrencies(text)[0]

describe('searching currencies', () => {
  it('finds a currency by the country that uses it, including common other names', () => {
    expect(first('UK')).toBe('GBP')
    expect(first('Britain')).toBe('GBP')
    expect(first('Germany')).toBe('EUR')
    expect(first('Senegal')).toBe('XOF')
    expect(first('USA')).toBe('USD')
    expect(first('United States')).toBe('USD')
  })

  it('puts an exact code first', () => {
    expect(first('usd')).toBe('USD')
    expect(first('EUR')).toBe('EUR')
    expect(first('XOF')).toBe('XOF')
  })

  it('still finds a currency by its own name', () => {
    expect(first('naira')).toBe('NGN')
    expect(first('yen')).toBe('JPY')
    expect(searchCurrencies('dollar')).toEqual(expect.arrayContaining(['USD', 'AUD', 'CAD']))
  })

  it('ignores capitals, accents and spaces around the search', () => {
    expect(first('  nigeria ')).toBe('NGN')
    expect(first('cote d')).toBe('XOF')
  })

  it('lists each currency once, and everything for an empty search', () => {
    const euro = searchCurrencies('e')
    expect(new Set(euro).size).toBe(euro.length)
    expect(searchCurrencies('')).toEqual(CURRENCY_CODES)
  })

  it('returns nothing for a search that matches nothing', () => {
    expect(searchCurrencies('zzzz')).toEqual([])
  })
})
