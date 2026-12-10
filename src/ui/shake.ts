/**
 * Mobile easter-egg input: three up-and-down shakes.
 *
 * Uses `accelerationIncludingGravity` so it works regardless of how the phone
 * is held. A "shake" is counted when the phone swings from an upward impulse
 * into a downward one, so one full up-and-down motion counts once.
 *
 * A single HARD shake (much stronger impulse) is detected independently and
 * reported via `onStrongShake`, used to briefly reveal the start-page icons.
 * The triple-shake 67 egg above keeps working exactly as before.
 */
export function startShakeDetector(
  onShake: () => void,
  onStrongShake?: () => void,
): void {
  if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) return
  if (!window.matchMedia?.('(pointer: coarse)').matches) return

  const THRESHOLD = 6.5
  const CYCLES_REQUIRED = 3
  const WINDOW_MS = 2500
  const CYCLE_GAP_MS = 180

  // Independent strong-shake detection: one hard up-and-down swing. The up
  // impulse must exceed STRONG_UP; at the peak of a hard swing the phone is
  // near free-fall, so magnitude collapses toward 0 (vertical → -9.81) —
  // the down-crossing threshold must stay above that floor.
  const STRONG_UP = 11
  const STRONG_DROP = -8
  const STRONG_WINDOW_MS = 700
  const STRONG_COOLDOWN_MS = 1500

  let phase: 'up' | 'down' | null = null
  let cycles = 0
  let windowStart = 0
  let lastCycleAt = 0
  let listening = false

  let strongPhase: 'up' | null = null
  let strongUpAt = 0
  let lastStrongFireAt = Number.NEGATIVE_INFINITY

  const onMotion = (event: DeviceMotionEvent): void => {
    const acc = event.accelerationIncludingGravity
    if (!acc || acc.x == null || acc.y == null || acc.z == null) return

    const magnitude = Math.hypot(acc.x, acc.y, acc.z)
    const vertical = magnitude - 9.81
    const now = performance.now()

    // Strong shake (independent of the triple-shake counters below): an up
    // crossing of STRONG_UP followed by a drop below STRONG_DROP within
    // STRONG_WINDOW_MS, outside the cooldown after the last strong fire.
    if (strongPhase === 'up' && now - strongUpAt > STRONG_WINDOW_MS) {
      strongPhase = null
    }
    if (vertical > STRONG_UP) {
      if (strongPhase !== 'up') {
        strongPhase = 'up'
        strongUpAt = now
      }
    } else if (vertical < STRONG_DROP && strongPhase === 'up') {
      const withinWindow = now - strongUpAt <= STRONG_WINDOW_MS
      const outsideCooldown = now - lastStrongFireAt > STRONG_COOLDOWN_MS
      strongPhase = null
      if (withinWindow && outsideCooldown) {
        lastStrongFireAt = now
        onStrongShake?.()
      }
    }

    if (cycles > 0 && now - windowStart > WINDOW_MS) {
      cycles = 0
      phase = null
    }

    if (vertical > THRESHOLD) {
      if (phase !== 'up') {
        if (cycles === 0) windowStart = now
        phase = 'up'
      }
      return
    }

    if (
      vertical < -THRESHOLD &&
      phase === 'up' &&
      now - lastCycleAt > CYCLE_GAP_MS
    ) {
      cycles += 1
      lastCycleAt = now
      phase = 'down'
      if (cycles >= CYCLES_REQUIRED) {
        cycles = 0
        phase = null
        onShake()
      }
    }
  }

  const listen = (): void => {
    if (listening) return
    listening = true
    window.addEventListener('devicemotion', onMotion)
  }

  const MotionEvent = window.DeviceMotionEvent as typeof DeviceMotionEvent & {
    requestPermission?: () => Promise<string>
  }

  if (typeof MotionEvent.requestPermission === 'function') {
    let asked = false
    const request = (): void => {
      if (asked) return
      asked = true
      MotionEvent.requestPermission!()
        .then((state) => {
          if (state === 'granted') listen()
        })
        .catch(() => {
          // Denied or unavailable; the egg is still reachable from the keyboard.
        })
    }
    window.addEventListener('pointerdown', request, { once: true })
    window.addEventListener('touchend', request, { once: true })
  } else {
    listen()
  }
}

/**
 * Desktop equivalent of a shake: wiggle the mouse vigorously side-to-side
 * (or up-and-down) — at least five direction reversals of >= 120px within a
 * 1000ms window, i.e. five full fast sweeps back and forth. Deliberately
 * demanding so ordinary mouse movement (crossing the screen, a quick
 * correction or two) never trips it. Fires `onShake`, then ignores movement
 * for a cooldown so a single shake does not retrigger repeatedly.
 */
export function startMouseShakeDetector(onShake: () => void): void {
  if (typeof window === 'undefined') return
  if (!window.matchMedia?.('(pointer: fine)').matches) return

  const WINDOW_MS = 1000
  const MIN_EXCURSION = 120
  const REVERSALS_REQUIRED = 5
  const COOLDOWN_MS = 1200

  type Point = { t: number; x: number; y: number }
  let points: Point[] = []
  let cooldownUntil = 0

  const onMouseMove = (event: MouseEvent): void => {
    const now = performance.now()
    if (now < cooldownUntil) return

    points.push({ t: now, x: event.clientX, y: event.clientY })
    points = points.filter((point) => now - point.t <= WINDOW_MS)
    if (points.length < 2) return

    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const point of points) {
      if (point.x < minX) minX = point.x
      if (point.x > maxX) maxX = point.x
      if (point.y < minY) minY = point.y
      if (point.y > maxY) maxY = point.y
    }
    const rangeX = maxX - minX
    const rangeY = maxY - minY
    if (Math.max(rangeX, rangeY) < MIN_EXCURSION) return

    const axis: 'x' | 'y' = rangeX >= rangeY ? 'x' : 'y'

    let reversals = 0
    let direction: 1 | -1 | 0 = 0
    let extremum = points[0][axis]
    for (let i = 1; i < points.length; i += 1) {
      const value = points[i][axis]
      if (direction === 0) {
        if (value !== extremum) {
          direction = value > extremum ? 1 : -1
          extremum = value
        }
      } else if (direction === 1) {
        if (value > extremum) {
          extremum = value
        } else if (extremum - value >= MIN_EXCURSION) {
          reversals += 1
          direction = -1
          extremum = value
        }
      } else {
        if (value < extremum) {
          extremum = value
        } else if (value - extremum >= MIN_EXCURSION) {
          reversals += 1
          direction = 1
          extremum = value
        }
      }
    }

    if (reversals >= REVERSALS_REQUIRED) {
      points = []
      cooldownUntil = now + COOLDOWN_MS
      onShake()
    }
  }

  window.addEventListener('mousemove', onMouseMove)
}
