import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Camera, Keyboard, Plus, RotateCcw, ScanBarcode, X } from 'lucide-react'
import Button from '../ui/Button'
import { Input, Label, Select } from '../ui/Input'
import { useDialog } from '../../hooks/useDialog'
import { CATEGORIES, UNITS } from '../../lib/fridgeConstants'
import { BARCODE_FORMATS, lookupBarcode, validateBarcode } from '../../lib/barcodeLookup'

const MAX_PHOTO_DIM = 1920
const MIN_SCAN_MS = 1_150
const MIN_LOOKUP_MS = 650
const VERIFY_HOLD_MS = 950

let detectorPromise = null

async function defaultLoadDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      const { BarcodeDetector, prepareZXingModule } = await import('barcode-detector/ponyfill')
      await prepareZXingModule({
        overrides: {
          locateFile: (path, prefix) => (path.endsWith('.wasm') ? `/wasm/${path}` : prefix + path),
        },
        fireImmediately: true,
      })
      return new BarcodeDetector({ formats: BARCODE_FORMATS })
    })().catch((err) => {
      // Reset cached promise so a transient offline error can retry later.
      detectorPromise = null
      throw err
    })
  }
  return detectorPromise
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function formatErrorDetail(err) {
  if (!err) return ''
  const name = typeof err.name === 'string' && err.name !== 'Error' ? err.name : ''
  const msg = typeof err.message === 'string' ? err.message.trim() : ''
  if (name && msg) return `${name}: ${msg}`
  return name || msg
}

/**
 * Decode a selected/captured photo using full resolution plus a zoomed center
 * crop pass so small or curved bottle/carton barcodes read reliably.
 */
async function defaultDecodeImageFile(file, detector) {
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.decoding = 'sync'
    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = () => reject(new Error('Could not read the selected image.'))
      img.src = objectUrl
    })
    const nw = img.naturalWidth || img.width
    const nh = img.naturalHeight || img.height
    if (!nw || !nh) throw new Error('The selected image has no dimensions.')

    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Canvas 2D is unavailable.')

    for (const cropCenter of [false, true]) {
      const sw = cropCenter ? Math.round(nw * 0.78) : nw
      const sh = cropCenter ? Math.round(nh * 0.48) : nh
      const sx = cropCenter ? Math.round((nw - sw) / 2) : 0
      const sy = cropCenter ? Math.round((nh - sh) / 2) : 0

      const scale = Math.min(1, MAX_PHOTO_DIM / Math.max(sw, sh))
      const tw = Math.max(1, Math.round(sw * scale))
      const th = Math.max(1, Math.round(sh * scale))

      canvas.width = tw
      canvas.height = th
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, tw, th)
      const imageData = ctx.getImageData(0, 0, tw, th)
      const hits = await detector.detect(imageData)
      if (Array.isArray(hits) && hits.length > 0 && hits[0]?.rawValue) {
        return hits[0].rawValue
      }
    }
    return null
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

/**
 * Photo-first Barcode Scanner dialog for Forage's Fridge page.
 * Lazy-loaded from FridgePage so zero scanner/WASM bytes affect initial loads.
 */
