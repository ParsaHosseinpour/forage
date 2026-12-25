import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { LogOut, TriangleAlert, MessageSquare, Copy, Check, Sparkles } from 'lucide-react'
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
const MCP_EXAMPLE_PROMPTS = [
  'Read this grocery receipt photo and add the items with likely expiry dates to my Forage fridge.',
  'What can I cook in under 30 minutes using what’s expiring soon in my Forage fridge?',
]

function Section({ title, description, children, tone = 'default' }) {
  const danger = tone === 'danger'
  return (
    <section
      className="rounded-[14px] border p-6"
      style={{
        background:  'var(--surface)',
        borderColor: danger ? 'var(--danger-soft)' : 'var(--border)',
      }}
    >
      <h2 className="text-xl mb-1" style={danger ? { color: 'var(--danger)' } : undefined}>
        {title}
      </h2>
      {description && (
        <p className="text-[15px] mb-5" style={{ color: 'var(--ink-muted)' }}>{description}</p>
      )}
      {children}
    </section>
  )
}

function Choice({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="px-3.5 py-1.5 rounded-[8px] text-sm border transition-colors duration-150 whitespace-nowrap"
      style={{
        background:  active ? 'var(--brand)' : 'var(--surface)',
        color:       active ? 'white'        : 'var(--ink)',
        borderColor: active ? 'var(--brand)' : 'var(--border)',
        fontWeight:  active ? 600            : 500,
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
        color:      ok ? 'var(--fresh)'       : 'var(--danger)',
        background: ok ? 'var(--fresh-tint)'  : 'var(--danger-tint)',
      }}
    >
      {children}
    </p>
  )
}

