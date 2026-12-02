import { flash, haptic } from './effects'
import { playSound, yellSixSeven } from './sound'

const SHAKE_MS = 2100
const OVERLAY_MS = 3200

let overlayTimer: number | null = null
let shakeTimer: number | null = null

/**
 * The 67 meme: shake the whole app, throw two giant hands over the page and
 * yell the numbers. Kept in one place so score checks and the keyboard shortcut
 * behave identically.
 */
export function triggerSixtySeven(): void {
  const app = document.querySelector<HTMLElement>('.app') ?? document.body
  app.classList.remove('sixty-seven-shake')
  void app.offsetWidth
  app.classList.add('sixty-seven-shake')
  if (shakeTimer !== null) window.clearTimeout(shakeTimer)
  shakeTimer = window.setTimeout(() => app.classList.remove('sixty-seven-shake'), SHAKE_MS)

  document.querySelectorAll('.sixty-seven').forEach((node) => node.remove())
  const overlay = document.createElement('div')
  overlay.className = 'sixty-seven'
  overlay.setAttribute('aria-hidden', 'true')
  overlay.innerHTML = `
    <span class="sixty-seven-hand sixty-seven-left"><span class="sixty-seven-palm">🖐️</span></span>
    <span class="sixty-seven-hand sixty-seven-right"><span class="sixty-seven-palm">🖐️</span></span>
  `
  document.body.appendChild(overlay)
  if (overlayTimer !== null) window.clearTimeout(overlayTimer)
  overlayTimer = window.setTimeout(() => overlay.remove(), OVERLAY_MS)

  playSound('easter')
  yellSixSeven()
  flash('rgba(255, 210, 120, 0.22)', 700)
  haptic([12, 40, 12, 40, 30])
}
