import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'

const ok = body => ({ ok: true, json: async () => body })

// Serves the real files in public/vehicles and hands live API calls to `live`.
function stubFetch(live) {
  const mock = vi.fn(async (url, init) => {
    if (url.startsWith('/vehicles/')) return ok(JSON.parse(readFileSync(`public${url}`, 'utf8')))
    return live(url, init)
  })
  vi.stubGlobal('fetch', mock)
  return mock
}

const liveCalls = mock => mock.mock.calls.filter(([url]) => url.includes('fueleconomy.gov'))

describe('fuelEconomy', () => {
  let api
  beforeEach(async () => {
    vi.resetModules()   // clears the "live API is down" flag between tests
    api = await import('./fuelEconomy')
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('uses the live API when it is up', async () => {
    const mock = stubFetch(async () => ok({ menuItem: [{ value: '2030' }, { value: '2031' }] }))
    expect(await api.getYears()).toEqual(['2031', '2030'])
    expect(mock).toHaveBeenCalledTimes(1)
  })

  it('walks the whole cascade from bundled data during an outage', async () => {
    const mock = stubFetch(async () => ({ ok: false, status: 503 }))
    expect(await api.getYears()).toContain('2020')
    expect(await api.getMakes('2020')).toContain('Toyota')
    expect(await api.getModels('2020', 'Toyota')).toContain('Corolla')
    const [trim] = await api.getOptions('2020', 'Toyota', 'Corolla')
    const mpg = await api.getVehicleMPG(trim.value, '2020')
    expect(mpg.combined).toBeGreaterThan(20)
    expect(mpg.isEV).toBe(false)
    expect(liveCalls(mock)).toHaveLength(1)   // only the first call waits on the dead API
  })

  it('returns EV efficiency from bundled data', async () => {
    stubFetch(async () => { throw new TypeError('Failed to fetch') })
    const model = (await api.getModels('2020', 'Tesla')).find(m => m.startsWith('Model 3'))
    const [trim] = await api.getOptions('2020', 'Tesla', model)
    const mpg = await api.getVehicleMPG(trim.value, '2020')
    expect(mpg.isEV).toBe(true)
    expect(mpg.combMiPerKwh).toBeGreaterThan(2)
    expect(mpg.epaRange).toBeGreaterThan(100)
  })

  it('falls back when the live API hangs', async () => {
    vi.useFakeTimers()
    stubFetch((url, { signal }) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')))
    }))
    const years = api.getYears()
    await vi.advanceTimersByTimeAsync(5000)
    expect(await years).toContain('2020')
  })
})
