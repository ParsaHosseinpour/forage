import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { signIn, signUp, signInWithGoogle, requestPasswordReset, resendConfirmationEmail } from '../../lib/supabase'
import Button from '../ui/Button'
import { Input, Label } from '../ui/Input'
import { Eye, EyeOff, ArrowLeft } from 'lucide-react'
import Produce from '../ui/Produce'
import TurnstileWidget from './TurnstileWidget'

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

// mode: 'signin' | 'signup' | 'forgot'
export default function AuthPage() {
  const [params]                  = useSearchParams()
  const [mode, setMode]         = useState(params.get('mode') === 'signup' ? 'signup' : 'signin')
  useEffect(() => { document.title = 'Sign in · Forage' }, [])
  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [loading, setLoading]   = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [error, setError]       = useState('')
  const [success, setSuccess]   = useState('')
  // When sign-in fails because the email isn't confirmed yet, offer a resend button
  const [showResend, setShowResend] = useState(false)
  // Lightweight 60s client cooldown after sending auth emails (server limits remain the real guard)
  const [emailCooldown, setEmailCooldown] = useState(0)
  // Cloudflare Turnstile (active only when VITE_TURNSTILE_SITE_KEY is configured)
  const turnstileSiteKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim()
  const [captchaToken, setCaptchaToken] = useState('')
  const [captchaReset, setCaptchaReset] = useState(0)

  useEffect(() => {
    if (emailCooldown <= 0) return undefined
    const id = setTimeout(() => setEmailCooldown(c => Math.max(0, c - 1)), 1000)
    return () => clearTimeout(id)
  }, [emailCooldown])

  const formatAuthError = (err) => {
    const msg = err?.message || 'Something went wrong. Please try again.'
    if (err?.status === 429 || /rate limit|too many requests|for security purposes/i.test(msg)) {
      return 'Too many attempts — please wait a minute before trying again.'
    }
    if (/captcha/i.test(msg)) {
      return 'Security check failed or expired — please complete the check and try again.'
    }
    return msg
  }

  const resetMessages = () => { setError(''); setSuccess(''); setShowResend(false) }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if ((mode === 'signup' || mode === 'forgot') && emailCooldown > 0) return
    if (turnstileSiteKey && !captchaToken) {
      setError('Please complete the security check first.')
      return
    }
    resetMessages()
    setLoading(true)

    try {
      if (mode === 'signup') {
        const { error } = await signUp(email, password, captchaToken || undefined)
        if (error) throw error
        setSuccess('Check your email to confirm your account, then sign in.')
        setEmailCooldown(60)

      } else if (mode === 'forgot') {
        const { error } = await requestPasswordReset(email, captchaToken || undefined)
        if (error) throw error
        setSuccess("Check your email for a password reset link.")
        setEmailCooldown(60)

      } else {
        const { error } = await signIn(email, password, captchaToken || undefined)
        if (error) throw error
        // useAuth in App.jsx will detect the new session automatically
      }
    } catch (err) {
      setError(formatAuthError(err))
      // Supabase returns this exact message when the account exists but
      // the confirmation email was never clicked
      if (mode === 'signin' && /email not confirmed/i.test(err?.message || '')) {
        setShowResend(true)
      }
    } finally {
      if (turnstileSiteKey) setCaptchaReset(n => n + 1)
      setLoading(false)
    }
  }

  const handleGoogleSignIn = async () => {
    resetMessages()
    setGoogleLoading(true)
    try {
      const { error } = await signInWithGoogle()
      if (error) throw error
    } catch (err) {
      setError(err.message || 'Could not start Google sign-in.')
      setGoogleLoading(false)
    }
  }

  const handleResend = async () => {
    if (emailCooldown > 0) return
    if (turnstileSiteKey && !captchaToken) {
      setError('Please complete the security check first.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const { error } = await resendConfirmationEmail(email, captchaToken || undefined)
      if (error) throw error
      setSuccess('Confirmation email resent — check your inbox.')
      setShowResend(false)
      setEmailCooldown(60)
    } catch (err) {
      setError(formatAuthError(err))
    } finally {
      if (turnstileSiteKey) setCaptchaReset(n => n + 1)
      setLoading(false)
    }
  }

  const switchMode = (next) => { setMode(next); resetMessages() }

  const titles = {
    signin: 'Sign in',
    signup: 'Create your account',
    forgot: 'Reset your password',
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-[1fr_1fr]" style={{ background: 'var(--bg)' }}>

      {/* Left: a little of the product's world */}
      <section
        className="hidden lg:flex flex-col justify-between p-14"
        style={{ background: 'var(--butter)', borderRight: '2.5px solid var(--ink)' }}
        aria-hidden="true"
      >
        <div className="flex items-center gap-2">
          <Produce name="Tomatoes" size={34} />
          <span className="text-[32px] leading-none" style={{ fontFamily: 'var(--font-display)', letterSpacing: '-0.02em' }}>forage</span>
        </div>

        <div>
          <div className="flex flex-wrap gap-4 mb-10 max-w-md">
            {['Eggs', 'Tomatoes', 'Lemon', 'Garlic', 'Spinach', 'Feta'].map((n, i) => (
              <span key={n} className="grid place-items-center w-[84px] h-[84px] rounded-full"
                    style={{ background: '#fff', border: '2.5px solid var(--ink)', boxShadow: '0 3px 0 var(--ink)', transform: `rotate(${[-5, 4, -3, 5, -4, 3][i]}deg)` }}>
                <Produce name={n} size={56} />
              </span>
            ))}
          </div>
          <p className="text-[56px] max-w-md" style={{ fontFamily: 'var(--font-display)', lineHeight: 1, letterSpacing: '-0.02em' }}>
            Cook what is already in your fridge.
          </p>
        </div>

        <p className="text-[17px] max-w-sm">Log your ingredients, see what you can make, plan the week.</p>
      </section>

      {/* Right: the form */}
      <main className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">

          <Link to="/" className="lg:hidden flex items-center gap-2 mb-10" aria-label="Back to Forage home">
            <Produce name="Tomatoes" size={32} />
            <span className="text-[30px] leading-none" style={{ fontFamily: 'var(--font-display)', letterSpacing: '-0.02em' }}>forage</span>
          </Link>

          <Link to="/" className="hidden lg:inline-flex items-center gap-1.5 text-sm font-medium mb-8 hover:underline"
                style={{ color: 'var(--ink-muted)' }}>
            <ArrowLeft size={15} strokeWidth={2} /> Back to home
          </Link>

          <h1 className="text-5xl mb-8">{titles[mode]}</h1>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                autoComplete="email"
                autoFocus
              />
            </div>

            {mode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Password</Label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-sm mb-1.5 font-medium"
                      style={{ color: 'var(--brand)' }}
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                <Input
                  id="password"
                  type={showPw ? 'text' : 'password'}
                  placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                  minLength={6}
                  className="pr-12"
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                />
                  <button
                    type="button"
                    onClick={() => setShowPw(v => !v)}
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                    aria-pressed={showPw}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-[8px]"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    {showPw ? <EyeOff size={18} strokeWidth={1.75} /> : <Eye size={18} strokeWidth={1.75} />}
                  </button>
                </div>
              </div>
            )}

            {error && (
              <p role="alert" className="text-sm rounded-[10px] px-4 py-3"
                 style={{ color: 'var(--danger)', background: 'var(--danger-tint)' }}>
                {error}
              </p>
            )}

            {showResend && (
              <button
                type="button"
                onClick={handleResend}
                className="w-full text-sm font-semibold rounded-[10px] px-4 py-2.5 text-center"
                style={{ color: 'var(--brand)', background: 'var(--brand-tint)' }}
              >
                Resend confirmation email
              </button>
            )}

            {success && (
              <p role="status" className="text-sm rounded-[10px] px-4 py-3"
                 style={{ color: 'var(--fresh)', background: 'var(--fresh-tint)' }}>
                {success}
              </p>
            )}

            {turnstileSiteKey && (
              <TurnstileWidget
                siteKey={turnstileSiteKey}
                resetKey={captchaReset}
                onVerify={setCaptchaToken}
              />
            )}

            <Button
              type="submit"
              size="lg"
              loading={loading}
              disabled={googleLoading || ((mode === 'signup' || mode === 'forgot') && emailCooldown > 0)}
              className="w-full mt-2"
            >
              {mode === 'signin' && 'Sign in'}
              {mode === 'signup' && (emailCooldown > 0 ? `Wait ${emailCooldown}s` : 'Create account')}
              {mode === 'forgot' && (emailCooldown > 0 ? `Wait ${emailCooldown}s` : 'Send reset link')}
            </Button>
          </form>

          {mode !== 'forgot' && (
            <>
              <div className="flex items-center gap-3 my-5" aria-hidden="true">
                <span className="flex-1 h-px" style={{ background: 'var(--border)' }} />
                <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>or</span>
                <span className="flex-1 h-px" style={{ background: 'var(--border)' }} />
              </div>

              <Button
                type="button"
                variant="secondary"
                size="lg"
                loading={googleLoading}
                disabled={loading}
                onClick={handleGoogleSignIn}
                className="w-full"
              >
                <GoogleIcon />
                Continue with Google
              </Button>
            </>
          )}

          <div className="mt-6">
            {mode === 'forgot' ? (
              <button onClick={() => switchMode('signin')} className="text-sm font-semibold" style={{ color: 'var(--brand)' }}>
                Back to sign in
              </button>
            ) : (
              <button
                onClick={() => switchMode(mode === 'signin' ? 'signup' : 'signin')}
                className="text-sm"
                style={{ color: 'var(--ink-muted)' }}
              >
                {mode === 'signin'
                  ? <>New to Forage? <span style={{ color: 'var(--brand)', fontWeight: 600 }}>Create an account</span></>
                  : <>Already have an account? <span style={{ color: 'var(--brand)', fontWeight: 600 }}>Sign in</span></>}
              </button>
            )}
          </div>

          <p className="mt-5 text-xs" style={{ color: 'var(--ink-muted)' }}>
            By signing in or creating an account, you agree to our{' '}
            <Link to="/privacy" className="font-semibold underline underline-offset-2" style={{ color: 'var(--ink)' }}>
              Privacy policy
            </Link>.
          </p>
        </div>
      </main>
    </div>
  )
}
