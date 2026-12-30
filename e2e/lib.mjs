import fs from 'node:fs'
import { createRequire } from 'node:module'
import { chromium } from 'playwright'

export { chromium }
export const OLD = process.env.OLD_URL ?? 'http://localhost:4101'   // the live site's code
export const NEW = process.env.NEW_URL ?? 'http://localhost:4102'   // this branch
const states = fs.readFileSync(createRequire(import.meta.url).resolve('us-atlas/states-10m.json'))

// A straight Orlando to Atlanta line, dense enough to look like a road
const line = (a, b, n = 400) => Array.from({ length: n }, (_, i) => [a[0] + (b[0]-a[0])*i/(n-1), a[1] + (b[1]-a[1])*i/(n-1)])
const d='2026-12-28', st=(rate,buy,sell)=>({rate,buy,sell,date:'2026-12-28T17:07:00.000+00:00',source:'mansa'})   /* Mansa's real time format */
export const RATES = { official: Object.fromEntries(Object.entries({USD:1,NGN:1400,EUR:0.85,GBP:0.75,JPY:155.2,CAD:1.37,ZAR:17.8,SOS:571,SDG:600,XOF:557.6,MXN:17.9}).map(([k,rate])=>[k,{rate,date:d}])),
  street: { NGN: st(1487,1476,1498), ZAR: st(18.9,18.7,19.1), SOS:{rate:35087,date:'2026-12-01',source:'worldBank',monthly:true} }, sources:{} }
const PLACES = { orlando: [-81.379, 28.538], atlanta: [-84.388, 33.749], tampa: [-82.458, 27.951], lagos: [3.379, 6.524], ibadan: [3.947, 7.377] }
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })

export async function open(browser, base, path, { country = 'US', locale = 'en-US', address, storage, scheme, contextDelay = 0, width = 390, rates = RATES, time = '2026-12-28T14:00:00-05:00' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, locale, permissions: ['geolocation'], geolocation: { latitude: 6.52, longitude: 3.38 }, isMobile: width < 700, hasTouch: true, timezoneId: 'America/New_York' })
  const page = await ctx.newPage()
  page.log = { errors: [], opened: [], api: [] }
  page.on('pageerror', e => page.log.errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) page.log.errors.push(m.text()) })
  await page.clock.install({ time: new Date(time) })
  await page.addInitScript(s => {
    window.__opened = []
    window.open = url => { window.__opened.push(url); return null }
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.__opened.push('COPIED ' + t) } } })
    if (s) for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v)
  }, storage)
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin === base) {
      if (!url.pathname.startsWith('/api/')) return route.continue()
      page.log.api.push(url.pathname)
      if (url.pathname === '/api/context') { if (contextDelay) await new Promise(r => setTimeout(r, contextDelay)); return country === 'FAIL' ? json(route, {}, 500) : json(route, { country }) }
      if (url.pathname === '/api/tolls') return json(route, { tollMiles: 35.5 })
      if (url.pathname === '/api/rates') return rates ? json(route, rates) : json(route, {}, 502)
      return json(route, {}, 404)   // prices fall back to the saved state averages
    }
    if (url.host === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: states })
    if (url.host === 'nominatim.openstreetmap.org') {
      if (url.pathname === '/reverse') return json(route, { address: address ?? { city: 'Orlando', county: 'Orange County', state: 'Florida', country_code: 'us', 'ISO3166-2-lvl4': 'US-FL' } })
      const p = PLACES[url.searchParams.get('q').split(',')[0].trim().toLowerCase()]
      return json(route, p ? [{ lat: String(p[1]), lon: String(p[0]) }] : [])
    }
    if (url.host === 'router.project-osrm.org') {
      const [a, b] = url.pathname.split('/').pop().split(';').map(x => x.split(',').map(Number))
      const c = line(a, b)
      return json(route, { code: 'Ok', routes: [{ distance: 705321.4, geometry: { coordinates: c }, legs: [{ annotation: { speed: c.slice(1).map((_, i) => i % 5 ? 30 : 12), distance: c.slice(1).map(() => 1767) } }] }] })
    }
    return route.abort()
  })
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Page.enable')
  cdp.on('Page.frameRequestedNavigation', e => { if (!e.url.startsWith('http')) page.log.opened.push(decodeURIComponent(e.url)) })
  await page.goto(base + path)
  await page.waitForTimeout(300)
  return page
}
export const text = async page => (await page.evaluate(() => {
  const lines = document.body.innerText.split('\n').map(s => s.replace(/\u00a0/g, ' ').trim()).filter(Boolean)
  const boxes = [...document.querySelectorAll('input:not([type=radio]):not([type=checkbox]), select')].filter(e => !e.closest('.units-menu'))
    .map(e => `[${e.id || e.getAttribute('aria-label')}] value=${e.tagName === 'SELECT' ? e.selectedOptions[0]?.text : e.value} placeholder=${e.placeholder ?? ''}`)
  const labels = [...document.querySelectorAll('[aria-label]')].map(e => 'aria: ' + e.getAttribute('aria-label'))
  return [...lines, ...boxes, ...labels]
}))
