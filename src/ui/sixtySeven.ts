import { flash, haptic } from './effects'
import { playSound, yellSixSeven } from './sound'

// Safety net if the clip never reports an end (muted audio or a failed load).
const FALLBACK_MS = 6000

let activeRun = 0
let fallbackTimer: number | null = null

/**
 * The 67 meme: shake the whole app, throw two giant hands over the page and
 * yell the numbers. Kept in one place so score checks and the keyboard shortcut
 * behave identically. Everything runs until the recorded yell finishes.
 */
export function triggerSixtySeven(): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    playSound('easter')
    yellSixSeven(() => {})
    return
  }

  const app = document.querySelector<HTMLElement>('.app') ?? document.body
  const run = ++activeRun

  if (fallbackTimer !== null) {
    window.clearTimeout(fallbackTimer)
    fallbackTimer = null
  }
  document.querySelectorAll('.sixty-seven').forEach((node) => node.remove())
  app.classList.remove('sixty-seven-shake')
  void app.offsetWidth
  app.classList.add('sixty-seven-shake')

  const overlay = document.createElement('div')
  overlay.className = 'sixty-seven'
  overlay.setAttribute('aria-hidden', 'true')
  overlay.innerHTML = `
    <span class="sixty-seven-hand sixty-seven-left"><span class="sixty-seven-palm">🫴</span></span>
    <span class="sixty-seven-hand sixty-seven-right"><span class="sixty-seven-palm">🫴</span></span>
  `
  document.body.appendChild(overlay)

  const stop = (): void => {
    if (run !== activeRun) return
    app.classList.remove('sixty-seven-shake')
    overlay.remove()
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer)
      fallbackTimer = null
    }
  }

  // The yell drives the duration; the fallback only covers muted or broken audio.
  fallbackTimer = window.setTimeout(stop, FALLBACK_MS)
  yellSixSeven(stop)

  playSound('easter')
  flash('rgba(255, 210, 120, 0.22)', 700)
  haptic([12, 40, 12, 40, 30])
}
