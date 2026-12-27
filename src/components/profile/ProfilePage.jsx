import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Cookie,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  LogOut,
  MessageSquare,
  Shield,
  Sparkles,
  Store,
  TriangleAlert,
} from 'lucide-react'
import Button from '../ui/Button'
import { Input, Label } from '../ui/Input'
import { useToast } from '../ui/toastContext'
import {
  updateUserMeta, updatePassword, deleteMyAccount,
} from '../../lib/supabase'
import { DIETS, SERVING_CHOICES, getPrefs, shownName } from '../../lib/preferences'
import PageHeader from '../layout/PageHeader'
import { useInstallPrompt } from '../../hooks/useInstallPrompt'
import { signOutWithGuard } from '../../lib/signOut'
import { useCookieConsent } from '../ui/cookieConsentContext'
import { useStoreRegion } from '../../hooks/useStoreRegion'
import { REGIONS, copyToClipboard } from '../../lib/shoppingLinks'

const MCP_ENDPOINT = 'https://forages.cv/api/mcp'
const FORAGE_CHECK_URL = 'https://check.forages.cv'
const MCP_EXAMPLE_PROMPTS = [
  'Read this grocery receipt photo and add the items with likely expiry dates to my Forage fridge.',
  'What can I cook in under 30 minutes using what’s expiring soon in my Forage fridge?',
]

const FEEDBACK_URL = 'https://github.com/ParsaHosseinpour/forage/issues/new?title=Feedback%3A%20'

function Group({ id, title, tone = 'default', children }) {
  const headingId = `${id}-heading`
  const danger = tone === 'danger'
  return (
    <section aria-labelledby={headingId}>
      <h2
        id={headingId}
        className="font-sans text-[11px] font-bold uppercase tracking-[0.09em] px-1 mb-2.5"
        style={{ color: danger ? 'var(--danger)' : 'var(--ink-muted)', fontFamily: 'var(--font-body)' }}
      >
        {title}
      </h2>
      {children}
    </section>
  )
}

function Card({ tone = 'default', className = '', children }) {
  const danger = tone === 'danger'
  return (
    <div
      className={`rounded-[16px] border overflow-hidden ${className}`}
      style={{
        background: 'var(--surface)',
        borderColor: danger ? 'var(--danger-soft)' : 'var(--border)',
      }}
    >
      {children}
    </div>
  )
}

function IconBadge({ icon: Icon, tone = 'neutral' }) {
  const palette = {
    neutral: { bg: 'var(--bg-sunk)', color: 'var(--ink)' },
    brand: { bg: 'var(--brand-tint)', color: 'var(--brand)' },
    saffron: { bg: 'var(--saffron-tint)', color: 'var(--saffron-ink)' },
    danger: { bg: 'var(--danger-tint)', color: 'var(--danger)' },
  }[tone]

  return (
    <span
      className="shrink-0 grid place-items-center w-9 h-9 rounded-[10px]"
      style={{ background: palette.bg, color: palette.color }}
      aria-hidden="true"
    >
      <Icon size={18} strokeWidth={1.85} />
    </span>
  )
}

function Choice({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="px-3.5 py-2 rounded-[9px] text-sm border cursor-pointer transition-colors duration-150 whitespace-nowrap"
      style={{
        background: active ? 'var(--brand)' : 'var(--surface)',
        color: active ? '#fff' : 'var(--ink)',
        borderColor: active ? 'var(--brand)' : 'var(--border)',
        fontWeight: active ? 600 : 500,
      }}
    >
      {children}
    </button>
  )
}

function Message({ kind, children }) {
  const ok = kind === 'ok'
  return (
    <p
      role={ok ? 'status' : 'alert'}
      className="text-sm rounded-[10px] px-4 py-3"
      style={{
        color: ok ? 'var(--fresh)' : 'var(--danger)',
        background: ok ? 'var(--fresh-tint)' : 'var(--danger-tint)',
      }}
    >
      {children}
    </p>
  )
}

