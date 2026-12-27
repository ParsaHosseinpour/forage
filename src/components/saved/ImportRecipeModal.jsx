import { useId, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, ExternalLink, Link2, Lock, X } from 'lucide-react'
import Button from '../ui/Button'
import { Input, Label } from '../ui/Input'
import { useDialog } from '../../hooks/useDialog'
import { parseIngredient } from '../../lib/ingredientParser'
import {
  buildUserRecipePayload,
  extractDomain,
  importRecipeFromUrl,
  sanitizeHttpsUrl,
  sanitizeSourceUrl,
} from '../../lib/userRecipes'

const TEXTAREA_CLS = `
  w-full px-3.5 py-2.5 rounded-[10px] border-[1.5px] border-[var(--ink)]
  bg-[var(--surface)] text-[var(--ink)] text-sm leading-relaxed
  placeholder:text-[var(--ink-muted)]
  focus:outline-none focus:ring-[3px] focus:ring-[var(--saffron)]
  transition-shadow duration-100 resize-y
`

function linesToArray(text) {
  return String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

/**
 * Two-step modal for privately clipping a recipe from a web link:
 *   1. Paste URL -> Fetch recipe (`POST /api/import-recipe`)
 *   2. Editable preview (title, servings, time, image, ingredients, steps, source credit)
 *      -> Save to my recipes (`public.user_recipes`, strictly RLS-private)
 */
export default function ImportRecipeModal({
  onClose,
  onSave,
  importRecipe = importRecipeFromUrl,
}) {
  const titleId = useId()
  const urlInputId = useId()
  const recipeTitleId = useId()
  const servingsId = useId()
  const timeId = useId()
  const imageId = useId()
  const ingredientsId = useId()
  const stepsId = useId()

  const dialogRef = useDialog(onClose)

  const [step, setStep] = useState('url') // 'url' | 'preview'
  const [urlInput, setUrlInput] = useState('')
  const [fetching, setFetching] = useState(false)
  const [fetchError, setFetchError] = useState('')

  const [draft, setDraft] = useState(null)
  const [ingredientsText, setIngredientsText] = useState('')
  const [stepsText, setStepsText] = useState('')
  const [imgFailed, setImgFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const ingredientLines = useMemo(() => linesToArray(ingredientsText), [ingredientsText])
  const stepLines = useMemo(() => linesToArray(stepsText), [stepsText])
  const parsedIngredients = useMemo(
    () => ingredientLines.map((line) => parseIngredient(line)).filter((p) => p.name),
    [ingredientLines],
  )

  const safePreviewImage = draft?.imageUrl ? sanitizeHttpsUrl(draft.imageUrl) : null
  const safeCreditUrl = draft?.sourceUrl ? sanitizeSourceUrl(draft.sourceUrl) : ''
  const creditDomain = draft?.sourceDomain || extractDomain(safeCreditUrl)

  const handleFetch = async (e) => {
    e.preventDefault()
    if (fetching) return
    setFetchError('')

    const raw = urlInput.trim()
    if (!raw) {
      setFetchError('Please paste a recipe link.')
      return
    }
    const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
    if (!sanitizeSourceUrl(candidate)) {
      setFetchError('That doesn’t look like a valid URL.')
      return
    }

    setFetching(true)
    try {
      const result = await importRecipe(candidate)
      if (!result?.ok || !result.recipe) {
        setFetchError(result?.message || 'Could not read a recipe from that link.')
        return
      }
      const r = result.recipe
      setDraft({
        title: r.title || '',
        sourceUrl: r.sourceUrl || candidate,
        sourceDomain: r.sourceDomain || extractDomain(r.sourceUrl || candidate),
        imageUrl: r.imageUrl || '',
        servings: r.servings ?? 4,
        prepTime: r.prepTime ?? null,
        cookTime: r.cookTime ?? null,
        totalTime: r.totalTime ?? r.readyInMinutes ?? null,
      })
      setIngredientsText((r.ingredients ?? []).join('\n'))
      setStepsText((r.instructions ?? []).join('\n'))
      setImgFailed(false)
      setSaveError('')
      setStep('preview')
    } finally {
      setFetching(false)
    }
  }

  const handleSave = async (e) => {
    e.preventDefault()
    if (saving || !draft) return
    setSaveError('')

    let payload
    try {
      payload = buildUserRecipePayload({
        ...draft,
        ingredients: ingredientLines,
        instructions: stepLines,
      })
    } catch (err) {
      setSaveError(err?.message || 'Please check the recipe fields and try again.')
      return
    }

    setSaving(true)
    try {
      await onSave(payload)
      onClose()
    } catch (err) {
      setSaveError(err?.message || 'Could not save this recipe. Please try again.')
      setSaving(false)
    }
  }

  const updateDraftField = (key) => (e) => {
    const val = e.target.value
    if (key === 'imageUrl') setImgFailed(false)
    setDraft((prev) => (prev ? { ...prev, [key]: val } : prev))
  }

  const content = (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4"
      style={{ background: 'rgba(43,33,24,0.6)' }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="w-full max-w-lg rounded-[14px] p-5 sm:p-6 fade-in max-h-[92vh] overflow-y-auto"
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
              style={{ background: 'var(--saffron)', border: '1.5px solid var(--ink)', color: 'var(--ink)' }}
              aria-hidden="true"
            >
              <Link2 size={16} strokeWidth={2.2} />
            </span>
            <div className="min-w-0">
              <h2 id={titleId} className="text-xl leading-tight" style={{ fontFamily: 'var(--font-display)' }}>
                {step === 'url' ? 'Import from link' : 'Review imported recipe'}
              </h2>
              <p className="text-xs flex items-center gap-1 mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                <Lock size={11} aria-hidden="true" />
                Private to your account
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close import dialog"
            className="w-8 h-8 rounded-full grid place-items-center border-[1.5px] flex-shrink-0 cursor-pointer hover:bg-[var(--bg-sunk)] transition-colors"
            style={{ background: 'var(--surface)', borderColor: 'var(--ink)', color: 'var(--ink)' }}
          >
            <X size={16} strokeWidth={2.2} />
          </button>
        </div>

        {/* Step 1: Paste URL */}
        {step === 'url' && (
          <form onSubmit={handleFetch} className="space-y-4">
            <div>
              <Label htmlFor={urlInputId}>Recipe URL</Label>
              <Input
                id={urlInputId}
                type="url"
                inputMode="url"
                autoComplete="url"
                placeholder="https://example.com/recipes/lentil-soup"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value)
                  if (fetchError) setFetchError('')
                }}
                autoFocus
                disabled={fetching}
              />
              <p className="text-xs mt-2 leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                Works with sites that publish standard recipe data. Saved privately with credit back to the original site — never shared in the public catalog.
              </p>
            </div>

            {fetchError && (
              <div
                role="alert"
                className="text-sm px-3.5 py-2.5 rounded-[10px] border-[1.5px]"
                style={{ background: 'var(--danger-tint)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
              >
                {fetchError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={fetching}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={fetching}>
                {fetching ? 'Reading recipe…' : <>Fetch recipe <ArrowRight size={14} /></>}
              </Button>
            </div>
          </form>
        )}

        {/* Step 2: Editable preview */}
        {step === 'preview' && draft && (
          <form onSubmit={handleSave} className="space-y-4">
            {/* Private badge + Original source credit */}
            <div
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-[10px] border text-xs"
              style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
            >
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold border"
                style={{ background: 'var(--bg-sunk)', borderColor: 'var(--ink)', color: 'var(--ink)' }}
              >
                <Lock size={11} aria-hidden="true" /> Private
              </span>
              {safeCreditUrl && (
                <a
                  href={safeCreditUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold hover:underline"
                  style={{ color: 'var(--brand)' }}
                >
                  Original recipe on {creditDomain || 'source'} <ExternalLink size={12} aria-hidden="true" />
                </a>
              )}
            </div>

            {/* Optional thumbnail */}
            {safePreviewImage && !imgFailed && (
              <div
                className="rounded-[10px] overflow-hidden border-[1.5px]"
                style={{ height: 150, borderColor: 'var(--ink)', background: 'var(--bg-sunk)' }}
              >
                <img
                  src={safePreviewImage}
                  alt={draft.title || 'Recipe preview'}
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div>
              <Label htmlFor={recipeTitleId}>Title</Label>
              <Input
                id={recipeTitleId}
                type="text"
                maxLength={200}
                value={draft.title}
                onChange={updateDraftField('title')}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor={servingsId}>Servings</Label>
                <Input
                  id={servingsId}
                  type="number"
                  min={1}
                  max={100}
                  value={draft.servings}
                  onChange={updateDraftField('servings')}
                />
              </div>
              <div>
                <Label htmlFor={timeId}>Total time (min)</Label>
                <Input
                  id={timeId}
                  type="number"
                  min={1}
                  max={1440}
                  placeholder="Optional"
                  value={draft.totalTime ?? ''}
                  onChange={updateDraftField('totalTime')}
                />
              </div>
            </div>

            <div>
              <Label htmlFor={imageId}>Image URL (optional, https://)</Label>
              <Input
                id={imageId}
                type="url"
                placeholder="https://..."
                value={draft.imageUrl}
                onChange={updateDraftField('imageUrl')}
              />
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-2 mb-1.5">
                <Label htmlFor={ingredientsId} className="!mb-0">Ingredients (one per line)</Label>
                <span className="text-xs font-medium tabular-nums" style={{ color: 'var(--fresh)' }}>
                  {parsedIngredients.length} parsed
                </span>
              </div>
              <textarea
                id={ingredientsId}
                rows={6}
                className={TEXTAREA_CLS}
                value={ingredientsText}
                onChange={(e) => setIngredientsText(e.target.value)}
                placeholder={'2 cups chickpeas\n1 onion, diced\n2 cloves garlic'}
              />
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-2 mb-1.5">
                <Label htmlFor={stepsId} className="!mb-0">Instructions (one step per line)</Label>
                <span className="text-xs font-medium tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                  {stepLines.length} step{stepLines.length !== 1 ? 's' : ''}
                </span>
              </div>
              <textarea
                id={stepsId}
                rows={6}
                className={TEXTAREA_CLS}
                value={stepsText}
                onChange={(e) => setStepsText(e.target.value)}
                placeholder={'Sauté the onion and garlic until soft.\nAdd chickpeas and simmer for 15 minutes.'}
              />
            </div>

            {saveError && (
              <div
                role="alert"
                className="text-sm px-3.5 py-2.5 rounded-[10px] border-[1.5px]"
                style={{ background: 'var(--danger-tint)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
              >
                {saveError}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setStep('url')
                  setSaveError('')
                }}
                disabled={saving}
              >
                <ArrowLeft size={14} /> Back
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={saving}>
                {saving ? 'Saving…' : 'Save to my recipes'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content
}
