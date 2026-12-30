// lib/rateSources.js — reads each exchange rate source into one shape:
//
//   { NGN: { rate: 1403.43, date: '2026-12-29' } }
//
// `rate` is always units per US dollar. Street rates may also carry buy, sell
// and a full timestamp. Each function throws if its source can't be read.
// Used by api/rates.js (live) and scripts/save-rates.mjs (the daily copy).

import { CURRENCY_CODES } from '../src/data/countries.js'

const known = new Set(CURRENCY_CODES)

async function getJSON(url, options) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(options?.timeout ?? 8000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

// [[code, { rate, … }], …] → table, keeping currencies the site knows with a usable rate
function table(entries) {
  const kept = entries.filter(([code, { rate }]) => known.has(code) && Number.isFinite(rate) && rate > 0)
  if (!kept.length) throw new Error('no usable rates')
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
  if (body.result !== 'success') throw new Error(body['error-type'] ?? 'failed')
  const date = new Date(body.time_last_update_unix * 1000).toISOString().slice(0, 10)
  return table(Object.entries(body.conversion_rates)
    .filter(([code]) => code !== 'ZWG')   // not on its supported list; it returns 2 where the real rate is about 26
    .map(([code, rate]) => [code, { rate, date }]))
}

// ── Street rates ─────────────────────────────────────────────────────────────

// Naira only, about once a day. Credit link required.
export async function tradeNaira() {
  const body = await getJSON('https://tradenaira.com/wp-json/tn/v1/rates')
  return table([['NGN', { rate: Number(body.parallel?.USD), date: body.updated }]])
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
    date: q.fechaActualizacion,
    ...(q.compra && q.venta ? { buy: q.compra, sell: q.venta } : {}),
  }]))
}

// ── World Bank, monthly street rate estimates ────────────────────────────────

const WORLD_BANK = 'https://microdata.worldbank.org/api/tables/data/fcv/wld_2023_rtfx_v01_m'

const quantile = (sorted, q) => sorted[Math.floor((sorted.length - 1) * q)]

// One rate per currency: the middle of every market in the newest month.
// `spread` is how far apart the markets are (upper quarter ÷ lower quarter).
export async function worldBank(now = new Date()) {
  for (let back = 0; back < 4; back++) {
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1))
    const rows = []
    for (let found = Infinity; rows.length < found;) {
      const page = await getJSON(`${WORLD_BANK}?limit=1000&offset=${rows.length}&year=${month.getUTCFullYear()}&month=${month.getUTCMonth() + 1}&fields=ISO3,currency,c_exchange_rate_unofficial`, { timeout: 60000 })
      if (!page.data?.length) break
      rows.push(...page.data)
      found = page.found
    }
    if (!rows.length) continue
    const byCurrency = {}
    for (const row of rows) {
      const rate = Number(row.c_exchange_rate_unofficial)
      if (rate > 0) (byCurrency[row.currency] ??= []).push(rate)
    }
    return table(Object.entries(byCurrency).map(([code, rates]) => {
      rates.sort((a, b) => a - b)
      return [code, {
        rate: quantile(rates, 0.5),
        date: month.toISOString().slice(0, 10),
        markets: rates.length,
        spread: Number((quantile(rates, 0.75) / quantile(rates, 0.25)).toFixed(3)),
      }]
    }))
  }
  throw new Error('nothing in the last four months')
}
