# Where This Food — Implementation Plan

## Summary
A browser game: guess Singapore food places from Google reviews, then drop pins on
Google Maps. One shared puzzle per day, five rounds, 100 points per round, 500 total.
Deployed to GitHub Pages.

Stack: **Vite 8 + TypeScript + Google Maps JavaScript API**. Places data is generated
once daily by a GitHub Actions script; no game engine — the map is the game board.

## Key decisions
- Data: Places API (New) via the Maps JavaScript API in headless Chrome, run by a scheduled
  GitHub Actions workflow and written to `public/puzzles/YYYY-MM-DD.json`.
- The puzzle resets at **12:00 AM SGT**. The workflow runs daily at 00:07 SGT and maintains a
  sliding window (default 3 days). Existing days are skipped, so a delayed
  scheduled run does not block the current day's puzzle.
- The browser reads the current SGT date at runtime and fetches that day's puzzle file, so a
  static build does not need to be rebuilt each day.
- If the dated puzzle is missing, load `public/daily-puzzle-default.json` and show a
  prominent warning that daily puzzle generation failed and the player is on the default puzzle.
- If both files are missing/invalid, show an error screen. There is no silent demo mode.
- Map: Google Maps JS API with clickable POIs and a browser-restricted key.
- Place selection: generated once per day, filtered to Singapore food places with usable reviews.
- Hints: each revealed hint deducts its own point cost from the round. Cheap photos and cuisine help early; MRT and name hints cost more.
- Leaderboard/multiplayer: deferred to a later version.

## Prerequisites
- Google Cloud project with billing enabled.
- Enable **Maps JavaScript API** and **Places API (New)**.
- Browser API key restricted by HTTP referrer:
  - `http://localhost:5173/*`
  - `https://<username>.github.io/*`
- Node 20.19+ / 22.12+ (CI uses Node 24) and Chrome/Edge available locally for puzzle generation.

