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
  'goal.mirror': 'Make the other side the same!',
  'goal.water': 'Make it the same in the water!',
  'goal.count': 'Use just this many of each colour!',
  'goal.fold': 'Fold it into a {x}!',
  'goal.shape': 'Build a {x}!',
  'goal.tower': 'Build up to the star!',
  'goal.quakeShape': 'Build a {x} that survives the quake!',
  'goal.quakeTower': 'Build up to the star, then quake it!',
  'goal.model': 'Build the {x}!',

  'goal.over': 'The {x} wants to cross! Build the bridge!',
  'goal.under': 'The {x} wants to go through! Build the {y}!',
  'goal.mend': 'Oh no, a gap! Mend the bridge for the {x}!',
  'goal.bridge': 'Make your own bridge for the {x}!',

  'goal.shadow': 'Fill the picture with shadows! Nearer the lamp is bigger!',
  'goal.shadowSecret': 'Which shadows make this picture?',
  'hint.shadow': '🔦 Stand this tile on the glowing line!',
  'hint.shadowTurn': '🔦 Stand this tile on the glowing line, and tap it to turn it!',
  'shadow.turn': '👆 Tap the tile to turn it round!',
  'shadow.mix': 'Look, {a} and {b} make {c}!',
  'shadow.done': 'You made the {x}!',

  'hint.fold': '👆 Lift the sides up!',
  'hint.shape': '🧩 Lay them out like this, then fold!',
  'hint.quakeShape': '🧩 Build this shape, then press 🌋!',
  'hint.quakeTower': '🧱 Make it wide at the bottom, then press 🌋!',
  'hint.tower': '🧱 Stand tiles up and stack them!',
  'hint.model': '👆 Tap this tile below: it jumps into place!',

  'hint.mend': '👆 Tap a tile below: it fills the gap!',
  'hint.bridge': '👆 Tap tiles to cross the water, or lean two long ones together!',

  'cross.leg': '🧱 Nearly! Stand a tile under the other end too.',
  'cross.go': 'Here I go!',
  'cross.thanks': 'Thank you!',

  'count.over': '🗑️ Too many {c}! Put one in the bin.',
  'count.overSay': 'Too many {c}!',
  'count.none': '🗑️ No {c} in this one! Put it in the bin.',
  'count.noneSay': 'No {c} in this one!',

  'quake.fell': '💥 Oh no, it fell! Build it stronger and try again!',
  'quake.ready': '🌋 Ready? Press the volcano!',

  'tip.pattern': '🎨 Match the colours for another ★',
  'tip.mirror': '🎨 Use the same colours on both sides for another ★',
  'tip.count': '🔢 Count as you go, with none left over, for another ★',
  'tip.fold': '🤲 Fold without anything popping off for another ★',
  'tip.shape': '🌈 Use lots of colours for another ★',
  'tip.tower': '🌟 Reach the higher star for another ★',
  'tip.quake': '🧲 Join more edges so nothing pops off for another ★',
  'tip.model': '🎨 Match the colours for another ★',
  'tip.bridge': '⛵ Put the road up on standing tiles, so the boat fits under, for another ★',
  'tip.shadow': '🎨 Match the colours for another ★',
  'tip.shadowSecret': '✌️ Make it with just {x} tiles for another ★',
  'tip.hint': '🧠 Try it without a hint for another ★',

  'finish.1': 'Well done!',
  'finish.2': 'Great job!',
  'finish.3': 'Amazing!',

  'toast.holdClear': '✋ Hold to clear',
  'toast.twoFingers': '✌️ Use two fingers to turn the table, or the ↺ ↻ buttons',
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
  'shape.wheels': 'wheels',
  'toy.girl': 'girl',
  'toy.boy': 'boy',
  'toy.dog': 'dog',
  'toy.cat': 'cat',
  'toy.bunny': 'bunny',
  'toy.marble': 'marble',
  'track.straight': 'slide',
  'track.curve': 'bend',
  'track.loop': 'twirl',
  'tab.tiles': 'Tiles',
  'tab.friends': 'Friends',
  'tab.marbles': 'Marble run',
  'toast.needTrack': '🔵 Put some slides down, then drop the marble on top!',
  'toast.allFriends': "🧒 {x} / {x} — that's all the friends!",
  'toast.allTrack': "🔵 {x} / {x} — that's all the slides!",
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
  'settings.stats': 'Send anonymous play counts',
  'settings.privacyStats': 'No ads, no accounts, no names. Only anonymous play counts, and switching them off deletes them.',
  'settings.privacyLink': 'Privacy',
  'home.privacy': 'Grown-ups: privacy',
  'settings.close': 'Done',

  'tut.skip': 'Skip',
  'tut.drag': 'Drag a tile onto the table',
  'tut.snap': 'Bring two tiles together — click!',
  'tut.orbit': 'Slide two fingers, or tap ↺ ↻, to look around',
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
