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
