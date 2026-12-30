import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Check, ExternalLink, ShieldCheck, X } from 'lucide-react'
import Button from '../ui/Button'
import { Input, Label } from '../ui/Input'
import Produce from '../ui/Produce'
import TurnstileWidget from './TurnstileWidget'
import {
  approveOAuthAuthorization,
  denyOAuthAuthorization,
  getOAuthAuthorizationDetails,
  signIn,
  signInWithGoogle,
  signOut,
} from '../../lib/supabase'

const SCOPE_LABELS = {
  openid: 'Verify your Forage account identity',
  email: 'See your email address',
  profile: 'See your display name and profile info',
  phone: 'See your phone number',
  offline_access: 'Stay connected without asking you to sign in again',
}

const BLOCKED_PROTOCOLS = new Set(['javascript:', 'data:', 'vbscript:', 'file:', 'blob:'])

function isSafeRedirectUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false
  try {
    const parsed = new URL(url)
    return !BLOCKED_PROTOCOLS.has(parsed.protocol.toLowerCase())
  } catch {
    return false
  }
}

function isSafeHttpUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

function formatScopes(scopeString) {
  return String(scopeString || '')
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((code) => ({
      code,
      label: SCOPE_LABELS[code] || code,
    }))
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
    </svg>
  )
}

