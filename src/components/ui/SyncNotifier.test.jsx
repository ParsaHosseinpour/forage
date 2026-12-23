import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, act } from '@testing-library/react'

const toast = vi.fn()
let droppedCallback
vi.mock('./toastContext', () => ({ useToast: () => toast }))
vi.mock('../../lib/syncEngine', () => ({
  onSyncDropped: (cb) => { droppedCallback = cb; return () => { droppedCallback = null } },
}))
import SyncNotifier from './SyncNotifier'
import { SYNCED_EVENT } from '../../hooks/useSyncManager'

beforeEach(() => { toast.mockClear(); droppedCallback = null })
const synced = (detail) => act(() => { window.dispatchEvent(new CustomEvent(SYNCED_EVENT, { detail })) })

describe('SyncNotifier', () => {
  it('tells the person when offline changes have synced', () => {
    render(<SyncNotifier />)
    synced({ done: 3 })
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ type: 'success', message: '3 offline changes synced.' }))
  })

  it('uses singular grammar for one change', () => {
    render(<SyncNotifier />)
    synced({ done: 1 })
    expect(toast.mock.calls[0][0].message).toBe('1 offline change synced.')
  })

  it('stays quiet when nothing was actually sent', () => {
    render(<SyncNotifier />)
    synced({ done: 0, dropped: 1 })
    expect(toast).not.toHaveBeenCalled()
  })

  it('names the item when a change had to be discarded', () => {
    render(<SyncNotifier />)
    act(() => droppedCallback({ type: 'fridge/insert', row: { name: 'Eggs' } }))
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: expect.stringContaining('Eggs') }))
  })

  it('still says something sensible when the item has no name', () => {
    render(<SyncNotifier />)
    act(() => droppedCallback({ type: 'fridge/delete', id: 'x' }))
    expect(toast.mock.calls[0][0].message).toContain('an item')
  })

  it('stops listening when removed', () => {
    const { unmount } = render(<SyncNotifier />)
    unmount()
    synced({ done: 2 })
    expect(toast).not.toHaveBeenCalled()
    expect(droppedCallback).toBeNull()
  })
})
