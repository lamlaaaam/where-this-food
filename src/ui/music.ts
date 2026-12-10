/**
 * Generative lo-fi background loop, synthesised with the Web Audio API so there
 * are no music files to download. A slow four-chord turnaround: soft triangle
 * pads, a sine bass, sparse Rhodes-style keys, brushed hats and vinyl crackle.
 */

import { audioMaster, ensureAudioContext, isMuted } from './sound'

const MUSIC_KEY = 'wtf-music-enabled'
const BPM = 72
const BEAT = 60 / BPM
const BAR = BEAT * 4
const EIGHTH = BEAT / 2
const LOOKAHEAD_MS = 250
const SCHEDULE_AHEAD = 1.4
// The synth voices are deliberately soft; lift the music bus so the loop is
// clearly audible under the sound effects without touching the master slider.
const MUSIC_LEVEL = 1.35

interface Bar {
  pad: number[]
  bass: number
  keys: Array<[number, number, number]> // [eighth note, frequency, velocity]
}

const BARS: Bar[] = [
  {
    pad: [261.63, 329.63, 392.0, 493.88], // Cmaj7
    bass: 65.41,
    keys: [
      [1.5, 659.25, 0.85],
      [4, 783.99, 0.6],
      [6.5, 587.33, 0.45],
    ],
  },
  {
    pad: [220.0, 261.63, 329.63, 392.0], // Am7
    bass: 55.0,
    keys: [
      [2, 523.25, 0.7],
      [5.5, 659.25, 0.5],
    ],
  },
  {
    pad: [174.61, 220.0, 261.63, 329.63], // Fmaj7
    bass: 87.31,
    keys: [
      [0.5, 440.0, 0.6],
      [3, 523.25, 0.65],
      [6, 659.25, 0.4],
    ],
  },
  {
    pad: [196.0, 246.94, 293.66, 349.23], // G7
    bass: 98.0,
    keys: [
      [1, 587.33, 0.55],
      [4.5, 783.99, 0.45],
    ],
  },
]

let bus: GainNode | null = null
let enabled = readEnabled()
let started = false
let tickTimer: number | null = null
let nextBarTime = 0
let barIndex = 0
let hatBuffer: AudioBuffer | null = null

function readEnabled(): boolean {
  try {
    return localStorage.getItem(MUSIC_KEY) !== '0'
  } catch {
    return true
  }
}

export function isMusicEnabled(): boolean {
  return enabled
}

export function setMusicEnabled(value: boolean): void {
  enabled = value
  try {
    localStorage.setItem(MUSIC_KEY, value ? '1' : '0')
  } catch {
    // Storage can be unavailable; the choice simply won't persist.
  }

  const ctx = ensureAudioContext()
  if (ctx) fadeMusic(ctx, 0.25)
  if (value) {
    nextBarTime = 0
    startTicking()
  } else if (tickTimer !== null) {
    window.clearInterval(tickTimer)
    tickTimer = null
  }
}

/** Target gain for the music bus given the enabled/visibility state. */
function musicTarget(): number {
  return enabled && !document.hidden ? MUSIC_LEVEL : 0
}

/** Fades the music bus to the level implied by the enabled/visibility state. */
function fadeMusic(ctx: AudioContext, ramp: number): void {
  if (!bus) return
  bus.gain.cancelScheduledValues(ctx.currentTime)
  bus.gain.setTargetAtTime(musicTarget(), ctx.currentTime, ramp)
}

/** Starts the loop as soon as the browser permits audio (and on the first gesture otherwise). */
export function startMusic(): void {
  if (started) return
  started = true

  const unlockEvents = ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click'] as const

  const unlock = (): void => {
    const ctx = ensureAudioContext()
    // tick() is a no-op until the context is actually running, so this is safe
    // even on the first gesture while the browser is still unlocking audio.
    startTicking()
    if (ctx && ctx.state === 'running') {
      // Audio is unlocked — stop listening for a gesture.
      unlockEvents.forEach((event) => window.removeEventListener(event, unlock, true))
    }
  }

  unlockEvents.forEach((event) =>
    window.addEventListener(event, unlock, { capture: true, passive: true }),
  )

  document.addEventListener('visibilitychange', () => {
    const ctx = ensureAudioContext()
    if (ctx) fadeMusic(ctx, 0.2)
    if (!document.hidden) {
      nextBarTime = 0
      startTicking()
    } else if (tickTimer !== null) {
      window.clearInterval(tickTimer)
      tickTimer = null
    }
  })

  // Try immediately: pages with autoplay permission (installed PWA, high media
  // engagement) start straight away; other browsers wait for the first gesture.
  unlock()
}

function startTicking(): void {
  if (tickTimer !== null) return
  tick()
  tickTimer = window.setInterval(tick, LOOKAHEAD_MS)
}

function tick(): void {
  if (!enabled || isMuted() || document.hidden) return
  const ctx = ensureAudioContext()
  if (!ctx || ctx.state !== 'running') return
  if (!bus) buildBus(ctx)

  if (nextBarTime < ctx.currentTime + 0.05) nextBarTime = ctx.currentTime + 0.2

  while (nextBarTime < ctx.currentTime + SCHEDULE_AHEAD) {
    scheduleBar(ctx, nextBarTime, barIndex)
    nextBarTime += BAR
    barIndex += 1
  }
}

