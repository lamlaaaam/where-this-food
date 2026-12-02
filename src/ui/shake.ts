/**
 * Mobile easter-egg input: three up-and-down shakes.
 *
 * Uses `accelerationIncludingGravity` so it works regardless of how the phone
 * is held. A "shake" is counted when the phone swings from an upward impulse
 * into a downward one, so one full up-and-down motion counts once.
 */
export function startShakeDetector(onShake: () => void): void {
  if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) return
  if (!window.matchMedia?.('(pointer: coarse)').matches) return

  const THRESHOLD = 6.5
  const CYCLES_REQUIRED = 3
  const WINDOW_MS = 2500
  const CYCLE_GAP_MS = 180

  let phase: 'up' | 'down' | null = null
  let cycles = 0
  let windowStart = 0
  let lastCycleAt = 0
  let listening = false

  const onMotion = (event: DeviceMotionEvent): void => {
    const acc = event.accelerationIncludingGravity
    if (!acc || acc.x == null || acc.y == null || acc.z == null) return

    const magnitude = Math.hypot(acc.x, acc.y, acc.z)
    const vertical = magnitude - 9.81
    const now = performance.now()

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
