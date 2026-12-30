// api/rates.js — Vercel serverless function
//
// Today's exchange rates from every source, combined into one answer.
//
//   official  what banks and cards use: Frankfurter, checked against ExchangeRate-API
//   street    what people pay for cash dollars: Mansa (24 African currencies),
//             tradeNAIRA (naira backup), DolarAPI (Argentina, Bolivia, Venezuela),
//             World Bank monthly estimates (Somalia, South Sudan, Yemen)
//   saved     yesterday's official rates, for when every live source is down. A
//             daily GitHub job keeps them on the rates-data branch.
//
// Needs EXCHANGERATE_API_KEY and MANSA_API_KEY in Vercel. Without one, that
// source is skipped and the rest still work.
//
// Response: see lib/combineRates.js, plus `sources`, the state of each source.

/* global process */
import { getCache } from '@vercel/functions'
import { combineRates } from '../lib/combineRates.js'
import { dolarApi, exchangeRateApi, frankfurter, getJSON, mansa, SourceError, tradeNaira } from '../lib/rateSources.js'

const SAVED_URL = 'https://raw.githubusercontent.com/Chidubem5/splittank/rates-data/rates.json'

const HOUR = 60 * 60
const officialKey = process.env.EXCHANGERATE_API_KEY?.trim()
const mansaKey    = process.env.MANSA_API_KEY?.trim()

// How often each source is asked, and how soon after a failure, in seconds.
// ExchangeRate-API's free plan only changes once a day and allows 1,500 requests
// a month; Mansa's allows 100 a day. So the two keyed sources are retried once
// an hour at most, or a long outage would use up their limits.
const SOURCES = {
  frankfurter:     { every: HOUR,     retry: HOUR / 6, read: frankfurter },
  exchangeRateApi: { every: 6 * HOUR, retry: HOUR,     read: officialKey && (() => exchangeRateApi(officialKey)) },
  mansa:           { every: HOUR,     retry: HOUR,     read: mansaKey && (() => mansa(mansaKey)) },
  tradeNaira:      { every: HOUR,     retry: HOUR / 6, read: tradeNaira },
  dolarApi:        { every: HOUR,     retry: HOUR / 6, read: dolarApi },
  saved:           { every: 6 * HOUR, retry: HOUR / 6, read: () => getJSON(SAVED_URL) },
}

// Vercel's cache is shared by every copy of this function, so a source is asked
// once per period however many people visit. If it then fails, its last answer
// is used for up to a day (Mansa's limit on keeping a copy), and it is asked
// again after its `retry` period.
export async function load(name, { every, retry, read }, cache = getCache({ namespace: 'splittank-rates' }), now = Date.now() / 1000) {
  if (!read) return { state: 'no key' }
  const kept = await cache.get(name).catch(() => null)
  if (kept && now < kept.askAgain) return kept
  let next
  try {
    next = { value: await read(), readAt: now, askAgain: now + every, state: 'ok' }
  } catch (error) {
    const value = kept?.value && now - kept.readAt < 23 * HOUR ? kept.value : null
    next = { value, readAt: kept?.readAt, askAgain: now + retry, state: `failed: ${error instanceof SourceError ? error.message : error.name}` }
  }
  const ttl = 24 * HOUR - Math.max(0, now - (next.readAt ?? now))
  await cache.set(name, next, { ttl: Math.max(60, Math.floor(ttl)) }).catch(() => {})
  return next
}

export { SOURCES }

export default async function handler(req, res) {
  const names  = Object.keys(SOURCES)
  const loaded = await Promise.all(names.map(name => load(name, SOURCES[name])))
  const values = Object.fromEntries(names.map((name, i) => [name, loaded[i].value]))
  const rates  = combineRates(values)

  if (!Object.keys(rates.official).length) {
    res.setHeader('Cache-Control', 'no-store')
    return res.status(502).json({ error: 'No exchange rate source answered' })
  }
  // Vercel's edge keeps this combined answer for 5 minutes, then serves it for
  // up to a minute more while it fetches a new one. That only sets how often this
  // function runs. Each source is still asked on its own schedule (SOURCES above),
  // so the keyed sources' request limits are unaffected.
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=60')
  res.status(200).json({ ...rates, sources: Object.fromEntries(names.map((name, i) => [name, loaded[i].state])) })
}
