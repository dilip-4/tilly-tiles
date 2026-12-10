/**
 * All the words the app shows or says, in one place. Kids mostly read
 * pictures; these are for grown-ups reading along and for the voice.
 */

const EN = {
  'home.adventure': 'Adventure',
  'home.free': 'Free play',
  'daily.title': 'Daily puzzle',
  'daily.new': 'A new one every day!',
  'daily.done': 'Done today — come back tomorrow!',
  'daily.solved': 'Daily puzzles solved',

  'goal.pattern': 'Fill in the shapes!',
  'goal.fold': 'Fold it into a {x}!',
  'goal.shape': 'Build a {x}!',
  'goal.tower': 'Build up to the star!',
  'goal.quakeShape': 'Build a {x} that survives the quake!',
  'goal.quakeTower': 'Build up to the star, then quake it!',
  'goal.model': 'Build the {x}!',

  'hint.fold': '👆 Lift the sides up!',
  'hint.shape': '🧩 Lay them out like this, then fold!',
  'hint.quakeShape': '🧩 Build this shape, then press 🌋!',
  'hint.quakeTower': '🧱 Make it wide at the bottom, then press 🌋!',
  'hint.tower': '🧱 Stand tiles up and stack them!',
  'hint.model': '👆 Tap this tile below: it jumps into place!',

  'quake.fell': '💥 Oh no, it fell! Build it stronger and try again!',
  'quake.ready': '🌋 Ready? Press the volcano!',

  'tip.pattern': '🎨 Match the colours for another ★',
  'tip.fold': '🤲 Fold without anything popping off for another ★',
  'tip.shape': '🌈 Use lots of colours for another ★',
  'tip.tower': '🌟 Reach the higher star for another ★',
  'tip.quake': '🧲 Join more edges so nothing pops off for another ★',
  'tip.model': '🎨 Match the colours for another ★',
  'tip.hint': '🧠 Try it without a hint for another ★',

  'finish.1': 'Well done!',
  'finish.2': 'Great job!',
  'finish.3': 'Amazing!',

  'toast.holdClear': '✋ Hold to clear',
  'toast.viewLocked': '🔒 View locked: drag moves tiles only',
  'toast.viewUnlocked': '🔓 View unlocked: drag the table to turn it',
  'toast.lockedDrag': '🔒 View is locked. Pinch with two fingers to zoom',
  'toast.focus': '👆 Tap the corner button to bring the buttons back',
  'toast.allTiles': "🧲 {x} / {x} — that's all the tiles!",
  'toast.sun': '☀ Drag the sun!',
  'toast.saved': '💾 Saved!',
  'toast.photo': '📸 Photo saved!',
  'toast.timeUp': '⏰ Time for a break!',

  'shape.square': 'square',
  'shape.triangle': 'triangle',
  'shape.rightTriangle': 'triangle',
  'shape.rectangle': 'rectangle',
  'color.red': 'red',
  'color.orange': 'orange',
  'color.yellow': 'yellow',
  'color.green': 'green',
  'color.blue': 'blue',
  'color.purple': 'purple',
  'color.clear': 'clear',
  /** How a tile is said aloud: {c} colour, {s} shape. */
  'say.tile': '{c} {s}',

  'target.cube': 'cube',
  'target.pyramid': 'pyramid',
  'target.tent': 'tent',
  'target.box': 'box',

  'gallery.title': 'My builds',
  'gallery.save': 'Save this build',
  'gallery.empty': 'Nothing saved yet. Build something and tap 💾!',
  'gallery.full': 'Full! Remove one to save more.',

  'settings.title': 'Grown-ups',
  'settings.gate': 'Press and hold to open',
  'settings.sound': 'Sound',
  'settings.volume': 'Volume',
  'settings.bedtime': 'Bedtime (quiet)',
  'settings.vibration': 'Vibration',
  'settings.speech': 'Say shape names',
  'settings.shake': 'Shake the device to quake',
  'settings.quality': 'Graphics',
  'settings.quality.auto': 'Auto',
  'settings.quality.low': 'Fast',
  'settings.quality.high': 'Pretty',
  'settings.symbols': 'Colour symbols (colour-blind)',
  'settings.childLock': 'Child lock (hold for Clear all)',
  'settings.screenTime': 'Break reminder',
  'settings.off': 'Off',
  'settings.minutes': '{x} min',
  'settings.tutorial': 'Show the how-to again',
  'settings.resetStars': 'Reset adventure stars',
  'settings.resetConfirm': 'Hold again to reset all stars',
  'settings.privacy': 'No ads, no accounts, nothing leaves this device.',
  'settings.close': 'Done',

  'tut.skip': 'Skip',
  'tut.drag': 'Drag a tile onto the table',
  'tut.snap': 'Bring two tiles together — click!',
  'tut.orbit': 'Swipe the empty table to look around',
  'tut.turn': 'Tap a tile, then the arrows to turn it',
  'tut.done': 'Have fun building!',
} as const;

export type Key = keyof typeof EN;

/** Text for `key`, with `{x}`-style blanks filled from `vars`. */
export function t(key: Key, vars: Record<string, string | number> = {}): string {
  return EN[key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
}

/** A 3D shape's name (cube, pyramid, ...). */
export function targetName(id: string): string {
  const k = `target.${id}`;
  return k in EN ? t(k as Key) : id;
}