function getAuthProviders(user) {
  const set = new Set()
  if (Array.isArray(user?.app_metadata?.providers)) {
    user.app_metadata.providers.forEach((p) => { if (p) set.add(p) })
  }
  if (user?.app_metadata?.provider) set.add(user.app_metadata.provider)
  if (Array.isArray(user?.identities)) {
    user.identities.forEach((i) => { if (i?.provider) set.add(i.provider) })
  }
  return set
}

const rowClass =
  'w-full flex items-center gap-3.5 px-5 py-3.5 text-left transition-colors duration-150 hover:bg-[var(--bg)] cursor-pointer'

export default function ProfilePage({ user }) {
  const install = useInstallPrompt()
  const toast = useToast()
  const { openSettings } = useCookieConsent()
  const [storeRegion, setStoreRegion] = useStoreRegion()
  const saved = getPrefs(user)

  const displayName = shownName(user)
  const avatarInitial = (displayName || user?.email || 'F').trim().charAt(0).toUpperCase()
  const providers = getAuthProviders(user)
  const isGoogleOnly = providers.has('google') && !providers.has('email')

  // IDs for aria-describedby / aria-controls
  const mcpPanelId = useId()
  const pwPanelId = useId()
  const feedbackDescId = useId()
  const forageCheckDescId = useId()
  const cookiesDescId = useId()
  const privacyDescId = useId()
  const signOutDescId = useId()

  // ── Profile + recipe defaults ──────────────────────────────────────────
  const [name, setName] = useState(saved.displayName)
  const [servings, setServings] = useState(saved.defaultServings)
  const [diet, setDiet] = useState(saved.defaultDiet)
  const [savingPrefs, setSavingPrefs] = useState(false)
  const [prefsError, setPrefsError] = useState('')

  const prefsDirty =
    name.trim() !== saved.displayName ||
    servings !== saved.defaultServings ||
    diet !== saved.defaultDiet

  function handleDiscardPrefs() {
    setName(saved.displayName)
    setServings(saved.defaultServings)
    setDiet(saved.defaultDiet)
    setPrefsError('')
  }

  async function handleSavePrefs(e) {
    e.preventDefault()
    setSavingPrefs(true)
    setPrefsError('')
    const { error } = await updateUserMeta({
      display_name: name.trim(),
      default_servings: servings,
      default_diet: diet,
    })
    setSavingPrefs(false)
    if (error) { setPrefsError(error.message); return }
    toast({ type: 'success', message: 'Preferences saved.', duration: 3000 })
  }

  // ── Password (collapsible) ─────────────────────────────────────────────
  const [pwOpen, setPwOpen] = useState(false)
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [pwLoading, setPwLoading] = useState(false)
  const [pwError, setPwError] = useState('')

  async function handleChangePassword(e) {
    e.preventDefault()
    setPwError('')
    if (pw.length < 6) { setPwError('Use at least 6 characters.'); return }
    if (pw !== pw2) { setPwError('The two passwords do not match.'); return }
    setPwLoading(true)
    const { error } = await updatePassword(pw)
    setPwLoading(false)
    if (error) { setPwError(error.message); return }
    setPw('')
    setPw2('')
    setPwOpen(false)
    toast({ type: 'success', message: 'Password updated.', duration: 3000 })
  }

  // ── Delete account ─────────────────────────────────────────────────────
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  const emailMatches = typed.trim().toLowerCase() === (user.email ?? '').toLowerCase()

  async function handleDelete() {
    setDeleting(true)
    setDeleteError('')
    const { error } = await deleteMyAccount()
    if (error) {
      setDeleting(false)
      console.error('Delete account failed:', error)
      // PGRST202 = the delete_my_account() SQL function has not been installed
      setDeleteError(
        error.code === 'PGRST202'
          ? 'Account deletion is not set up on this server yet.'
          : 'We could not delete your account. Please try again.'
      )
    }
    // On success the auth listener signs the user out and the app returns to
    // the sign-in screen, so there is nothing more to do here.
  }

  // ── MCP endpoint & prompt copy ─────────────────────────────────────────
  const [mcpDetailsOpen, setMcpDetailsOpen] = useState(false)
  const [copiedKey, setCopiedKey] = useState('')
  const copyTimerRef = useRef(null)

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
  }, [])

  async function handleCopy(key, value) {
    const ok = await copyToClipboard(value)
    if (!ok) {
      toast({ type: 'error', message: 'Could not copy. Please select and copy it manually.', duration: 3500 })
      return
    }
    setCopiedKey(key)
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => setCopiedKey(''), 2000)
  }

  function handleRegionChange(regionCode) {
    if (regionCode === storeRegion) return
    setStoreRegion(regionCode)
    const label = REGIONS[regionCode]?.label ?? regionCode
    toast({ type: 'success', message: `Shopping links set to ${label}.`, duration: 2500 })
  }

  const showInstallBanner = install.state === 'available' || (install.isIos && install.state !== 'installed')

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-5 pt-6 sm:pt-8 pb-16">
      <PageHeader
        width="max-w-2xl"
        title="Profile"
        art="Onion"
        subtitle="Your kitchen defaults, connected apps, and account."
      />

      <div className="space-y-7">
        {/* Account identity anchor + actionable install banner */}
        <div className="space-y-3">
          <Card className="px-5 py-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div
                className="shrink-0 grid place-items-center w-12 h-12 rounded-full text-xl select-none"
                style={{
                  fontFamily: 'var(--font-display)',
                  background: 'var(--saffron-tint)',
                  color: 'var(--ink)',
                  border: '2px solid var(--ink)',
                }}
                aria-hidden="true"
              >
                {avatarInitial}
              </div>

              <div className="min-w-0 flex-1">
                <p className="font-bold text-[17px] leading-tight truncate" style={{ color: 'var(--ink)' }}>
                  {displayName}
                </p>
                <p className="text-sm truncate mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                  {user.email}
                </p>
              </div>

              <div className="shrink-0 flex flex-col items-end gap-1.5">
                {install.state === 'installed' && (
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
                    style={{ background: 'var(--fresh-tint)', color: 'var(--fresh)' }}
                  >
                    <Check size={12} strokeWidth={2.5} aria-hidden="true" />
                    Installed
                  </span>
                )}
                {providers.has('google') && (
                  <span
                    className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold"
                    style={{ background: 'var(--bg-sunk)', color: 'var(--ink-muted)' }}
                  >
                    Google
                  </span>
                )}
              </div>
            </div>
          </Card>

          {showInstallBanner && (
            <div
              className="rounded-[16px] border px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3.5"
              style={{
                background: 'var(--saffron-tint)',
                borderColor: 'var(--saffron)',
              }}
            >
              <div className="flex items-start gap-3 flex-1 min-w-0">
                <IconBadge icon={Download} tone="saffron" />
                <div className="min-w-0">
                  <p className="font-bold text-[15px] leading-snug" style={{ color: 'var(--ink)' }}>
                    Install Forage
                  </p>
                  <p className="text-sm mt-0.5 leading-snug" style={{ color: 'var(--saffron-ink)' }}>
                    {install.state === 'available'
                      ? 'Add Forage to your home screen for instant, offline-ready access.'
                      : 'In Safari, tap Share then Add to Home Screen.'}
                  </p>
                </div>
              </div>
              {install.state === 'available' && (
                <Button size="sm" onClick={install.install} className="shrink-0 self-start sm:self-center">
                  Install Forage
                </Button>
              )}
            </div>
          )}
        </div>

        {/* 1. KITCHEN — daily defaults */}
        <Group id="kitchen" title="Kitchen">
          <Card>
            <form onSubmit={handleSavePrefs} className="p-5 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-[19px]">Preferences</h3>
                  <p className="text-sm mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                    Your name and default filters when browsing recipes.
                  </p>
                </div>
                {prefsDirty && (
                  <span
                    className="shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                    style={{ background: 'var(--carrot-tint)', color: 'var(--carrot)' }}
                  >
                    Unsaved
                  </span>
                )}
              </div>

              <div>
                <Label htmlFor="display-name">Display name</Label>
                <Input
                  id="display-name"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="What should we call you?"
                  maxLength={40}
                  autoComplete="nickname"
                />
              </div>

              <div>
                <p className="text-sm font-semibold mb-2">Default servings</p>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Default servings">
                  {SERVING_CHOICES.map(c => (
                    <Choice key={String(c.value)} active={servings === c.value} onClick={() => setServings(c.value)}>
                      {c.label}
                    </Choice>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-sm font-semibold mb-2">Default diet</p>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Default diet">
                  {DIETS.map(d => (
                    <Choice key={d.value} active={diet === d.value} onClick={() => setDiet(d.value)}>
                      {d.value === '' ? 'No default' : d.label}
                    </Choice>
                  ))}
                </div>
              </div>

              {prefsError && <Message kind="error">{prefsError}</Message>}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <Button type="submit" loading={savingPrefs} disabled={!prefsDirty}>
                  Save preferences
                </Button>
                {prefsDirty && !savingPrefs && (
                  <Button type="button" variant="ghost" size="sm" onClick={handleDiscardPrefs}>
                    Reset
                  </Button>
                )}
              </div>
            </form>

            <div
              className="px-5 py-4 border-t space-y-3"
              style={{ borderColor: 'var(--border)', background: 'rgba(239, 237, 228, 0.35)' }}
            >
              <div className="flex items-start gap-3">
                <IconBadge icon={Store} tone="neutral" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <h3 className="text-[16px]" style={{ fontFamily: 'var(--font-body)', fontWeight: 700 }}>
                      Shopping links
                    </h3>
                    <span className="text-xs font-medium" style={{ color: 'var(--ink-muted)' }}>
                      Saves automatically
                    </span>
                  </div>
                  <p className="text-sm mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                    Store region for Instacart &amp; Amazon links.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 sm:pl-12" role="group" aria-label="Store region">
                {Object.values(REGIONS).map((r) => (
                  <Choice
                    key={r.code}
                    active={storeRegion === r.code}
                    onClick={() => handleRegionChange(r.code)}
                  >
                    {r.label} ({r.shortLabel})
                  </Choice>
                ))}
              </div>
            </div>
          </Card>
        </Group>

        {/* 2. AI & INTEGRATIONS */}
        <Group id="integrations" title="AI & integrations">
          <Card>
            <div className="p-5 space-y-4">
              <div className="flex items-start gap-3">
                <IconBadge icon={Sparkles} tone="brand" />
                <div className="min-w-0">
                  <h3 className="text-[19px]">Connect AI Agent (MCP)</h3>
                  <p className="text-sm mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                    Link Claude, ChatGPT, or any MCP app to your private fridge, recipes, and shopping list.
                  </p>
                </div>
              </div>

              <div>
                <Label htmlFor="mcp-endpoint">Endpoint URL</Label>
                <div className="flex items-center gap-2">
                  <input
                    id="mcp-endpoint"
                    type="text"
                    readOnly
                    value={MCP_ENDPOINT}
                    onFocus={(e) => e.target.select()}
                    className="flex-1 min-w-0 px-2.5 sm:px-3.5 py-2.5 rounded-[10px] border text-[12px] sm:text-sm font-mono select-all"
                    style={{
                      background: 'var(--bg)',
                      borderColor: 'var(--border)',
                      color: 'var(--ink)',
                    }}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => handleCopy('mcp-url', MCP_ENDPOINT)}
                    className="shrink-0 h-[40px] sm:h-[42px] px-3 sm:px-4 gap-1.5"
                  >
                    {copiedKey === 'mcp-url'
                      ? <Check size={15} strokeWidth={2.25} />
                      : <Copy size={15} strokeWidth={1.85} />}
                    <span>{copiedKey === 'mcp-url' ? 'Copied' : 'Copy'}</span>
                  </Button>
                </div>
              </div>
            </div>

            <div className="border-t" style={{ borderColor: 'var(--border)' }}>
              <button
                type="button"
                aria-expanded={mcpDetailsOpen}
                aria-controls={mcpPanelId}
                onClick={() => setMcpDetailsOpen((open) => !open)}
                className="w-full flex items-center justify-between gap-3 px-5 py-3 text-sm font-semibold transition-colors duration-150 hover:bg-[var(--bg)] cursor-pointer"
                style={{ color: 'var(--ink)' }}
              >
                <span>Example prompts &amp; security</span>
                <ChevronDown
                  size={17}
                  strokeWidth={2}
                  className="shrink-0 transition-transform duration-150"
                  style={{
                    color: 'var(--ink-muted)',
                    transform: mcpDetailsOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                  }}
                  aria-hidden="true"
                />
              </button>

              {mcpDetailsOpen && (
                <div id={mcpPanelId} className="px-5 pb-5 pt-1 space-y-3 fade-in">
                  <ul className="space-y-2">
                    {MCP_EXAMPLE_PROMPTS.map((prompt, index) => {
                      const promptKey = `mcp-prompt-${index}`
                      const copied = copiedKey === promptKey
                      return (
                        <li
                          key={prompt}
                          className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-3 rounded-[10px] border px-3.5 py-2.5 text-sm leading-relaxed"
                          style={{
                            background: 'var(--bg)',
                            borderColor: 'var(--border)',
                            color: 'var(--ink)',
                          }}
                        >
                          <span className="flex-1 min-w-0">&ldquo;{prompt}&rdquo;</span>
                          <button
                            type="button"
                            onClick={() => handleCopy(promptKey, prompt)}
                            aria-label={copied ? 'Prompt copied' : `Copy prompt ${index + 1}`}
                            className="shrink-0 self-end sm:self-start inline-flex items-center gap-1 rounded-[8px] px-2 py-1 text-xs font-semibold cursor-pointer transition-colors hover:bg-[var(--bg-sunk)]"
                            style={{ color: copied ? 'var(--fresh)' : 'var(--ink-muted)' }}
                          >
                            {copied ? <Check size={13} strokeWidth={2.25} /> : <Copy size={13} strokeWidth={1.85} />}
                            {copied ? 'Copied' : 'Copy'}
                          </button>
                        </li>
                      )
                    })}
                  </ul>

                  <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                    Authenticated per request with Supabase Auth / OAuth 2.1 and enforced by Row Level Security, so your agent can only access your own kitchen.
                  </p>
                </div>
              )}
            </div>
          </Card>
        </Group>

        {/* 3. APP & SUPPORT — calm divided settings list */}
        <Group id="app-support" title="App & support">
          <Card>
            <div className="divide-y divide-[var(--border)]">
              <a
                href={FORAGE_CHECK_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Forage Check — Scan labels"
                aria-describedby={forageCheckDescId}
                className={rowClass}
              >
                <span
                  className="shrink-0 w-9 h-9 rounded-[10px] overflow-hidden block"
                  style={{ background: '#FFD23F', boxShadow: '0 0 0 1px rgba(43, 33, 24, 0.14)' }}
                  aria-hidden="true"
                >
                  <img
                    src="/icons/forage-check.svg"
                    alt=""
                    width={36}
                    height={36}
                    className="w-full h-full block"
                  />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[15px] leading-snug" style={{ color: 'var(--ink)' }}>
                    Forage Check — Scan labels
                  </p>
                  <p id={forageCheckDescId} className="text-xs mt-0.5 leading-snug" style={{ color: 'var(--ink-muted)' }}>
                    Companion app sharing your Forage account &amp; fridge
                  </p>
                </div>
                <ExternalLink size={16} strokeWidth={1.85} className="shrink-0" style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />
              </a>

              <a
                href={FEEDBACK_URL}
                target="_blank"
                rel="noreferrer"
                aria-label="Feedback & bugs"
                aria-describedby={feedbackDescId}
                className={rowClass}
              >
                <IconBadge icon={MessageSquare} tone="neutral" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[15px] leading-snug" style={{ color: 'var(--ink)' }}>
                    Feedback &amp; bugs
                  </p>
                  <p id={feedbackDescId} className="text-xs mt-0.5 leading-snug" style={{ color: 'var(--ink-muted)' }}>
                    Report an issue or idea on GitHub
                  </p>
                </div>
                <ExternalLink size={16} strokeWidth={1.85} className="shrink-0" style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />
              </a>

              <button
                type="button"
                onClick={openSettings}
                aria-label="Cookie settings"
                aria-describedby={cookiesDescId}
                className={rowClass}
              >
                <IconBadge icon={Cookie} tone="neutral" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[15px] leading-snug" style={{ color: 'var(--ink)' }}>
                    Cookie settings
                  </p>
                  <p id={cookiesDescId} className="text-xs mt-0.5 leading-snug" style={{ color: 'var(--ink-muted)' }}>
                    Offline storage &amp; font choices
                  </p>
                </div>
                <ChevronRight size={17} strokeWidth={1.85} className="shrink-0" style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />
              </button>

              <Link
                to="/privacy"
                aria-label="Privacy policy"
                aria-describedby={privacyDescId}
                className={rowClass}
              >
                <IconBadge icon={Shield} tone="neutral" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[15px] leading-snug" style={{ color: 'var(--ink)' }}>
                    Privacy policy
                  </p>
                  <p id={privacyDescId} className="text-xs mt-0.5 leading-snug" style={{ color: 'var(--ink-muted)' }}>
                    How your data is stored &amp; deleted
                  </p>
                </div>
                <ChevronRight size={17} strokeWidth={1.85} className="shrink-0" style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />
              </Link>
            </div>
          </Card>
        </Group>

        {/* 4. ACCOUNT — security & session */}
        <Group id="account" title="Account">
          <Card>
            <div className="divide-y divide-[var(--border)]">
              <div>
                <button
                  type="button"
                  aria-expanded={pwOpen}
                  aria-controls={pwPanelId}
                  onClick={() => { setPwOpen((open) => !open); setPwError('') }}
                  className={rowClass}
                >
                  <IconBadge icon={KeyRound} tone="neutral" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-[15px] leading-snug" style={{ color: 'var(--ink)' }}>
                      Password
                    </p>
                    <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--ink-muted)' }}>
                      {isGoogleOnly
                        ? 'Signed in with Google · optionally add a password'
                        : 'Update your sign-in password'}
                    </p>
                  </div>
                  <ChevronDown
                    size={17}
                    strokeWidth={1.85}
                    className="shrink-0 transition-transform duration-150"
                    style={{
                      color: 'var(--ink-muted)',
                      transform: pwOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                    }}
                    aria-hidden="true"
                  />
                </button>

                {pwOpen && (
                  <form
                    id={pwPanelId}
                    onSubmit={handleChangePassword}
                    className="px-5 pb-5 pt-2 space-y-4 fade-in"
                    style={{ background: 'rgba(239, 237, 228, 0.25)' }}
                  >
                    <div>
                      <Label htmlFor="new-password">New password</Label>
                      <Input
                        id="new-password"
                        type="password"
                        value={pw}
                        onChange={e => setPw(e.target.value)}
                        autoComplete="new-password"
                        minLength={6}
                      />
                    </div>
                    <div>
                      <Label htmlFor="confirm-password">Confirm new password</Label>
                      <Input
                        id="confirm-password"
                        type="password"
                        value={pw2}
                        onChange={e => setPw2(e.target.value)}
                        autoComplete="new-password"
                        minLength={6}
                      />
                    </div>
                    {pwError && <Message kind="error">{pwError}</Message>}
                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="submit" variant="secondary" size="sm" loading={pwLoading} disabled={!pw || !pw2}>
                        Update password
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={pwLoading}
                        onClick={() => { setPwOpen(false); setPw(''); setPw2(''); setPwError('') }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                )}
              </div>

              <button
                type="button"
                aria-label="Sign out"
                aria-describedby={signOutDescId}
                onClick={() => signOutWithGuard(user.id)}
                className={rowClass}
              >
                <IconBadge icon={LogOut} tone="neutral" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[15px] leading-snug" style={{ color: 'var(--ink)' }}>
                    Sign out
                  </p>
                  <p id={signOutDescId} className="text-xs mt-0.5 truncate" style={{ color: 'var(--ink-muted)' }}>
                    End your session on this device
                  </p>
                </div>
                <ChevronRight size={17} strokeWidth={1.85} className="shrink-0" style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />
              </button>
            </div>
          </Card>
        </Group>

        {/* 5. DANGER ZONE */}
        <Group id="danger-zone" title="Danger zone" tone="danger">
          <Card tone="danger" className="p-5 space-y-3">
            <div className="flex items-start gap-3">
              <IconBadge icon={TriangleAlert} tone="danger" />
              <div className="min-w-0 flex-1">
                <h3 className="text-[18px]" style={{ color: 'var(--danger)' }}>
                  Delete account
                </h3>
                <p className="text-sm mt-1 leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                  Immediately removes your fridge, saved recipes, meal plan, shopping list, and cook history. Encrypted provider backups may linger briefly — see the{' '}
                  <Link to="/privacy" className="underline underline-offset-2 font-medium" style={{ color: 'var(--ink)' }}>
                    Privacy policy
                  </Link>.
                </p>
              </div>
            </div>

            <div className="sm:pl-12">
              {!confirmOpen ? (
                <Button variant="danger" className="!border-[var(--danger-soft)]" size="sm" onClick={() => setConfirmOpen(true)}>
                  <TriangleAlert size={15} strokeWidth={1.85} />
                  Delete my account…
                </Button>
              ) : (
                  <div className="mt-4 space-y-3.5 fade-in">
                    <div>
                      <Label htmlFor="confirm-email">
                        Type <span style={{ color: 'var(--danger)' }}>{user.email}</span> to confirm
                      </Label>
                      <Input
                        id="confirm-email"
                        value={typed}
                        onChange={e => setTyped(e.target.value)}
                        autoComplete="off"
                        autoFocus
                      />
                    </div>

                    {deleteError && <Message kind="error">{deleteError}</Message>}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleDelete}
                        disabled={!emailMatches || deleting}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full text-sm font-bold text-white cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                        style={{ background: 'var(--danger)' }}
                      >
                        {deleting ? <span className="spinner" /> : 'Permanently delete account'}
                      </button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={deleting}
                        onClick={() => { setConfirmOpen(false); setTyped(''); setDeleteError('') }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
            </div>
          </Card>
        </Group>

        <p className="text-xs text-center pt-1" style={{ color: 'var(--ink-muted)' }}>
          Barcode data via{' '}
          <a
            href="https://world.openfoodfacts.org/"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2 hover:opacity-80"
            style={{ color: 'var(--ink)' }}
          >
            Open Food Facts
          </a>{' '}
          (
          <a
            href="https://opendatacommons.org/licenses/odbl/"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2 hover:opacity-80"
            style={{ color: 'var(--ink)' }}
          >
            ODbL
          </a>
          ) · Meal icons via{' '}
          <a
            href="https://openmoji.org/"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2 hover:opacity-80"
            style={{ color: 'var(--ink)' }}
          >
            OpenMoji
          </a>{' '}
          (
          <a
            href="https://creativecommons.org/licenses/by-sa/4.0/"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2 hover:opacity-80"
            style={{ color: 'var(--ink)' }}
          >
            CC BY-SA 4.0
          </a>
          ).
        </p>
      </div>
    </div>
  )
}
