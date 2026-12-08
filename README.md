# Neon Rush 3D — TinyFly Arcade 01

A Three.js + TypeScript + Vite browser game, built for YouTube Playables. No backend or external art assets.

**Play it:** https://rajeshpillai.github.io/neon-rush-3d/

## Run

Requires Node.js 20.19+ or 22.12+.

```sh
npm install
npm run dev
```

Open the URL Vite prints. Arrow keys/A/D or swipe/tap left and right. Space starts/restarts; Escape pauses. Dodge magenta barriers, collect golden crystals. Distance is your score; speed increases as you progress. Best distance is saved with YouTube cloud save (or locally in a normal browser).

## Build

```sh
npm run check
npm run build
npm run preview
```

## YouTube Playables

All platform code lives in [src/platform.ts](src/platform.ts). With the SDK present (`ytgame.IN_PLAYABLES_ENV`), it uses:

- `firstFrameReady()` after the first rendered frame, then `gameReady()` once the save is loaded and the menu works.
- `loadData()` / `saveData()` for the best distance (versioned JSON: `{"v":1,"best":N}`), and `sendScore()` with each new best.
- `onPause()` / `onResume()`: the game pauses, the render loop stops and audio is suspended.
- `isAudioEnabled()` / `onAudioEnabledChange()` for sound. The game has no mute button of its own.

Without the SDK (a normal browser), it falls back to `localStorage` and the Page Visibility API so you can test locally.

Other Playables rules the game follows: no `preventDefault()` on Escape, relative asset paths (`base: './'` in [vite.config.ts](vite.config.ts)), and the camera fits the road at every aspect ratio from 9:32 to 32:9.

**Before upload:** add the SDK `<script>` tag in [index.html](index.html) (marked with a TODO) so it loads before the game code. Then run `npm run build`, upload `dist/`, and check it with the official test suite. No ads are integrated.

https://developers.google.com/youtube/gaming/playables/reference/sdk
https://developers.google.com/youtube/gaming/playables/certification/requirements

## Verification status

Type check and production build pass. Tested in Chromium with a mock `ytgame` SDK (call order, pause/resume, audio, save and score) and at 9:32, 9:16, 1:1 and 32:9. Not yet tested with the real SDK or the official test suite.
