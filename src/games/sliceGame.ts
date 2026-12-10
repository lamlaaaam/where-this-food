/**
 * A tiny food-themed slice 'em up, with dishes from Singapore and around the
 * world. Launched from the ferris wheel on the start page; everything is drawn
 * on one canvas with pointer events so mouse drags and finger swipes share
 * exactly the same input path.
 */

import { burst, flash, floatScore, haptic, PALETTE, shake } from '../ui/effects'
import { playSound } from '../ui/sound'
import { triggerSixtySeven } from '../ui/sixtySeven'

interface FoodDef {
  name: string
  emoji?: string
  color: string
  dark: string
}

const FOODS: FoodDef[] = [
  // Durian is drawn rather than emoji — there is no durian glyph — and the
  // dark version doubles as the "rotten" hazard.
  { name: 'Durian', color: '#83a93f', dark: '#3d5a1c' },
  // Singapore favourites
  { name: 'Chicken Rice', emoji: '🍚', color: '#f4d891', dark: '#b6842e' },
  { name: 'Laksa', emoji: '🍜', color: '#ee7842', dark: '#993d1c' },
  { name: 'Nasi Lemak', emoji: '🍛', color: '#dfa94e', dark: '#8a5b1e' },
  { name: 'Chilli Crab', emoji: '🦀', color: '#ec5140', dark: '#8f2418' },
  { name: 'Satay', emoji: '🍢', color: '#dca049', dark: '#8b5720' },
  { name: 'Roti Prata', emoji: '🥞', color: '#e8c276', dark: '#9c7328' },
  { name: 'Kaya Toast', emoji: '🍞', color: '#f0d18d', dark: '#a97737' },
  { name: 'Ice Kachang', emoji: '🍧', color: '#84d3e9', dark: '#2f7f9e' },
  { name: 'Bubble Tea', emoji: '🧋', color: '#cf9a6e', dark: '#75503a' },
  { name: 'Char Kway Teow', emoji: '🍝', color: '#c48549', dark: '#6d421e' },
  { name: 'Mooncake', emoji: '🥮', color: '#ddb25c', dark: '#8b6222' },
  { name: 'Rojak', emoji: '🥗', color: '#a2ce61', dark: '#4d7426' },
  // Dishes and snacks from everywhere else
  { name: 'Pizza', emoji: '🍕', color: '#f08a4b', dark: '#a53a1c' },
  { name: 'Sushi', emoji: '🍣', color: '#f7d9d0', dark: '#b76a6a' },
  { name: 'Taco', emoji: '🌮', color: '#f2c14e', dark: '#9d7119' },
  { name: 'Burger', emoji: '🍔', color: '#e9a760', dark: '#9c5c22' },
  { name: 'Fries', emoji: '🍟', color: '#f7d774', dark: '#b68a24' },
  { name: 'Dim Sum', emoji: '🥟', color: '#f1e5c8', dark: '#ac9468' },
  { name: 'Burrito', emoji: '🌯', color: '#dfb66e', dark: '#8f6a2c' },
  { name: 'Croissant', emoji: '🥐', color: '#eec178', dark: '#9b6d26' },
  { name: 'Waffle', emoji: '🧇', color: '#e7bc70', dark: '#996c26' },
  { name: 'Hot Dog', emoji: '🌭', color: '#e8915a', dark: '#9a4b22' },
  { name: 'Sandwich', emoji: '🥪', color: '#e8cda0', dark: '#a9844e' },
  { name: 'Bento Box', emoji: '🍱', color: '#f0d5b0', dark: '#a98460' },
  { name: 'Fish and Chips', emoji: '🐟', color: '#a9d8e8', dark: '#4b829c' },
  { name: 'Fried Shrimp', emoji: '🍤', color: '#f4a68d', dark: '#b6553d' },
  { name: 'Oyster', emoji: '🦪', color: '#cdd8d0', dark: '#74847a' },
  { name: 'Bacon', emoji: '🥓', color: '#ee8c7c', dark: '#a33f37' },
  { name: 'Fried Egg', emoji: '🍳', color: '#f6dfa0', dark: '#b28a38' },
  { name: 'Cheese', emoji: '🧀', color: '#f7d35f', dark: '#b68a1e' },
  { name: 'Pretzel', emoji: '🥨', color: '#c98a50', dark: '#7a4a24' },
  { name: 'Donut', emoji: '🍩', color: '#f3b3d1', dark: '#b15f8a' },
  { name: 'Cake', emoji: '🍰', color: '#f6d4e6', dark: '#b57ba0' },
  { name: 'Ice Cream', emoji: '🍦', color: '#f6dcec', dark: '#b978a4' },
  { name: 'Popcorn', emoji: '🍿', color: '#f7e6b0', dark: '#b39350' },
  { name: 'Cookie', emoji: '🍪', color: '#d9a86a', dark: '#8e6231' },
  { name: 'Chocolate', emoji: '🍫', color: '#a9714b', dark: '#63371f' },
  { name: 'Coffee', emoji: '☕', color: '#c9a37e', dark: '#755038' },
  { name: 'Tea', emoji: '🍵', color: '#a8d59a', dark: '#4f8348' },
  { name: 'Beer', emoji: '🍺', color: '#f2cf6b', dark: '#9f7b1d' },
  { name: 'Cocktail', emoji: '🍸', color: '#f0a8c0', dark: '#a85176' },
  { name: 'Kimchi', emoji: '🥬', color: '#d24e3e', dark: '#872219' },
  // Fruit
  { name: 'Apple', emoji: '🍎', color: '#f0716a', dark: '#a32627' },
  { name: 'Banana', emoji: '🍌', color: '#f6e07a', dark: '#b29620' },
  { name: 'Watermelon', emoji: '🍉', color: '#7fd08a', dark: '#2f8b4b' },
  { name: 'Strawberry', emoji: '🍓', color: '#f47a86', dark: '#a92f42' },
  { name: 'Pineapple', emoji: '🍍', color: '#f2cf5f', dark: '#a47b1d' },
  { name: 'Grapes', emoji: '🍇', color: '#b48bd8', dark: '#6d438f' },
  { name: 'Orange', emoji: '🍊', color: '#f7a94f', dark: '#b46614' },
  { name: 'Peach', emoji: '🍑', color: '#f7b39e', dark: '#b86450' },
  { name: 'Kiwi', emoji: '🥝', color: '#b3d46a', dark: '#5f8329' },
  { name: 'Coconut', emoji: '🥥', color: '#e8ddc6', dark: '#9c8b6b' },
  { name: 'Cherry', emoji: '🍒', color: '#ee6a78', dark: '#a02434' },
  { name: 'Lemon', emoji: '🍋', color: '#f7e468', dark: '#b29f1d' },
  { name: 'Pear', emoji: '🍐', color: '#d3dc7a', dark: '#84902e' },
  { name: 'Avocado', emoji: '🥑', color: '#a7cf5d', dark: '#4f7529' },
  { name: 'Mango', emoji: '🥭', color: '#f7b34e', dark: '#b47012' },
  { name: 'Blueberries', emoji: '🫐', color: '#8c9ce0', dark: '#45509a' },
]