export default function BarcodeScannerModal({
  onClose,
  onAdd,
  onManualAdd,
  loadDetector = defaultLoadDetector,
  decodeImageFile = defaultDecodeImageFile,
  lookup = lookupBarcode,
  minScanMs = MIN_SCAN_MS,
  minLookupMs = MIN_LOOKUP_MS,
  verifyHoldMs = VERIFY_HOLD_MS,
}) {
  // ready | scanning | verified | preview | manual | not_found | error
  const [view, setView] = useState('ready')
  const [scanPhase, setScanPhase] = useState('reading') // reading | lookup
  const [photoUrl, setPhotoUrl] = useState('')
  const [scanError, setScanError] = useState('')
  const [scanErrorDetail, setScanErrorDetail] = useState('')
  const [manualCode, setManualCode] = useState('')
  const [manualError, setManualError] = useState('')
  const [activeCode, setActiveCode] = useState('')
  const [lookupMessage, setLookupMessage] = useState('')
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const fileInputRef = useRef(null)
  const detectorRef = useRef(null)
  const photoUrlRef = useRef('')
  const activeRef = useRef(true)
  const verifyTimerRef = useRef(null)
  const runIdRef = useRef(0)

  const clearVerifyTimer = useCallback(() => {
    if (verifyTimerRef.current != null) {
      clearTimeout(verifyTimerRef.current)
      verifyTimerRef.current = null
    }
  }, [])

  const revokePhotoUrl = useCallback(() => {
    if (photoUrlRef.current) {
      URL.revokeObjectURL(photoUrlRef.current)
      photoUrlRef.current = ''
    }
    setPhotoUrl('')
  }, [])

  const handleClose = useCallback(() => {
    activeRef.current = false
    runIdRef.current += 1
    clearVerifyTimer()
    revokePhotoUrl()
    onClose()
  }, [clearVerifyTimer, onClose, revokePhotoUrl])

  const dialogRef = useDialog(handleClose)

  useEffect(() => {
    activeRef.current = true
    return () => {
      activeRef.current = false
      runIdRef.current += 1
      clearVerifyTimer()
      if (photoUrlRef.current) {
        URL.revokeObjectURL(photoUrlRef.current)
        photoUrlRef.current = ''
      }
    }
  }, [clearVerifyTimer])

  const showVerifiedThenPreview = useCallback((nextDraft, runId) => {
    if (!activeRef.current || runId !== runIdRef.current) return
    setDraft(nextDraft)
    setView('verified')
    clearVerifyTimer()
    verifyTimerRef.current = setTimeout(() => {
      verifyTimerRef.current = null
      if (!activeRef.current || runId !== runIdRef.current) return
      setView('preview')
    }, verifyHoldMs)
  }, [clearVerifyTimer, verifyHoldMs])

  const runLookup = useCallback(async (rawCode, { keepPhoto = false, runId = runIdRef.current, elapsedFromStart = 0 } = {}) => {
    const code = validateBarcode(rawCode)
    if (!code) {
      setManualError('Enter an 8 to 14 digit barcode.')
      setView('manual')
      return
    }
    if (!keepPhoto) revokePhotoUrl()
    setActiveCode(code)
    setLookupMessage('')
    setSaveError('')
    setScanPhase('lookup')
    setView('scanning')

    const [result] = await Promise.all([
      lookup(code),
      wait(Math.max(0, keepPhoto ? Math.max(0, minScanMs - elapsedFromStart) : minLookupMs)),
    ])
    if (!activeRef.current || runId !== runIdRef.current) return

    if (result.status === 'found' && result.draft) {
      showVerifiedThenPreview({
        name: result.draft.name,
        quantity: result.draft.quantity,
        unit: result.draft.unit,
        category: result.draft.category,
        expires_on: result.draft.expires_on || '',
        brand: result.draft.brand || '',
        rawName: result.draft.rawName || '',
        code: result.draft.code || code,
      }, runId)
      return
    }

    if (result.status === 'not_found') {
      setView('not_found')
      return
    }

    if (result.status === 'invalid') {
      setManualError(result.message || 'Enter an 8 to 14 digit barcode.')
      setManualCode(code)
      setView('manual')
      return
    }

    setLookupMessage(result.message || 'Barcode lookup is temporarily unavailable.')
    setView('error')
  }, [lookup, minLookupMs, minScanMs, revokePhotoUrl, showVerifiedThenPreview])

  const handlePhotoSelected = useCallback(async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    const runId = (runIdRef.current += 1)
    clearVerifyTimer()
    revokePhotoUrl()

    const nextUrl = typeof URL?.createObjectURL === 'function' ? URL.createObjectURL(file) : ''
    photoUrlRef.current = nextUrl
    setPhotoUrl(nextUrl)
    setScanError('')
    setScanErrorDetail('')
    setLookupMessage('')
    setActiveCode('')
    setScanPhase('reading')
    setView('scanning')

    const startedAt = Date.now()
    try {
      const detector = detectorRef.current || (await loadDetector())
      detectorRef.current = detector
      if (!activeRef.current || runId !== runIdRef.current) return

      const rawValue = await decodeImageFile(file, detector)
      if (!activeRef.current || runId !== runIdRef.current) return

      const code = validateBarcode(rawValue)
      if (!code) {
        const elapsed = Date.now() - startedAt
        if (elapsed < minScanMs) await wait(minScanMs - elapsed)
        if (!activeRef.current || runId !== runIdRef.current) return
        setScanError('No barcode found in that photo. Try a sharper close-up or type the digits.')
        setView('ready')
        return
      }

      await runLookup(code, {
        keepPhoto: true,
        runId,
        elapsedFromStart: Date.now() - startedAt,
      })
    } catch (err) {
      if (!activeRef.current || runId !== runIdRef.current) return
      setScanError('Could not read that photo. Try taking a clearer picture or typing the barcode.')
      setScanErrorDetail(formatErrorDetail(err))
      setView('ready')
    }
  }, [clearVerifyTimer, decodeImageFile, loadDetector, minScanMs, revokePhotoUrl, runLookup])

  const handleManualSubmit = (e) => {
    e.preventDefault()
    const code = validateBarcode(manualCode)
    if (!code) {
      setManualError('Enter an 8 to 14 digit barcode.')
      return
    }
    setManualError('')
    const runId = (runIdRef.current += 1)
    clearVerifyTimer()
    runLookup(code, { keepPhoto: false, runId })
  }

  const handleSaveDraft = async (e) => {
    e.preventDefault()
    if (!draft?.name?.trim()) {
      setSaveError('Give the ingredient a name.')
      return
    }
    setSaving(true)
    setSaveError('')
    try {
      await onAdd({
        name: draft.name.trim(),
        quantity: draft.quantity === '' ? '' : draft.quantity,
        unit: draft.unit || '',
        category: draft.category || 'produce',
        expires_on: draft.expires_on || '',
      })
      handleClose()
    } catch (err) {
      setSaveError(err?.message || 'Could not add this item. Please try again.')
      setSaving(false)
    }
  }

  const handleResetToReady = () => {
    runIdRef.current += 1
    clearVerifyTimer()
    revokePhotoUrl()
    setScanError('')
    setScanErrorDetail('')
    setLookupMessage('')
    setManualError('')
    setActiveCode('')
    setDraft(null)
    setSaveError('')
    setView('ready')
  }

  const handleSkipVerify = () => {
    clearVerifyTimer()
    if (draft) setView('preview')
  }

  const handleSwitchToManualAdd = () => {
    activeRef.current = false
    runIdRef.current += 1
    clearVerifyTimer()
    revokePhotoUrl()
    onClose()
    onManualAdd?.()
  }

  const setDraftField = (key) => (e) => setDraft((prev) => (prev ? { ...prev, [key]: e.target.value } : prev))

  const title =
    view === 'preview'
      ? 'Review item'
      : view === 'verified'
        ? 'Barcode found'
        : view === 'manual'
          ? 'Type barcode'
          : 'Scan barcode'

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Scan barcode"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4"
      style={{ background: 'rgba(43,33,24,0.6)' }}
      onClick={(e) => e.target === e.currentTarget && handleClose()}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-label="Take a photo of a barcode"
        onChange={handlePhotoSelected}
      />

      <div
        className="w-full max-w-md rounded-[14px] p-5 sm:p-6 fade-in max-h-[92vh] overflow-y-auto"
        style={{
          background: 'var(--bg)',
          border: '2.5px solid var(--ink)',
          boxShadow: '0 6px 0 var(--ink)',
        }}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-8 h-8 rounded-[8px] grid place-items-center shrink-0"
              style={{
                background: view === 'verified' ? 'var(--fresh)' : 'var(--saffron)',
                border: '2px solid var(--ink)',
                transition: 'background-color 0.25s cubic-bezier(0.34, 0.80, 0.34, 1)',
              }}
              aria-hidden="true"
            >
              <ScanBarcode
                size={17}
                strokeWidth={2.2}
                style={{ color: view === 'verified' ? 'white' : 'var(--ink)' }}
              />
            </span>
            <h2 className="text-[24px] leading-tight truncate">{title}</h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close scanner"
            className="p-2 -mr-2 -mt-1 rounded-full hover:bg-[var(--bg-sunk)] shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* ── Ready: calm photo-first entry ──────────────────────────────── */}
        {view === 'ready' && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full aspect-[4/3] rounded-[12px] flex flex-col items-center justify-center text-center gap-3 px-6 cursor-pointer transition-colors hover:bg-[var(--bg-sunk)]"
              style={{
                background: 'var(--surface)',
                border: '2px dashed var(--border)',
              }}
            >
              <span
                className="w-14 h-14 rounded-full grid place-items-center"
                style={{
                  background: 'var(--saffron-tint)',
                  border: '2px solid var(--ink)',
                  boxShadow: '0 3px 0 var(--ink)',
                }}
                aria-hidden="true"
              >
                <Camera size={24} strokeWidth={2} style={{ color: 'var(--ink)' }} />
              </span>
              <div className="space-y-1">
                <p className="text-[16px] font-bold" style={{ color: 'var(--ink)' }}>
                  Snap the barcode
                </p>
                <p className="text-sm leading-snug max-w-[260px]" style={{ color: 'var(--ink-muted)' }}>
                  Uses your camera app for sharp focus on cartons, cans, and jars.
                </p>
              </div>
            </button>

            {scanError && (
              <div
                role="alert"
                className="rounded-[10px] border px-3.5 py-2.5 text-sm space-y-1"
                style={{
                  background: 'var(--carrot-tint)',
                  borderColor: 'var(--carrot-soft)',
                  color: 'var(--ink)',
                }}
              >
                <p>{scanError}</p>
                {scanErrorDetail && (
                  <p className="text-[11px] font-mono break-all" style={{ color: 'var(--ink-muted)' }}>
                    {scanErrorDetail}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2.5">
              <Button
                type="button"
                className="w-full"
                onClick={() => fileInputRef.current?.click()}
              >
                <Camera size={16} strokeWidth={2.25} />
                {scanError ? 'Try another photo' : 'Take photo'}
              </Button>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  className="flex-1"
                  onClick={() => { setManualError(''); setView('manual') }}
                >
                  <Keyboard size={16} strokeWidth={2} />
                  Type barcode manually
                </Button>
                <Button type="button" variant="ghost" onClick={handleClose}>
                  Cancel
                </Button>
              </div>
            </div>

            <p className="text-xs text-center pt-1" style={{ color: 'var(--ink-muted)' }}>
              Checking nutrition or allergens?{' '}
              <a
                href="https://check.forages.cv"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold underline underline-offset-2 hover:opacity-80"
                style={{ color: 'var(--brand)' }}
              >
                Forage Check — Scan labels
              </a>
            </p>
          </div>
        )}

        {/* ── Scanning: smooth editorial beam over photo ─────────────────── */}
        {view === 'scanning' && (
          <div className="space-y-4">
            <div
              className="relative w-full aspect-[4/3] rounded-[12px] overflow-hidden"
              style={{
                background: 'var(--surface)',
                border: '2.5px solid var(--ink)',
                boxShadow: '0 4px 0 var(--ink)',
              }}
            >
              {photoUrl ? (
                <img
                  src={photoUrl}
                  alt="Captured barcode"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div
                  className="w-full h-full flex flex-col items-center justify-center gap-2"
                  style={{ background: 'var(--bg-sunk)' }}
                >
                  <ScanBarcode size={34} strokeWidth={1.75} style={{ color: 'var(--ink)' }} aria-hidden="true" />
                  {activeCode && (
                    <span className="font-mono text-sm font-semibold" style={{ color: 'var(--ink)' }}>
                      {activeCode}
                    </span>
                  )}
                </div>
              )}

              {/* Framing brackets */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6" aria-hidden="true">
                <div className="relative w-full max-w-[260px] aspect-[16/9]">
                  <span className="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] rounded-tl-[6px]" style={{ borderColor: 'var(--saffron)' }} />
                  <span className="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] rounded-tr-[6px]" style={{ borderColor: 'var(--saffron)' }} />
                  <span className="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] rounded-bl-[6px]" style={{ borderColor: 'var(--saffron)' }} />
                  <span className="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] rounded-br-[6px]" style={{ borderColor: 'var(--saffron)' }} />
                </div>
              </div>

              {/* Smooth spinach-green scan wash + hairline */}
              <div
                className="pointer-events-none absolute inset-0 overflow-hidden"
                aria-hidden="true"
              >
                <div className="scan-beam absolute inset-x-0 top-0 h-full">
                  <div
                    className="w-full h-[56px] flex flex-col justify-end"
                    style={{
                      background: 'linear-gradient(180deg, rgba(30,107,62,0) 0%, rgba(30,107,62,0.22) 96%, rgba(30,107,62,0) 100%)',
                    }}
                  >
                    <div
                      className="w-full h-[3px]"
                      style={{
                        background: 'var(--fresh)',
                        boxShadow: '0 0 12px rgba(30, 107, 62, 0.5)',
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="text-center space-y-1.5">
              <p role="status" className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
                {scanPhase === 'lookup' ? 'Matching product details…' : 'Reading barcode…'}
              </p>
              <p className="text-xs font-mono" style={{ color: 'var(--ink-muted)' }}>
                {activeCode || 'Checking Open Food Facts'}
              </p>
            </div>

            <div className="flex justify-center">
              <Button type="button" variant="ghost" size="sm" onClick={handleClose}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {/* ── Verified: smooth green Forage confirmation beat ────────────── */}
        {view === 'verified' && draft && (
          <div
            className="rounded-[12px] px-5 py-8 flex flex-col items-center text-center gap-4 fade-in"
            style={{
              background: 'var(--fresh-tint)',
              border: '2.5px solid var(--ink)',
              boxShadow: '0 4px 0 var(--ink)',
            }}
          >
            <div className="relative w-16 h-16 grid place-items-center">
              <span
                className="verify-ring absolute inset-0 rounded-full"
                style={{ border: '3px solid var(--fresh)' }}
                aria-hidden="true"
              />
              <span
                className="verify-badge relative w-16 h-16 rounded-full grid place-items-center"
                style={{
                  background: 'var(--fresh)',
                  border: '2.5px solid var(--ink)',
                  boxShadow: '0 4px 0 var(--ink)',
                }}
              >
                <svg
                  width="30"
                  height="30"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path className="verify-check" d="M5 12.5 9.5 17 19 7" />
                </svg>
              </span>
            </div>

            <div className="verify-text space-y-1.5">
              <p
                className="text-xs font-bold uppercase tracking-wider"
                style={{ color: 'var(--fresh)' }}
              >
                Verified
              </p>
              <p
                className="text-[24px] leading-tight"
                style={{ fontFamily: 'var(--font-display)', color: 'var(--ink)' }}
              >
                {draft.name}
              </p>
              <p className="text-xs font-mono" style={{ color: 'var(--ink-muted)' }}>
                {draft.code}
                {draft.quantity ? ` · ${draft.quantity}${draft.unit ? ` ${draft.unit}` : ''}` : ''}
              </p>
            </div>

            <Button type="button" variant="secondary" size="sm" onClick={handleSkipVerify}>
              Review now
              <ArrowRight size={14} strokeWidth={2.25} />
            </Button>
          </div>
        )}

        {/* ── Manual barcode entry ───────────────────────────────────────── */}
        {view === 'manual' && (
          <form onSubmit={handleManualSubmit} className="space-y-4">
            <div>
              <Label htmlFor="manual-barcode">Barcode digits (EAN or UPC)</Label>
              <Input
                id="manual-barcode"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="e.g. 3017620422003"
                value={manualCode}
                onChange={(e) => {
                  setManualCode(e.target.value)
                  if (manualError) setManualError('')
                }}
                autoFocus
              />
              <p className="text-xs mt-1.5" style={{ color: 'var(--ink-muted)' }}>
                8 to 14 digits, printed under the lines on the package.
              </p>
            </div>

            {manualError && (
              <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>
                {manualError}
              </p>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <Button type="submit" className="flex-1" disabled={!manualCode.trim()}>
                Look up barcode
              </Button>
              <Button type="button" variant="secondary" onClick={handleResetToReady}>
                <Camera size={16} strokeWidth={2} />
                Photo
              </Button>
            </div>
          </form>
        )}

        {/* ── Editable preview before saving ─────────────────────────────── */}
        {view === 'preview' && draft && (
          <form onSubmit={handleSaveDraft} className="space-y-4 fade-in">
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border px-3 py-2 text-xs"
              style={{ background: 'var(--fresh-tint)', borderColor: 'var(--fresh-soft)', color: 'var(--ink)' }}
            >
              <span className="font-mono font-semibold">{draft.code}</span>
              <span className="truncate max-w-[220px]" style={{ color: 'var(--ink-muted)' }}>
                {[draft.brand, draft.rawName && draft.rawName.toLowerCase() !== draft.name.toLowerCase() ? `Label: ${draft.rawName}` : '']
                  .filter(Boolean)
                  .join(' · ') || 'Open Food Facts'}
              </span>
            </div>

            <div>
              <Label htmlFor="scan-name">Ingredient *</Label>
              <Input
                id="scan-name"
                value={draft.name}
                onChange={setDraftField('name')}
                autoFocus
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="scan-qty">Quantity</Label>
                <Input
                  id="scan-qty"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  placeholder="e.g. 500"
                  value={draft.quantity}
                  onChange={setDraftField('quantity')}
                />
              </div>
              <div>
                <Label htmlFor="scan-unit">Unit</Label>
                <Select id="scan-unit" value={draft.unit} onChange={setDraftField('unit')}>
                  {UNITS.map((u) => <option key={u} value={u}>{u || '—'}</option>)}
                  {draft.unit && !UNITS.includes(draft.unit) && <option value={draft.unit}>{draft.unit}</option>}
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="scan-cat">Category</Label>
                <Select id="scan-cat" value={draft.category} onChange={setDraftField('category')}>
                  {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </Select>
              </div>
              <div>
                <Label htmlFor="scan-expiry">Use by (optional)</Label>
                <Input
                  id="scan-expiry"
                  type="date"
                  value={draft.expires_on}
                  onChange={setDraftField('expires_on')}
                />
              </div>
            </div>

            {saveError && (
              <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>
                {saveError}
              </p>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <Button type="submit" loading={saving} className="flex-1">
                <Plus size={16} strokeWidth={2.25} />
                Add to fridge
              </Button>
              <Button type="button" variant="secondary" onClick={handleResetToReady} disabled={saving}>
                <RotateCcw size={15} strokeWidth={2} />
                Scan again
              </Button>
            </div>
          </form>
        )}

        {/* ── Not found / lookup error ───────────────────────────────────── */}
        {(view === 'not_found' || view === 'error') && (
          <div className="space-y-4 py-2 fade-in">
            <p role="status" className="text-[15px] leading-relaxed" style={{ color: 'var(--ink)' }}>
              {view === 'not_found'
                ? <>No match found for barcode <span className="font-mono font-semibold">{activeCode}</span> in Open Food Facts.</>
                : lookupMessage}
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <Button type="button" className="flex-1" onClick={handleSwitchToManualAdd}>
                <Plus size={16} strokeWidth={2.25} />
                Add manually
              </Button>
              <Button type="button" variant="secondary" onClick={handleResetToReady}>
                <RotateCcw size={15} strokeWidth={2} />
                Try again
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
