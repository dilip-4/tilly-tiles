# Tilly Tiles

A 3D magnetic tiles playset for kids aged 3–10 that runs in the browser. You build with see-through coloured tiles that snap together like magnets, fold flat nets into 3D shapes, and knock it all down.

- **Free play:** build anything. Tiles snap edge to edge and fold on their hinges, and the physics is real, so towers can fall.
- **Adventure:** 27 stages in 5 worlds, each giving 1–3 stars. Fill in pictures, fold nets into shapes, build towers up to the star, and make shapes from scratch.
- **Lighting:** colour mixing, coloured shadows, and Daylight, Evening lamp and Light table modes.
- **Sound:** sound effects generated in the browser, plus vibration, with a quiet bedtime mode.
- **Privacy:** no network calls, ads or tracking. Settings and progress stay on the device.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production build in dist/
npx vitest run   # unit tests
```

## Tech

Vite, TypeScript (strict), three.js, Rapier physics (`@dimforge/rapier3d-compat`), Web Audio and Vitest.
All tunable constants are in [`src/config.ts`](src/config.ts).
Adventure stages are plain data in [`src/stages/stages.ts`](src/stages/stages.ts).

Real recorded sounds can replace the generated ones: put the audio files in `public/sounds/` and list them in a `manifest.json` there.
