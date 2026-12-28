import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import PageHeader from '../layout/PageHeader'
import Produce from '../ui/Produce'
import Button from '../ui/Button'
import { useCookieConsent } from '../ui/cookieConsentContext'

function Section({ title, children }) {
  return (
    <section className="py-7" style={{ borderTop: '1.5px solid var(--border)' }}>
      <h2 className="text-[28px] mb-3">{title}</h2>
      <div className="space-y-3 text-[16px] leading-relaxed" style={{ color: 'var(--ink)' }}>
        {children}
      </div>
    </section>
  )
}

export default function PrivacyPage({ user = null }) {
  const { openSettings } = useCookieConsent()

  useEffect(() => {
    document.title = 'Privacy policy · Forage'
  }, [])

  return (
    <div style={{ background: 'var(--bg)', color: 'var(--ink)' }} className="min-h-screen">
      {user ? (
        <PageHeader
          width="max-w-3xl"
          title="Privacy policy"
          subtitle="Last updated December 27, 2026"
          actions={
            <Link to="/profile" className="text-[15px] font-bold underline underline-offset-4">
              Back to profile
            </Link>
          }
        />
      ) : (
        <header style={{ background: 'var(--butter)', borderBottom: '2.5px solid var(--ink)' }}>
          <div className="max-w-3xl mx-auto px-5 py-6 sm:py-8">
            <div className="flex items-center justify-between gap-4 mb-6">
              <Link to="/" className="flex items-center gap-2" aria-label="Forage home">
                <Produce name="Tomatoes" size={30} />
                <span className="text-[28px] leading-none" style={{ fontFamily: 'var(--font-display)', letterSpacing: '-0.02em' }}>
                  forage
                </span>
              </Link>
              <Link to="/login" className="text-[15px] font-bold underline underline-offset-4">
                Sign in
              </Link>
            </div>
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-semibold mb-3 hover:underline">
              <ArrowLeft size={15} strokeWidth={2} /> Back to home
            </Link>
            <h1 className="text-4xl sm:text-6xl">Privacy policy</h1>
            <p className="mt-2 text-[16px]">Last updated December 27, 2026</p>
          </div>
        </header>
      )}

      <main className={`max-w-3xl mx-auto px-5 pt-4 ${user ? 'pb-28 md:pb-20' : 'pb-20'}`}>
        <section className="py-7">
          <p className="text-[18px] leading-relaxed">
            Forage — together with its companion label-checking app,{' '}
            <a
              href="https://check.forages.cv"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline underline-offset-2"
              style={{ color: 'var(--brand)' }}
            >
              Forage Check
            </a>{' '}
            (<code>check.forages.cv</code>) — only stores what it needs to track your fridge, match recipes,
            save your meal plans, and remember what you cooked. There are no ads, no cross-site tracking cookies,
            and your personal data is never sold.
          </p>
        </section>

        <Section title="What Forage stores">
          <p>When you create an account and use Forage (or sign in to Forage Check with the same account), our shared database stores:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Account details:</strong> your email address and a hashed password, or basic profile/provider ID if you use Google Sign-In (managed by Supabase Auth).</li>
            <li><strong>Profile preferences:</strong> optional display name, default servings, and default diet filter.</li>
            <li><strong>Kitchen data:</strong> fridge ingredients (<code>fridge_items</code>, including optional expiry dates — shared with Forage Check only when you choose to add a scanned item), pantry staples, saved recipes, private imported recipes you clip from links (stored only for your account with source URL credit), shopping list ticks, meal plans, and cooking history (including meal types and ratings).</li>
            <li><strong>Recipe problem reports (optional):</strong> when you submit “Report a problem” on a recipe, Forage stores the recipe ID, title, issue category, optional message, and your account ID (if signed in). For spam and rate-limit protection, it also stores a one-way SHA-256 hash derived from the request IP — never your raw IP address.</li>
          </ul>
        </Section>

        <Section title="Companion app: Forage Check (check.forages.cv)">
          <p>
            <a
              href="https://check.forages.cv"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline underline-offset-2"
              style={{ color: 'var(--brand)' }}
            >
              Forage Check
            </a>{' '}
            is our companion label-checking app. It shares the same Forage Supabase Auth accounts and can add
            items directly to your Forage <code>fridge_items</code> table when you choose to add one:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Scan history &amp; scan stats stay on your device:</strong> Forage Check keeps your scan history and scan stats strictly local in your browser (<code>localStorage</code>). They are never uploaded or tracked on a server.</li>
            <li><strong>Barcode lookups &amp; shared nutrition cache:</strong> barcode lookups run through a server-side proxy to Open Food Facts (ODbL) and cache only non-personal public product nutrition fields in <code>product_nutrition_cache</code> — zero personal information and zero user IDs.</li>
            <li><strong>No ads, no trackers, no third-party analytics:</strong> Forage Check runs no advertising, no tracking pixels, and no third-party analytics tools.</li>
            <li><strong>Informational only:</strong> nutrition, ingredient, and allergen details from Open Food Facts are informational only — always check the physical package for allergies and dietary needs.</li>
          </ul>
        </Section>

        <Section title="AI agent connections (optional MCP server)">
          <p>
            If you choose to connect an external AI app (such as Claude or ChatGPT) to Forage’s remote MCP endpoint
            (<code>forages.cv/api/mcp</code>), you explicitly approve access on the OAuth consent screen first:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Scoped access:</strong> the AI app receives an OAuth access token tied only to your account, allowing it to read and update your fridge, pantry staples, saved recipes, shopping list, and cooking history via Postgres Row Level Security.</li>
            <li><strong>No chat storage:</strong> Forage does not receive or store your AI chat history, uploaded receipt photos, or prompts. Anything you share with your AI app is governed by that provider’s privacy policy.</li>
            <li><strong>Revoking access:</strong> you can revoke the AI connection in your AI app or Supabase Auth sessions, and deleting your Forage account immediately stops all future access.</li>
          </ul>
        </Section>

        <Section title="Cook Mode: microphone and speech">
          <p>
            Cook Mode uses optional browser features designed for hands-free cooking. None of them send
            your audio or speech data to Forage’s servers:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Read aloud and Auto-read:</strong> uses your browser’s built-in text-to-speech (<code>speechSynthesis</code>) to speak recipe steps aloud. Forage does not use external voice APIs.</li>
            <li><strong>Voice commands (opt-in, off by default):</strong> only activates your microphone when you explicitly tap <strong>Voice commands</strong> inside Cook Mode. Listening pauses automatically while a step is being read aloud and shuts off immediately when you toggle it off or exit Cook Mode.</li>
            <li><strong>How audio is handled:</strong> Forage never records, uploads, stores, or analyzes your microphone audio. Some browsers (such as Chrome and Android) send audio to their own built-in speech recognition service (for example, Google) to turn short commands like “next”, “back”, “repeat”, “pause”, and “read” into text. You can revoke microphone access anytime in your browser settings.</li>
            <li><strong>Screen Wake Lock:</strong> keeps your screen awake while Cook Mode is open using your browser’s built-in Screen Wake Lock API, without storing or transmitting any data.</li>
          </ul>
        </Section>

        <Section title="Barcode scanning (optional)">
          <p>
            When you use <strong>Scan</strong> on the Fridge page, barcode decoding happens entirely on your device:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Photos stay on your device:</strong> the picture you take or pick is decoded locally in your browser using a self-hosted scanner module (<code>zxing-wasm</code>) and is never uploaded to Forage or Open Food Facts.</li>
            <li><strong>Product lookup:</strong> only the numeric EAN or UPC barcode digits are sent to Forage’s authenticated <code>/api/barcode</code> endpoint to check product details via Open Food Facts (ODbL).</li>
            <li><strong>Shared product cache:</strong> non-personal product catalog details (name, size, brand, category tags) may be cached in Forage’s shared database so repeat scans are faster and stay within Open Food Facts’ rate limits. No user ID, photo, or IP address is stored in that cache.</li>
            <li><strong>Informational only:</strong> barcode and product details are informational only — always check the physical package for allergies and dietary needs.</li>
          </ul>
        </Section>

        <Section title="Cookies and browser storage">
          <p>
            Forage does not set advertising, marketing, or analytics cookies. Instead, it uses your browser’s
            local storage and cache to stay fast and work offline:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Strictly necessary:</strong> your Supabase sign-in session token (<code>sb-*-auth-token</code>) and your saved cookie choice (<code>forage:v1:consent</code>).</li>
            <li><strong>Display preference:</strong> your selected shopping region (<code>forage:v1:store-region</code>, CA or US).</li>
            <li><strong>Offline fridge &amp; planner storage (optional):</strong> a copy of your fridge items, pantry staples, meal plan, and any unsynced edits (<code>forage:v1:&lt;user&gt;:*</code>) so Forage works without internet. Signing out clears this data on that device.</li>
            <li><strong>Forage Check local storage:</strong> in <code>check.forages.cv</code>, scan history and scan stats remain strictly in that browser’s <code>localStorage</code> and are never uploaded.</li>
            <li><strong>App shell cache:</strong> pages, styles, and icons saved by the service worker so Forage opens offline. Personal database responses are never placed in the service worker cache.</li>
            <li><strong>Google Fonts (optional):</strong> font stylesheets and files cached after loading Young Serif and Albert Sans from Google Fonts.</li>
          </ul>
          <div className="pt-2">
            <Button size="sm" variant="secondary" onClick={openSettings}>
              Manage cookie settings
            </Button>
          </div>
        </Section>

        <Section title="Third-party services">
          <p>Forage (and Forage Check where noted) relies on a small set of providers to run:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Supabase</strong> for shared sign-in across Forage and Forage Check (including optional OAuth 2.1 tokens for AI agents), database hosting, and Storage for original Iranian recipe photos.</li>
            <li><strong>Resend</strong> (connected to Supabase Auth) to deliver account emails such as sign-up confirmation and password reset links.</li>
            <li><strong>Google Sign-In</strong> (optional, only if you choose “Continue with Google”), which shares your Google account email and basic profile info with Supabase Auth to sign you in.</li>
            <li><strong>Cloudflare Turnstile</strong> (auth bot protection on sign-in, sign-up, and password-reset screens when enabled) to prevent automated abuse without image puzzles.</li>
            <li><strong>Vercel</strong> for web hosting and basic server/request logs. On <code>forages.cv</code>, Forage also uses cookieless <strong>Web Analytics &amp; Speed Insights</strong> (aggregate pageviews, referrers, device type, and load-speed metrics without cookies or cross-site tracking). <strong>Forage Check</strong> (<code>check.forages.cv</code>) has no ads, no trackers, and no third-party analytics.</li>
            <li><strong>Open Food Facts</strong> (used server-side when you scan or type a barcode in Forage or Forage Check), which receives only the barcode digits from the server proxy to return public product and nutrition info (licensed under ODbL). Informational only — always check the physical package for allergies and dietary needs.</li>
            <li><strong>Google Fonts</strong> (only if enabled in Cookie settings), which receives your IP address when fonts are requested.</li>
            <li><strong>External image hosts</strong> (<code>www.themealdb.com</code> and <code>img.sndimg.com</code>) when a recipe displays a photo from its original dataset source.</li>
            <li><strong>Grocery search links</strong> (Instacart and Amazon), which only open when you click them. Forage does not load those retailers’ scripts or run their trackers.</li>
            <li><strong>AI agents you authorize</strong> (optional, such as Claude or ChatGPT), only if you connect them via OAuth 2.1 on <code>/oauth/consent</code>.</li>
            <li><strong>Your browser’s speech provider</strong> (only if you turn on Voice commands in Cook Mode), which handles speech-to-text recognition according to your browser vendor’s privacy policy.</li>
            <li><strong>PingJar</strong> (<a href="https://pingjar.vercel.app/status/forage" target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2" style={{ color: 'var(--brand)' }}>public status page</a>) is a separate, isolated uptime monitor that only checks the public <code>https://forages.cv/api/health</code> endpoint. It does <strong>not</strong> share Forage’s database, Supabase project, auth accounts, or user data (only Forage Check shares those with Forage).</li>
          </ul>
        </Section>

        <Section title="Account deletion and how long data is kept">
          <p>
            We keep your account data for as long as you keep your account open. You can delete it at any time
            from <strong>Profile → Delete account</strong> by typing your email address to confirm.
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Immediate deletion from the live apps:</strong> deleting your account permanently removes your shared Forage / Forage Check user account and all linked data (profile, fridge, pantry staples, saved recipes, private imported recipes, shopping ticks, meal plans, and cooking history) immediately from the active database, and clears offline data stored in that browser.</li>
            <li><strong>Recipe problem reports:</strong> any recipe issue reports you submitted have your account ID and anti-spam IP hash cleared immediately upon account deletion, leaving only the anonymous recipe feedback.</li>
            <li><strong>Temporary backup and legal retention:</strong> automated encrypted backups and infrastructure logs kept by our hosting providers (Supabase and Vercel) may retain residual copies for a limited period — typically <strong>up to 30 days</strong>, depending on the provider’s backup schedule — before they are automatically overwritten or deleted. Limited records may be kept longer only when required by law, to investigate security incidents, or to resolve disputes.</li>
            <li><strong>Other devices &amp; Forage Check local data:</strong> if you are signed in on another phone or computer, sign out or clear browser storage on that device to remove any saved local copy (including local scan history and stats inside Forage Check).</li>
          </ul>
        </Section>

        <Section title="Your privacy rights">
          <p>
            You can view, edit, and delete your data directly inside Forage, and change your optional cookie and
            storage settings at any time. Depending on where you live — including under Canada’s PIPEDA, the
            EU/UK GDPR, or California’s CCPA/CPRA — you may also have the right to request access to, correction
            of, or deletion of your personal data, to withdraw consent, and to lodge a complaint with your local
            privacy regulator.
          </p>
        </Section>

        <Section title="Children">
          <p>
            Forage and Forage Check are not intended for children under 13 (or the minimum age required by law in
            your country), and we do not knowingly collect personal information from children.
          </p>
        </Section>

        <Section title="Changes and contact">
          <p>
            If how Forage or Forage Check handles data changes, this page and the date at the top will be updated.
            Both projects are open source — you can review the code or reach the project owner via{' '}
            <a
              href="https://github.com/ParsaHosseinpour/forage"
              target="_blank"
              rel="noreferrer"
              className="font-semibold underline underline-offset-2"
              style={{ color: 'var(--brand)' }}
            >
              github.com/ParsaHosseinpour/forage
            </a>{' '}
            and{' '}
            <a
              href="https://github.com/ParsaHosseinpour/forage-check"
              target="_blank"
              rel="noreferrer"
              className="font-semibold underline underline-offset-2"
              style={{ color: 'var(--brand)' }}
            >
              github.com/ParsaHosseinpour/forage-check
            </a>.
          </p>
        </Section>
      </main>
    </div>
  )
}
