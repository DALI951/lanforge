import type { SketchCategory, SketchWordEntry } from './types';

function pack(
  category: SketchCategory,
  difficulty: 1 | 2 | 3,
  words: string[]
): SketchWordEntry[] {
  return words.map((word) => ({ word, category, difficulty }));
}

export const SKETCH_WORD_BANK: SketchWordEntry[] = [
  // ANIMALS (54)
  ...pack('Animals', 1, [
    'cat', 'dog', 'fish', 'bird', 'duck', 'frog', 'bear', 'lion', 'snake', 'whale',
    'shark', 'horse', 'sheep', 'pig', 'cow', 'rabbit', 'turtle', 'snail', 'crab', 'owl'
  ]),
  ...pack('Animals', 2, [
    'penguin', 'giraffe', 'elephant', 'dolphin', 'octopus', 'butterfly', 'spider',
    'bat', 'monkey', 'panda', 'zebra', 'tiger', 'fox', 'wolf', 'deer', 'camel',
    'eagle', 'parrot', 'flamingo', 'lobster', 'jellyfish', 'seahorse'
  ]),
  ...pack('Animals', 3, [
    'chameleon', 'platypus', 'hedgehog', 'scorpion', 'narwhal', 'peacock',
    'kangaroo', 'gorilla', 'koala', 'crocodile', 'dragonfly', 'starfish'
  ]),

  // OBJECTS (58)
  ...pack('Objects', 1, [
    'house', 'tree', 'sun', 'moon', 'star', 'cloud', 'boat', 'car', 'key', 'hat',
    'cup', 'lamp', 'book', 'bell', 'clock', 'chair', 'bed', 'door', 'ring', 'shoe'
  ]),
  ...pack('Objects', 2, [
    'umbrella', 'anchor', 'balloon', 'candle', 'crown', 'diamond', 'guitar', 'hammer',
    'ladder', 'magnet', 'mirror', 'pencil', 'pillow', 'scissors', 'shield', 'shovel',
    'suitcase', 'sword', 'teapot', 'trophy', 'violin', 'wheel', 'window', 'wrench',
    'glasses', 'bicycle', 'bridge', 'castle', 'rocket', 'snowman'
  ]),
  ...pack('Objects', 3, [
    'compass', 'hourglass', 'lighthouse', 'parachute', 'telescope', 'boomerang',
    'trampoline', 'submarine'
  ]),

  // FOOD (48)
  ...pack('Food', 1, [
    'apple', 'pizza', 'cake', 'egg', 'bread', 'cheese', 'banana', 'cherry', 'cookie',
    'donut', 'grape', 'lemon', 'peach', 'pear', 'taco', 'pie', 'soup', 'milk'
  ]),
  ...pack('Food', 2, [
    'burger', 'cupcake', 'popcorn', 'pretzel', 'pancake', 'waffle', 'sandwich',
    'sushi', 'carrot', 'broccoli', 'mushroom', 'pineapple', 'strawberry', 'watermelon',
    'avocado', 'cactus', 'coconut', 'coffee', 'hotdog', 'ice cream', 'lollipop', 'pasta'
  ]),
  ...pack('Food', 3, [
    'croissant', 'spaghetti', 'burrito', 'cheesecake', 'gingerbread', 'pineapple',
    'cinnamon', 'nachos'
  ]),

  // GAMES (42)
  ...pack('Games', 1, [
    'dice', 'chess', 'cards', 'coin', 'maze', 'boss', 'map', 'bomb', 'flag', 'gem',
    'goal', 'gold', 'hook', 'kite', 'ball', 'dart'
  ]),
  ...pack('Games', 2, [
    'controller', 'joystick', 'arcade', 'tetris', 'domino', 'bowling', 'billiards',
    'pinball', 'checkers', 'potion', 'portal', 'dragon', 'wizard', 'knight', 'pirate',
    'zombie', 'shield', 'goblin'
  ]),
  ...pack('Games', 3, [
    'speedrun', 'dungeon', 'respawn', 'leaderboard', 'powerup', 'crosshair',
    'boomerang', 'catapult'
  ]),

  // TECH (42)
  ...pack('Tech', 1, [
    'phone', 'wifi', 'mouse', 'cable', 'chip', 'code', 'data', 'bug', 'app', 'gear',
    'bulb', 'fan', 'mic', 'usb', 'tv', 'sim'
  ]),
  ...pack('Tech', 2, [
    'laptop', 'keyboard', 'camera', 'battery', 'speaker', 'router', 'tablet',
    'magnet', 'radar', 'robot', 'rocket', 'drone', 'headset', 'monitor', 'printer',
    'scanner', 'satellite', 'antenna'
  ]),
  ...pack('Tech', 3, [
    'microchip', 'firewall', 'telescope', 'circuit', 'server', 'webcam',
    'gamepad', 'laser'
  ]),

  // MOVIES (36)
  ...pack('Movies', 1, [
    'ghost', 'alien', 'ninja', 'skull', 'cape', 'mask', 'wand', 'hero', 'star',
    'film', 'ring', 'ship'
  ]),
  ...pack('Movies', 2, [
    'vampire', 'cowboy', 'detective', 'mummy', 'mermaid', 'unicorn', 'phoenix',
    'volcano', 'tornado', 'tsunami', 'zombie', 'spaceship', 'gladiator', 'samurai',
    'treasure', 'clown'
  ]),
  ...pack('Movies', 3, [
    'time machine', 'lightsaber', 'haunted house', 'roller coaster',
    'treasure map', 'ninja turtle', 'flying carpet', 'ghost ship'
  ])
];

// Remove accidental duplicates while preserving order
const seen = new Set<string>();
export const UNIQUE_SKETCH_WORDS: SketchWordEntry[] = SKETCH_WORD_BANK.filter((entry) => {
  const key = entry.word.toLowerCase();
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
});

export function pickRandomChoices(
  usedWords: Set<string>,
  count = 3,
  preferredSet?: Set<string>
): SketchWordEntry[] {
  const pool = UNIQUE_SKETCH_WORDS.filter((w) => !usedWords.has(w.word.toLowerCase()));
  const source = pool.length >= count ? pool : UNIQUE_SKETCH_WORDS;

  const picked: SketchWordEntry[] = [];
  const localUsed = new Set<string>();

  // If preferred curated AI-sketchable words exist (for bot artists), bias toward them
  if (preferredSet && preferredSet.size > 0) {
    const preferred = source.filter((w) => preferredSet.has(w.word.toLowerCase()));
    shuffleInPlace(preferred);
    for (const item of preferred) {
      if (picked.length >= count) break;
      if (!localUsed.has(item.word.toLowerCase())) {
        localUsed.add(item.word.toLowerCase());
        picked.push(item);
      }
    }
  }

  const copy = [...source];
  shuffleInPlace(copy);
  for (const item of copy) {
    if (picked.length >= count) break;
    if (!localUsed.has(item.word.toLowerCase())) {
      localUsed.add(item.word.toLowerCase());
      picked.push(item);
    }
  }
  return picked;
}

function shuffleInPlace<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}
