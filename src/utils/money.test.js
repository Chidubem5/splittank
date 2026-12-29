import { describe, it, expect } from 'vitest'
import { formatMoney, formatUnitPrice, plainAmount, currencySymbol } from './money'
import { CURRENCY_CODES } from '../data/countries'

const plain = s => s.replace(/\s/g, ' ')   // Intl uses special spaces

describe('money', () => {
  it('uses the decimals each currency has', () => {
    expect(formatMoney(12.5)).toBe('$12.50')
    expect(formatMoney(18500, 'NGN')).toBe('₦18,500.00')
    expect(formatMoney(1250.6, 'JPY')).toBe('¥1,251')
    expect(plain(formatMoney(4300.4, 'XOF'))).toBe('F CFA 4,300')
    expect(plain(formatMoney(3.2567, 'KWD'))).toBe('KWD 3.257')
    expect(plainAmount(1250.6, 'JPY')).toBe('1251')
  })

  it('shows the same amount a payment link asks for', () => {
    for (const n of [1.005, 8.575, 13.255, 0.125]) expect(formatMoney(n)).toBe(`$${plainAmount(n)}`)
  })

  it('only gives the bare $ to US dollars', () => {
    expect(CURRENCY_CODES.filter(c => currencySymbol(c) === '$')).toEqual(['USD'])
  })

  it('gives every currency its own symbol', () => {
    expect(new Set(CURRENCY_CODES.map(currencySymbol)).size).toBe(CURRENCY_CODES.length)
  })

  it('keeps the third decimal on prices per litre', () => {
    expect(formatUnitPrice(3.459)).toBe('$3.46')
    expect(formatUnitPrice(1.789, 'EUR', 'L')).toBe('€1.789')
    expect(formatUnitPrice(1050, 'NGN', 'L')).toBe('₦1,050.00')
  })
})
