[![Where This Food — guess Singapore's food places from their reviews](assets/banner.png)](https://lamlaaaam.github.io/where-this-food/)  

A daily browser game: guess Singapore food places from their Google reviews.  
Developed with my best friend - DeepSeek V4.1 Flash, $0 spent :)

## How to play

- **One puzzle per day** — everyone gets the same puzzle, resets at 12:00 AM SGT.
- **5 rounds** — 100 points each, 500 total.
- **Make your guess** — Drop a pin to make your guess.
- **6 hints available** — 3 photos, cuisine, nearby MRT, and a name hint. Each clue costs points; stronger clues cost more.
- **Skip round** — Give up? You can skip the round entirely, getting no points.
- **Achievements** - Twenty badges to collect!

## Scoring

```
distanceScore = 100 × exp(-distance / 2350)   // ~98 at 50 m, 65 at 1 km, 12 at 5 km
hintPenalty   = sum of revealed hint costs    // photo 4, cuisine 3, name 14, MRT 20
roundScore    = max(0, distanceScore - hintPenalty)
```

## Local development

```bash
npm install
cp .env.example .env
# fill in VITE_GOOGLE_MAPS_API_KEY (browser key)
# optionally fill in GOOGLE_MAPS_API_KEY (generator key)
npm run dev
```

## Google Cloud setup (two keys)

| Key | Name | API restrictions | Referrers | GitHub secret |
|-----|------|------------------|-----------|---------------|
| Browser | `wtf-browser` | Maps JavaScript API only | `http://localhost:5173/*`, `https://*.github.io/*` | `VITE_GOOGLE_MAPS_API_KEY` |
| Generator | `wtf-generator` | Maps JavaScript + Places API (New) | `http://localhost:5173/*` (or none) | `PLACES_API_KEY` |

## Deploy to GitHub Pages

1. Push to GitHub.
2. Add secrets `VITE_GOOGLE_MAPS_API_KEY` and `PLACES_API_KEY` in Settings → Secrets → Actions.
3. Settings → Pages → Source: **GitHub Actions**.
4. Push to `main`; the deploy workflow builds and publishes `dist/`.

## Stack

- Vite + TypeScript
- Google Maps JavaScript & Places API

## Project structure

```
src/
  config.ts              constants & hint order
  main.ts                entry point
  game/
    game.ts              screen flow, rounds, hints, HUD
    achievements.ts      badge definitions, unlocks & toasts
    scoring.ts           distance/hint penalty formula
    hints.ts             hint content from place data
    stats.ts             streak, score history & distribution
    date.ts              SGT date & puzzle number
  map/
    init.ts              map creation
    pois.ts              click-to-guess, answer reveal, journey trail
    style.ts             dark map style
  places/
    service.ts           Maps JS loader
    reviews.ts           review redaction & random pick
  data/
    mrt.ts               MRT station coords
    geo.ts               haversine + Singapore bounds
  ui/
    effects.ts           confetti, fireworks, ripples, haptics
    sound.ts             WebAudio sound engine, volume control
    music.ts             generative lo-fi background loop
    utils.ts             escape/toast helpers
  styles.css             responsive dark UI
scripts/
  generateDailyPuzzle.mjs  three-day puzzle window + photo downloader
public/
  puzzles/               generated puzzles, named YYYY-MM-DD.json
  photos/                downloaded place photos
.github/workflows/
  daily-puzzle.yml        scheduled generator
  deploy.yml              build & deploy to Pages
```

