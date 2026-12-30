// lib/rateSources.js — reads each exchange rate source into one shape:
//
//   { NGN: { rate: 1403.43, date: '2026-12-29' } }
//
// `rate` is always units per US dollar. Street rates may also carry buy, sell
// and a full timestamp. Each function throws if its source can't be read.
// Used by api/rates.js (live) and scripts/save-rates.mjs (the daily copy).

import { CURRENCY_CODES } from '../src/data/countries.js'
import { utcTime } from '../src/utils/rates.js'

const known = new Set(CURRENCY_CODES)

// An error whose message is safe to show. Others may hold a key: fetch puts the
// address or header it was given into some of its messages.
export class SourceError extends Error {}

export async function getJSON(url, options) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(options?.timeout ?? 8000) })
  if (!res.ok) throw new SourceError(`HTTP ${res.status}`)
  return res.json()
}

// [[code, { rate, … }], …] → table, keeping currencies the site knows with a usable
// rate, and a date (official) or time it could read (street, made UTC by utcTime;
// an unreadable time drops that rate)
function table(entries) {
  const kept = entries.filter(([code, { rate, date }]) => known.has(code) && Number.isFinite(rate) && rate > 0 && date)
  if (!kept.length) throw new SourceError('no usable rates')
  return Object.fromEntries(kept)
}

const middle = (buy, sell) => (Number(buy) + Number(sell)) / 2

// ── Official rates ───────────────────────────────────────────────────────────

// Central bank rates, dated per currency. Open source, no key.
export async function frankfurter() {
  const rows = await getJSON('https://api.frankfurter.dev/v2/rates?base=usd')
  return table([...rows.map(r => [r.quote, { rate: r.rate, date: r.date }]),
    ['USD', { rate: 1, date: new Date().toISOString().slice(0, 10) }]])
}

// Second opinion, updated once a day on the free plan.
export async function exchangeRateApi(key) {
  const body = await getJSON(`https://v6.exchangerate-api.com/v6/${key}/latest/USD`)
  if (body.result !== 'success') throw new SourceError(body['error-type'] ?? 'failed')
  const date = new Date(body.time_last_update_unix * 1000).toISOString().slice(0, 10)
  return table(Object.entries(body.conversion_rates)
    .filter(([code]) => code !== 'ZWG')   // not on its supported list; it returns 2 where the real rate is about 26
    .map(([code, rate]) => [code, { rate, date }]))
}

// ── Street rates ─────────────────────────────────────────────────────────────

// 24 African currencies, measured hourly from what a digital dollar (USDT) sells
// for in cash. Credit link required, and no copy may be kept for over 24 hours.
export async function mansa(key) {
  const { data } = await getJSON('https://mansaapi.com/api/v1/stablecoins/rates', { headers: { Authorization: `Bearer ${key}` } })
  const rows = Array.isArray(data) ? data : data?.rates
  if (!Array.isArray(rows)) throw new SourceError(`unexpected answer with ${Object.keys(data ?? {}).slice(0, 10)}`)
  // `sell` is what a dollar costs and `buy` is what it fetches. When the offers
  // don't agree there is no `mid`, and `confidence` isn't "ok".
  return table(rows.filter(row => (row.confidence ?? 'ok') === 'ok').map(({ currency, mid, buy, sell, as_of }) => [currency, {
    rate: Number(mid),
    date: utcTime(as_of),
    ...(buy && sell ? { buy: Number(buy), sell: Number(sell), crossed: Number(buy) > Number(sell) } : {}),
  }]))
}

// Naira only, about once a day. Credit link required.
export async function tradeNaira() {
  const body = await getJSON('https://tradenaira.com/wp-json/tn/v1/rates')
  return table([['NGN', { rate: Number(body.parallel?.USD), date: utcTime(body.updated) }]])
}

// Argentina, Bolivia and Venezuela. Its other countries have no real street rate.
export async function dolarApi() {
  const results = await Promise.allSettled([
    getJSON('https://dolarapi.com/v1/dolares/blue').then(q => ['ARS', q]),
    getJSON('https://bo.dolarapi.com/v1/dolares/binance').then(q => ['BOB', q]),
    getJSON('https://ve.dolarapi.com/v1/dolares/paralelo').then(q => ['VES', q]),
  ])
  return table(results.filter(r => r.status === 'fulfilled').map(({ value: [code, q] }) => [code, {
    rate: q.promedio ?? middle(q.compra, q.venta),
    date: utcTime(q.fechaActualizacion),
    ...(q.compra && q.venta ? { buy: q.compra, sell: q.venta } : {}),
  }]))
}

// ── World Bank, monthly street rate estimates ────────────────────────────────

const WORLD_BANK = 'https://microdata.worldbank.org/api/tables/data/fcv/wld_2023_rtfx_v01_m'

// The World Bank lists 64 countries, but for nearly all of them its "unofficial"
// rate is really the official one, and for Sudan it runs far too low. Checked
// against local reports on December 30, 2026, these three match the street.
const WORLD_BANK_COUNTRIES = { SOM: 'SOS', SSD: 'SSP', YEM: 'YER' }

// The middle of every market in the newest month that has data.
export async function worldBank(now = new Date()) {
  const results = await Promise.allSettled(Object.entries(WORLD_BANK_COUNTRIES).map(async ([country, code]) => {
    for (let back = 0; back < 4; back++) {
      const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1))
      const query = `limit=500&ISO3=${country}&year=${month.getUTCFullYear()}&month=${month.getUTCMonth() + 1}`
      const { data } = await getJSON(`${WORLD_BANK}?${query}&fields=currency,c_exchange_rate_unofficial`, { timeout: 30000 })
      const rates = (data ?? []).filter(row => row.currency === code)
        .map(row => Number(row.c_exchange_rate_unofficial)).filter(rate => rate > 0).sort((a, b) => a - b)
      if (rates.length) return [code, { rate: rates[Math.floor(rates.length / 2)], date: month.toISOString().slice(0, 10) }]
    }
    throw new Error(`${country}: nothing in the last four months`)
  }))
  return table(results.filter(r => r.status === 'fulfilled').map(r => r.value))
}
