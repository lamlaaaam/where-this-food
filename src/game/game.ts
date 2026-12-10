import { CONFIG, type HintId } from '../config'
import {
  computeRoundBreakdown,
  scoreAttempt,
  type AttemptScore,
  type RoundBreakdown,
} from './scoring'
import { buildHints } from './hints'
import { loadGoogleMaps } from '../places/service'
import { createMap } from '../map/init'
import { MapInteraction } from '../map/pois'
import { reviewsForDisplay } from '../places/reviews'
import { formatDistance, haversineMeters } from '../data/geo'
import type { DailyPuzzle, Guess, Hint, PlaceData, RoundScore } from '../types'
import { escapeHtml, starString, toast, trapTabKey } from '../ui/utils'
import {
  animateNumber,
  animateOdometer,
  bloom,
  burst,
  finaleBars,
  fireworks,
  flash,
  floatScore,
  haptic,
  PALETTE,
  pulse,
  rain,
  ripple,
  shake,
  wipe,
} from '../ui/effects'
import { getVolume, isMuted, playSound, setVolume, type SoundName } from '../ui/sound'
import { isMusicEnabled, setMusicEnabled } from '../ui/music'
import { triggerSixtySeven } from '../ui/sixtySeven'
import { startMouseShakeDetector, startShakeDetector } from '../ui/shake'
import { msUntilNextPuzzle, puzzleNumber, singaporeDate } from './date'
import { buildShareText, shareResults } from './share'
import {
  averageScore,
  gameTotalDistribution,
  hasAttemptedDate,
  loadStats,
  loadSummary,
  markAttemptedDate,
  recordGame,
  saveSummary,
  type SavedAnswer,
  type SavedSummary,
} from './stats'
import { ACHIEVEMENTS, announceAchievements, loadUnlocked, type AchievementId } from './achievements'
import type { SimKind } from '../drone/droneSim'

const SIM_KINDS: readonly SimKind[] = ['drone', 'dog', 'boat']

function setupError(error?: string): string {
  return error ? `<p class="setup-error">${escapeHtml(error)}</p>` : ''
}

type ResultTier = 'skip' | 'perfect' | 'good' | 'ok' | 'terrible'

const RESULT_TIERS: Record<
  ResultTier,
  { title: string; badge: string; cardClass: string; sound: SoundName }
> = {
  skip: { title: 'Round skipped', badge: '→', cardClass: 'bad', sound: 'skip' },
  perfect: {
    title: 'Shiok! Pin-perfect',
    badge: '✓',
    cardClass: 'good perfect',
    sound: 'perfect',
  },
  good: {
    title: 'Wah, you know this place!',
    badge: '★',
    cardClass: 'good',
    sound: 'cheer',
  },
  ok: { title: 'Not bad lah', badge: '👍', cardClass: 'ok', sound: 'applause' },
  terrible: {
    title: 'Wah lau, so far!',
    badge: '👎',
    cardClass: 'bad',
    sound: 'boo',
  },
}

function resultTier(breakdown: RoundBreakdown | null, skipped: boolean): ResultTier {
  if (skipped || !breakdown) return 'skip'
  if (breakdown.best.distanceMeters <= CONFIG.perfectDistanceMeters) return 'perfect'
  if (breakdown.score >= 70) return 'good'
  if (breakdown.score >= 25) return 'ok'
  return 'terrible'
}

function summaryMessage(totalScore: number): string {
  if (totalScore >= 450) return 'Hawker legend. You know this island by heart, can.'
  if (totalScore >= 350) return 'Shiok ah! Serious foodie energy.'
  if (totalScore >= 200) {
    return 'Solid lah — a few more laps around the island and you are unstoppable.'
  }
  return 'Alamak. Every food journey starts somewhere — come back tomorrow!'
}

/**
 * The result card's opening animation scales it down, and getBoundingClientRect
 * includes that transform. Measuring its untransformed size keeps the map frame
 * accurate while the card is still popping in.
 */
function settledRect(element: HTMLElement): DOMRect {
  const rect = element.getBoundingClientRect()
  const width = element.offsetWidth || rect.width
  const height = element.offsetHeight || rect.height
  const centreX = rect.left + rect.width / 2
  const centreY = rect.top + rect.height / 2
  return new DOMRect(centreX - width / 2, centreY - height / 2, width, height)
}

export class Game {
  private readonly root: HTMLElement
  private apiKey = ''

  private roundIndex = 0
  private totalScore = 0
  private roundScores: RoundScore[] = []
  private dailyPlaces: PlaceData[] = []
  private puzzleDate = ''
  private usingDefaultPuzzle = false
  private puzzleFailureReason = ''

  private map: google.maps.Map | null = null
  private mapElement: HTMLElement | null = null
  private mapKeyboardElement: HTMLElement | null = null
  private keyboardPinAnnounced = false
  private interaction: MapInteraction | null = null
  private resetPanelTabs: (() => void) | null = null

  private currentPlace: PlaceData | null = null
  private hints: Hint[] = []
  private roundOver = false
  private loading = false
  private combo = 0
  private previousCombo = 0
  private lastRoundScore: number | null = null
  private achievementsEligible = false
  private firstAttempt = false
  private sixtySevenFired = false
  private sixTapAt = 0
  private iconsRevealTimer: number | null = null
  private iconsPinned = false
  private simOpen = false
  private inGame = false
  private allowUnload = false
  private skipConfirmTimer: number | null = null
  private countdownTimer: number | null = null
  private reloading = false
  private readonly photosRevealed = new Set<string>()

  constructor(root: HTMLElement) {
    this.root = root
    window.addEventListener('resize', this.handleResize)
    window.addEventListener('beforeunload', this.handleBeforeUnload)
    document.addEventListener('keydown', this.handleSecretKeys)
    startShakeDetector(
      () => {
        if (!this.simOpen) triggerSixtySeven()
      },
      () => this.revealMenuIcons(),
    )
    startMouseShakeDetector(() => this.revealMenuIcons())
  }

  private menuElement(): HTMLElement | null {
    try {
      return this.screen().querySelector<HTMLElement>('.menu')
    } catch {
      return null
    }
  }

  // Shake (one hard phone shake, or a vigorous mouse shake on desktop)
  // briefly reveals the start-page secret icons, brightly lit, for ~6s.
  private revealMenuIcons(): void {
    if (this.simOpen) return
    if (this.iconsPinned) return
    const menu = this.menuElement()
    if (!menu) return
    menu.classList.add('is-icons-revealed')
    if (this.iconsRevealTimer !== null) window.clearTimeout(this.iconsRevealTimer)
    this.iconsRevealTimer = window.setTimeout(() => {
      this.iconsRevealTimer = null
      menu.classList.remove('is-icons-revealed')
    }, 6000)
  }

  private togglePinnedIcons(): void {
    this.iconsPinned = !this.iconsPinned
    document.getElementById('menu-secrets')?.setAttribute('aria-pressed', String(this.iconsPinned))
    if (this.iconsRevealTimer !== null) window.clearTimeout(this.iconsRevealTimer)
    this.iconsRevealTimer = null
    const menu = this.menuElement()
    if (this.iconsPinned) {
      menu?.classList.add('is-icons-revealed')
    } else {
      menu?.classList.remove('is-icons-revealed')
    }
  }

