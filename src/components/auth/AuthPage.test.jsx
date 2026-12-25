import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import AuthPage from './AuthPage'
import { signIn, signInWithGoogle } from '../../lib/supabase'

vi.mock('../../lib/supabase', () => ({
  signIn: vi.fn(),
  signUp: vi.fn(),
  signInWithGoogle: vi.fn(),
  requestPasswordReset: vi.fn(),
  resendConfirmationEmail: vi.fn(),
}))

function renderAuth(initialEntry = '/login') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.unstubAllEnvs()
  delete window.turnstile
})

afterEach(() => {
  vi.unstubAllEnvs()
  delete window.turnstile
})

describe('AuthPage Google sign-in', () => {
  it('shows Continue with Google below submit on sign in and sign up, and hides it on forgot password', () => {
    renderAuth('/login')
    const submitBtn = screen.getByRole('button', { name: 'Sign in' })
    const googleBtn = screen.getByRole('button', { name: 'Continue with Google' })
    expect(submitBtn.compareDocumentPosition(googleBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /create an account/i }))
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))
    fireEvent.click(screen.getByRole('button', { name: /forgot password/i }))
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).not.toBeInTheDocument()
  })

  it('calls signInWithGoogle when clicked and disables submit while redirecting', async () => {
    let resolveOAuth
    signInWithGoogle.mockReturnValue(new Promise(resolve => { resolveOAuth = resolve }))

    renderAuth('/login')
    const googleBtn = screen.getByRole('button', { name: 'Continue with Google' })
    const submitBtn = screen.getByRole('button', { name: 'Sign in' })

    fireEvent.click(googleBtn)
    expect(signInWithGoogle).toHaveBeenCalledTimes(1)
    expect(submitBtn).toBeDisabled()

    resolveOAuth({ error: null })
    await waitFor(() => expect(signInWithGoogle).toHaveBeenCalledTimes(1))
  })

  it('shows an error alert and re-enables buttons if Google sign-in fails', async () => {
    signInWithGoogle.mockResolvedValue({ error: new Error('OAuth provider disabled') })

    renderAuth('/login')
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('OAuth provider disabled')
    expect(screen.getByRole('button', { name: 'Continue with Google' })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: 'Sign in' })).not.toBeDisabled()
  })
})

describe('AuthPage Cloudflare Turnstile', () => {
  it('requires a Turnstile token when VITE_TURNSTILE_SITE_KEY is set, passes it to signIn, and resets after submit', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '0x4AAAAAA_test_site_key')
    let capturedCallback
    const resetSpy = vi.fn()
    const removeSpy = vi.fn()
    window.turnstile = {
      render: vi.fn((_el, opts) => {
        capturedCallback = opts.callback
        return 'widget-1'
      }),
      reset: resetSpy,
      remove: removeSpy,
    }
    signIn.mockResolvedValueOnce({ error: null })

    renderAuth('/login')

    await waitFor(() => expect(window.turnstile.render).toHaveBeenCalledTimes(1))

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'cook@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret123' } })

    // Before verification finishes, submit prompts the user cleanly without calling signIn.
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Please complete the security check first.')
    expect(signIn).not.toHaveBeenCalled()

    // Once Cloudflare verifies the user, signIn receives the token and the widget resets.
    act(() => {
      capturedCallback('turnstile-tok-123')
    })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => {
      expect(signIn).toHaveBeenCalledWith('cook@example.com', 'secret123', 'turnstile-tok-123')
    })
    await waitFor(() => {
      expect(resetSpy).toHaveBeenCalledWith('widget-1')
    })
  })
})
