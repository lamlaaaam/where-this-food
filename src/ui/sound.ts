/**
 * Tiny synthesised sound engine. Every effect is built from oscillators so the
 * whole thing stays a few kilobytes; the only sample is the 67 easter egg.
 */

import sixSevenAudioUrl from '../../assets/audio/SIX_SEVEN.mp3'

export type SoundName =
  | 'click'
  | 'start'
  | 'round'
  | 'pin'
  | 'hint'
  | 'success'
  | 'perfect'
  | 'result'
  | 'skip'
  | 'fanfare'
  | 'error'
  | 'boo'
  | 'applause'
  | 'cheer'
  | 'achievement'
  | 'combo'
  | 'comboBreak'
  | 'shutter'
  | 'whoosh'
  | 'firework'
  | 'easter'
  | 'stamp'
  | 'slice'

const MUTE_KEY = 'wtf-sound-muted'
const VOLUME_KEY = 'wtf-volume'

let context: AudioContext | null = null
let master: GainNode | null = null
let muted = readMuted()
let volume = readVolume()

let sixSevenBuffer: AudioBuffer | null = null
let sixSevenLoad: Promise<AudioBuffer | null> | null = null
let sixSevenSource: AudioBufferSourceNode | null = null

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

function readVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_KEY)
    if (raw === null) return 0.8
    const value = Number(raw)
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.8
  } catch {
    return 0.8
  }
}

/** Master level. The extra gain makes the quiet synth voices audible on phones. */
function masterLevel(): number {
  return (muted ? 0 : volume) * 1.4
}

export function getVolume(): number {
  return volume
}

export function setVolume(value: number): void {
  volume = Math.min(1, Math.max(0, value))
  // Dragging the slider up is also an unmute.
  if (volume > 0) muted = false
  try {
    localStorage.setItem(VOLUME_KEY, String(volume))
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0')
  } catch {
    // Storage can be unavailable; the level still applies for this session.
  }
  if (master) master.gain.value = masterLevel()
}

export function isMuted(): boolean {
  return muted || volume === 0
}

function ensureAudio(): AudioContext | null {
  if (!context) {
    const Ctor = window.AudioContext
    if (!Ctor) return null
    context = new Ctor()
    master = context.createGain()
    master.gain.value = masterLevel()
    master.connect(context.destination)
  }
  if (context.state === 'suspended') void context.resume()
  return context
}

/** Shared audio context, created on demand. Used by the background music engine. */
export function ensureAudioContext(): AudioContext | null {
  return ensureAudio()
}

/** Master bus for the whole game; muting zeroes it, so music follows the mute toggle. */
export function audioMaster(): GainNode | null {
  return master
}

interface ToneOptions {
  freq: number
  duration?: number
  type?: OscillatorType
  gain?: number
  delay?: number
  slideTo?: number
  attack?: number
}

function tone(options: ToneOptions, now: number): void {
  const audio = context
  const output = master
  if (!audio || !output) return

  const duration = options.duration ?? 0.16
  const start = now + (options.delay ?? 0)
  const attack = options.attack ?? 0.008
  const peak = Math.max(0.0002, options.gain ?? 0.1)

  const oscillator = audio.createOscillator()
  const envelope = audio.createGain()
  oscillator.type = options.type ?? 'sine'
  oscillator.frequency.setValueAtTime(Math.max(20, options.freq), start)
  if (options.slideTo) {
    oscillator.frequency.exponentialRampToValueAtTime(
      Math.max(20, options.slideTo),
      start + duration,
    )
  }

  envelope.gain.setValueAtTime(0.0001, start)
  envelope.gain.exponentialRampToValueAtTime(peak, start + attack)
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration)

  oscillator.connect(envelope)
  envelope.connect(output)
  oscillator.start(start)
  oscillator.stop(start + duration + 0.05)
}

/** Plays a short arpeggio: the delay between notes is in seconds. */
function notes(
  freqs: number[],
  now: number,
  step: number,
  options: Omit<ToneOptions, 'freq' | 'delay'> = {},
): void {
  freqs.forEach((freq, index) => {
    tone({ ...options, freq, delay: index * step }, now)
  })
}