## Architecture
See the project structure tree in [README.md](README.md#project-structure) — that is the
canonical tree; it is not duplicated here.

## Game flow
1. **Boot**: read the map key from `VITE_GOOGLE_MAPS_API_KEY`, compute the current SGT date,
   fetch `puzzles/YYYY-MM-DD.json`, and fall back to `daily-puzzle-default.json` with a warning
   if needed.
2. **Menu**: rules, puzzle date, default-puzzle warning (when applicable), and Start button.
   Google Maps is idle-warmed (preloaded) from the menu so Start reuses it, skipped on
   Save-Data connections; a failed warm load retries when Start is pressed. The menu also
   offers Achievements and Stats buttons, a Play again entry for unranked replays once
   today's attempt is spent, and a Final score button to revisit today's final-score page.
3. **Round**: read the answer for this round from the loaded puzzle, render reviews, enable
   the map.
4. **Guessing**: click anywhere on the map to drop a pin; one pin per round. Confirm a guess.
5. **Result**: distance score breakdown, map reveal with a dotted line between the pin and the
   answer.
6. **Summary** after 5 rounds: total /500, per-round rows, journey map, "Come back tomorrow".
   Actions include Play again (unranked replays that don't count for stats or achievements),
   Share results, and Achievements/Stats buttons. Incomplete attempts are also persisted:
   unplayed rounds score 0 and are marked not played, all answers for the day are revealed,
   and the final-score page can be revisited from the menu.

## Scoring
- The guess is scored by distance, minus the cost of any revealed hints; there is no timer or speed component.
- One pin per round.
- See the scoring formula in [README.md](README.md#scoring) — that is the canonical copy;
  hint costs themselves live in `src/config.ts` (`HINT_COSTS`) and are not duplicated here.

The HUD shows the puzzle number, a live countdown to the next puzzle, current round, and
running total only. The score for a round is revealed after the guess is confirmed, so
moving the pin never previews points.

## Hints
The 10 hints, their order, labels and costs are defined in `src/config.ts`
(`HINT_ORDER` / `HINT_LABELS` / `HINT_COSTS`) — see there rather than a copy here. In
short: 3 photos, cuisine, popularity, dish, CBD distance, masked name, street, and MRT.

The name hint reveals up to ~40% of the place name's letters, clamped to a minimum of 3
and a maximum of (letter count − 1) so at least one letter always stays hidden
(see `maskedAnswer` in `src/game/hints.ts`).

Google does not label photos as menus or food, so the photo hints use neutral numbers.
Missing photos disable those hints (no penalty).

## Place selection
- Pick a uniform random coordinate inside a rough Singapore mainland/Sentosa polygon, so
  northern bounding-box points in Johor are never generated.
- `Place.searchNearby()` with `rankPreference: DISTANCE` returns the 10 nearest food places;
  start with a 12 km radius and widen to 25 km for sparse random points.
- Request rating, review count, address components, reviews and photos on this search only;
  no per-candidate detail calls.
- Keep only places whose Google country component is `SG`, then sort by review count and take
  the highest-ranked playable place.
- The generator requires 5 review texts. Google Places returns at most 5 review texts per
  place, so a 50-review pool is not available from this API.
- Reviews that name the place or its address are kept, with the leaking phrase replaced by a
  fixed-width `***`, so the round still shows five clues without revealing word length.
- Reviews are shown in puzzle-file order (same for every player; low-signal reviews are
  filtered when at least five better ones are available); stars are informational only.
- The generator persists 5 distinct places for the whole shared daily puzzle.

## Map interaction
- `clickableIcons: true`; the `click` event's `placeId` is ignored — a pin can be dropped
  anywhere on the map.
- No extra Places calls are made while guessing; only answer selection uses the API.
- Initial view uses the Singapore bounding box; no snapping of misplaced pins.
- Correct/incorrect/skipped finish reveals the answer with a green DOM pin and a dotted
  line from the guess to the answer (no InfoWindow).
- The result card names the place (and shows its address) and appears as a bottom sheet on
  mobile and a corner modal on desktop so the green answer pin remains visible.
- Skipping a round records a 0-point result and is labelled as skipped in the summary.

## Static puzzle data
- `public/puzzles/YYYY-MM-DD.json` files are committed by the workflow and served as static
  assets. The workflow keeps today plus the next days (default 3 days total) and prunes older
  files.
- `public/daily-puzzle-default.json` is a committed fallback generated once with the same
  script (`npm run puzzle:default`).
- Review text is copied from Google Places into these JSON files. Verify Google's current
  caching/redistribution terms before shipping publicly.
- Place photos are downloaded during generation and committed under `public/photos/`; the JSON
  stores local paths only. Player photo hints therefore load static files, not Google endpoints.
- Rehosting Google Place photos is not expressly permitted by Google's terms; this is a
  deliberate cost trade-off and carries a compliance risk.

## Deployment
- `.github/workflows/deploy.yml` builds on push to `main`.
- `.github/workflows/daily-puzzle.yml` generates and commits the three-day SGT puzzle window.
- Secrets: `VITE_GOOGLE_MAPS_API_KEY` (browser key, Maps JavaScript only) and `PLACES_API_KEY`
  (generator key, Maps JavaScript + Places API (New)). In `daily-puzzle.yml` the
  `PLACES_API_KEY` secret is mapped to the `GOOGLE_MAPS_API_KEY` environment variable the
  generator script reads.
- `VITE_BASE_PATH=/<repo-name>/` for project pages.
- GitHub Pages source: **GitHub Actions**.

## Risks / notes
- Daily Places usage is bounded: roughly 15 nearby searches per day for five rounds.
  Player traffic does not call Places selection APIs or Place Photos endpoints; photo hints
  load the local photo files committed with the puzzle.
- Google returns at most 5 review texts per place, so places with fewer usable reviews are
  skipped in favour of places that can fill all five slots.
- The browser key is visible in the built bundle, so referrer restrictions are essential.
- Because future puzzles are generated ahead of time, a failed or delayed scheduled run does
  not immediately break the current day. If the window is exhausted, players see the
  default-puzzle warning until the workflow is fixed and re-run.
