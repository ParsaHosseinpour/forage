import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import ProfilePage from './ProfilePage'

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  openSettings: vi.fn(),
  setStoreRegion: vi.fn(),
  install: vi.fn(),
  updateUserMeta: vi.fn(async () => ({ error: null })),
  updatePassword: vi.fn(async () => ({ error: null })),
  deleteMyAccount: vi.fn(async () => ({ error: null })),
  signOutWithGuard: vi.fn(),
  copyToClipboard: vi.fn(async () => true),
  installState: { state: 'installed', isIos: false, install: vi.fn() },
  storeRegion: 'CA',
}))

vi.mock('../ui/toastContext', () => ({
  useToast: () => mocks.toast,
}))

vi.mock('../ui/cookieConsentContext', () => ({
  useCookieConsent: () => ({ openSettings: mocks.openSettings }),
}))

vi.mock('../../hooks/useInstallPrompt', () => ({
  useInstallPrompt: () => mocks.installState,
}))

vi.mock('../../hooks/useStoreRegion', () => ({
  useStoreRegion: () => [mocks.storeRegion, mocks.setStoreRegion],
}))

vi.mock('../../lib/supabase', () => ({
  updateUserMeta: (...args) => mocks.updateUserMeta(...args),
  updatePassword: (...args) => mocks.updatePassword(...args),
  deleteMyAccount: (...args) => mocks.deleteMyAccount(...args),
}))

vi.mock('../../lib/signOut', () => ({
  signOutWithGuard: (...args) => mocks.signOutWithGuard(...args),
}))

vi.mock('../../lib/shoppingLinks', () => ({
  REGIONS: {
    CA: { code: 'CA', label: 'Canada', shortLabel: 'CA' },
    US: { code: 'US', label: 'United States', shortLabel: 'US' },
  },
  copyToClipboard: (...args) => mocks.copyToClipboard(...args),
}))

const TEST_USER = {
  id: 'u1',
  email: 'chef@forages.cv',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: {
    display_name: 'Parsa',
    default_servings: 2,
    default_diet: '',
  },
}

function renderProfile(user = TEST_USER) {
  return render(
    <MemoryRouter>
      <ProfilePage user={user} />
    </MemoryRouter>,
  )
}

describe('ProfilePage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.installState = { state: 'installed', isIos: false, install: mocks.install }
    mocks.storeRegion = 'CA'
  })

  it('orders sections logically with compact Installed badge and Sign out inside Account', () => {
    renderProfile()

    const headings = screen.getAllByRole('heading', { level: 2 }).map((el) => el.textContent)
    expect(headings).toEqual([
      'Kitchen',
      'AI & integrations',
      'App & support',
      'Account',
      'Danger zone',
    ])

    // Installed status is a compact badge, not a dead top card heading.
    expect(screen.getByText('Installed')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /install forage/i })).not.toBeInTheDocument()

    // Accessible names match privacy-cookies.spec.js contract.
    const forageCheckLink = screen.getByRole('link', { name: 'Forage Check — Scan labels' })
    expect(forageCheckLink).toHaveAttribute('href', 'https://check.forages.cv')
    expect(forageCheckLink.querySelector('img')).toHaveAttribute('src', '/icons/forage-check.svg')
    expect(screen.getByRole('button', { name: 'Cookie settings' })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Privacy policy' })[0]).toHaveAttribute('href', '/privacy')
  })

  it('shows actionable Install banner only when app installation is available', async () => {
    const user = userEvent.setup()
    mocks.installState = { state: 'available', isIos: false, install: mocks.install }
    renderProfile()

    await user.click(screen.getByRole('button', { name: 'Install Forage' }))
    expect(mocks.install).toHaveBeenCalledTimes(1)
  })

  it('supports editing, resetting, and saving kitchen preferences and auto-saving region', async () => {
    const user = userEvent.setup()
    renderProfile()

    const saveBtn = screen.getByRole('button', { name: 'Save preferences' })
    expect(saveBtn).toBeDisabled()

    await user.click(screen.getByRole('button', { name: '4 people' }))
    expect(screen.getByText('Unsaved')).toBeInTheDocument()
    expect(saveBtn).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Reset' }))
    expect(saveBtn).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Vegetarian' }))
    await user.click(saveBtn)
    expect(mocks.updateUserMeta).toHaveBeenCalledWith({
      display_name: 'Parsa',
      default_servings: 2,
      default_diet: 'vegetarian',
    })

    await user.click(screen.getByRole('button', { name: /united states/i }))
    expect(mocks.setStoreRegion).toHaveBeenCalledWith('US')
  })

  it('expands MCP prompts with 1-tap copy and copies the endpoint URL', async () => {
    const user = userEvent.setup()
    renderProfile()

    await user.click(screen.getByRole('button', { name: /^copy$/i }))
    expect(mocks.copyToClipboard).toHaveBeenCalledWith('https://forages.cv/api/mcp')

    const toggle = screen.getByRole('button', { name: /example prompts/i })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')

    await user.click(screen.getByRole('button', { name: 'Copy prompt 1' }))
    expect(mocks.copyToClipboard).toHaveBeenLastCalledWith(
      'Read this grocery receipt photo and add the items with likely expiry dates to my Forage fridge.',
    )
  })

  it('keeps Password collapsed until opened, validates input, and submits cleanly', async () => {
    const user = userEvent.setup()
    renderProfile({
      ...TEST_USER,
      app_metadata: { provider: 'google', providers: ['google'] },
    })

    expect(screen.getByText('Google')).toBeInTheDocument()
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /password/i }))
    await user.type(screen.getByLabelText('New password'), 'secret1')
    await user.type(screen.getByLabelText('Confirm new password'), 'secret2')
    await user.click(screen.getByRole('button', { name: 'Update password' }))
    expect(screen.getByRole('alert')).toHaveTextContent('do not match')

    await user.clear(screen.getByLabelText('Confirm new password'))
    await user.type(screen.getByLabelText('Confirm new password'), 'secret1')
    await user.click(screen.getByRole('button', { name: 'Update password' }))
    expect(mocks.updatePassword).toHaveBeenCalledWith('secret1')
  })

  it('wires Sign out and requires matching email before deleting account', async () => {
    const user = userEvent.setup()
    renderProfile()

    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(mocks.signOutWithGuard).toHaveBeenCalledWith('u1')

    await user.click(screen.getByRole('button', { name: /delete my account/i }))
    const confirmBtn = screen.getByRole('button', { name: 'Permanently delete account' })
    expect(confirmBtn).toBeDisabled()

    await user.type(screen.getByLabelText(/type/i), 'chef@forages.cv')
    expect(confirmBtn).toBeEnabled()
    await user.click(confirmBtn)
    expect(mocks.deleteMyAccount).toHaveBeenCalledTimes(1)
  })
})
