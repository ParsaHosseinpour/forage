import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import OAuthConsentPage from './OAuthConsentPage'
import {
  approveOAuthAuthorization,
  denyOAuthAuthorization,
  getOAuthAuthorizationDetails,
  signIn,
  signInWithGoogle,
} from '../../lib/supabase'

vi.mock('../../lib/supabase', () => ({
  getOAuthAuthorizationDetails: vi.fn(),
  approveOAuthAuthorization: vi.fn(),
  denyOAuthAuthorization: vi.fn(),
  signIn: vi.fn(),
  signInWithGoogle: vi.fn(),
  signOut: vi.fn(),
}))

const USER = { id: 'u1', email: 'cook@forages.cv' }

const AUTH_DETAILS = {
  authorization_id: 'auth-123',
  redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
  client: {
    id: 'client-1',
    name: 'Claude',
    uri: 'https://claude.ai',
    logo_uri: '',
  },
  user: { id: 'u1', email: 'cook@forages.cv' },
  scope: 'openid email offline_access',
}

function renderConsent(initialEntry = '/oauth/consent?authorization_id=auth-123', props = {}) {
  const redirect = props.redirect ?? vi.fn()
  const utils = render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <OAuthConsentPage user={props.user === undefined ? USER : props.user} redirect={redirect} />
    </MemoryRouter>,
  )
  return { ...utils, redirect }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('OAuthConsentPage', () => {
  it('shows invalid request when authorization_id is missing', () => {
    renderConsent('/oauth/consent')
    expect(screen.getByRole('heading', { name: 'Invalid request' })).toBeInTheDocument()
    expect(getOAuthAuthorizationDetails).not.toHaveBeenCalled()
  })

  it('shows inline sign-in when signed out and supports email/password sign-in', async () => {
    signIn.mockResolvedValue({ error: null })
    renderConsent('/oauth/consent?authorization_id=auth-123', { user: null })

    expect(screen.getByRole('heading', { name: 'Sign in to continue' })).toBeInTheDocument()
    expect(getOAuthAuthorizationDetails).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'cook@forages.cv' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(signIn).toHaveBeenCalledWith('cook@forages.cv', 'secret123'))
  })

  it('preserves authorization_id in redirectTo when signing in with Google', async () => {
    signInWithGoogle.mockResolvedValue({ error: null })
    renderConsent('/oauth/consent?authorization_id=auth-123', { user: null })

    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    await waitFor(() => expect(signInWithGoogle).toHaveBeenCalledTimes(1))
    expect(signInWithGoogle).toHaveBeenCalledWith(
      `${window.location.origin}/oauth/consent?authorization_id=auth-123`,
    )
  })

  it('redirects immediately if Supabase says the user already consented', async () => {
    getOAuthAuthorizationDetails.mockResolvedValue({
      data: { redirect_url: 'https://claude.ai/api/mcp/auth_callback?code=abc' },
      error: null,
    })

    const { redirect } = renderConsent()
    await waitFor(() => {
      expect(redirect).toHaveBeenCalledWith('https://claude.ai/api/mcp/auth_callback?code=abc')
    })
  })

  it('renders client info and scopes, then redirects on Approve', async () => {
    getOAuthAuthorizationDetails.mockResolvedValue({ data: AUTH_DETAILS, error: null })
    approveOAuthAuthorization.mockResolvedValue({
      data: { redirect_url: 'https://claude.ai/api/mcp/auth_callback?code=ok' },
      error: null,
    })

    const { redirect } = renderConsent()
    expect(await screen.findByRole('heading', { name: 'Authorize Claude' })).toBeInTheDocument()
    expect(screen.getByText('https://claude.ai/api/mcp/auth_callback')).toBeInTheDocument()
    expect(screen.getByText('Verify your Forage account identity')).toBeInTheDocument()
    expect(screen.getByText('See your email address')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(approveOAuthAuthorization).toHaveBeenCalledWith('auth-123'))
    expect(redirect).toHaveBeenCalledWith('https://claude.ai/api/mcp/auth_callback?code=ok')
  })

  it('redirects on Deny and allows custom app schemes for desktop MCP clients', async () => {
    getOAuthAuthorizationDetails.mockResolvedValue({ data: AUTH_DETAILS, error: null })
    denyOAuthAuthorization.mockResolvedValue({
      data: { redirect_url: 'cursor://anysphere.cursor-retrieval/oauth?error=access_denied' },
      error: null,
    })

    const { redirect } = renderConsent()
    await screen.findByRole('heading', { name: 'Authorize Claude' })

    fireEvent.click(screen.getByRole('button', { name: 'Deny' }))
    await waitFor(() => expect(denyOAuthAuthorization).toHaveBeenCalledWith('auth-123'))
    expect(redirect).toHaveBeenCalledWith('cursor://anysphere.cursor-retrieval/oauth?error=access_denied')
  })

  it('blocks dangerous javascript: redirect URLs', async () => {
    getOAuthAuthorizationDetails.mockResolvedValue({ data: AUTH_DETAILS, error: null })
    approveOAuthAuthorization.mockResolvedValue({
      data: { redirect_url: 'javascript:alert(1)' },
      error: null,
    })

    const { redirect } = renderConsent()
    await screen.findByRole('heading', { name: 'Authorize Claude' })

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('not allowed')
    expect(redirect).not.toHaveBeenCalled()
  })
})