export default function ProfilePage({ user }) {
  const install = useInstallPrompt()
  const toast = useToast()
  const { openSettings } = useCookieConsent()
  const [storeRegion, setStoreRegion] = useStoreRegion()
  const saved = getPrefs(user)

  // ── Profile + recipe defaults ──────────────────────────────────────────
  const [name, setName]         = useState(saved.displayName)
  const [servings, setServings] = useState(saved.defaultServings)
  const [diet, setDiet]         = useState(saved.defaultDiet)
  const [savingPrefs, setSavingPrefs] = useState(false)
  const [prefsError, setPrefsError]   = useState('')

  const prefsDirty =
    name.trim() !== saved.displayName ||
    servings !== saved.defaultServings ||
    diet !== saved.defaultDiet

  async function handleSavePrefs(e) {
    e.preventDefault()
    setSavingPrefs(true)
    setPrefsError('')
    const { error } = await updateUserMeta({
      display_name:     name.trim(),
      default_servings: servings,
      default_diet:     diet,
    })
    setSavingPrefs(false)
    if (error) { setPrefsError(error.message); return }
    toast({ type: 'success', message: 'Preferences saved.', duration: 3000 })
  }

  // ── Password ───────────────────────────────────────────────────────────
  const [pw, setPw]           = useState('')
  const [pw2, setPw2]         = useState('')
  const [pwLoading, setPwLoading] = useState(false)
  const [pwError, setPwError] = useState('')

  async function handleChangePassword(e) {
    e.preventDefault()
    setPwError('')
    if (pw.length < 6)  { setPwError('Use at least 6 characters.'); return }
    if (pw !== pw2)     { setPwError('The two passwords do not match.'); return }
    setPwLoading(true)
    const { error } = await updatePassword(pw)
    setPwLoading(false)
    if (error) { setPwError(error.message); return }
    setPw(''); setPw2('')
    toast({ type: 'success', message: 'Password updated.', duration: 3000 })
  }

  // ── Delete account ─────────────────────────────────────────────────────
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [typed, setTyped]             = useState('')
  const [deleting, setDeleting]       = useState(false)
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

  // ── MCP endpoint copy ──────────────────────────────────────────────────
  const [mcpCopied, setMcpCopied] = useState(false)
  const mcpTimerRef = useRef(null)

  useEffect(() => () => {
    if (mcpTimerRef.current) clearTimeout(mcpTimerRef.current)
  }, [])

  async function handleCopyMcpUrl() {
    const ok = await copyToClipboard(MCP_ENDPOINT)
    if (!ok) {
      toast({ type: 'error', message: 'Could not copy URL. Please select and copy it manually.', duration: 3500 })
      return
    }
    setMcpCopied(true)
    if (mcpTimerRef.current) clearTimeout(mcpTimerRef.current)
    mcpTimerRef.current = setTimeout(() => setMcpCopied(false), 2000)
  }

  return (
    <div className="max-w-2xl mx-auto px-5 pt-8 pb-16">
      <PageHeader
        width="max-w-2xl"
        title="Profile"
        art="Onion"
        subtitle={`Signed in as ${shownName(user)}, ${user.email}`}
      />

      <div className="space-y-6">

        {/* Install */}
        {(install.state !== 'none' || install.isIos) && (
          <Section
            title="Install Forage"
            description={
              install.state === 'installed'
                ? 'Forage is installed on this device.'
                : install.state === 'available'
                  ? 'Add Forage to your home screen or desktop. It opens in its own window, even with a weak connection.'
                  : 'On iPhone or iPad: tap the Share button in Safari, then choose Add to Home Screen.'
            }
          >
            {install.state === 'available' && <Button onClick={install.install}>Install Forage</Button>}
          </Section>
        )}

        {/* Preferences */}
        <Section
          title="Preferences"
          description="Your name and what Forage starts with when you look for recipes."
        >
          <form onSubmit={handleSavePrefs} className="space-y-5">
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
              <div className="flex flex-wrap gap-2">
                {SERVING_CHOICES.map(c => (
                  <Choice key={String(c.value)} active={servings === c.value} onClick={() => setServings(c.value)}>
                    {c.label}
                  </Choice>
                ))}
              </div>
            </div>

            <div>
              <p className="text-sm font-semibold mb-2">Default diet</p>
              <div className="flex flex-wrap gap-2">
                {DIETS.map(d => (
                  <Choice key={d.value} active={diet === d.value} onClick={() => setDiet(d.value)}>
                    {d.value === '' ? 'No default' : d.label}
                  </Choice>
                ))}
              </div>
            </div>

            {prefsError && <Message kind="error">{prefsError}</Message>}

            <Button type="submit" loading={savingPrefs} disabled={!prefsDirty}>
              Save preferences
            </Button>
          </form>
        </Section>

        {/* Shopping store region */}
        <Section
          title="Shopping links"
          description="Choose which regional store domain Instacart and Amazon links open in this browser."
        >
          <div className="flex flex-wrap gap-2" role="group" aria-label="Store region">
            {Object.values(REGIONS).map((r) => (
              <Choice
                key={r.code}
                active={storeRegion === r.code}
                onClick={() => setStoreRegion(r.code)}
              >
                {r.label} ({r.shortLabel})
              </Choice>
            ))}
          </div>
        </Section>

        {/* Password */}
        <Section title="Password" description="Choose a new password for signing in.">
          <form onSubmit={handleChangePassword} className="space-y-4">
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
            <Button type="submit" variant="secondary" loading={pwLoading} disabled={!pw || !pw2}>
              Update password
            </Button>
          </form>
        </Section>

        {/* Session */}
        <Section title="Sign out" description="End your session on this device.">
          <Button variant="secondary" onClick={() => signOutWithGuard(user.id)}>
            <LogOut size={16} strokeWidth={1.75} />
            Sign out
          </Button>
        </Section>

        {/* Connect AI Agent (MCP) */}
        <Section
          title="Connect AI Agent (MCP)"
          description="Connect Claude, ChatGPT, or any MCP-compatible AI assistant to your private Forage fridge, recipes, and shopping list."
        >
          <div className="space-y-4">
            <div>
              <Label htmlFor="mcp-endpoint">MCP endpoint URL</Label>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <input
                  id="mcp-endpoint"
                  type="text"
                  readOnly
                  value={MCP_ENDPOINT}
                  onFocus={(e) => e.target.select()}
                  className="flex-1 min-w-0 px-3.5 py-2.5 rounded-[10px] border text-sm font-mono select-all"
                  style={{
                    background: 'var(--bg)',
                    borderColor: 'var(--border)',
                    color: 'var(--ink)',
                  }}
                />
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleCopyMcpUrl}
                  className="shrink-0"
                >
                  {mcpCopied ? <Check size={16} strokeWidth={1.75} /> : <Copy size={16} strokeWidth={1.75} />}
                  {mcpCopied ? 'Copied' : 'Copy URL'}
                </Button>
              </div>
            </div>

            <div>
              <p className="text-sm font-semibold mb-2">Example prompts</p>
              <ul className="space-y-2">
                {MCP_EXAMPLE_PROMPTS.map((prompt) => (
                  <li
                    key={prompt}
                    className="flex items-start gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-sm leading-relaxed"
                    style={{
                      background: 'var(--bg)',
                      borderColor: 'var(--border)',
                      color: 'var(--ink)',
                    }}
                  >
                    <Sparkles
                      size={15}
                      strokeWidth={1.75}
                      className="shrink-0 mt-0.5"
                      style={{ color: 'var(--brand)' }}
                      aria-hidden="true"
                    />
                    <span>&ldquo;{prompt}&rdquo;</span>
                  </li>
                ))}
              </ul>
            </div>

            <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
              Authenticated per request with Supabase Auth / OAuth 2.1 and enforced by Row Level Security, so your agent can only access your own kitchen.
            </p>
          </div>
        </Section>

        {/* Feedback */}
        <Section
          title="Feedback & bugs"
          description="Found a bug, missing an ingredient, or have an idea? Send a quick note on GitHub."
        >
          <a
            href="https://github.com/ParsaHosseinpour/forage/issues/new?title=Feedback%3A%20"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-2 font-bold rounded-full cursor-pointer select-none transition-[transform,box-shadow,background-color] duration-100 border-2 border-[var(--ink)] shadow-[0_3px_0_var(--ink)] active:translate-y-[2px] active:shadow-[0_1px_0_var(--ink)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--bg-sunk)] px-5 py-2.5 text-[15px]"
          >
            <MessageSquare size={16} strokeWidth={1.75} />
            Send feedback
          </a>
        </Section>

        {/* Privacy & cookies */}
        <Section
          title="Privacy & cookies"
          description="Control optional offline fridge storage and Google Fonts, or read how your data is handled."
        >
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" onClick={openSettings}>
              Cookie settings
            </Button>
            <Link to="/privacy" className="text-[15px] font-semibold underline underline-offset-4" style={{ color: 'var(--brand)' }}>
              Privacy policy
            </Link>
          </div>
        </Section>

        {/* Danger zone */}
        <Section
          tone="danger"
          title="Delete account"
          description="Permanently deletes your account and everything in it immediately from Forage: your fridge, saved recipes, meal plan, shopping list and cook history. Encrypted provider backups may linger briefly before expiring — see the Privacy policy for details."
        >
          {!confirmOpen ? (
            <Button variant="danger" className="!border-[var(--danger-soft)]" onClick={() => setConfirmOpen(true)}>
              <TriangleAlert size={16} strokeWidth={1.75} />
              Delete my account…
            </Button>
          ) : (
            <div className="space-y-4">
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
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[10px] text-sm font-semibold text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{ background: 'var(--danger)' }}
                >
                  {deleting ? <span className="spinner" /> : 'Permanently delete account'}
                </button>
                <Button
                  variant="ghost"
                  disabled={deleting}
                  onClick={() => { setConfirmOpen(false); setTyped(''); setDeleteError('') }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </Section>

        <p className="text-xs text-center pt-2" style={{ color: 'var(--ink-muted)' }}>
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
          ).
        </p>
      </div>
    </div>
  )
}
