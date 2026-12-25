import { useState, useEffect, useRef, useCallback } from 'react'

export const DEFAULT_COOLDOWN_MS = 1200
export const HEARD_DISPLAY_MS = 1500
const DEFAULT_RESUME_DELAY_MS = 250
const DEFAULT_RESTART_DELAY_MS = 150
const MAX_UTTERANCE_WORDS = 4

const COMMAND_PATTERNS = [
  { command: 'pause', regex: /\b(pause|stop)\b/i },
  { command: 'next', regex: /\b(next|continue)\b/i },
  { command: 'back', regex: /\b(back|previous)\b/i },
  { command: 'repeat', regex: /\b(repeat|again)\b/i },
  { command: 'play', regex: /\b(read|play)\b/i },
]

function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null
  return window.SpeechRecognition || window.webkitSpeechRecognition || null
}

/**
 * Matches a short spoken transcript against the strict Cook Mode command map.
 * Uses word-boundary checks and a max word count so ambient chatter doesn't misfire.
 */
export function matchVoiceCommand(transcript = '') {
  const cleaned = String(transcript)
    .replace(/[.,!?;:"'()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (!cleaned) return null
  const wordCount = cleaned.split(' ').length
  if (wordCount > MAX_UTTERANCE_WORDS) return null

  for (const entry of COMMAND_PATTERNS) {
    const match = cleaned.match(entry.regex)
    if (match) {
      return { command: entry.command, word: match[1].toLowerCase() }
    }
  }
  return null
}

/**
 * Opt-in continuous voice commands hook for Cook Mode powered by the browser's
 * built-in SpeechRecognition / webkitSpeechRecognition API.
 *
 * - Disabled by default; only activates the mic when enabled by the user.
 * - Automatically pauses while `isSpeaking` is true so TTS never triggers commands.
 * - Applies a ~1.2s cooldown after executing a command to prevent double-triggers.
 * - Aborts recognition immediately on disable or unmount so the mic turns off right away.
 */
export function useVoiceCommands({
  isSpeaking = false,
  onCommand,
  cooldownMs = DEFAULT_COOLDOWN_MS,
  resumeDelayMs = DEFAULT_RESUME_DELAY_MS,
} = {}) {
  const isSupported = Boolean(getSpeechRecognitionCtor())

  const [enabled, setEnabled] = useState(false)
  const [listening, setListening] = useState(false)
  const [lastHeard, setLastHeard] = useState(null)
  const [error, setError] = useState(null)

  const enabledRef = useRef(enabled)
  const isSpeakingRef = useRef(isSpeaking)
  const onCommandRef = useRef(onCommand)
  const recognitionRef = useRef(null)
  const fatalErrorRef = useRef(false)
  const restartTimerRef = useRef(null)
  const heardTimerRef = useRef(null)
  const lastCommandAtRef = useRef(0)
  const mountedRef = useRef(true)
  const wasSpeakingRef = useRef(isSpeaking)

  useEffect(() => {
    enabledRef.current = enabled
  }, [enabled])

  useEffect(() => {
    isSpeakingRef.current = isSpeaking
  }, [isSpeaking])

  useEffect(() => {
    onCommandRef.current = onCommand
  }, [onCommand])

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current)
      restartTimerRef.current = null
    }
  }, [])

  const clearHeardTimer = useCallback(() => {
    if (heardTimerRef.current) {
      clearTimeout(heardTimerRef.current)
      heardTimerRef.current = null
    }
  }, [])

  const teardownRecognition = useCallback(() => {
    clearRestartTimer()
    const instance = recognitionRef.current
    recognitionRef.current = null
    if (instance) {
      instance.onstart = null
      instance.onresult = null
      instance.onerror = null
      instance.onend = null
      try {
        if (typeof instance.abort === 'function') {
          instance.abort()
        } else {
          instance.stop?.()
        }
      } catch {
        // Ignore browser errors when tearing down an already-stopped instance.
      }
    }
    if (mountedRef.current) setListening(false)
  }, [clearRestartTimer])

  const startRecognitionRef = useRef(null)

  const startRecognition = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor || !mountedRef.current) return
    if (!enabledRef.current || isSpeakingRef.current || fatalErrorRef.current) return
    if (recognitionRef.current) return

    clearRestartTimer()

    let recognition
    try {
      recognition = new Ctor()
    } catch {
      fatalErrorRef.current = true
      setError('Could not start voice commands on this browser.')
      setEnabled(false)
      setListening(false)
      return
    }

    recognition.continuous = true
    recognition.interimResults = false
    recognition.lang = 'en-US'
    recognitionRef.current = recognition

    recognition.onstart = () => {
      if (!mountedRef.current || recognitionRef.current !== recognition) return
      setListening(true)
    }

    recognition.onresult = (event) => {
      if (!mountedRef.current || recognitionRef.current !== recognition) return
      if (!enabledRef.current || isSpeakingRef.current) return

      const startIndex = typeof event?.resultIndex === 'number' ? event.resultIndex : 0
      const results = event?.results || []

      for (let i = startIndex; i < results.length; i += 1) {
        const result = results[i]
        if (!result?.isFinal) continue
        const transcript = result[0]?.transcript || ''
        const matched = matchVoiceCommand(transcript)
        if (!matched) continue

        const now = Date.now()
        if (now - lastCommandAtRef.current < cooldownMs) continue
        lastCommandAtRef.current = now

        setError(null)
        setLastHeard(matched.word)
        clearHeardTimer()
        heardTimerRef.current = setTimeout(() => {
          if (mountedRef.current) setLastHeard(null)
        }, HEARD_DISPLAY_MS)

        onCommandRef.current?.(matched.command, matched.word)
        break
      }
    }

    recognition.onerror = (event) => {
      if (!mountedRef.current || recognitionRef.current !== recognition) return
      const code = event?.error

      if (code === 'aborted') return

      if (code === 'no-speech') {
        setError('No speech heard — still listening.')
        return
      }

      if (code === 'not-allowed' || code === 'permission-denied' || code === 'service-not-allowed') {
        fatalErrorRef.current = true
        enabledRef.current = false
        setError('Microphone access denied. Check browser permissions.')
        setEnabled(false)
        setListening(false)
        teardownRecognition()
        return
      }

      if (code === 'network') {
        fatalErrorRef.current = true
        enabledRef.current = false
        setError('Voice commands need an internet connection.')
        setEnabled(false)
        setListening(false)
        teardownRecognition()
        return
      }

      if (code === 'audio-capture') {
        fatalErrorRef.current = true
        enabledRef.current = false
        setError('No microphone detected on this device.')
        setEnabled(false)
        setListening(false)
        teardownRecognition()
        return
      }

      fatalErrorRef.current = true
      enabledRef.current = false
      setError('Voice commands paused unexpectedly. Tap to retry.')
      setEnabled(false)
      setListening(false)
      teardownRecognition()
    }

    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return
      recognitionRef.current = null
      if (!mountedRef.current) return
      setListening(false)

      if (enabledRef.current && !isSpeakingRef.current && !fatalErrorRef.current) {
        clearRestartTimer()
        restartTimerRef.current = setTimeout(() => {
          restartTimerRef.current = null
          startRecognitionRef.current?.()
        }, DEFAULT_RESTART_DELAY_MS)
      }
    }

    try {
      recognition.start()
    } catch {
      recognitionRef.current = null
      fatalErrorRef.current = true
      enabledRef.current = false
      setError('Could not start voice commands. Tap to retry.')
      setEnabled(false)
      setListening(false)
    }
  }, [clearRestartTimer, clearHeardTimer, cooldownMs, teardownRecognition])

  useEffect(() => {
    startRecognitionRef.current = startRecognition
  }, [startRecognition])

  // Start/pause/stop recognition cleanly when `enabled` or `isSpeaking` changes.
  useEffect(() => {
    const wasSpeaking = wasSpeakingRef.current
    wasSpeakingRef.current = isSpeaking

    if (!isSupported || !enabled) {
      teardownRecognition()
      return undefined
    }

    if (isSpeaking) {
      teardownRecognition()
      return undefined
    }

    if (fatalErrorRef.current) return undefined

    // After TTS finishes, wait briefly so trailing speaker echo doesn't trigger a command.
    if (wasSpeaking && resumeDelayMs > 0) {
      clearRestartTimer()
      restartTimerRef.current = setTimeout(() => {
        restartTimerRef.current = null
        startRecognition()
      }, resumeDelayMs)
      return clearRestartTimer
    }

    startRecognition()
    return undefined
  }, [isSupported, enabled, isSpeaking, resumeDelayMs, startRecognition, teardownRecognition, clearRestartTimer])

  // Always release the microphone immediately on unmount.
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      enabledRef.current = false
      clearHeardTimer()
      teardownRecognition()
    }
  }, [clearHeardTimer, teardownRecognition])

  const enable = useCallback(() => {
    if (!isSupported) return
    fatalErrorRef.current = false
    enabledRef.current = true
    setError(null)
    setEnabled(true)
    // Start inside the tap gesture so Safari/mobile browsers allow mic activation.
    if (!isSpeakingRef.current) {
      startRecognition()
    }
  }, [isSupported, startRecognition])

  const disable = useCallback(() => {
    enabledRef.current = false
    fatalErrorRef.current = false
    clearHeardTimer()
    setLastHeard(null)
    setError(null)
    setEnabled(false)
    teardownRecognition()
  }, [clearHeardTimer, teardownRecognition])

  const toggle = useCallback(() => {
    if (enabledRef.current) disable()
    else enable()
  }, [enable, disable])

  return {
    isSupported,
    enabled,
    listening,
    pausedForSpeech: enabled && isSpeaking,
    lastHeard,
    error,
    enable,
    disable,
    toggle,
  }
}
