import { Component } from 'react'

/**
 * Catches errors thrown while rendering so one broken screen cannot take the
 * whole app down. `resetKey` clears the error when it changes (for example on
 * navigation), so leaving a broken page recovers it.
 */
export default class ErrorBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('Forage hit an error while rendering:', error, info?.componentStack)
  }

  componentDidUpdate(prev) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null })
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <div role="alert" className={`${this.props.fullPage ? 'min-h-screen grid place-items-center' : ''} px-5 py-14`}>
        <div className="max-w-xl mx-auto">
          <h1 className="text-4xl mb-3">Something went wrong</h1>
          <p className="text-[17px] mb-6" style={{ color: 'var(--ink-muted)' }}>
            This part of Forage hit a problem. Your fridge and saved data are safe. Try again, and if it keeps happening, reload the page.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              onClick={() => this.setState({ error: null })}
              className="px-5 py-2.5 rounded-full text-[15px] font-bold border-2 border-[var(--ink)] bg-[var(--brand)] text-white shadow-[0_3px_0_var(--ink)] active:translate-y-[2px] active:shadow-[0_1px_0_var(--ink)]"
            >
              Try again
            </button>
            <button
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-full text-[15px] font-bold border-2 border-[var(--ink)] bg-[var(--surface)] text-[var(--ink)] shadow-[0_3px_0_var(--ink)] active:translate-y-[2px] active:shadow-[0_1px_0_var(--ink)]"
            >
              Reload the page
            </button>
          </div>
        </div>
      </div>
    )
  }
}
