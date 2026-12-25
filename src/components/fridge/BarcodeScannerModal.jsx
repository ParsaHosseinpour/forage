import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, Keyboard, Plus, RotateCcw, ScanBarcode, X } from 'lucide-react'
import Button from '../ui/Button'
import { Input, Label, Select } from '../ui/Input'
import { useDialog } from '../../hooks/useDialog'
import { CATEGORIES, UNITS } from '../../lib/fridgeConstants'
import { BARCODE_FORMATS, lookupBarcode, validateBarcode } from '../../lib/barcodeLookup'

const SCAN_INTERVAL_MS = 200
const DUPLICATE_COOLDOWN_MS = 3_000
const MAX_CAPTURE_DIM = 1024
const MAX_CONSECUTIVE_ERRORS = 3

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

/**
 * Draw the current video frame onto a reusable 2D canvas and return ImageData.
 * Passing ImageData directly avoids iOS Safari / mobile Chrome OffscreenCanvas
 * and createImageBitmap quirks with zxing-wasm.
 */
function captureFrame(video, canvas, { cropCenter = false } = {}) {
  const vw = video?.videoWidth || 0
  const vh = video?.videoHeight || 0
  if (vw === 0 || vh === 0) return null

  let sx = 0
  let sy = 0
  let sw = vw
  let sh = vh
  if (cropCenter) {
    sw = Math.round(vw * 0.8)
    sh = Math.round(vh * 0.5)
    sx = Math.round((vw - sw) / 2)
    sy = Math.round((vh - sh) / 2)
  }

  const scale = Math.min(1, MAX_CAPTURE_DIM / Math.max(sw, sh))
  const tw = Math.max(1, Math.round(sw * scale))
  const th = Math.max(1, Math.round(sh * scale))

  if (canvas.width !== tw) canvas.width = tw
  if (canvas.height !== th) canvas.height = th

  const ctx = canvas.getContext?.('2d', { willReadFrequently: true })
  if (!ctx) return null

  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, tw, th)
  return ctx.getImageData(0, 0, tw, th)
}

/**
 * Mobile-first Barcode Scanner dialog for Forage's Fridge page.
 * Lazy-loaded from FridgePage so zero scanner/WASM bytes affect initial loads.
 */
