// Human-readable seeds: three memorable words plus a short checksum.
// "amber-drift-418" is easier to share than "8f3a91c2".

const ADJECTIVES = [
  'amber', 'ancient', 'arctic', 'ashen', 'azure', 'brisk', 'burning', 'calm',
  'cobalt', 'copper', 'crimson', 'crystal', 'dawn', 'deep', 'distant', 'drifting',
  'dusk', 'ember', 'faint', 'feral', 'frost', 'gentle', 'gilded', 'glowing',
  'golden', 'hidden', 'hollow', 'idle', 'iron', 'ivory', 'jade', 'lunar',
  'mellow', 'midnight', 'misty', 'molten', 'moonlit', 'mossy', 'noble', 'obsidian',
  'old', 'pale', 'pearl', 'quiet', 'radiant', 'remote', 'restless', 'roaring',
  'rosy', 'rust', 'sable', 'saffron', 'scarlet', 'serene', 'shadow', 'silent',
  'silver', 'solar', 'still', 'stormy', 'sunlit', 'swift', 'tidal', 'twin',
  'vast', 'velvet', 'violet', 'wandering', 'wild', 'winter', 'woven', 'young',
];

const NOUNS = [
  'arch', 'atlas', 'aurora', 'basin', 'beacon', 'bloom', 'breeze', 'canyon',
  'cascade', 'cinder', 'citadel', 'cliff', 'comet', 'coral', 'crater', 'crescent',
  'current', 'delta', 'drift', 'dune', 'echo', 'estuary', 'expanse', 'fjord',
  'flare', 'forest', 'garden', 'glacier', 'grove', 'harbor', 'haven', 'horizon',
  'isle', 'lagoon', 'lantern', 'ledge', 'meadow', 'meridian', 'mesa', 'monolith',
  'nebula', 'oasis', 'orbit', 'peak', 'plateau', 'prairie', 'quasar', 'rain',
  'reef', 'ridge', 'rift', 'river', 'sand', 'shard', 'shore', 'spire',
  'star', 'stone', 'summit', 'surge', 'tide', 'trail', 'valley', 'vault',
  'veil', 'vertex', 'wake', 'wander', 'wave', 'well', 'wind', 'zenith',
];

function pick(list, rand) {
  return list[Math.floor(rand() * list.length) % list.length];
}

export function randomSeed(rand = Math.random) {
  const a = pick(ADJECTIVES, rand);
  const n = pick(NOUNS, rand);
  const num = Math.floor(rand() * 900) + 100;
  return `${a}-${n}-${num}`;
}

// A world everybody sees on the same day: deterministic from the local date.
export function seedOfDay(date = new Date()) {
  const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const rand = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  return randomSeed(rand);
}
