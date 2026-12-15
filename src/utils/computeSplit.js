// computeSplit.js — pure function: given a trip's total cost and how it
// should be divided, returns what the driver and each passenger owe.
// No React, no DOM, no fetch — safe to unit test directly.

// passengers === 0 means a solo trip (nobody to split with): the driver
// owes the full total and splitMode doesn't apply.
export function computeSplit({ totalCost, passengers, splitMode, customShares }) {
  if (passengers === 0) {
    return { perPerson: totalCost }
  }

  if (splitMode === 'custom' && customShares?.length > 0) {
    const shares        = customShares.slice(0, passengers).map(s => Math.max(0, parseFloat(s) || 0))
    const totalSharePct = shares.reduce((a, b) => a + b, 0)
    const customAmounts = shares.map(s => totalCost * (s / 100))
    const driverPct     = Math.max(0, 100 - totalSharePct)
    const driverAmount  = totalCost * (driverPct / 100)
    // perPerson is a fallback headline number for callers that don't need the
    // per-passenger breakdown (e.g. trip summaries). It is NOT what every
    // passenger owes — each passenger's real share is customAmounts[i].
    return { perPerson: customAmounts[0] ?? 0, customAmounts, driverPct, driverAmount, totalSharePct }
  }

  const perPerson = splitMode === 'even'
    ? totalCost / (passengers + 1)  // driver + passengers all pay equally
    : totalCost / passengers        // passengers cover the driver entirely
  return { perPerson }
}

// Splits `pct` into `count` shares that add up to it exactly (33.33, 33.33, 33.34).
function equalShares(pct, count) {
  const base = Math.floor((pct * 100) / count) / 100
  return Array.from({ length: count }, (_, i) =>
    i === count - 1 ? Number((pct - base * (count - 1)).toFixed(2)) : base)
}

// Fits the custom shares to a new passenger count. Until someone edits a share
// everyone gets an equal one; after that, typed shares stay put and new
// passengers divide whatever is left.
export function resizeShares(shares, count, edited) {
  if (shares.length === count) return shares
  if (!edited) return equalShares(100, count)
  if (shares.length > count) return shares.slice(0, count)
  const used = shares.reduce((sum, s) => sum + (parseFloat(s) || 0), 0)
  return [...shares, ...equalShares(Math.max(0, 100 - used), count - shares.length)]
}
