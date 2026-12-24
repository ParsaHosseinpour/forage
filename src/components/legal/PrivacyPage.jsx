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
          subtitle="Last updated December 23, 2026"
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
            <p className="mt-2 text-[16px]">Last updated December 23, 2026</p>
          </div>
        </header>
      )}

      <main className={`max-w-3xl mx-auto px-5 pt-4 ${user ? 'pb-28 md:pb-20' : 'pb-20'}`}>
        <section className="py-7">
          <p className="text-[18px] leading-relaxed">
            Forage only stores what it needs to track your fridge, match recipes, save your meal plans, and
            remember what you cooked. There are no ads, no analytics trackers, and your personal data is never sold.
          </p>
        </section>

        <Section title="What Forage stores">
          <p>When you create an account and use the app, Forage stores:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Account details:</strong> your email address and a hashed password (managed by Supabase Auth).</li>
            <li><strong>Profile preferences:</strong> optional display name, default servings, and default diet filter.</li>
            <li><strong>Kitchen data:</strong> fridge ingredients, pantry staples, saved recipes, shopping list ticks, meal plans, and cooking history (including meal types and ratings).</li>
          </ul>
        </Section>

        <Section title="Cookies and browser storage">
          <p>
            Forage does not set advertising, marketing, or analytics cookies. Instead, it uses your browser’s
            local storage and cache to stay fast and work offline:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Strictly necessary:</strong> your Supabase sign-in session token (<code>sb-*-auth-token</code>) and your saved cookie choice (<code>forage:v1:consent</code>).</li>
            <li><strong>Offline fridge storage (optional):</strong> a copy of your fridge items, pantry staples, and any unsynced edits (<code>forage:v1:&lt;user&gt;:*</code>) so the Fridge page works without internet. Signing out clears this data on that device.</li>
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
          <p>Forage relies on a small set of providers to run:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Supabase</strong> for sign-in and database hosting.</li>
            <li><strong>Google Sign-In</strong> (optional, only if you choose “Continue with Google”), which shares your Google account email and basic profile info with Supabase Auth to sign you in.</li>
            <li><strong>Vercel</strong> for web hosting and basic server/request logs.</li>
            <li><strong>Google Fonts</strong> (only if enabled in Cookie settings), which receives your IP address when fonts are requested.</li>
            <li><strong>External image hosts</strong> when a recipe displays a photo from its original dataset source.</li>
            <li><strong>Grocery search links</strong> (such as Instacart, Amazon, Walmart, or Google Shopping), which only open when you click them. Forage does not run those retailers’ tracking scripts.</li>
          </ul>
        </Section>

        <Section title="Account deletion and how long data is kept">
          <p>
            We keep your account data for as long as you keep your account open. You can delete it at any time
            from <strong>Profile → Delete account</strong> by typing your email address to confirm.
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Immediate deletion from the live app:</strong> deleting your account permanently removes your user account and all linked data (fridge, pantry staples, saved recipes, shopping ticks, meal plans, and cooking history) immediately from Forage’s active database, and clears offline data stored in that browser.</li>
            <li><strong>Temporary backup and legal retention:</strong> automated encrypted backups and infrastructure logs kept by our hosting providers (Supabase and Vercel) may retain residual copies for a limited period — typically <strong>up to 30 days</strong>, depending on the provider’s backup schedule — before they are automatically overwritten or deleted. Limited records may be kept longer only when required by law, to investigate security incidents, or to resolve disputes.</li>
            <li><strong>Other devices:</strong> if you are signed in on another phone or computer, sign out or clear browser storage on that device to remove any saved local copy.</li>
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
            Forage is not intended for children under 13 (or the minimum age required by law in your country),
            and we do not knowingly collect personal information from children.
          </p>
        </Section>

        <Section title="Changes and contact">
          <p>
            If how Forage handles data changes, this page and the date at the top will be updated.
            Forage is open source — you can review the code or reach the project owner via{' '}
            <a
              href="https://github.com/ParsaHosseinpour/forage"
              target="_blank"
              rel="noreferrer"
              className="font-semibold underline underline-offset-2"
              style={{ color: 'var(--brand)' }}
            >
              github.com/ParsaHosseinpour/forage
            </a>.
          </p>
        </Section>
      </main>
    </div>
  )
}
