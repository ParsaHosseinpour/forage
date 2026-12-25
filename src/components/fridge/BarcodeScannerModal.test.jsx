import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BarcodeScannerModal from './BarcodeScannerModal'

const origMediaDevices = navigator.mediaDevices

afterEach(() => {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: origMediaDevices,
  })
  vi.restoreAllMocks()
})

describe('BarcodeScannerModal', () => {
  it('falls back cleanly to manual barcode entry when camera is unavailable', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: undefined,
    })
    const user = userEvent.setup()
    const onAdd = vi.fn().mockResolvedValue(undefined)
    const onClose = vi.fn()
    const lookup = vi.fn().mockResolvedValue({
      status: 'found',
      code: '3017620422003',
      draft: {
        name: 'Nutella',
        quantity: '400',
        unit: 'g',
        category: 'pantry',
        expires_on: '',
        brand: 'Ferrero',
        code: '3017620422003',
      },
    })

    render(
      <BarcodeScannerModal
        onClose={onClose}
        onAdd={onAdd}
        onManualAdd={vi.fn()}
        lookup={lookup}
        loadDetector={vi.fn()}
      />,
    )

    expect(await screen.findByText(/camera access isn’t available/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /type barcode manually/i }))
    await user.type(screen.getByLabelText(/barcode digits/i), '3017620422003')
    await user.click(screen.getByRole('button', { name: /look up barcode/i }))

    const nameInput = await screen.findByLabelText(/ingredient \*/i)
    expect(nameInput).toHaveValue('Nutella')
    expect(screen.getByLabelText(/quantity/i)).toHaveValue(400)
    expect(screen.getByLabelText(/unit/i)).toHaveValue('g')
    expect(screen.getByLabelText(/category/i)).toHaveValue('pantry')

    await user.clear(nameInput)
    await user.type(nameInput, 'Hazelnut Spread')
    await user.click(screen.getByRole('button', { name: /add to fridge/i }))

    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledWith({
        name: 'Hazelnut Spread',
        quantity: '400',
        unit: 'g',
        category: 'pantry',
        expires_on: '',
      })
      expect(onClose).toHaveBeenCalled()
    })
  })

  it('offers one-tap switch to manual add when barcode is not found', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: undefined,
    })
    const user = userEvent.setup()
    const onClose = vi.fn()
    const onManualAdd = vi.fn()
    const lookup = vi.fn().mockResolvedValue({ status: 'not_found', code: '00000000' })

    render(
      <BarcodeScannerModal
        onClose={onClose}
        onAdd={vi.fn()}
        onManualAdd={onManualAdd}
        lookup={lookup}
        loadDetector={vi.fn()}
      />,
    )

    await user.click(screen.getByRole('button', { name: /type barcode manually/i }))
    await user.type(screen.getByLabelText(/barcode digits/i), '00000000')
    await user.click(screen.getByRole('button', { name: /look up barcode/i }))

    expect(await screen.findByText(/no match found/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /add manually/i }))
    expect(onClose).toHaveBeenCalled()
    expect(onManualAdd).toHaveBeenCalled()
  })

  it('stops camera stream tracks when cancelled or unmounted', async () => {
    const stopTrack = vi.fn()
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: stopTrack }],
        }),
      },
    })
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)

    const user = userEvent.setup()
    const onClose = vi.fn()
    const loadDetector = vi.fn().mockResolvedValue({ detect: vi.fn().mockResolvedValue([]) })

    render(
      <BarcodeScannerModal
        onClose={onClose}
        onAdd={vi.fn()}
        onManualAdd={vi.fn()}
        loadDetector={loadDetector}
        lookup={vi.fn()}
      />,
    )

    await waitFor(() => expect(loadDetector).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: /^cancel$/i }))
    expect(stopTrack).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it('debounces duplicate detections of the same barcode within 3 seconds', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        }),
      },
    })
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)

    // Pretend <video> is ready to decode frames immediately.
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', {
      configurable: true,
      get: () => 2,
    })

    let calls = 0
    const detect = vi.fn().mockImplementation(async () => {
      calls += 1
      return [{ rawValue: '3017620422003' }]
    })
    const loadDetector = vi.fn().mockResolvedValue({ detect })
    const lookup = vi.fn().mockResolvedValue({ status: 'not_found', code: '3017620422003' })

    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      return setTimeout(() => cb(performance.now() + 250), 0)
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => clearTimeout(id))

    render(
      <BarcodeScannerModal
        onClose={vi.fn()}
        onAdd={vi.fn()}
        onManualAdd={vi.fn()}
        loadDetector={loadDetector}
        lookup={lookup}
      />,
    )

    await waitFor(() => expect(lookup).toHaveBeenCalledTimes(1))
    expect(lookup).toHaveBeenCalledWith('3017620422003')
    expect(calls).toBe(1)

    rafSpy.mockRestore()
  })

  it('shows live status and lets users tap Scan now for immediate feedback', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        }),
      },
    })
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', {
      configurable: true,
      get: () => 2,
    })

    const detect = vi.fn().mockResolvedValue([])
    const loadDetector = vi.fn().mockResolvedValue({ detect })
    const user = userEvent.setup()

    render(
      <BarcodeScannerModal
        onClose={vi.fn()}
        onAdd={vi.fn()}
        onManualAdd={vi.fn()}
        loadDetector={loadDetector}
        lookup={vi.fn()}
      />,
    )

    expect(await screen.findByText(/^scanning live$/i)).toBeInTheDocument()
    const scanNowBtn = screen.getByRole('button', { name: /scan now/i })
    expect(scanNowBtn).toBeEnabled()

    await user.click(scanNowBtn)
    expect(await screen.findByText(/no barcode spotted yet/i)).toBeInTheDocument()
    expect(detect).toHaveBeenCalled()
  })

  it('surfaces decode errors instead of failing silently', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        }),
      },
    })
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', {
      configurable: true,
      get: () => 2,
    })

    const loadDetector = vi.fn().mockResolvedValue({
      detect: vi.fn().mockRejectedValue(new Error('wasm crash')),
    })
    const user = userEvent.setup()

    render(
      <BarcodeScannerModal
        onClose={vi.fn()}
        onAdd={vi.fn()}
        onManualAdd={vi.fn()}
        loadDetector={loadDetector}
        lookup={vi.fn()}
      />,
    )

    const scanNowBtn = await screen.findByRole('button', { name: /scan now/i })
    await user.click(scanNowBtn)
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not decode/i)
    expect(screen.getByText(/wasm crash/i)).toBeInTheDocument()
  })

  it('retries without resolution constraints on OverconstrainedError and shows Take photo fallback', async () => {
    const err = Object.assign(new Error('bad dims'), { name: 'OverconstrainedError' })
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(err)
      .mockResolvedValueOnce({ getTracks: () => [{ stop: vi.fn() }] })
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    })
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)

    render(
      <BarcodeScannerModal
        onClose={vi.fn()}
        onAdd={vi.fn()}
        onManualAdd={vi.fn()}
        loadDetector={vi.fn().mockResolvedValue({ detect: vi.fn().mockResolvedValue([]) })}
        lookup={vi.fn()}
      />,
    )

    expect(await screen.findByText(/^scanning live$/i)).toBeInTheDocument()
    expect(getUserMedia).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: /take photo/i })).toBeInTheDocument()
  })
})
