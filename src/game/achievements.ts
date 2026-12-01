import { haptic } from '../ui/effects'
import { playSound } from '../ui/sound'

export interface Achievement {
  id: string
  name: string
  description: string
  icon: string
}

export const ACHIEVEMENTS: Achievement[] = [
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
    id: 'hat-trick',
    name: 'Hat-Trick',
    description: 'Chain three strong rounds in a row.',
    icon: '🔥',
  },
  {
    id: 'no-hints',
    name: 'No Hints Needed',
    description: 'Finish a game without revealing a single hint.',
    icon: '🧠',
  },
  {
    id: 'hawker-legend',
    name: 'Hawker Legend',
    description: 'Finish a game with 450 points or more.',
    icon: '🏆',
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
    id: 'streak-30',
    name: 'Hawker Habit',
    description: 'Play thirty days in a row.',
    icon: '🫡',
  },
]

const STORAGE_KEY = 'wtf-achievements-v1'

export function loadUnlocked(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((id): id is string => typeof id === 'string'))
  } catch {
    return new Set()
  }
}

function saveUnlocked(ids: Set<string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]))
  } catch {
    // Storage can be unavailable; badges still work for the session.
  }
}

const unlockedThisSession = new Set<string>()

function unlock(ids: string[]): Achievement[] {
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

let queue: Achievement[] = []
let showing = false

function showNext(): void {
  const achievement = queue.shift()
  if (!achievement) {
    showing = false
    return
  }

  showing = true
  const element = document.createElement('div')
  element.className = 'achievement-toast'
  element.setAttribute('role', 'status')
  element.innerHTML = `
    <span class="achievement-icon" aria-hidden="true">${achievement.icon}</span>
    <span class="achievement-copy">
      <span class="achievement-eyebrow">Achievement unlocked</span>
      <strong>${achievement.name}</strong>
      <span>${achievement.description}</span>
    </span>
  `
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
  window.setTimeout(close, 3200)
}

/**
 * Marks achievements as unlocked and shows a toast for any that are new.
 * Existing badges are silently ignored so it is safe to call repeatedly.
 */
export function announceAchievements(ids: string[]): void {
  const newly = unlock(ids)
  if (newly.length === 0) return
  queue.push(...newly)
  if (!showing) showNext()
}
