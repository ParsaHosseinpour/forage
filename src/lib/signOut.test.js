import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./supabase', () => ({ signOut: vi.fn(() => Promise.resolve('signed out')) }))
import { signOut } from './supabase'
import { signOutWithGuard } from './signOut'
import { enqueue } from './outbox'

beforeEach(() => { vi.clearAllMocks(); vi.restoreAllMocks() })

describe('signOutWithGuard', () => {
  it('signs out straight away when nothing is waiting to sync', async () => {
    const confirm = vi.spyOn(window, 'confirm')
    await signOutWithGuard('u1')
    expect(confirm).not.toHaveBeenCalled()
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('warns before discarding unsynced changes, with the right grammar', async () => {
    enqueue('u1', { type: 'fridge/delete', id: 'a' })
    enqueue('u1', { type: 'fridge/delete', id: 'b' })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await signOutWithGuard('u1')
    expect(confirm.mock.calls[0][0]).toMatch(/2 changes that have not synced/)
    expect(confirm.mock.calls[0][0]).toMatch(/discard them/)
  })

  it('uses singular wording for one change', async () => {
    enqueue('u1', { type: 'fridge/delete', id: 'a' })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await signOutWithGuard('u1')
    expect(confirm.mock.calls[0][0]).toMatch(/1 change that has not synced/)
    expect(confirm.mock.calls[0][0]).toMatch(/discard it/)
  })

  it('stays signed in if the person cancels', async () => {
    enqueue('u1', { type: 'fridge/delete', id: 'a' })
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    await signOutWithGuard('u1')
    expect(signOut).not.toHaveBeenCalled()
  })

  it('signs out after the person confirms', async () => {
    enqueue('u1', { type: 'fridge/delete', id: 'a' })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await signOutWithGuard('u1')
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('only counts the signing-out account’s own changes', async () => {
    enqueue('someone-else', { type: 'fridge/delete', id: 'a' })
    const confirm = vi.spyOn(window, 'confirm')
    await signOutWithGuard('u1')
    expect(confirm).not.toHaveBeenCalled()
  })
})
