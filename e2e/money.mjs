import { chromium, open, text, RATES, NEW } from './lib.mjs'
const browser = await chromium.launch()
let bad = 0
const clean = s => s?.replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
const ok = (name, got, want) => { const pass = want instanceof RegExp ? want.test(got) : JSON.stringify(got) === JSON.stringify(want); if (!pass) bad++; console.log(`${pass ? 'pass' : 'FAIL'}  ${name}${pass ? '' : `\n      got  ${JSON.stringify(got)}\n      want ${want}`}`) }
const all = async p => (await text(p)).join('\n')
const amount = async p => clean(await p.textContent('.per-person-amount'))
const menu = async p => clean(await p.textContent('.units-menu summary')).replace('Currency and units: ', '')
const mpg = async (p, v) => { await p.click('.manual-mpg-toggle button'); await p.fill('.manual-mpg-row input', v) }
const links = async p => { await p.waitForTimeout(150); return [...await p.evaluate(() => window.__opened), ...p.log.opened] }
const done = async (p, name) => { ok(`${name}: no page errors`, p.log.errors, []); await p.context().close() }
// i: 0 = Show totals in, 1 = Prices you type are in. Searches, then picks from the list.
const choose = async (p, i, v) => { if (!await p.locator('.units-menu[open]').count()) await p.click('.units-menu summary'); await p.locator('.units-menu .combobox input').nth(i).fill(v); await p.locator('.units-menu .combobox-option', { hasText: v + ' ·' }).first().click(); await p.waitForTimeout(80) }
const pick = async (p, label) => { await p.locator('.rate-picker').first().getByRole('button', { name: label }).click(); await p.waitForTimeout(50) }
const line = async p => clean(await p.locator('.rate-line').first().textContent())
const trip = async p => { await p.fill('#miles', '150'); await p.fill('#gas-price', '1050'); await mpg(p, '8'); await p.fill('#tolls', '2000'); await p.waitForTimeout(100) }   // ₦14,600, ₦7,300 each
const share = async p => { await p.click('.copy-link-btn'); return (await links(p)).filter(l => l.startsWith('COPIED')).pop().replace('COPIED ' + NEW, '') }
const nigeriaFrom = async p => { await p.locator('.enter-manually-link').click(); await p.selectOption('select[aria-label="Country"]', 'NG'); await p.waitForTimeout(100) }

