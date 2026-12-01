/**
 * Delightful little effects: confetti bursts, bloom flashes, floating score
 * numbers and count-up helpers. Everything is dependency-free and skips itself
 * when the player prefers reduced motion.
 */

import { playSound } from './sound'

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  color: string
  shape: 'rect' | 'circle' | 'cross'
  rot: number
  vr: number
  life: number
  ttl: number
  gravity: number
  drag: number
}

let canvas: HTMLCanvasElement | null = null
let painter: CanvasRenderingContext2D | null = null
let particles: Particle[] = []
let frame = 0
let lastTime = 0
let dpr = 1
let pointer = { x: 0, y: 0, active: false }

function onPointerMove(event: PointerEvent): void {
  pointer = { x: event.clientX, y: event.clientY, active: true }
}

function onPointerLeave(): void {
  pointer.active = false
}

export const PALETTE = {
  accent: ['#ff7a1a', '#ffb15c', '#ffd9a8', '#2dd4bf', '#e9eff6'],
  good: ['#22c55e', '#4ade80', '#a3e635', '#facc15', '#2dd4bf', '#e9eff6'],
  perfect: ['#facc15', '#fde68a', '#ffb15c', '#ff7a1a', '#4ade80', '#e9eff6'],
  ok: ['#facc15', '#fde047', '#fbbf24', '#ffd9a8', '#e9eff6'],
  bad: ['#ef4444', '#f97316', '#b91c1c', '#7f1d1d', '#94a3b8'],
} as const

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function resizeCanvas(): void {
  if (!canvas) return
  dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = Math.floor(window.innerWidth * dpr)
  canvas.height = Math.floor(window.innerHeight * dpr)
}

function ensureCanvas(): CanvasRenderingContext2D | null {
  if (canvas && painter) return painter

  canvas = document.createElement('canvas')
  canvas.className = 'fx-canvas'
  canvas.setAttribute('aria-hidden', 'true')
  document.body.appendChild(canvas)
  painter = canvas.getContext('2d')
  resizeCanvas()
  window.addEventListener('resize', resizeCanvas)
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  window.addEventListener('pointerleave', onPointerLeave)
  return painter
}

function stopCanvas(): void {
  if (frame) {
    cancelAnimationFrame(frame)
    frame = 0
  }
  window.removeEventListener('resize', resizeCanvas)
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerleave', onPointerLeave)
  pointer.active = false
  canvas?.remove()
  canvas = null
  painter = null
  particles = []
  lastTime = 0
}

function tick(time: number): void {
  frame = 0
  const ctx = painter
  const cv = canvas
  if (!ctx || !cv) return

  const dt = lastTime ? Math.min(2.2, (time - lastTime) / 16.667) : 1
  lastTime = time

  ctx.clearRect(0, 0, cv.width, cv.height)
  ctx.save()
  ctx.scale(dpr, dpr)

  for (const p of particles) {
    p.life -= dt
    p.vy += p.gravity * dt
    p.vx *= Math.pow(p.drag, dt)
    p.vy *= Math.pow(p.drag, dt)

    // Confetti playfully dodges the cursor.
    if (pointer.active) {
      const dx = p.x - pointer.x
      const dy = p.y - pointer.y
      const distanceSq = dx * dx + dy * dy
      if (distanceSq < 8100 && distanceSq > 1) {
        const distance = Math.sqrt(distanceSq)
        const force = (1 - distance / 90) * 1.1
        p.vx += (dx / distance) * force
        p.vy += (dy / distance) * force
      }
    }

    p.x += p.vx * dt
    p.y += p.vy * dt
    p.rot += p.vr * dt

    ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.ttl))
    ctx.fillStyle = p.color

    if (p.shape === 'circle') {
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.size / 2, 0, Math.PI * 2)
      ctx.fill()
    } else if (p.shape === 'cross') {
      const arm = p.size / 2
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.rot)
      ctx.strokeStyle = p.color
      ctx.lineWidth = Math.max(1.5, p.size / 5)
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(-arm, -arm)
      ctx.lineTo(arm, arm)
      ctx.moveTo(arm, -arm)
      ctx.lineTo(-arm, arm)
      ctx.stroke()
      ctx.restore()
    } else {
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.rot)
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2)
      ctx.restore()
    }
  }

  ctx.restore()
  particles = particles.filter((p) => p.life > 0)

  if (particles.length) {
    frame = requestAnimationFrame(tick)
  } else {
    stopCanvas()
  }
}

export interface BurstOptions {
  x: number
  y: number
  count?: number
  colors?: readonly string[]
  power?: number
  spread?: number
  angle?: number
  gravity?: number
  shapes?: Array<Particle['shape']>
}

