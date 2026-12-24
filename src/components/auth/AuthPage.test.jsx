import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import AuthPage from './AuthPage'
import { signInWithGoogle } from '../../lib/supabase'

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
