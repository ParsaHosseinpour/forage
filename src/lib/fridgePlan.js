import { sanitiseUnit, mergeQuantity, toBaseUnit } from './unitNorm'

/**
 * Decide what adding an ingredient should do, without touching the network:
 * normalise it, then either merge into a row that already holds the same
 * ingredient or insert a new one. Shared by the online and offline paths so
 * they can never disagree.
 *
 * Returns { kind: 'merge', id, patch } or { kind: 'insert', row }.
 */
export function planAdd({ name, quantity, unit, category }, items) {
  const cleanName = name.trim()

  // "1L chicken" becomes "1 chicken": drop units that make no physical sense.
  const cleanUnit = sanitiseUnit(cleanName, unit)

  // Store quantities in base metric units.
  let storeQty  = quantity || null
  let storeUnit = cleanUnit || null
  if (quantity && cleanUnit) {
    const { amount, unit: baseUnit } = toBaseUnit(Number(quantity), cleanUnit)
    storeQty  = amount
    storeUnit = baseUnit
  }

  const existing = items.find(i => i.name.toLowerCase() === cleanName.toLowerCase())
  if (existing && storeQty !== null) {
    const merged = mergeQuantity(
      { quantity: existing.quantity, unit: existing.unit || '' },
      { quantity: storeQty,          unit: storeUnit || '' },
    )
    // null means the units are incompatible: fall through to a new row.
    if (merged !== null) return { kind: 'merge', id: existing.id, patch: merged }
  }

  return {
    kind: 'insert',
    row: { name: cleanName, quantity: storeQty, unit: storeUnit, category: category || 'other' },
  }
}
