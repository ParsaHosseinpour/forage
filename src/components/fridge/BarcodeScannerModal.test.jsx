import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BarcodeScannerModal from './BarcodeScannerModal'

const origCreateObjectURL = URL.createObjectURL
const origRevokeObjectURL = URL.revokeObjectURL

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:mock-barcode-photo')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  URL.createObjectURL = origCreateObjectURL
  URL.revokeObjectURL = origRevokeObjectURL
  vi.restoreAllMocks()
})

describe('BarcodeScannerModal', () => {
  it('renders photo-first entry without starting live video or getUserMedia', () => {
    const getUserMedia = vi.fn()
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    })

    render(
      <BarcodeScannerModal
        onClose={vi.fn()}
        onAdd={vi.fn()}
        onManualAdd={vi.fn()}
        loadDetector={vi.fn()}
        lookup={vi.fn()}
      />,
    )

    expect(screen.getByRole('button', { name: /take photo/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /type barcode manually/i })).toBeInTheDocument()
    expect(document.querySelector('video')).toBeNull()
    expect(getUserMedia).not.toHaveBeenCalled()
  })

  it('shows smooth scan state, green verification beat, and editable preview on photo match', async () => {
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
        rawName: 'Nutella',
        code: '3017620422003',
      },
    })
    const decodeImageFile = vi.fn().mockResolvedValue('3017620422003')

    render(
      <BarcodeScannerModal
        onClose={onClose}
        onAdd={onAdd}
        onManualAdd={vi.fn()}
        loadDetector={vi.fn().mockResolvedValue({})}
        decodeImageFile={decodeImageFile}
        lookup={lookup}
        minScanMs={30}
        minLookupMs={20}
        verifyHoldMs={80}
      />,
    )

    const input = screen.getByLabelText(/take a photo of a barcode/i)
    const file = new File(['img'], 'barcode.jpg', { type: 'image/jpeg' })
    fireEvent.change(input, { target: { files: [file] } })

    expect(await screen.findByText(/reading barcode|matching product details/i)).toBeInTheDocument()
    expect(await screen.findByText(/^verified$/i)).toBeInTheDocument()
    expect(screen.getByText('Nutella')).toBeInTheDocument()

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
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-barcode-photo')
  })

  it('shows a helpful message when no barcode is found in the photo', async () => {
    render(
      <BarcodeScannerModal
        onClose={vi.fn()}
        onAdd={vi.fn()}
        onManualAdd={vi.fn()}
        loadDetector={vi.fn().mockResolvedValue({})}
        decodeImageFile={vi.fn().mockResolvedValue(null)}
        lookup={vi.fn()}
        minScanMs={10}
      />,
    )

    const input = screen.getByLabelText(/take a photo of a barcode/i)
    fireEvent.change(input, { target: { files: [new File(['img'], 'blurry.jpg', { type: 'image/jpeg' })] } })

    expect(await screen.findByRole('alert')).toHaveTextContent(/no barcode found in that photo/i)
    expect(screen.getByRole('button', { name: /try another photo/i })).toBeInTheDocument()
  })

  it('supports manual lookup through green verification into editable preview and surfaces decode errors', async () => {
    const user = userEvent.setup()
    const lookup = vi.fn().mockResolvedValue({
      status: 'found',
      code: '0058800123456',
      draft: {
        name: 'Orange juice',
        quantity: '1',
        unit: 'L',
        category: 'other',
        expires_on: '',
        brand: 'Oasis',
        rawName: 'Orange',
        code: '0058800123456',
      },
    })

    render(
      <BarcodeScannerModal
        onClose={vi.fn()}
        onAdd={vi.fn()}
        onManualAdd={vi.fn()}
        loadDetector={vi.fn()}
        lookup={lookup}
        minLookupMs={10}
        verifyHoldMs={400}
      />,
    )

    await user.click(screen.getByRole('button', { name: /type barcode manually/i }))
    await user.type(screen.getByLabelText(/barcode digits/i), '0058800123456')
    await user.click(screen.getByRole('button', { name: /look up barcode/i }))

    expect(await screen.findByText(/^verified$/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /review now/i }))
    expect(await screen.findByLabelText(/ingredient \*/i)).toHaveValue('Orange juice')
    expect(screen.getByText(/label: orange/i)).toBeInTheDocument()
  })

  it('offers one-tap switch to manual add when barcode is not found', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const onManualAdd = vi.fn()
    const lookup = vi.fn().mockResolvedValue({ status: 'not_found', code: '00000000' })

    render(
      <BarcodeScannerModal
        onClose={onClose}
        onAdd={vi.fn()}
        onManualAdd={onManualAdd}
        loadDetector={vi.fn()}
        lookup={lookup}
        minLookupMs={10}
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

  it('surfaces photo decode errors with detail', async () => {
    render(
      <BarcodeScannerModal
        onClose={vi.fn()}
        onAdd={vi.fn()}
        onManualAdd={vi.fn()}
        loadDetector={vi.fn().mockResolvedValue({})}
        decodeImageFile={vi.fn().mockRejectedValue(new Error('wasm decode failed'))}
        lookup={vi.fn()}
      />,
    )

    const input = screen.getByLabelText(/take a photo of a barcode/i)
    fireEvent.change(input, { target: { files: [new File(['img'], 'bad.jpg', { type: 'image/jpeg' })] } })

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not read that photo/i)
    expect(screen.getByText(/wasm decode failed/i)).toBeInTheDocument()
  })
})
