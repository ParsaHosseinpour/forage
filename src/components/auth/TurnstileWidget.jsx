import { useEffect, useRef, useState } from 'react'

const TURNSTILE_SCRIPT_ID = 'forage-cloudflare-turnstile'
const TURNSTILE_SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

let scriptPromise = null

function loadTurnstileScript() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'))
  if (window.turnstile?.render) return Promise.resolve(window.turnstile)
  if (scriptPromise) return scriptPromise

  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById(TURNSTILE_SCRIPT_ID)
    if (existing) {
      existing.addEventListener('load', () => resolve(window.turnstile), { once: true })
      existing.addEventListener('error', () => {
        scriptPromise = null
        reject(new Error('Failed to load Turnstile script'))
      }, { once: true })
      return
    }

    const script = document.createElement('script')
    script.id = TURNSTILE_SCRIPT_ID
    script.src = TURNSTILE_SCRIPT_SRC
    script.async = true
    script.defer = true
    script.onload = () => {
      if (window.turnstile?.render) resolve(window.turnstile)
      else {
        scriptPromise = null
        reject(new Error('Turnstile API unavailable'))
      }
    }
    script.onerror = () => {
      scriptPromise = null
      script.remove()
      reject(new Error('Failed to load Turnstile script'))
    }
    document.head.appendChild(script)
  })

  return scriptPromise
}

/**
 * Lightweight, zero-dependency Cloudflare Turnstile widget.
 * Loads Cloudflare's script ONLY when mounted (i.e. on /login when
 * VITE_TURNSTILE_SITE_KEY is configured), adding zero bytes to /.
 */
export default function TurnstileWidget({ siteKey, resetKey = 0, onVerify }) {
  const containerRef = useRef(null)
  const widgetIdRef = useRef(null)
  const onVerifyRef = useRef(onVerify)
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    onVerifyRef.current = onVerify
  }, [onVerify])

  useEffect(() => {
    if (!siteKey) return undefined
    let active = true

    loadTurnstileScript()
      .then((turnstile) => {
        if (!active || !containerRef.current) return
        setLoadError(false)
        widgetIdRef.current = turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme: 'light',
          callback: (token) => {
            if (active) onVerifyRef.current?.(token || '')
          },
          'expired-callback': () => {
            if (active) onVerifyRef.current?.('')
          },
          'error-callback': () => {
            if (active) onVerifyRef.current?.('')
          },
        })
      })
      .catch(() => {
        if (active) {
          setLoadError(true)
          onVerifyRef.current?.('')
        }
      })

    return () => {
      active = false
      if (widgetIdRef.current !== null && window.turnstile?.remove) {
        try { window.turnstile.remove(widgetIdRef.current) } catch { /* ignore */ }
      }
      widgetIdRef.current = null
    }
  }, [siteKey])

  // Turnstile tokens are single-use: reset after each auth request finishes.
  useEffect(() => {
    if (resetKey === 0) return
    onVerifyRef.current?.('')
    if (widgetIdRef.current !== null && window.turnstile?.reset) {
      try { window.turnstile.reset(widgetIdRef.current) } catch { /* ignore */ }
    }
  }, [resetKey])

  if (!siteKey) return null

  return (
    <div className="pt-1">
      <div ref={containerRef} className="min-h-[65px] flex items-center" />
      {loadError && (
        <p className="text-xs mt-1" style={{ color: 'var(--danger)' }}>
          Verification couldn’t load. Check your connection or ad blocker and refresh.
        </p>
      )}
    </div>
  )
}
