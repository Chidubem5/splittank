// scripts/save-rates.mjs — saves today's official and World Bank rates.
//
//   node scripts/save-rates.mjs path/to/rates.json
//
// Runs once a day on GitHub (.github/workflows/rates.yml), which commits the file
// to the rates-data branch. api/rates.js reads it for the World Bank street rates,
// and for the official ones if every live source is down. A source that fails
// keeps the rates it had yesterday. Mansa and tradeNAIRA are never saved, because
// their terms don't allow keeping a copy.

import { readFile, writeFile } from 'node:fs/promises'
import { frankfurter, worldBank } from '../lib/rateSources.js'

const path = process.argv[2]
const before = await readFile(path, 'utf8').then(JSON.parse, () => ({}))
const saved = { saved: new Date().toISOString(), official: before.official ?? {}, worldBank: before.worldBank ?? {} }
let failed = 0

for (const [name, read] of [['official', frankfurter], ['worldBank', worldBank]]) {
  try {
    const rates = await read()
    saved[name] = { ...saved[name], ...rates }
    console.log(`${name}: ${Object.keys(rates).length} currencies`)
  } catch (error) {
    failed++
    console.error(`${name}: kept the old rates, ${error.message}`)
  }
}

await writeFile(path, JSON.stringify(saved, null, 1) + '\n')
if (failed === 2) process.exit(1)