const BEST_KEY = 'wtf-slice-best-v1'
const START_LIVES = 5

interface Item {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  rot: number
  spin: number
  def: FoodDef
  rotten: boolean
}

interface Half {
  x: number
  y: number
  r: number
  vx: number
  vy: number
  rot: number
  spin: number
  side: -1 | 1
  def: FoodDef
  rotten: boolean
  life: number
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  color: string
  life: number
}

interface TrailPoint {
  x: number
  y: number
  age: number
}

type Phase = 'playing' | 'over'

let active: (() => void) | null = null

function loadBest(): number {
  try {
    const raw = localStorage.getItem(BEST_KEY)
    const value = Number(raw)
    return raw !== null && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0
  } catch {
    return 0
  }
}

function saveBest(value: number): void {
  try {
    localStorage.setItem(BEST_KEY, String(value))
  } catch {
    // Storage can be unavailable; the score still shows for this session.
  }
}

function overlayHtml(best: number): string {
  return `
    <canvas class="slice-canvas" aria-hidden="true"></canvas>
    <div class="slice-ui">
      <div class="slice-hud">
        <div class="slice-stat"><span>Score</span><strong data-slice-score>0</strong></div>
        <div class="slice-stat"><span>Best</span><strong data-slice-best>${best}</strong></div>
        <div class="slice-lives" data-slice-lives aria-label="Strikes"></div>
        <button class="slice-exit" data-slice-exit type="button">Exit <kbd>Esc</kbd></button>
      </div>
      <p class="slice-hud-tip"><span class="slice-mouse">Click and drag &nbsp;·&nbsp; </span>Swipe to slice — avoid the dark rotten durians. Five strikes and you're out.</p>
      <div class="slice-screen" data-slice-over hidden>
        <span class="slice-eyebrow">Service over</span>
        <h2 class="slice-title" data-slice-result-title>Game over!</h2>
        <p class="slice-final" data-slice-final>0</p>
        <p class="slice-copy">Best: <strong data-slice-final-best>0</strong></p>
        <div class="slice-actions">
          <button class="btn primary large" data-slice-replay type="button">Slice again</button>
          <button class="btn ghost" data-slice-close type="button">Back to the game</button>
        </div>
      </div>
    </div>
  `
}

