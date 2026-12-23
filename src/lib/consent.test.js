import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  CONSENT_KEY,
  FONTS_LINK_ID,
  readConsent,
  isOfflineStorageAllowed,
  isExternalFontsAllowed,
  saveConsent,
  initConsent,
} from './consent'

beforeEach(() => {
  localStorage.clear()
  document.getElementById(FONTS_LINK_ID)?.remove()
})

describe('consent', () => {
  it('defaults to allowing offline storage and external fonts before a choice is saved', () => {
    expect(readConsent()).toBeNull()
    expect(isOfflineStorageAllowed()).toBe(true)
    expect(isExternalFontsAllowed()).toBe(true)
  })

  it('persists choices and keeps necessary always true', () => {
    const saved = saveConsent({ offlineStorage: false, externalFonts: true })
    expect(saved.necessary).toBe(true)
    expect(saved.offlineStorage).toBe(false)
    expect(saved.externalFonts).toBe(true)
    expect(JSON.parse(localStorage.getItem(CONSENT_KEY))).toMatchObject({
      version: 1,
      necessary: true,
      offlineStorage: false,
      externalFonts: true,
    })
  })

  it('adds Google Fonts link when enabled and removes it when disabled', () => {
    initConsent()
    expect(document.getElementById(FONTS_LINK_ID)).toBeTruthy()

    saveConsent({ offlineStorage: true, externalFonts: false })
    expect(document.getElementById(FONTS_LINK_ID)).toBeNull()

    initConsent()
    expect(document.getElementById(FONTS_LINK_ID)).toBeNull()

    saveConsent({ offlineStorage: true, externalFonts: true })
    expect(document.getElementById(FONTS_LINK_ID)).toBeTruthy()
  })

  it('clears saved offline caches when offline storage is turned off, without removing unsynced outbox items', () => {
    localStorage.setItem('forage:v1:u1:cache:fridge', '{"data":[]}')
    localStorage.setItem('forage:v1:u1:cache:pantry', '{"data":[]}')
    localStorage.setItem('forage:v1:u1:outbox', '[{"opId":"1"}]')

    saveConsent({ offlineStorage: false, externalFonts: true })

    expect(localStorage.getItem('forage:v1:u1:cache:fridge')).toBeNull()
    expect(localStorage.getItem('forage:v1:u1:cache:pantry')).toBeNull()
    expect(localStorage.getItem('forage:v1:u1:outbox')).toBe('[{"opId":"1"}]')
  })

  it('handles corrupt stored JSON gracefully', () => {
    localStorage.setItem(CONSENT_KEY, '{bad json')
    expect(readConsent()).toBeNull()
    expect(isOfflineStorageAllowed()).toBe(true)
    expect(isExternalFontsAllowed()).toBe(true)
  })

  it('deletes cached Google Font entries when fonts are disabled', () => {
    const del = vi.fn().mockResolvedValue(true)
    globalThis.caches = { delete: del }
    saveConsent({ offlineStorage: true, externalFonts: false })
    expect(del).toHaveBeenCalledWith('google-fonts-css')
    expect(del).toHaveBeenCalledWith('google-fonts-files')
    delete globalThis.caches
  })
})
