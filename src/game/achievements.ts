import { haptic } from '../ui/effects'
import { playSound } from '../ui/sound'
import { escapeHtml } from '../ui/utils'

interface Achievement {
  id: AchievementId
  name: string
  description: string
  icon: string
}

export const ACHIEVEMENTS = [
  {
    id: 'first-game',
    name: 'First Bite',
    description: 'Finish your first daily puzzle.',
    icon: '🍽️',
  },
  {
    id: 'sharp-eye',
    name: 'Sharp Eye',
    description: 'Land a pin within 100 m of the answer.',
    icon: '🎯',
  },
  {
    id: 'pin-point',
    name: 'Pin-Point',
    description: 'Land a pin within 50 m of the answer.',
    icon: '📍',
  },
  {
    id: 'bullseye',
    name: 'Bullseye',
    description: 'Score a perfect 100 in a single round.',
    icon: '💯',
  },
  {
    id: 'combo-5',
    name: 'Unstoppable',
    description: 'Hold a ×5 combo in a single game.',
    icon: '⚡',
  },
  {
    id: 'hat-trick',
    name: 'Hat-Trick',
    description: 'Chain three strong rounds in a row.',
    icon: '🔥',
  },
  {
    id: 'comeback',
    name: 'Comeback Kid',
    description: 'Score 70+ right after a round under 25.',
    icon: '💪',
  },
  {
    id: 'consistent',
    name: 'Consistent Eater',
    description: 'Finish a game with 80+ in every round.',
    icon: '📈',
  },
  {
    id: 'flawless',
    name: 'Flawless Feast',
    description: 'Finish with a perfect 500/500.',
    icon: '👑',
  },
  {
    id: 'no-hints',
    name: 'No Hints Needed',
    description: 'Finish a game without revealing a single hint.',
    icon: '🧠',
  },
  {
    id: 'pure-instinct',
    name: 'Pure Instinct',
    description: 'Finish with 450+ without using any hints.',
    icon: '🧿',
  },
  {
    id: 'full-picture',
    name: 'Full Picture',
    description: 'Reveal every hint in a single round.',
    icon: '🧩',
  },
  {
    id: 'photo-finish',
    name: 'Photo Finish',
    description: 'Reveal all three photos in a single game.',
    icon: '📸',
  },
  {
    id: 'hawker-legend',
    name: 'Hawker Legend',
    description: 'Finish a game with 450 points or more.',
    icon: '🏆',
  },
  {
    id: 'regular',
    name: 'Regular',
    description: 'Play five daily puzzles.',
    icon: '🗓️',
  },
  {
    id: 'local-legend',
    name: 'Local Legend',
    description: 'Play twenty-five daily puzzles.',
    icon: '🏙️',
  },
  {
    id: 'streak-3',
    name: 'On a Roll',
    description: 'Play three days in a row.',
    icon: '🔥',
  },
  {
    id: 'streak-7',
    name: 'Weekly Regular',
    description: 'Play seven days in a row.',
    icon: '📅',
  },
  {
    id: 'streak-14',
    name: 'Fortnight Foodie',
    description: 'Play fourteen days in a row.',
    icon: '🌶️',
  },
  {
    id: 'streak-30',
    name: 'Hawker Habit',
    description: 'Play thirty days in a row.',
    icon: '🫡',
  },
  {
    id: 'close-call',
    name: 'Close Call',
    description: 'Land a pin within 500 m of the answer.',
    icon: '🗺️',
  },
  {
    id: 'spot-on',
    name: 'Spot On',
    description: 'Land a pin within 250 m of the answer.',
    icon: '🔎',
  },
  {
    id: 'psychic',
    name: 'Psychic',
    description: 'Land a pin within 10 m of the answer.',
    icon: '🔮',
  },
  {
    id: 'far-flung',
    name: 'Far Flung',
    description: 'Land a guess 20 km or more from the answer.',
    icon: '🧭',
  },
  {
    id: 'off-day',
    name: 'Off Day',
    description: 'Score under 10 in a single round.',
    icon: '🫠',
  },
  {
    id: 'redemption',
    name: 'Redemption Arc',
    description: 'Score 90+ in the round after a skip.',
    icon: '♻️',
  },
  {
    id: 'cafe-connoisseur',
    name: 'Café Connoisseur',
    description: 'Score 90+ in a café round.',
    icon: '☕',
  },
  {
    id: 'night-cap',
    name: 'Night Cap',
    description: 'Score 90+ in a bar or pub round.',
    icon: '🍸',
  },
  {
    id: 'hidden-gem',
    name: 'Hidden Gem',
    description: 'Score 90+ at a place with under 100 reviews.',
    icon: '💎',
  },
  {
    id: 'crowd-pleaser',
    name: 'Crowd Pleaser',
    description: 'Score 90+ at a place with 1,000+ reviews.',
    icon: '👥',
  },
  {
    id: 'minimalist',
    name: 'Minimalist',
    description: 'Score 90+ with exactly one hint revealed.',
    icon: '🪶',
  },
  {
    id: 'photo-free',
    name: 'No Filter',
    description: 'Score 90+ without revealing a photo.',
    icon: '🙈',
  },
  {
    id: 'mrt-oracle',
    name: 'MRT Oracle',
    description: 'Reveal the MRT hint and still score 70+.',
    icon: '🚇',
  },
  {
    id: 'wordplay',
    name: 'Wordplay',
    description: 'Reveal the name hint and still score 80+.',
    icon: '🔤',
  },
  {
    id: 'cuisine-read',
    name: 'Foodie Read',
    description: 'Reveal the cuisine hint and still score 85+.',
    icon: '🍜',
  },
  {
    id: 'double-ninety',
    name: 'Double Ninety',
    description: 'Score 90+ in two rounds of one game.',
    icon: '9️⃣',
  },
  {
    id: 'triple-ninety',
    name: 'Triple Ninety',
    description: 'Score 90+ in three rounds of one game.',
    icon: '🔟',
  },
  {
    id: 'perfect-pair',
    name: 'Perfect Pair',
    description: 'Score 100 in two rounds of one game.',
    icon: '🥇',
  },
  {
    id: 'perfect-trio',
    name: 'Perfect Trio',
    description: 'Score 100 in three rounds of one game.',
    icon: '🏵️',
  },
  {
    id: 'rollercoaster',
    name: 'Rollercoaster',
    description: 'Score 90+ and under 20 in the same game.',
    icon: '🎢',
  },
  {
    id: 'solid-core',
    name: 'Solid Core',
    description: 'Score 60+ in every round of one game.',
    icon: '🧱',
  },
  {
    id: 'all-close',
    name: 'Neighbourhood Watch',
    description: 'Keep every guess within 1 km in one game.',
    icon: '🏘️',
  },
  {
    id: 'sniper-pair',
    name: 'Sniper',
    description: 'Land two guesses within 100 m in one game.',
    icon: '🥷',
  },
  {
    id: 'hint-light',
    name: 'Travel Light',
    description: 'Score 350+ using at most two hints in a game.',
    icon: '🎒',
  },
  {
    id: 'warming-up',
    name: 'Warming Up',
    description: 'Finish a game with 100 points or more.',
    icon: '🌱',
  },
  {
    id: 'properly-fed',
    name: 'Properly Fed',
    description: 'Finish a game with 300 points or more.',
    icon: '🍚',
  },
  {
    id: 'full-belly',
    name: 'Full Belly',
    description: 'Finish a game with 400 points or more.',
    icon: '🥘',
  },
  {
    id: 'nearly-flawless',
    name: 'Nearly Flawless',
    description: 'Finish a game with 480 points or more.',
    icon: '✨',
  },
  {
    id: 'ten-timer',
    name: 'Ten-Timer',
    description: 'Play ten daily puzzles.',
    icon: '🔢',
  },
  {
    id: 'streak-2',
    name: 'Back for Seconds',
    description: 'Play two days in a row.',
    icon: '📆',
  },
] as const

