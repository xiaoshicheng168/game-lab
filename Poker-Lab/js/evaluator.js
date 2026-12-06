// Hand evaluator. Two implementations:
//  - score5 / scoreBestNaive: straightforward, allocation-heavy reference used by tests.
//  - scoreBest: fast bitmask version used at runtime (equity sampling).
// The fast version is cross-checked against the naive one on random hands and on the
// H1 spec §5.2 test vectors.
import { RANK_VALUE, valueOf, suitOf } from './cards.js';

export const CATEGORY_NAMES = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺'];

const COMBOS_21 = (() => {
  const combos = [];
  for (let a = 0; a < 3; a++) for (let b = a + 1; b < 4; b++) for (let c = b + 1; c < 5; c++)
    for (let d = c + 1; d < 6; d++) for (let e = d + 1; e < 7; e++) combos.push([a, b, c, d, e]);
  return combos;
})();

export function compareScores(a, b) {
  return a === b ? 0 : a > b ? 1 : -1;
}

// ---------------------------------------------------------------- reference path

export function score5(cards) {
  const values = cards.map(valueOf).sort((x, y) => y - x);
  const suits = cards.map(suitOf);
  const flush = suits[0] === suits[1] && suits[1] === suits[2] && suits[2] === suits[3] && suits[3] === suits[4];

  const distinct = [...new Set(values)];
  let straight = false;
  if (distinct.length === 5) {
    if (distinct[0] - distinct[4] === 4) straight = true;
    // Wheel: A-2-3-4-5, ace plays low and the straight is five-high.
    else if (distinct[0] === 14 && distinct[1] === 5 && distinct[4] === 2) straight = true;
  }

  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
  const grouped = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const pattern = grouped.map(g => g[1]);
  const ordered = grouped.map(g => g[0]);
  const pad = arr => { const out = arr.slice(0, 5); while (out.length < 5) out.push(0); return out; };

  let category, kickers;
  if (straight && flush) { category = 8; kickers = [distinct[0] === 14 && distinct[1] === 5 ? 5 : values[0]]; }
  else if (pattern[0] === 4) { category = 7; kickers = ordered; }
  else if (pattern[0] === 3 && pattern[1] === 2) { category = 6; kickers = ordered; }
  else if (flush) { category = 5; kickers = values; }
  else if (straight) { category = 4; kickers = [distinct[0] === 14 && distinct[1] === 5 ? 5 : values[0]]; }
  else if (pattern[0] === 3) { category = 3; kickers = ordered; }
  else if (pattern[0] === 2 && pattern[1] === 2) { category = 2; kickers = ordered; }
  else if (pattern[0] === 2) { category = 1; kickers = ordered; }
  else { category = 0; kickers = values; }

  const k = pad(kickers);
  return category * 1e10 + k[0] * 1e8 + k[1] * 1e6 + k[2] * 1e4 + k[3] * 1e2 + k[4];
}

const pad = arr => { const out = arr.slice(0, 5); while (out.length < 5) out.push(0); return out; };

export function scoreBestNaive(cards) {
  if (cards.length === 5) return score5(cards);
  if (cards.length === 6) {
    let best = -1;
    for (let skip = 0; skip < 6; skip++) best = Math.max(best, score5(cards.filter((_, i) => i !== skip)));
    return best;
  }
  if (cards.length === 7) {
    let best = -1;
    for (const combo of COMBOS_21) best = Math.max(best, score5([cards[combo[0]], cards[combo[1]], cards[combo[2]], cards[combo[3]], cards[combo[4]]]));
    return best;
  }
  throw new Error(`不支持 ${cards.length} 张牌的牌力比较。`);
}

// ---------------------------------------------------------------- runtime path

const CARD_VALUE = {};
const CARD_SUIT = {};
for (const rank of '23456789TJQKA') {
  for (const [index, suit] of [...'shdc'].entries()) {
    CARD_VALUE[`${rank}${suit}`] = RANK_VALUE[rank];
    CARD_SUIT[`${rank}${suit}`] = index;
  }
}

const rankCount = new Int8Array(15);
const suitCount = new Int8Array(4);
const suitMask = new Int32Array(4);

