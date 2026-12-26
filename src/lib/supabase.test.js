import { describe, it, expect, vi } from 'vitest'

const { mockAuthSignOut } = vi.hoisted(() => ({
  mockAuthSignOut: vi.fn(() => Promise.resolve({ error: null })),
}))

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      signOut: mockAuthSignOut,
    },
  }),
}))

import { signOut } from './supabase'

describe('supabase.signOut', () => {
  it('signs out only the local browser session so OAuth MCP grants stay active', async () => {
    await signOut()
    expect(mockAuthSignOut).toHaveBeenCalledTimes(1)
    expect(mockAuthSignOut).toHaveBeenCalledWith({ scope: 'local' })
  })
})
