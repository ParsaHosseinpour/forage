/* External CSP-safe boot guard: recovers if a stale cached index.html fails
   to load the hashed entry bundle after a deploy (before React ErrorBoundary
   can mount). Never runs inline JS and never loops. */
(function () {
  var RELOAD_KEY = 'forage:boot-reload-at'
  var COOLDOWN_MS = 30000

  function renderFallback() {
    var root = document.getElementById('root')
    if (!root || root.childElementCount > 0) return

    var wrap = document.createElement('div')
    wrap.setAttribute('role', 'alert')
    wrap.style.cssText = 'min-height:100vh;display:grid;place-items:center;padding:24px;background:#FAFAF7;color:#2B2118;font-family:system-ui,-apple-system,sans-serif;text-align:center;'

    var box = document.createElement('div')
    box.style.cssText = 'max-width:340px;'

    var title = document.createElement('h1')
    title.textContent = 'Forage updated'
    title.style.cssText = 'font-size:24px;margin:0 0 8px;font-weight:700;'

    var msg = document.createElement('p')
    msg.textContent = 'A newer version is ready. Tap below to reload the app.'
    msg.style.cssText = 'font-size:15px;line-height:1.5;color:#6B6256;margin:0 0 20px;'

    var btn = document.createElement('button')
    btn.type = 'button'
    btn.textContent = 'Reload Forage'
    btn.style.cssText = 'padding:10px 22px;border-radius:9999px;border:2px solid #2B2118;background:#1E6B3E;color:#fff;font-size:15px;font-weight:700;cursor:pointer;box-shadow:0 3px 0 #2B2118;'
    btn.addEventListener('click', function () {
      try { sessionStorage.removeItem(RELOAD_KEY) } catch { /* ignore */ }
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
        navigator.serviceWorker.getRegistration().then(function (reg) {
          if (reg && reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' })
          if (reg && reg.update) reg.update().catch(function () {})
        }).catch(function () {}).finally(function () {
          window.location.reload()
        })
      } else {
        window.location.reload()
      }
    })

    box.appendChild(title)
    box.appendChild(msg)
    box.appendChild(btn)
    wrap.appendChild(box)
    root.appendChild(wrap)
  }

  function checkBoot() {
    if (window.__FORAGE_BOOTED__) return
    var root = document.getElementById('root')
    if (root && root.childElementCount > 0) return

    if (navigator.onLine === false) {
      renderFallback()
      return
    }

    var shouldReload = false
    try {
      var last = Number(sessionStorage.getItem(RELOAD_KEY) || 0)
      var now = Date.now()
      if (!Number.isFinite(last) || last === 0 || now - last >= COOLDOWN_MS) {
        sessionStorage.setItem(RELOAD_KEY, String(now))
        shouldReload = true
      }
    } catch {
      shouldReload = false
    }

    if (!shouldReload) {
      renderFallback()
      return
    }

    if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
      navigator.serviceWorker.getRegistration().then(function (reg) {
        if (reg && reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' })
        if (reg && reg.update) reg.update().catch(function () {})
      }).catch(function () {}).finally(function () {
        window.location.reload()
      })
      return
    }

    window.location.reload()
  }

  window.addEventListener('load', function () {
    setTimeout(checkBoot, 1500)
  })
})()
