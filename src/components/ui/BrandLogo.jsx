import { STORE_BRANDS } from '../../lib/shoppingLinks'

/**
 * Renders the unmodified official SVG logo for a grocery store from /brands/.
 * Preserves each mark's intrinsic aspect ratio without altering colors or paths.
 */
export default function BrandLogo({ brand, height = 16, alt = '', onDark = false, className = '' }) {
  const config = STORE_BRANDS[brand]
  if (!config) return null

  const width = Math.round(height * config.aspectRatio * 10) / 10
  const img = (
    <img
      src={config.logoSrc}
      alt={alt}
      aria-hidden={alt === '' ? true : undefined}
      width={width}
      height={height}
      decoding="async"
      className={`block object-contain flex-shrink-0 ${onDark ? '' : className}`}
      style={{ width: `${width}px`, height: `${height}px` }}
    />
  )

  if (!onDark) return img

  // Preserve full-color legibility and clear space on dark/green primary buttons.
  const discSize = height + 8
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full flex-shrink-0 ${className}`}
      style={{
        width: `${discSize}px`,
        height: `${discSize}px`,
        background: 'var(--surface)',
      }}
      aria-hidden={alt === '' ? true : undefined}
    >
      {img}
    </span>
  )
}
