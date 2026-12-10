/**
 * Flappy Shiok! — flap a little bird through steamer-stack gates over a
 * Singapore skyline at dusk. Snacks floating in the gaps are worth bonus
 * points. Everything is drawn on one canvas with pointer/keyboard input so
 * mouse, taps and keys share exactly the same path, mirroring sliceGame.
 */

import { burst, flash, floatScore, haptic, PALETTE, shake } from '../ui/effects'
import { playSound } from '../ui/sound'
import { triggerSixtySeven } from '../ui/sixtySeven'

const BEST_KEY = 'wtf-flappy-best-v1'
const SNACKS = ['🍚', '🍗', '🥟', '🍜', '🧋']
const GRAVITY = 1500
const FLAP_VELOCITY = -430
const MAX_FALL_SPEED = 620
const PANEL_DELAY_MS = 450
const RESTART_DELAY_MS = 600

// Repeating skyline pattern: building widths/heights in px with lit-window
// offsets, wrapped by its total width while scrolling.
const BUILDINGS: Array<{ w: number; h: number; windows: Array<{ dx: number; dy: number }> }> = [
  { w: 46, h: 84, windows: [{ dx: 10, dy: 18 }, { dx: 24, dy: 18 }, { dx: 10, dy: 38 }, { dx: 30, dy: 52 }] },
  { w: 30, h: 118, windows: [{ dx: 8, dy: 20 }, { dx: 18, dy: 44 }, { dx: 8, dy: 68 }] },
  { w: 54, h: 62, windows: [{ dx: 12, dy: 16 }, { dx: 28, dy: 16 }, { dx: 40, dy: 34 }] },
  { w: 26, h: 96, windows: [{ dx: 9, dy: 18 }, { dx: 9, dy: 42 }] },
  { w: 40, h: 70, windows: [{ dx: 10, dy: 20 }, { dx: 26, dy: 20 }] },
  { w: 34, h: 104, windows: [{ dx: 8, dy: 22 }, { dx: 20, dy: 46 }, { dx: 8, dy: 70 }] },
  { w: 48, h: 78, windows: [{ dx: 12, dy: 18 }, { dx: 30, dy: 40 }] },
  { w: 28, h: 92, windows: [{ dx: 10, dy: 24 }, { dx: 10, dy: 52 }] },
]
const BUILDING_GAP = 8
const BUILDING_PATTERN_W = BUILDINGS.reduce((sum, building) => sum + building.w + BUILDING_GAP, 0)

interface Snack {
  y: number
  emoji: string
  phase: number
}

interface Gate {
  x: number
  gapTop: number
  gapBottom: number
  passed: boolean
  snack: Snack | null
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  color: string
  life: number
  ttl: number
}

interface Cloud {
  x: number
  y: number
  w: number
  h: number
  speed: number
  alpha: number
}

interface Mote {
  x: number
  y: number
  r: number
  phase: number
  speed: number
}

type Phase = 'ready' | 'playing' | 'over'

