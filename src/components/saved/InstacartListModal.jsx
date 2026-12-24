import { useState, useEffect } from 'react'
import { X, Copy, Check, ExternalLink, AlertCircle } from 'lucide-react'
import Button from '../ui/Button'
import BrandLogo from '../ui/BrandLogo'
import { useDialog } from '../../hooks/useDialog'
import {
  buildInstacartHomeUrl,
  buildInstacartPayload,
  copyToClipboard,
  formatChecklistText,
  getItemDisplayText,
  getRegionConfig,
  INSTACART_API_ENDPOINT,
  isInstacartApiEnabled,
  requestInstacartShoppingList,
} from '../../lib/shoppingLinks'

/**
 * Modal for the top "Shop missing on Instacart" action.
 *
 * In default template mode (VITE_INSTACART_API_ENABLED !== 'true'), previews
 * the exact missing items and IDP payload ready for the future `/api/instacart`
 * endpoint, with honest copy-list and plain homepage fallbacks.
 * When enabled later, automatically calls `/api/instacart` and displays the
 * returned shareable shopping-list link.
 */
export default function InstacartListModal({ items = [], region, online = true, onClose }) {
  const dialogRef = useDialog(onClose)
  const regionConfig = getRegionConfig(region)
  const apiEnabled = isInstacartApiEnabled()
  const fallbackUrl = buildInstacartHomeUrl(region)
  const payload = buildInstacartPayload(items, { region })
  const checklistText = formatChecklistText(items)

  const [copied, setCopied] = useState(false)
  const [status, setStatus] = useState(apiEnabled && online ? 'loading' : 'template')
  const [liveUrl, setLiveUrl] = useState(null)
  const [errorMsg, setErrorMsg] = useState('')

  useEffect(() => {
    if (!apiEnabled || !online || items.length === 0) return undefined
    let cancelled = false
    requestInstacartShoppingList(items, { region })
      .then((result) => {
        if (cancelled) return
        if (result.mode === 'live' && result.productsLinkUrl) {
          setLiveUrl(result.productsLinkUrl)
          setStatus('live')
        } else {
          setStatus('template')
        }
      })
      .catch(() => {
        if (cancelled) return
        setErrorMsg('Could not create a live Instacart link right now. You can copy your list or open Instacart directly.')
        setStatus('error')
      })
    return () => { cancelled = true }
  }, [apiEnabled, online, items, region])

  const handleCopy = async () => {
    const ok = await copyToClipboard(checklistText)
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="instacart-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4"
      style={{ background: 'rgba(43,33,24,0.55)' }}
      onClick={e => e.target === e.currentTarget && onClose()}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[14px] p-5 sm:p-6 fade-in"
        style={{
          background: 'var(--bg)',
          border: '2.5px solid var(--ink)',
          boxShadow: '0 6px 0 var(--ink)',
        }}
      >
        {/* Header */}
        <div className="flex items-start gap-3 mb-3">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <span
              className="inline-flex items-center justify-center w-9 h-9 rounded-full border flex-shrink-0"
              style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
            >
              <BrandLogo brand="instacart" height={20} />
            </span>
            <div className="min-w-0">
              <h2 id="instacart-modal-title" className="text-[24px] leading-tight">
                Shop on Instacart
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                {items.length} missing item{items.length !== 1 ? 's' : ''} · {regionConfig.instacartDomain}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 -mr-2 -mt-1 rounded-full hover:bg-[var(--bg-sunk)]"
          >
            <X size={20} />
          </button>
        </div>

        {/* Status notice */}
        {status === 'loading' && (
          <div
            className="rounded-xl border px-3.5 py-3 mb-4 flex items-center gap-2.5 text-sm"
            style={{ background: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--ink-muted)' }}
          >
            <span className="spinner" style={{ color: 'var(--brand)', width: 15, height: 15 }} />
            Preparing your Instacart shopping list…
          </div>
        )}

        {status === 'template' && (
          <div
            className="rounded-xl border px-3.5 py-3 mb-4 text-xs leading-relaxed"
            style={{ background: 'var(--saffron-tint)', borderColor: 'var(--ink)', color: 'var(--ink)' }}
          >
            <strong className="font-semibold">Preview mode:</strong> Direct cart links via{' '}
            <code className="font-mono">{INSTACART_API_ENDPOINT}</code> are ready to connect once
            Instacart Developer Platform access is enabled. For now, copy your list below or open{' '}
            {regionConfig.instacartDomain} directly.
          </div>
        )}

        {status === 'error' && (
          <div
            role="alert"
            className="rounded-xl border px-3.5 py-3 mb-4 flex items-start gap-2 text-xs leading-relaxed"
            style={{ background: 'var(--danger-tint)', borderColor: 'var(--danger-soft)', color: 'var(--danger)' }}
          >
            <AlertCircle size={14} className="flex-shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {!online && apiEnabled && (
          <div
            className="rounded-xl border px-3.5 py-3 mb-4 text-xs leading-relaxed"
            style={{ background: 'var(--bg-sunk)', borderColor: 'var(--border)', color: 'var(--ink-muted)' }}
          >
            You are offline. You can still copy this checklist and use it once you reconnect.
          </div>
        )}

        {/* Item preview */}
        <div
          className="rounded-xl border overflow-hidden mb-4"
          style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <div
            className="px-3.5 py-2 text-xs font-semibold border-b"
            style={{ background: 'var(--bg-sunk)', borderColor: 'var(--border)', color: 'var(--ink-muted)' }}
          >
            Items to send ({items.length})
          </div>
          <ul className="max-h-56 overflow-y-auto divide-y" style={{ borderColor: 'var(--border)' }}>
            {items.map((item, idx) => (
              <li
                key={`${item.name}-${idx}`}
                className="px-3.5 py-2 text-sm flex items-baseline gap-2.5"
                style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
              >
                <span className="text-xs tabular-nums flex-shrink-0" style={{ color: 'var(--ink-muted)' }}>
                  {idx + 1}.
                </span>
                <span className="min-w-0 break-words">{getItemDisplayText(item)}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Collapsible future API payload preview (dev-only) */}
        {import.meta.env.DEV && status === 'template' && (
          <details className="mb-5 text-xs">
            <summary className="cursor-pointer select-none font-medium" style={{ color: 'var(--ink-muted)' }}>
              View future {INSTACART_API_ENDPOINT} payload
            </summary>
            <pre
              className="mt-2 p-3 rounded-xl border overflow-auto max-h-40 font-mono leading-relaxed"
              style={{
                background: 'var(--surface)',
                borderColor: 'var(--border)',
                color: 'var(--ink-muted)',
              }}
            >
              {JSON.stringify(payload, null, 2)}
            </pre>
          </details>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t" style={{ borderColor: 'var(--border)' }}>
          {status === 'live' && liveUrl ? (
            <a
              href={liveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full text-[15px] font-bold border-2 border-[var(--ink)] bg-[var(--brand)] text-white hover:bg-[var(--brand-hover)] shadow-[0_3px_0_var(--ink)] active:translate-y-[2px] active:shadow-[0_1px_0_var(--ink)]"
            >
              <BrandLogo brand="instacart" height={15} onDark />
              Open list on {regionConfig.instacartDomain}
              <ExternalLink size={14} />
            </a>
          ) : (
            <Button variant="primary" size="sm" onClick={handleCopy}>
              {copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy list</>}
            </Button>
          )}

          {status === 'live' && (
            <Button variant="secondary" size="sm" onClick={handleCopy}>
              {copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy list</>}
            </Button>
          )}

          <a
            href={fallbackUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-full text-sm font-bold border-2 border-[var(--ink)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--bg-sunk)] shadow-[0_3px_0_var(--ink)] active:translate-y-[2px] active:shadow-[0_1px_0_var(--ink)]"
          >
            Open {regionConfig.instacartDomain}
            <ExternalLink size={13} />
          </a>

          <Button variant="ghost" size="sm" onClick={onClose} className="ml-auto">
            Close
          </Button>
        </div>
      </div>
    </div>
  )
}