let noiseBuffer: AudioBuffer | null = null

function whiteNoise(audio: AudioContext): AudioBuffer {
  if (noiseBuffer) return noiseBuffer
  const length = Math.floor(audio.sampleRate * 1.2)
  noiseBuffer = audio.createBuffer(1, length, audio.sampleRate)
  const data = noiseBuffer.getChannelData(0)
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1
  return noiseBuffer
}

/** Soft crowd murmur used underneath claps or boos. */
function crowdBed(now: number, duration: number, level: number, frequency: number): void {
  const audio = context
  const output = master
  if (!audio || !output) return

  const source = audio.createBufferSource()
  source.buffer = whiteNoise(audio)
  source.loop = true

  const filter = audio.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = frequency
  filter.Q.value = 0.55

  const envelope = audio.createGain()
  envelope.gain.setValueAtTime(0.0001, now)
  envelope.gain.exponentialRampToValueAtTime(level, now + Math.min(0.16, duration * 0.3))
  envelope.gain.setValueAtTime(level, now + duration * 0.7)
  envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration)

  source.connect(filter)
  filter.connect(envelope)
  envelope.connect(output)
  source.start(now)
  source.stop(now + duration + 0.05)
}

function clap(now: number, level: number): void {
  const audio = context
  const output = master
  if (!audio || !output) return

  const source = audio.createBufferSource()
  source.buffer = whiteNoise(audio)

  const filter = audio.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = 1300 + Math.random() * 2200
  filter.Q.value = 0.9

  const envelope = audio.createGain()
  envelope.gain.setValueAtTime(0.0001, now)
  envelope.gain.exponentialRampToValueAtTime(level * (0.55 + Math.random() * 0.45), now + 0.004)
  envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.055 + Math.random() * 0.035)

  source.connect(filter)
  filter.connect(envelope)
  envelope.connect(output)
  source.start(now, Math.random() * 0.9, 0.12)
}

function applause(now: number, spread: number, count: number, level: number): void {
  for (let i = 0; i < count; i += 1) {
    clap(now + Math.random() * spread, level)
  }
}

/** A low, detuned "booo" with a slow downward slide. */
function booVoice(now: number, duration: number): void {
  const audio = context
  const output = master
  if (!audio || !output) return

  const filter = audio.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 620
  filter.Q.value = 3

  const envelope = audio.createGain()
  envelope.gain.setValueAtTime(0.0001, now)
  envelope.gain.exponentialRampToValueAtTime(0.055, now + 0.14)
  envelope.gain.setValueAtTime(0.055, now + duration * 0.62)
  envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration)

  filter.connect(envelope)
  envelope.connect(output)

  for (const detune of [-14, 0, 12]) {
    const oscillator = audio.createOscillator()
    oscillator.type = 'sawtooth'
    oscillator.detune.value = detune
    oscillator.frequency.setValueAtTime(152, now)
    oscillator.frequency.exponentialRampToValueAtTime(92, now + duration)
    oscillator.connect(filter)
    oscillator.start(now)
    oscillator.stop(now + duration + 0.05)
  }
}

/** Short filtered noise click, used for camera shutters and firework crackle. */
function noisePop(
  now: number,
  level: number,
  frequency: number,
  duration = 0.05,
): void {
  const audio = context
  const output = master
  if (!audio || !output) return

  const source = audio.createBufferSource()
  source.buffer = whiteNoise(audio)

  const filter = audio.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = frequency
  filter.Q.value = 0.9

  const envelope = audio.createGain()
  envelope.gain.setValueAtTime(0.0001, now)
  envelope.gain.exponentialRampToValueAtTime(level, now + 0.003)
  envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration)

  source.connect(filter)
  filter.connect(envelope)
  envelope.connect(output)
  source.start(now, Math.random() * 0.4, duration + 0.02)
}