function ConsentShell({ children }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-5" style={{ background: 'var(--bg)' }}>
      <main className="w-full max-w-md">
        <Link to="/" className="inline-flex items-center gap-2 mb-6" aria-label="Forage home">
          <Produce name="Tomatoes" size={30} />
          <span className="text-[28px] leading-none" style={{ fontFamily: 'var(--font-display)', letterSpacing: '-0.02em' }}>
            forage
          </span>
        </Link>

        <section
          className="rounded-[16px] border p-6 sm:p-7"
          style={{
            background: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          {children}
        </section>
      </main>
    </div>
  )
}

const defaultRedirect = (url) => window.location.assign(url)

export default function OAuthConsentPage({ user, redirect = defaultRedirect }) {
  const [params] = useSearchParams()
  const authorizationId = params.get('authorization_id')?.trim() || ''

  const requestKey = user && authorizationId ? `${user.id}:${authorizationId}` : ''
  const [result, setResult] = useState({ key: '', authDetails: null, error: '' })
  const [actionError, setActionError] = useState('')
  const [submitting, setSubmitting] = useState(null) // 'approve' | 'deny' | null

  const loading = Boolean(requestKey && result.key !== requestKey)
  const authDetails = result.key === requestKey ? result.authDetails : null
  const error = actionError || (result.key === requestKey ? result.error : '')

  // Inline sign-in state when the user arrives signed out
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [signingIn, setSigningIn] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [signInError, setSignInError] = useState('')
  const turnstileSiteKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim()
  const [captchaToken, setCaptchaToken] = useState('')
  const [captchaReset, setCaptchaReset] = useState(0)

  useEffect(() => {
    document.title = 'Authorize app · Forage'
  }, [])

  useEffect(() => {
    if (!requestKey) return

    let active = true

    getOAuthAuthorizationDetails(authorizationId)
      .then(({ data, error: reqError }) => {
        if (!active) return
        if (reqError || !data) {
          setResult({
            key: requestKey,
            authDetails: null,
            error: reqError?.message || 'This authorization request is invalid or has expired.',
          })
          return
        }

        if (!('authorization_id' in data) && data.redirect_url) {
          if (!isSafeRedirectUrl(data.redirect_url)) {
            setResult({
              key: requestKey,
              authDetails: null,
              error: 'The redirect URL returned for this request is not allowed.',
            })
            return
          }
          redirect(data.redirect_url)
          return
        }

        setResult({ key: requestKey, authDetails: data, error: '' })
      })
      .catch((err) => {
        if (!active) return
        setResult({
          key: requestKey,
          authDetails: null,
          error: err?.message || 'Could not load authorization details.',
        })
      })

    return () => { active = false }
  }, [requestKey, authorizationId, redirect])

  const handleSignIn = async (e) => {
    e.preventDefault()
    if (turnstileSiteKey && !captchaToken) {
      setSignInError('Please complete the security check first.')
      return
    }
    setSignInError('')
    setSigningIn(true)
    try {
      const { error: err } = captchaToken
        ? await signIn(email, password, captchaToken)
        : await signIn(email, password)
      if (err) throw err
    } catch (err) {
      const msg = err?.message || 'Could not sign in.'
      setSignInError(
        /captcha/i.test(msg)
          ? 'Security check failed or expired — please complete the check and try again.'
          : msg,
      )
    } finally {
      if (turnstileSiteKey) setCaptchaReset((n) => n + 1)
      setSigningIn(false)
    }
  }

  const handleGoogleSignIn = async () => {
    setSignInError('')
    setGoogleLoading(true)
    try {
      const returnUrl = `${window.location.origin}/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`
      const { error: err } = await signInWithGoogle(returnUrl)
      if (err) throw err
    } catch (err) {
      setSignInError(err?.message || 'Could not start Google sign-in.')
      setGoogleLoading(false)
    }
  }

  const handleDecision = async (decision) => {
    if (!authorizationId || submitting) return
    setActionError('')
    setSubmitting(decision)
    try {
      const fn = decision === 'approve' ? approveOAuthAuthorization : denyOAuthAuthorization
      const { data, error: reqError } = await fn(authorizationId)
      if (reqError || !data?.redirect_url) {
        setActionError(reqError?.message || 'Could not complete authorization. Please try again.')
        setSubmitting(null)
        return
      }
      if (!isSafeRedirectUrl(data.redirect_url)) {
        setActionError('The redirect URL returned for this request is not allowed.')
        setSubmitting(null)
        return
      }
      redirect(data.redirect_url)
    } catch (err) {
      setActionError(err?.message || 'Could not complete authorization. Please try again.')
      setSubmitting(null)
    }
  }

  if (!authorizationId) {
    return (
      <ConsentShell>
        <h1 className="text-3xl mb-2">Invalid request</h1>
        <p className="text-[15px] mb-6" style={{ color: 'var(--ink-muted)' }}>
          This link is missing an authorization ID. Start the connection again from your AI assistant.
        </p>
        <Link
          to={user ? '/fridge' : '/'}
          className="text-[15px] font-semibold underline underline-offset-4"
          style={{ color: 'var(--brand)' }}
        >
          Return to Forage
        </Link>
      </ConsentShell>
    )
  }

  if (!user) {
    return (
      <ConsentShell>
        <h1 className="text-3xl mb-2">Sign in to continue</h1>
        <p className="text-[15px] mb-5" style={{ color: 'var(--ink-muted)' }}>
          Sign in to your Forage account to review and approve this AI assistant connection.
        </p>

        <form onSubmit={handleSignIn} className="space-y-4">
          <div>
            <Label htmlFor="oauth-email">Email</Label>
            <Input
              id="oauth-email"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
          </div>
          <div>
            <Label htmlFor="oauth-password">Password</Label>
            <Input
              id="oauth-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>

          {signInError && (
            <p
              role="alert"
              className="text-sm rounded-[10px] px-4 py-3"
              style={{ color: 'var(--danger)', background: 'var(--danger-tint)' }}
            >
              {signInError}
            </p>
          )}

          {turnstileSiteKey && (
            <TurnstileWidget
              siteKey={turnstileSiteKey}
              resetKey={captchaReset}
              onVerify={setCaptchaToken}
            />
          )}

          <Button type="submit" loading={signingIn} disabled={googleLoading} className="w-full">
            Sign in
          </Button>

          <Button
            type="button"
            variant="secondary"
            loading={googleLoading}
            disabled={signingIn}
            onClick={handleGoogleSignIn}
            className="w-full"
          >
            {!googleLoading && <GoogleIcon />}
            Continue with Google
          </Button>
        </form>
      </ConsentShell>
    )
  }

  if (loading) {
    return (
      <ConsentShell>
        <div className="flex items-center gap-3 py-4">
          <span className="spinner" aria-hidden="true" />
          <p className="text-[15px]" style={{ color: 'var(--ink-muted)' }}>Loading authorization request…</p>
        </div>
      </ConsentShell>
    )
  }

  if (error && !authDetails) {
    return (
      <ConsentShell>
        <h1 className="text-3xl mb-2">Unable to authorize</h1>
        <p
          role="alert"
          className="text-sm rounded-[10px] px-4 py-3 mb-5"
          style={{ color: 'var(--danger)', background: 'var(--danger-tint)' }}
        >
          {error}
        </p>
        <Link
          to="/profile"
          className="text-[15px] font-semibold underline underline-offset-4"
          style={{ color: 'var(--brand)' }}
        >
          Back to Profile
        </Link>
      </ConsentShell>
    )
  }

  const clientName = authDetails?.client?.name || 'An external application'
  const clientUri = isSafeHttpUrl(authDetails?.client?.uri) ? authDetails.client.uri : null
  const scopes = formatScopes(authDetails?.scope)

  return (
    <ConsentShell>
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: 'var(--ink-muted)' }}>
        <ShieldCheck size={15} strokeWidth={1.75} style={{ color: 'var(--fresh)' }} aria-hidden="true" />
        Connection request
      </div>

      <h1 className="text-3xl mb-2">Authorize {clientName}</h1>
      <p className="text-[15px] mb-5" style={{ color: 'var(--ink-muted)' }}>
        This app is asking to connect to your Forage account ({authDetails?.user?.email || user.email}).
      </p>

      <div
        className="rounded-[12px] border p-4 space-y-3 mb-5 text-sm"
        style={{ background: 'var(--bg)', borderColor: 'var(--border)' }}
      >
        <div>
          <p className="font-semibold mb-0.5">Application</p>
          <p className="flex items-center gap-1.5 break-all">
            <span>{clientName}</span>
            {clientUri && (
              <a
                href={clientUri}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 underline underline-offset-2"
                style={{ color: 'var(--brand)' }}
                aria-label={`Visit ${clientName}`}
              >
                <ExternalLink size={13} strokeWidth={1.75} />
              </a>
            )}
          </p>
        </div>

        {authDetails?.redirect_uri && (
          <div>
            <p className="font-semibold mb-0.5">Redirects back to</p>
            <p className="font-mono text-xs break-all" style={{ color: 'var(--ink-muted)' }}>
              {authDetails.redirect_uri}
            </p>
          </div>
        )}

        <div>
          <p className="font-semibold mb-1">Permissions</p>
          <p className="mb-2" style={{ color: 'var(--ink-muted)' }}>
            View and update your fridge, search recipes, log cooked meals, and read your shopping list using your account&apos;s Row Level Security permissions.
          </p>
          {scopes.length > 0 && (
            <ul className="space-y-1">
              {scopes.map((s) => (
                <li key={s.code} className="flex items-start gap-2">
                  <Check size={14} strokeWidth={2} className="shrink-0 mt-0.5" style={{ color: 'var(--fresh)' }} aria-hidden="true" />
                  <span>{s.label}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="text-sm rounded-[10px] px-4 py-3 mb-4"
          style={{ color: 'var(--danger)', background: 'var(--danger-tint)' }}
        >
          {error}
        </p>
      )}

      <div className="flex flex-col-reverse sm:flex-row gap-2.5">
        <Button
          type="button"
          variant="secondary"
          disabled={Boolean(submitting)}
          loading={submitting === 'deny'}
          onClick={() => handleDecision('deny')}
          className="flex-1"
        >
          {submitting !== 'deny' && <X size={16} strokeWidth={1.75} />}
          Deny
        </Button>
        <Button
          type="button"
          disabled={Boolean(submitting)}
          loading={submitting === 'approve'}
          onClick={() => handleDecision('approve')}
          className="flex-1"
        >
          {submitting !== 'approve' && <Check size={16} strokeWidth={1.75} />}
          Approve
        </Button>
      </div>

      <p className="text-xs text-center mt-4" style={{ color: 'var(--ink-muted)' }}>
        Not {user.email}?{' '}
        <button
          type="button"
          onClick={() => signOut()}
          className="underline underline-offset-2 font-medium cursor-pointer"
          style={{ color: 'var(--ink)' }}
        >
          Sign out
        </button>
      </p>
    </ConsentShell>
  )
}