let active: (() => void) | null = null

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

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
    <canvas class="flappy-canvas" aria-hidden="true"></canvas>
    <div class="flappy-ui">
      <div class="flappy-hud">
        <div class="flappy-best"><span>Best</span><strong data-flappy-best>${best}</strong></div>
        <div class="flappy-score" data-flappy-score-text>0</div>
        <button class="flappy-exit" data-flappy-exit type="button">Exit <kbd>Esc</kbd></button>
      </div>
      <div class="flappy-ready" data-flappy-ready>
        <p class="flappy-ready-hint" data-flappy-ready-hint>Tap, click or press Space to start</p>
      </div>
      <div class="flappy-screen" data-flappy-over hidden>
        <span class="flappy-eyebrow">Full anot?</span>
        <h2 class="flappy-title">Game over!</h2>
        <p class="flappy-final" data-flappy-final>0</p>
        <p class="flappy-copy">Best: <strong data-flappy-final-best>0</strong></p>
        <div class="flappy-actions">
          <button class="btn primary large" data-flappy-replay type="button">Fly again</button>
          <button class="btn ghost" data-flappy-close type="button">Back to the game</button>
        </div>
      </div>
    </div>
  `
}

export function startFlappyGame(onClose?: () => void): void {
  if (active) {
    onClose?.()
    return
  }

  const previousFocus = document.activeElement as HTMLElement | null
  const previousOverflow = document.body.style.overflow

  const overlay = document.createElement('div')
  overlay.className = 'flappy-game'
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-label', 'Flappy Shiok! minigame')
  overlay.innerHTML = overlayHtml(loadBest())
  document.body.appendChild(overlay)
  // The start-page bird button keeps focus after the click that launched us;
  // without blurring, Space would re-trigger that button instead of flapping.
  const activeElement = document.activeElement as HTMLElement | null
  if (activeElement && !overlay.contains(activeElement)) activeElement.blur()
  document.body.style.overflow = 'hidden'
  document.body.classList.add('flappy-open')

  // The markup is built in this module, so these nodes always exist.
  const canvas = overlay.querySelector<HTMLCanvasElement>('.flappy-canvas')!
  const ctx2d = canvas.getContext('2d')!
  const scoreEl = overlay.querySelector<HTMLElement>('[data-flappy-score-text]')
  const bestEl = overlay.querySelector<HTMLElement>('[data-flappy-best]')
  const readyEl = overlay.querySelector<HTMLElement>('[data-flappy-ready]')!
  const overEl = overlay.querySelector<HTMLElement>('[data-flappy-over]')!
  const finalEl = overlay.querySelector<HTMLElement>('[data-flappy-final]')
  const finalBestEl = overlay.querySelector<HTMLElement>('[data-flappy-final-best]')
  const replayEl = overlay.querySelector<HTMLButtonElement>('[data-flappy-replay]')
  const closeEl = overlay.querySelector<HTMLButtonElement>('[data-flappy-close]')
  const exitEl = overlay.querySelector<HTMLButtonElement>('[data-flappy-exit]')
  const readyHintEl = overlay.querySelector<HTMLElement>('[data-flappy-ready-hint]')
  if (window.matchMedia('(pointer: coarse)').matches && readyHintEl) {
    readyHintEl.textContent = 'Tap to start'
  }

  let closed = false
  let phase: Phase = 'ready'
  let gatesPassed = 0
  let bonus = 0
  let best = loadBest()
  let time = 0
  let lastFrame = 0
  let frame = 0
  let panelTimer = 0
  let panelShown = false
  let overAt = 0
  let newBest = false
  let sixtySevenFired = false

  let width = 0
  let height = 0
  let groundH = 60
  let gateW = 72
  let gateSpacing = 280
  let birdX = 0
  let birdR = 16
  let birdY = 0
  let velocity = 0
  let rotation = 0
  let wingTimer = 0
  let wingPhase = 0
  let skyOffset = 0
  let groundOffset = 0
  let bgGradient: CanvasGradient | null = null
  let glowGoldGradient: CanvasGradient | null = null
  let glowTealGradient: CanvasGradient | null = null
  let snackGlowSprite: HTMLCanvasElement | null = null
  let needsRender = true

  const gates: Gate[] = []
  const particles: Particle[] = []
  const clouds: Cloud[] = Array.from({ length: 6 }, (_, index) => ({
    x: Math.random() * 1200,
    y: 30 + Math.random() * 180 + index * 8,
    w: 110 + Math.random() * 170,
    h: 26 + Math.random() * 30,
    speed: 6 + Math.random() * 14,
    alpha: 0.05 + Math.random() * 0.07,
  }))
  const motes: Mote[] = Array.from({ length: 26 }, () => ({
    x: Math.random() * 1200,
    y: Math.random() * 800,
    r: 1 + Math.random() * 2.2,
    phase: Math.random() * Math.PI * 2,
    speed: 6 + Math.random() * 16,
  }))

  function totalScore(): number {
    return gatesPassed + bonus
  }

  function layout(): void {
    groundH = clamp(height * 0.12, 44, 76)
    gateW = clamp(width * 0.14, 64, 92)
    gateSpacing = clamp(width * 0.42, 230, 340)
    birdX = width * 0.28
    birdR = clamp(Math.min(width, height) * 0.045, 14, 20)
  }

  function syncHud(): void {
    if (!sixtySevenFired && totalScore() >= 67) {
      sixtySevenFired = true
      triggerSixtySeven()
    }
    if (scoreEl) scoreEl.textContent = String(totalScore())
    if (bestEl) bestEl.textContent = String(Math.max(best, totalScore()))
  }

  function popScore(): void {
    if (!scoreEl) return
    scoreEl.classList.remove('is-pop')
    void scoreEl.offsetWidth
    scoreEl.classList.add('is-pop')
  }

  const onScorePopEnd = (): void => {
    scoreEl?.classList.remove('is-pop')
  }

  function reset(): void {
    window.clearTimeout(panelTimer)
    phase = 'ready'
    gatesPassed = 0
    bonus = 0
    velocity = 0
    rotation = 0
    wingTimer = 0
    panelShown = false
    overAt = 0
    newBest = false
    sixtySevenFired = false
    gates.length = 0
    particles.length = 0
    birdY = height * 0.45
    // The first steamer stack waits just off the right edge so the player
    // gets a moment to settle before it arrives.
    gates.push(makeGate(width + 120))
    readyEl.hidden = false
    overEl.hidden = true
    replayEl?.blur()
    syncHud()
  }

  function speed(): number {
    return Math.min(175 + gatesPassed * 2.2, 300)
  }

  function makeGate(x: number): Gate {
    const gapH = clamp(height * 0.36 - gatesPassed * 1.5, 132, 215)
    const minCenter = gapH / 2 + 70
    const maxCenter = height - groundH - gapH / 2 - 50
    const center = minCenter > maxCenter
      ? (height - groundH) / 2
      : minCenter + Math.random() * (maxCenter - minCenter)
    const gapTop = center - gapH / 2
    const gapBottom = center + gapH / 2
    let snack: Snack | null = null
    if (Math.random() < 0.7) {
      snack = {
        y: gapTop + 26 + Math.random() * Math.max(1, gapH - 52),
        emoji: SNACKS[Math.floor(Math.random() * SNACKS.length)],
        phase: Math.random() * Math.PI * 2,
      }
    }
    return { x, gapTop, gapBottom, passed: false, snack }
  }

  function flap(): void {
    if (phase === 'ready') {
      phase = 'playing'
      readyEl.hidden = true
      playSound('start')
    }
    velocity = FLAP_VELOCITY
    wingTimer = 0.28
  }

  function spawnFeathers(x: number, y: number, count: number): void {
    for (let index = 0; index < count; index += 1) {
      const angle = Math.random() * Math.PI * 2
      const speedValue = 40 + Math.random() * 160
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speedValue,
        vy: Math.sin(angle) * speedValue - 60,
        r: 2.5 + Math.random() * 4.5,
        color: Math.random() < 0.6 ? '#f6e8c8' : '#e8b64c',
        life: 0.5 + Math.random() * 0.35,
        ttl: 0.85,
      })
    }
  }

  function burstFeathers(): void {
    spawnFeathers(birdX, birdY, 14)
  }

  function showPanel(): void {
    if (closed || phase !== 'over') return
    panelShown = true
    overEl.hidden = false
    if (newBest && totalScore() > 0) {
      finalEl?.classList.add('new-best')
      playSound('fanfare')
    } else {
      playSound('result')
    }
    replayEl?.focus()
  }

  function die(): void {
    if (phase !== 'playing') return
    phase = 'over'
    overAt = performance.now()
    panelShown = false
    velocity = Math.min(velocity, -160)
    burstFeathers()
    playSound('error')
    shake(overlay)
    flash('rgba(232, 39, 46, 0.35)', 220)
    haptic([30, 50, 30])

    // Only the final score counts as a best.
    const isBest = totalScore() > best
    newBest = isBest
    if (isBest) {
      best = totalScore()
      saveBest(best)
    }
    if (finalEl) finalEl.textContent = String(totalScore())
    if (finalBestEl) finalBestEl.textContent = String(best)
    if (!isBest || totalScore() === 0) finalEl?.classList.remove('new-best')
    syncHud()
    panelTimer = window.setTimeout(showPanel, PANEL_DELAY_MS)
  }

  function buildBackgroundGradients(): void {
    const bg = ctx2d.createLinearGradient(0, 0, 0, height)
    bg.addColorStop(0, '#241a14')
    bg.addColorStop(0.55, '#140f0c')
    bg.addColorStop(1, '#0b0908')
    bgGradient = bg

    const glowGold = ctx2d.createRadialGradient(width * 0.85, height * 0.08, 10, width * 0.85, height * 0.08, Math.max(width, height) * 0.55)
    glowGold.addColorStop(0, 'rgba(243, 183, 66, 0.16)')
    glowGold.addColorStop(1, 'rgba(243, 183, 66, 0)')
    glowGoldGradient = glowGold

    const glowTeal = ctx2d.createRadialGradient(width * 0.08, height * 0.92, 10, width * 0.08, height * 0.92, Math.max(width, height) * 0.5)
    glowTeal.addColorStop(0, 'rgba(47, 174, 158, 0.12)')
    glowTeal.addColorStop(1, 'rgba(47, 174, 158, 0)')
    glowTealGradient = glowTeal
  }

  function getSnackGlowSprite(): HTMLCanvasElement {
    if (snackGlowSprite) return snackGlowSprite
    const sprite = document.createElement('canvas')
    sprite.width = 64
    sprite.height = 64
    const spriteCtx = sprite.getContext('2d')!
    // Inner/outer radii scaled from the original 2..30 gradient so the
    // 64px sprite drawn at 60px keeps the same falloff.
    const glow = spriteCtx.createRadialGradient(32, 32, (32 * 2) / 30, 32, 32, 32)
    glow.addColorStop(0, 'rgba(243, 183, 66, 1)')
    glow.addColorStop(1, 'rgba(243, 183, 66, 0)')
    spriteCtx.fillStyle = glow
    spriteCtx.fillRect(0, 0, 64, 64)
    snackGlowSprite = sprite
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
    buildBackgroundGradients()
    needsRender = true
    layout()
    birdY = clamp(birdY, birdR, Math.max(birdR, height - groundH - birdR))
    for (const gate of gates) {
      gate.gapBottom = clamp(gate.gapBottom, 0, height - groundH)
      gate.gapTop = clamp(gate.gapTop, 0, Math.max(0, height - groundH))
    }
  }

  function roundedRect(x: number, y: number, w: number, h: number, r: number): void {
    const radius = Math.min(r, w / 2, h / 2)
    ctx2d.beginPath()
    ctx2d.moveTo(x + radius, y)
    ctx2d.lineTo(x + w - radius, y)
    ctx2d.arcTo(x + w, y, x + w, y + radius, radius)
    ctx2d.lineTo(x + w, y + h - radius)
    ctx2d.arcTo(x + w, y + h, x + w - radius, y + h, radius)
    ctx2d.lineTo(x + radius, y + h)
    ctx2d.arcTo(x, y + h, x, y + h - radius, radius)
    ctx2d.lineTo(x, y + radius)
    ctx2d.arcTo(x, y, x + radius, y, radius)
    ctx2d.closePath()
  }

  function drawBackground(): void {
    if (!bgGradient || !glowGoldGradient || !glowTealGradient) buildBackgroundGradients()
    ctx2d.fillStyle = bgGradient!
    ctx2d.fillRect(0, 0, width, height)

    ctx2d.fillStyle = glowGoldGradient!
    ctx2d.fillRect(0, 0, width, height)

    ctx2d.fillStyle = glowTealGradient!
    ctx2d.fillRect(0, 0, width, height)

    for (const cloud of clouds) {
      ctx2d.fillStyle = `rgba(246, 232, 200, ${cloud.alpha})`
      ctx2d.beginPath()
      ctx2d.ellipse(cloud.x, cloud.y, cloud.w / 2, cloud.h / 2, 0, 0, Math.PI * 2)
      ctx2d.ellipse(cloud.x + cloud.w * 0.22, cloud.y - cloud.h * 0.35, cloud.w * 0.32, cloud.h * 0.45, 0, 0, Math.PI * 2)
      ctx2d.fill()
    }

    ctx2d.fillStyle = 'rgba(253, 230, 170, 0.7)'
    for (const mote of motes) {
      const y = mote.y + Math.sin(time * 0.7 + mote.phase) * 6
      ctx2d.globalAlpha = 0.25 + 0.2 * Math.sin(time * 1.3 + mote.phase)
      ctx2d.beginPath()
      ctx2d.arc(mote.x, y, mote.r, 0, Math.PI * 2)
      ctx2d.fill()
    }
    ctx2d.globalAlpha = 1
  }

  function drawSkyline(): void {
    const baseY = height - groundH
    ctx2d.fillStyle = 'rgba(243, 183, 66, 0.14)'
    const offset = skyOffset % BUILDING_PATTERN_W
    for (let repeatX = -offset; repeatX < width + BUILDING_PATTERN_W; repeatX += BUILDING_PATTERN_W) {
      let bx = repeatX
      for (const building of BUILDINGS) {
        ctx2d.fillRect(bx, baseY - building.h, building.w, building.h)
        ctx2d.fillStyle = 'rgba(255, 210, 122, 0.55)'
        for (const win of building.windows) {
          ctx2d.fillRect(bx + win.dx, baseY - building.h + win.dy, 3, 5)
        }
        ctx2d.fillStyle = 'rgba(243, 183, 66, 0.14)'
        bx += building.w + BUILDING_GAP
      }
    }
  }

  function drawGround(): void {
    const top = height - groundH
    ctx2d.fillStyle = '#1c130e'
    ctx2d.fillRect(0, top, width, groundH)

    // Scrolling striped awning edge along the top of the ground.
    ctx2d.save()
    ctx2d.beginPath()
    ctx2d.rect(0, top, width, 12)
    ctx2d.clip()
    const stripeW = 14
    const offset = groundOffset % (stripeW * 2)
    for (let x = -offset - stripeW; x < width + stripeW; x += stripeW * 2) {
      ctx2d.fillStyle = '#b3312c'
      ctx2d.beginPath()
      ctx2d.moveTo(x, top + 12)
      ctx2d.lineTo(x + 7, top)
      ctx2d.lineTo(x + 7 + stripeW, top)
      ctx2d.lineTo(x + stripeW, top + 12)
      ctx2d.closePath()
      ctx2d.fill()
      ctx2d.fillStyle = '#f6e8c8'
      ctx2d.beginPath()
      ctx2d.moveTo(x + stripeW, top + 12)
      ctx2d.lineTo(x + stripeW + 7, top)
      ctx2d.lineTo(x + stripeW * 2 + 7, top)
      ctx2d.lineTo(x + stripeW * 2, top + 12)
      ctx2d.closePath()
      ctx2d.fill()
    }
    ctx2d.restore()

    ctx2d.fillStyle = 'rgba(243, 183, 66, 0.25)'
    ctx2d.fillRect(0, top + 12, width, 1)
    ctx2d.fillStyle = 'rgba(246, 232, 200, 0.08)'
    const dashOffset = groundOffset % 64
    for (let x = -dashOffset; x < width; x += 64) {
      ctx2d.fillRect(x, top + groundH * 0.55, 26, 2)
    }
  }

  function drawSteamerColumn(x: number, yTop: number, yBottom: number, fromGapEdge: boolean): void {
    if (yBottom - yTop <= 0) return
    const bandH = 26
    const count = Math.ceil((yBottom - yTop) / bandH)
    for (let index = 0; index < count; index += 1) {
      const bandIndex = fromGapEdge ? count - 1 - index : index
      const y = yBottom - (index + 1) * bandH
      const drawY = Math.max(yTop, y)
      const h = yBottom - index * bandH - drawY
      if (h <= 0) continue
      const isEdge = fromGapEdge ? index === count - 1 : index === 0
      const inset = isEdge ? 3 : 0
      ctx2d.fillStyle = bandIndex % 2 === 0 ? '#c9a05e' : '#b8894a'
      roundedRect(x - inset, drawY, gateW + inset * 2, h, 5)
      ctx2d.fill()
      ctx2d.strokeStyle = 'rgba(74, 47, 20, 0.55)'
      ctx2d.lineWidth = 1.5
      ctx2d.stroke()

      // Slat lines and a rim highlight so each basket reads as woven bamboo.
      ctx2d.strokeStyle = 'rgba(74, 47, 20, 0.35)'
      ctx2d.lineWidth = 1
      ctx2d.beginPath()
      ctx2d.moveTo(x - inset + 3, drawY + h * 0.5)
      ctx2d.lineTo(x + gateW + inset - 3, drawY + h * 0.5)
      ctx2d.stroke()
      ctx2d.strokeStyle = 'rgba(255, 240, 200, 0.35)'
      ctx2d.beginPath()
      ctx2d.moveTo(x - inset + 3, drawY + 2)
      ctx2d.lineTo(x + gateW + inset - 3, drawY + 2)
      ctx2d.stroke()
      ctx2d.strokeStyle = 'rgba(74, 47, 20, 0.22)'
      for (let sx = x + 8; sx < x + gateW - 4; sx += 10) {
        ctx2d.beginPath()
        ctx2d.moveTo(sx, drawY + 3)
        ctx2d.lineTo(sx, drawY + h - 3)
        ctx2d.stroke()
      }

      if (isEdge) {
        ctx2d.fillStyle = '#f3b742'
        roundedRect(x - inset, drawY + (fromGapEdge ? 0 : h - 5), gateW + inset * 2, 5, 2)
        ctx2d.fill()
      }
    }

    ctx2d.fillStyle = 'rgba(40, 24, 10, 0.5)'
    ctx2d.fillRect(x, yTop, 3, yBottom - yTop)
    ctx2d.fillRect(x + gateW - 3, yTop, 3, yBottom - yTop)
    ctx2d.fillStyle = 'rgba(255, 240, 200, 0.18)'
    ctx2d.fillRect(x + 4, yTop, 2, yBottom - yTop)
  }

  function drawSnack(gate: Gate): void {
    if (!gate.snack) return
    const snack = gate.snack
    const x = gate.x + gateW / 2
    const y = snack.y + Math.sin(time * 3 + snack.phase) * 3
    const pulse = 0.5 + 0.18 * Math.sin(time * 2.4 + snack.phase)
    ctx2d.globalAlpha = pulse
    ctx2d.drawImage(getSnackGlowSprite(), x - 30, y - 30, 60, 60)
    ctx2d.globalAlpha = 1

    ctx2d.save()
    ctx2d.translate(x, y)
    ctx2d.rotate(Math.sin(time * 1.6 + snack.phase) * 0.14)
    ctx2d.fillStyle = '#f3ead8'
    ctx2d.beginPath()
    ctx2d.ellipse(0, 10, 17, 5, 0, 0, Math.PI * 2)
    ctx2d.fill()
    ctx2d.strokeStyle = 'rgba(120, 90, 50, 0.5)'
    ctx2d.lineWidth = 1
    ctx2d.stroke()
    ctx2d.font = '24px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", system-ui'
    ctx2d.textAlign = 'center'
    ctx2d.textBaseline = 'middle'
    ctx2d.fillText(snack.emoji, 0, -2)
    ctx2d.restore()
  }

  function drawBird(): void {
    const r = birdR
    ctx2d.save()
    ctx2d.translate(birdX, birdY)
    ctx2d.rotate(rotation)

    // Trailing teal scarf ribbons.
    ctx2d.strokeStyle = '#2fae9e'
    ctx2d.lineWidth = 3
    ctx2d.lineCap = 'round'
    for (let index = 0; index < 2; index += 1) {
      const wave = Math.sin(time * 11 + index * 1.4) * 4
      ctx2d.beginPath()
      ctx2d.moveTo(-r * 0.7, -r * 0.15 + index * 5)
      ctx2d.quadraticCurveTo(-r * 1.5, -r * 0.2 + wave + index * 4, -r * 2.1, wave + index * 5)
      ctx2d.stroke()
    }

    // Tail feathers.
    ctx2d.strokeStyle = '#b8894a'
    ctx2d.lineWidth = 3
    ctx2d.beginPath()
    ctx2d.moveTo(-r * 0.95, -r * 0.1)
    ctx2d.lineTo(-r * 1.55, -r * 0.45)
    ctx2d.moveTo(-r * 1, r * 0.1)
    ctx2d.lineTo(-r * 1.6, r * 0.2)
    ctx2d.stroke()

    const body = ctx2d.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.2, 0, 0, r * 1.5)
    body.addColorStop(0, '#fdf3d8')
    body.addColorStop(1, '#f0d9a0')
    ctx2d.fillStyle = body
    ctx2d.beginPath()
    ctx2d.ellipse(0, 0, r * 1.25, r * 0.88, -0.08, 0, Math.PI * 2)
    ctx2d.fill()
    ctx2d.beginPath()
    ctx2d.arc(r * 0.55, -r * 0.35, r * 0.62, 0, Math.PI * 2)
    ctx2d.fill()

    ctx2d.fillStyle = 'rgba(255, 252, 240, 0.85)'
    ctx2d.beginPath()
    ctx2d.ellipse(r * 0.15, r * 0.38, r * 0.75, r * 0.42, 0, 0, Math.PI * 2)
    ctx2d.fill()

    // Wing: fast oscillation right after a flap, gentle glide otherwise.
    const wingAngle = wingTimer > 0
      ? Math.sin(wingPhase) * 0.85 - 0.25
      : -0.12 + Math.sin(time * 2.2) * 0.08
    ctx2d.save()
    ctx2d.translate(-r * 0.15, -r * 0.1)
    ctx2d.rotate(wingAngle)
    ctx2d.fillStyle = '#e8b64c'
    ctx2d.beginPath()
    ctx2d.ellipse(-r * 0.35, 0, r * 0.72, r * 0.38, -0.25, 0, Math.PI * 2)
    ctx2d.fill()
    ctx2d.strokeStyle = 'rgba(140, 95, 25, 0.55)'
    ctx2d.lineWidth = 1.5
    ctx2d.stroke()
    ctx2d.restore()

    // Beak, eye and cheek.
    ctx2d.fillStyle = '#f07830'
    ctx2d.beginPath()
    ctx2d.moveTo(r * 1.05, -r * 0.42)
    ctx2d.lineTo(r * 1.55, -r * 0.22)
    ctx2d.lineTo(r * 1.02, -r * 0.05)
    ctx2d.closePath()
    ctx2d.fill()
    ctx2d.fillStyle = '#2b1d12'
    ctx2d.beginPath()
    ctx2d.arc(r * 0.72, -r * 0.45, r * 0.14, 0, Math.PI * 2)
    ctx2d.fill()
    ctx2d.fillStyle = '#fff8e8'
    ctx2d.beginPath()
    ctx2d.arc(r * 0.76, -r * 0.5, r * 0.05, 0, Math.PI * 2)
    ctx2d.fill()
    ctx2d.fillStyle = 'rgba(238, 120, 90, 0.45)'
    ctx2d.beginPath()
    ctx2d.ellipse(r * 0.55, -r * 0.12, r * 0.2, r * 0.12, 0, 0, Math.PI * 2)
    ctx2d.fill()

    ctx2d.restore()
  }

  function render(): void {
    drawBackground()
    drawSkyline()

    for (const gate of gates) {
      drawSteamerColumn(gate.x, 0, gate.gapTop, false)
      drawSteamerColumn(gate.x, gate.gapBottom, height - groundH, true)
      drawSnack(gate)
    }

    drawGround()
    drawBird()

    for (const particle of particles) {
      ctx2d.globalAlpha = Math.max(0, particle.life / particle.ttl)
      ctx2d.fillStyle = particle.color
      ctx2d.beginPath()
      ctx2d.arc(particle.x, particle.y, particle.r, 0, Math.PI * 2)
      ctx2d.fill()
    }
    ctx2d.globalAlpha = 1
  }

  function circleHitsRect(cx: number, cy: number, radius: number, x: number, y: number, w: number, h: number): boolean {
    const closestX = clamp(cx, x, x + w)
    const closestY = clamp(cy, y, y + h)
    return (cx - closestX) ** 2 + (cy - closestY) ** 2 < radius * radius
  }

  function updateParticles(dt: number): void {
    for (let index = particles.length - 1; index >= 0; index -= 1) {
      const particle = particles[index]
      particle.vy += 260 * dt
      particle.x += particle.vx * dt
      particle.y += particle.vy * dt
      particle.life -= dt
      if (particle.life <= 0) particles.splice(index, 1)
    }
  }

  function driftScenery(dt: number, worldSpeed: number): void {
    for (const cloud of clouds) {
      cloud.x -= (cloud.speed + worldSpeed * 0.12) * dt
      if (cloud.x + cloud.w < -40) {
        cloud.x = width + 40
        cloud.y = 26 + Math.random() * 190
      }
    }
    for (const mote of motes) {
      mote.y += mote.speed * dt
      mote.x -= worldSpeed * 0.05 * dt
      if (mote.y > height) mote.y = -4
      if (mote.x < -6) mote.x = width + 6
    }
  }

  function updatePlaying(dt: number): void {
    const worldSpeed = speed()
    velocity = Math.min(MAX_FALL_SPEED, velocity + GRAVITY * dt)
    birdY += velocity * dt
    if (birdY < birdR) {
      birdY = birdR
      velocity = Math.max(velocity, 0)
    }
    const t = clamp((velocity + 430) / 1050, 0, 1)
    rotation = -0.45 + t * 1.6
    wingTimer = Math.max(0, wingTimer - dt)
    wingPhase += dt * (wingTimer > 0 ? 42 : 7)

    skyOffset += worldSpeed * 0.35 * dt
    groundOffset += worldSpeed * dt
    driftScenery(dt, worldSpeed)

    for (let index = gates.length - 1; index >= 0; index -= 1) {
      const gate = gates[index]
      gate.x -= worldSpeed * dt
      if (gate.x + gateW < -30) {
        gates.splice(index, 1)
        continue
      }

      if (!gate.passed && gate.x + gateW < birdX - birdR) {
        gate.passed = true
        gatesPassed += 1
        playSound('pin')
        popScore()
        syncHud()
      }

      if (gate.snack) {
        const snackX = gate.x + gateW / 2
        const snackY = gate.snack.y + Math.sin(time * 3 + gate.snack.phase) * 3
        const dx = birdX - snackX
        const dy = birdY - snackY
        if (dx * dx + dy * dy < (birdR + 16) ** 2) {
          gate.snack = null
          bonus += 5
          playSound('success')
          haptic(10)
          floatScore('+5', snackX, snackY)
          burst({
            x: snackX,
            y: snackY,
            count: 14,
            colors: PALETTE.perfect,
            power: 7,
            gravity: 0.18,
            shapes: ['circle'],
          })
          spawnFeathers(snackX, snackY, 6)
          popScore()
          syncHud()
        }
      }

      if (circleHitsRect(birdX, birdY, birdR, gate.x, 0, gateW, gate.gapTop)
        || circleHitsRect(birdX, birdY, birdR, gate.x, gate.gapBottom, gateW, height - groundH - gate.gapBottom)) {
        die()
        return
      }
    }

    const lastGate = gates[gates.length - 1]
    if (!lastGate || lastGate.x + gateSpacing <= width + 40) {
      gates.push(makeGate(lastGate ? lastGate.x + gateSpacing : width + 120))
    }

    if (birdY + birdR >= height - groundH) {
      birdY = height - groundH - birdR
      die()
    }
  }

  function updateReady(dt: number): void {
    birdY = height * 0.45 + Math.sin(time * 2.2) * 8
    rotation = Math.sin(time * 2.2 + 0.6) * 0.08
    wingPhase += dt * 7
    driftScenery(dt, 0)
  }

  function updateOver(dt: number): void {
    driftScenery(dt, 0)
    wingTimer = 0
    const floorY = height - groundH - birdR
    if (birdY < floorY) {
      velocity = Math.min(MAX_FALL_SPEED, velocity + GRAVITY * dt)
      birdY = Math.min(floorY, birdY + velocity * dt)
      rotation = Math.min(1.35, rotation + dt * 4)
    } else {
      birdY = floorY
      velocity = 0
      rotation = Math.min(1.35, rotation + dt * 4)
    }
  }

  function tick(now: number): void {
    if (closed) return
    const dt = lastFrame === 0 ? 0 : Math.min(0.033, (now - lastFrame) / 1000)
    lastFrame = now
    time += dt
    if (phase === 'playing') updatePlaying(dt)
    else if (phase === 'ready') updateReady(dt)
    else updateOver(dt)
    updateParticles(dt)
    if (phase !== 'over' || !panelShown || needsRender) {
      render()
      needsRender = false
    }
    frame = requestAnimationFrame(tick)
  }

  function restart(): void {
    reset()
    playSound('start')
  }

  function tryFlapOrRestart(): void {
    if (phase === 'ready' || phase === 'playing') {
      flap()
      return
    }
    if (phase === 'over' && panelShown && performance.now() - overAt > RESTART_DELAY_MS) {
      restart()
    }
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (event.target instanceof HTMLButtonElement) return
    event.preventDefault()
    tryFlapOrRestart()
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
      return
    }
    if (event.repeat) return
    const target = event.target as HTMLElement | null
    // Let a focused button inside the game handle Space/Enter itself (e.g.
    // Fly again after death); the reset handler blurs it so further Space
    // presses flap. Buttons outside the overlay (the menu bird) must not
    // swallow flap keys.
    if (
      target instanceof HTMLButtonElement &&
      overlay.contains(target) &&
      (event.code === 'Space' || event.key === 'Enter')
    ) {
      return
    }
    if (event.code === 'Space' || event.key === 'ArrowUp' || event.code === 'KeyW') {
      event.preventDefault()
      tryFlapOrRestart()
    } else if (event.key === 'Enter' && phase === 'over') {
      event.preventDefault()
      restart()
    }
  }

  const onResize = (): void => resize()

  function close(): void {
    if (closed) return
    closed = true
    active = null
    cancelAnimationFrame(frame)
    window.clearTimeout(panelTimer)
    canvas.removeEventListener('pointerdown', onPointerDown)
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('resize', onResize)
    scoreEl?.removeEventListener('animationend', onScorePopEnd)
    // A run quit early still counts its final score as a best.
    if (phase === 'playing' && totalScore() > best) {
      best = totalScore()
      saveBest(best)
    }
    replayEl?.removeEventListener('click', restart)
    closeEl?.removeEventListener('click', close)
    exitEl?.removeEventListener('click', close)
    document.body.style.overflow = previousOverflow
    document.body.classList.remove('flappy-open')
    overlay.remove()
    const focusTarget =
      previousFocus?.isConnected && getComputedStyle(previousFocus).visibility !== 'hidden'
        ? previousFocus
        : document.getElementById('start-game')
    focusTarget?.focus?.()
    onClose?.()
  }

  canvas.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('resize', onResize)
  scoreEl?.addEventListener('animationend', onScorePopEnd)
  replayEl?.addEventListener('click', restart)
  closeEl?.addEventListener('click', close)
  exitEl?.addEventListener('click', close)

  active = close
  resize()
  reset()
  frame = requestAnimationFrame(tick)
}