/** Filtered noise sweep for the round transition whoosh. */
function noiseWhoosh(now: number, duration: number, level: number): void {
  const audio = context
  const output = master
  if (!audio || !output) return

  const source = audio.createBufferSource()
  source.buffer = whiteNoise(audio)
  source.loop = true

  const filter = audio.createBiquadFilter()
  filter.type = 'bandpass'
  filter.Q.value = 1.1
  filter.frequency.setValueAtTime(280, now)
  filter.frequency.exponentialRampToValueAtTime(2600, now + duration * 0.7)
  filter.frequency.exponentialRampToValueAtTime(620, now + duration)

  const envelope = audio.createGain()
  envelope.gain.setValueAtTime(0.0001, now)
  envelope.gain.exponentialRampToValueAtTime(level, now + duration * 0.35)
  envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration)

  source.connect(filter)
  filter.connect(envelope)
  envelope.connect(output)
  source.start(now)
  source.stop(now + duration + 0.05)
}

function achievementChime(now: number): void {
  notes([784, 1047, 1319], now, 0.07, { type: 'triangle', gain: 0.06, duration: 0.32 })
  notes([1047, 1319], now + 0.16, 0.001, { type: 'sine', gain: 0.035, duration: 0.7 })
}

export function playSound(name: SoundName, variant = 0): void {
  if (muted) return
  const audio = ensureAudio()
  if (!audio) return

  const now = audio.currentTime + 0.01

  switch (name) {
    case 'click':
      tone({ freq: 520, slideTo: 720, duration: 0.07, type: 'square', gain: 0.035 }, now)
      break
    case 'start':
      notes([392, 523, 659, 784], now, 0.075, { type: 'triangle', gain: 0.075, duration: 0.2 })
      tone({ freq: 196, duration: 0.4, type: 'sine', gain: 0.05 }, now)
      break
    case 'round':
      notes([523, 784], now, 0.08, { type: 'triangle', gain: 0.055, duration: 0.18 })
      break
    case 'pin': {
      const step = Math.min(10, Math.max(0, variant))
      const base = 660 * Math.pow(2, step / 12)
      tone({ freq: base, slideTo: base * 1.5, duration: 0.08, type: 'triangle', gain: 0.07 }, now)
      tone({ freq: base * 2, duration: 0.05, type: 'sine', gain: 0.03, delay: 0.03 }, now)
      break
    }
    case 'hint':
      notes([659, 880, 1319], now, 0.065, { type: 'triangle', gain: 0.055, duration: 0.22 })
      break
    case 'success':
      notes([523, 659, 784, 1047], now, 0.085, {
        type: 'triangle',
        gain: 0.085,
        duration: 0.34,
      })
      notes([392, 523, 659], now + 0.2, 0.001, {
        type: 'sine',
        gain: 0.04,
        duration: 0.6,
      })
      break
    case 'perfect':
      notes([523, 659, 784, 1047, 1319, 1568], now, 0.07, {
        type: 'triangle',
        gain: 0.09,
        duration: 0.38,
      })
      notes([523, 659, 784, 1047], now + 0.28, 0.001, {
        type: 'sine',
        gain: 0.05,
        duration: 0.7,
      })
      tone({ freq: 2093, duration: 0.5, type: 'sine', gain: 0.025, delay: 0.35 }, now)
      break
    case 'result':
      notes([523, 440], now, 0.1, { type: 'triangle', gain: 0.06, duration: 0.24 })
      break
    case 'skip':
      tone({ freq: 330, slideTo: 150, duration: 0.3, type: 'square', gain: 0.045 }, now)
      tone({ freq: 220, slideTo: 110, duration: 0.4, type: 'sine', gain: 0.05, delay: 0.05 }, now)
      break
    case 'fanfare':
      notes([392, 523, 659, 784, 1047, 1319, 1568], now, 0.09, {
        type: 'triangle',
        gain: 0.085,
        duration: 0.45,
      })
      notes([392, 494, 587, 784], now + 0.35, 0.001, {
        type: 'sine',
        gain: 0.05,
        duration: 1,
      })
      tone({ freq: 2093, duration: 0.7, type: 'sine', gain: 0.02, delay: 0.5 }, now)
      break
    case 'boo':
      crowdBed(now, 1.2, 0.05, 340)
      booVoice(now, 1.05)
      booVoice(now + 0.18, 0.9)
      // Sad trombone slide on top of the crowd.
      tone({ freq: 233, slideTo: 175, duration: 0.28, type: 'sawtooth', gain: 0.05 }, now + 0.05)
      tone({ freq: 196, slideTo: 147, duration: 0.34, type: 'sawtooth', gain: 0.05 }, now + 0.34)
      tone({ freq: 175, slideTo: 110, duration: 0.6, type: 'sawtooth', gain: 0.05 }, now + 0.68)
      tone({ freq: 70, duration: 0.4, type: 'sine', gain: 0.06 }, now)
      break
    case 'applause':
      crowdBed(now, 1.5, 0.045, 950)
      applause(now, 1.15, 30, 0.05)
      notes([784, 988, 1175], now + 0.15, 0.085, {
        type: 'sine',
        gain: 0.02,
        duration: 0.5,
      })
      break
    case 'cheer':
      crowdBed(now, 2.1, 0.085, 1150)
      applause(now, 1.7, 60, 0.06)
      // Rising whistle and a couple of "woo" glides over the clapping.
      tone({ freq: 1350, slideTo: 2300, duration: 0.5, type: 'sine', gain: 0.022 }, now + 0.1)
      tone({ freq: 1500, slideTo: 2500, duration: 0.45, type: 'sine', gain: 0.018 }, now + 0.42)
      tone({ freq: 420, slideTo: 780, duration: 0.6, type: 'triangle', gain: 0.03 }, now + 0.05)
      tone({ freq: 520, slideTo: 900, duration: 0.55, type: 'triangle', gain: 0.025 }, now + 0.3)
      notes([523, 659, 784, 1047], now + 0.05, 0.09, {
        type: 'triangle',
        gain: 0.05,
        duration: 0.9,
      })
      break
    case 'achievement':
      achievementChime(now)
      break
    case 'combo': {
      const step = Math.min(8, Math.max(0, variant))
      const base = 523 * Math.pow(2, step / 12)
      notes([base, base * 1.25, base * 1.5, base * 2], now, 0.06, {
        type: 'triangle',
        gain: 0.06,
        duration: 0.24,
      })
      tone({ freq: base * 2, duration: 0.3, type: 'sine', gain: 0.025, delay: 0.12 }, now)
      break
    }
    case 'comboBreak':
      notes([392, 311, 233], now, 0.09, { type: 'triangle', gain: 0.06, duration: 0.26 })
      tone({ freq: 110, slideTo: 70, duration: 0.35, type: 'sine', gain: 0.05, delay: 0.12 }, now)
      break
    case 'shutter':
      noisePop(now, 0.05, 2600, 0.045)
      noisePop(now + 0.055, 0.035, 1700, 0.06)
      tone({ freq: 180, duration: 0.05, type: 'square', gain: 0.025, delay: 0.02 }, now)
      break
    case 'whoosh':
      noiseWhoosh(now, 0.34, 0.06)
      break
    case 'firework':
      noisePop(now, 0.05, 900 + Math.random() * 1600, 0.13)
      tone({ freq: 95, slideTo: 55, duration: 0.24, type: 'sine', gain: 0.045 }, now)
      noisePop(now + 0.12, 0.025, 2200 + Math.random() * 1400, 0.07)
      break
    case 'easter':
      notes([659, 880, 1175, 1568, 2093], now, 0.055, {
        type: 'triangle',
        gain: 0.055,
        duration: 0.3,
      })
      tone({ freq: 2637, duration: 0.5, type: 'sine', gain: 0.02, delay: 0.24 }, now)
      break
    case 'stamp':
      noisePop(now, 0.06, 700, 0.08)
      tone({ freq: 130, slideTo: 60, duration: 0.22, type: 'square', gain: 0.06 }, now)
      break
    case 'slice':
      noiseWhoosh(now, 0.16, 0.05)
      noisePop(now + 0.04, 0.035, 1800 + Math.random() * 900, 0.05)
      tone(
        {
          freq: 620 + Math.random() * 180,
          slideTo: 980,
          duration: 0.12,
          type: 'triangle',
          gain: 0.035,
        },
        now,
      )
      break
    case 'error':
      tone({ freq: 220, slideTo: 150, duration: 0.16, type: 'square', gain: 0.04 }, now)
      break
    default: {
      const _exhaustive: never = name
      void _exhaustive
      break
    }
  }
}

