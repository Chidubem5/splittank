import { chromium, open, text, NEW } from './lib.mjs'
const browser = await chromium.launch()
let bad = 0
const ok = (name, got, want) => { const pass = want instanceof RegExp ? want.test(got) : JSON.stringify(got) === JSON.stringify(want); if (!pass) bad++; console.log(`${pass ? 'pass' : 'FAIL'}  ${name}${pass ? '' : `\n      got  ${JSON.stringify(got)}\n      want ${want}`}`) }
const all = async p => (await text(p)).join('\n')
const amount = async p => (await p.textContent('.per-person-amount')).replace(/[\u00a0\u202f]/g, ' ')
const menu = async p => (await p.textContent('.units-menu summary')).replace('Currency and units: ', '').replace(/[\u00a0\u202f]/g, ' ').trim()
const mpg = async (p, v) => { await p.click('.manual-mpg-toggle button'); await p.fill('.manual-mpg-row input', v) }
const links = async p => { await p.waitForTimeout(150); return [...await p.evaluate(() => window.__opened), ...p.log.opened] }
// Prices you type are in: search, then pick from the list
const currency = async (p, code) => { await p.locator('.units-menu .combobox input').nth(1).fill(code); await p.locator('.units-menu .combobox-option', { hasText: code + ' ·' }).first().click(); await p.waitForTimeout(80) }
const done = async (p, name) => { ok(`${name}: no page errors`, p.log.errors, []); await p.context().close() }

