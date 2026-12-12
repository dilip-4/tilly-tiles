# Tilly Tiles

A 3D magnetic tiles playset for kids aged 3–10 that runs in the browser and installs like an app. You build with see-through coloured tiles that snap together like magnets, fold flat nets into 3D shapes, and shake it all with a quake.

- **Free play:** build anything. Tiles snap edge to edge and fold on their hinges, and the physics is real, so weak towers fall.
- **Touch:** one finger only ever moves tiles, so a near miss never spins the table. Two fingers turn and zoom the view, or use the ↺ ↻ buttons. Pulling one tile out of a build leaves the rest in place; hold a tile a moment to move the whole build.
- **Wheels:** snap tiles onto a wheel base, tap it and press Go, and the whole car or train drives off.
- **Friends:** a girl, a boy, a dog, a cat and a bunny to put inside houses and cars. They ride along.
- **Marble run:** slides, bends and twirls that click together end to end and always run downhill. Tap a bend to turn it the other way, and tap the marble to send it down.
- **Small screens:** only the main buttons stay out; the rest sit behind one ••• button.
- **Adventure:** 73 stages in 12 worlds, each giving 1–3 stars. Fill in pictures, finish the other half of a mirror picture, use an exact number of each colour, fold nets into shapes, build towers up to the star, make shapes from scratch, build 3D animals and vehicles over see-through ghosts, build bridges and arches that somebody then walks over, make shadow pictures with a torch, and build things that survive a quake. No lives, timers or fail screens.
- **Lighting:** colour mixing, coloured shadows, and Daylight, Evening lamp and Light table modes.
- **Sound:** every sound is generated in the browser, plus vibration and a quiet bedtime mode. Tile names can be spoken aloud.
- **My builds:** save builds with a picture, open them again, take a photo.
- **For grown-ups:** a settings screen behind a press-and-hold gear, child lock, break reminder, colour-blind symbols.
- **Privacy:** no ads, accounts, tracking or network calls. Settings, stars and builds stay on the device.
- **Offline:** after the first visit it works with no internet.

## Run it

Needs Node.js 20 or newer.

```bash
npm install
npm run dev       # http://localhost:5173 (also on your local network, for testing on a phone)
npm test          # unit tests
npm run build     # type-check + production build in dist/
npm run preview   # serve dist/ at http://localhost:4173, offline mode included
npm run icons     # redraw the app icons in public/icons/
```

Offline mode (the service worker) only runs in the production build. Use `npm run build` then `npm run preview` to try it.

## Deploy

`dist/` is a plain static site. Upload it to any static host that serves HTTPS, for example GitHub Pages, Netlify, Cloudflare Pages or an S3 bucket behind a CDN.

- **HTTPS is required** for installing, offline mode and motion sensors. `localhost` is the only exception.
- Paths are relative (`base: './'`), so it works from a sub-folder such as `https://you.github.io/tilly-tiles/`.
- Serve `sw.js` with a short cache time, or no cache, so updates reach players. A new version downloads in the background and starts the next time the app is opened.

## Debug panel

Press the <kbd>`</kbd> key, or hold the 🧲 tile counter for 3 seconds. It shows frame rate, tile, join and sleeping-body counts, physics time per step and draw calls. Live sliders change magnet reach, pull strength, joint breaking, fold stiffness and quake strength. Changes are not saved; a reload resets them.

In development (`npm run dev`) the app is also available in the browser console as `window.__mt`.

## Real sound recordings (optional)

Every sound is generated in code, so the app needs no audio files. To use recordings for some sounds instead:

1. Put the audio files in `public/sounds/`. Use `.mp3`: it plays in every browser.
2. Add `public/sounds/manifest.json` that lists them by sound name. Several files per sound are picked at random for variety:

   ```json
   {
     "snap": ["snap-1.mp3", "snap-2.mp3", "snap-3.mp3"],
     "crash": ["crash.mp3"]
   }
   ```

Sound names: `snap`, `chime`, `whoosh`, `pop`, `creak`, `knock`, `pickup`, `drop`, `bloop`, `trash`, `crash`, `fanfare`, `ui`, `turn`, `rumble`. Any sound without a file keeps its generated version. Files in `public/` are stored for offline use automatically.

## How the code is organised

```
src/
  main.ts                 start-up: physics engine, app, offline support
  config.ts               every tuning value (magnets, physics, sound, quake, quality, ...)
  text.ts                 every word the app shows or says
  core/                   App (wires everything), render stage, fixed-step game loop,
                          lighting extras, quality levels, undo history, offline
  tiles/                  tile shapes, geometry, plastic materials, colour symbols
  snap/                   edge matching, snap choice, the graph of joined edges
  physics/                Rapier world: bodies, hinge joints, breaking, sleeping, quakes
  toys/                   characters, marbles and marble-run pieces: models, physics, dragging
  interaction/            camera, pointer routing, dragging, sun handle, device shake
  audio/                  generated sounds, what plays when, vibration, speech
  stages/                 Adventure: stage data, goals and checks, stars, screens
  storage/                settings, saved builds, checking saved data before loading
  ui/                     toolbars, tray, settings, My builds, how-to, debug panel, styles
sw/sw.ts                  service worker (offline); built into dist/sw.js
scripts/                  build helpers: service-worker plugin, icon drawing
tests/                    unit tests (Vitest)
```

**How a build works:**

- Each tile is a Rapier rigid body. Snapping two edges records a join in the `ConnectionGraph`, and the physics world mirrors every join with a hinge joint.
- Hinges hold their angle with a motor that slips when pushed hard, so folds stay where a child leaves them. They break apart if pulled far enough.
- Resting builds go to sleep as a whole, so a big table costs almost nothing.
- Physics runs at a fixed 60 steps a second, separate from drawing. On a slow device the world slows down slightly rather than the screen stuttering.
- Graphics quality (Fast / Pretty / Auto) picks the shadow size, reflections, pixel ratio and plastic detail. Auto steps down when the frame rate drops.

**Adventure stages** are plain data in [`src/stages/stages.ts`](src/stages/stages.ts). A stage has a goal: a picture to fill (or the missing half of a mirrored one, or one with an exact number of each colour), a net to fold, a shape to build, an animal or vehicle model to cover piece by piece (built from helpers in [`src/stages/models.ts`](src/stages/models.ts)), a height to reach, or a build that must survive a quake. Tests check that every picture's outlines fit real tile positions and join edge to edge.

## Tech

Vite, TypeScript (strict), three.js, Rapier physics (`@dimforge/rapier3d-compat`), Web Audio, the Speech Synthesis API, a hand-written service worker, and Vitest.
