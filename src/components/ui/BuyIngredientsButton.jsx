import { useState } from 'react'
import { ShoppingBag, ChevronDown, ChevronUp, Check } from 'lucide-react'
import BrandLogo from './BrandLogo'
import { useStoreRegion } from '../../hooks/useStoreRegion'
import {
  STORE_BRANDS,
  buildItemUrl,
  copyToClipboard,
  getRegionConfig,
} from '../../lib/shoppingLinks'

const PLATFORMS = [STORE_BRANDS.instacart, STORE_BRANDS.amazon]

/**
 * BuyIngredientsButton (inline / compact variants used by RecipeDetail and
 * RecipePreviewModal). Uses centralized shoppingLinks config, CA/US region,
 * and unmodified official Instacart / Amazon SVG logos.
 */
export default function BuyIngredientsButton({
  ingredients = [],
  variant = 'inline',
  className = '',
}) {
  const [region] = useStoreRegion()
  const [expanded, setExpanded] = useState(variant !== 'banner')
  const [copiedKey, setCopiedKey] = useState(null)

  const items = ingredients.map(n => (n || '').trim()).filter(Boolean)
  if (items.length === 0) return null

  const count = items.length
  const regionConfig = getRegionConfig(region)

  const handleClick = async (platform, url, itemName) => {
    if (platform.deepLinkable) {
      window.open(url, '_blank', 'noopener,noreferrer')
      return
    }
    const ok = await copyToClipboard(itemName)
    if (ok) {
      const key = `${itemName}-${platform.key}`
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(prev => (prev === key ? null : prev)), 1800)
    }
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const ItemRow = ({ itemName }) => (
    <div
      className="flex items-center justify-between gap-2 py-1.5 px-2.5 rounded-lg"
      style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
    >
      <span className="truncate text-xs" style={{ color: 'var(--ink)' }}>
        {itemName}
      </span>
      <div className="flex items-center gap-1 flex-shrink-0">
        {PLATFORMS.map((platform) => {
          const url = buildItemUrl(platform.key, itemName, region)
          const key = `${itemName}-${platform.key}`
          const isCopied = copiedKey === key
          const domain = platform.key === 'instacart' ? regionConfig.instacartDomain : regionConfig.amazonDomain
          return (
            <button
              key={platform.key}
              type="button"
              onClick={() => handleClick(platform, url, itemName)}
              title={
                platform.deepLinkable
                  ? `Search "${itemName}" on ${domain}`
                  : `Copy "${itemName}" and open ${domain}`
              }
              aria-label={
                platform.deepLinkable
                  ? `Search ${itemName} on ${platform.name}`
                  : `Copy ${itemName} and open ${platform.name}`
              }
              className="inline-flex items-center justify-center gap-1 rounded-md border px-1.5 h-6 transition-colors hover:bg-[var(--bg-sunk)]"
              style={{
                borderColor: 'var(--border)',
                background: isCopied ? 'var(--brand-tint)' : 'var(--surface)',
              }}
            >
              {isCopied ? (
                <>
                  <Check size={11} style={{ color: 'var(--fresh)' }} />
                  <span className="text-xs font-medium" style={{ color: 'var(--brand)' }}>Copied</span>
                </>
              ) : (
                <BrandLogo brand={platform.key} height={13} />
              )}
            </button>
          )
        })}
      </div>
    </div>
  )

  if (variant === 'inline') {
    return (
      <div
        className={`rounded-xl p-3 ${className}`}
        style={{ background: 'var(--bg-sunk)', border: '1px solid var(--border)' }}
      >
        <div className="flex items-center gap-2 mb-2">
          <ShoppingBag size={13} style={{ color: 'var(--ink-muted)' }} />
          <span className="text-xs font-medium" style={{ color: 'var(--ink)' }}>
            Buy {count} missing item{count !== 1 ? 's' : ''}
          </span>
          <span className="text-xs ml-auto" style={{ color: 'var(--ink-muted)' }}>
            {region}
          </span>
        </div>
        <div className="space-y-1.5">
          {items.map(name => (
            <ItemRow key={name} itemName={name} />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors"
        style={{ background: 'var(--bg-sunk)', borderColor: 'var(--border)', color: 'var(--ink)' }}
      >
        <ShoppingBag size={12} />
        Buy {count} item{count !== 1 ? 's' : ''}
        {expanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
      </button>
      {expanded && (
        <div className="space-y-1 mt-2">
          {items.map(name => (
            <ItemRow key={name} itemName={name} />
          ))}
        </div>
      )}
    </div>
  )
}
