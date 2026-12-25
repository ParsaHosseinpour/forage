import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { matchVoiceCommand, useVoiceCommands, DEFAULT_COOLDOWN_MS, HEARD_DISPLAY_MS } from './useVoiceCommands'

function installSpeechRecognitionMock() {
  const instances = []

  class MockSpeechRecognition {
    constructor() {
      this.continuous = false
      this.interimResults = false
      this.lang = ''
      this.onstart = null
      this.onresult = null
      this.onerror = null
      this.onend = null
      this.start = vi.fn(() => {
        this.onstart?.()
      })
      this.stop = vi.fn()
      this.abort = vi.fn()
      instances.push(this)
    }

    emitFinal(transcript) {
      this.onresult?.({
        resultIndex: 0,
        results: [{ isFinal: true, 0: { transcript } }],
      })
    }

    emitError(error) {
      this.onerror?.({ error })
    }

    emitEnd() {
      this.onend?.()
    }
  }

  const original = window.SpeechRecognition
  const originalWebkit = window.webkitSpeechRecognition

  Object.defineProperty(window, 'SpeechRecognition', {
    configurable: true,
    value: MockSpeechRecognition,
  })
  Object.defineProperty(window, 'webkitSpeechRecognition', {
    configurable: true,
    value: undefined,
  })

  return {
    instances,
    restore() {
      Object.defineProperty(window, 'SpeechRecognition', {
        configurable: true,
        value: original,
      })
      Object.defineProperty(window, 'webkitSpeechRecognition', {
        configurable: true,
        value: originalWebkit,
      })
    },
  }
}

describe('matchVoiceCommand', () => {
  it('matches strict command words with word boundaries and ignores chatter', () => {
    expect(matchVoiceCommand('next')).toEqual({ command: 'next', word: 'next' })
    expect(matchVoiceCommand('Please continue!')).toEqual({ command: 'next', word: 'continue' })
    expect(matchVoiceCommand('go back')).toEqual({ command: 'back', word: 'back' })
    expect(matchVoiceCommand('previous step')).toEqual({ command: 'back', word: 'previous' })
    expect(matchVoiceCommand('repeat')).toEqual({ command: 'repeat', word: 'repeat' })
    expect(matchVoiceCommand('read it again')).toEqual({ command: 'repeat', word: 'again' })
    expect(matchVoiceCommand('pause')).toEqual({ command: 'pause', word: 'pause' })
    expect(matchVoiceCommand('stop')).toEqual({ command: 'pause', word: 'stop' })
    expect(matchVoiceCommand('read')).toEqual({ command: 'play', word: 'read' })
    expect(matchVoiceCommand('play')).toEqual({ command: 'play', word: 'play' })

    // Substring false positives and longer kitchen chatter must not trigger commands.
    expect(matchVoiceCommand('contextual')).toBeNull()
    expect(matchVoiceCommand('backpack')).toBeNull()
    expect(matchVoiceCommand('bread')).toBeNull()
    expect(matchVoiceCommand('playback')).toBeNull()
    expect(matchVoiceCommand('unstoppable')).toBeNull()
    expect(matchVoiceCommand('we can invite him back for dinner next weekend')).toBeNull()
  })
})

