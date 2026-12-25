import { sanitiseUnit, mergeQuantity, toBaseUnit } from './unitNorm.js'
import { earlierExpiryDate } from './expiry.js'
import { canonicalIngredientKey } from './ingredientMatch.js'

/**
 * Decide what adding an ingredient should do, without touching the network:
 * normalise it, then either merge into a row that already holds the same
 * ingredient or insert a new one. Shared by the online and offline paths so
 * they can never disagree.
 *
 * Returns { kind: 'merge', id, patch } or { kind: 'insert', row }.
 */
export function planAdd({ name, quantity, unit, category, expires_on }, items) {
  const cleanName = name.trim()
  const cleanExpiry = expires_on ? String(expires_on).trim() : null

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

  const lowerName = cleanName.toLowerCase()
  const incomingKey = canonicalIngredientKey(cleanName)
  const existing =
    items.find(i => i.name.toLowerCase() === lowerName) ||
    (incomingKey ? items.find(i => canonicalIngredientKey(i.name) === incomingKey) : undefined)
  if (existing && storeQty !== null) {
    const merged = mergeQuantity(
      { quantity: existing.quantity, unit: existing.unit || '' },
      { quantity: storeQty,          unit: storeUnit || '' },
    )
    // null means the units are incompatible: fall through to a new row.
    if (merged !== null) {
      const nextExpiry = cleanExpiry ? earlierExpiryDate(existing.expires_on, cleanExpiry) : null
      const patch = nextExpiry && nextExpiry !== existing.expires_on
        ? { ...merged, expires_on: nextExpiry }
        : merged
      return { kind: 'merge', id: existing.id, patch }
    }
  }

  const row = { name: cleanName, quantity: storeQty, unit: storeUnit, category: category || 'other' }
  if (cleanExpiry) row.expires_on = cleanExpiry
  return { kind: 'insert', row }
}
