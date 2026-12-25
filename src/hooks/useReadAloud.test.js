import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { formatStepSpeechText, useReadAloud } from './useReadAloud'

function installSpeechMock() {
  const utterances = []
  const synth = {
    speak: vi.fn((u) => utterances.push(u)),
    cancel: vi.fn(),
    resume: vi.fn(),
    getVoices: vi.fn(() => [
      { name: 'French', lang: 'fr-FR', localService: true },
      { name: 'Samantha', lang: 'en-US', localService: true },
    ]),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }

  class MockUtterance {
    constructor(text) {
      this.text = text
      this.rate = 1
      this.pitch = 1
      this.lang = ''
      this.voice = null
      this.onstart = null
      this.onend = null
      this.onerror = null
    }
  }

  const originalSynth = window.speechSynthesis
  const originalUtterance = window.SpeechSynthesisUtterance

  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    value: synth,
  })
  Object.defineProperty(window, 'SpeechSynthesisUtterance', {
    configurable: true,
    value: MockUtterance,
  })

  return {
    synth,
    utterances,
    restore() {
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: originalSynth,
      })
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        configurable: true,
        value: originalUtterance,
      })
    },
  }
}

describe('formatStepSpeechText', () => {
  it('prefixes step number and expands temperatures, ranges, and fractions', () => {
    expect(formatStepSpeechText(2, 'Bake at 190°C for 12–15 minutes with ½ cup broth.')).toBe(
      'Step 2. Bake at 190 degrees Celsius for 12 to 15 minutes with half cup broth.',
    )
    expect(formatStepSpeechText(1, '   ')).toBe('')
  })
})

describe('useReadAloud', () => {
  let mock = null

  afterEach(() => {
    mock?.restore()
    mock = null
  })

  it('reports unsupported gracefully when Web Speech API is absent', () => {
    const { result } = renderHook(() => useReadAloud())
    expect(result.current.supported).toBe(false)
    expect(result.current.speaking).toBe(false)
    expect(result.current.speak('Hello')).toBe(false)
  })

  it('speaks with an English voice, ignores stale onend callbacks, and cancels on unmount', () => {
    mock = installSpeechMock()
    const { result, unmount } = renderHook(() => useReadAloud({ rate: 0.95 }))

    expect(result.current.supported).toBe(true)

    act(() => {
      result.current.speak('Step 1. Chop onions.')
    })
    expect(mock.synth.cancel).toHaveBeenCalledTimes(1)
    expect(mock.synth.resume).toHaveBeenCalledTimes(1)
    expect(mock.synth.speak).toHaveBeenCalledTimes(1)
    expect(result.current.speaking).toBe(true)
    expect(mock.utterances[0].voice?.lang).toBe('en-US')
    expect(mock.utterances[0].rate).toBe(0.95)

    // Starting a second utterance invalidates the first utterance's callbacks.
    act(() => {
      result.current.speak('Step 2. Saute onions.')
    })
    expect(result.current.speaking).toBe(true)

    act(() => {
      mock.utterances[0].onend?.()
    })
    expect(result.current.speaking).toBe(true)

    act(() => {
      mock.utterances[1].onend?.()
    })
    expect(result.current.speaking).toBe(false)

    act(() => {
      result.current.speak('Step 3. Serve warm.')
    })
    unmount()
    expect(mock.synth.cancel).toHaveBeenCalledTimes(4)
  })
})
