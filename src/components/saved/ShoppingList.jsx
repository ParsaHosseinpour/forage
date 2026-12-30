import { useState, useMemo, useEffect } from 'react'
import { Check, Trash2, Eye, EyeOff, ChevronDown, ChevronUp, Copy, ShoppingBag, ExternalLink } from 'lucide-react'
import Button from '../ui/Button'
import BrandLogo from '../ui/BrandLogo'
import InstacartListModal from './InstacartListModal'
import { useStoreRegion } from '../../hooks/useStoreRegion'
import {
  buildAmazonSearchUrl,
  buildInstacartHomeUrl,
  copyToClipboard,
  formatChecklistText,
  getOrderableItems,
  getRegionConfig,
  getStoreDisclosureText,
  REGIONS,
} from '../../lib/shoppingLinks'
import { IconTile } from '../ui/glyphs'

// ── Single ingredient row ─────────────────────────────────────────────────────

function IngRow({
  ing,
  rowKey,
  isChecked,
  onToggle,
  showingFridgeItems,
  region,
  menuOpen,
  onToggleMenu,
  onCloseMenu,
}) {
  const [copiedInstacart, setCopiedInstacart] = useState(false)
  const ticked = isChecked(ing.name)
  const inFridge = ing._inFridge

  // When showingFridgeItems is false, fridge items are hidden entirely
  if (inFridge && !showingFridgeItems) return null

  const label = ing.original || ing.name
  const menuId = `store-menu-${rowKey}`
  const instacartUrl = buildInstacartHomeUrl(region)
  const amazonUrl = buildAmazonSearchUrl(ing.name, region)
  const regionConfig = getRegionConfig(region)

  const handleInstacartItem = async () => {
    const ok = await copyToClipboard(ing.name)
    if (ok) {
      setCopiedInstacart(true)
      setTimeout(() => setCopiedInstacart(false), 2000)
    }
    window.open(instacartUrl, '_blank', 'noopener,noreferrer')
  }

  return (
    <li
      className="rounded-xl transition-colors duration-150"
      style={{
        background: inFridge ? 'var(--brand-tint)'
                  : ticked   ? 'var(--bg-sunk)'
                  :             'var(--surface)',
        border:     '1px solid var(--border)',
        opacity:    (ticked && !inFridge) ? 0.6 : 1,
      }}
    >
      <div className="flex items-center gap-2 py-2 pl-3 pr-2">
        <button
          type="button"
          onClick={() => {
            if (inFridge) return
            if (menuOpen) onCloseMenu()
            onToggle(ing.name)
          }}
          disabled={inFridge}
          aria-pressed={!inFridge ? ticked : undefined}
          className="flex items-center gap-3 flex-1 min-w-0 text-left disabled:cursor-default"
        >
          {/* Checkbox */}
          <span
            className="flex-shrink-0 w-5 h-5 rounded-full border flex items-center justify-center transition-colors"
            style={{
              background:  inFridge ? 'var(--fresh)'
                         : ticked   ? 'var(--ink-muted)'
                         :             'var(--surface)',
              borderColor: inFridge ? 'var(--fresh)'
                         : ticked   ? 'var(--ink-muted)'
                         :             'var(--border)',
            }}
            aria-hidden="true"
          >
            {(ticked || inFridge) && <Check size={10} strokeWidth={3} style={{ color: 'white' }} />}
          </span>

          {/* Text */}
          <span
            className="text-sm flex-1 min-w-0 truncate"
            style={{
              color:          inFridge ? 'var(--fresh)'
                            : ticked   ? 'var(--ink-muted)'
                            :             'var(--ink)',
              textDecoration: ticked && !inFridge ? 'line-through' : 'none',
              fontWeight:     inFridge ? 500 : 400,
            }}
          >
            {label}
          </span>
        </button>

        {/* "In fridge" badge */}
        {inFridge && (
          <span
            className="text-xs flex-shrink-0 px-1.5 py-0.5 rounded mr-1"
            style={{ background: 'var(--fresh-soft)', color: 'var(--fresh)' }}
          >
            In fridge
          </span>
        )}

        {/* Quiet single-item store menu trigger (keeps row clean like a printed checklist) */}
        {!inFridge && !ticked && (
          <button
            type="button"
            onClick={() => onToggleMenu(rowKey)}
            aria-expanded={menuOpen}
            aria-controls={menuId}
            aria-label={`Store options for ${ing.name}`}
            className="flex-shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-lg transition-colors hover:bg-[var(--bg-sunk)]"
            style={{
              color: menuOpen ? 'var(--ink)' : 'var(--ink-muted)',
              background: menuOpen ? 'var(--bg-sunk)' : 'transparent',
            }}
          >
            <ShoppingBag size={15} strokeWidth={1.75} />
          </button>
        )}
      </div>

      {/* Expandable per-item store options */}
      {!inFridge && !ticked && menuOpen && (
        <div
          id={menuId}
          role="group"
          aria-label={`Store links for ${ing.name}`}
          className="px-3 py-2.5 border-t flex flex-wrap items-center gap-2 fade-in"
          style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
        >
          <button
            type="button"
            onClick={handleInstacartItem}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors hover:bg-[var(--bg-sunk)]"
            style={{ background: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--ink)' }}
          >
            <BrandLogo brand="instacart" height={15} />
            {copiedInstacart ? (
              <>
                <Check size={13} style={{ color: 'var(--fresh)' }} />
                Copied — opened {regionConfig.instacartDomain}
              </>
            ) : (
              <>Buy on Instacart</>
            )}
          </button>

          <a
            href={amazonUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors hover:bg-[var(--bg-sunk)]"
            style={{ background: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--ink)' }}
          >
            <BrandLogo brand="amazon" height={15} />
            <span>Search on Amazon</span>
            <ExternalLink size={12} style={{ color: 'var(--ink-muted)' }} />
          </a>

          <span className="text-xs ml-auto hidden sm:inline" style={{ color: 'var(--ink-muted)' }}>
            {regionConfig.amazonDomain} · Instacart copies name
          </span>
        </div>
      )}
    </li>
  )
}

// ── Per-recipe section ────────────────────────────────────────────────────────

function RecipeSection({
  title,
  sectionIndex,
  ingredients,
  isChecked,
  onToggle,
  showingFridgeItems,
  region,
  openRowKey,
  onToggleMenu,
  onCloseMenu,
}) {
  const [collapsed, setCollapsed] = useState(false)

  const visibleCount = ingredients.filter(i => !i._inFridge || showingFridgeItems).length
  const needCount    = ingredients.filter(i => !i._inFridge).length
  const haveCount    = ingredients.filter(i =>  i._inFridge).length
  const allTicked    = needCount > 0 && ingredients.filter(i => !i._inFridge).every(i => isChecked(i.name))

  if (visibleCount === 0 && !showingFridgeItems) return null

  return (
    <section
      className="rounded-2xl border overflow-hidden"
      style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
    >
      {/* Section header */}
      <button
        type="button"
        onClick={() => setCollapsed(v => !v)}
        className="w-full flex items-center justify-between px-4 py-3 text-left"
        style={{ background: allTicked ? 'var(--brand-tint)' : 'var(--surface)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          {allTicked && <Check size={14} style={{ color: 'var(--fresh)', flexShrink: 0 }} />}
          <span className="text-sm font-medium truncate" style={{ color: allTicked ? 'var(--brand)' : 'var(--ink)' }}>
            {title}
          </span>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0 ml-2">
          {needCount > 0 && (
            <span
              className="text-xs px-2 py-0.5 rounded-full"
              style={{ background: 'var(--bg-sunk)', color: 'var(--ink-muted)' }}
            >
              {needCount} needed
            </span>
          )}
          {haveCount > 0 && (
            <span
              className="text-xs px-2 py-0.5 rounded-full"
              style={{ background: 'var(--brand-tint)', color: 'var(--brand)' }}
            >
              {haveCount} in fridge
            </span>
          )}
          {collapsed
            ? <ChevronDown size={15} style={{ color: 'var(--ink-muted)' }} />
            : <ChevronUp   size={15} style={{ color: 'var(--ink-muted)' }} />}
        </div>
      </button>

      {/* Ingredient list */}
      {!collapsed && (
        <ul className="px-3 pb-3 pt-2 space-y-1.5 border-t" style={{ borderColor: 'var(--border)' }}>
          {ingredients.map((ing, i) => {
            const rowKey = `${sectionIndex}-${i}`
            return (
              <IngRow
                key={`${ing.name}-${i}`}
                rowKey={rowKey}
                ing={ing}
                isChecked={isChecked}
                onToggle={onToggle}
                showingFridgeItems={showingFridgeItems}
                region={region}
                menuOpen={openRowKey === rowKey}
                onToggleMenu={onToggleMenu}
                onCloseMenu={onCloseMenu}
              />
            )
          })}
        </ul>
      )}
    </section>
  )
}

// ── Main export ───────────────────────────────────────────────────────────────

export default function ShoppingList({
  byRecipe,
  need = [], have = [],
  isChecked, onToggle, onClearAll, checkedCount, loading, online = true,
  onMoveCheckedToFridge,
}) {
  const [showFridgeItems, setShowFridgeItems] = useState(false)
  const [openRowKey, setOpenRowKey] = useState(null)
  const [instacartModalOpen, setInstacartModalOpen] = useState(false)
  const [listCopied, setListCopied] = useState(false)
  const [movingToFridge, setMovingToFridge] = useState(false)
  const [region, setRegion] = useStoreRegion()

  // Close an expanded per-row store menu on Escape
  useEffect(() => {
    if (!openRowKey) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpenRowKey(null)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [openRowKey])

  // Items that are not checked off and not already in the fridge
  const orderableItems = useMemo(
    () => getOrderableItems(need, isChecked),
    [need, isChecked],
  )

  const checkedItems = useMemo(
    () => need.filter(i => !i._inFridge && isChecked(i.name)),
    [need, isChecked],
  )

  const totalNeed    = need.length
  const totalHave    = have.length
  const missingCount = orderableItems.length
  const allTicked    = totalNeed > 0 && checkedCount === totalNeed
  const disclosure   = getStoreDisclosureText()

  const handleCopyList = async () => {
    const ok = await copyToClipboard(formatChecklistText(orderableItems))
    if (ok) {
      setListCopied(true)
      setTimeout(() => setListCopied(false), 2000)
    }
  }

  const handleMoveChecked = async () => {
    if (!onMoveCheckedToFridge || checkedItems.length === 0 || movingToFridge) return
    setMovingToFridge(true)
    try {
      await onMoveCheckedToFridge(checkedItems)
    } finally {
      setMovingToFridge(false)
    }
  }

  const handleToggleMenu = (rowKey) => {
    setOpenRowKey(prev => (prev === rowKey ? null : rowKey))
  }

  if (loading) {
    return (
      <div className="space-y-3 mt-2">
        {[...Array(4)].map((_, i) => (
          <div
            key={i}
            className="h-24 rounded-2xl animate-pulse"
            style={{ background: 'var(--bg-sunk)', animationDelay: `${i * 60}ms` }}
          />
        ))}
      </div>
    )
  }

  if (!byRecipe || byRecipe.size === 0) {
    return (
      <div className="text-center py-16 fade-in">
        <IconTile art="Lentils" />
        <h3 className="text-xl mb-2">Your list is empty</h3>
        <p className="text-[15px]" style={{ color: 'var(--ink-muted)' }}>
          Save a recipe and its ingredients show up here, grouped by dish.
        </p>
      </div>
    )
  }

  if (allTicked) {
    return (
      <div className="text-center py-16 fade-in">
        <IconTile art="Peas" />
        <h3 className="text-xl mb-2">You have everything</h3>
        <p className="text-[15px] mb-6" style={{ color: 'var(--ink-muted)' }}>
          All {totalNeed} item{totalNeed !== 1 ? 's' : ''} checked off. Time to cook.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {onMoveCheckedToFridge && checkedItems.length > 0 && (
            <Button variant="primary" loading={movingToFridge} onClick={handleMoveChecked}>
              <Check size={15} /> Add {checkedItems.length} item{checkedItems.length !== 1 ? 's' : ''} to fridge
            </Button>
          )}
          <Button variant="secondary" onClick={onClearAll}>
            <Trash2 size={14} /> Clear list
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="fade-in space-y-5">

      {/* Clean Top Action Bar */}
      <div
        className="rounded-2xl border p-4 space-y-3"
        style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex items-center justify-between flex-wrap gap-3">
          <p className="text-sm" style={{ color: 'var(--ink-muted)' }}>
            <span className="font-semibold tabular-nums" style={{ color: 'var(--ink)' }}>
              {missingCount}
            </span>
            {' '}missing item{missingCount !== 1 ? 's' : ''} to buy
            {totalHave > 0 && (
              <span> · <span style={{ color: 'var(--brand)' }}>{totalHave} already in fridge</span></span>
            )}
          </p>

          <div className="flex items-center flex-wrap gap-3">
            {/* Lightweight CA / US store region toggle */}
            <div
              role="group"
              aria-label="Store region"
              className="inline-flex items-center rounded-full border p-0.5 text-xs"
              style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
            >
              {Object.values(REGIONS).map(({ code, shortLabel, label }) => {
                const active = region === code
                return (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={active}
                    aria-label={label}
                    onClick={() => setRegion(code)}
                    className="px-2.5 py-0.5 rounded-full font-semibold transition-colors"
                    style={{
                      background: active ? 'var(--ink)' : 'transparent',
                      color:      active ? 'var(--surface)' : 'var(--ink-muted)',
                    }}
                  >
                    {shortLabel}
                  </button>
                )
              })}
            </div>

            {totalHave > 0 && (
              <button
                type="button"
                onClick={() => setShowFridgeItems(v => !v)}
                className="flex items-center gap-1.5 text-xs transition-colors"
                style={{ color: showFridgeItems ? 'var(--brand)' : 'var(--ink-muted)' }}
              >
                {showFridgeItems
                  ? <><EyeOff size={13} /> Hide fridge items</>
                  : <><Eye    size={13} /> Show items I already have</>}
              </button>
            )}

            {checkedCount > 0 && (
              <button
                type="button"
                onClick={onClearAll}
                className="text-xs transition-colors hover:underline underline-offset-2"
                style={{ color: 'var(--ink-muted)' }}
              >
                Clear all
              </button>
            )}
          </div>
        </div>

        {(missingCount > 0 || (onMoveCheckedToFridge && checkedItems.length > 0)) && (
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {missingCount > 0 && (
              <Button
                variant="primary"
                size="md"
                onClick={() => setInstacartModalOpen(true)}
              >
                <BrandLogo brand="instacart" height={15} onDark />
                <span>Shop {missingCount} missing on Instacart</span>
              </Button>
            )}

            {missingCount > 0 && (
              <Button
                variant="secondary"
                size="md"
                onClick={handleCopyList}
              >
                {listCopied
                  ? <><Check size={15} style={{ color: 'var(--fresh)' }} /> Copied</>
                  : <><Copy size={15} /> Copy list</>}
              </Button>
            )}

            {onMoveCheckedToFridge && checkedItems.length > 0 && (
              <Button
                variant={missingCount > 0 ? 'secondary' : 'primary'}
                size="md"
                loading={movingToFridge}
                onClick={handleMoveChecked}
              >
                <Check size={15} />
                <span>Add {checkedItems.length} checked to fridge</span>
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Per-recipe sections */}
      <div className="space-y-3">
        {[...byRecipe.entries()].map(([sectionKey, ingredients], sectionIndex) => (
          <RecipeSection
            key={sectionKey}
            title={ingredients?.[0]?._recipeLabel || sectionKey}
            sectionIndex={sectionIndex}
            ingredients={ingredients}
            isChecked={isChecked}
            onToggle={onToggle}
            showingFridgeItems={showFridgeItems}
            region={region}
            openRowKey={openRowKey}
            onToggleMenu={handleToggleMenu}
            onCloseMenu={() => setOpenRowKey(null)}
          />
        ))}
      </div>

      {/* Honest footer disclosure */}
      <p className="text-xs leading-relaxed pt-1" style={{ color: 'var(--ink-muted)' }}>
        {disclosure}
      </p>

      {/* Instacart shopping list preview / API modal */}
      {instacartModalOpen && (
        <InstacartListModal
          items={orderableItems}
          region={region}
          online={online}
          onClose={() => setInstacartModalOpen(false)}
        />
      )}
    </div>
  )
}