{ // Nigeria: 150 km, 8 L/100 km, ₦1,050 a litre, ₦2,000 tolls = 12,600 + 2,000 → 7,300 each
  const p = await open(browser, NEW, '/', { country: 'NG' })
  ok('Nigeria: menu', await menu(p), '₦ NGN · km')
  ok('Nigeria: place chip', await p.textContent('.location-chip-text'), 'Nigeria')
  ok('Nigeria: no US price filled in', await p.inputValue('#gas-price'), '')
  await p.fill('#miles', '150'); await p.fill('#gas-price', '1050'); await mpg(p, '8'); await p.fill('#tolls', '2000')
  ok('Nigeria: share', await amount(p), '₦7,300.00')
  const t = await all(p)
  ok('Nigeria: summary', t, /150 km · 2 people · ₦7,300\.00 each/)
  ok('Nigeria: stats', t, /Fuel used\n12\.00 L[\s\S]*Fuel cost\n₦12,600\.00[\s\S]*Fuel economy\n8 L\/100 km[\s\S]*Price\/L\n₦1,050\.00/)
  ok('Nigeria: no dollar sign anywhere but the brand text', t.split('\n').filter(l => /\$/.test(l) && !/^(Cash App \$cashtag|\$)$/.test(l)), []) /* Cash App's $cashtag label is a handle, not an amount */
  // The handle boxes now show on naira trips, so shares can be paid in dollars; no buttons until a handle is typed
  ok('Nigeria: no pay buttons yet', await p.locator('.payment-direct-btn').count(), 0)
  ok('Nigeria: handle boxes show', await p.locator('#venmo, #cashapp, #zelle').count(), 3)
  await p.click('.copy-link-btn')
  const l = await links(p)
  { const m = await open(browser, NEW, '/', { country: 'NG' })
    await m.fill('#miles', '150'); await m.fill('#gas-price', '1050'); await mpg(m, '8'); await m.fill('#tolls', '2000')
    await m.locator('.request-phone-input').fill('+2348012345678'); await m.click('.request-send-btn'); l.push(...await links(m)); await m.context().close() }
  ok('Nigeria: text message', l.join('\n'), /Your fuel share for our 150 km trip, 8 L\/100 km is ₦7,300\.00\. Pay me back/)
  ok('Nigeria: no payment link in message', /venmo|cash\.app/.test(l.join()), false)
  const url = l.find(x => x.startsWith('COPIED')).replace('COPIED ' + NEW, '')
  // Passenger opens it on a phone in the US
  const q = await open(browser, NEW, url, { country: 'US' })
  ok('Nigeria link opened in the US: owes', (await q.textContent('.shared-trip-title')).replace(/[\u00a0\u202f]/g, ' '), 'You owe ₦7,300.00')
  ok('Nigeria link: note', await q.locator('.shared-trip-note', { hasText: 'Your share' }).textContent(), 'Your share of a 150 km trip that cost ₦14,600.00.')
  const about = q.locator('.shared-trip-note', { hasText: 'About' })
  ok('Nigeria link: About line at the street rate, credited', [(await about.textContent()).replace(/[\u00a0\u202f]/g, ' '), await about.locator('a').getAttribute('href')], ['About $4.91 in your currency. · Data by MansaAPI', 'https://mansaapi.com'])
  ok('Nigeria link: no pay buttons, no menu', await q.locator('.payment-direct-btn, .units-menu').count(), 0)
  ok('Nigeria link: tells them to ask', await q.locator('.shared-trip').innerText(), /Ask the driver/)
  await done(q, 'Nigeria link'); 
  // Units there and back
  await p.click('.units-menu summary'); await p.locator('.units-menu select').nth(0).selectOption('us')
  ok('Units to miles: box', await p.inputValue('#miles'), '93.2')
  ok('Units to miles: same share', await amount(p), '₦7,300.00')
  ok('Units to miles: price per gallon', await p.inputValue('#gas-price'), '3974.6824')
  await p.click('.copy-link-btn'); const u2 = (await links(p)).filter(x => x.startsWith('COPIED')).pop().replace('COPIED ' + NEW, '')
  const r = await open(browser, NEW, u2, { country: 'US' })
  ok('Converted link still exact', (await r.textContent('.shared-trip-title')).replace(/[\u00a0\u202f]/g, ' '), 'You owe ₦7,300.00'); await done(r, 'converted link')
  await p.locator('.units-menu select').nth(0).selectOption('metric')
  ok('Units back to km: box', await p.inputValue('#miles'), '150')
  ok('Units back to km: price', await p.inputValue('#gas-price'), '1050')
  // Currency switch must never relabel naira as dollars
  await currency(p, 'USD')
  ok('Currency to USD: price box empties', await p.inputValue('#gas-price'), '')
  ok('Currency to USD: tolls empty', await p.inputValue('#tolls'), '')
  ok('Currency to USD: no total', await p.locator('.per-person-amount').count(), 0)
  await currency(p, 'NGN')
  ok('Currency back: total returns', await amount(p), '₦7,300.00')
  await done(p, 'Nigeria')
}
{ // Remembered units and currency come back, and the currency stays with its country
  const p = await open(browser, NEW, '/', { country: 'LB', storage: { splittank_region_v1: JSON.stringify({ units: 'us', currencies: { LB: 'USD' } }) } })
  ok('Lebanon with saved dollars and miles', await menu(p), 'USD → LBP · miles') /* typed prices in dollars; totals stay in Lebanon's own currency unless picked */
  ok('Lebanon in dollars: no US state price or toll estimate', [await p.inputValue('#gas-price'), /Enter any tolls you paid/.test(await all(p))], ['', true])
  await done(p, 'Lebanon')
  const q = await open(browser, NEW, '/', { country: 'FR', storage: { splittank_region_v1: JSON.stringify({ units: 'us', currencies: { LB: 'USD' } }) } })
  ok('Same person in France: euros, still miles', await menu(q), '€ EUR · miles'); await done(q, 'France saved')
  const r = await open(browser, NEW, '/', { country: 'NG', storage: { splittank_region_v1: '{"units":"parsecs","currencies":{"ZZ":"USD","NG":"n0pe"}}' } })
  ok('Damaged saved settings are ignored', await menu(r), '₦ NGN · km'); await done(r, 'damaged')
}
for (const [c, want] of [['GB', '£ GBP · miles'], ['FR', '€ EUR · km'], ['JP', '¥ JPY · km'], ['CA', 'CA$ CAD · km'], ['CI', 'F CFA XOF · km'], ['AU', 'A$ AUD · km'], ['KE', 'KES · km'], ['IN', '₹ INR · km'], ['BR', 'R$ BRL · km'], ['ZW', /ZWG · km/], ['PR', '$ USD · km'], ['US', '$ USD · miles']]) {
  const p = await open(browser, NEW, '/', { country: c }); ok(`Menu for ${c}`, await menu(p), want); await done(p, c)
}
{ const p = await open(browser, NEW, '/', { country: 'GB' }) // 100 miles at 45.4609 UK mpg... = 2.2 UK gal
  await p.fill('#miles', '100'); await p.fill('#gas-price', '1.4'); await mpg(p, '45.4609')
  ok('UK: £ each', await amount(p), '£7.00'); ok('UK: litres and price', await all(p), /Fuel used\n10\.00 L[\s\S]*Fuel economy\n45\.5 UK mpg[\s\S]*Price\/L\n£1\.400/); await done(p, 'UK') }
{ const p = await open(browser, NEW, '/', { country: 'JP' })
  await p.fill('#miles', '500'); await p.fill('#gas-price', '175.4'); await mpg(p, '15')
  ok('Japan: whole yen', await amount(p), '¥2,923'); await done(p, 'Japan') }
{ // IP lookup is down, French phone
  const p = await open(browser, NEW, '/', { country: 'FAIL', locale: 'fr-FR' }); ok('Lookup down: phone language decides', await menu(p), '€ EUR · km'); await done(p, 'down') }
{ // Slow lookup must not change the page after someone starts typing
  const p = await open(browser, NEW, '/', { country: 'NG', contextDelay: 1500 })
  await p.fill('#miles', '150'); await p.waitForTimeout(1700); ok('Slow lookup: page left alone after typing', [await menu(p), await p.inputValue('#miles')], ['$ USD · miles', '150']); await done(p, 'slow') }
{ // Country menu
  const p = await open(browser, NEW, '/', { country: 'US' })
  await p.click('.enter-manually-link'); ok('US: state menu shows', await p.locator('select[aria-label="State"]').count(), 1)
  await p.selectOption('select[aria-label="Country"]', 'MX'); ok('Pick Mexico', [await menu(p), await p.textContent('.location-chip-text')], ['MXN → USD · km', 'Mexico'] /* a US visitor's totals show in dollars */)
  await p.click('.location-chip-change'); ok('Mexico: no state menu', await p.locator('select[aria-label="State"]').count(), 0)
  await p.selectOption('select[aria-label="Country"]', 'US'); await p.selectOption('select[aria-label="State"]', 'Ohio'); await p.waitForTimeout(300)
  ok('Back to Ohio: state price', [await menu(p), await p.textContent('.location-chip-text'), Number(await p.inputValue('#gas-price')) > 2], ['$ USD · miles', 'Ohio', true])
  await p.click('.units-menu summary'); await p.locator('.units-menu select').nth(0).selectOption('metric')
  ok('Ohio in litres: price per litre', Number(await p.inputValue('#gas-price')) < 1.5, true); await done(p, 'menus') }
{ // Location button in Lagos, Hong Kong
  const p = await open(browser, NEW, '/', { country: 'US', address: { city: 'Ikeja', state: 'Lagos State', country_code: 'ng' } })
  await p.click('.use-location-btn'); await p.waitForTimeout(400); ok('Location button in Lagos', [await menu(p), await p.textContent('.location-chip-text')], ['NGN → USD · km', 'Ikeja · Nigeria'] /* totals follow the visitor's IP country, here the US */); await done(p, 'Lagos')
  const q = await open(browser, NEW, '/', { country: 'US', address: { city: 'Hong Kong', country_code: 'cn', 'ISO3166-2-lvl3': 'CN-HK' } })
  await q.click('.use-location-btn'); await q.waitForTimeout(400); ok('Location button in Hong Kong', await menu(q), 'HKD → USD · km'); await done(q, 'HK') }
{ // Canadian looks up a US route
  const p = await open(browser, NEW, '/', { country: 'CA' })
  await p.fill('#trip-from', 'Orlando, FL'); await p.fill('#trip-to', 'Atlanta, GA'); await p.keyboard.press('Escape'); await p.click('.route-btn'); await p.waitForTimeout(900)
  ok('Canadian on a US route: US prices', [await menu(p), await p.textContent('.miles-auto-value')], ['USD → CAD · miles', '438.3 miles'] /* a Canadian's totals show in Canadian dollars */)
  ok('Canadian on a US route: breakdown', await all(p), /Route passes through 2 states/); await done(p, 'CA route') }
{ // Nigerian car details and electric
  const p = await open(browser, NEW, '/', { country: 'NG' })
  for (const [id, v] of [['#car-year', '2020'], ['#car-make', 'Toyota'], ['#car-model', 'Camry']]) { await p.waitForSelector(id + ':enabled'); await p.fill(id, v); await p.keyboard.press('Enter'); await p.waitForTimeout(500) }
  ok('Camry in L/100 km', await p.locator('.mpg-value').innerText(), /^\d\.\d\s+L\/100 km$/i)
  await p.locator('.fuel-toggle-btn').nth(1).click(); ok('Electric: rate starts empty', await p.inputValue('#elec-rate'), '')
  await p.fill('#miles', '200'); await p.fill('#elec-rate', '209.5'); await p.fill('#ev-eff', '16'); ok('Electric: 32 kWh at ₦209.50', await amount(p), '₦3,352.00'); await done(p, 'EV') }
{ // Tampered links
  const p = await open(browser, NEW, '/?m=150&cur=%3Cb%3E&un=parsecs&cc=ZZ&mpg=28&gp=3', { country: 'NG' }); ok('Tampered link falls back to dollars and miles', await p.locator('.shared-trip-note', { hasText: 'Your share' }).textContent(), /150-mile trip that cost \$16\.07/); await done(p, 'tampered') }
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); await browser.close()
process.exitCode = bad ? 1 : 0
