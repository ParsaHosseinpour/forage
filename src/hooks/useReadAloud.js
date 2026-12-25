import { useState, useEffect, useRef, useCallback } from 'react'

const FRACTION_WORDS = {
  '¼': 'one quarter ',
  '½': 'half ',
  '¾': 'three quarters ',
  '⅓': 'one third ',
  '⅔': 'two thirds ',
  '⅛': 'one eighth ',
  '⅜': 'three eighths ',
  '⅝': 'five eighths ',
  '⅞': 'seven eighths ',
}

/**
 * Formats a recipe step into natural, TTS-friendly text.
 */
export function formatStepSpeechText(stepNumber, stepText = '') {
  let cleaned = String(stepText).trim()
  if (!cleaned) return ''

  cleaned = cleaned
    .replace(/(\d+)\s*°\s*C\b/gi, '$1 degrees Celsius')
    .replace(/(\d+)\s*°\s*F\b/gi, '$1 degrees Fahrenheit')
    .replace(/(\d+)\s*°/g, '$1 degrees')
    .replace(/(\d+)\s*[–—-]\s*(\d+)/g, '$1 to $2')
    .replace(/[¼½¾⅓⅔⅛⅜⅝⅞]/g, (ch) => FRACTION_WORDS[ch] ?? ch)
    .replace(/\s+/g, ' ')
    .trim()

  return `Step ${stepNumber}. ${cleaned}`
}

function pickEnglishVoice(voices = []) {
  if (!Array.isArray(voices) || voices.length === 0) return null
  const enVoices = voices.filter((v) => /^en([-_]|$)/i.test(v?.lang || ''))
  if (enVoices.length === 0) return null

  const browserLang = (typeof navigator !== 'undefined' && navigator.language) || ''
  const exactLocale = browserLang.toLowerCase()

  return (
    enVoices.find((v) => v.localService && v.lang?.toLowerCase() === exactLocale) ||
    enVoices.find((v) => v.lang?.toLowerCase() === exactLocale) ||
    enVoices.find((v) => v.localService && /^en[-_](ca|us|gb)/i.test(v.lang || '')) ||
    enVoices.find((v) => /^en[-_](ca|us|gb)/i.test(v.lang || '')) ||
    enVoices.find((v) => v.default) ||
    enVoices[0]
  )
}

/**
 * Thin React wrapper around the browser Web Speech API (speechSynthesis).
 * Safe on unsupported browsers, immune to stale cancel callbacks, and
 * cancels playback cleanly on unmount.
 */
export function useReadAloud({ rate = 0.95 } = {}) {
  const supported =
    typeof window !== 'undefined' &&
    Boolean(window.speechSynthesis) &&
    typeof window.SpeechSynthesisUtterance === 'function'

  const [speaking, setSpeaking] = useState(false)
  const [autoRead, setAutoRead] = useState(false)
  const voiceRef = useRef(null)
  const sessionRef = useRef(0)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    if (!supported) return undefined

    const synth = window.speechSynthesis
    const loadVoices = () => {
      try {
        voiceRef.current = pickEnglishVoice(synth.getVoices?.() || [])
      } catch {
        voiceRef.current = null
      }
    }

    loadVoices()
    synth.addEventListener?.('voiceschanged', loadVoices)

    return () => {
      mountedRef.current = false
      sessionRef.current += 1
      synth.removeEventListener?.('voiceschanged', loadVoices)
      try {
        synth.cancel?.()
      } catch {
        // ignore cleanup errors on older mobile browsers
      }
    }
  }, [supported])

  const stop = useCallback(() => {
    sessionRef.current += 1
    if (supported) {
      try {
        window.speechSynthesis.cancel?.()
      } catch {
        // ignore
      }
    }
    if (mountedRef.current) setSpeaking(false)
  }, [supported])

  const speak = useCallback(
    (text) => {
      const content = String(text || '').trim()
      if (!supported || !content) return false

      const synth = window.speechSynthesis
      const token = sessionRef.current + 1
      sessionRef.current = token

      try {
        synth.cancel?.()
        // Some Chromium builds leave synthesis paused after tab switches.
        synth.resume?.()

        const utterance = new window.SpeechSynthesisUtterance(content)
        utterance.rate = rate
        utterance.pitch = 1
        if (voiceRef.current) {
          utterance.voice = voiceRef.current
          utterance.lang = voiceRef.current.lang || 'en-US'
        } else {
          utterance.lang = 'en-US'
        }

        utterance.onstart = () => {
          if (mountedRef.current && sessionRef.current === token) setSpeaking(true)
        }
        utterance.onend = () => {
          if (mountedRef.current && sessionRef.current === token) setSpeaking(false)
        }
        utterance.onerror = () => {
          if (mountedRef.current && sessionRef.current === token) setSpeaking(false)
        }

        setSpeaking(true)
        synth.speak(utterance)
        return true
      } catch {
        if (mountedRef.current && sessionRef.current === token) setSpeaking(false)
        return false
      }
    },
    [supported, rate],
  )

  return {
    supported,
    speaking,
    autoRead,
    setAutoRead,
    speak,
    stop,
  }
}
