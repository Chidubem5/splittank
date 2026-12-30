// scripts/check-rates.mjs: checks that the live exchange rates are complete.
//
//   node scripts/check-rates.mjs [address or file] [report.md]
//
// Reads https://splittank.com/api/rates, or the address or saved copy given,
// and reports:
//   - a currency in CURRENCY_CODES with no official rate, or one over 10 days old
//   - any source that isn't `ok`
//   - a missing naira street rate
// Prints the report and, when given a second path, writes it there as Markdown.
// Exits 1 when it finds a problem. Runs weekly on GitHub
// (.github/workflows/check-rates.yml), which opens or updates an issue.

import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { CURRENCY_CODES } from '../src/data/countries.js'

export const LIVE_URL = 'https://splittank.com/api/rates'
const DAY = 24 * 60 * 60 * 1000
const MAX_AGE_DAYS = 10

// Returns one line per problem; an empty list means all is well.
export function checkRates(rates, { codes = CURRENCY_CODES, now = Date.now() } = {}) {
  const problems = []
  const missing = [], old = []
  for (const code of codes) {
    if (code === 'USD') continue   // every rate is per US dollar
    const official = rates?.official?.[code]
    if (!official?.rate) missing.push(code)
    // Rates carry a date, not a time, so count whole days
    else if (!(Math.floor((now - Date.parse(official.date)) / DAY) <= MAX_AGE_DAYS)) old.push(`${code} (${official.date ?? 'no date'})`)
  }
  if (missing.length) problems.push(`No official rate for ${missing.length} currenc${missing.length === 1 ? 'y' : 'ies'}: ${missing.join(', ')}`)
  if (old.length) problems.push(`Official rate over ${MAX_AGE_DAYS} days old for ${old.join(', ')}`)

  const sources = Object.entries(rates?.sources ?? {})
  if (!sources.length) problems.push('The answer lists no sources')
  for (const [name, state] of sources) if (state !== 'ok') problems.push(`Source ${name}: ${state}`)

  if (!rates?.street?.NGN?.rate) problems.push('No naira street rate')
  return problems
}

export async function readRates(where) {
  if (!/^https?:\/\//.test(where)) return JSON.parse(await readFile(where, 'utf8'))
  const res = await fetch(where, { headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

export function report(where, problems) {
  return problems.length
    ? `The exchange rate check found ${problems.length} problem${problems.length === 1 ? '' : 's'} in ${where}:\n\n${problems.map(p => `- ${p}`).join('\n')}\n`
    : `All ${CURRENCY_CODES.length} currencies have a fresh official rate, every source is ok, and the naira has a street rate.\n`
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [where = LIVE_URL, out] = process.argv.slice(2)
  let problems
  try {
    problems = checkRates(await readRates(where))
  } catch (error) {
    problems = [`Couldn't read the rates: ${error.message}`]
  }
  const text = report(where, problems)
  console.log(text)
  if (out) await writeFile(out, text)
  process.exitCode = problems.length ? 1 : 0
}