/**
 * A continuous rising sweep used while the answer line stretches from the
 * player's pin to the real location. The duration is synced to the line
 * animation so the pitch peaks exactly when the line lands.
 */
export function playRisingTone(durationMs = 750): void {
  if (muted) return
  const audio = ensureAudio()
  const output = master
  if (!audio || !output) return

  const duration = Math.max(0.2, durationMs / 1000)
  const now = audio.currentTime + 0.01
  const envelope = audio.createGain()
  envelope.gain.setValueAtTime(0.0001, now)
  envelope.gain.exponentialRampToValueAtTime(0.07, now + Math.min(0.09, duration * 0.25))
  envelope.gain.setValueAtTime(0.07, now + duration * 0.72)
  envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration)
  envelope.connect(output)

  const sweep = (from: number, to: number, type: OscillatorType, level: number): void => {
    const oscillator = audio.createOscillator()
    const voice = audio.createGain()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(from, now)
    oscillator.frequency.exponentialRampToValueAtTime(to, now + duration)
    voice.gain.value = level
    oscillator.connect(voice)
    voice.connect(envelope)
    oscillator.start(now)
    oscillator.stop(now + duration + 0.05)
  }

  sweep(240, 720, 'triangle', 1)
  sweep(360, 1080, 'sine', 0.35)
}