{ // Someone in the US planning a trip in Nigeria: types naira, sees dollars at the street rate
  const p = await open(browser, NEW, '/', { country: 'US' })
  ok('US visitor, before: menu', await menu(p), '$ USD · miles')
  ok('US visitor, before: no rates asked for', p.log.api.includes('/api/rates'), false)
  await nigeriaFrom(p)
  ok('US to Nigeria: menu', await menu(p), 'NGN → USD · km')
  await trip(p)
  ok('US to Nigeria: share in dollars at street', await amount(p), '$4.91')
  ok('US to Nigeria: rate line', await line(p), '1 USD = 1,487 NGN · street rate, Dec 28 · Data by MansaAPI')
  ok('US to Nigeria: credit link', await p.locator('.rate-line a').getAttribute('href'), 'https://mansaapi.com')
  const t = clean(await all(p))
  // The "Total:" line only shows on a custom split, as it always has
  await p.locator('input[name=split]').nth(2).check(); await p.waitForTimeout(100)
  ok('US to Nigeria: local amounts beside', clean(await p.textContent('.custom-split-result-total')), /Total: \$9\.82 \(₦14,600\.00\)/)
  await p.locator('input[name=split]').nth(0).check(); await p.waitForTimeout(100)
  ok('US to Nigeria: local share', t, /₦7,300\.00 in local money/)
  ok('US to Nigeria: foreign card reminder', t, /Paid with a foreign card\?/)
  await p.fill('#venmo', 'alice'); await p.waitForTimeout(100)
  await p.locator('.payment-direct-btn').first().click()
  ok('US to Nigeria: Venmo asks for dollars', (await links(p)).join(), /amount=4\.91(&|$)/)
  await pick(p, /Official/)
  ok('US to Nigeria: official share', await amount(p), '$5.21')
  await pick(p, /My own/)
  ok('Own rate empty: shows naira', await amount(p), '₦7,300.00')
  await p.fill('.own-rate input', '1500')
  ok('Own rate: share', await amount(p), '$4.87')
  await pick(p, /Street/)
  const url = await share(p)
  ok('Link holds the exact rate', url, /cur=NGN&tc=USD&un=metric.*tx=0\.0006724949563&fx=0\.0006724949563&rk=street&rd=2026-12-28.*pp=4\.91/)
  await done(p, 'US to Nigeria')

  const q = await open(browser, NEW, url, { country: 'US', rates: null })   // no live rates: the link's own is enough
  const s = clean(await q.locator('.shared-trip').innerText())
  ok('Link in the US: owes', s, /^You owe \$4\.91/)
  ok('Link in the US: trip and rate', s, /150 km trip that cost \$9\.82 \(₦14,600\.00\)\. Converted at 1 USD = 1,487 NGN, street rate, Dec 28\./)
  await q.locator('.shared-trip .payment-direct-btn').first().click()
  ok('Link in the US: Venmo in dollars', (await links(q)).join(), /amount=4\.91(&|$)/)
  await done(q, 'Link in the US')
  const g = await open(browser, NEW, url, { country: 'GB' })
  ok('Link in the UK: about pounds', clean(await g.locator('.shared-trip').innerText()), /About £3\.68 in your currency\./)
  await done(g, 'Link in the UK')
  const changed = await open(browser, NEW, url, { country: 'US', rates: { ...RATES, street: { NGN: { ...RATES.street.NGN, rate: 3000 } } } })
  ok('Link keeps its rate when today’s moves', clean(await changed.textContent('.shared-trip-title')), 'You owe $4.91')
  await done(changed, 'moved rate')
}
{ // Mansa lets a link keep its rate for 24 hours. Its rate was read Dec 28, 17:07 UTC.
  const p = await open(browser, NEW, '/', { country: 'US' })
  await nigeriaFrom(p); await trip(p); await p.fill('#venmo', 'alice'); await p.waitForTimeout(100)
  const url = await share(p)
  ok('Mansa link names its source and when the rate was read', url, /&rs=mansa&ra=2026-12-28T17%3A07%3A00Z&pp=4\.91$/)
  await done(p, 'Mansa link')
  const moved = { ...RATES, street: { ...RATES.street, NGN: { ...RATES.street.NGN, rate: 3000, date: '2026-12-29T17:00:00Z' } } }
  const credit = async q => { const a = q.locator('.shared-trip a', { hasText: 'Data by MansaAPI' }); const n = await a.count(); return [n, n ? await a.first().getAttribute('href') : null] }

  const fresh = await open(browser, NEW, url, { country: 'US', rates: moved, time: '2026-12-29T17:06:00Z' })
  const f = clean(await fresh.locator('.shared-trip').innerText())
  ok('Just under 24 hours: the driver\'s amount', f, /^You owe \$4\.91/)
  ok('Just under 24 hours: no expiry note', /expired/.test(f), false)
  ok('Just under 24 hours: Mansa credited, linked', await credit(fresh), [1, 'https://mansaapi.com'])
  await fresh.locator('.shared-trip .payment-direct-btn').first().click()
  ok('Just under 24 hours: Venmo asks for 4.91', (await links(fresh)).join(), /amount=4\.91(&|$)/)
  await done(fresh, 'Under 24 hours')

  const old = await open(browser, NEW, url, { country: 'US', rates: moved, time: '2026-12-29T17:08:00Z' })
  const o = clean(await old.locator('.shared-trip').innerText())
  ok('Just over 24 hours: today\'s street rate', o, /^You owe \$2\.43/)
  ok('Just over 24 hours: says why', o, /The driver’s rate has expired, so this uses today’s rate\./)
  ok('Just over 24 hours: total from local amounts', o, /150 km trip that cost \$4\.87 \(₦14,600\.00\)\./)
  ok('Just over 24 hours: today\'s rate shown', o, /Converted at 1 USD = 3,000 NGN, street rate, Dec 29\./)
  ok('Just over 24 hours: Mansa still credited', await credit(old), [1, 'https://mansaapi.com'])
  await old.locator('.shared-trip .payment-direct-btn').first().click()
  ok('Just over 24 hours: Venmo matches what\'s shown', (await links(old)).join(), /amount=2\.43(&|$)/)
  await done(old, 'Over 24 hours')

  const noStreet = await open(browser, NEW, url, { country: 'US', rates: { official: RATES.official, street: {} }, time: '2026-12-29T17:08:00Z' })
  const n = clean(await noStreet.locator('.shared-trip').innerText())
  ok('Expired, no street rate: official', n, /^You owe \$5\.21/)
  ok('Expired, no street rate: says so', n, /expired, so this uses today’s rate\. There’s no fresh street rate for Nigerian Naira right now, so this is the official one\./)
  ok('Expired, no street rate: no Mansa credit', (await credit(noStreet))[0], 0)
  await done(noStreet, 'Expired, no street')

  const none = await open(browser, NEW, url, { country: 'US', rates: null, time: '2026-12-29T17:08:00Z' })
  const z = clean(await none.locator('.shared-trip').innerText())
  ok('Expired, no rates: local money', z, /^You owe ₦7,300\.00/)
  ok('Expired, no rates: says so', z, /today’s rates aren’t available right now, so this shows the amount in local money\./)
  ok('Expired, no rates: no pay buttons', await none.locator('.shared-trip .payment-direct-btn').count(), 0)
  await done(none, 'Expired, no rates')
}
{ // Someone in Nigeria: all naira, and rates only matter once a US payment app is added
  const p = await open(browser, NEW, '/', { country: 'NG' })
  ok('Nigeria: menu', await menu(p), '₦ NGN · km')
  await trip(p)
  ok('Nigeria: share', await amount(p), '₦7,300.00')
  ok('Nigeria: no rates asked for', p.log.api.includes('/api/rates'), false)
  ok('Nigeria: no pay buttons yet', await p.locator('.payment-direct-btn').count(), 0)
  await p.fill('#venmo', 'alice'); await p.waitForTimeout(200)
  ok('Nigeria with Venmo: still naira', await amount(p), '₦7,300.00')
  await p.locator('.payment-direct-btn').first().click()
  ok('Nigeria with Venmo: dollars at the trip’s rate, not 7,300', (await links(p)).join(), /amount=4\.91(&|$)/)
  const url = await share(p)
  await done(p, 'Nigeria with Venmo')
  const m = await open(browser, NEW, '/', { country: 'NG' })
  await trip(m); await m.fill('#venmo', 'alice'); await m.waitForTimeout(200)
  await m.locator('.request-phone-input').fill('+2348012345678'); await m.click('.request-send-btn')
  ok('Nigeria with Venmo: message', clean((await links(m)).join()), /is ₦7,300\.00 \(\$4\.91\)\. .*amount=4\.91/)
  await m.context().close()
  const q = await open(browser, NEW, url, { country: 'US' })
  const s = clean(await q.locator('.shared-trip').innerText())
  ok('That link in the US', s, /^You owe ₦7,300\.00 About \$4\.91 in your currency\..*Venmo and Cash App send US dollars, so you’ll pay \$4\.91\./)
  await q.locator('.shared-trip .payment-direct-btn').first().click()
  ok('That link: Venmo', (await links(q)).join(), /amount=4\.91(&|$)/)
  await done(q, 'That link')
}
{ // Street sources down: official, and says so. Then everything down.
  const off = { official: RATES.official, street: {} }
  const p = await open(browser, NEW, '/', { country: 'US', rates: off })
  await nigeriaFrom(p); await trip(p)
  ok('No street rate: official share', await amount(p), '$5.21')
  ok('No street rate: says so', await all(p), /There’s no fresh street rate for naira right now, so this is the official one\./)
  await done(p, 'No street rate')
  const s = await open(browser, NEW, '/', { country: 'US', rates: { ...off, savedOn: '2026-12-26' } })
  await nigeriaFrom(s); await trip(s)
  ok('Saved rates: says when', await all(s), /Live rates are down, so these were saved on Dec 26\./)
  await done(s, 'Saved rates')
  const n = await open(browser, NEW, '/', { country: 'US', rates: null })
  await nigeriaFrom(n); await trip(n); await n.fill('#venmo', 'alice'); await n.waitForTimeout(100)
  ok('No rates: naira total, never relabelled', await amount(n), '₦7,300.00')
  ok('No rates: no pay buttons', await n.locator('.payment-direct-btn').count(), 0)
  ok('No rates: explains', await all(n), /Today’s rates aren’t available right now\. Type the rate you got\./)
  ok('No rates: link has no rate or handle', await share(n), /^\/\?cc=NG&cur=NGN&un=metric(?!.*(tc=|fx=|v=)).*pp=7300\.00$/)
  await pick(n, /My own/); await n.fill('.own-rate input', '1487')
  ok('No rates, typed: share', await amount(n), '$4.91')
  await done(n, 'No rates')
}
{ // Currencies the site must ask about
  const p = await open(browser, NEW, '/', { country: 'US' })
  await p.locator('.enter-manually-link').click(); await p.selectOption('select[aria-label="Country"]', 'SD'); await trip(p)
  ok('Sudan: not converted until asked', await amount(p), /^SDG 7,300\.00$/)
  ok('Sudan: warns', clean(await all(p)), /far more than the official rate for Sudanese Pound/)
  await pick(p, /Official/)
  ok('Sudan: official on request', await amount(p), '$12.17')
  await p.click('.location-chip-change'); await p.selectOption('select[aria-label="Country"]', 'SO'); await p.waitForTimeout(100)
  // Changing country empties the price boxes, so the question shows once there's a total again
  await p.fill('#gas-price', '30000'); await p.fill('#tolls', '0'); await p.waitForTimeout(100)
  ok('Somalia: asks', clean(await all(p)), /far apart here\. Which one did you get\?/)
  await pick(p, /Street/)
  ok('Somalia: monthly estimate', await line(p), /1 USD = 35,087 SOS · street rate, December 2026 · World Bank estimate/)
  await done(p, 'Sudan and Somalia')
}
{ // Totals picked by hand, remembered, currencies without cents
  const p = await open(browser, NEW, '/', { country: 'GB', locale: 'en-GB' })
  await p.fill('#miles', '100'); await p.fill('#gas-price', '1.40'); await mpg(p, '40'); await p.waitForTimeout(50)
  const pounds = await amount(p)
  await choose(p, 0, 'JPY')
  ok('UK in yen: share', [pounds, await amount(p)], ['£7.96', '¥1,646'])
  await p.reload(); await p.waitForTimeout(400)
  ok('UK in yen: remembered', await menu(p), 'GBP → JPY · miles')
  await choose(p, 0, 'GBP')
  ok('UK back to pounds', await menu(p), '£ GBP · miles')
  await done(p, 'UK')
}
{ // A plain US trip in dollars never loads rates, even with a handle, a link and the menu open
  const p = await open(browser, NEW, '/', { country: 'US' })
  await p.fill('#miles', '150'); await p.locator('.enter-manually-link').click(); await p.selectOption('select[aria-label="State"]', 'Ohio')
  await mpg(p, '30'); await p.fill('#venmo', 'alice'); await p.waitForTimeout(300)
  await p.click('.copy-link-btn'); await p.click('.units-menu summary'); await p.waitForTimeout(300)
  ok('US trip: dollars', [await menu(p), /^\$\d/.test(await amount(p))], ['$ USD · miles', true])
  ok('US trip: no rates asked for', p.log.api.includes('/api/rates'), false)
  await done(p, 'US trip')
}
{ // Searching the currency menus
  const p = await open(browser, NEW, '/', { country: 'US' })
  await p.click('.units-menu summary')
  const box = p.locator('.units-menu .combobox input')
  const options = async () => (await p.locator('.units-menu .combobox-option').allTextContents()).map(clean)
  await box.nth(0).fill('naira')
  ok('Search by name', await options(), ['NGN · Nigerian Naira'])
  await box.nth(0).fill('yen')
  ok('Search by part of a name', (await options()).includes('JPY · Japanese Yen'), true)
  for (const [q, want] of [['UK', 'GBP · British Pound'], ['Britain', 'GBP · British Pound'], ['Germany', 'EUR · Euro'], ['Senegal', 'XOF · West African CFA Franc'], ['USA', 'USD · US Dollar'], ['usd', 'USD · US Dollar']]) {
    await box.nth(0).fill(q)
    ok(`Search "${q}": best match first, code and name only`, (await options())[0], want)
  }
  await box.nth(0).fill('zzz')
  ok('No matches says so', clean(await p.textContent('.units-menu .combobox-empty')), 'No matches')
  await p.click('.units-menu summary')   // close the menu with the box half typed
  ok('Half typed: nothing changes', await menu(p), '$ USD · miles')
  await p.click('.units-menu summary')
  ok('Half typed: box shows the currency again', await box.nth(0).inputValue(), 'USD · US Dollar')
  await p.fill('#miles', '150'); await p.fill('#gas-price', '3.10'); await p.waitForTimeout(50)
  await box.nth(1).fill('dollar')
  ok('Typing in prices menu keeps the typed price', await p.inputValue('#gas-price'), '3.10')
  await box.nth(1).press('Escape'); await box.nth(1).blur()
  ok('Prices menu unchanged after Escape', await box.nth(1).inputValue(), 'USD · US Dollar')
  await box.nth(1).fill('naira'); await box.nth(1).press('Enter'); await p.waitForTimeout(80)
  // Changing the typed prices' currency leaves totals in the visitor's own currency
  ok('Enter picks the best match; totals stay in dollars', [await box.nth(1).inputValue(), await menu(p)], ['NGN · Nigerian Naira', 'NGN → USD · miles'])
  await p.fill('#gas-price', '1050'); await mpg(p, '30'); await p.waitForTimeout(150)
  ok('Typed naira on a US trip shows dollars', await amount(p), /^\$\d/)
  await choose(p, 0, 'GBP')
  ok('A picked totals currency wins', await menu(p), 'NGN → GBP · miles')
  await choose(p, 1, 'EUR')
  ok('...and stays when prices change again', await menu(p), 'EUR → GBP · miles')
  await done(p, 'Currency search')
}
{ // The converter
  const p = await open(browser, NEW, '/', { country: 'US' })
  await p.locator('.gas-map-toggle-btn').first().click(); await p.waitForSelector('.converter-result'); await p.waitForTimeout(200)
  const result = async () => clean(await p.textContent('.converter-result'))
  const amountBox = p.locator('.converter input[type=number]')
  // i: 0 = From, 1 = To. Searches, then picks from the list.
  const side = async (i, q, code = q) => { await p.locator('.converter .combobox input').nth(i).fill(q); await p.locator('.converter .combobox-option', { hasText: code + ' ·' }).first().click(); await p.waitForTimeout(80) }
  ok('Converter: boxes named for screen readers', [await p.locator('.converter').getByRole('combobox', { name: 'From', exact: true }).count(), await p.locator('.converter').getByRole('combobox', { name: 'To', exact: true }).count()], [1, 1])
  ok('Converter: starts at dollars to naira, street', await result(), '$100.00 = ₦148,700.00')
  await p.click('.converter-swap')
  ok('Converter: swapped', await result(), '₦100.00 = $0.07')
  await amountBox.fill(''); await amountBox.pressSequentially('50,000')   // typed as a person would; a number box can't be filled with a comma
  ok('Converter: ₦50,000', await result(), '₦50,000.00 = $33.62')
  await pick(p, /Official/)
  ok('Converter: official', await result(), '₦50,000.00 = $35.71')
  await side(1, 'GBP')
  ok('Converter: naira to pounds starts on street again', await result(), '₦50,000.00 = £25.22')
  await side(0, 'GBP')
  ok('Converter: picking the same one swaps', await result(), '£50,000.00 = ₦99,133,333.33')
  ok('Converter: the amount is never cleared', await amountBox.inputValue(), '50000')
  await side(0, 'Germany', 'EUR'); await side(1, 'USA', 'USD')   /* found by country */
  ok('Converter: euros', [await result(), await line(p)], ['€50,000.00 = $58,823.53', '1 EUR = 1.1765 USD · official rate, Dec 28'])
  await p.locator('.converter .combobox input').nth(0).fill('yen'); await p.locator('.converter .combobox input').nth(0).blur(); await p.waitForTimeout(80)
  ok('Converter: half-typed search changes nothing', [await p.locator('.converter .combobox input').nth(0).inputValue(), await amountBox.inputValue(), await result()], ['EUR · Euro', '50000', '€50,000.00 = $58,823.53'])
  await done(p, 'Converter')
  const h = await open(browser, NEW, '/#converter', { country: 'ZA' })
  await h.waitForSelector('.converter-result'); await h.waitForTimeout(200)
  ok('Converter link in South Africa: opens on rand', clean(await h.textContent('.converter-result')), /^\$100\.00 = R ?1,780\.00$|^\$100\.00 = ZAR 1,780\.00$/)
  await done(h, 'Converter link')
}
console.log(bad ? `${bad} PROBLEMS` : 'ALL PASS')
await browser.close()
process.exitCode = bad ? 1 : 0