export function startSliceGame(onClose?: () => void): void {
  if (active) {
    onClose?.()
    return
  }

  const previousFocus = document.activeElement as HTMLElement | null
  const previousOverflow = document.body.style.overflow

  const overlay = document.createElement('div')
  overlay.className = 'slice-game'
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-label', 'Slice Shiok! minigame')
  overlay.innerHTML = overlayHtml(loadBest())
  document.body.appendChild(overlay)
  document.body.style.overflow = 'hidden'
  document.body.classList.add('slice-open')

  // The markup is built in this module, so these nodes always exist.
  const canvas = overlay.querySelector<HTMLCanvasElement>('.slice-canvas')!
  const ctx2d = canvas.getContext('2d')!
  const scoreEl = overlay.querySelector<HTMLElement>('[data-slice-score]')
  const bestEl = overlay.querySelector<HTMLElement>('[data-slice-best]')
  const livesEl = overlay.querySelector<HTMLElement>('[data-slice-lives]')
  const overEl = overlay.querySelector<HTMLElement>('[data-slice-over]')!
  const overTitleEl = overlay.querySelector<HTMLElement>('[data-slice-result-title]')
  const finalEl = overlay.querySelector<HTMLElement>('[data-slice-final]')
  const finalBestEl = overlay.querySelector<HTMLElement>('[data-slice-final-best]')
  const replayEl = overlay.querySelector<HTMLButtonElement>('[data-slice-replay]')
  const closeEl = overlay.querySelector<HTMLButtonElement>('[data-slice-close]')
  const exitEl = overlay.querySelector<HTMLButtonElement>('[data-slice-exit]')

  let closed = false
  let phase: Phase = 'playing'
  let score = 0
  let best = loadBest()
  let lives = START_LIVES
  let elapsed = 0
  let spawnTimer = 0
  let lastFrame = 0
  let frame = 0
  let width = 0
  let height = 0
  let pointerActive = false
  let swipeHits = 0
  let lastSliceAt = 0
  let lastX = 0
  let lastY = 0
  let sixtySevenFired = false
  let bgSprite: HTMLCanvasElement | null = null
  let needsRender = true
  const gradientCache = new Map<string, CanvasGradient>()

  const items: Item[] = []
  const halves: Half[] = []
  const particles: Particle[] = []
  const trail: TrailPoint[] = []

  function syncHud(): void {
    // Slice scores move in 5-point steps, so hitting 67 means crossing it.
    if (!sixtySevenFired && score >= 67) {
      sixtySevenFired = true
      triggerSixtySeven()
    }
    overlay.dataset.combo = String(swipeHits)
    if (scoreEl) scoreEl.textContent = String(score)
    if (bestEl) bestEl.textContent = String(best)
    if (livesEl) {
      livesEl.innerHTML = Array.from({ length: START_LIVES }, (_, index) =>
        `<span class="slice-strike ${index < START_LIVES - lives ? 'used' : ''}" aria-hidden="true">✕</span>`,
      ).join('')
    }
  }

  /** A dropped food or a rotten durian: flash, shake and add a red strike. */
  function penalize(rotten: boolean): void {
    lives -= 1
    if (rotten) score = Math.max(0, score - 20)
    flash('rgba(232, 39, 46, 0.55)', 220)
    shake(overlay)
    playSound(rotten ? 'error' : 'comboBreak')
    haptic(rotten ? [30, 50, 30] : 20)
    swipeHits = 0
    if (lives <= 0) {
      syncHud()
      end()
      return
    }
    syncHud()
  }

  function reset(): void {
    score = 0
    sixtySevenFired = false
    lives = START_LIVES
    elapsed = 0
    spawnTimer = 0.8
    swipeHits = 0
    lastSliceAt = 0
    pointerActive = false
    items.length = 0
    halves.length = 0
    particles.length = 0
    trail.length = 0
    syncHud()
  }

  function begin(): void {
    reset()
    phase = 'playing'
    overEl.hidden = true
    playSound('start')
  }

  function end(): void {
    if (phase !== 'playing') return
    phase = 'over'
    // Render the death frame once, then tick() stops redrawing.
    needsRender = true
    pointerActive = false

    // Only the final score counts as a best — a rotten durian can knock points
    // off a run after it has peaked, and that peak should not be recorded.
    const isBest = score > best
    if (isBest) {
      best = score
      saveBest(best)
    }
    if (overTitleEl) overTitleEl.textContent = 'Out of lives!'
    if (finalEl) finalEl.textContent = String(score)
    if (finalBestEl) finalBestEl.textContent = String(best)
    if (isBest && score > 0) {
      finalEl?.classList.add('new-best')
      playSound('fanfare')
    } else {
      finalEl?.classList.remove('new-best')
      playSound('result')
    }
    syncHud()
    overEl.hidden = false
    replayEl?.focus()
    haptic(isBest ? [30, 40, 60] : 20)
  }

  function buildBackgroundSprite(): HTMLCanvasElement {
    const sprite = document.createElement('canvas')
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    sprite.width = Math.round(width * dpr)
    sprite.height = Math.round(height * dpr)
    const spriteCtx = sprite.getContext('2d')!
    spriteCtx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const bg = spriteCtx.createLinearGradient(0, 0, 0, height)
    bg.addColorStop(0, '#211913')
    bg.addColorStop(0.55, '#140f0c')
    bg.addColorStop(1, '#0b0908')
    spriteCtx.fillStyle = bg
    spriteCtx.fillRect(0, 0, width, height)

    spriteCtx.strokeStyle = 'rgba(243, 183, 66, 0.05)'
    spriteCtx.lineWidth = 1
    const step = 64
    for (let x = (width % step) / 2; x < width; x += step) {
      spriteCtx.beginPath()
      spriteCtx.moveTo(x, 0)
      spriteCtx.lineTo(x, height)
      spriteCtx.stroke()
    }
    for (let y = (height % step) / 2; y < height; y += step) {
      spriteCtx.beginPath()
      spriteCtx.moveTo(0, y)
      spriteCtx.lineTo(width, y)
      spriteCtx.stroke()
    }
    return sprite
  }

  function resize(): void {
    const rect = overlay.getBoundingClientRect()
    width = rect.width
    height = rect.height
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0)
    bgSprite = buildBackgroundSprite()
    needsRender = true
  }

  function spawn(x: number, rotten: boolean): void {
    const def = rotten ? FOODS[0] : FOODS[Math.floor(Math.random() * FOODS.length)]
    const r = Math.max(24, Math.min(52, Math.min(width, height) * 0.062))
    const gravity = height * 1.7
    const rising = height * (0.55 + Math.random() * 0.22)
    items.push({
      x,
      y: height + r,
      vx: (width / 2 - x) * 0.32 + (Math.random() - 0.5) * 90,
      vy: -Math.sqrt(2 * gravity * rising),
      r,
      rot: (Math.random() - 0.5) * 0.5,
      spin: (Math.random() - 0.5) * 2.4,
      def,
      rotten,
    })
  }

  function spawnWave(): void {
    const count =
      1 +
      (Math.random() < 0.45 ? 1 : 0) +
      (Math.random() < (elapsed > 12 ? 0.4 : 0.25) ? 1 : 0)
    let usedRotten = false
    for (let index = 0; index < count; index += 1) {
      const rotten =
        elapsed > 6 && !usedRotten && Math.random() < 0.14
      if (rotten) usedRotten = true
      spawn(width * (0.14 + Math.random() * 0.72), rotten)
    }
    spawnTimer = Math.max(0.55, 1.1 - elapsed * 0.008) + Math.random() * 0.35
  }

  function drawDurian(r: number, rotten: boolean): void {
    const spikes = 14
    ctx2d.fillStyle = rotten ? '#452b2b' : '#4a6c21'
    for (let index = 0; index < spikes; index += 1) {
      const angle = (index / spikes) * Math.PI * 2
      const base = angle + Math.PI / spikes
      ctx2d.beginPath()
      ctx2d.moveTo(Math.cos(angle - 0.16) * r * 0.7, Math.sin(angle - 0.16) * r * 0.7)
      ctx2d.lineTo(Math.cos(base) * r * 1.08, Math.sin(base) * r * 1.08)
      ctx2d.lineTo(Math.cos(angle + 0.16) * r * 0.7, Math.sin(angle + 0.16) * r * 0.7)
      ctx2d.closePath()
      ctx2d.fill()
    }
    const durianKey = `durian|${rotten}|${Math.round(r)}`
    let body = gradientCache.get(durianKey)
    if (!body) {
      body = ctx2d.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.1, 0, 0, r)
      body.addColorStop(0, rotten ? '#8a5a4a' : '#a8cc50')
      body.addColorStop(1, rotten ? '#3d2626' : '#4d731f')
      gradientCache.set(durianKey, body)
    }
    ctx2d.fillStyle = body
    ctx2d.beginPath()
    ctx2d.arc(0, 0, r * 0.8, 0, Math.PI * 2)
    ctx2d.fill()
    ctx2d.strokeStyle = rotten ? 'rgba(30,12,12,0.7)' : 'rgba(40,70,15,0.6)'
    ctx2d.lineWidth = 1.5
    for (let index = 0; index < 7; index += 1) {
      const angle = (index / 7) * Math.PI
      ctx2d.beginPath()
      ctx2d.moveTo(Math.cos(angle) * r * 0.7, Math.sin(angle) * r * 0.7)
      ctx2d.lineTo(-Math.cos(angle) * r * 0.7, -Math.sin(angle) * r * 0.7)
      ctx2d.stroke()
    }
  }

  function drawFood(def: FoodDef, r: number, rotten: boolean): void {
    const plateKey = `${def.name}|${Math.round(r)}`
    let plate = gradientCache.get(plateKey)
    if (!plate) {
      plate = ctx2d.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r)
      plate.addColorStop(0, def.color)
      plate.addColorStop(1, def.dark)
      gradientCache.set(plateKey, plate)
    }
    ctx2d.fillStyle = plate
    ctx2d.beginPath()
    ctx2d.arc(0, 0, r, 0, Math.PI * 2)
    ctx2d.fill()
    ctx2d.lineWidth = Math.max(2, r * 0.07)
    ctx2d.strokeStyle = 'rgba(255, 245, 220, 0.7)'
    ctx2d.stroke()

    if (!def.emoji) {
      drawDurian(r * 0.95, rotten)
      if (rotten) {
        ctx2d.strokeStyle = '#ff5b52'
        ctx2d.lineWidth = Math.max(3, r * 0.11)
        ctx2d.beginPath()
        ctx2d.moveTo(-r * 0.4, -r * 0.4)
        ctx2d.lineTo(r * 0.4, r * 0.4)
        ctx2d.moveTo(r * 0.4, -r * 0.4)
        ctx2d.lineTo(-r * 0.4, r * 0.4)
        ctx2d.stroke()
      }
      return
    }

    ctx2d.font = `${Math.round(r * 1.15)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", system-ui`
    ctx2d.textAlign = 'center'
    ctx2d.textBaseline = 'middle'
    ctx2d.fillText(def.emoji, 0, r * 0.06)
    if (rotten) {
      ctx2d.fillStyle = 'rgba(20, 8, 8, 0.35)'
      ctx2d.beginPath()
      ctx2d.arc(0, 0, r, 0, Math.PI * 2)
      ctx2d.fill()
    }
  }

  function drawBackground(): void {
    if (!bgSprite) bgSprite = buildBackgroundSprite()
    ctx2d.drawImage(bgSprite, 0, 0, width, height)
  }

  function drawTrail(): void {
    if (trail.length < 2) return
    for (let index = 1; index < trail.length; index += 1) {
      const from = trail[index - 1]
      const to = trail[index]
      const alpha = Math.max(0, 1 - to.age / 0.2)
      ctx2d.strokeStyle = `rgba(255, 210, 130, ${alpha * 0.85})`
      ctx2d.lineWidth = 2 + alpha * 10
      ctx2d.lineCap = 'round'
      ctx2d.beginPath()
      ctx2d.moveTo(from.x, from.y)
      ctx2d.lineTo(to.x, to.y)
      ctx2d.stroke()
    }
  }

  function render(): void {
    drawBackground()

    for (const particle of particles) {
      ctx2d.globalAlpha = Math.max(0, particle.life / 0.6)
      ctx2d.fillStyle = particle.color
      ctx2d.beginPath()
      ctx2d.arc(particle.x, particle.y, particle.r, 0, Math.PI * 2)
      ctx2d.fill()
    }
    ctx2d.globalAlpha = 1

    for (const half of halves) {
      ctx2d.save()
      ctx2d.translate(half.x, half.y)
      ctx2d.rotate(half.rot)
      ctx2d.beginPath()
      if (half.side === -1) ctx2d.rect(-half.r * 1.3, -half.r * 1.3, half.r * 1.3, half.r * 2.6)
      else ctx2d.rect(0, -half.r * 1.3, half.r * 1.3, half.r * 2.6)
      ctx2d.clip()
      ctx2d.globalAlpha = Math.max(0, half.life / 0.55)
      drawFood(half.def, half.r, half.rotten)
      ctx2d.restore()
    }
    ctx2d.globalAlpha = 1

    for (const item of items) {
      ctx2d.save()
      ctx2d.translate(item.x, item.y)
      ctx2d.rotate(item.rot)
      drawFood(item.def, item.r, item.rotten)
      ctx2d.restore()
    }

    drawTrail()
  }

  function update(dt: number): void {
    const gravity = height * 1.7
    elapsed += dt

    spawnTimer -= dt
    if (spawnTimer <= 0) spawnWave()

    for (let index = items.length - 1; index >= 0; index -= 1) {
      const item = items[index]
      item.vy += gravity * dt
      item.x += item.vx * dt
      item.y += item.vy * dt
      item.rot += item.spin * dt
      if (item.y - item.r > height && item.vy > 0) {
        items.splice(index, 1)
        if (!item.rotten) {
          penalize(false)
          if (phase !== 'playing') return
        }
      }
    }

    for (let index = halves.length - 1; index >= 0; index -= 1) {
      const half = halves[index]
      half.vy += gravity * dt
      half.x += half.vx * dt
      half.y += half.vy * dt
      half.rot += half.spin * dt
      half.life -= dt
      if (half.life <= 0 || half.y - half.r > height) halves.splice(index, 1)
    }

    for (let index = particles.length - 1; index >= 0; index -= 1) {
      const particle = particles[index]
      particle.vy += gravity * 0.3 * dt
      particle.x += particle.vx * dt
      particle.y += particle.vy * dt
      particle.life -= dt
      if (particle.life <= 0) particles.splice(index, 1)
    }

    for (let index = trail.length - 1; index >= 0; index -= 1) {
      trail[index].age += dt
      if (trail[index].age > 0.2) trail.splice(index, 1)
    }
  }

  function tick(now: number): void {
    if (closed) return
    const dt = lastFrame === 0 ? 0 : Math.min(0.033, (now - lastFrame) / 1000)
    lastFrame = now
    if (phase === 'playing') update(dt)
    if (phase !== 'over' || needsRender) {
      render()
      needsRender = false
    }
    frame = requestAnimationFrame(tick)
  }

  function trySlice(fromX: number, fromY: number, toX: number, toY: number): void {
    const dx = toX - fromX
    const dy = toY - fromY
    const lengthSquared = dx * dx + dy * dy

    for (let index = items.length - 1; index >= 0; index -= 1) {
      const item = items[index]
      const t =
        lengthSquared === 0
          ? 0
          : Math.max(
              0,
              Math.min(1, ((item.x - fromX) * dx + (item.y - fromY) * dy) / lengthSquared),
            )
      const closestX = fromX + t * dx
      const closestY = fromY + t * dy
      const reach = item.r * 1.02
      if ((closestX - item.x) ** 2 + (closestY - item.y) ** 2 > reach * reach) continue

      items.splice(index, 1)

      // A combo is several foods in quick succession, not however many happen
      // to fall under a button that has been held down for ten seconds.
      const now = performance.now()
      if (now - lastSliceAt > 280) swipeHits = 0
      lastSliceAt = now
      swipeHits += 1

      if (item.rotten) {
        penalize(true)
        if (phase !== 'playing') return
      } else {
        const points = 10 + Math.min(25, (swipeHits - 1) * 5)
        score += points
        playSound('slice')
        haptic(8)
        floatScore(`+${points}`, item.x, item.y)
        burst({
          x: item.x,
          y: item.y,
          count: 10,
          colors: [item.def.color, item.def.dark, ...PALETTE.perfect],
          power: 7,
          gravity: 0.22,
          shapes: ['circle'],
        })
        if (swipeHits >= 3) playSound('combo', Math.min(8, swipeHits))
      }

      const side: -1 | 1 = closestX < item.x ? -1 : 1
      halves.push({
        x: item.x,
        y: item.y,
        r: item.r,
        vx: item.vx + side * (110 + Math.random() * 90),
        vy: item.vy - 70,
        rot: item.rot,
        spin: side * (3 + Math.random() * 3),
        side,
        def: item.def,
        rotten: item.rotten,
        life: 0.7,
      })
      for (let index2 = 0; index2 < 10; index2 += 1) {
        const angle = Math.random() * Math.PI * 2
        const speed = 60 + Math.random() * 200
        particles.push({
          x: item.x,
          y: item.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 80,
          r: 2 + Math.random() * 5,
          color: item.def.color,
          life: 0.45 + Math.random() * 0.2,
        })
      }

      syncHud()
    }
  }

  function pointerPosition(event: PointerEvent): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (phase !== 'playing') return
    event.preventDefault()
    const point = pointerPosition(event)
    pointerActive = true
    swipeHits = 0
    lastSliceAt = 0
    lastX = point.x
    lastY = point.y
    trail.push({ x: point.x, y: point.y, age: 0 })
    try {
      canvas.setPointerCapture(event.pointerId)
    } catch {
      // Pointer capture is a nicety, not required for slicing.
    }
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (phase !== 'playing' || !pointerActive) return
    event.preventDefault()
    const point = pointerPosition(event)
    trail.push({ x: point.x, y: point.y, age: 0 })
    trySlice(lastX, lastY, point.x, point.y)
    lastX = point.x
    lastY = point.y
  }

  const onPointerUp = (): void => {
    pointerActive = false
    swipeHits = 0
    lastSliceAt = 0
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    close()
  }

  const onResize = (): void => resize()

  function close(): void {
    if (closed) return
    closed = true
    active = null
    cancelAnimationFrame(frame)
    canvas.removeEventListener('pointerdown', onPointerDown)
    canvas.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerUp)
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('resize', onResize)
    // A run quit early still counts its final score as a best.
    if (phase === 'playing' && score > best) {
      best = score
      saveBest(best)
    }
    replayEl?.removeEventListener('click', begin)
    closeEl?.removeEventListener('click', close)
    exitEl?.removeEventListener('click', close)
    document.body.style.overflow = previousOverflow
    document.body.classList.remove('slice-open')
    overlay.remove()
    const focusTarget =
      previousFocus?.isConnected && getComputedStyle(previousFocus).visibility !== 'hidden'
        ? previousFocus
        : document.getElementById('start-game')
    focusTarget?.focus?.()
    onClose?.()
  }

  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('resize', onResize)
  replayEl?.addEventListener('click', begin)
  closeEl?.addEventListener('click', close)
  exitEl?.addEventListener('click', close)

  active = close
  resize()
  begin()
  frame = requestAnimationFrame(tick)
}
