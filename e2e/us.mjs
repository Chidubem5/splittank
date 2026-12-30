import { chromium, open, text, OLD, NEW } from './lib.mjs'
const browser = await chromium.launch()
const fill = (p, id, v) => p.fill(id, v)
const pickState = async (p, s) => {
  if (await p.locator('.enter-manually-link').count()) await p.click('.enter-manually-link'); else await p.click('.location-chip-change')
  await p.selectOption('select[aria-label="State"]', s)
}
const mpg = async (p, v) => { await p.click('.manual-mpg-toggle button'); await p.fill('.manual-mpg-row input', v) }
const act = async (p) => {   // press every pay, copy and request button that's showing
  await p.waitForTimeout(400)
  if (await p.locator('.copy-link-btn:enabled').count()) { await p.click('.copy-link-btn'); await p.waitForTimeout(80) }
  for (const b of await p.locator('.payment-direct-btn').all()) await b.click()

  const rows = await p.locator('.request-row').count()
  for (let i = 0; i < rows; i++) { await p.locator('.request-phone-input').nth(i).fill(i % 2 ? 'pal@example.com' : '4075550100'); await p.locator('.request-send-btn').nth(i).click(); await p.waitForTimeout(60) }
}
const route = async p => { await p.fill('#trip-from', 'Orlando, FL'); await p.fill('#trip-to', 'Atlanta, GA'); await p.keyboard.press('Escape'); await p.click('.route-btn'); await p.waitForTimeout(900) }
const car = async (p, y, mk, md) => { for (const [id, v] of [['#car-year', y], ['#car-make', mk], ['#car-model', md]]) { await p.waitForSelector(id + ':enabled'); await p.fill(id, v); await p.keyboard.press('Enter'); await p.waitForTimeout(500) } }
const S = {
  'typed miles, metro, Venmo': async p => { await fill(p, '#miles', '150'); await pickState(p, 'California'); await p.waitForTimeout(400); if (await p.locator('#metro').count()) await p.selectOption('#metro', { index: 1 }); await mpg(p, '28'); await p.click('[aria-label="Add passenger"]'); await fill(p, '#venmo', '@alice'); await fill(p, '#tolls', '8.5'); await act(p) },
  'typed price, round trip, Cash App, over $1000 per person kept': async p => { await fill(p, '#miles', '3333.3'); await pickState(p, 'Texas'); await p.waitForFunction(() => document.querySelector('#gas-price')?.value); await fill(p, '#gas-price', '4.199'); await mpg(p, '9.7'); await p.click('.round-trip-toggle'); await fill(p, '#cashapp', 'bob'); await fill(p, '#applepay', '4075550111'); await act(p) },
  'route through two states with a car from the list': async p => { await route(p); await car(p, '2020', 'Toyota', 'Camry'); await fill(p, '#zelle', 'dave@example.com'); await act(p) },
  'route, tank size, edited miles, 4 people covering': async p => { await route(p); await mpg(p, '22.5'); await fill(p, '#tank', '12'); await p.click('.miles-auto-row .toggle-link'); await fill(p, '#miles', '500'); for (let i = 0; i < 3; i++) await p.click('[aria-label="Add passenger"]'); await p.locator('input[name=split]').nth(1).check(); await act(p) },
  'custom shares': async p => { await fill(p, '#miles', '212.7'); await pickState(p, 'New York'); await mpg(p, '31'); await p.click('[aria-label="Add passenger"]'); await p.locator('input[name=split]').nth(2).check(); await p.waitForTimeout(150); await p.locator('.custom-share-row input').nth(0).fill('45'); await p.locator('.custom-share-row input').nth(1).fill('20.5'); await fill(p, '#venmo', 'alice'); await p.locator('.viewer-share-picker select').selectOption('1'); await act(p) },
  'electric': async p => { await p.locator('.fuel-toggle-btn').nth(1).click(); await fill(p, '#miles', '310'); await pickState(p, 'Oregon'); await fill(p, '#ev-eff', '3.7'); await fill(p, '#elec-rate', '0.139'); await act(p) },
  'electric car from the list': async p => { await fill(p, '#miles', '310'); await car(p, '2023', 'Tesla', 'Model 3 RWD'); await p.waitForTimeout(500); await act(p) },
  'location button': async p => { await p.click('.use-location-btn'); await p.waitForTimeout(500); await fill(p, '#miles', '90'); await mpg(p, '30'); await act(p) },
  'solo trip, map open': async p => { await fill(p, '#miles', '90'); await pickState(p, 'Ohio'); await mpg(p, '30'); await p.click('[aria-label="Remove passenger"]'); await p.locator('.gas-map-toggle-btn').last().click(); await p.waitForTimeout(700); await act(p) },
}
const LINKS = [
  '/?m=448.8&st=Florida&mpg=31.2857&gp=3.06&p=2&rt=1&tl=6.54&v=alice&pp=17.01',
  '/?m=150&st=California&mpg=28&gp=4.65&v=alice&ca=bob',
  '/?m=310&st=Oregon&ev=1&mpg=3.7&er=0.139&p=3&sm=cover&ca=bob&pp=3.88',
  '/?m=212.7&st=New+York&mpg=31&gp=3.21&p=2&sm=custom&cs=45,20.5&v=alice&pp=9.91',
  '/?m=300&st=California&co=Los+Angeles+County&p=3&v=bob',
  '/?m=5000&mpg=31.2857&gp=5.25&p=0', '/?st=Florida&p=3',
]
// Differences that are meant to be there
const normal = lines => lines.filter((l, i) => !(l === '▾' && lines[i - 1] === 'Open' && lines[i - 2] === 'Any two currencies · updated every day')).map(l => l
  .replace(/Enter state manually instead|Choose a state or country instead/, '<choose link>')
  .replace(/(\d),(?=\d{3}(\D|$))/g, '$1')).map(l => l.replace(/^\[_r_\w+_\]/, '[menu]')).filter(l => !/^\$ USD · miles$/.test(l) && !/^Currency and units:/.test(l) && !/^\[Country\]|^aria: Country$/.test(l) && !/^(United States)$/.test(l) && !/^(Currency converter|Any two currencies · updated every day|Open)$/.test(l) && !/^About €/.test(l))