describe('useVoiceCommands', () => {
  let mock = null

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    mock?.restore()
    mock = null
  })

  it('reports unsupported cleanly when SpeechRecognition is absent', () => {
    const { result } = renderHook(() => useVoiceCommands({ isSpeaking: false, onCommand: vi.fn() }))
    expect(result.current.isSupported).toBe(false)
    expect(result.current.enabled).toBe(false)
  })

  it('runs only when enabled, enforces cooldown debounce, and clears heard confirmation', () => {
    mock = installSpeechRecognitionMock()
    const onCommand = vi.fn()
    const { result } = renderHook(() => useVoiceCommands({ isSpeaking: false, onCommand }))

    expect(result.current.isSupported).toBe(true)
    expect(mock.instances).toHaveLength(0)

    act(() => {
      result.current.toggle()
    })
    expect(result.current.enabled).toBe(true)
    expect(result.current.listening).toBe(true)
    expect(mock.instances).toHaveLength(1)
    expect(mock.instances[0].continuous).toBe(true)
    expect(mock.instances[0].interimResults).toBe(false)
    expect(mock.instances[0].lang).toBe('en-US')

    act(() => {
      mock.instances[0].emitFinal('next')
      // Immediate duplicate within cooldown should be ignored.
      mock.instances[0].emitFinal('next')
    })
    expect(onCommand).toHaveBeenCalledTimes(1)
    expect(onCommand).toHaveBeenCalledWith('next', 'next')
    expect(result.current.lastHeard).toBe('next')

    // After cooldown expires, a new command fires cleanly.
    act(() => {
      vi.advanceTimersByTime(DEFAULT_COOLDOWN_MS + 10)
      mock.instances[0].emitFinal('go back')
    })
    expect(onCommand).toHaveBeenCalledTimes(2)
    expect(onCommand).toHaveBeenLastCalledWith('back', 'back')
    expect(result.current.lastHeard).toBe('back')

    // Heard flash clears after ~1.5s.
    act(() => {
      vi.advanceTimersByTime(HEARD_DISPLAY_MS)
    })
    expect(result.current.lastHeard).toBeNull()
  })

  it('pauses recognition while isSpeaking is true and resumes after speech ends', () => {
    mock = installSpeechRecognitionMock()
    const onCommand = vi.fn()
    const { result, rerender } = renderHook(
      ({ isSpeaking }) => useVoiceCommands({ isSpeaking, onCommand }),
      { initialProps: { isSpeaking: false } },
    )

    act(() => {
      result.current.enable()
    })
    const first = mock.instances[0]
    expect(result.current.listening).toBe(true)

    rerender({ isSpeaking: true })
    expect(first.abort).toHaveBeenCalledTimes(1)
    expect(result.current.listening).toBe(false)
    expect(result.current.pausedForSpeech).toBe(true)

    // Speaking ends — brief delay protects against trailing room echo before resuming.
    rerender({ isSpeaking: false })
    expect(mock.instances).toHaveLength(1)

    act(() => {
      vi.advanceTimersByTime(250)
    })
    expect(mock.instances).toHaveLength(2)
    expect(result.current.listening).toBe(true)
    expect(result.current.pausedForSpeech).toBe(false)
  })

  it('handles no-speech with auto-restart, and shuts off cleanly on permission or network errors', () => {
    mock = installSpeechRecognitionMock()
    const { result } = renderHook(() => useVoiceCommands({ isSpeaking: false, onCommand: vi.fn() }))

    act(() => {
      result.current.enable()
    })
    const first = mock.instances[0]

    // no-speech stays enabled and restarts on onend.
    act(() => {
      first.emitError('no-speech')
      first.emitEnd()
    })
    expect(result.current.enabled).toBe(true)
    expect(result.current.error).toMatch(/No speech heard/i)

    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(mock.instances).toHaveLength(2)
    const second = mock.instances[1]

    // Permission denied disables voice commands cleanly with no restart loop.
    act(() => {
      second.emitError('not-allowed')
    })
    expect(result.current.enabled).toBe(false)
    expect(result.current.listening).toBe(false)
    expect(result.current.error).toMatch(/Microphone access denied/i)
    expect(second.abort).toHaveBeenCalledTimes(1)

    // User can re-enable later; network error also stops gracefully.
    act(() => {
      result.current.enable()
    })
    const third = mock.instances[2]
    act(() => {
      third.emitError('network')
    })
    expect(result.current.enabled).toBe(false)
    expect(result.current.error).toMatch(/internet connection/i)
    expect(third.abort).toHaveBeenCalledTimes(1)
  })

  it('aborts active recognition immediately on unmount', () => {
    mock = installSpeechRecognitionMock()
    const { result, unmount } = renderHook(() => useVoiceCommands({ isSpeaking: false, onCommand: vi.fn() }))

    act(() => {
      result.current.enable()
    })
    const instance = mock.instances[0]
    unmount()
    expect(instance.abort).toHaveBeenCalledTimes(1)
  })
})
