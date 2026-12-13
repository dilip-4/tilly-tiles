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
- **Privacy:** no ads, no accounts, no outside trackers. Settings, stars and builds stay on the device. An ordinary build makes no network calls; the live build also sends anonymous play counts, which a grown-up can switch off (see [Player stats](#player-stats-and-the-admin-page)).
- **Offline:** after the first visit it works with no internet.

## Run it

Needs Node.js 22.13 or newer.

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

## Player stats and the admin page

The live build counts how the game is used, and a private page shows the totals: players per day, play time, what they play, every stage (started, finished, gave up, hints, stars), devices, slow devices and errors. It runs on one Cloudflare Worker with a D1 database, which also serves the game itself. Cloudflare's free plan is enough to start.

**Set it up once**

1. Make a free account at [cloudflare.com](https://dash.cloudflare.com/sign-up), then log in from this folder:

   ```bash
   npx wrangler login
   ```

2. Make the database, and copy the `database_id` it prints into [`wrangler.jsonc`](wrangler.jsonc):

   ```bash
   npx wrangler d1 create tilly-stats
   ```

3. Put an address parents can write to in [`.env.live`](.env.live) (`VITE_CONTACT_EMAIL`). It is shown on the privacy page, so it is public.

4. Put the game online:

   ```bash
   npm run deploy
   ```

5. Choose the admin password, at least 12 characters. Until then nobody can log in:

   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   ```

The game is then at the address `deploy` prints, the admin page at `/admin` and the privacy page at `/privacy`. After that, every update is just `npm run deploy`.

**Good to know**

- A "player" is a device: a random number made on it, with no name attached. Two children sharing a tablet count as one.
- Everything that can be sent is listed in [`src/stats/protocol.ts`](src/stats/protocol.ts); the server throws away anything else. If you add to it, update [`privacy.html`](privacy.html) too.
- Switching it off (Grown-ups → Send anonymous play counts) also deletes what that device sent. Browsers with Global Privacy Control start switched off.
- Play with no internet is kept on the device and sent later. Everything is deleted after 90 days (`KEEP_DAYS`).
- Children's data has its own laws in many countries (COPPA, GDPR, India's DPDP Act), and some may want a parent's yes *before* counting starts. Have someone qualified check before a wide launch.
- If the game itself is hosted somewhere else, set `VITE_STATS_URL` to the Worker's full address (`https://.../api/stats`) and list the game's address in a `GAME_ORIGINS` variable in `wrangler.jsonc`.

**Try it on this computer:** put `ADMIN_PASSWORD=something-long` in a file called `.dev.vars`, then run `npm run build:live` and `npm run server`, and open http://localhost:8787/admin.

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
  stats/                  anonymous play counts: what may be sent, and collecting it
  admin/                  the private admin page
  ui/                     toolbars, tray, settings, My builds, how-to, debug panel, styles
server/                   the stats server (Cloudflare Worker): login, saving counts, totals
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