/**
 * The 67 easter egg uses a recorded yell. It is routed through the same master
 * gain as the synth effects so the volume slider and mute button still apply,
 * with an extra trim because the sample is mastered loud. The buffer is decoded
 * once and reused on later triggers.
 */
export function yellSixSeven(onEnd?: () => void): void {
  if (muted) return
  const audio = ensureAudio()
  const output = master
  if (!audio || !output) return

  const play = (buffer: AudioBuffer): void => {
    if (muted) return
    sixSevenSource?.stop()
    const source = audio.createBufferSource()
    source.buffer = buffer
    const trim = audio.createGain()
    trim.gain.value = 0.1
    source.connect(trim)
    trim.connect(output)
    source.onended = () => {
      if (sixSevenSource === source) sixSevenSource = null
      onEnd?.()
    }
    source.start()
    sixSevenSource = source
  }

  if (sixSevenBuffer) {
    play(sixSevenBuffer)
    return
  }

  if (!sixSevenLoad) {
    sixSevenLoad = fetch(sixSevenAudioUrl)
      .then((response) => response.arrayBuffer())
      .then((data) => audio.decodeAudioData(data))
      .then((buffer) => {
        sixSevenBuffer = buffer
        return buffer
      })
      .catch(() => null)
  }

  void sixSevenLoad.then((buffer) => {
    if (buffer) play(buffer)
  })
}

interface DroneHum {
  osc: OscillatorNode
  gain: GainNode
}

let droneHum: DroneHum | null = null

/** Quiet rotor hum for the drone simulator, routed through the master bus. */
export function startDroneHum(): void {
  if (muted) return
  const audio = ensureAudio()
  const output = master
  if (!audio || !output || droneHum) return

  const gain = audio.createGain()
  const now = audio.currentTime
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(0.05, now + 0.6)
  gain.connect(output)

  const osc = audio.createOscillator()
  osc.type = 'sawtooth'
  osc.frequency.value = 92

  const filter = audio.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 420
  osc.connect(filter)
  filter.connect(gain)
  osc.start()

  droneHum = { osc, gain }
}

export function setDroneHum(speed: number): void {
  if (!droneHum) return
  const now = droneHum.osc.context.currentTime
  droneHum.osc.frequency.setTargetAtTime(
    82 + Math.min(70, speed * 2.2),
    now,
    0.1,
  )
  droneHum.gain.gain.setTargetAtTime(muted ? 0.0001 : 0.05, now, 0.1)
}