export function burst(options: BurstOptions): void {
  if (prefersReducedMotion()) return
  const ctx = ensureCanvas()
  if (!ctx) return

  const {
    x,
    y,
    count = 70,
    colors = PALETTE.accent,
    power = 9,
    spread = Math.PI * 1.7,
    angle = -Math.PI / 2,
    gravity = 0.16,
    shapes,
  } = options

  for (let i = 0; i < count; i += 1) {
    const direction = angle + (Math.random() - 0.5) * spread
    const speed = power * (0.35 + Math.random() * 0.9)
    const ttl = 45 + Math.random() * 40

    particles.push({
      x,
      y,
      vx: Math.cos(direction) * speed,
      vy: Math.sin(direction) * speed,
      size: 4 + Math.random() * 6,
      color: colors[Math.floor(Math.random() * colors.length)] ?? '#ffb15c',
      shape: shapes
        ? (shapes[Math.floor(Math.random() * shapes.length)] ?? 'rect')
        : Math.random() > 0.45
          ? 'rect'
          : 'circle',
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.35,
      life: ttl,
      ttl,
      gravity,
      drag: 0.982,
    })
  }

  if (!frame) frame = requestAnimationFrame(tick)
}

export interface RainOptions {
  count?: number
  colors?: readonly string[]
  speed?: number
  /** Vertical spread above the viewport to stagger the fall. */
  stagger?: number
}

/**
 * Confetti rain that falls across the whole viewport from above, used for the
 * big "good guess" celebration so the screen fills up.
 */
export function rain(options: RainOptions = {}): void {
  if (prefersReducedMotion()) return
  const ctx = ensureCanvas()
  if (!ctx) return

  const {
    count = 160,
    colors = PALETTE.good,
    speed = 3.2,
    stagger = 0.8,
  } = options

  for (let i = 0; i < count; i += 1) {
    const ttl = 150 + Math.random() * 90
    particles.push({
      x: Math.random() * window.innerWidth,
      y: -24 - Math.random() * window.innerHeight * stagger,
      vx: (Math.random() - 0.5) * 2.2,
      vy: speed * (0.7 + Math.random() * 0.9),
      size: 5 + Math.random() * 8,
      color: colors[Math.floor(Math.random() * colors.length)] ?? '#facc15',
      shape: Math.random() > 0.4 ? 'rect' : 'circle',
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.5,
      life: ttl,
      ttl,
      gravity: 0.02,
      drag: 0.997,
    })
  }

  if (!frame) frame = requestAnimationFrame(tick)
}

export function bloom(x: number, y: number, color = '#ff7a1a', size = 320): void {
  if (prefersReducedMotion()) return
  const element = document.createElement('div')
  element.className = 'fx-bloom'
  element.style.left = `${x}px`
  element.style.top = `${y}px`
  element.style.setProperty('--bloom-size', `${size}px`)
  element.style.setProperty('--bloom-color', color)
  document.body.appendChild(element)
  element.addEventListener('animationend', () => element.remove(), { once: true })
  window.setTimeout(() => element.remove(), 1400)
}

export function flash(color = 'rgba(255, 190, 110, 0.32)', durationMs = 600): void {
  if (prefersReducedMotion()) return
  const element = document.createElement('div')
  element.className = 'fx-flash'
  element.style.setProperty('--flash-color', color)
  element.style.setProperty('--flash-duration', `${durationMs}ms`)
  document.body.appendChild(element)
  element.addEventListener('animationend', () => element.remove(), { once: true })
  window.setTimeout(() => element.remove(), durationMs + 400)
}

export function floatScore(text: string, x: number, y: number): void {
  if (prefersReducedMotion()) return
  const element = document.createElement('div')
  element.className = 'score-float'
  element.textContent = text
  element.style.left = `${x}px`
  element.style.top = `${y}px`
  document.body.appendChild(element)
  element.addEventListener('animationend', () => element.remove(), { once: true })
  window.setTimeout(() => element.remove(), 1400)
}

/** Re-triggers a one-shot CSS animation class on an element. */
export function pulse(element: HTMLElement | null, className: string): void {
  if (!element) return
  element.classList.remove(className)
  // Force a reflow so the animation restarts even if it is already set.
  void element.offsetWidth
  element.classList.add(className)
  element.addEventListener(
    'animationend',
    () => element.classList.remove(className),
    { once: true },
  )
}

/** A quick side-to-side wobble for disappointing results. */
export function shake(element: HTMLElement | null): void {
  if (prefersReducedMotion()) return
  pulse(element, 'fx-shake')
}

const numberAnimations = new WeakMap<HTMLElement, number>()