  // Secret keys: '6' then '7' for the 67 egg. All menu secrets (slice/flappy/robots) live behind the shake-revealed start-page icons.
  private readonly handleSecretKeys = (event: KeyboardEvent): void => {
    if (this.simOpen) return
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
    const target = event.target as HTMLElement | null
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable)
    ) {
      return
    }
    if (event.key === '6') {
      this.sixTapAt = performance.now()
      return
    }
    if (event.key === '7' && performance.now() - this.sixTapAt < 1500) {
      this.sixTapAt = 0
      triggerSixtySeven()
      return
    }
  }

  private openSliceGame(): void {
    if (this.simOpen) return
    this.simOpen = true
    playSound('whoosh')
    void import('../games/sliceGame')
      .then(({ startSliceGame }) => {
        startSliceGame(() => {
          this.simOpen = false
        })
      })
      .catch(() => {
        this.simOpen = false
        toast('The slice game could not load.')
      })
  }

  private openFlappy(): void {
    if (this.simOpen) return
    this.simOpen = true
    playSound('whoosh')
    void import('../games/flappyGame')
      .then(({ startFlappyGame }) => {
        startFlappyGame(() => {
          this.simOpen = false
        })
      })
      .catch(() => {
        this.simOpen = false
        toast('Flappy Shiok! could not load.')
      })
  }

  private openSim(kind: SimKind): void {
    if (this.simOpen) return
    this.simOpen = true
    playSound('whoosh')
    void import('../drone/droneSim')
      .then(({ startSim }) => {
        startSim(kind, () => {
          this.simOpen = false
        })
      })
      .catch(() => {
        this.simOpen = false
        toast('Simulator could not load.')
      })
  }

  // Starting a run spends the day's attempt, so leaving mid-game needs a
  // confirmation. Browsers show their own wording; we can only opt in.
  private readonly handleBeforeUnload = (event: BeforeUnloadEvent): void => {
    if (!this.inGame || this.allowUnload) return
    event.preventDefault()
    event.returnValue = ''
  }

  async boot(): Promise<void> {
    this.apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? ''
    if (!this.apiKey) {
      this.renderKeyProblem()
      return
    }

    this.renderShell()

    try {
      await this.loadPuzzleWithFallback()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.renderPuzzleError(message)
      return
    }
    this.renderPuzzleWarning()
    this.renderMenu()
  }

  private readonly handleResize = (): void => {
    if (this.map) google.maps.event.trigger(this.map, 'resize')
  }

  private readonly handleMapKeys = (event: KeyboardEvent): void => {
    if (!this.interaction || this.roundOver || this.loading) return
    const fine = event.shiftKey
    switch (event.key) {
      case 'ArrowUp': event.preventDefault(); this.interaction.moveKeyboardGuess(0, -1, fine); break
      case 'ArrowDown': event.preventDefault(); this.interaction.moveKeyboardGuess(0, 1, fine); break
      case 'ArrowLeft': event.preventDefault(); this.interaction.moveKeyboardGuess(-1, 0, fine); break
      case 'ArrowRight': event.preventDefault(); this.interaction.moveKeyboardGuess(1, 0, fine); break
      case 'Enter':
        if (this.interaction.getGuess()) {
          event.preventDefault()
          document.getElementById('confirm-guess')?.focus()
        }
        break
      case '+': case '=': event.preventDefault(); this.zoomMapBy(1); break
      case '-': case '_': event.preventDefault(); this.zoomMapBy(-1); break
      default: return
    }
    if (event.key.startsWith('Arrow') && !this.keyboardPinAnnounced && this.interaction.getGuess()) {
      this.keyboardPinAnnounced = true
      this.announce('Pin placed. Keep using the arrow keys to adjust, then Tab to Confirm Guess.')
    }
  }

  private zoomMapBy(delta: number): void {
    if (!this.map) return
    const zoom = this.map.getZoom()
    if (typeof zoom !== 'number') return
    this.map.setZoom(Math.min(18, Math.max(9, zoom + delta)))
  }

  private async loadPuzzleWithFallback(): Promise<void> {
    let dailyError = ''
    try {
      await this.loadDailyPuzzle()
      return
    } catch (error) {
      dailyError = this.errorMessage(error)
    }

    try {
      await this.loadDefaultPuzzle()
      this.usingDefaultPuzzle = true
      this.puzzleFailureReason = dailyError
    } catch (error) {
      throw new Error(
        `${dailyError} A default puzzle is also unavailable: ${this.errorMessage(error)}`,
      )
    }
  }

  private async loadDailyPuzzle(): Promise<void> {
    const today = singaporeDate()
    const url = `${import.meta.env.BASE_URL}puzzles/${today}.json`
    // Dated puzzle files are immutable for their day, so they may use the
    // HTTP cache (index.html also prefetches today's file in parallel).
    const puzzle = await this.fetchPuzzle(url, true)

    if (puzzle.source === 'default') {
      throw new Error('The daily puzzle file is a default puzzle.')
    }
    if (puzzle.date !== today) {
      throw new Error(`Today's puzzle is not available (expected ${today} SGT).`)
    }
    this.applyPuzzle(puzzle)
  }

  private async loadDefaultPuzzle(): Promise<void> {
    const url = `${import.meta.env.BASE_URL}daily-puzzle-default.json`
    const puzzle = await this.fetchPuzzle(url)
    this.applyPuzzle(puzzle)
  }

  /**
   * The page can stay open across midnight SGT. Re-check the date when a game
   * starts so the player always gets the puzzle for the current day.
   */
  private async ensurePuzzleForToday(): Promise<void> {
    if (this.puzzleDate === singaporeDate()) return

    try {
      await this.loadDailyPuzzle()
      this.usingDefaultPuzzle = false
      this.puzzleFailureReason = ''
    } catch (error) {
      const dailyError = this.errorMessage(error)
      let fallbackLoaded = false
      try {
        await this.loadDefaultPuzzle()
        fallbackLoaded = true
      } catch {
        // Keep the previously loaded puzzle if the fallback is unavailable.
      }
      this.usingDefaultPuzzle = fallbackLoaded
      this.puzzleFailureReason = fallbackLoaded ? dailyError : ''
    }

    this.renderPuzzleWarning()
  }

  private async fetchPuzzle(url: string, cacheable = false): Promise<DailyPuzzle> {
    const label = url.split('/').pop() ?? 'puzzle'
    const response = await fetch(url, { cache: cacheable ? 'default' : 'no-store' })
    if (!response.ok) {
      throw new Error(`Could not load ${label} (HTTP ${response.status}).`)
    }

    let puzzle: DailyPuzzle
    try {
      puzzle = (await response.json()) as DailyPuzzle
    } catch {
      throw new Error(`${label} is not valid JSON.`)
    }

    this.validatePuzzle(puzzle, label)
    return puzzle
  }

  private validatePuzzle(puzzle: DailyPuzzle, label: string): void {
    if (!puzzle || typeof puzzle !== 'object') throw new Error(`${label} is invalid.`)
    if (typeof puzzle.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(puzzle.date)) {
      throw new Error(`${label} has an invalid date.`)
    }
    if (!Array.isArray(puzzle.places) || puzzle.places.length < CONFIG.totalRounds) {
      throw new Error(`${label} is incomplete.`)
    }
    puzzle.places.forEach((place, i) => {
      if (!place || typeof place !== 'object') throw new Error(`${label} place ${i + 1} is invalid.`)
      if (typeof place.placeId !== 'string' || !place.placeId) throw new Error(`${label} place ${i + 1} missing placeId.`)
      if (typeof place.name !== 'string' || !place.name) throw new Error(`${label} place ${i + 1} missing name.`)
      if (typeof place.address !== 'string') throw new Error(`${label} place ${i + 1} missing address.`)
      if (!place.location || typeof place.location.lat !== 'number' || typeof place.location.lng !== 'number') {
        throw new Error(`${label} place ${i + 1} has invalid location.`)
      }
      if (
        !Number.isFinite(place.location.lat) || place.location.lat < -90 || place.location.lat > 90 ||
        !Number.isFinite(place.location.lng) || place.location.lng < -180 || place.location.lng > 180
      ) {
        throw new Error(`${label} place ${i + 1} has invalid location.`)
      }
      if (
        place.rating !== undefined &&
        (typeof place.rating !== 'number' || !Number.isFinite(place.rating))
      ) {
        throw new Error(`${label} place ${i + 1} has invalid rating.`)
      }
      if (
        place.userRatingsTotal !== undefined &&
        (typeof place.userRatingsTotal !== 'number' || !Number.isFinite(place.userRatingsTotal))
      ) {
        throw new Error(`${label} place ${i + 1} has invalid userRatingsTotal.`)
      }
      if (!Array.isArray(place.photos) || !Array.isArray(place.reviews) || !Array.isArray(place.types)) {
        throw new Error(`${label} place ${i + 1} has invalid fields.`)
      }
      if (!place.photos.every((photo) => typeof photo === 'string')) {
        throw new Error(`${label} place ${i + 1} has invalid photos.`)
      }
      for (const [reviewIndex, review] of place.reviews.entries()) {
        if (
          !review || typeof review !== 'object' ||
          typeof review.author !== 'string' ||
          typeof review.text !== 'string' ||
          typeof review.relativeTime !== 'string' ||
          typeof review.rating !== 'number' || !Number.isFinite(review.rating)
        ) {
          throw new Error(`${label} place ${i + 1} review ${reviewIndex + 1} is invalid.`)
        }
      }
    })
  }

  private applyPuzzle(puzzle: DailyPuzzle): void {
    this.puzzleDate = puzzle.date
    this.dailyPlaces = puzzle.places

    const puzzleHud = document.getElementById('hud-puzzle')
    if (puzzleHud) puzzleHud.textContent = `#${puzzleNumber(puzzle.date)}`
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
  }

  private renderPuzzleWarning(): void {
    const warning = document.getElementById('puzzle-warning')
    const detail = document.getElementById('puzzle-warning-detail')
    if (!warning) return

    warning.hidden = !this.usingDefaultPuzzle
    if (detail) {
      detail.textContent = this.puzzleFailureReason
        ? `${this.puzzleFailureReason} You are playing the default puzzle generated on ${this.puzzleDate}.`
        : `You are playing the default puzzle generated on ${this.puzzleDate}.`
    }
  }

  private renderPuzzleError(message: string): void {
    this.root.innerHTML = `
      <div class="setup">
        <div class="setup-card">
          <span class="brand-mark large">WTF</span>
          <h1>Today's puzzle is unavailable</h1>
          <p class="setup-error">${escapeHtml(message)}</p>
          <p class="fineprint">The daily puzzle is generated once a day. Please check back later.</p>
        </div>
      </div>
    `
  }

  private renderSetup(error?: string): void {
    this.root.innerHTML = `
      <div class="setup">
        <div class="setup-card">
          <span class="brand-mark large">WTF</span>
          <h1>Where This Food</h1>
          <p class="lede">Add your Google Maps API key to <code>.env</code> and restart the app.</p>
          ${setupError(error)}
          <pre class="env-example">VITE_GOOGLE_MAPS_API_KEY=your_key_here</pre>
          <p class="fineprint">
            Enable the Maps JavaScript API and Places API (New), then restrict the key by HTTP
            referrer (localhost and your GitHub Pages domain). Keys are read only from
            <code>.env</code> — nothing is stored in the browser.
          </p>
        </div>
      </div>
    `
  }

  private renderKeyProblem(error?: string): void {
    if (import.meta.env.DEV) {
      this.renderSetup(error)
      return
    }
    this.renderConfigurationError(error)
  }

  private renderConfigurationError(error?: string): void {
    this.root.innerHTML = `
      <div class="setup">
        <div class="setup-card">
          <span class="brand-mark large">WTF</span>
          <h1>Game configuration error</h1>
          <p class="lede">This build is missing its Google Maps configuration.</p>
          ${setupError(error)}
          <p class="fineprint">Please check back later. No action is needed from players.</p>
        </div>
      </div>
    `
  }

  private renderShell(): void {
    this.root.innerHTML = `
      <div class="app">
        <header class="topbar">
          <div class="brand">
            <span class="brand-mark">WTF</span>
            <span class="brand-text">Where This Food?<small>Singapore edition</small></span>
          </div>
          <div class="hud hud-meta">
            <div class="hud-item"><span class="hud-label">Puzzle</span><span class="hud-value" id="hud-puzzle">#${puzzleNumber(singaporeDate())}</span></div>
            <div class="hud-item hud-item-countdown"><span class="hud-label">Next puzzle</span><span class="hud-value" id="hud-countdown">--:--:--</span></div>
          </div>
          <div class="hud hud-core">
            <div class="hud-item hud-item-round"><span class="hud-label">Round</span><span class="hud-value" id="hud-round">—</span></div>
            <div class="hud-item hud-item-total"><span class="hud-label">Total</span><span class="hud-value" id="hud-total"><span id="hud-total-value">—</span><span class="hud-total-max" id="hud-total-max"></span></span></div>
          </div>
          <div class="hud-actions">
            <button class="hud-stats-btn" id="open-achievements" type="button" aria-label="Open achievements" title="Achievements">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M17 6h2a2 2 0 0 1 0 4h-2"/><path d="M7 6H5a2 2 0 0 0 0 4h2"/></svg>
            </button>
            <button class="hud-stats-btn" id="open-stats" type="button" aria-label="Open stats" title="Stats">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20v-11"/></svg>
            </button>
            <div class="audio-control">
              <button class="hud-stats-btn" id="audio-toggle" type="button" aria-haspopup="dialog" aria-expanded="false" aria-label="Audio settings" title="Audio">
                <span class="audio-icon">${soundIcon(isMuted())}</span>
              </button>
              <div class="audio-popover" id="audio-popover" role="dialog" aria-label="Audio settings" hidden>
                <label class="audio-row">
                  <span>Volume</span>
                  <input id="volume-slider" type="range" min="0" max="100" step="1" value="${Math.round(getVolume() * 100)}" aria-label="Volume">
                </label>
                <label class="audio-row audio-switch">
                  <span>Music</span>
                  <input id="music-toggle" type="checkbox" ${isMusicEnabled() ? 'checked' : ''}>
                </label>
              </div>
            </div>
            <button class="hud-stats-btn hud-home" id="open-menu" type="button" aria-label="Main menu" title="Main menu" hidden>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/></svg>
            </button>
          </div>
        </header>
        <div class="puzzle-warning" id="puzzle-warning" hidden>
          <span class="puzzle-warning-icon" aria-hidden="true">⚠️</span>
          <div>
            <strong>Daily puzzle generation failed — default puzzle in use</strong>
            <span id="puzzle-warning-detail"></span>
          </div>
        </div>
        <main id="screen" class="screen"></main>
        <div class="sr-live" id="sr-live" aria-live="polite" aria-atomic="true"></div>
      </div>
    `
    document.getElementById('open-achievements')?.addEventListener('click', () => this.showAchievementsModal())
    document.getElementById('open-stats')?.addEventListener('click', () => this.showStatsModal())
    document.getElementById('open-menu')?.addEventListener('click', () => this.handleHome())

    const audioButton = document.getElementById('audio-toggle') as HTMLButtonElement | null
    const audioIcon = audioButton?.querySelector<HTMLElement>('.audio-icon') ?? null
    const audioPopover = document.getElementById('audio-popover')
    const volumeSlider = document.getElementById('volume-slider') as HTMLInputElement | null
    const musicToggle = document.getElementById('music-toggle') as HTMLInputElement | null
    const audioControl = audioPopover?.parentElement ?? null

    const syncAudioUI = (): void => {
      const percent = Math.round(getVolume() * 100)
      const mutedNow = isMuted()
      if (audioIcon) audioIcon.innerHTML = soundIcon(mutedNow)
      if (audioButton) {
        audioButton.classList.toggle('is-muted', mutedNow)
        audioButton.title = `Audio · ${percent}%`
        audioButton.setAttribute('aria-label', `Audio settings, volume ${percent} percent`)
      }
      if (volumeSlider && volumeSlider.value !== String(percent)) {
        volumeSlider.value = String(percent)
      }
      if (musicToggle) musicToggle.checked = isMusicEnabled()
    }

    const setPopover = (open: boolean): void => {
      if (!audioPopover || !audioButton) return
      audioPopover.hidden = !open
      audioButton.setAttribute('aria-expanded', String(open))
    }

    audioButton?.addEventListener('click', () => {
      setPopover(audioPopover?.hidden ?? true)
      playSound('click')
    })

    volumeSlider?.addEventListener('input', () => {
      if (!volumeSlider) return
      setVolume(Number(volumeSlider.value) / 100)
      syncAudioUI()
    })
    volumeSlider?.addEventListener('change', () => playSound('click'))

    musicToggle?.addEventListener('change', () => {
      if (!musicToggle) return
      setMusicEnabled(musicToggle.checked)
      playSound('click')
    })

    document.addEventListener('pointerdown', (event) => {
      if (!audioPopover || audioPopover.hidden) return
      if (event.target instanceof Node && audioControl?.contains(event.target)) return
      setPopover(false)
    })
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') setPopover(false)
    })

    syncAudioUI()

    // Secret: tap the logo five times quickly.
    const brand = document.querySelector<HTMLElement>('.brand .brand-mark')
    let taps: number[] = []
    brand?.addEventListener('click', () => {
      const now = performance.now()
      taps = taps.filter((time) => now - time < 1800)
      taps.push(now)
      if (taps.length >= 5) {
        taps = []
        this.triggerEasterEgg()
      }
    })

    this.startCountdown()
  }

  private startCountdown(): void {
    if (this.countdownTimer !== null) window.clearInterval(this.countdownTimer)

    // Background tabs throttle timers, so re-sync as soon as the tab is visible again.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.syncCountdown()
    })

    this.syncCountdown()
    this.countdownTimer = window.setInterval(() => this.syncCountdown(), 1000)
  }

  private syncCountdown(): void {
    // Midnight in Singapore means a new puzzle: reload so the whole app starts fresh.
    if (this.puzzleDate && singaporeDate() > this.puzzleDate) {
      this.reloadForNewPuzzle()
      return
    }

    const element = document.getElementById('hud-countdown')
    if (!element) return
    const totalSeconds = Math.max(0, Math.ceil(msUntilNextPuzzle() / 1000))
    const hours = Math.floor(totalSeconds / 3600)
    const minutes = Math.floor((totalSeconds % 3600) / 60)
    const seconds = totalSeconds % 60
    element.textContent = [hours, minutes, seconds]
      .map((part) => String(part).padStart(2, '0'))
      .join(':')
  }

  private reloadForNewPuzzle(): void {
    if (this.reloading) return
    this.reloading = true
    this.allowUnload = true
    if (this.countdownTimer !== null) {
      window.clearInterval(this.countdownTimer)
      this.countdownTimer = null
    }
    toast("🌅 New puzzle! Loading today's game…")
    window.setTimeout(() => window.location.reload(), 1200)
  }

  private triggerEasterEgg(): void {
    const brand = document.querySelector<HTMLElement>('.brand .brand-mark')
    const rect = brand?.getBoundingClientRect()
    const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2
    const y = rect ? rect.top + rect.height / 2 : 60

    playSound('easter')
    haptic([10, 40, 10, 40, 30])
    bloom(x, y, 'rgba(250, 204, 21, 0.75)', 320)
    burst({ x, y, count: 90, colors: PALETTE.perfect, power: 11, gravity: 0.16 })
    toast('🥟 Secret hawker unlocked — you found the easter egg!')
    this.announce('Easter egg found.')
  }

  private fireSixtySeven(force = false): void {
    if (this.sixtySevenFired && !force) return
    this.sixtySevenFired = true
    triggerSixtySeven()
  }

  private renderMenu(): void {
    this.setPlayingLayout(false)
    this.inGame = false
    this.setHomeVisible(false)
    window.scrollTo(0, 0)
    const screen = this.screen()
    const attempted = hasAttemptedDate(this.puzzleDate)
    const savedSummary = loadSummary(this.puzzleDate)
    screen.innerHTML = `
      <section class="menu">
        <div class="menu-glow"></div>
        <div class="menu-haze" aria-hidden="true"></div>
        <div class="menu-clouds" aria-hidden="true">
          <span class="cloud" style="--top: 4%; --w: 300px; --h: 84px; --t: 96s; --d: -12s; --o: 0.3"></span>
          <span class="cloud" style="--top: 15%; --w: 220px; --h: 64px; --t: 128s; --d: -58s; --o: 0.24"></span>
          <span class="cloud" style="--top: 27%; --w: 380px; --h: 104px; --t: 164s; --d: -96s; --o: 0.18"></span>
          <span class="cloud" style="--top: 9%; --w: 170px; --h: 54px; --t: 78s; --d: -34s; --o: 0.26"></span>
        </div>
        <div class="menu-skyline" aria-hidden="true">
          <svg viewBox="0 0 1200 200" preserveAspectRatio="xMidYMax slice" focusable="false">
            <g fill="currentColor">
              <rect x="20" y="120" width="46" height="80"/>
              <rect x="74" y="92" width="30" height="108"/>
              <rect x="112" y="140" width="54" height="60"/>
              <rect x="174" y="104" width="26" height="96"/>
              <rect x="208" y="132" width="40" height="68"/>
              <path d="M300 200v-44q0-26 26-26t26 26v44Z"/>
              <path d="M352 200v-38q0-22 22-22t22 22v38Z"/>
              <rect x="566" y="78" width="34" height="122" rx="3"/>
              <rect x="628" y="78" width="34" height="122" rx="3"/>
              <rect x="690" y="78" width="34" height="122" rx="3"/>
              <path d="M548 74q6-18 26-18h152q20 0 26 18l6 12q1 5-4 5H546q-5 0-4-5Z"/>
              <rect x="812" y="120" width="7" height="80"/>
              <path d="M780 124q36-40 72 0 12 4 0 12h-72q-12-8 0-12Z"/>
              <rect x="884" y="100" width="7" height="100"/>
              <path d="M850 104q38-42 76 0 12 4 0 12h-76q-12-8 0-12Z"/>
              <rect x="956" y="132" width="7" height="68"/>
              <path d="M926 136q34-36 68 0 11 4 0 11h-68q-11-7 0-11Z"/>
              <path d="M1040 200v-52q0-14 22-22-16 22 8 34 10-24 22-34 22 8 22 22v52Z"/>
              <rect x="1120" y="118" width="30" height="82"/>
              <rect x="1158" y="142" width="34" height="58"/>
              <g class="windows">
                <rect class="win" x="28" y="132" width="3" height="5" style="animation-delay:-1.2s"/>
                <rect class="win" x="38" y="132" width="3" height="5" style="animation-delay:-6.4s"/>
                <rect class="win" x="48" y="132" width="3" height="5" style="animation-delay:-3.1s"/>
                <rect class="win" x="28" y="150" width="3" height="5" style="animation-delay:-8.5s"/>
                <rect class="win" x="48" y="150" width="3" height="5" style="animation-delay:-4.7s"/>
                <rect class="win" x="38" y="168" width="3" height="5" style="animation-delay:-9.8s"/>
                <rect class="win" x="80" y="104" width="3" height="5" style="animation-delay:-2.6s"/>
                <rect class="win" x="90" y="104" width="3" height="5" style="animation-delay:-7.3s"/>
                <rect class="win" x="80" y="122" width="3" height="5" style="animation-delay:-5.2s"/>
                <rect class="win" x="90" y="140" width="3" height="5" style="animation-delay:-0.6s"/>
                <rect class="win" x="80" y="158" width="3" height="5" style="animation-delay:-8.1s"/>
                <rect class="win" x="120" y="152" width="4" height="6" style="animation-delay:-3.8s"/>
                <rect class="win" x="136" y="152" width="4" height="6" style="animation-delay:-9.2s"/>
                <rect class="win" x="152" y="152" width="4" height="6" style="animation-delay:-1.7s"/>
                <rect class="win" x="120" y="170" width="4" height="6" style="animation-delay:-6.9s"/>
                <rect class="win" x="152" y="170" width="4" height="6" style="animation-delay:-4.4s"/>
                <rect class="win" x="572" y="92" width="3" height="5" style="animation-delay:-2.2s"/>
                <rect class="win" x="576" y="112" width="3" height="5" style="animation-delay:-7.7s"/>
                <rect class="win" x="634" y="92" width="3" height="5" style="animation-delay:-5.6s"/>
                <rect class="win" x="638" y="128" width="3" height="5" style="animation-delay:-0.9s"/>
                <rect class="win" x="696" y="94" width="3" height="5" style="animation-delay:-8.8s"/>
                <rect class="win" x="700" y="114" width="3" height="5" style="animation-delay:-3.4s"/>
                <rect class="win" x="1128" y="132" width="3" height="5" style="animation-delay:-6.2s"/>
                <rect class="win" x="1138" y="132" width="3" height="5" style="animation-delay:-1.5s"/>
                <rect class="win" x="1128" y="152" width="3" height="5" style="animation-delay:-9.5s"/>
                <rect class="win" x="1166" y="154" width="3" height="5" style="animation-delay:-4.1s"/>
                <rect class="win" x="1176" y="154" width="3" height="5" style="animation-delay:-7.9s"/>
                <rect class="win" x="1166" y="174" width="3" height="5" style="animation-delay:-2.9s"/>
              </g>
            </g>
          </svg>
        </div>
        <button class="menu-wheel" id="menu-wheel" type="button" aria-label="Secret game: Slice Shiok!" title="Spin the ferris wheel">
          <svg viewBox="0 0 200 200" focusable="false" aria-hidden="true">
            <g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round">
              <path d="M100 88 64 200M100 88 136 200"/>
              <g class="wheel-rotor">
                <circle cx="100" cy="88" r="66"/>
                <path d="M100 22v132M34 88h132M53.3 41.3l93.4 93.4M53.3 134.7l93.4-93.4"/>
                <g fill="currentColor" stroke="none">
                  <circle cx="100" cy="22" r="4.5"/>
                  <circle cx="133" cy="55" r="4.5"/>
                  <circle cx="157.2" cy="75" r="4.5"/>
                  <circle cx="166" cy="88" r="4.5"/>
                  <circle cx="157.2" cy="101" r="4.5"/>
                  <circle cx="133" cy="121" r="4.5"/>
                  <circle cx="100" cy="154" r="4.5"/>
                  <circle cx="67" cy="121" r="4.5"/>
                  <circle cx="42.8" cy="101" r="4.5"/>
                  <circle cx="34" cy="88" r="4.5"/>
                  <circle cx="42.8" cy="75" r="4.5"/>
                  <circle cx="67" cy="55" r="4.5"/>
                </g>
              </g>
              <circle cx="100" cy="88" r="7" fill="currentColor" stroke="none"/>
            </g>
          </svg>
        </button>
        <div class="menu-robots" role="group" aria-label="Robot simulators">
          <div class="menu-scenery" aria-hidden="true">
            <span class="menu-land"></span>
            <svg class="menu-water" viewBox="0 0 240 80" preserveAspectRatio="none" focusable="false" aria-hidden="true">
              <path d="M0 24C30 12 60 36 90 24S150 12 180 24s30 8 60-2v58H0Z" fill="rgba(57,208,255,0.12)"/>
              <path d="M2 26C32 14 62 38 92 26s58-14 88-2 30 8 58-2" fill="none" stroke="rgba(57,208,255,0.35)" stroke-width="2"/>
              <path d="M18 48q14-8 28 0t28 0 28 0 28 0" fill="none" stroke="rgba(57,208,255,0.22)" stroke-width="2" stroke-linecap="round"/>
              <path d="M118 62q14-8 28 0t28 0 28 0" fill="none" stroke="rgba(57,208,255,0.18)" stroke-width="2" stroke-linecap="round"/>
            </svg>
          </div>
          <button class="menu-robot" type="button" data-menu-sim="drone" aria-label="Drone simulator" title="Drone simulator">
            <svg viewBox="0 0 48 48" focusable="false" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <ellipse cx="11" cy="11" rx="8" ry="4.5"/>
              <ellipse cx="37" cy="11" rx="8" ry="4.5"/>
              <ellipse cx="11" cy="37" rx="8" ry="4.5"/>
              <ellipse cx="37" cy="37" rx="8" ry="4.5"/>
              <path d="M16 15l5 5M32 15l-5 5M16 33l5-5M32 33l-5-5"/>
              <rect x="19" y="19" width="10" height="10" rx="3"/>
              <circle cx="24" cy="24" r="1.8" fill="currentColor" stroke="none"/>
            </svg>
          </button>
          <button class="menu-robot" type="button" data-menu-sim="dog" aria-label="Dog simulator" title="Dog simulator">
            <svg viewBox="0 0 48 48" focusable="false" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M8 21q-4-1-5-5"/>
              <path d="M8 22v-2a3 3 0 0 1 3-3h15a3 3 0 0 1 3 3v5a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4Z"/>
              <path d="M29 25v-9a3 3 0 0 1 3-3h4a5 5 0 0 1 5 5v3l-3 4h-9Z"/>
              <path d="M32 13l3-3"/>
              <path d="M38 13V7"/>
              <circle cx="38" cy="5.5" r="1.6" fill="currentColor" stroke="none"/>
              <circle cx="35" cy="18" r="1.3" fill="currentColor" stroke="none"/>
              <path d="M11 29v8h3M16 29v8h3M23 29v8h3M28 29v8h3"/>
            </svg>
          </button>
          <button class="menu-robot" type="button" data-menu-sim="boat" aria-label="Boat simulator" title="Boat simulator">
            <svg viewBox="0 0 48 48" focusable="false" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M24 21V9"/>
              <circle cx="24" cy="7" r="1.6" fill="currentColor" stroke="none"/>
              <path d="M31 21v-7"/>
              <circle cx="31" cy="12" r="1.4" fill="currentColor" stroke="none"/>
              <path d="M17 21h14v9H17Z"/>
              <path d="M20 25h8"/>
              <path d="M6 30h36l-6 9H12Z"/>
              <path d="M5 44q4-3 8 0t8 0 8 0 8 0 8 0"/>
            </svg>
          </button>
        </div>
        <button class="menu-bird" id="menu-bird" type="button" aria-label="Flappy Shiok! — bird game" title="Flappy Shiok!">
          <svg viewBox="0 0 48 48" focusable="false" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M11 30 4 24"/>
            <path d="M12 34 4 32"/>
            <path d="M11 30c2-7 9-11 16-10 6 1 11 5 12 10 1 6-4 11-12 12-8 1-15-4-16-12Z"/>
            <path d="M39 20l7 3-7 3"/>
            <path d="M18 29q6-7 14-3-2 6-9 7-4 0-5-4Z"/>
            <circle cx="34" cy="23" r="1.8" fill="currentColor" stroke="none"/>
          </svg>
        </button>
        <div class="menu-birds" aria-hidden="true">
          <span class="bird" style="--top: 12%; --t: 36s; --d: -6s; --s: 1.1">
            <svg viewBox="0 0 24 12" focusable="false"><path class="wing left" d="M12 7 Q7 1 2 5"/><path class="wing right" d="M12 7 Q17 1 22 5"/></svg>
          </span>
          <span class="bird" style="--top: 17%; --t: 44s; --d: -21s; --s: 0.85">
            <svg viewBox="0 0 24 12" focusable="false"><path class="wing left" d="M12 7 Q7 1 2 5"/><path class="wing right" d="M12 7 Q17 1 22 5"/></svg>
          </span>
          <span class="bird" style="--top: 23%; --t: 40s; --d: -33s; --s: 0.75">
            <svg viewBox="0 0 24 12" focusable="false"><path class="wing left" d="M12 7 Q7 1 2 5"/><path class="wing right" d="M12 7 Q17 1 22 5"/></svg>
          </span>
          <span class="bird" style="--top: 8%; --t: 52s; --d: -14s; --s: 0.65">
            <svg viewBox="0 0 24 12" focusable="false"><path class="wing left" d="M12 7 Q7 1 2 5"/><path class="wing right" d="M12 7 Q17 1 22 5"/></svg>
          </span>
        </div>
        <div class="menu-particles" aria-hidden="true">
          <span style="--x: 6%; --s: 3px; --t: 18s; --d: -2s; --drift: 18px"></span>
          <span style="--x: 14%; --s: 2px; --t: 22s; --d: -9s; --drift: -22px"></span>
          <span style="--x: 23%; --s: 4px; --t: 20s; --d: -5s; --drift: 12px"></span>
          <span style="--x: 31%; --s: 2px; --t: 16s; --d: -12s; --drift: -14px"></span>
          <span style="--x: 40%; --s: 3px; --t: 24s; --d: -1s; --drift: 24px"></span>
          <span style="--x: 49%; --s: 2px; --t: 19s; --d: -7s; --drift: -18px"></span>
          <span style="--x: 58%; --s: 3px; --t: 21s; --d: -15s; --drift: 16px"></span>
          <span style="--x: 66%; --s: 2px; --t: 17s; --d: -3s; --drift: -20px"></span>
          <span style="--x: 75%; --s: 4px; --t: 23s; --d: -10s; --drift: 14px"></span>
          <span style="--x: 83%; --s: 2px; --t: 20s; --d: -6s; --drift: -12px"></span>
          <span style="--x: 91%; --s: 3px; --t: 18s; --d: -13s; --drift: 22px"></span>
          <span style="--x: 96%; --s: 2px; --t: 25s; --d: -4s; --drift: -16px"></span>
        </div>
        <div class="menu-card">
          ${
            this.usingDefaultPuzzle
              ? `<div class="menu-warning">
                  <strong>⚠️ Daily puzzle generation failed</strong>
                  <span>You are playing a default generated puzzle from ${escapeHtml(this.puzzleDate)}. Today's shared puzzle could not be loaded.</span>
                </div>`
              : ''
          }
          <h1>Where <em>This</em> Food?</h1>
          <p class="menu-tagline">One island. Five mystery food spots.</p>
          <p class="lede">
            Guess the food place from Google reviews — from hawker legends to hidden cafés, all over Singapore.
          </p>
          <ul class="rules">
            <li>
              <span class="rule-icon">🍜</span>
              <div><strong>5 Mystery Spots</strong><p>Each round hides a Singapore food place behind its Google reviews.</p></div>
            </li>
            <li>
              <span class="rule-icon">📍</span>
              <div><strong>Make A Guess</strong><p>Drop a pin on the map. The closer you are, the more points — up to 100 a round.</p></div>
            </li>
            <li>
              <span class="rule-icon">🧠</span>
              <div><strong>Reveal Hints</strong><p>Stuck? Spend points on a clue — photos and popularity are cheap; the distance, street, name and MRT clues cost more.</p></div>
            </li>
            <li>
              <span class="rule-icon">🔥</span>
              <div><strong>Build A Combo</strong><p>Score 70+ in back-to-back rounds to grow your combo.</p></div>
            </li>
          </ul>
          <div class="menu-actions">
            <button class="btn primary large" id="start-game" type="button">${attempted ? 'Play again' : 'Start game'} <span>→</span></button>
            ${attempted && savedSummary ? '<button class="btn ghost" id="view-final-score" type="button">Final score</button>' : ''}
            <button class="btn ghost" id="menu-achievements" type="button">Achievements</button>
            <button class="btn ghost" id="menu-stats" type="button">Stats</button>
            <button class="btn ghost" id="menu-secrets" type="button" aria-pressed="false">Secrets</button>
          </div>
          ${attempted ? '<p class="fineprint played-note">You already used today\'s attempt. Replays are just for fun — only your first attempt counts for stats and achievements.</p>' : ''}
        </div>
      </section>
    `

    this.setText('hud-round', '—')
    this.setText('hud-total-value', '—')
    this.setText('hud-total-max', '')
    const totalValue = document.getElementById('hud-total-value')
    if (totalValue) delete totalValue.dataset.value

    document.getElementById('start-game')?.addEventListener('click', () => this.startGame())
    document
      .getElementById('view-final-score')
      ?.addEventListener('click', () => this.showSavedSummary())
    document.getElementById('menu-achievements')?.addEventListener('click', () => this.showAchievementsModal())
    document.getElementById('menu-stats')?.addEventListener('click', () => this.showStatsModal())
    document.getElementById('menu-secrets')?.addEventListener('click', () => this.togglePinnedIcons())
    document.getElementById('menu-wheel')?.addEventListener('click', () => this.openSliceGame())
    document.getElementById('menu-bird')?.addEventListener('click', () => this.openFlappy())
    // Warm the Google Maps script in the background while the player reads
    // the menu, so tapping Start doesn't sit silent waiting on it. Skipped
    // on Save-Data connections; a failed warm load just retries on Start
    // (loadGoogleMaps clears its cached promise on error).
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
      ?.saveData
    if (this.apiKey && !saveData) {
      const warmMaps = (): void => {
        if (!document.hidden) void loadGoogleMaps(this.apiKey).catch(() => {})
      }
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(warmMaps, { timeout: 3000 })
      } else {
        window.setTimeout(warmMaps, 1500)
      }
    }
    screen.querySelectorAll<HTMLButtonElement>('[data-menu-sim]').forEach((button) => {
      button.addEventListener('click', () => {
        const kind = button.dataset.menuSim
        if (kind && (SIM_KINDS as readonly string[]).includes(kind)) {
          this.openSim(kind as SimKind)
        }
      })
    })
    if (this.iconsPinned) {
      this.menuElement()?.classList.add('is-icons-revealed')
      document.getElementById('menu-secrets')?.setAttribute('aria-pressed', 'true')
    }
  }

  /** Reopens today's final-score page without replaying the run. */
  private showSavedSummary(): void {
    const saved = loadSummary(this.puzzleDate)
    if (!saved) return
    playSound('click')
    this.roundScores = this.summaryRounds(saved)
    this.totalScore = saved.totalScore
    this.firstAttempt = false
    this.achievementsEligible = false
    this.renderSummary(true, !saved.complete)
  }

  /** Every answer for the day, including rounds that were never played. */
  private savedAnswers(): SavedAnswer[] {
    return this.dailyPlaces.map((place) => ({
      placeName: place.name,
      location: { ...place.location },
    }))
  }

  /** Writes today's run, complete or abandoned, for the final-score page. */
  private persistSummary(complete: boolean): void {
    saveSummary({
      date: this.puzzleDate,
      totalScore: this.totalScore,
      rounds: this.roundScores,
      complete,
      answers: this.savedAnswers(),
    })
  }

  /** Persists the in-progress first attempt so its answers stay viewable. */
  private saveProgress(): void {
    if (!this.firstAttempt) return
    this.persistSummary(false)
  }

  /** Expands an abandoned run to all five answers, marking the unplayed ones. */
  private summaryRounds(saved: SavedSummary): RoundScore[] {
    if (saved.complete) return saved.rounds
    const played = new Map(saved.rounds.map((round) => [round.round, round]))
    return saved.answers.map((answer, index) => {
      const round = played.get(index + 1)
      if (round) return round
      return {
        round: index + 1,
        score: 0,
        placeName: answer.placeName,
        hintsUsed: 0,
        bestDistanceMeters: null,
        location: { ...answer.location },
        notPlayed: true,
      }
    })
  }

  private async startGame(): Promise<void> {
    playSound('start')
    this.setHomeVisible(true)
    if (!this.apiKey) {
      this.renderKeyProblem()
      return
    }

    // Immediate feedback: Google Maps can take seconds on mobile networks,
    // and the menu otherwise just sits there after the click.
    this.screen().innerHTML = `
      <div class="boot-loading" role="status">
        <span class="map-loading-dot" aria-hidden="true"></span>
        Loading the map…
      </div>
    `

    await this.ensurePuzzleForToday()

    // Capture eligibility before spending the attempt. Only the player's first
    // run of the day can earn stats and achievements; refreshing to farm hints
    // or restarting after a quit will not reset that.
    this.firstAttempt = !hasAttemptedDate(this.puzzleDate)
    this.achievementsEligible = this.firstAttempt

    try {
      await loadGoogleMaps(this.apiKey)
    } catch {
      this.renderKeyProblem(
        'Could not load Google Maps. Check that the key is valid and that the Maps JavaScript API is enabled.',
      )
      return
    }

    this.inGame = true
    markAttemptedDate(this.puzzleDate)

    this.roundIndex = 0
    this.totalScore = 0
    this.roundScores = []
    this.combo = 0
    this.previousCombo = 0
    this.lastRoundScore = null
    this.sixtySevenFired = false
    this.photosRevealed.clear()
    this.saveProgress()
    void this.startRound()
  }

  private async startRound(): Promise<void> {
    this.roundOver = false
    this.loading = true
    this.currentPlace = null
    this.hints = []

    this.setPlayingLayout(true)
    const screen = this.screen()

    // Keep the play shell and the reused map mounted between rounds. Rebuilding
    // the screen would detach the map container and discard its state (plus
    // re-bind every listener); reusing it keeps the round transition cheap and
    // the map element continuously laid out.
    const reuseShell = !!screen.querySelector('.play') && !!this.mapElement?.isConnected
    if (reuseShell) {
      this.resetPanelTabs?.()
      // The pane keeps its scroll position between rounds; start each round at
      // the top of the fresh clues.
      screen.querySelectorAll<HTMLElement>('.panel-pane').forEach((pane) => {
        pane.scrollTop = 0
      })
    } else {
      screen.innerHTML = `
      <section class="play">
        <div class="panel reviews-panel">
          <div class="panel-tabs" role="tablist" aria-label="Clues">
            <button class="panel-tab is-active" id="tab-reviews" type="button" role="tab" aria-selected="true" aria-controls="pane-reviews" data-pane="reviews">
              Reviews <span class="tab-count" id="tab-reviews-count">0</span>
            </button>
            <button class="panel-tab" id="tab-hints" type="button" role="tab" aria-selected="false" aria-controls="pane-hints" data-pane="hints" tabindex="-1">
              Hints <span class="tab-count" id="tab-hints-count">0</span>
            </button>
          </div>
          <div class="panel-pane" id="pane-reviews" role="tabpanel" aria-labelledby="tab-reviews">
            <div class="place-rating" id="place-rating" hidden></div>
            <div class="reviews" id="reviews">
              <div class="skeleton"></div>
              <div class="skeleton"></div>
              <div class="skeleton"></div>
            </div>
          </div>
          <div class="panel-pane" id="pane-hints" role="tabpanel" aria-labelledby="tab-hints" hidden>
            <p class="hints-note">Each clue shows its point cost. Photos and popularity are cheap; the distance, street, name and MRT clues cost more.</p>
            <div class="hints" id="hints"></div>
          </div>
        </div>
        <div class="panel map-panel">
          <div class="map-wrap">
            <div class="map" id="map" tabindex="0" aria-label="Map. Use the arrow keys to move your pin, then Tab to Confirm Guess."></div>
            <div class="map-loading" id="map-loading"><span class="map-loading-dot" aria-hidden="true"></span>Finding the map…</div>
            <div class="map-prompt" id="map-prompt" aria-hidden="true">Click the map to drop your pin</div>
            <div class="combo-chip" id="combo-chip" hidden aria-live="polite">
              <span class="combo-flame" aria-hidden="true">🔥</span>
              <span class="combo-label">COMBO</span>
              <strong id="combo-count">0</strong>
            </div>
          </div>
          <div class="map-footer">
            <div class="map-actions">
              <button class="btn ghost" id="skip-round" type="button" disabled>Skip Round</button>
              <button class="btn primary" id="confirm-guess" type="button" disabled>Confirm Guess</button>
            </div>
          </div>
        </div>
      </section>
    `
      document
        .getElementById('confirm-guess')
        ?.addEventListener('click', () => this.handleConfirm())
      document.getElementById('skip-round')?.addEventListener('click', () => this.skipRound())
      document
        .getElementById('hints')
        ?.addEventListener('click', (event) => this.handleHintClick(event))
      this.setupPanelTabs()
    }

    this.updateHud()
    this.updateComboChip()

    await nextFrame()

    const placeholder = document.getElementById('map')
    const mapWrap = screen.querySelector('.map-wrap')
    if (!placeholder || !mapWrap) {
      this.loading = false
      return
    }

    // Reuse the same Map object across rounds so a full game only triggers one
    // billable map load. Moving its container is enough; just trigger a resize.
    // (On a kept shell the map is already in place and stays untouched here.)
    const loadingOverlay = document.getElementById('map-loading')
    let mapReady = false
    const clearLoading = (): void => {
      mapReady = true
      loadingOverlay?.remove()
    }
    const showMapError = (): void => {
      if (!loadingOverlay?.isConnected) return
      if (loadingOverlay.querySelector('#map-retry')) return
      loadingOverlay.innerHTML =
        '<span>Map couldn\'t load — check your connection.</span><button class="btn ghost" id="map-retry" type="button">Retry</button>'
      loadingOverlay
        .querySelector<HTMLButtonElement>('#map-retry')
        ?.addEventListener('click', () => {
          window.location.reload()
        })
      document.getElementById('map-prompt')?.setAttribute('hidden', '')
    }
    const globalWindow = window as unknown as { gm_authFailure?: () => void }
    globalWindow.gm_authFailure = showMapError
    let map = this.map
    if (map && this.mapElement) {
      // When the shell was kept, the map is already in place and this is the
      // same node, so do not detach/reinsert it.
      if (placeholder !== this.mapElement) {
        placeholder.replaceWith(this.mapElement)
        // Re-measure now that the container is back in the layout.
        google.maps.event.trigger(map, 'resize')
      }
      clearLoading()
    } else {
      this.mapElement = placeholder
      map = createMap(placeholder)
      this.map = map
      google.maps.event.addListenerOnce(map, 'tilesloaded', clearLoading)
      window.setTimeout(() => {
        if (!mapReady) showMapError()
      }, 6000)
    }

    if (!this.interaction) {
      this.interaction = new MapInteraction(map, {
        onGuessChange: (guess, point) => this.updateGuessUi(guess, point),
      })
    }
    this.interaction.resetForRound()
    if (map) {
      // The reveal leaves the map zoomed and panned; restoring the round-start
      // view straight afterwards can strand Google Maps mid-update, showing
      // stretched fallback tiles and never fetching the new zoom's tiles until
      // the player drags. A zero-net pan settles it and forces the refresh.
      map.panBy(0, 1)
      map.panBy(0, -1)
    }
    this.interaction.setEnabled(false)
    if (this.mapElement && this.mapKeyboardElement !== this.mapElement) {
      this.mapElement.addEventListener('keydown', this.handleMapKeys)
      this.mapKeyboardElement = this.mapElement
    }

    this.loadRoundPlace()
  }

  private loadRoundPlace(): void {
    const place = this.dailyPlaces[this.roundIndex]
    if (!place) {
      this.renderPuzzleError("Today's puzzle is missing a round.")
      return
    }
    this.applyPlace(place)
  }

  private applyPlace(place: PlaceData): void {
    this.currentPlace = place
    this.hints = buildHints(place)
    this.loading = false
    this.keyboardPinAnnounced = false

    const skip = document.getElementById('skip-round') as HTMLButtonElement | null
    if (skip) {
      skip.disabled = false
      skip.textContent = 'Skip Round'
      skip.dataset.mode = ''
    }
    const confirm = document.getElementById('confirm-guess') as HTMLButtonElement | null
    if (confirm) confirm.textContent = 'Confirm Guess'

    this.renderReviews()
    this.renderHints()
    this.interaction?.setEnabled(true)
    playSound('round')
  }

  private renderReviews(): void {
    const place = this.currentPlace
    const container = document.getElementById('reviews')
    if (!place || !container) return

    const starReviews = reviewsForDisplay(place.reviews, place)

    // Show the place's overall average rating from Google. The shell persists
    // between rounds, so clear any rating left over from the previous place.
    const ratingEl = document.getElementById('place-rating')
    if (ratingEl) {
      ratingEl.hidden = true
      ratingEl.textContent = ''
      if (place.rating !== undefined) {
        const stars = starString(place.rating)
        ratingEl.hidden = false
        ratingEl.innerHTML =
          `<span class="rating-score">${place.rating.toFixed(1)}</span>` +
          `<span class="rating-stars">${stars}</span>` +
          `<span class="rating-label">Average rating</span>`
      }
    }

    container.innerHTML = starReviews
      .map(({ star, review }, index) => {
        const text = review.text.trim()
        const long = text.length > 220
        const preview = long ? `${text.slice(0, 220).trimEnd()}…` : text
        return `
          <article class="review">
            <div class="review-head">
              <span class="star-badge star-${star}">${star}★</span>
              <span class="review-author">${escapeHtml(review.author)}</span>
              <span class="review-time">${escapeHtml(review.relativeTime)}</span>
            </div>
            <p class="review-text" id="review-text-${index}">${escapeHtml(preview)}</p>
            ${long
            ? `<button class="review-more" type="button" data-review-toggle="${index}" data-full="${escapeHtml(text)}" data-preview="${escapeHtml(preview)}" aria-expanded="false" aria-controls="review-text-${index}">Show more</button>`
            : ''
          }
          </article>
        `
      })
      .join('')

    this.setText('tab-reviews-count', String(starReviews.length))

    container.querySelectorAll<HTMLButtonElement>('[data-review-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        playSound('click')
        const idx = btn.dataset.reviewToggle
        const textEl = idx ? document.getElementById(`review-text-${idx}`) : null
        if (!textEl) return
        const expanded = btn.getAttribute('aria-expanded') === 'true'
        const full = btn.dataset.full ?? ''
        const preview = btn.dataset.preview ?? ''
        textEl.textContent = expanded ? preview : full
        btn.textContent = expanded ? 'Show more' : 'Show less'
        btn.setAttribute('aria-expanded', String(!expanded))
      })
    })
  }

  private setupPanelTabs(): void {
    const tabs = [...document.querySelectorAll<HTMLButtonElement>('.panel-tab')]
    if (tabs.length === 0) return

    const select = (pane: string, moveFocus = false): void => {
      tabs.forEach((tab) => {
        const active = tab.dataset.pane === pane
        tab.classList.toggle('is-active', active)
        tab.setAttribute('aria-selected', String(active))
        tab.tabIndex = active ? 0 : -1
        if (active && moveFocus) tab.focus()
      })
      document.querySelectorAll<HTMLElement>('.panel-pane').forEach((element) => {
        element.hidden = element.id !== `pane-${pane}`
      })
    }

    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => {
        playSound('click')
        select(tab.dataset.pane ?? 'reviews')
      })
      tab.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        const step = event.key === 'ArrowRight' ? 1 : -1
        const next = tabs[(index + step + tabs.length) % tabs.length]
        select(next.dataset.pane ?? 'reviews', true)
      })
    })

    this.resetPanelTabs = () => select('reviews')
  }

  private renderHints(): void {
    const container = document.getElementById('hints')
    if (!container) return

    container.innerHTML = this.hints
      .map((hint) => {
        const classes = [
          'hint',
          hint.unlocked ? 'unlocked' : '',
          hint.available ? '' : 'unavailable',
        ]
          .filter(Boolean)
          .join(' ')

        let action: string
        if (hint.unlocked) {
          action = '<span class="hint-tag">Revealed</span>'
        } else if (hint.available) {
          action = `<button class="hint-btn" type="button" data-hint="${hint.id}" aria-label="Reveal ${escapeHtml(hint.label)}, costs ${hint.cost} points">Reveal <span>−${hint.cost}</span></button>`
        } else {
          action = '<span class="hint-tag muted">Not available</span>'
        }

        return `
          <div class="${classes}">
            <div class="hint-head">
              <span class="hint-label">${escapeHtml(hint.label)}</span>
              ${action}
            </div>
            ${hint.unlocked ? `<div class="hint-content">${hint.content}</div>` : ''}
          </div>
        `
      })
      .join('')

    const remaining = this.hints.filter((hint) => hint.available && !hint.unlocked).length
    this.setText('tab-hints-count', String(remaining))

    container.querySelectorAll<HTMLImageElement>('.hint-photo img').forEach((img) => {
      img.tabIndex = 0
      img.role = 'button'
      img.setAttribute('aria-label', 'Open hint photo')
      const open = () => this.openLightbox(img.currentSrc || img.src, img.alt || 'Hint photo')
      img.addEventListener('click', open)
      img.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          open()
        }
      })
    })
  }

  private handleHintClick(event: Event): void {
    const target = event.target as HTMLElement | null
    const button = target?.closest<HTMLButtonElement>('button[data-hint]')
    if (!button) return

    this.resetSkipConfirm()

    const id = button.dataset.hint as HintId | undefined
    if (!id) return

    this.unlockHint(id)
  }

  private unlockHint(id: HintId): void {
    if (this.roundOver) return

    const hint = this.hints.find((item) => item.id === id)
    if (!hint || hint.unlocked || !hint.available) return

    const button = document.querySelector<HTMLElement>(`[data-hint="${id}"]`)
    const rect = button?.getBoundingClientRect()

    hint.unlocked = true
    this.renderHints()
    const isPhoto = id.startsWith('photo')
    playSound(isPhoto ? 'shutter' : 'hint')
    if (isPhoto) window.setTimeout(() => playSound('hint'), 120)
    haptic(8)
    if (rect) {
      bloom(rect.left + rect.width / 2, rect.top + rect.height / 2, 'rgba(255, 122, 26, 0.65)', 220)
    }

    const earned: AchievementId[] = []
    if (isPhoto) {
      this.photosRevealed.add(id)
      if (this.photosRevealed.size >= 3) earned.push('photo-finish')
    }
    if (this.hints.every((item) => !item.available || item.unlocked)) {
      earned.push('full-picture')
    }
    if (earned.length > 0 && this.achievementsEligible) {
      window.setTimeout(() => announceAchievements(earned), 450)
    }
  }

  private resetSkipConfirm(): void {
    if (this.skipConfirmTimer !== null) {
      window.clearTimeout(this.skipConfirmTimer)
      this.skipConfirmTimer = null
    }
    const skip = document.getElementById('skip-round') as HTMLButtonElement | null
    if (skip?.dataset.mode === 'confirm') {
      skip.dataset.mode = ''
      skip.textContent = 'Skip Round'
    }
  }

  private skipRound(): void {
    if (this.roundOver || this.loading || !this.currentPlace) return
    const skip = document.getElementById('skip-round') as HTMLButtonElement | null
    const pending = skip?.dataset.mode === 'confirm'
    if (!pending) {
      if (skip) {
        skip.dataset.mode = 'confirm'
        skip.textContent = 'Confirm skip?'
      }
      if (this.skipConfirmTimer !== null) window.clearTimeout(this.skipConfirmTimer)
      this.skipConfirmTimer = window.setTimeout(() => this.resetSkipConfirm(), 4000)
      playSound('click')
      toast('Tap Confirm skip? to skip this round for 0 points.', 4200)
      this.announce('Skip selected. Confirm to skip this round.')
      return
    }
    this.resetSkipConfirm()
    this.finishRound(true)
  }

  private handleConfirm(): void {
    if (this.roundOver || this.loading || !this.currentPlace || !this.interaction) return

    const guess = this.interaction.getGuess()
    if (!guess) {
      playSound('error')
      toast('Drop a pin on the map first.')
      return
    }

    const attempt = scoreAttempt({
      distanceMeters: haversineMeters(guess.location, this.currentPlace.location),
    })
    this.interaction.commitGuess()
    this.finishRound(false, attempt)
  }

  private finishRound(skipped = false, attempt: AttemptScore | null = null): void {
    const place = this.currentPlace
    if (!place) return

    const hintsUsed = this.hintsUsed()
    const hintPenalty = this.hintPenalty()
    const breakdown = skipped ? null : computeRoundBreakdown(attempt, hintPenalty)
    const score = breakdown?.score ?? 0
    const previousScore = this.lastRoundScore

    this.roundOver = true
    this.loading = false
    this.interaction?.setEnabled(false)
    this.interaction?.revealAnswer(place)

    const confirm = document.getElementById('confirm-guess') as HTMLButtonElement | null
    if (confirm) {
      confirm.disabled = true
      confirm.textContent = 'Confirm Guess'
    }
    const skip = document.getElementById('skip-round') as HTMLButtonElement | null
    this.resetSkipConfirm()
    if (skip) skip.disabled = true
    // Hide rather than remove: the play shell persists into the next round.
    document.getElementById('map-prompt')?.setAttribute('hidden', '')

    this.totalScore += score
    const totalEl = document.getElementById('hud-total-value')
    animateOdometer(totalEl, this.totalScore)
    pulse(document.getElementById('hud-total'), 'score-pop')
    const answerDistanceKm =
      breakdown === null
        ? null
        : Number((breakdown.best.distanceMeters / 1000).toFixed(1))
    if (
      this.totalScore === 67 ||
      score === 67 ||
      answerDistanceKm === 6.7
    ) {
      this.fireSixtySeven()
    }

    this.previousCombo = this.combo
    if (!skipped && score >= 70) this.combo += 1
    else this.combo = 0
    this.updateComboChip()

    this.roundScores.push({
      round: this.roundIndex + 1,
      score,
      placeName: place.name,
      skipped,
      hintsUsed,
      bestDistanceMeters: breakdown?.best.distanceMeters ?? null,
      location: { ...place.location },
    })
    this.lastRoundScore = skipped ? null : score
    this.saveProgress()

    const earned: AchievementId[] = []
    if (breakdown) {
      const distance = breakdown.best.distanceMeters
      if (distance <= 100) earned.push('sharp-eye')
      if (distance <= CONFIG.perfectDistanceMeters) earned.push('pin-point')
      if (distance <= 500) earned.push('close-call')
      if (distance <= 250) earned.push('spot-on')
      if (distance <= 10) earned.push('psychic')
      if (distance >= 20000) earned.push('far-flung')
      if (score === CONFIG.maxRoundScore) earned.push('bullseye')

      if (!skipped) {
        if (score < 10) earned.push('off-day')
        if (score >= 90 && place.types.includes('cafe')) earned.push('cafe-connoisseur')
        if (
          score >= 90 &&
          place.types.some((type) => type === 'bar' || type === 'bar_and_grill' || type === 'pub')
        ) {
          earned.push('night-cap')
        }
        const reviews = place.userRatingsTotal
        if (score >= 90 && reviews !== undefined && reviews > 0 && reviews < 100) {
          earned.push('hidden-gem')
        }
        if (score >= 90 && reviews !== undefined && reviews >= 1000) {
          earned.push('crowd-pleaser')
        }

        const usedHints = new Set(
          this.hints.filter((hint) => hint.unlocked).map((hint) => hint.id),
        )
        if (hintsUsed === 1 && score >= 90) earned.push('minimalist')
        if (score >= 90 && ![...usedHints].some((id) => id.startsWith('photo'))) {
          earned.push('photo-free')
        }
        if (usedHints.has('mrt') && score >= 70) earned.push('mrt-oracle')
        if (usedHints.has('maskedAnswer') && score >= 80) earned.push('wordplay')
        if (usedHints.has('cuisine') && score >= 85) earned.push('cuisine-read')
      }
    }
    if (previousScore !== null && previousScore < 25 && !skipped && score >= 70) {
      earned.push('comeback')
    }
    const previousRound = this.roundScores[this.roundScores.length - 2]
    if (previousRound?.skipped && !skipped && score >= 90) earned.push('redemption')
    if (this.combo >= 3) earned.push('hat-trick')
    if (this.combo >= 5) earned.push('combo-5')
    if (earned.length > 0 && this.achievementsEligible) {
      window.setTimeout(() => announceAchievements(earned), 700)
    }

    this.announce(skipped ? `Round skipped. Answer was ${place.name}.` : `Round complete. ${score} points. Answer was ${place.name}.`)
    this.showResult(breakdown, place, skipped)
  }

  private updateComboChip(): void {
    const chip = document.getElementById('combo-chip')
    const count = document.getElementById('combo-count')
    if (count) count.textContent = String(this.combo)
    if (!chip) return
    chip.hidden = this.combo < 2
    chip.dataset.level = String(Math.min(5, this.combo))
    if (this.combo >= 2) pulse(chip, 'combo-pop')
  }

  private showResult(breakdown: RoundBreakdown | null, place: PlaceData, skipped: boolean): void {
    document.getElementById('result-modal')?.remove()

    const isLast = this.roundIndex === CONFIG.totalRounds - 1
    const tier = resultTier(breakdown, skipped)
    const { title, badge, cardClass, sound } = RESULT_TIERS[tier]
    const lead = skipped ? 'You skipped. The answer was' : 'The answer was'
    const note = skipped
      ? 'Skipping scores 0. The green pin shows the answer.'
      : 'The green pin shows the answer.'
    const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.name)}&query_place_id=${encodeURIComponent(place.placeId)}`

    document.body.insertAdjacentHTML(
      'beforeend',
      `
      <div class="modal-backdrop map-visible" id="result-modal" role="dialog" aria-modal="true" aria-label="Round result">
        <div class="modal ${cardClass}">
          ${tier === 'terrible' ? '<div class="boo-stamp" aria-hidden="true">BOO!</div>' : ''}
          ${this.combo >= 2
        ? `<div class="combo-badge combo-pop"><span aria-hidden="true">🔥</span> ×${this.combo} combo</div>`
        : ''
      }
          <div class="result-badge">${badge}</div>
          <h2>${title}</h2>
          ${this.previousCombo >= 2 && this.combo === 0
        ? `<p class="combo-broken">Combo ×${this.previousCombo} broken</p>`
        : ''
      }
          <p class="result-place">
            ${lead}
            <strong>${escapeHtml(place.name)}</strong>
          </p>
          <p class="result-address">${escapeHtml(place.address)}</p>
          <a class="result-map-link" href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener noreferrer">Open in Google Maps ↗</a>
          ${breakdown
        ? `
                <div class="breakdown">
                  <div><span>Distance</span><span>${formatDistance(breakdown.best.distanceMeters)} · ${breakdown.best.distanceScore} pts</span></div>
                  ${breakdown.hintPenalty > 0
          ? `<div><span>Hints used</span><span>−${breakdown.hintPenalty} pts</span></div>`
          : ''
        }
                  <div class="total"><span>Round score</span><span><span class="score-count" data-value="0">0</span> / ${CONFIG.maxRoundScore}</span></div>
                </div>
              `
        : `<p class="result-note">${note}</p>`
      }
          <button class="btn primary large" id="next-round" type="button">
            ${isLast ? 'See final score' : 'Next round'}
          </button>
        </div>
      </div>
    `,
    )

    // Keep the map visible for the reveal but out of the tab order until the
    // player moves on, and stop Google Maps from stealing focus mid-animation.
    const screenElement = document.getElementById('screen')
    const topbarElement = document.querySelector<HTMLElement>('.topbar')
    screenElement?.setAttribute('inert', '')
    topbarElement?.setAttribute('inert', '')
    const releaseInert = (): void => {
      screenElement?.removeAttribute('inert')
      topbarElement?.removeAttribute('inert')
    }

    const modalElement = document.getElementById('result-modal')
    const trapFocus = (event: KeyboardEvent): void => trapTabKey(modalElement, event)
    document.addEventListener('keydown', trapFocus)

    const card = document.querySelector<HTMLElement>('#result-modal .modal')
    const badgeElement = card?.querySelector<HTMLElement>('.result-badge')
    if (card && badgeElement) {
      const rect = badgeElement.getBoundingClientRect()
      const x = rect.left + rect.width / 2
      const y = rect.top + rect.height / 2
      const centreX = window.innerWidth / 2

      pulse(badgeElement, 'badge-pop')

      if (tier === 'perfect') {
        pulse(card, 'celebrate')
        bloom(x, y, 'rgba(250, 204, 21, 0.8)', 480)
        flash('rgba(74, 222, 128, 0.4)')
        rain({ count: 230, colors: PALETTE.perfect, speed: 3.6 })
        burst({ x, y, count: 170, colors: PALETTE.perfect, power: 13, gravity: 0.14 })
        burst({
          x: centreX,
          y: window.innerHeight * 0.16,
          count: 110,
          colors: PALETTE.perfect,
          power: 12,
        })
      } else if (tier === 'good') {
        pulse(card, 'celebrate')
        bloom(x, y, 'rgba(34, 197, 94, 0.72)', 430)
        flash('rgba(34, 197, 94, 0.45)', 700)
        rain({ count: 170, colors: PALETTE.good, speed: 3.3 })
        burst({ x, y, count: 120, colors: PALETTE.good, power: 11 })
        burst({
          x: 0,
          y: window.innerHeight * 0.55,
          count: 55,
          colors: PALETTE.good,
          power: 12,
          angle: -Math.PI / 3,
        })
        burst({
          x: window.innerWidth,
          y: window.innerHeight * 0.55,
          count: 55,
          colors: PALETTE.good,
          power: 12,
          angle: (-Math.PI * 2) / 3,
        })
      } else if (tier === 'ok') {
        bloom(x, y, 'rgba(250, 204, 21, 0.62)', 350)
        flash('rgba(253, 224, 71, 0.36)')
        burst({ x, y, count: 80, colors: PALETTE.ok, power: 9 })
        burst({ x: centreX, y: window.innerHeight * 0.2, count: 40, colors: PALETTE.ok, power: 8 })
      } else if (tier === 'terrible') {
        shake(card)
        playSound('stamp')
        haptic([45, 30, 45, 30, 90])
        bloom(x, y, 'rgba(239, 68, 68, 0.6)', 340)
        flash('rgba(220, 38, 38, 0.58)', 850)
        burst({
          x,
          y,
          count: 48,
          colors: PALETTE.bad,
          power: 8,
          gravity: 0.24,
          shapes: ['cross'],
        })
        const cardRect = card.getBoundingClientRect()
        burst({
          x: cardRect.left + cardRect.width * 0.82,
          y: cardRect.top + cardRect.height * 0.12,
          count: 30,
          colors: ['#cbd5e1', '#94a3b8', '#64748b', '#7f1d1d'],
          power: 6,
          gravity: 0.04,
          spread: Math.PI * 2,
          angle: 0,
        })
        rain({ count: 70, colors: PALETTE.bad, speed: 1.8, stagger: 0.35 })
      } else {
        bloom(x, y, 'rgba(148, 163, 184, 0.55)', 220)
      }

      if (tier === 'perfect') haptic([12, 35, 12, 35, 24])
      else if (tier === 'good') haptic([10, 25, 10, 25, 10])
      else if (tier === 'ok') haptic(18)
    }

    if (breakdown) {
      const scoreElement = document.querySelector<HTMLElement>('#result-modal .score-count')
      animateNumber(scoreElement, breakdown.score, 750)
      const totalRow = scoreElement?.closest<HTMLElement>('.total')
      if (totalRow && breakdown.score > 0) {
        const totalRect = totalRow.getBoundingClientRect()
        floatScore(`+${breakdown.score}`, totalRect.left + totalRect.width / 2, totalRect.top)
      }
    }

    playSound(sound)

    if (this.combo >= 2 && (tier === 'good' || tier === 'perfect')) {
      window.setTimeout(() => playSound('combo', this.combo + 2), 260)
    } else if (this.previousCombo >= 2 && this.combo === 0) {
      window.setTimeout(() => playSound('comboBreak'), 220)
    }

    const nextBtn = document.getElementById('next-round') as HTMLButtonElement | null
    const mapElement = document.querySelector<HTMLElement>('.map')
    // Wait one frame so the card and the map have their final size before
    // framing the pins. The measured map bottom lets the phone layout cap the
    // result card so it starts below the map instead of covering the pins.
    window.requestAnimationFrame(() => {
      if (mapElement) {
        const mapBottom = Math.round(mapElement.getBoundingClientRect().bottom)
        document.documentElement.style.setProperty(
          '--reveal-map-bottom',
          `${mapBottom}px`,
        )
      }
      this.interaction?.frameReveal(card ? settledRect(card) : null)
    })
    nextBtn?.focus()
    window.setTimeout(() => {
      const modal = document.getElementById('result-modal')
      if (!modal) return
      if (!modal.contains(document.activeElement)) nextBtn?.focus()
    }, 900)
    nextBtn?.addEventListener('click', () => {
      playSound('whoosh')
      haptic(6)
      document.removeEventListener('keydown', trapFocus)
      releaseInert()
      wipe(() => {
        document.getElementById('result-modal')?.remove()
        if (isLast) {
          this.renderSummary()
        } else {
          this.roundIndex += 1
          void this.startRound()
        }
      })
    })
  }

  private renderSummary(replay = false, incomplete = false): void {
    this.setPlayingLayout(false)
    this.inGame = false
    this.setHomeVisible(true)
    window.scrollTo(0, 0)
    const screen = this.screen()
    const maxTotal = CONFIG.totalRounds * CONFIG.maxRoundScore
    const finalScore = incomplete ? 0 : this.totalScore
    // Replays and abandoned runs still show the running stats, but only the
    // player's first completed attempt of the day is recorded.
    const official = !replay && !incomplete
    const stats =
      official && this.firstAttempt
        ? recordGame(this.puzzleDate, this.totalScore)
        : loadStats()
    if (official && this.firstAttempt) this.persistSummary(true)
    const message = incomplete
      ? 'Incomplete attempt — you left before finishing, so it scores 0. Here are the answers for the day.'
      : summaryMessage(this.totalScore)

    screen.innerHTML = `
      <section class="summary">
        <div class="summary-card">
          <p class="eyebrow">Final score</p>
          <div class="final-score"><span class="final-score-value" data-value="0">0</span><span class="final-score-total">/${maxTotal}</span></div>
          <p class="summary-message">${escapeHtml(message)}</p>
          <div class="summary-actions">
            <button class="btn primary large" id="summary-play-again" type="button">Play again</button>
            ${incomplete ? '' : '<button class="btn ghost" id="share-results" type="button">Share results</button>'}
            <button class="btn ghost" id="summary-achievements" type="button">Achievements</button>
            <button class="btn ghost" id="summary-stats" type="button">Stats</button>
          </div>
          <div class="round-list">
            ${this.roundScores
        .map((round) => {
          const tone = round.notPlayed
            ? 'not-played'
            : !round.skipped && round.score >= 50
              ? 'good'
              : 'bad'
          const meta = round.notPlayed
            ? 'Not played'
            : round.skipped
              ? 'Skipped'
              : `${formatDistance(round.bestDistanceMeters ?? 0)} · ${round.hintsUsed} hint${round.hintsUsed === 1 ? '' : 's'}`
          return `
                  <div class="round-row ${tone}">
                    <span class="round-num">R${round.round}</span>
                    <span class="round-name">${escapeHtml(round.placeName)}</span>
                    <span class="round-meta">${meta}</span>
                    <span class="round-score">${round.notPlayed ? '—' : round.score}</span>
                  </div>
                `
        })
        .join('')}
          </div>
          ${this.journeyMap()}
          <p class="fineprint">Come back tomorrow for a new puzzle.</p>
        </div>
      </section>
    `

    this.setText('hud-round', `${CONFIG.totalRounds} / ${CONFIG.totalRounds}`)
    this.setText('hud-total-value', String(finalScore))
    this.setText('hud-total-max', `/${maxTotal}`)
    if (official && this.totalScore === 67) this.fireSixtySeven(true)
    this.announce(
      incomplete
        ? `Incomplete attempt. Final score 0 out of ${maxTotal}.`
        : `Game complete. Final score ${this.totalScore} out of ${maxTotal}.`,
    )

    animateOdometer(document.querySelector<HTMLElement>('.final-score-value'), finalScore, 1100)
    pulse(document.querySelector<HTMLElement>('.summary-card'), 'celebrate')

    if (official && this.totalScore >= 200) {
      const legendary = this.totalScore >= 450
      playSound(legendary ? 'fanfare' : 'success')
      bloom(
        window.innerWidth / 2,
        window.innerHeight * 0.24,
        legendary ? 'rgba(250, 204, 21, 0.6)' : 'rgba(34, 197, 94, 0.5)',
        legendary ? 520 : 380,
      )
      burst({
        x: window.innerWidth / 2,
        y: window.innerHeight * 0.22,
        count: legendary ? 180 : 110,
        colors: legendary ? PALETTE.perfect : PALETTE.good,
        power: 12,
        gravity: 0.14,
      })

      if (legendary) {
        flash('rgba(255, 210, 120, 0.3)', 900)
        fireworks({ count: 10, colors: PALETTE.perfect })
        rain({ count: 140, colors: PALETTE.perfect, speed: 2.4, stagger: 0.6 })
        finaleBars(1900)
        haptic([12, 40, 12, 40, 12, 40, 30])
      } else if (this.totalScore >= 350) {
        fireworks({ count: 6, colors: PALETTE.good })
        haptic([10, 30, 10, 30, 20])
      } else {
        burst({
          x: 40,
          y: window.innerHeight,
          count: 60,
          colors: PALETTE.accent,
          power: 13,
          angle: -Math.PI / 3,
          gravity: 0.18,
        })
        burst({
          x: window.innerWidth - 40,
          y: window.innerHeight,
          count: 60,
          colors: PALETTE.accent,
          power: 13,
          angle: (-Math.PI * 2) / 3,
          gravity: 0.18,
        })
        haptic(20)
      }
    } else {
      if (official) {
        playSound('result')
        haptic(12)
      }
    }

    const earned: AchievementId[] = ['first-game']
    if (
      this.roundScores.length === CONFIG.totalRounds &&
      this.roundScores.every((round) => !round.skipped && round.hintsUsed === 0)
    ) {
      earned.push('no-hints')
    }
    if (this.totalScore >= maxTotal) earned.push('flawless')
    if (
      this.roundScores.length === CONFIG.totalRounds &&
      this.roundScores.every((round) => !round.skipped && round.score >= 80)
    ) {
      earned.push('consistent')
    }
    if (
      this.totalScore >= 450 &&
      this.roundScores.every((round) => round.hintsUsed === 0)
    ) {
      earned.push('pure-instinct')
    }
    if (this.totalScore >= 450) earned.push('hawker-legend')

    // Game-level badges read the rounds once at the summary, when every round
    // is known. Round-level badges are awarded the moment they happen.
    const completed = this.roundScores.length === CONFIG.totalRounds
    const playedRounds = this.roundScores.filter((round) => !round.skipped)
    const playedScores = playedRounds.map((round) => round.score)
    const perfectRounds = playedScores.filter(
      (roundScore) => roundScore === CONFIG.maxRoundScore,
    ).length
    const ninetyPlus = playedScores.filter((roundScore) => roundScore >= 90).length

    if (ninetyPlus >= 2) earned.push('double-ninety')
    if (ninetyPlus >= 3) earned.push('triple-ninety')
    if (perfectRounds >= 2) earned.push('perfect-pair')
    if (perfectRounds >= 3) earned.push('perfect-trio')
    if (playedScores.some((roundScore) => roundScore >= 90) &&
      playedScores.some((roundScore) => roundScore < 20)) {
      earned.push('rollercoaster')
    }
    if (
      completed &&
      playedRounds.length === CONFIG.totalRounds &&
      playedRounds.every((round) => round.score >= 60)
    ) {
      earned.push('solid-core')
    }
    if (
      completed &&
      playedRounds.length === CONFIG.totalRounds &&
      playedRounds.every(
        (round) =>
          round.bestDistanceMeters !== null && round.bestDistanceMeters <= 1000,
      )
    ) {
      earned.push('all-close')
    }
    if (
      playedRounds.filter(
        (round) =>
          round.bestDistanceMeters !== null && round.bestDistanceMeters <= 100,
      ).length >= 2
    ) {
      earned.push('sniper-pair')
    }
    if (
      completed &&
      this.totalScore >= 350 &&
      this.roundScores.reduce((total, round) => total + round.hintsUsed, 0) <= 2
    ) {
      earned.push('hint-light')
    }
    if (completed && this.totalScore >= 100) earned.push('warming-up')
    if (completed && this.totalScore >= 300) earned.push('properly-fed')
    if (completed && this.totalScore >= 400) earned.push('full-belly')
    if (completed && this.totalScore >= 480) earned.push('nearly-flawless')

    if (stats.gamesPlayed >= 5) earned.push('regular')
    if (stats.gamesPlayed >= 10) earned.push('ten-timer')
    if (stats.gamesPlayed >= 25) earned.push('local-legend')
    if (stats.currentStreak >= 2) earned.push('streak-2')
    if (stats.currentStreak >= 3) earned.push('streak-3')
    if (stats.currentStreak >= 7) earned.push('streak-7')
    if (stats.currentStreak >= 14) earned.push('streak-14')
    if (stats.currentStreak >= 30) earned.push('streak-30')
    if (official && this.achievementsEligible) {
      window.setTimeout(() => announceAchievements(earned), 900)
    }

    document.getElementById('summary-play-again')?.addEventListener('click', () => {
      playSound('start')
      void this.startGame()
    })
    document.getElementById('share-results')?.addEventListener('click', async () => {
      const text = buildShareText(this.puzzleDate, finalScore, this.roundScores)
      const result = await shareResults(text)
      if (result === 'cancelled') return
      const ok = result !== 'failed'
      playSound(ok ? 'success' : 'error')
      const shareMessage =
        result === 'shared'
          ? 'Results shared.'
          : result === 'copied'
            ? 'Results copied to clipboard.'
            : 'Could not share results.'
      toast(shareMessage)
      this.announce(shareMessage)
    })
    document
      .getElementById('summary-achievements')
      ?.addEventListener('click', () => this.showAchievementsModal())
    document.getElementById('summary-stats')?.addEventListener('click', () => this.showStatsModal())
  }

  /** A postcard-style SVG route through every answer of the run. */
  private journeyMap(): string {
    const rounds = this.roundScores
    if (rounds.length < 2) return ''

    const lats = rounds.map((round) => round.location.lat)
    const lngs = rounds.map((round) => round.location.lng)
    const minLat = Math.min(...lats)
    const maxLat = Math.max(...lats)
    const minLng = Math.min(...lngs)
    const maxLng = Math.max(...lngs)

    const width = 340
    const height = 168
    const pad = 24
    const spanLng = Math.max(0.004, maxLng - minLng)
    const spanLat = Math.max(0.004, maxLat - minLat)
    const scale = Math.min((width - pad * 2) / spanLng, (height - pad * 2) / spanLat)
    const offsetX = (width - spanLng * scale) / 2
    const offsetY = (height - spanLat * scale) / 2

    const points = rounds.map((round, index) => ({
      x: offsetX + (round.location.lng - minLng) * scale,
      y: height - (offsetY + (round.location.lat - minLat) * scale),
      round,
      index,
    }))

    const route = points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ')
    const pins = points
      .map(({ x, y, round, index }) => {
        const tone = round.notPlayed || round.skipped
          ? 'skip'
          : round.score >= 70
            ? 'good'
            : round.score >= 25
              ? 'ok'
              : 'bad'
        return `<g class="journey-pin ${tone}" style="--i:${index}">
          <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9" />
          <text x="${x.toFixed(1)}" y="${(y + 0.5).toFixed(1)}">${round.round}</text>
        </g>`
      })
      .join('')

    return `
      <div class="journey-wrap">
        <p class="journey-title">Your makan trail</p>
        <svg class="journey-map" viewBox="0 0 ${width} ${height}" role="img" aria-label="Map of your answers across Singapore">
          <polyline class="journey-route" points="${route}" fill="none" />
          ${pins}
        </svg>
      </div>`
  }

  private updateGuessUi(guess: Guess | null, point?: { x: number; y: number }): void {
    const button = document.getElementById('confirm-guess') as HTMLButtonElement | null
    if (!button) return

    this.resetSkipConfirm()
    document.getElementById('map-prompt')?.toggleAttribute('hidden', Boolean(guess) || this.roundOver)

    if (guess) {
      playSound('pin', this.combo)
      haptic(8)
      if (point) {
        ripple(point.x, point.y)
        bloom(point.x, point.y, 'rgba(255, 122, 26, 0.55)', 150)
        burst({
          x: point.x,
          y: point.y,
          count: 12,
          colors: PALETTE.accent,
          power: 5,
          gravity: 0.18,
        })
      }
    }
    button.disabled = !guess || this.roundOver
  }

  private updateHud(): void {
    const round = Math.min(this.roundIndex + 1, CONFIG.totalRounds)
    this.setText('hud-round', `${round} / ${CONFIG.totalRounds}`)
    this.setText('hud-total-value', String(this.totalScore))
    this.setText('hud-total-max', `/${round * CONFIG.maxRoundScore}`)
  }

  private hintsUsed(): number {
    return this.hints.filter((hint) => hint.unlocked).length
  }

  private hintPenalty(): number {
    return this.hints
      .filter((hint) => hint.unlocked)
      .reduce((total, hint) => total + hint.cost, 0)
  }

  private screen(): HTMLElement {
    const screen = document.getElementById('screen')
    if (!screen) throw new Error('Screen element is missing')
    return screen
  }

  private setPlayingLayout(playing: boolean): void {
    document.querySelector('.app')?.classList.toggle('is-playing', playing)
  }

  private setHomeVisible(visible: boolean): void {
    const button = document.getElementById('open-menu')
    if (button instanceof HTMLElement) button.hidden = !visible
  }

  private handleHome(): void {
    playSound('click')

    if (!this.inGame) {
      this.renderMenu()
      return
    }

    const close = this.showModal(
      'Quit game?',
      `<p>You are on round ${Math.min(this.roundIndex + 1, CONFIG.totalRounds)} of ${CONFIG.totalRounds} with ${this.totalScore} points. Quitting ends this run and it will not count for stats.</p>
       <div class="modal-actions">
         <button class="btn ghost" id="quit-cancel" type="button">Keep playing</button>
         <button class="btn primary" id="quit-confirm" type="button">Quit game</button>
       </div>`,
    )
    document.getElementById('quit-cancel')?.addEventListener('click', close)
    document.getElementById('quit-confirm')?.addEventListener('click', () => {
      close()
      this.inGame = false
      this.roundOver = true
      this.loading = false
      this.interaction?.setEnabled(false)
      this.saveProgress()
      this.renderMenu()
    })
  }

  private setText(id: string, value: string): void {
    const element = document.getElementById(id)
    if (element) element.textContent = value
  }

  private announce(message: string): void {
    const el = document.getElementById('sr-live')
    if (el) el.textContent = message
  }

  private showAchievementsModal(): void {
    playSound('click')
    const unlocked = loadUnlocked()
    const body = `
      <p class="achievement-progress">${unlocked.size} of ${ACHIEVEMENTS.length} unlocked</p>
      <div class="achievement-grid">
        ${ACHIEVEMENTS.map(
      (achievement) => `
            <div class="achievement ${unlocked.has(achievement.id) ? 'unlocked' : 'locked'}">
              <span class="achievement-icon" aria-hidden="true">${achievement.icon}</span>
              <span class="achievement-copy">
                <strong>${escapeHtml(achievement.name)}</strong>
                <span>${escapeHtml(achievement.description)}</span>
              </span>
            </div>`,
    ).join('')}
      </div>
    `
    this.showModal('Achievements', body)
  }

  private showStatsModal(): void {
    playSound('click')
    const stats = loadStats()
    const dist = gameTotalDistribution(stats)
    const maxCount = Math.max(1, ...dist.map((d) => d.count))
    const avg = averageScore(stats)
    const body = `
      <div class="stats-grid">
        <div class="stat"><span class="stat-value">${stats.gamesPlayed}</span><span class="stat-label">Played</span></div>
        <div class="stat"><span class="stat-value">${stats.currentStreak}</span><span class="stat-label">Streak</span></div>
        <div class="stat"><span class="stat-value">${stats.maxStreak}</span><span class="stat-label">Max streak</span></div>
        <div class="stat"><span class="stat-value">${avg}</span><span class="stat-label">Avg score</span></div>
        <div class="stat"><span class="stat-value">${stats.bestScore}</span><span class="stat-label">Best</span></div>
      </div>
      <div class="stats-dist" aria-label="Score distribution">
        <h3>Score distribution</h3>
        ${dist
        .map(
          (d) => `
              <div class="dist-row">
                <span class="dist-label">${escapeHtml(d.label)}</span>
                <div class="dist-bar-wrap"><div class="dist-bar" style="width:${(d.count / maxCount) * 100}%"></div></div>
                <span class="dist-count">${d.count}</span>
              </div>`,
        )
        .join('')}
      </div>
    `
    this.showModal('Stats', body)
  }

  /**
   * Inserts a modal backdrop and wires Escape, backdrop-click and close-button
   * dismissal, restoring focus to the previously active element. Returns the
   * close function so callers can dismiss the modal programmatically.
   */
  private mountModal(id: string, closeId: string, markup: string): () => void {
    document.getElementById(id)?.remove()
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    document.body.insertAdjacentHTML('beforeend', markup)
    const modal = document.getElementById(id) as HTMLElement | null
    const closeBtn = document.getElementById(closeId) as HTMLButtonElement | null
    const close = () => {
      modal?.remove()
      document.removeEventListener('keydown', onKey)
      previous?.focus()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
        return
      }
      trapTabKey(modal, e)
    }
    document.addEventListener('keydown', onKey)
    modal?.addEventListener('click', (e) => {
      if (e.target === modal) close()
    })
    closeBtn?.addEventListener('click', close)
    closeBtn?.focus()
    return close
  }

  private openLightbox(src: string, alt: string): void {
    playSound('click')
    this.mountModal(
      'lightbox-modal',
      'lightbox-close',
      `
      <div class="modal-backdrop" id="lightbox-modal" role="dialog" aria-modal="true" aria-label="Photo preview">
        <div class="modal lightbox-modal">
          <button class="modal-close" id="lightbox-close" type="button" aria-label="Close photo">×</button>
          <img class="lightbox-img" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" />
        </div>
      </div>
      `,
    )
  }

  private showModal(title: string, bodyHtml: string): () => void {
    return this.mountModal(
      'app-modal',
      'app-modal-close',
      `
      <div class="modal-backdrop" id="app-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <div class="modal info-modal">
          <div class="modal-head">
            <h2>${escapeHtml(title)}</h2>
            <button class="modal-close" id="app-modal-close" type="button" aria-label="Close">×</button>
          </div>
          <div class="modal-body">${bodyHtml}</div>
        </div>
      </div>
      `,
    )
  }
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => resolve())
  })
}

function soundIcon(muted: boolean): string {
  if (muted) {
    return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 5 6"/><path d="m21 9-5 6"/></svg>`
  }
  return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>`
}
