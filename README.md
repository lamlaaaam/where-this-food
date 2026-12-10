[![Where This Food — guess Singapore's food places from their reviews](assets/banner.png)](https://lamlaaaam.github.io/where-this-food/)  

A daily browser game: guess Singapore food places from their Google reviews.  
Developed with my best friend - DeepSeek V4.1 Flash, $0 spent :)

## How to play

- **One puzzle per day** — everyone gets the same puzzle, resets at 12:00 AM SGT.
- **5 rounds** — 100 points each, 500 total.
- **Make your guess** — Drop a pin to make your guess.
- **10 hints available** — 3 photos, cuisine, popularity, dish, CBD distance, masked name, street, and MRT. Each clue costs points (see `HINT_COSTS` in `src/config.ts`); stronger clues cost more.
- **Skip round** — Give up? You can skip the round entirely, getting no points.
- **Combo** — Score 70+ in back-to-back rounds to build a combo.
- **Stats & streaks** — Track your played days, current/max streaks, average and best scores, and score distribution from the Stats view.
- **Share results** — Share your final score after a completed game.
- **Achievements** - Achievements to collect!

## Scoring

```
distanceScore = 100 × exp(-distance / 2350)   // ~98 at 50 m, 65 at 1 km, 12 at 5 km
hintPenalty   = sum of revealed hint costs    // see HINT_COSTS in src/config.ts
roundScore    = max(0, distanceScore - hintPenalty)
```

## Local development

Requires Node 20.19+ or 22.12+ (CI uses Node 24).

```bash
npm install
cp .env.example .env
# fill in VITE_GOOGLE_MAPS_API_KEY (browser key)
# optionally fill in GOOGLE_MAPS_API_KEY (generator key)
npm run dev
```

There are two keys: the browser key lives in `.env` as `VITE_GOOGLE_MAPS_API_KEY` and should be restricted by HTTP referrer (see the table below). The generator key in `.env.example` (`GOOGLE_MAPS_API_KEY`) may be less restricted; in GitHub Actions it is provided by the `PLACES_API_KEY` secret, mapped to `GOOGLE_MAPS_API_KEY`.

`npm run puzzle` needs a local Chrome/Edge installation and `GOOGLE_MAPS_API_KEY` set locally to generate puzzles.

## Google Cloud setup (two keys)

| Key | Name | API restrictions | Referrers | GitHub secret |
|-----|------|------------------|-----------|---------------|
| Browser | `wtf-browser` | Maps JavaScript API only | `http://localhost:5173/*`, `https://*.github.io/*` | `VITE_GOOGLE_MAPS_API_KEY` |
| Generator | `wtf-generator` | Maps JavaScript + Places API (New) | `http://localhost:5173/*` (or none) | `PLACES_API_KEY` |

## Deploy to GitHub Pages

1. Push to GitHub.
2. Add secrets `VITE_GOOGLE_MAPS_API_KEY` and `PLACES_API_KEY` in Settings → Secrets → Actions.
3. Settings → Pages → Source: **GitHub Actions**.
4. Push to `main`; the deploy workflow builds and publishes `dist/`. It also rebuilds automatically after each daily-puzzle workflow run (bot commits made with `GITHUB_TOKEN` don't trigger push workflows, so `deploy.yml` uses `workflow_run`).

## Stack

- Vite + TypeScript
- Google Maps JavaScript & Places API

## Project structure

```
src/
  config.ts              constants, hint order & costs
  types.ts               shared types (including DailyPuzzle)
  main.ts                entry point
  vite-env.d.ts          Vite client types
  game/
    game.ts              screen flow, rounds, hints, HUD, summary & journey map
    achievements.ts      badge definitions, unlocks & toasts
    scoring.ts           distance/hint penalty formula
    hints.ts             hint content from place data
    stats.ts             streak, score history & distribution
    share.ts             share-results text & sharing
    date.ts              SGT date & puzzle number
  map/
    init.ts              map creation
    pois.ts              map pin interaction & answer reveal
    style.ts             dark map style
  places/
    service.ts           Maps JS loader
    reviews.ts           review redaction & low-signal filtering (puzzle-file order, five shown)
  data/
    mrt.ts               MRT station coords
    geo.ts               haversine + Singapore bounds
  drone/
    droneSim.ts          simulator entry point
    drone.ts             drone simulator
    dog.ts               dog simulator
    boat.ts              boat simulator
    flight.ts            flight physics/movement
    surface.ts           surface-vehicle movement
    collision.ts         collision detection
  games/
    sliceGame.ts         slice mini-game
    flappyGame.ts        flappy mini-game
  ui/
    effects.ts           confetti, fireworks, ripples, haptics
    shake.ts             shake / mouse-shake detectors
    sixtySeven.ts        67 easter-egg effect
    sound.ts             WebAudio sound engine, volume control
    music.ts             generative lo-fi background loop
    utils.ts             escape/toast helpers
  styles.css             responsive dark UI
scripts/
  generateDailyPuzzle.mjs  three-day puzzle window + photo downloader
public/
  puzzles/               generated puzzles, named YYYY-MM-DD.json
  daily-puzzle-default.json  committed fallback puzzle
  photos/                downloaded place photos
.github/workflows/
  daily-puzzle.yml        scheduled generator
  deploy.yml              build & deploy to Pages
```