export function animateNumber(element: HTMLElement | null, to: number, duration = 650): void {
  if (!element) return

  const previous = numberAnimations.get(element)
  if (previous) cancelAnimationFrame(previous)

  if (prefersReducedMotion()) {
    element.textContent = String(to)
    return
  }

  const from = Number(element.dataset.value ?? element.textContent ?? 0) || 0
  element.dataset.value = String(to)
  const start = performance.now()

  const step = (time: number): void => {
    const progress = Math.min(1, (time - start) / duration)
    const eased = 1 - Math.pow(1 - progress, 3)
    element.textContent = String(Math.round(from + (to - from) * eased))
    if (progress < 1) {
      numberAnimations.set(element, requestAnimationFrame(step))
    } else {
      element.textContent = String(to)
      numberAnimations.delete(element)
    }
  }

  numberAnimations.set(element, requestAnimationFrame(step))
}

/** Expanding ring at a point on the screen, used when a pin is dropped. */
export function ripple(x: number, y: number, color = 'rgba(255, 122, 26, 0.85)'): void {
  if (prefersReducedMotion()) return
  const element = document.createElement('div')
  element.className = 'fx-ripple'
  element.style.left = `${x}px`
  element.style.top = `${y}px`
  element.style.setProperty('--ripple-color', color)
  document.body.appendChild(element)
  element.addEventListener('animationend', () => element.remove(), { once: true })
  window.setTimeout(() => element.remove(), 1000)
}

/** Short haptic buzz, ignored on devices without vibration support. */
export function haptic(pattern: number | number[]): void {
  if (prefersReducedMotion()) return
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
  try {
    navigator.vibrate(pattern)
  } catch {
    // Vibration can be blocked by permissions; ignore it.
  }
}

export interface FireworkOptions {
  count?: number
  colors?: readonly string[]
}

/** A staggered volley of fireworks across the upper screen. */
export function fireworks(options: FireworkOptions = {}): void {
  if (prefersReducedMotion()) return
  const { count = 7, colors = PALETTE.perfect } = options

  for (let i = 0; i < count; i += 1) {
    window.setTimeout(() => {
      const x = window.innerWidth * (0.12 + Math.random() * 0.76)
      const y = window.innerHeight * (0.12 + Math.random() * 0.42)
      burst({
        x,
        y,
        count: 48,
        colors,
        power: 9 + Math.random() * 3,
        spread: Math.PI * 2,
        angle: 0,
        gravity: 0.12,
      })
      bloom(x, y, 'rgba(255, 210, 120, 0.55)', 270)
      playSound('firework')
    }, i * 230 + Math.random() * 120)
  }
}

/** Cinematic black bars that slide in and back out for a finale. */
export function finaleBars(durationMs = 1700): void {
  if (prefersReducedMotion()) return
  const element = document.createElement('div')
  element.className = 'fx-letterbox'
  element.innerHTML = '<span></span><span></span>'
  document.body.appendChild(element)
  window.setTimeout(() => element.classList.add('out'), durationMs)
  window.setTimeout(() => element.remove(), durationMs + 500)
}

const odometerAnimations = new WeakMap<HTMLElement, number>()

/**
 * Slot-machine style odometer: digits wobble and then snap into place.
 * Uses plain text so gradient text styles keep working.
 */
export function animateOdometer(element: HTMLElement | null, to: number, duration = 900): void {
  if (!element) return

  const previous = odometerAnimations.get(element)
  if (previous) cancelAnimationFrame(previous)

  if (prefersReducedMotion()) {
    element.textContent = String(to)
    element.dataset.value = String(to)
    return
  }

  const from = Number(element.dataset.value ?? element.textContent ?? 0) || 0
  element.dataset.value = String(to)
  const start = performance.now()
  let lastDraw = 0

  const step = (time: number): void => {
    const progress = Math.min(1, (time - start) / duration)
    if (time - lastDraw > 45 || progress === 1) {
      lastDraw = time
      const eased = 1 - Math.pow(1 - progress, 3)
      const value = Math.round(from + (to - from) * eased)
      const digits = String(value)
      const settledFrom = digits.length - Math.floor(progress * digits.length)

      element.textContent = digits
        .split('')
        .map((digit, index) =>
          index >= settledFrom ? digit : String(Math.floor(Math.random() * 10)),
        )
        .join('')
    }

    if (progress < 1) {
      odometerAnimations.set(element, requestAnimationFrame(step))
    } else {
      element.textContent = String(to)
      odometerAnimations.delete(element)
    }
  }

  odometerAnimations.set(element, requestAnimationFrame(step))
}

/** Full-screen wipe used between rounds. Runs the callback mid-wipe. */
export function wipe(callback: () => void): void {
  if (prefersReducedMotion()) {
    callback()
    return
  }

  const element = document.createElement('div')
  element.className = 'fx-wipe'
  document.body.appendChild(element)
  requestAnimationFrame(() => element.classList.add('active'))
  window.setTimeout(() => {
    callback()
    element.classList.remove('active')
    element.classList.add('out')
  }, 190)
  window.setTimeout(() => element.remove(), 560)
}
