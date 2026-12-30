import { useState, useEffect, useRef } from 'react'
import { clearUserData } from '../lib/outbox'
import { clearRecipesViewCache } from '../lib/recipesViewCache'

function hasAuthParamsInUrl() {
  if (typeof window === 'undefined') return false
  const { hash = '', search = '' } = window.location
  const combined = `${hash}&${search}`
  return /(?:^|[?#&])(?:access_token|refresh_token|code)=|type=recovery/i.test(combined)
}

function isSupabaseTokenKey(key) {
  return typeof key === 'string' && key.startsWith('sb-') && key.includes('-auth-token')
}

export function hasPotentialAuthSession() {
  if (typeof window === 'undefined') return false
  if (hasAuthParamsInUrl()) return true
  try {
    for (let i = 0; i < localStorage.length; i++) {
      if (isSupabaseTokenKey(localStorage.key(i))) return true
    }
  } catch { /* storage blocked */ }
  return false
}

/**
 * Auth state hook that keeps `@supabase/supabase-js` out of the signed-out
 * landing page's initial critical path.
 *
 * - If a Supabase token exists in localStorage or the URL carries an OAuth /
 *   recovery callback, `loading` starts `true` and Supabase loads immediately.
 * - For brand-new signed-out visitors on `/`, `loading` starts `false` so the
 *   hero paints on frame 1 with zero `LoadingScreen` flash and zero Supabase JS
 *   downloaded until they navigate to `/login` (or sign in in another tab).
 */
export function useAuth(pathname = '/') {
  const [hasSessionHint, setHasSessionHint] = useState(hasPotentialAuthSession)
  const [user, setUser]                     = useState(null)
  const [loading, setLoading]               = useState(hasSessionHint)
  const [passwordRecovery, setPasswordRecovery] = useState(false)
  const lastUserId = useRef(null)
  const authStartedRef = useRef(false)

  const shouldLoadAuth = hasSessionHint || pathname === '/login' || pathname === '/oauth/consent'

  // Pick up sign-in/sign-out performed in another browser tab while idling on `/`.
  useEffect(() => {
    const onStorage = (e) => {
      if (isSupabaseTokenKey(e.key) && e.newValue) {
        setHasSessionHint(true)
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  useEffect(() => {
    if (!shouldLoadAuth || authStartedRef.current) return undefined
    authStartedRef.current = true
    let active = true
    let subscription = null

    import('../lib/supabase').then(({ supabase }) => {
      if (!active) return

      supabase.auth.getSession().then(({ data: { session } }) => {
        if (!active) return
        lastUserId.current = session?.user?.id ?? null
        setUser(session?.user ?? null)
        setLoading(false)
      }).catch(() => {
        if (!active) return
        setLoading(false)
      })

      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        if (!active) return
        if (event === 'SIGNED_OUT') {
          clearUserData(lastUserId.current)
          clearRecipesViewCache(lastUserId.current)
          lastUserId.current = null
        } else {
          lastUserId.current = session?.user?.id ?? lastUserId.current
        }
        setUser(session?.user ?? null)
        if (event === 'PASSWORD_RECOVERY') {
          setPasswordRecovery(true)
        }
      })
      subscription = data?.subscription ?? null
    }).catch(() => {
      if (!active) return
      authStartedRef.current = false
      setLoading(false)
    })

    return () => {
      active = false
      subscription?.unsubscribe()
    }
  }, [shouldLoadAuth])

  const clearPasswordRecovery = () => setPasswordRecovery(false)

  return { user, loading, passwordRecovery, clearPasswordRecovery }
}
