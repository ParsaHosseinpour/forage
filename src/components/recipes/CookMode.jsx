import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import {
  X,
  ChevronLeft,
  ChevronRight,
  Timer,
  Play,
  Pause,
  RotateCcw,
  Plus,
  Check,
  List,
  Sun,
  UtensilsCrossed,
  ChefHat,
  BellRing,
  Volume2,
  Square,
  Mic,
} from 'lucide-react'
import { useDialog } from '../../hooks/useDialog'
import { useReadAloud, formatStepSpeechText } from '../../hooks/useReadAloud'
import { useVoiceCommands } from '../../hooks/useVoiceCommands'
import { extractTimers, formatCountdown } from '../../lib/cookTimers'
import Button from '../ui/Button'

function playTimerChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    ;[880, 1174.66].forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, now + i * 0.16)
      gain.gain.setValueAtTime(0.001, now + i * 0.16)
      gain.gain.exponentialRampToValueAtTime(0.14, now + i * 0.16 + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.16 + 0.45)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + i * 0.16)
      osc.stop(now + i * 0.16 + 0.5)
    })
  } catch {
    // Audio playback can be unavailable or blocked; visual + vibration alerts still show.
  }
  try {
    navigator.vibrate?.([200, 100, 200])
  } catch {
    // ignore
  }
}

/**
 * Full-screen hands-free Cook Mode overlay.
 * - Keeps the phone screen awake via Screen Wake Lock (graceful fallback)
 * - Shows one large, counter-readable instruction step at a time
 * - Reads steps aloud via Web Speech API with an optional auto-read toggle
 * - Supports opt-in voice commands (next, back, repeat, pause, read)
 * - Auto-detects countdown timers in step text and keeps them running across steps
 * - Provides a slide-over ingredient checklist without losing your place
 */