function buildBus(ctx: AudioContext): void {
  const master = audioMaster()
  if (!master) return

  bus = ctx.createGain()
  const target = musicTarget()
  bus.gain.setValueAtTime(0.0001, ctx.currentTime)
  bus.gain.exponentialRampToValueAtTime(Math.max(0.0001, target), ctx.currentTime + (target ? 3 : 0.05))
  bus.connect(master)

  // A short feedback delay adds space without loading an impulse response.
  const delay = ctx.createDelay(0.8)
  delay.delayTime.value = 0.34
  const feedback = ctx.createGain()
  feedback.gain.value = 0.22
  const wet = ctx.createGain()
  wet.gain.value = 0.15
  bus.connect(delay)
  delay.connect(feedback)
  feedback.connect(delay)
  delay.connect(wet)
  wet.connect(master)
}

function scheduleBar(ctx: AudioContext, start: number, index: number): void {
  const bar = BARS[index % BARS.length]
  playPad(ctx, bar.pad, start)
  playBass(ctx, bar.bass, start)
  playHats(ctx, start, index)
  bar.keys.forEach(([step, freq, velocity]) => {
    playKey(ctx, start + step * EIGHTH + jitter(0.012), freq, velocity)
  })
}

function jitter(amount: number): number {
  return (Math.random() * 2 - 1) * amount
}

function playPad(ctx: AudioContext, freqs: number[], start: number): void {
  const out = bus
  if (!out) return

  const end = start + BAR + 1.3
  freqs.forEach((freq, i) => {
    const oscillator = ctx.createOscillator()
    oscillator.type = 'triangle'
    oscillator.frequency.value = freq
    oscillator.detune.value = i % 2 === 0 ? -6 : 6

    const level = ctx.createGain()
    const peak = 0.015
    level.gain.setValueAtTime(0.0001, start)
    level.gain.exponentialRampToValueAtTime(peak, start + 0.85)
    level.gain.setValueAtTime(peak, start + BAR - 0.2)
    level.gain.exponentialRampToValueAtTime(0.0001, end)

    const warmth = ctx.createBiquadFilter()
    warmth.type = 'lowpass'
    warmth.frequency.value = 1500
    warmth.Q.value = 0.4

    const pan = ctx.createStereoPanner()
    pan.pan.value = (i - 1.5) * 0.16

    oscillator.connect(level)
    level.connect(warmth)
    warmth.connect(pan)
    pan.connect(out)
    oscillator.start(start)
    oscillator.stop(end + 0.05)
  })
}

function playBass(ctx: AudioContext, freq: number, start: number): void {
  const out = bus
  if (!out) return

  const root = ctx.createOscillator()
  root.type = 'sine'
  root.frequency.value = freq

  // A quiet octave above gives low notes presence on small speakers.
  const shimmer = ctx.createOscillator()
  shimmer.type = 'triangle'
  shimmer.frequency.value = freq * 2
  const shimmerLevel = ctx.createGain()
  shimmerLevel.gain.value = 0.22

  const envelope = ctx.createGain()
  envelope.gain.setValueAtTime(0.0001, start)
  envelope.gain.exponentialRampToValueAtTime(0.075, start + 0.035)
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + 2.1)

  root.connect(envelope)
  shimmer.connect(shimmerLevel)
  shimmerLevel.connect(envelope)
  envelope.connect(out)

  root.start(start)
  shimmer.start(start)
  root.stop(start + 2.15)
  shimmer.stop(start + 2.15)
}

function playKey(ctx: AudioContext, at: number, freq: number, velocity: number): void {
  const out = bus
  if (!out) return

  const envelope = ctx.createGain()
  const peak = 0.05 * velocity
  envelope.gain.setValueAtTime(0.0001, at)
  envelope.gain.exponentialRampToValueAtTime(peak, at + 0.012)
  envelope.gain.exponentialRampToValueAtTime(0.0001, at + 1.3)

  const body = ctx.createOscillator()
  body.type = 'sine'
  body.frequency.value = freq

  const bell = ctx.createOscillator()
  bell.type = 'triangle'
  bell.frequency.value = freq * 2
  const bellLevel = ctx.createGain()
  bellLevel.gain.value = 0.18

  const warmth = ctx.createBiquadFilter()
  warmth.type = 'lowpass'
  warmth.frequency.value = 2600
  warmth.Q.value = 0.4

  const pan = ctx.createStereoPanner()
  pan.pan.value = jitter(0.25)

  body.connect(envelope)
  bell.connect(bellLevel)
  bellLevel.connect(envelope)
  envelope.connect(warmth)
  warmth.connect(pan)
  pan.connect(out)

  body.start(at)
  bell.start(at)
  body.stop(at + 1.35)
  bell.stop(at + 1.35)
}

function playHats(ctx: AudioContext, start: number, index: number): void {
  const out = bus
  if (!out) return

  const buffer = hatBuffer ?? (hatBuffer = makeHatBuffer(ctx))
  const steps = index % 2 === 0 ? [1.5, 2.5, 3.5] : [0.5, 1.5, 2.5, 3.5]

  steps.forEach((step, i) => {
    const at = start + step * EIGHTH + jitter(0.006)
    const source = ctx.createBufferSource()
    source.buffer = buffer

    const filter = ctx.createBiquadFilter()
    filter.type = 'highpass'
    filter.frequency.value = 6200

    const envelope = ctx.createGain()
    const peak = i % 2 === 0 ? 0.022 : 0.014
    envelope.gain.setValueAtTime(0.0001, at)
    envelope.gain.exponentialRampToValueAtTime(peak, at + 0.004)
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + 0.07)

    source.connect(filter)
    filter.connect(envelope)
    envelope.connect(out)
    source.start(at)
  })
}

function makeHatBuffer(ctx: AudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 0.2)
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i += 1) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.25))
  }
  return buffer
}
