// Card model shared by the single-table play mode (H1).
// A card code is rank + suit, e.g. 'As', 'Td', '7c', '2h'. Ten is 'T'.
export const RANKS = '23456789TJQKA';
export const SUITS = 'shdc';
export const RANK_VALUE = Object.fromEntries([...RANKS].map((r, i) => [r, i + 2])); // 2..14 (A = 14)
export const SUIT_NAMES = { s: '黑桃', h: '红桃', d: '方块', c: '梅花' };
export const SUIT_SYMBOLS = { s: '♠', h: '♥', d: '♦', c: '♣' };
export const RANK_LABELS = { T: '10' };

export const FULL_DECK = [...SUITS].flatMap(s => [...RANKS].map(r => `${r}${s}`));

export const rankOf = code => code[0];
export const suitOf = code => code[1];
export const valueOf = code => RANK_VALUE[code[0]];
export const isRed = code => code[1] === 'h' || code[1] === 'd';
export const cardLabel = code => `${RANK_LABELS[code[0]] || code[0]}${SUIT_SYMBOLS[code[1]]}`;
export const cardsLabel = cards => cards.map(cardLabel).join(' ');
export const isCardCode = code => typeof code === 'string' && code.length === 2 && RANKS.includes(code[0]) && SUITS.includes(code[1]);

// Deterministic PRNG (mulberry32). Same seed always yields the same sequence, so a
// hand can be replayed and AI randomness is reproducible (H1 spec §4.3).
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFromText(text) {
  let h = 2166136261 >>> 0;
  for (const ch of String(text)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

export function shuffle(cards, rng) {
  const out = cards.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function handNotation(hole) {
  const [a, b] = hole;
  if (valueOf(a) < valueOf(b)) return handNotation([b, a]);
  const r1 = rankOf(a), r2 = rankOf(b);
  if (r1 === r2) return `${r1}${r2}`;
  return `${r1}${r2}${suitOf(a) === suitOf(b) ? 's' : 'o'}`;
}