export default function CookMode({
  title,
  steps = [],
  ingredients = [],
  onClose,
  onFinishCook,
}) {
  const dialogRef = useDialog(onClose)
  const [stepIdx, setStepIdx] = useState(0)
  const [showIngredients, setShowIngredients] = useState(false)
  const [checkedIngs, setCheckedIngs] = useState(() => new Set())
  const [wakeActive, setWakeActive] = useState(false)
  const [timers, setTimers] = useState([]) // [{ key, label, stepNumber, total, remaining, running, done }]
  const wakeLockRef = useRef(null)
  const {
    supported: speechSupported,
    speaking,
    autoRead,
    setAutoRead,
    speak: speakText,
    stop: stopSpeech,
  } = useReadAloud()

  const totalSteps = steps.length
  const currentStep = steps[stepIdx] ?? { number: stepIdx + 1, step: '', equipment: [] }
  const isFirst = stepIdx === 0
  const isLast = stepIdx >= totalSteps - 1
  const stepTimers = useMemo(() => extractTimers(currentStep.step), [currentStep.step])

  // Request Screen Wake Lock while Cook Mode is open.
  useEffect(() => {
    let cancelled = false
    const acquire = async () => {
      if (typeof navigator === 'undefined' || !navigator.wakeLock?.request) return
      if (document.visibilityState !== 'visible') return
      try {
        const sentinel = await navigator.wakeLock.request('screen')
        if (cancelled) {
          sentinel.release?.().catch(() => {})
          return
        }
        wakeLockRef.current = sentinel
        setWakeActive(true)
        sentinel.addEventListener?.('release', () => {
          if (!cancelled) setWakeActive(false)
        })
      } catch {
        if (!cancelled) setWakeActive(false)
      }
    }

    acquire()
    const onVisibility = () => {
      if (document.visibilityState === 'visible') acquire()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      wakeLockRef.current?.release?.().catch(() => {})
      wakeLockRef.current = null
    }
  }, [])

  const speakStepAt = useCallback(
    (idx) => {
      const target = steps[idx]
      if (!target?.step) return
      const text = formatStepSpeechText(target.number ?? idx + 1, target.step)
      if (text) speakText(text)
    },
    [steps, speakText],
  )

  const goToStep = useCallback(
    (nextIdx) => {
      const clamped = Math.max(0, Math.min(totalSteps - 1, nextIdx))
      if (clamped === stepIdx) return
      setStepIdx(clamped)
      if (autoRead) {
        speakStepAt(clamped)
      } else if (speaking) {
        stopSpeech()
      }
    },
    [totalSteps, stepIdx, autoRead, speaking, speakStepAt, stopSpeech],
  )

  const handleVoiceCommand = useCallback(
    (command) => {
      if (command === 'next') {
        if (!isLast) goToStep(stepIdx + 1)
      } else if (command === 'back') {
        if (!isFirst) goToStep(stepIdx - 1)
      } else if (command === 'repeat') {
        speakStepAt(stepIdx)
      } else if (command === 'pause') {
        stopSpeech()
      } else if (command === 'play') {
        if (!speaking) speakStepAt(stepIdx)
      }
    },
    [isFirst, isLast, stepIdx, speaking, goToStep, speakStepAt, stopSpeech],
  )

  const voice = useVoiceCommands({
    isSpeaking: speaking,
    onCommand: handleVoiceCommand,
  })

  // Keyboard navigation (ArrowLeft / ArrowRight) between steps.
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return
      if (e.key === 'ArrowRight' && stepIdx < totalSteps - 1) goToStep(stepIdx + 1)
      if (e.key === 'ArrowLeft' && stepIdx > 0) goToStep(stepIdx - 1)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [stepIdx, totalSteps, goToStep])

  // Tick all active timers once per second.
  const hasRunningTimers = timers.some(t => t.running && !t.done)
  useEffect(() => {
    if (!hasRunningTimers) return undefined
    const id = setInterval(() => {
      let finishedAny = false
      setTimers(prev => prev.map(t => {
        if (!t.running || t.done) return t
        if (t.remaining <= 1) {
          finishedAny = true
          return { ...t, remaining: 0, running: false, done: true }
        }
        return { ...t, remaining: t.remaining - 1 }
      }))
      if (finishedAny) playTimerChime()
    }, 1000)
    return () => clearInterval(id)
  }, [hasRunningTimers])

  const startOrFocusTimer = useCallback((candidate) => {
    const key = `${currentStep.number}-${candidate.id}`
    setTimers(prev => {
      const existing = prev.find(t => t.key === key)
      if (existing) {
        if (existing.done) {
          return prev.map(t => t.key === key ? { ...t, remaining: t.total, running: true, done: false } : t)
        }
        return prev.map(t => t.key === key ? { ...t, running: true } : t)
      }
      return [
        ...prev,
        {
          key,
          label: candidate.label,
          stepNumber: currentStep.number,
          total: candidate.seconds,
          remaining: candidate.seconds,
          running: true,
          done: false,
        },
      ]
    })
  }, [currentStep.number])

  const toggleTimer = (key) => {
    setTimers(prev => prev.map(t => t.key === key && !t.done ? { ...t, running: !t.running } : t))
  }

  const resetTimer = (key) => {
    setTimers(prev => prev.map(t => t.key === key ? { ...t, remaining: t.total, running: false, done: false } : t))
  }

  const addMinute = (key) => {
    setTimers(prev => prev.map(t => t.key === key ? { ...t, remaining: t.remaining + 60, total: Math.max(t.total, t.remaining + 60), done: false } : t))
  }

  const dismissTimer = (key) => {
    setTimers(prev => prev.filter(t => t.key !== key))
  }

  const toggleIngredient = (idx) => {
    setCheckedIngs(prev => {
      const next = new Set(prev)
      if (next.has(idx)) next.delete(idx)
      else next.add(idx)
      return next
    })
  }

  const handleToggleRead = () => {
    if (speaking) {
      stopSpeech()
    } else {
      speakStepAt(stepIdx)
    }
  }

  const handleToggleAutoRead = () => {
    const next = !autoRead
    setAutoRead(next)
    // Start speaking inside this tap gesture so iOS Safari unlocks playback.
    if (next && !speaking) {
      speakStepAt(stepIdx)
    }
  }

  const handlePrimaryNext = () => {
    if (!isLast) {
      goToStep(stepIdx + 1)
    } else if (onFinishCook) {
      stopSpeech()
      voice.disable()
      onFinishCook()
    } else {
      stopSpeech()
      voice.disable()
      onClose()
    }
  }

  // Lock background page scroll while Cook Mode is open.
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Cook mode: ${title}`}
      className="fixed inset-0 z-[100] flex flex-col h-[100dvh]"
      style={{ background: 'var(--bg)', color: 'var(--ink)' }}
    >
      {/* Top bar */}
      <header
        className="flex items-center gap-2.5 px-4 sm:px-6 min-h-16 pt-[calc(0.5rem+env(safe-area-inset-top,0px))] pb-2 border-b-2 flex-shrink-0"
        style={{ background: 'var(--surface)', borderColor: 'var(--ink)' }}
      >
        <div className="min-w-0 flex-1">
          <p
            className="text-lg sm:text-xl leading-tight truncate"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {title}
          </p>
          <p className="text-xs font-semibold tabular-nums flex items-center gap-2" style={{ color: 'var(--ink-muted)' }}>
            <span>Step {stepIdx + 1} of {totalSteps}</span>
            {wakeActive && (
              <span className="inline-flex items-center gap-1" style={{ color: 'var(--fresh)' }}>
                <Sun size={11} strokeWidth={2.5} /> Screen on
              </span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowIngredients(v => !v)}
          aria-pressed={showIngredients}
          aria-label="Toggle ingredients checklist"
          className="h-10 px-3 rounded-full border-[1.5px] inline-flex items-center gap-1.5 text-xs font-bold flex-shrink-0 transition-colors"
          style={{
            background: showIngredients ? 'var(--saffron)' : 'var(--bg)',
            borderColor: 'var(--ink)',
            color: 'var(--ink)',
          }}
        >
          <List size={15} />
          <span className="hidden sm:inline">Ingredients</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Exit cook mode"
          className="w-10 h-10 rounded-full border-[1.5px] grid place-items-center flex-shrink-0 hover:bg-[var(--bg-sunk)]"
          style={{ borderColor: 'var(--ink)', background: 'var(--bg)' }}
        >
          <X size={18} />
        </button>
      </header>

      {/* Segmented step progress bar */}
      <div className="px-4 sm:px-6 pt-3 flex gap-1.5 flex-shrink-0" aria-hidden="true">
        {steps.map((s, i) => (
          <button
            key={s.number ?? i}
            type="button"
            tabIndex={-1}
            onClick={() => goToStep(i)}
            className="h-2.5 flex-1 rounded-full transition-colors border"
            style={{
              background: i <= stepIdx ? 'var(--fresh)' : 'var(--bg-sunk)',
              borderColor: i <= stepIdx ? 'var(--ink)' : 'var(--border)',
            }}
          />
        ))}
      </div>

      {/* Persistent running timers strip */}
      {timers.length > 0 && (
        <div
          className="px-4 sm:px-6 pt-3 flex gap-2 overflow-x-auto no-scrollbar flex-shrink-0"
          aria-label="Active cooking timers"
        >
          {timers.map(t => (
            <div
              key={t.key}
              className="flex items-center gap-2 px-3 py-1.5 rounded-full border-[1.5px] flex-shrink-0 text-xs font-bold"
              style={{
                background: t.done ? 'var(--tomato)' : t.running ? 'var(--saffron)' : 'var(--surface)',
                borderColor: 'var(--ink)',
                color: t.done ? '#fff' : 'var(--ink)',
              }}
            >
              {t.done ? <BellRing size={13} /> : <Timer size={13} />}
              <span className="tabular-nums text-sm">
                {t.done ? 'Done!' : formatCountdown(t.remaining)}
              </span>
              <span className="opacity-75 hidden sm:inline">Step {t.stepNumber}</span>

              {!t.done && (
                <>
                  <button
                    type="button"
                    onClick={() => toggleTimer(t.key)}
                    aria-label={t.running ? `Pause ${t.label} timer` : `Resume ${t.label} timer`}
                    className="p-1 rounded-full hover:bg-black/10"
                  >
                    {t.running ? <Pause size={12} /> : <Play size={12} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => addMinute(t.key)}
                    aria-label={`Add 1 minute to ${t.label} timer`}
                    className="px-1.5 py-0.5 rounded-full hover:bg-black/10"
                  >
                    +1m
                  </button>
                  <button
                    type="button"
                    onClick={() => resetTimer(t.key)}
                    aria-label={`Reset ${t.label} timer`}
                    className="p-1 rounded-full hover:bg-black/10"
                  >
                    <RotateCcw size={11} />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => dismissTimer(t.key)}
                aria-label={`Dismiss ${t.label} timer`}
                className="p-1 rounded-full hover:bg-black/10"
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Main content area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 sm:py-8 flex flex-col items-center justify-center relative">
        {showIngredients ? (
          <div
            className="w-full max-w-xl rounded-[16px] p-5 sm:p-6 my-auto fade-in"
            style={{
              background: 'var(--surface)',
              border: '2.5px solid var(--ink)',
              boxShadow: '5px 5px 0 var(--ink)',
            }}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl" style={{ fontFamily: 'var(--font-display)' }}>
                Ingredients
              </h2>
              <button
                type="button"
                onClick={() => setShowIngredients(false)}
                className="text-xs font-bold underline underline-offset-4"
                style={{ color: 'var(--brand)' }}
              >
                Back to step {stepIdx + 1}
              </button>
            </div>
            <ul className="space-y-2">
              {ingredients.map((ing, i) => {
                const done = checkedIngs.has(i)
                const label = ing.display || ing.original || ing.name
                return (
                  <li key={i}>
                    <button
                      type="button"
                      onClick={() => toggleIngredient(i)}
                      aria-pressed={done}
                      className="w-full flex items-center gap-3 p-2.5 rounded-[10px] border text-left transition-colors"
                      style={{
                        background: done ? 'var(--bg-sunk)' : 'var(--bg)',
                        borderColor: done ? 'var(--border)' : 'var(--ink)',
                        opacity: done ? 0.65 : 1,
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="w-5 h-5 rounded-[5px] border-2 grid place-items-center flex-shrink-0"
                        style={{
                          background: done ? 'var(--fresh)' : '#fff',
                          borderColor: 'var(--ink)',
                        }}
                      >
                        {done && <Check size={12} strokeWidth={3} color="#fff" />}
                      </span>
                      <span
                        className="text-sm sm:text-base font-medium"
                        style={{ textDecoration: done ? 'line-through' : 'none' }}
                      >
                        {label}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ) : (
          <div
            key={stepIdx}
            className="w-full max-w-2xl rounded-[18px] p-6 sm:p-10 my-auto fade-in"
            style={{
              background: 'var(--surface)',
              border: '2.5px solid var(--ink)',
              boxShadow: '6px 6px 0 var(--ink)',
            }}
          >
            <div className="flex items-center justify-between gap-3 mb-4">
              <span
                className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold border-[1.5px]"
                style={{ background: 'var(--saffron)', borderColor: 'var(--ink)', color: 'var(--ink)' }}
              >
                Step {currentStep.number ?? stepIdx + 1} of {totalSteps}
              </span>
              {currentStep.equipment?.length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--ink-muted)' }}>
                  <ChefHat size={13} />
                  {currentStep.equipment.map(e => e.name).join(', ')}
                </span>
              )}
            </div>

            <p className="text-[22px] sm:text-[28px] leading-[1.42] font-medium" style={{ color: 'var(--ink)' }}>
              {currentStep.step}
            </p>

            {/* Read aloud, voice commands & auto-detected timers for this step */}
            {((speechSupported && currentStep.step?.trim()) || voice.isSupported || voice.error || stepTimers.length > 0) && (
              <div className="mt-7 pt-5 border-t space-y-3" style={{ borderColor: 'var(--border)' }}>
                {((speechSupported && currentStep.step?.trim()) || voice.isSupported) && (
                  <div className="flex flex-wrap items-center gap-2.5">
                    {speechSupported && currentStep.step?.trim() && (
                      <>
                        <button
                          type="button"
                          onClick={handleToggleRead}
                          aria-pressed={speaking}
                          aria-label={speaking ? 'Stop reading step aloud' : 'Read step aloud'}
                          className="inline-flex items-center gap-2 h-10 px-4 rounded-full text-sm font-bold border-2 transition-colors"
                          style={{
                            background: speaking ? 'var(--fresh)' : 'var(--bg)',
                            borderColor: 'var(--ink)',
                            color: speaking ? '#fff' : 'var(--ink)',
                            boxShadow: '2px 2px 0 var(--ink)',
                          }}
                        >
                          {speaking ? (
                            <Square size={12} fill="currentColor" strokeWidth={2} />
                          ) : (
                            <Volume2 size={16} strokeWidth={2.2} />
                          )}
                          <span>{speaking ? 'Stop' : 'Read aloud'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleToggleAutoRead}
                          aria-pressed={autoRead}
                          className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-full text-xs sm:text-sm font-bold border-[1.5px] transition-colors"
                          style={{
                            background: autoRead ? 'var(--saffron)' : 'var(--bg)',
                            borderColor: autoRead ? 'var(--ink)' : 'var(--border)',
                            color: 'var(--ink)',
                          }}
                        >
                          {autoRead && <Check size={14} strokeWidth={2.75} />}
                          <span>Auto-read</span>
                        </button>
                      </>
                    )}

                    {voice.isSupported && (
                      <button
                        type="button"
                        onClick={voice.toggle}
                        aria-pressed={voice.enabled}
                        className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-full text-xs sm:text-sm font-bold border-[1.5px] transition-colors"
                        style={{
                          background: voice.enabled ? 'var(--ink)' : 'var(--bg)',
                          borderColor: voice.enabled ? 'var(--ink)' : 'var(--border)',
                          color: voice.enabled ? 'var(--bg)' : 'var(--ink)',
                        }}
                      >
                        <Mic size={14} strokeWidth={2.25} />
                        <span>Voice commands</span>
                      </button>
                    )}
                  </div>
                )}

                {(voice.lastHeard || voice.enabled || voice.error) && (
                  <div role="status" aria-live="polite" className="flex flex-wrap items-center gap-2">
                    {voice.lastHeard ? (
                      <span
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border"
                        style={{
                          background: 'var(--bg)',
                          borderColor: 'var(--fresh)',
                          color: 'var(--fresh)',
                        }}
                      >
                        <Check size={12} strokeWidth={2.75} />
                        <span>Heard: &ldquo;{voice.lastHeard}&rdquo;</span>
                      </span>
                    ) : voice.enabled && voice.pausedForSpeech ? (
                      <span
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border"
                        style={{
                          background: 'var(--bg)',
                          borderColor: 'var(--border)',
                          color: 'var(--ink-muted)',
                        }}
                      >
                        Paused while reading…
                      </span>
                    ) : voice.enabled && voice.error ? (
                      <span
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border"
                        style={{
                          background: 'var(--bg)',
                          borderColor: 'var(--border)',
                          color: 'var(--ink-muted)',
                        }}
                      >
                        {voice.error}
                      </span>
                    ) : voice.enabled && voice.listening ? (
                      <span
                        className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold border"
                        style={{
                          background: 'var(--bg)',
                          borderColor: 'var(--border)',
                          color: 'var(--ink-muted)',
                        }}
                      >
                        <span
                          aria-hidden="true"
                          className="w-2 h-2 rounded-full animate-pulse flex-shrink-0"
                          style={{ background: 'var(--tomato)' }}
                        />
                        <span>Listening · &ldquo;next&rdquo;, &ldquo;back&rdquo;, &ldquo;repeat&rdquo;, &ldquo;pause&rdquo;</span>
                      </span>
                    ) : voice.error ? (
                      <span
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border"
                        style={{
                          background: 'var(--bg)',
                          borderColor: 'var(--tomato)',
                          color: 'var(--tomato)',
                        }}
                      >
                        {voice.error}
                      </span>
                    ) : null}
                  </div>
                )}

                {stepTimers.length > 0 && (
                  <div className="flex flex-wrap gap-2.5">
                    {stepTimers.map(candidate => {
                      const key = `${currentStep.number}-${candidate.id}`
                      const active = timers.find(t => t.key === key)
                      return (
                        <button
                          key={candidate.id}
                          type="button"
                          onClick={() => startOrFocusTimer(candidate)}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-sm font-bold border-2 transition-colors"
                          style={{
                            background: active?.running ? 'var(--saffron)' : 'var(--brand-tint)',
                            borderColor: 'var(--ink)',
                            color: 'var(--ink)',
                            boxShadow: '2px 2px 0 var(--ink)',
                          }}
                        >
                          <Timer size={16} strokeWidth={2.2} />
                          <span>
                            {active && !active.done
                              ? `${formatCountdown(active.remaining)} ${active.running ? '(running)' : '(paused)'}`
                              : `Start ${candidate.label} timer`}
                          </span>
                          {!active && <Plus size={14} strokeWidth={2.5} />}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Large thumb-friendly footer navigation */}
      <footer
        className="px-4 sm:px-6 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] border-t-2 flex items-center gap-3 flex-shrink-0"
        style={{ background: 'var(--surface)', borderColor: 'var(--ink)' }}
      >
        <Button
          variant="secondary"
          disabled={isFirst}
          onClick={() => goToStep(stepIdx - 1)}
          className="h-[52px] px-5 sm:min-w-[140px]"
        >
          <ChevronLeft size={18} />
          <span>Back</span>
        </Button>

        <Button
          variant="primary"
          onClick={handlePrimaryNext}
          className="h-[52px] flex-1"
        >
          {isLast ? (
            onFinishCook ? (
              <>
                <UtensilsCrossed size={18} />
                <span>I cooked this</span>
              </>
            ) : (
              <>
                <Check size={18} />
                <span>Done cooking</span>
              </>
            )
          ) : (
            <>
              <span>Next step</span>
              <ChevronRight size={18} />
            </>
          )}
        </Button>
      </footer>
    </div>,
    document.body,
  )
}
