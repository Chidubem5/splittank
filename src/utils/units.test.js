import { describe, it, expect } from 'vitest'
import { UNITS, toUS, fromUS, entryInUS, entryText, tripLength } from './units'

describe('units', () => {
  it('leaves US numbers untouched', () => {
    for (const kind of ['distance', 'volume', 'price', 'economy', 'ev']) expect(fromUS(kind, 28.123456789, 'us')).toBe(28.123456789)
  })

  it('converts known values', () => {
    expect(fromUS('distance', 100, 'metric')).toBeCloseTo(160.934, 3)
    expect(fromUS('economy', 28, 'metric')).toBeCloseTo(8.4, 2)      // L/100 km
    expect(fromUS('economy', 28, 'kmpl')).toBeCloseTo(11.9, 2)       // km/L
    expect(fromUS('economy', 28, 'uk')).toBeCloseTo(33.63, 2)        // UK mpg
    expect(fromUS('price', 3.785411784, 'metric')).toBeCloseTo(1, 9) // per litre
    expect(fromUS('ev', 4, 'metric')).toBeCloseTo(15.53, 2)          // kWh/100 km
  })

  it('undoes itself in every system', () => {
    for (const units of Object.keys(UNITS)) {
      for (const kind of ['distance', 'volume', 'price', 'economy', 'ev']) expect(toUS(kind, fromUS(kind, 37.5, units), units)).toBeCloseTo(37.5, 9)
    }
  })

  it('shows a typed number in other units without changing what was typed', () => {
    const typed = { text: '150', units: 'metric' }
    expect(entryText('distance', typed, 'us')).toBe('93.2')
    expect(entryText('distance', typed, 'metric')).toBe('150')
    expect(entryInUS('distance', typed)).toBeCloseTo(93.2057, 4)
  })

  it('treats blank and unusable entries as missing', () => {
    expect(entryText('distance', null, 'us')).toBe('')
    expect(entryText('distance', { text: '-', units: 'metric' }, 'us')).toBe('-')
    for (const entry of [null, { text: '', units: 'metric' }, { text: '0', units: 'metric' }]) expect(entryInUS('economy', entry)).toBe(null)
  })

  it('words a trip length', () => {
    expect(tripLength(150, 'us')).toBe('150-mile')
    expect(tripLength(150, 'uk')).toBe('150-mile')
    expect(tripLength(240, 'metric')).toBe('240 km')
  })
})