export type AchievementId = (typeof ACHIEVEMENTS)[number]['id']

const ACHIEVEMENT_IDS: ReadonlySet<string> = new Set(ACHIEVEMENTS.map((achievement) => achievement.id))

const STORAGE_KEY = 'wtf-achievements-v1'

export function loadUnlocked(): Set<AchievementId> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return new Set()
    return new Set(
      parsed.filter(
        (id): id is AchievementId => typeof id === 'string' && ACHIEVEMENT_IDS.has(id),
      ),
    )
  } catch {
    return new Set()
  }
}

function saveUnlocked(ids: Set<AchievementId>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]))
  } catch {
    // Storage can be unavailable; badges still work for the session.
  }
}

const unlockedThisSession = new Set<AchievementId>()

function unlock(ids: AchievementId[]): Achievement[] {
  if (ids.length === 0) return []
  const saved = loadUnlocked()
  const newly: Achievement[] = []

  for (const id of ids) {
    if (saved.has(id) || unlockedThisSession.has(id)) continue
    const achievement = ACHIEVEMENTS.find((item) => item.id === id)
    if (!achievement) continue
    unlockedThisSession.add(id)
    newly.push(achievement)
  }

  if (newly.length > 0) {
    for (const achievement of newly) saved.add(achievement.id)
    saveUnlocked(saved)
  }

  return newly
}

let queue: Achievement[][] = []
let showing = false

function toastMarkup(group: Achievement[]): string {
  const primary = group[0]
  if (group.length === 1) {
    return `
      <span class="achievement-icon" aria-hidden="true">${escapeHtml(primary.icon)}</span>
      <span class="achievement-copy">
        <span class="achievement-eyebrow">Achievement unlocked</span>
        <strong>${escapeHtml(primary.name)}</strong>
        <span>${escapeHtml(primary.description)}</span>
      </span>
    `
  }

  const extras = group.slice(1, 4).map((achievement) => escapeHtml(achievement.name))
  const extraText = extras.join(' · ')
  const remainder = group.length > 4 ? ` +${group.length - 4} more` : ''

  return `
    <span class="achievement-icon" aria-hidden="true">${escapeHtml(primary.icon)}</span>
    <span class="achievement-copy">
      <span class="achievement-eyebrow">${group.length} achievements unlocked</span>
      <strong>${escapeHtml(primary.name)}</strong>
      <span>Also: ${extraText}${remainder}</span>
    </span>
  `
}

function showNext(): void {
  const group = queue.shift()
  if (!group || group.length === 0) {
    showing = false
    return
  }

  showing = true
  const element = document.createElement('div')
  element.className = 'achievement-toast'
  element.setAttribute('role', 'status')
  element.innerHTML = toastMarkup(group)
  document.body.appendChild(element)
  playSound('achievement')
  haptic([12, 40, 18])

  let closed = false
  const close = (): void => {
    if (closed) return
    closed = true
    element.classList.add('leaving')
    window.setTimeout(() => {
      element.remove()
      showNext()
    }, 320)
  }

  element.addEventListener('click', close)
  window.setTimeout(close, group.length > 1 ? 3800 : 3200)
}

/**
 * Marks achievements as unlocked and shows a toast for any that are new.
 * Existing badges are silently ignored so it is safe to call repeatedly.
 */
export function announceAchievements(ids: AchievementId[]): void {
  const newly = unlock(ids)
  if (newly.length === 0) return
  queue.push(newly)
  if (!showing) showNext()
}
