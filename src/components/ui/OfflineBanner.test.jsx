import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('../../hooks/useOnlineStatus', () => ({ useOnlineStatus: vi.fn() }))
vi.mock('../../hooks/useSyncStatus', () => ({ useSyncStatus: vi.fn() }))
import { useOnlineStatus } from '../../hooks/useOnlineStatus'
import { useSyncStatus } from '../../hooks/useSyncStatus'
import OfflineBanner from './OfflineBanner'

const state = ({ online = true, pending = 0, syncing = false }) => {
  useOnlineStatus.mockReturnValue(online)
  useSyncStatus.mockReturnValue({ pending, syncing })
}
beforeEach(() => vi.resetAllMocks())

describe('OfflineBanner', () => {
  it('is hidden when online with nothing waiting', () => {
    state({})
    const { container } = render(<OfflineBanner userId="u" />)
    expect(container).toBeEmptyDOMElement()
  })

  it('says what still works offline inside the app', () => {
    state({ online: false })
    render(<OfflineBanner userId="u" />)
    expect(screen.getByRole('status')).toHaveTextContent(/offline/i)
    expect(screen.getByRole('status')).toHaveTextContent(/fridge and staples/i)
  })

  it('uses a plainer message outside the app (no account, no offline editing)', () => {
    state({ online: false })
    render(<OfflineBanner />)
    expect(screen.getByRole('status')).toHaveTextContent(/nothing can be saved/i)
  })

  it('counts changes waiting while offline, in the right grammar', () => {
    state({ online: false, pending: 1 })
    const { rerender } = render(<OfflineBanner userId="u" />)
    expect(screen.getByRole('status')).toHaveTextContent('1 change will sync when you reconnect')
    state({ online: false, pending: 3 })
    rerender(<OfflineBanner userId="u" />)
    expect(screen.getByRole('status')).toHaveTextContent('3 changes will sync when you reconnect')
  })

  it('shows progress while syncing', () => {
    state({ pending: 2, syncing: true })
    render(<OfflineBanner userId="u" />)
    expect(screen.getByRole('status')).toHaveTextContent('Syncing 2 changes')
  })

  it('shows a waiting count when online but not currently syncing', () => {
    state({ pending: 1, syncing: false })
    render(<OfflineBanner userId="u" />)
    expect(screen.getByRole('status')).toHaveTextContent('1 change waiting to sync')
  })
})
