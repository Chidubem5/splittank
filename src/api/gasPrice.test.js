import { describe, it, expect } from 'vitest'
import { normalizeCounty, metrosForState, metroForCounty } from './gasPrice'

describe('normalizeCounty', () => {
  it('strips the "County" suffix and lowercases', () => {
    expect(normalizeCounty('Harris County')).toBe('harris')
  })

  it('strips Louisiana-style "Parish" and Alaska-style "Borough"/"Census Area"', () => {
    expect(normalizeCounty('Orleans Parish')).toBe('orleans')
    expect(normalizeCounty('Juneau Borough')).toBe('juneau')
    expect(normalizeCounty('Nome Census Area')).toBe('nome')
  })

  it('strips "Municipality" (used in a handful of states)', () => {
    expect(normalizeCounty('Anchorage Municipality')).toBe('anchorage')
  })

  it('leaves names without a recognized suffix untouched aside from casing', () => {
    expect(normalizeCounty('Miami-Dade')).toBe('miami-dade')
  })
})

describe('metro areas', () => {
  it('lists the metros with their own price in a state', () => {
    expect(metrosForState('California').map(m => m.label)).toEqual(['Los Angeles metro', 'San Francisco metro'])
    expect(metrosForState('Wyoming')).toEqual([])
  })

  it('finds the metro for a detected county', () => {
    expect(metroForCounty('Los Angeles County', 'California')).toBe('Y05LA')
    expect(metroForCounty('Lake County', 'Ohio')).toBe('YCLE')
    expect(metroForCounty('Lake County', 'Florida')).toBe('')
    expect(metroForCounty(null, 'Florida')).toBe('')
  })
})
