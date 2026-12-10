export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function loadBestScore(key: string): number {
  try {
    const raw = localStorage.getItem(key)
    const value = Number(raw)
    return raw !== null && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0
  } catch {
    return 0
  }
}

export function saveBestScore(key: string, value: number): void {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    // Storage can be unavailable; the score still shows for this session.
  }
}

export function fitCanvas(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  container: HTMLElement,
): { width: number; height: number; dpr: number } {
  const rect = container.getBoundingClientRect()
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = Math.round(rect.width * dpr)
  canvas.height = Math.round(rect.height * dpr)
  canvas.style.width = `${rect.width}px`
  canvas.style.height = `${rect.height}px`
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  return { width: rect.width, height: rect.height, dpr }
}

export const FOCUSABLE_SELECTOR =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'

/** Keeps Tab focus cycling inside an open modal. */
export function trapTabKey(modal: HTMLElement | null, event: KeyboardEvent): void {
  if (event.key !== 'Tab' || !modal) return
  const focusables = [...modal.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
    (element) =>
      element.getClientRects().length > 0 &&
      window.getComputedStyle(element).visibility !== 'hidden',
  )
  if (focusables.length === 0) return
  const first = focusables[0]
  const last = focusables[focusables.length - 1]
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

export function starString(rating: number): string {
  const rounded = Math.max(0, Math.min(5, Math.round(rating)))
  return '★'.repeat(rounded) + '☆'.repeat(5 - rounded)
}

let toastTimer: number | undefined

export function toast(message: string, durationMs = 2600): void {
  let element = document.querySelector<HTMLDivElement>('.toast')
  if (!element) {
    element = document.createElement('div')
    element.className = 'toast'
    element.setAttribute('role', 'status')
    element.setAttribute('aria-live', 'polite')
    document.body.appendChild(element)
  }

  element.textContent = message
  element.classList.add('visible')

  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    element?.classList.remove('visible')
  }, durationMs)
}