let bad = 0
const run = async (name, path, steps, opts) => {
  const out = []
  for (const base of [OLD, NEW]) {
    const p = await open(browser, base, path, opts)
    try { await steps?.(p) } catch (e) { p.log.errors.push('STEP ' + String(e).split('\n')[0]) }
    await p.waitForTimeout(250)
    const body = await text(p)
    const opened = [...await p.evaluate(() => window.__opened), ...p.log.opened].map(u => u.replaceAll(base, ''))
    out.push({ body: normal(body), opened: normal(opened), errors: p.log.errors, raw: body })
    await p.context().close()
  }
  const [a, b] = out
  const diff = (x, y) => x.filter(l => !y.includes(l))
  const same = JSON.stringify(a.body) === JSON.stringify(b.body) && JSON.stringify(a.opened) === JSON.stringify(b.opened)
  const total = b.raw.find(l => /^\$[\d,.]+$/.test(l))
  console.log(`${same && !b.errors.length ? 'SAME' : 'DIFF'}  ${name}  | lines ${b.body.length}, links ${b.opened.length}, amount ${b.raw[b.raw.indexOf('Each passenger owes') + 1] ?? total}`)
  if (!same) { bad++; console.log('   only old:', diff(a.body, b.body), diff(a.opened, b.opened), '\n   only new:', diff(b.body, a.body), diff(b.opened, a.opened)) }
  if (b.errors.length || a.errors.length) { console.log('   errors old', a.errors, 'new', b.errors); if (b.errors.length) bad++ }
}
for (const [n, f] of Object.entries(S)) await run(n, '/', f)
for (const l of LINKS) await run('link ' + l.slice(0, 60), l, async p => { if (await p.locator('.shared-trip .payment-direct-btn').count()) for (const b of await p.locator('.shared-trip .payment-direct-btn').all()) await b.click() })
await run('old saved car and handles', '/', async p => { await p.fill('#miles', '150'); await pickState(p, 'Iowa'); await act(p) }, { storage: { splittank_remembered_v1: JSON.stringify({ venmo: 'alice', cashApp: '', zelle: '', apple: '', car: { manualMpg: '26' } }) } })
await run('American abroad opening an old link', LINKS[0], null, { country: 'FR', locale: 'fr-FR' })
for (const [who, id, v] of [['Venmo', '#venmo', 'alice'], ['Cash App', '#cashapp', '$bob'], ['Zelle', '#zelle', 'dave@example.com'], ['no app', null]])
  for (const [kind, contact, row] of [['text', '4075550100', 0], ['email', 'pal@example.com', 1]])
    await run(`custom split, ${kind} request with ${who}`, '/', async p => {
      await p.fill('#miles', '212.7'); await pickState(p, 'New York'); await mpg(p, '31'); await p.click('[aria-label="Add passenger"]')
      await p.locator('input[name=split]').nth(2).check(); await p.waitForTimeout(150); await p.locator('.custom-share-row input').nth(0).fill('45'); await p.locator('.custom-share-row input').nth(1).fill('20.5')
      if (id) await p.fill(id, v)
      await p.waitForTimeout(400); await p.locator('.request-phone-input').nth(row).fill(contact); await p.locator('.request-send-btn').nth(row).click(); await p.waitForTimeout(150)
      if (!p.log.opened.length) throw new Error('no message opened')
      if (process.env.SHOW) console.log('     ', p.log.opened[0])
    })
console.log(bad ? `${bad} PROBLEMS` : 'ALL SAME')
await browser.close()
process.exitCode = bad ? 1 : 0
