import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import CookMode from './CookMode'

const steps = [
  { number: 1, step: 'Saute onions for 5 minutes until soft.', equipment: [{ name: 'skillet' }] },
  { number: 2, step: 'Simmer the stew gently for 20 seconds to warm through.', equipment: [] },
]

const ingredients = [
  { name: 'onion', display: '2 onions' },
  { name: 'olive oil', display: '2 tbsp olive oil' },
]

describe('CookMode', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('navigates between steps, toggles ingredient checklist, and invokes onFinishCook on the final step', () => {
    const onClose = vi.fn()
    const onFinishCook = vi.fn()

    render(
      <CookMode
        title="Test Stew"
        steps={steps}
        ingredients={ingredients}
        onClose={onClose}
        onFinishCook={onFinishCook}
      />
    )

    const dialog = screen.getByRole('dialog', { name: 'Cook mode: Test Stew' })
    expect(dialog).toBeInTheDocument()
    expect(dialog.parentElement).toBe(document.body)
    expect(screen.getByText('Saute onions for 5 minutes until soft.')).toBeInTheDocument()
    expect(screen.getByText('skillet')).toBeInTheDocument()

    // Open ingredients drawer & check off an item
    fireEvent.click(screen.getByRole('button', { name: 'Toggle ingredients checklist' }))
    const onionBtn = screen.getByRole('button', { name: '2 onions' })
    fireEvent.click(onionBtn)
    expect(onionBtn).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Back to step 1' }))

    // Advance to final step via Next step
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }))
    expect(screen.getByText('Simmer the stew gently for 20 seconds to warm through.')).toBeInTheDocument()

    // Finish invokes onFinishCook
    fireEvent.click(screen.getByRole('button', { name: 'I cooked this' }))
    expect(onFinishCook).toHaveBeenCalledTimes(1)
  })

  it('starts auto-detected timers, keeps them running across steps, and alerts when finished', () => {
    render(
      <CookMode
        title="Test Stew"
        steps={steps}
        ingredients={ingredients}
        onClose={vi.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Start 5 min timer' }))
    expect(screen.getByLabelText('Active cooking timers')).toHaveTextContent('5:00')

    // Move to step 2 — timer stays visible and keeps ticking
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }))
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(screen.getByLabelText('Active cooking timers')).toHaveTextContent('4:57')

    // Pause timer
    fireEvent.click(screen.getByRole('button', { name: 'Pause 5 min timer' }))
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(screen.getByLabelText('Active cooking timers')).toHaveTextContent('4:57')

    // Start short 20 sec timer on step 2 and let it complete
    fireEvent.click(screen.getByRole('button', { name: 'Start 20 sec timer' }))
    act(() => {
      vi.advanceTimersByTime(20_000)
    })
    expect(screen.getByLabelText('Active cooking timers')).toHaveTextContent('Done!')
  })

  it('closes on Escape and navigates via Arrow keys', () => {
    const onClose = vi.fn()
    render(
      <CookMode
        title="Test Stew"
        steps={steps}
        ingredients={ingredients}
        onClose={onClose}
      />
    )

    fireEvent.keyDown(document, { key: 'ArrowRight' })
    expect(screen.getByText('Simmer the stew gently for 20 seconds to warm through.')).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'ArrowLeft' })
    expect(screen.getByText('Saute onions for 5 minutes until soft.')).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('hides Read aloud controls when Web Speech API is unavailable', () => {
    render(
      <CookMode
        title="Test Stew"
        steps={steps}
        ingredients={ingredients}
        onClose={vi.fn()}
      />
    )
    expect(screen.queryByRole('button', { name: 'Read step aloud' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Auto-read' })).not.toBeInTheDocument()
  })

  it('reads the current step aloud, stops on request, and auto-reads on step changes', () => {
    const spokenTexts = []
    const synth = {
      speak: vi.fn((u) => spokenTexts.push(u.text)),
      cancel: vi.fn(),
      resume: vi.fn(),
      getVoices: vi.fn(() => [{ name: 'Samantha', lang: 'en-US', localService: true }]),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }
    class MockUtterance {
      constructor(text) {
        this.text = text
      }
    }

    const originalSynth = window.speechSynthesis
    const originalUtterance = window.SpeechSynthesisUtterance
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: synth })
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: MockUtterance })

    try {
      const onClose = vi.fn()
      render(
        <CookMode
          title="Test Stew"
          steps={steps}
          ingredients={ingredients}
          onClose={onClose}
        />
      )

      fireEvent.click(screen.getByRole('button', { name: 'Read step aloud' }))
      expect(spokenTexts).toEqual(['Step 1. Saute onions for 5 minutes until soft.'])
      expect(screen.getByRole('button', { name: 'Stop reading step aloud' })).toHaveAttribute('aria-pressed', 'true')

      fireEvent.click(screen.getByRole('button', { name: 'Stop reading step aloud' }))
      expect(screen.getByRole('button', { name: 'Read step aloud' })).toHaveAttribute('aria-pressed', 'false')

      // Enabling Auto-read speaks immediately and advances to reading Step 2 on Next step.
      fireEvent.click(screen.getByRole('button', { name: 'Auto-read' }))
      expect(spokenTexts).toEqual([
        'Step 1. Saute onions for 5 minutes until soft.',
        'Step 1. Saute onions for 5 minutes until soft.',
      ])

      fireEvent.click(screen.getByRole('button', { name: 'Next step' }))
      expect(spokenTexts[2]).toBe('Step 2. Simmer the stew gently for 20 seconds to warm through.')

      const cancelBeforeDone = synth.cancel.mock.calls.length
      fireEvent.click(screen.getByRole('button', { name: 'Done cooking' }))
      expect(synth.cancel.mock.calls.length).toBeGreaterThan(cancelBeforeDone)
      expect(onClose).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: originalSynth })
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: originalUtterance })
    }
  })

  it('hides Voice commands toggle when SpeechRecognition is unavailable', () => {
    render(
      <CookMode
        title="Test Stew"
        steps={steps}
        ingredients={ingredients}
        onClose={vi.fn()}
      />
    )
    expect(screen.queryByRole('button', { name: 'Voice commands' })).not.toBeInTheDocument()
  })

  it('enables opt-in Voice commands, navigates steps, flashes heard confirmation, and aborts on unmount', () => {
    const instances = []
    class MockRecognition {
      constructor() {
        this.onstart = null
        this.onresult = null
        this.onerror = null
        this.onend = null
        this.start = vi.fn(() => this.onstart?.())
        this.abort = vi.fn()
        instances.push(this)
      }
      emitFinal(transcript) {
        this.onresult?.({
          resultIndex: 0,
          results: [{ isFinal: true, 0: { transcript } }],
        })
      }
    }

    const original = window.SpeechRecognition
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: MockRecognition })

    try {
      const { unmount } = render(
        <CookMode
          title="Test Stew"
          steps={steps}
          ingredients={ingredients}
          onClose={vi.fn()}
        />
      )

      const toggleBtn = screen.getByRole('button', { name: 'Voice commands' })
      expect(toggleBtn).toHaveAttribute('aria-pressed', 'false')
      expect(instances).toHaveLength(0)

      fireEvent.click(toggleBtn)
      expect(toggleBtn).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByText('Listening · \u201cnext\u201d, \u201cback\u201d, \u201crepeat\u201d, \u201cpause\u201d')).toBeInTheDocument()

      act(() => {
        instances[0].emitFinal('next')
      })
      expect(screen.getByText('Simmer the stew gently for 20 seconds to warm through.')).toBeInTheDocument()
      expect(screen.getByText('Heard: \u201cnext\u201d')).toBeInTheDocument()

      unmount()
      expect(instances[0].abort).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: original })
    }
  })

  it('restores document.body scrolling when Cook Mode closes', () => {
    document.body.style.overflow = ''
    const { unmount } = render(
      <CookMode
        title="Test Stew"
        steps={steps}
        ingredients={ingredients}
        onClose={vi.fn()}
      />
    )
    expect(document.body.style.overflow).toBe('hidden')
    unmount()
    expect(document.body.style.overflow).toBe('')
  })
})