// Highest card of the best 5-card straight in the mask, 0 if none. Ace also plays low.
function straightHigh(mask) {
  if (mask & (1 << 14)) mask |= 1 << 1;
  for (let high = 14; high >= 5; high--) {
    const need = 0b11111 << (high - 4);
    if ((mask & need) === need) return high;
  }
  return 0;
}

function packTop(mask, count) {
  const out = [];
  for (let v = 14; v >= 2 && out.length < count; v--) if (mask & (1 << v)) out.push(v);
  while (out.length < count) out.push(0);
  return out;
}

export function scoreBest(cards) {
  if (cards.length === 5) return score5(cards);
  if (cards.length === 7) return score7(cards);
  return scoreBestNaive(cards);
}

function score7(cards) {
  rankCount.fill(0); suitCount.fill(0); suitMask.fill(0);
  let mask = 0, flushSuit = -1;
  for (let i = 0; i < 7; i++) {
    const c = cards[i];
    const v = CARD_VALUE[c], s = CARD_SUIT[c];
    rankCount[v]++;
    suitCount[s]++; suitMask[s] |= 1 << v;
    mask |= 1 << v;
  }
  for (let s = 0; s < 4; s++) {
    if (suitCount[s] >= 5) {
      const sf = straightHigh(suitMask[s]);
      if (sf) return 8e10 + sf * 1e8;
      flushSuit = s;
    }
  }

  let quad = 0, trip = 0, trip2 = 0, pair = 0, pair2 = 0, singles = 0;
  for (let v = 14; v >= 2; v--) {
    const n = rankCount[v];
    if (n === 4) quad = quad || v;
    else if (n === 3) { if (!trip) trip = v; else if (!trip2) trip2 = v; }
    else if (n === 2) { if (!pair) pair = v; else if (!pair2) pair2 = v; }
    else if (n === 1) singles |= 1 << v;
  }

  if (quad) {
    const kicker = topRankExcluding(mask, [quad]);
    return 7e10 + quad * 1e8 + kicker * 1e6;
  }
  if (trip && (pair || trip2)) {
    const second = Math.max(pair, trip2);
    return 6e10 + trip * 1e8 + second * 1e6;
  }
  if (flushSuit >= 0) {
    const [a, b, c, d, e] = packTop(suitMask[flushSuit], 5);
    return 5e10 + a * 1e8 + b * 1e6 + c * 1e4 + d * 1e2 + e;
  }
  const straight = straightHigh(mask);
  if (straight) return 4e10 + straight * 1e8;
  if (trip) {
    const [a, b] = packTop(singles, 2);
    return 3e10 + trip * 1e8 + a * 1e6 + b * 1e4;
  }
  if (pair && pair2) {
    const kicker = topRankExcluding(mask, [pair, pair2]);
    return 2e10 + pair * 1e8 + pair2 * 1e6 + kicker * 1e4;
  }
  if (pair) {
    const [a, b, c] = packTop(singles, 3);
    return 1e10 + pair * 1e8 + a * 1e6 + b * 1e4 + c * 1e2;
  }
  const [a, b, c, d, e] = packTop(mask, 5);
  return a * 1e8 + b * 1e6 + c * 1e4 + d * 1e2 + e;
}

function topRankExcluding(mask, excluded) {
  for (let v = 14; v >= 2; v--) if ((mask & (1 << v)) && !excluded.includes(v)) return v;
  return 0;
}

// The exact five cards that make the best hand (7-card path), for the interface.
export function bestFive(cards) {
  if (cards.length !== 7) return cards.slice();
  let best = null, bestScore = -1;
  for (const combo of COMBOS_21) {
    const five = combo.map(i => cards[i]);
    const score = score5(five);
    if (score > bestScore) { bestScore = score; best = five; }
  }
  return best;
}

export function categoryOf(score) {
  return CATEGORY_NAMES[Math.floor(score / 1e10)];
}

// +1 hero wins, -1 villain wins, 0 split.
export function compareHands(heroCards, villainCards) {
  return compareScores(scoreBest(heroCards), scoreBest(villainCards));
}

export { pad as padKickers };
