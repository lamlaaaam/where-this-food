/**
 * Mobile easter-egg input: three up-and-down shakes.
 *
 * Uses `accelerationIncludingGravity` so it works regardless of how the phone
 * is held. A "shake" is counted when the phone swings from an upward impulse
 * into a downward one, so one full up-and-down motion counts once.
 *
 * A single HARD shake (much stronger impulse) is detected independently and
 * reported via `onStrongShake`, used to briefly reveal the start-page icons.
 * The triple-shake 67 egg above keeps working exactly as before. The strong
 * detector is per-axis (see below) so it fires for sideways shakes too, not
 * just up-and-down ones.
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

  // Independent strong-shake detection: one hard swing in ANY direction.
  // Uses the per-axis peak-to-peak range over a short window rather than
  // total magnitude: a sideways impulse is perpendicular to gravity, so it
  // barely moves |a| and a magnitude threshold misses it, while the shaken
  // axis itself swings widely. Rotation alone can only swing an axis by
  // 2g ≈ 19.6 (gravity flipping sign on that axis), so the range threshold
  // sits above that — only genuine shake acceleration trips it.
  const STRONG_WINDOW_MS = 800
  const STRONG_AXIS_RANGE = 22
  const STRONG_COOLDOWN_MS = 1500

  let phase: 'up' | 'down' | null = null
  let cycles = 0
  let windowStart = 0
  let lastCycleAt = 0
  let listening = false

  let strongPoints: Array<{ t: number; x: number; y: number; z: number }> = []
  let lastStrongFireAt = Number.NEGATIVE_INFINITY

  const onMotion = (event: DeviceMotionEvent): void => {
    if (document.hidden) return
    const acc = event.accelerationIncludingGravity
    if (!acc || acc.x == null || acc.y == null || acc.z == null) return

    const magnitude = Math.hypot(acc.x, acc.y, acc.z)
    const vertical = magnitude - 9.81
    const now = performance.now()

    // Strong shake (independent of the triple-shake counters below): fire
    // when any single axis has swung STRONG_AXIS_RANGE or more within the
    // window. Samples are only collected outside the post-fire cooldown so
    // the next detection starts from a clean window.
    if (now - lastStrongFireAt > STRONG_COOLDOWN_MS) {
      strongPoints.push({ t: now, x: acc.x, y: acc.y, z: acc.z })
      strongPoints = strongPoints.filter((point) => now - point.t <= STRONG_WINDOW_MS)
      if (strongPoints.length >= 3) {
        let minX = Infinity
        let maxX = -Infinity
        let minY = Infinity
        let maxY = -Infinity
        let minZ = Infinity
        let maxZ = -Infinity
        for (const point of strongPoints) {
          if (point.x < minX) minX = point.x
          if (point.x > maxX) maxX = point.x
          if (point.y < minY) minY = point.y
          if (point.y > maxY) maxY = point.y
          if (point.z < minZ) minZ = point.z
          if (point.z > maxZ) maxZ = point.z
        }
        const widest = Math.max(maxX - minX, maxY - minY, maxZ - minZ)
        if (widest >= STRONG_AXIS_RANGE) {
          lastStrongFireAt = now
          strongPoints = []
          onStrongShake?.()
        }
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

  const MotionEvent = window.DeviceMotionEvent as typeof DeviceMotionEvent & {
    requestPermission?: () => Promise<string>
  }

  // iOS gates sensor events behind DeviceMotionEvent.requestPermission(),
  // which only counts when called from a qualifying gesture handler
  // (touchend/click). A pointerdown attempt fails WITHOUT prompting, so:
  // request only from touchend/click, and keep retrying on later gestures
  // until a definitive granted/denied answer — never latch on a failed
  // attempt. (Android has no permission API and listens immediately.)
  if (typeof MotionEvent.requestPermission === 'function') {
    let decided = false
    const onGesture = (): void => {
      if (listening || decided) return
      MotionEvent.requestPermission!()
        .then((state) => {
          if (state === 'granted') {
            decided = true
            listen()
          } else {
            decided = true
          }
        })
        .catch(() => {
          // Not a qualifying gesture / transient failure: retry next gesture.
        })
    }
    const listen = (): void => {
      if (listening) return
      listening = true
      window.removeEventListener('touchend', onGesture)
      window.removeEventListener('click', onGesture)
      window.addEventListener('devicemotion', onMotion)
    }
    window.addEventListener('touchend', onGesture, { passive: true })
    window.addEventListener('click', onGesture)
  } else {
    window.addEventListener('devicemotion', onMotion)
    listening = true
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
  let lastProcessedAt = Number.NEGATIVE_INFINITY

  const onMouseMove = (event: MouseEvent): void => {
    if (document.hidden) return
    const now = performance.now()
    if (now - lastProcessedAt < 16) return
    lastProcessedAt = now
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
