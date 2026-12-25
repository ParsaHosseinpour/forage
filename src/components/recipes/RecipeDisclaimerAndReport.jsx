import { Flag, Info } from 'lucide-react'

const ALLERGEN_NOTE = 'Diet tags are automatic. Check ingredient labels if you have an allergy.'

const GITHUB_ISSUES_URL = 'https://github.com/ParsaHosseinpour/forage/issues/new'

function buildRecipeReportUrl({ id, title } = {}) {
  const safeId = id ?? 'unknown'
  const safeTitle = (title || 'Untitled recipe').trim()
  const issueTitle = `Recipe issue: #${safeId} ${safeTitle}`
  const pageUrl = id != null ? `https://forages.cv/r/${id}` : 'https://forages.cv'
  const body = [
    `Recipe: #${safeId} — ${safeTitle}`,
    `Link: ${pageUrl}`,
    '',
    'What looks wrong?',
    '- [ ] Wrong quantity or unit',
    '- [ ] Missing ingredient or step',
    '- [ ] Wrong diet or allergen tag',
    '- [ ] Cooking temperature or safety concern',
    '- [ ] Other',
    '',
    'Details:',
  ].join('\n')

  const params = new URLSearchParams({ title: issueTitle, body })
  return `${GITHUB_ISSUES_URL}?${params.toString()}`
}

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

export function ReportProblemLink({ recipe, className = '' }) {
  const href = buildRecipeReportUrl({
    id: recipe?._dbId ?? recipe?.id,
    title: recipe?.title,
  })
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full border transition-colors hover:bg-[var(--bg-sunk)] ${className}`}
      style={{
        borderColor: 'var(--line)',
        color: 'var(--ink-muted)',
        background: 'var(--surface)',
      }}
    >
      <Flag size={13} strokeWidth={1.75} aria-hidden="true" />
      Report a problem
    </a>
  )
}