export default function BarcodeScannerModal({
  onClose,
  onAdd,
  onManualAdd,
  loadDetector = defaultLoadDetector,
  lookup = lookupBarcode,
}) {
  const [view, setView] = useState('scanning') // scanning | manual | looking_up | preview | not_found | error
  const [cameraError, setCameraError] = useState('')
  const [cameraReady, setCameraReady] = useState(false)
  const [manualScanning, setManualScanning] = useState(false)
  const [statusMessage, setStatusMessage] = useState('Starting camera…')
  const [manualCode, setManualCode] = useState('')
  const [manualError, setManualError] = useState('')
  const [activeCode, setActiveCode] = useState('')
  const [lookupMessage, setLookupMessage] = useState('')
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const streamRef = useRef(null)
  const rafRef = useRef(null)
  const activeRef = useRef(true)
  const busyRef = useRef(false)
  const decodingRef = useRef(false)
  const decodeErrorsRef = useRef(0)
  const lastScanRef = useRef({ code: '', at: 0 })
  const detectorRef = useRef(null)
  const lastFrameScanAtRef = useRef(0)

  const stopCamera = useCallback(() => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    const stream = streamRef.current
    streamRef.current = null
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop()
        } catch {
          // Ignore track stop errors during teardown.
        }
      }
    }
    const video = videoRef.current
    if (video && video.srcObject) {
      try {
        video.srcObject = null
      } catch {
        // Ignore cleanup errors in non-browser test environments.
      }
    }
  }, [])

  const handleClose = useCallback(() => {
    activeRef.current = false
    stopCamera()
    onClose()
  }, [onClose, stopCamera])

  const dialogRef = useDialog(handleClose)

  useEffect(() => {
    activeRef.current = true
    return () => {
      activeRef.current = false
      stopCamera()
    }
  }, [stopCamera])

  const runLookup = useCallback(async (rawCode) => {
    const code = validateBarcode(rawCode)
    if (!code) {
      setManualError('Enter an 8 to 14 digit barcode.')
      setView('manual')
      return
    }
    stopCamera()
    setCameraReady(false)
    busyRef.current = true
    setActiveCode(code)
    setLookupMessage('')
    setSaveError('')
    setView('looking_up')

    const result = await lookup(code)
    busyRef.current = false
    if (!activeRef.current) return

    if (result.status === 'found' && result.draft) {
      setDraft({
        name: result.draft.name,
        quantity: result.draft.quantity,
        unit: result.draft.unit,
        category: result.draft.category,
        expires_on: result.draft.expires_on || '',
        brand: result.draft.brand || '',
        rawName: result.draft.rawName || '',
        code: result.draft.code || code,
      })
      setView('preview')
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
  }, [lookup, stopCamera])

  const handleDetected = useCallback((rawValue) => {
    if (busyRef.current || !activeRef.current) return
    const code = validateBarcode(rawValue)
    if (!code) return

    const now = Date.now()
    if (lastScanRef.current.code === code && now - lastScanRef.current.at < DUPLICATE_COOLDOWN_MS) {
      return
    }
    lastScanRef.current = { code, at: now }
    runLookup(code)
  }, [runLookup])

  const decodeCurrentFrame = useCallback(async ({ thorough = false } = {}) => {
    const el = videoRef.current
    const detector = detectorRef.current
    if (!el || !detector || el.readyState < 2) return { ok: false, reason: 'not_ready' }

    if (!canvasRef.current && typeof document !== 'undefined') {
      canvasRef.current = document.createElement('canvas')
    }
    const canvas = canvasRef.current

    const passes = thorough ? [false, true] : [false]
    for (const cropCenter of passes) {
      const imageData = canvas ? captureFrame(el, canvas, { cropCenter }) : null
      const target = imageData || el
      const hits = await detector.detect(target)
      if (Array.isArray(hits) && hits.length > 0 && hits[0]?.rawValue) {
        return { ok: true, rawValue: hits[0].rawValue }
      }
    }
    return { ok: true, rawValue: null }
  }, [])

  const handleScanNow = useCallback(async () => {
    if (busyRef.current || !cameraReady || decodingRef.current) return
    setManualScanning(true)
    setStatusMessage('Checking frame…')
    decodingRef.current = true
    try {
      const res = await decodeCurrentFrame({ thorough: true })
      decodeErrorsRef.current = 0
      if (!activeRef.current) return
      if (res.rawValue) {
        handleDetected(res.rawValue)
        return
      }
      setStatusMessage(
        res.reason === 'not_ready'
          ? 'Camera is still warming up — try again in a second.'
          : 'No barcode spotted yet. Move closer, fill the box, and tap Scan now.',
      )
    } catch {
      if (!activeRef.current) return
      setCameraError('The scanner engine could not decode this camera frame. Type the barcode manually instead.')
      setCameraReady(false)
      setStatusMessage('')
      stopCamera()
    } finally {
      decodingRef.current = false
      if (activeRef.current) setManualScanning(false)
    }
  }, [cameraReady, decodeCurrentFrame, handleDetected, stopCamera])

  // Start/stop camera exclusively while view === 'scanning'.
  useEffect(() => {
    if (view !== 'scanning') {
      stopCamera()
      return undefined
    }

    let cancelled = false

    async function start() {
      setCameraError('')
      setCameraReady(false)
      setManualScanning(false)
      decodeErrorsRef.current = 0
      setStatusMessage('Starting camera & scanner…')

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera access isn’t available on this device. Type the barcode instead.')
        setStatusMessage('')
        return
      }

      try {
        const [detector, stream] = await Promise.all([
          detectorRef.current ? Promise.resolve(detectorRef.current) : loadDetector(),
          navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          }),
        ])

        if (cancelled || !activeRef.current) {
          for (const track of stream.getTracks()) track.stop()
          return
        }

        detectorRef.current = detector
        streamRef.current = stream

        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          await video.play?.().catch(() => {})
        }

        if (cancelled || !activeRef.current) {
          stopCamera()
          return
        }

        setCameraReady(true)
        setStatusMessage('Scanning live — or tap Scan now once the barcode is centered.')

        const tick = async (ts) => {
          if (cancelled || !activeRef.current || busyRef.current) return
          if (!decodingRef.current && ts - lastFrameScanAtRef.current >= SCAN_INTERVAL_MS) {
            lastFrameScanAtRef.current = ts
            decodingRef.current = true
            try {
              const res = await decodeCurrentFrame({ thorough: false })
              decodeErrorsRef.current = 0
              if (!cancelled && activeRef.current && res.rawValue) {
                decodingRef.current = false
                handleDetected(res.rawValue)
                return
              }
            } catch {
              decodeErrorsRef.current += 1
              if (!cancelled && activeRef.current && decodeErrorsRef.current >= MAX_CONSECUTIVE_ERRORS) {
                decodingRef.current = false
                setCameraError('Live scanning hit an error on this device. Tap Scan now or type the barcode manually.')
                setCameraReady(false)
                setStatusMessage('')
                stopCamera()
                return
              }
            } finally {
              decodingRef.current = false
            }
          }
          if (!cancelled && activeRef.current && !busyRef.current) {
            rafRef.current = requestAnimationFrame(tick)
          }
        }

        rafRef.current = requestAnimationFrame(tick)
      } catch (err) {
        if (cancelled || !activeRef.current) return
        stopCamera()
        setCameraReady(false)
        const name = err?.name || ''
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError('Camera access was blocked. Allow camera access or type the barcode below.')
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError('No camera was found on this device. Type the barcode instead.')
        } else {
          setCameraError('Could not start the camera scanner. Try typing the barcode manually.')
        }
        setStatusMessage('')
      }
    }

    start()

    return () => {
      cancelled = true
      stopCamera()
    }
  }, [decodeCurrentFrame, handleDetected, loadDetector, stopCamera, view])

  const handleManualSubmit = (e) => {
    e.preventDefault()
    const code = validateBarcode(manualCode)
    if (!code) {
      setManualError('Enter an 8 to 14 digit barcode.')
      return
    }
    setManualError('')
    runLookup(code)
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

  const handleRetryScan = () => {
    setCameraError('')
    setLookupMessage('')
    setManualError('')
    setDraft(null)
    setSaveError('')
    lastScanRef.current = { code: '', at: 0 }
    setView('scanning')
  }

  const handleSwitchToManualAdd = () => {
    activeRef.current = false
    stopCamera()
    onClose()
    onManualAdd?.()
  }

  const setDraftField = (key) => (e) => setDraft((prev) => (prev ? { ...prev, [key]: e.target.value } : prev))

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
              style={{ background: 'var(--saffron)', border: '2px solid var(--ink)' }}
              aria-hidden="true"
            >
              <ScanBarcode size={17} strokeWidth={2.2} style={{ color: 'var(--ink)' }} />
            </span>
            <h2 className="text-[24px] leading-tight truncate">
              {view === 'preview' ? 'Review item' : view === 'manual' ? 'Type barcode' : 'Scan barcode'}
            </h2>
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

        {/* ── Viewfinder ─────────────────────────────────────────────────── */}
        {view === 'scanning' && (
          <div className="space-y-4">
            <div
              className="relative w-full aspect-[4/3] rounded-[12px] overflow-hidden"
              style={{ background: '#1B1612', border: '2px solid var(--ink)' }}
            >
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="w-full h-full object-cover"
                aria-label="Camera viewfinder"
              />
              {!cameraError && (
                <>
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-8" aria-hidden="true">
                    <div className="relative w-full max-w-[260px] aspect-[16/9]">
                      <span className="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] rounded-tl-[6px]" style={{ borderColor: 'var(--saffron)' }} />
                      <span className="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] rounded-tr-[6px]" style={{ borderColor: 'var(--saffron)' }} />
                      <span className="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] rounded-bl-[6px]" style={{ borderColor: 'var(--saffron)' }} />
                      <span className="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] rounded-br-[6px]" style={{ borderColor: 'var(--saffron)' }} />
                    </div>
                  </div>
                  {cameraReady && (
                    <div
                      className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
                      style={{ background: 'rgba(43,33,24,0.8)', color: '#FAFAF7' }}
                    >
                      <span
                        className="w-2 h-2 rounded-full animate-pulse"
                        style={{ background: '#4ADE80' }}
                        aria-hidden="true"
                      />
                      Scanning live
                    </div>
                  )}
                </>
              )}
              {cameraError && (
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 gap-2"
                  style={{ background: 'var(--bg-sunk)', color: 'var(--ink)' }}
                >
                  <Camera size={24} style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />
                  <p role="alert" className="text-sm leading-relaxed">{cameraError}</p>
                </div>
              )}
            </div>

            {statusMessage && !cameraError && (
              <p role="status" className="text-sm text-center leading-snug" style={{ color: 'var(--ink-muted)' }}>
                {statusMessage}
              </p>
            )}

            <div className="space-y-2.5">
              {!cameraError && (
                <Button
                  type="button"
                  className="w-full"
                  loading={manualScanning}
                  disabled={!cameraReady}
                  onClick={handleScanNow}
                >
                  <ScanBarcode size={16} strokeWidth={2.25} />
                  {cameraReady ? 'Scan now' : 'Loading scanner…'}
                </Button>
              )}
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
              <Button type="button" variant="secondary" onClick={handleRetryScan}>
                <Camera size={16} strokeWidth={2} />
                Camera
              </Button>
            </div>
          </form>
        )}

        {/* ── Loading lookup ─────────────────────────────────────────────── */}
        {view === 'looking_up' && (
          <div className="py-8 flex flex-col items-center text-center gap-3">
            <span className="spinner" aria-hidden="true" style={{ width: 22, height: 22, borderColor: 'var(--border)', borderTopColor: 'var(--ink)' }} />
            <p role="status" className="text-[15px]" style={{ color: 'var(--ink)' }}>
              Looking up <span className="font-mono font-semibold">{activeCode}</span>…
            </p>
            <Button type="button" variant="ghost" size="sm" onClick={handleClose}>
              Cancel
            </Button>
          </div>
        )}

        {/* ── Editable preview before saving ─────────────────────────────── */}
        {view === 'preview' && draft && (
          <form onSubmit={handleSaveDraft} className="space-y-4">
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border px-3 py-2 text-xs"
              style={{ background: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--ink-muted)' }}
            >
              <span className="font-mono">{draft.code}</span>
              <span className="truncate max-w-[220px]">
                {[draft.brand, draft.rawName && draft.rawName.toLowerCase() !== draft.name.toLowerCase() ? `Label: ${draft.rawName}` : '']
                  .filter(Boolean)
                  .join(' · ')}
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
              <Button type="button" variant="secondary" onClick={handleRetryScan} disabled={saving}>
                <RotateCcw size={15} strokeWidth={2} />
                Scan again
              </Button>
            </div>
          </form>
        )}

        {/* ── Not found / lookup error ───────────────────────────────────── */}
        {(view === 'not_found' || view === 'error') && (
          <div className="space-y-4 py-2">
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
              <Button type="button" variant="secondary" onClick={handleRetryScan}>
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
