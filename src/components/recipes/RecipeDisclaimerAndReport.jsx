import { useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, Flag, Info, X } from 'lucide-react'
import Button from '../ui/Button'
import { useDialog } from '../../hooks/useDialog'
import { supabase } from '../../lib/supabase'

const ALLERGEN_NOTE = 'Diet tags are automatic. Check ingredient labels if you have an allergy.'

const REPORT_CATEGORIES = [
  { value: 'wrong_quantity', label: 'Wrong quantity or unit' },
  { value: 'missing_ingredient', label: 'Missing ingredient or step' },
  { value: 'wrong_tag', label: 'Wrong diet or allergen tag' },
  { value: 'safety_temp', label: 'Cooking temperature or safety concern' },
  { value: 'other', label: 'Other' },
]

const MAX_DETAILS_LENGTH = 1000

export function AllergenNote({ className = '' }) {
  return (
    <p
      className={`text-xs flex items-start gap-1.5 leading-relaxed ${className}`}
      style={{ color: 'var(--ink-muted)' }}
    >
      <Info size={13} strokeWidth={1.75} className="mt-0.5 flex-shrink-0" aria-hidden="true" />
      <span>{ALLERGEN_NOTE}</span>
    </p>
  )
}

function ReportProblemModal({ recipeId, recipeTitle, onClose }) {
  const titleId = useId()
  const detailsId = useId()
  const dialogRef = useDialog(onClose)

  const [category, setCategory] = useState('')
  const [details, setDetails] = useState('')
  const [honeypot, setHoneypot] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  const numericId = Number(recipeId)
  const hasValidId = Number.isInteger(numericId) && numericId > 0
  const safeTitle = (recipeTitle || 'Untitled recipe').trim()

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (submitting) return
    setError('')

    if (!category) {
      setError('Please choose what looks wrong.')
      return
    }

    // Silent drop for automated spam bots filling the hidden field.
    if (honeypot.trim()) {
      setSent(true)
      return
    }

    if (!hasValidId) {
      setError('Unable to identify this recipe. Please refresh and try again.')
      return
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setError('You appear to be offline. Please reconnect and try again.')
      return
    }

    setSubmitting(true)
    try {
      const { error: rpcError } = await supabase.rpc('submit_recipe_report', {
        p_recipe_id: numericId,
        p_category: category,
        p_details: details.trim(),
      })
      if (rpcError) {
        setError(rpcError.message || 'Could not send report. Please try again.')
        return
      }
      setSent(true)
    } catch (err) {
      if (err?.name === 'AbortError') {
        setError('You appear to be offline. Please reconnect and try again.')
      } else {
        setError('Could not send report. Please try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4"
      style={{ background: 'rgba(43,33,24,0.55)' }}
      onClick={e => e.target === e.currentTarget && onClose()}
    >
      <div
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-[14px] p-5 sm:p-6 fade-in relative"
        style={{
          background: 'var(--bg)',
          color: 'var(--ink)',
          border: '2.5px solid var(--ink)',
          boxShadow: '0 6px 0 var(--ink)',
        }}
      >
        <div className="flex items-start gap-3 mb-2">
          <div className="flex-1 min-w-0">
            <h2 id={titleId} className="text-[26px] leading-tight">
              {sent ? 'Thanks — report sent!' : 'Report a problem'}
            </h2>
            <p className="text-xs mt-1 truncate" style={{ color: 'var(--ink-muted)' }}>
              {hasValidId ? `#${numericId} · ` : ''}{safeTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 -mr-2 -mt-1 rounded-full hover:bg-[var(--bg-sunk)] cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {sent ? (
          <div className="pt-3 space-y-4">
            <div
              className="flex items-start gap-3 rounded-[12px] p-3.5 text-sm leading-relaxed"
              style={{
                background: 'var(--fresh-tint)',
                border: '1.5px solid var(--ink)',
              }}
            >
              <CheckCircle2
                size={18}
                strokeWidth={2}
                className="mt-0.5 flex-shrink-0"
                style={{ color: 'var(--fresh)' }}
                aria-hidden="true"
              />
              <p>
                We’ve saved your note so we can review this recipe. No account needed.
              </p>
            </div>
            <div className="flex justify-end">
              <Button size="sm" onClick={onClose}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="pt-2 space-y-4" noValidate>
            <fieldset className="space-y-2">
              <legend className="text-sm font-bold mb-2">What looks wrong?</legend>
              {REPORT_CATEGORIES.map((option) => {
                const selected = category === option.value
                return (
                  <label
                    key={option.value}
                    className="flex items-center gap-2.5 px-3 py-2.5 rounded-[10px] border cursor-pointer text-sm transition-colors"
                    style={{
                      borderColor: selected ? 'var(--ink)' : 'var(--line)',
                      background: selected ? 'var(--butter)' : 'var(--surface)',
                      fontWeight: selected ? 600 : 500,
                    }}
                  >
                    <input
                      type="radio"
                      name="report-category"
                      value={option.value}
                      checked={selected}
                      onChange={() => {
                        setCategory(option.value)
                        if (error) setError('')
                      }}
                      className="accent-[var(--ink)]"
                    />
                    <span>{option.label}</span>
                  </label>
                )
              })}
            </fieldset>

            <div>
              <div className="flex items-baseline justify-between gap-2 mb-1.5">
                <label htmlFor={detailsId} className="text-sm font-bold">
                  Details <span className="font-normal" style={{ color: 'var(--ink-muted)' }}>(optional)</span>
                </label>
                <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {details.length}/{MAX_DETAILS_LENGTH}
                </span>
              </div>
              <textarea
                id={detailsId}
                rows={3}
                maxLength={MAX_DETAILS_LENGTH}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="For example: step 2 says bake at 350°F but ingredients are missing butter."
                className="w-full rounded-[10px] border px-3 py-2 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-[var(--ink)]"
                style={{
                  borderColor: 'var(--line)',
                  background: 'var(--surface)',
                  color: 'var(--ink)',
                }}
              />
            </div>

            {error && (
              <p
                role="alert"
                className="text-sm font-medium rounded-[10px] px-3 py-2"
                style={{
                  background: 'var(--danger-tint)',
                  color: 'var(--danger)',
                  border: '1px solid var(--danger)',
                }}
              >
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button type="button" size="sm" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" size="sm" loading={submitting}>
                Send report
              </Button>
            </div>

            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: '-9999px',
                width: '1px',
                height: '1px',
                overflow: 'hidden',
              }}
            >
              <label>
                Website
                <input
                  type="text"
                  name="website"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                />
              </label>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  )
}

export function ReportProblemLink({ recipe, className = '' }) {
  const [open, setOpen] = useState(false)
  const recipeId = recipe?._dbId ?? recipe?.id
  const recipeTitle = recipe?.title

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full border transition-colors hover:bg-[var(--bg-sunk)] cursor-pointer ${className}`}
        style={{
          borderColor: 'var(--line)',
          color: 'var(--ink-muted)',
          background: 'var(--surface)',
        }}
      >
        <Flag size={13} strokeWidth={1.75} aria-hidden="true" />
        Report a problem
      </button>
      {open && (
        <ReportProblemModal
          recipeId={recipeId}
          recipeTitle={recipeTitle}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