/** Fades a continuous hum out and stops its oscillators. */
function fadeOutHum(gain: GainNode, oscillators: OscillatorNode[]): void {
  const now = oscillators[0].context.currentTime
  gain.gain.cancelScheduledValues(now)
  gain.gain.setTargetAtTime(0.0001, now, 0.08)
  for (const osc of oscillators) osc.stop(now + 0.5)
}

export function stopDroneHum(): void {
  if (!droneHum) return
  const { osc, gain } = droneHum
  droneHum = null
  fadeOutHum(gain, [osc])
}

type SurfaceHumKind = 'dog' | 'boat'

interface SurfaceHum {
  kind: SurfaceHumKind
  osc: OscillatorNode | null
  osc2: OscillatorNode | null
  gain: GainNode | null
  nextStep: number
}

let surfaceHum: SurfaceHum | null = null

/** Footsteps for the robot dog, engine rumble for the boat. */
export function startSurfaceHum(kind: SurfaceHumKind): void {
  if (muted) return
  const audio = ensureAudio()
  const output = master
  if (!audio || !output || surfaceHum) return

  if (kind === 'dog') {
    // The dog has no engine: it is voiced by footsteps in setSurfaceHum()
    // instead of a continuous tone.
    surfaceHum = { kind, osc: null, osc2: null, gain: null, nextStep: 0 }
    return
  }

  const gain = audio.createGain()
  const now = audio.currentTime
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(0.06, now + 0.5)
  gain.connect(output)

  const filter = audio.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 240
  filter.Q.value = 0.8
  filter.connect(gain)

  const osc = audio.createOscillator()
  osc.type = 'sawtooth'
  osc.frequency.value = 54
  osc.connect(filter)
  osc.start()

  const osc2 = audio.createOscillator()
  osc2.type = 'triangle'
  osc2.frequency.value = 108
  const mix = audio.createGain()
  mix.gain.value = 0.55
  osc2.connect(mix)
  mix.connect(filter)
  osc2.start()

  surfaceHum = { kind, osc, osc2, gain, nextStep: 0 }
}

/** A pair of soft mechanical footfalls, timed like a trot. */
function dogFootfalls(now: number, norm: number): void {
  const level = 0.03 + norm * 0.035
  noisePop(now, level, 430 + Math.random() * 90, 0.045)
  noisePop(now + 0.05, level * 0.85, 340 + Math.random() * 80, 0.04)
  tone(
    {
      freq: 96 + Math.random() * 18,
      type: 'sine',
      duration: 0.08,
      gain: level * 0.7,
      slideTo: 58,
    },
    now,
  )
}

export function setSurfaceHum(speed: number): void {
  if (!surfaceHum) return
  const audio = context
  if (!audio) return
  const now = audio.currentTime

  if (surfaceHum.kind === 'dog') {
    if (speed < 0.25) {
      surfaceHum.nextStep = now
      return
    }
    if (now < surfaceHum.nextStep) return
    // Cadence rises with speed: a slow walk at rest, a fast trot at full pace.
    const norm = Math.min(1, speed / 12)
    surfaceHum.nextStep = now + 0.46 - norm * 0.28
    dogFootfalls(now, norm)
    return
  }

  const { osc, osc2, gain } = surfaceHum
  if (!osc || !osc2 || !gain) return
  const norm = Math.min(1, Math.max(0, speed / 22))
  osc.frequency.setTargetAtTime(52 + norm * 26, now, 0.18)
  osc2.frequency.setTargetAtTime(104 + norm * 52, now, 0.18)
  gain.gain.setTargetAtTime(muted ? 0.0001 : 0.06, now, 0.12)
}

export function stopSurfaceHum(): void {
  if (!surfaceHum) return
  const { osc, osc2, gain } = surfaceHum
  surfaceHum = null
  if (!osc || !osc2 || !gain) return
  fadeOutHum(gain, [osc, osc2])
}
