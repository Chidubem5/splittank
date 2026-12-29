import { describe, it, expect } from 'vitest'
import { COUNTRY_CODES, countryFromAddress, countryName, currencyOf, isCountry, unitsOf } from './countries'
import { guessCountry } from '../utils/region'

describe('countries', () => {
  it('has a name, currency and units for every country', () => {
    expect(COUNTRY_CODES.length).toBeGreaterThan(195)
    for (const c of COUNTRY_CODES) {
      expect(countryName(c)).not.toBe(c)
      expect(currencyOf(c)).toMatch(/^[A-Z]{3}$/)
    }
  })

  it('starts people in the units they use', () => {
    expect([currencyOf('US'), unitsOf('US')]).toEqual(['USD', 'us'])
    expect([currencyOf('GB'), unitsOf('GB')]).toEqual(['GBP', 'uk'])
    expect([currencyOf('NG'), unitsOf('NG')]).toEqual(['NGN', 'metric'])
    expect([currencyOf('IN'), unitsOf('IN')]).toEqual(['INR', 'kmpl'])
  })

  it('reads the country from an OpenStreetMap address', () => {
    expect(countryFromAddress({ country_code: 'ng' })).toBe('NG')
    expect(countryFromAddress({ country_code: 'us', state: 'Georgia', 'ISO3166-2-lvl4': 'US-GA' })).toBe('US')
    expect(countryFromAddress({ country_code: 'us', 'ISO3166-2-lvl4': 'US-PR' })).toBe('PR')
    expect(countryFromAddress({ country_code: 'cn', 'ISO3166-2-lvl3': 'CN-HK' })).toBe('HK')
    expect(countryFromAddress({})).toBe(null)
  })

  it('guesses from the browser language, or the US', () => {
    expect(guessCountry('en-GB')).toBe('GB')
    for (const l of ['en', 'es-419', 'not a language', undefined]) expect(guessCountry(l)).toBe('US')
    expect(isCountry('toString')).toBe(false)
  })
})
