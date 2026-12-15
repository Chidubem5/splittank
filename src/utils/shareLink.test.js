import { describe, it, expect } from 'vitest'
import { buildShareParams, parseShareParams, MAX_PASSENGERS } from './shareLink'

const trip = {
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
