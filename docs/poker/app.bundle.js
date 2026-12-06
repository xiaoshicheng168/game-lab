/* Bundled for static hosting. Each source module keeps its own scope. */
const __m = Object.create(null);

// ---- js/cards.js ----
__m['js/cards.js'] = (() => {
  const __exports = {};
// Card model shared by the single-table play mode (H1).
// A card code is rank + suit, e.g. 'As', 'Td', '7c', '2h'. Ten is 'T'.
const RANKS = '23456789TJQKA';
const SUITS = 'shdc';
const RANK_VALUE = Object.fromEntries([...RANKS].map((r, i) => [r, i + 2])); // 2..14 (A = 14)
const SUIT_NAMES = { s: '黑桃', h: '红桃', d: '方块', c: '梅花' };
const SUIT_SYMBOLS = { s: '♠', h: '♥', d: '♦', c: '♣' };
const RANK_LABELS = { T: '10' };

const FULL_DECK = [...SUITS].flatMap(s => [...RANKS].map(r => `${r}${s}`));

const rankOf = code => code[0];
const suitOf = code => code[1];
const valueOf = code => RANK_VALUE[code[0]];
const isRed = code => code[1] === 'h' || code[1] === 'd';
const cardLabel = code => `${RANK_LABELS[code[0]] || code[0]}${SUIT_SYMBOLS[code[1]]}`;
const cardsLabel = cards => cards.map(cardLabel).join(' ');
const isCardCode = code => typeof code === 'string' && code.length === 2 && RANKS.includes(code[0]) && SUITS.includes(code[1]);

// Deterministic PRNG (mulberry32). Same seed always yields the same sequence, so a
// hand can be replayed and AI randomness is reproducible (H1 spec §4.3).
function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedFromText(text) {
  let h = 2166136261 >>> 0;
  for (const ch of String(text)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

function shuffle(cards, rng) {
  const out = cards.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function handNotation(hole) {
  const [a, b] = hole;
  if (valueOf(a) < valueOf(b)) return handNotation([b, a]);
  const r1 = rankOf(a), r2 = rankOf(b);
  if (r1 === r2) return `${r1}${r2}`;
  return `${r1}${r2}${suitOf(a) === suitOf(b) ? 's' : 'o'}`;
}

  __exports['RANKS'] = RANKS;
  __exports['SUITS'] = SUITS;
  __exports['RANK_VALUE'] = RANK_VALUE;
  __exports['SUIT_NAMES'] = SUIT_NAMES;
  __exports['SUIT_SYMBOLS'] = SUIT_SYMBOLS;
  __exports['RANK_LABELS'] = RANK_LABELS;
  __exports['FULL_DECK'] = FULL_DECK;
  __exports['rankOf'] = rankOf;
  __exports['suitOf'] = suitOf;
  __exports['valueOf'] = valueOf;
  __exports['isRed'] = isRed;
  __exports['cardLabel'] = cardLabel;
  __exports['cardsLabel'] = cardsLabel;
  __exports['isCardCode'] = isCardCode;
  __exports['makeRng'] = makeRng;
  __exports['seedFromText'] = seedFromText;
  __exports['shuffle'] = shuffle;
  __exports['handNotation'] = handNotation;
  return __exports;
})();

// ---- js/evaluator.js ----
__m['js/evaluator.js'] = (() => {
  const { RANK_VALUE: RANK_VALUE, valueOf: valueOf, suitOf: suitOf } = __m['js/cards.js'];
  const __exports = {};
// Hand evaluator. Two implementations:
//  - score5 / scoreBestNaive: straightforward, allocation-heavy reference used by tests.
//  - scoreBest: fast bitmask version used at runtime (equity sampling).
// The fast version is cross-checked against the naive one on random hands and on the
// H1 spec §5.2 test vectors.

const CATEGORY_NAMES = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺'];

const COMBOS_21 = (() => {
  const combos = [];
  for (let a = 0; a < 3; a++) for (let b = a + 1; b < 4; b++) for (let c = b + 1; c < 5; c++)
    for (let d = c + 1; d < 6; d++) for (let e = d + 1; e < 7; e++) combos.push([a, b, c, d, e]);
  return combos;
})();

function compareScores(a, b) {
  return a === b ? 0 : a > b ? 1 : -1;
}

// ---------------------------------------------------------------- reference path

function score5(cards) {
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

function scoreBestNaive(cards) {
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

// Pack kickers directly into score digits without allocating per evaluated hand.
function packTop(mask, count, weight = 1e8) {
  let packed = 0, found = 0;
  for (let v = 14; v >= 2 && found < count; v--) if (mask & (1 << v)) {
    packed += v * weight; weight /= 100; found++;
  }
  return packed;
}

function scoreBest(cards) {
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
    const kicker = topRankExcluding(mask, quad);
    return 7e10 + quad * 1e8 + kicker * 1e6;
  }
  if (trip && (pair || trip2)) {
    const second = Math.max(pair, trip2);
    return 6e10 + trip * 1e8 + second * 1e6;
  }
  if (flushSuit >= 0) {
    return 5e10 + packTop(suitMask[flushSuit], 5);
  }
  const straight = straightHigh(mask);
  if (straight) return 4e10 + straight * 1e8;
  if (trip) {
    return 3e10 + trip * 1e8 + packTop(singles, 2, 1e6);
  }
  if (pair && pair2) {
    const kicker = topRankExcluding(mask, pair, pair2);
    return 2e10 + pair * 1e8 + pair2 * 1e6 + kicker * 1e4;
  }
  if (pair) {
    return 1e10 + pair * 1e8 + packTop(singles, 3, 1e6);
  }
  return packTop(mask, 5);
}

function topRankExcluding(mask, first, second = 0) {
  for (let v = 14; v >= 2; v--) if ((mask & (1 << v)) && v !== first && v !== second) return v;
  return 0;
}

// The exact five cards that make the best hand (7-card path), for the interface.
function bestFive(cards) {
  if (cards.length !== 7) return cards.slice();
  let best = null, bestScore = -1;
  for (const combo of COMBOS_21) {
    const five = combo.map(i => cards[i]);
    const score = score5(five);
    if (score > bestScore) { bestScore = score; best = five; }
  }
  return best;
}

function categoryOf(score) {
  return CATEGORY_NAMES[Math.floor(score / 1e10)];
}

// +1 hero wins, -1 villain wins, 0 split.
function compareHands(heroCards, villainCards) {
  return compareScores(scoreBest(heroCards), scoreBest(villainCards));
}


  __exports['CATEGORY_NAMES'] = CATEGORY_NAMES;
  __exports['compareScores'] = compareScores;
  __exports['score5'] = score5;
  __exports['scoreBestNaive'] = scoreBestNaive;
  __exports['scoreBest'] = scoreBest;
  __exports['bestFive'] = bestFive;
  __exports['categoryOf'] = categoryOf;
  __exports['compareHands'] = compareHands;
  __exports['padKickers'] = pad;
  return __exports;
})();

// ---- js/equity.js ----
__m['js/equity.js'] = (() => {
  const { FULL_DECK: FULL_DECK, RANKS: RANKS, SUITS: SUITS, valueOf: valueOf, suitOf: suitOf, RANK_VALUE: RANK_VALUE, makeRng: makeRng } = __m['js/cards.js'];
  const { scoreBest: scoreBest, compareScores: compareScores } = __m['js/evaluator.js'];
  const __exports = {};
// Equity estimation for the head-up play mode.
// Preflop / flop / turn: Monte Carlo over the opponent's range.
// River: exact enumeration (no sampling needed).

const rankIndex = r => RANKS.indexOf(r);

function pairCombos(rank) {
  const out = [];
  for (let i = 0; i < SUITS.length; i++) for (let j = i + 1; j < SUITS.length; j++) out.push([`${rank}${SUITS[i]}`, `${rank}${SUITS[j]}`]);
  return out;
}

function nonPairCombos(r1, r2, kind) {
  const out = [];
  if (kind !== 'o') for (const s of SUITS) out.push([`${r1}${s}`, `${r2}${s}`]);
  if (kind !== 's') for (const s1 of SUITS) for (const s2 of SUITS) if (s1 !== s2) out.push([`${r1}${s1}`, `${r2}${s2}`]);
  return out;
}

// Expands one range token: 'AA', 'AKs', 'AKo', 'AK', 'TT+', 'AJs+', 'K9o+'.
function expandToken(token) {
  const plus = token.endsWith('+');
  const base = plus ? token.slice(0, -1) : token;
  if (!/^[2-9TJQKA]{2}[so]?$/.test(base) || base.length < 2) throw new Error(`无法解析范围写法：${token}`);
  const r1 = base[0], r2 = base[1], kind = base[2] || '';
  if (r1 === r2) {
    const from = rankIndex(r1);
    const out = [];
    const ranks = plus ? [...RANKS].slice(from) : [r1];
    for (const rank of ranks) out.push(...pairCombos(rank));
    return out;
  }
  if (valueOf(`${r1}${r1}`) < valueOf(`${r2}${r2}`)) throw new Error(`范围写法需把大牌放前：${token}`);
  const out = [];
  if (plus) {
    const high = rankIndex(r1), low = rankIndex(r2);
    for (let i = low; i < high; i++) out.push(...nonPairCombos(r1, RANKS[i], kind));
  } else {
    out.push(...nonPairCombos(r1, r2, kind));
  }
  return out;
}

function expandRange(tokens) {
  const seen = new Set();
  const out = [];
  for (const token of tokens) for (const combo of expandToken(token)) {
    const key = [...combo].sort().join('');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(combo);
  }
  return out;
}

const comboKey = combo => [...combo].sort().join('');

function removeCombosWith(combos, dead) {
  const deadSet = new Set(dead.filter(Boolean));
  return combos.filter(combo => !deadSet.has(combo[0]) && !deadSet.has(combo[1]));
}

function poolWithout(base, removed) {
  const pool = base.slice();
  for (const card of removed) {
    const index = pool.indexOf(card);
    if (index < 0) continue;
    pool[index] = pool[pool.length - 1];
    pool.pop();
  }
  return pool;
}

// Returns { equity, wins, ties, losses, samples, method }.
function equityVsRange({ hole, board = [], range, iterations = 3000, rng = makeRng(1), exactRiver = true }) {
  const combos = Array.isArray(range) ? range : expandRange(range);
  const villains = removeCombosWith(combos, [...hole, ...board]);
  if (!villains.length) return { equity: null, wins: 0, ties: 0, losses: 0, samples: 0, method: 'empty-range', note: '对手范围内没有可用组合' };

  const dead = [...hole, ...board];
  const baseDeck = FULL_DECK.filter(c => !dead.includes(c));
  const needed = 5 - board.length;
  if (needed < 0) throw new Error('公共牌超过 5 张');

  if (needed === 0 && exactRiver) {
    const heroScore = scoreBest([...hole, ...board]);
    let wins = 0, ties = 0, losses = 0;
    for (const villain of villains) {
      const cmp = compareScores(heroScore, scoreBest([...villain, ...board]));
      if (cmp > 0) wins++; else if (cmp === 0) ties++; else losses++;
    }
    const samples = wins + ties + losses;
    return { equity: (wins + ties / 2) / samples, wins, ties, losses, samples, method: 'exact' };
  }

  // One scratch buffer per call: re-copying it per sample avoids thousands of small
  // allocations, which keeps sampling time flat and GC pauses out of the decision.
  const scratch = new Array(baseDeck.length);
  const baseLen = baseDeck.length;
  let wins = 0, ties = 0;
  for (let i = 0; i < iterations; i++) {
    const villain = villains[Math.floor(rng() * villains.length)];
    let len = baseLen;
    for (let c = 0; c < baseLen; c++) scratch[c] = baseDeck[c];
    for (const card of villain) {
      const index = scratch.lastIndexOf(card, len - 1);
      if (index < 0) continue;
      scratch[index] = scratch[len - 1]; scratch[len - 1] = card; len--;
    }
    for (let k = 0; k < needed; k++) {
      const j = k + Math.floor(rng() * (len - k));
      const tmp = scratch[k]; scratch[k] = scratch[j]; scratch[j] = tmp;
    }
    const runout = scratch.slice(0, needed);
    const heroScore = scoreBest([...hole, ...board, ...runout]);
    const villainScore = scoreBest([...villain, ...board, ...runout]);
    if (heroScore > villainScore) wins++; else if (heroScore === villainScore) ties++;
  }
  return { equity: (wins + ties / 2) / iterations, wins, ties, losses: iterations - wins - ties, samples: iterations, method: 'monte-carlo' };
}

// Small helper for teaching surfaces: equity of `hole` against one exact opponent hand.
function equityVsHand({ hole, villainHole, board = [], iterations = 3000, rng = makeRng(7) }) {
  const dead = [...hole, ...board];
  const baseDeck = FULL_DECK.filter(c => !dead.includes(c));
  const needed = 5 - board.length;
  if (needed === 0) {
    const cmp = compareScores(scoreBest([...hole, ...board]), scoreBest([...villainHole, ...board]));
    return { equity: cmp > 0 ? 1 : cmp === 0 ? 0.5 : 0, samples: 1, method: 'exact' };
  }
  const poolBase = poolWithout(baseDeck, villainHole);
  let wins = 0, ties = 0;
  for (let i = 0; i < iterations; i++) {
    const pool = poolBase.slice();
    for (let k = 0; k < needed; k++) {
      const j = k + Math.floor(rng() * (pool.length - k));
      const tmp = pool[k]; pool[k] = pool[j]; pool[j] = tmp;
    }
    const runout = pool.slice(0, needed);
    const cmp = compareScores(scoreBest([...hole, ...board, ...runout]), scoreBest([...villainHole, ...board, ...runout]));
    if (cmp > 0) wins++; else if (cmp === 0) ties++;
  }
  return { equity: (wins + ties / 2) / iterations, samples: iterations, method: 'monte-carlo' };
}

// Exact enumeration for any street. Preflop is 1,712,304 runouts, so this belongs in
// tests and one-off verification, not in the per-decision path.
function exactEquity({ hole, villainHole, board = [] }) {
  const dead = new Set([...hole, ...villainHole, ...board]);
  const deck = FULL_DECK.filter(c => !dead.has(c));
  const needed = 5 - board.length;
  const heroScoreBase = needed === 0 ? scoreBest([...hole, ...board]) : 0;
  const villainScoreBase = needed === 0 ? scoreBest([...villainHole, ...board]) : 0;
  if (needed === 0) {
    const cmp = compareScores(heroScoreBase, villainScoreBase);
    return { equity: cmp > 0 ? 1 : cmp === 0 ? 0.5 : 0, wins: cmp > 0 ? 1 : 0, ties: cmp === 0 ? 1 : 0, samples: 1, method: 'exact' };
  }
  let wins = 0, ties = 0, total = 0;
  const picked = new Array(needed);
  const walk = (start, depth) => {
    if (depth === needed) {
      const runout = [...board, ...picked];
      const cmp = compareScores(scoreBest([...hole, ...runout]), scoreBest([...villainHole, ...runout]));
      if (cmp > 0) wins++; else if (cmp === 0) ties++;
      total++;
      return;
    }
    for (let i = start; i <= deck.length - (needed - depth); i++) {
      picked[depth] = deck[i];
      walk(i + 1, depth + 1);
    }
  };
  walk(0, 0);
  return { equity: (wins + ties / 2) / total, wins, ties, losses: total - wins - ties, samples: total, method: 'exact' };
}


  __exports['expandToken'] = expandToken;
  __exports['expandRange'] = expandRange;
  __exports['comboKey'] = comboKey;
  __exports['removeCombosWith'] = removeCombosWith;
  __exports['equityVsRange'] = equityVsRange;
  __exports['equityVsHand'] = equityVsHand;
  __exports['exactEquity'] = exactEquity;
  __exports['RANK_VALUE'] = RANK_VALUE;
  __exports['suitOf'] = suitOf;
  return __exports;
})();

// ---- js/ai.js ----
__m['js/ai.js'] = (() => {
  const { handNotation: handNotation, makeRng: makeRng, seedFromText: seedFromText } = __m['js/cards.js'];
  const { expandRange: expandRange, equityVsRange: equityVsRange } = __m['js/equity.js'];
  const __exports = {};
// Head-up AI for the H1 play mode. Heuristic + live equity, explicitly NOT GTO.
// Every range and threshold below is taken verbatim from the H1 task book (§4).

// §4.1 AI opening range on the button (small blind).
const SB_OPEN = [
  '22+', 'A2s+', 'A2o+',
  'K5s+', 'Q7s+', 'J8s+',
  'T8s', 'T9s', '97s', '98s', '86s', '87s', '75s', '76s', '65s', '54s',
  'K9o+', 'Q9o+', 'J9o+', 'T9o',
];
// §4.1 AI defending range in the big blind.
const BB_DEFEND = [
  '22+', 'A2s+', 'A2o+', 'K2s+', 'Q2s+', 'J2s+',
  'T7s+', '96s+', '85s+', '74s+', '63s+', '53s', '43s',
  'K8o+', 'Q9o+', 'J9o+', 'T9o', '98o', '87o',
];
// Top of each range used for 3-bet / 4-bet decisions (§4.1).
const SB_VALUE_3BET = ['77+', 'AJs+', 'AJo+', 'KQs'];
const BB_VALUE_3BET = ['TT+', 'AK', 'AQs'];
const CONTINUE_VS_3BET = ['99+', 'AK'];

// The range the AI puts the human on after the flop. The task book does not fix a
// single number here, so we reuse the human's own plausible opening/defending range.
// Documented as an approximation in RECEIPT.md.
const HERO_POSTFLOP_RANGE = [...SB_OPEN, ...BB_DEFEND];

const toKeys = tokens => new Set(expandRange(tokens).map(combo => [...combo].sort().join('')));
const keyOf = hole => [...hole].sort().join('');

const RANGE_KEYS = {
  open: toKeys(SB_OPEN),
  defend: toKeys(BB_DEFEND),
  openValue: toKeys(SB_VALUE_3BET),
  defendValue: toKeys(BB_VALUE_3BET),
  continueVs3bet: toKeys(CONTINUE_VS_3BET),
};

const HERO_RANGE_COMBOS = expandRange(HERO_POSTFLOP_RANGE);

const inRange = (keys, hole) => keys.has(keyOf(hole));
const pctInt = e => `${Math.round(e * 100)}%`;
const half = x => Math.max(0.5, Math.round(x * 2) / 2);
const clampTo = (x, max) => Math.min(half(x), max);

// §4.1 preflop. position is 'SB' (button) or 'BB'.
// raiseCount = number of raises already made this street by either player.
function preflopAction({ position, hole, currentBet, streetInvested, stackLeft, raiseCount, rng, canRaise = true, toCall = 0 }) {
  // An all-in opponent removes the option to raise; fall back to call / check / fold.
  const noRaise = decision => {
    if (canRaise || decision.action !== 'raise') return decision;
    if (toCall > 0) return { action: 'call', amount: null, reason: `${decision.reason}；对手已全下，只能跟注` };
    return { action: 'check', amount: null, reason: `${decision.reason}；无加注空间，过牌` };
  };
  if (!canRaise) { /* decided per branch below */ }
  const inOpen = inRange(RANGE_KEYS.open, hole);
  const inDefend = inRange(RANGE_KEYS.defend, hole);
  const hand = handNotation(hole);
  const maxRaiseTo = streetInvested + stackLeft;

  if (position === 'SB') {
    if (raiseCount === 0) {
      if (!inOpen) return { action: 'fold', amount: null, reason: `${hand} 不在按钮位开池范围里，弃牌` };
      return noRaise({ action: 'raise', amount: clampTo(2.5, maxRaiseTo), reason: `${hand} 在按钮位开池范围里，加注到 2.5 BB` });
    }
    // Facing a re-raise from the big blind.
    if (inRange(RANGE_KEYS.openValue, hole)) {
      return noRaise({ action: 'raise', amount: clampTo(9, maxRaiseTo), reason: `${hand} 属于开池范围最上面 20%，再加注到 9 BB` });
    }
    if (rng() < 0.5) return { action: 'call', amount: null, reason: `${hand} 不在再加注范围，按 50% 频率跟注` };
    return { action: 'fold', amount: null, reason: `${hand} 不在再加注范围，按 50% 频率弃牌` };
  }

  // Big blind.
  if (raiseCount === 0) {
    if (inRange(RANGE_KEYS.defendValue, hole)) return noRaise({ action: 'raise', amount: clampTo(4, maxRaiseTo), reason: `${hand} 属于防守范围前 10%，在小盲平跟后加注到 4 BB` });
    return { action: 'check', amount: null, reason: `${hand} 小盲只平跟，大盲过牌看翻牌` };
  }
  if (raiseCount === 1) {
    if (inRange(RANGE_KEYS.defendValue, hole)) return noRaise({ action: 'raise', amount: clampTo(8, maxRaiseTo), reason: `${hand} 属于防守范围前 10%，3bet 到 8 BB` });
    if (inDefend) return { action: 'call', amount: null, reason: `${hand} 在防守范围里，跟注` };
    return { action: 'fold', amount: null, reason: `${hand} 不在防守范围里，弃牌` };
  }
  if (inRange(RANGE_KEYS.continueVs3bet, hole)) return { action: 'call', amount: null, reason: `${hand} 是 99+ 或 AK，面对 3bet 继续跟注` };
  return { action: 'fold', amount: null, reason: `${hand} 面对 3bet 只有 99+ 与 AK 继续，弃牌` };
}

// §4.2 postflop, driven by equity `e` against the human's range.
function postflopAction({ street, pot, toCall, currentBet, streetInvested, stackLeft, equity, rng, canBet = true, canRaise = null }) {
  const e = equity;
  const maxRaiseTo = streetInvested + stackLeft;
  const betTo = fraction => {
    const target = streetInvested + half(pot * fraction);
    return Math.min(Math.max(target, streetInvested + 0.5), maxRaiseTo);
  };
  const required = toCall > 0 ? toCall / (pot + toCall) : 0;

  if (toCall === 0) {
    if (street === 'river') {
      if (e >= 0.75) { const amount = betTo(2 / 3); return { action: 'bet', amount, reason: `河牌胜率约 ${pctInt(e)}，下注 2/3 池` }; }
      if (e >= 0.55) { const amount = betTo(1 / 2); return { action: 'bet', amount, reason: `河牌胜率约 ${pctInt(e)}，下注 1/2 池` }; }
      if (e < 0.35 && rng() < 0.10) { const amount = betTo(1 / 2); return { action: 'bet', amount, reason: `这是诈唬：河牌胜率约 ${pctInt(e)}，按 10% 频率下注 1/2 池` }; }
      return { action: 'check', amount: null, reason: `河牌胜率约 ${pctInt(e)}，过牌` };
    }
    if (e >= 0.75) {
      if (rng() < 0.30) return { action: 'check', amount: null, reason: `胜率约 ${pctInt(e)}，慢打过牌（30%）` };
      const amount = betTo(2 / 3);
      return { action: 'bet', amount, reason: `胜率约 ${pctInt(e)}，${street === 'flop' ? '翻牌圈' : '转牌圈'}下注 2/3 池` };
    }
    if (e >= 0.55) { const amount = betTo(1 / 2); return { action: 'bet', amount, reason: `胜率约 ${pctInt(e)}，下注 1/2 池` }; }
    if (e >= 0.45) return { action: 'check', amount: null, reason: `胜率约 ${pctInt(e)}，过牌` };
    if (rng() < 0.15) { const amount = betTo(1 / 2); return { action: 'bet', amount, reason: `这是诈唬：胜率约 ${pctInt(e)}，按 15% 频率下注 1/2 池` }; }
    return { action: 'check', amount: null, reason: `胜率约 ${pctInt(e)}，过牌` };
  }

  // Facing a bet.
  const allInTo = maxRaiseTo;
  const raiseAllowed = canRaise == null ? maxRaiseTo > currentBet && stackLeft > toCall : canRaise;
  if (e >= 0.85) {
    if (!raiseAllowed) return { action: 'call', amount: null, reason: `胜率约 ${pctInt(e)}，但已无加注空间，跟注` };
    const target = Math.min(Math.max(half(3 * currentBet), currentBet + 1), allInTo);
    return { action: 'raise', amount: target, reason: `胜率约 ${pctInt(e)}，加注到 ${target} BB（3 倍对手下注）` };
  }
  if (e >= required + 0.10) return { action: 'call', amount: null, reason: `胜率约 ${pctInt(e)}，高于跟注所需的 ${pctInt(required)}，跟注` };
  if (e >= required) {
    if (rng() < 0.8) return { action: 'call', amount: null, reason: `胜率约 ${pctInt(e)}，刚过跟注所需的 ${pctInt(required)}，80% 频率跟注` };
    return { action: 'fold', amount: null, reason: `胜率约 ${pctInt(e)}，只比跟注所需的 ${pctInt(required)} 略高，20% 频率弃牌` };
  }
  return { action: 'fold', amount: null, reason: `胜率约 ${pctInt(e)}，低于跟注所需的 ${pctInt(required)}，弃牌` };
}

// Sampling is deterministic per hand/street and never consumes action randomness.
function createEquityCache() {
  const cache = new Map();
  return function getEquity({ seed, handNo, hole, board, street, iterations = 3000, range = HERO_RANGE_COMBOS }) {
    const rangeIdentity = range.map(combo => [...combo].sort().join('')).sort().join(',');
    const context = JSON.stringify([seed, handNo, street, board]);
    const key = JSON.stringify([context, [...hole].sort(), rangeIdentity, iterations]);
    if (cache.has(key)) return cache.get(key);
    const result = equityVsRange({ hole, board, range, iterations, rng: makeRng(seedFromText(`${context}:equity`)) });
    cache.set(key, result);
    return result;
  };
}

  __exports['SB_OPEN'] = SB_OPEN;
  __exports['BB_DEFEND'] = BB_DEFEND;
  __exports['SB_VALUE_3BET'] = SB_VALUE_3BET;
  __exports['BB_VALUE_3BET'] = BB_VALUE_3BET;
  __exports['CONTINUE_VS_3BET'] = CONTINUE_VS_3BET;
  __exports['HERO_POSTFLOP_RANGE'] = HERO_POSTFLOP_RANGE;
  __exports['RANGE_KEYS'] = RANGE_KEYS;
  __exports['HERO_RANGE_COMBOS'] = HERO_RANGE_COMBOS;
  __exports['inRange'] = inRange;
  __exports['preflopAction'] = preflopAction;
  __exports['postflopAction'] = postflopAction;
  __exports['createEquityCache'] = createEquityCache;
  return __exports;
})();

// ---- js/questions.js ----
__m['js/questions.js'] = (() => {
  const __exports = {};
const BANK_VERSION = '1.1.0';
const TOPICS = { preflop: '翻前决策', position: '位置意识', odds: '底池赔率', handRanking: '规则与牌型' };
const POSITIONS = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const POSITION_NAMES = { UTG: '枪口位', HJ: '劫位', CO: '关煞位', BTN: '按钮位', SB: '小盲位', BB: '大盲位' };
const SOURCES = [
  { title: 'PokerStars Learn · 德州扑克规则', url: 'https://www.pokerstars.com/poker/learn/lesson/texas-holdem-rules/' },
  { title: 'PokerStars Learn · 位置', url: 'https://www.pokerstars.com/poker/learn/lesson/position/' },
  { title: 'PokerStars Learn · 底池赔率', url: 'https://www.pokerstars.com/poker/learn/lesson/pot-odds/' },
  { title: 'PokerStars · 牌型与同型比较', url: 'https://www.pokerstars.com/poker/games/rules/hand-rankings/' },
  { title: 'PokerStars · 德州扑克下注流程与行动', url: 'https://www.pokerstars.com/poker/games/texas-holdem/' },
];

const numeric = (label, answer, unit = 'BB', explanation = '') => ({ type: 'number', label, answer, unit, tolerance: unit === '%' ? 0.15 : 0.001, explanation });
const choice = (label, options, answer, explanation) => ({ type: 'choice', label, options, answer, explanation });
const strategy = (actions, explanation, sizing = null, uncertain = false) => ({ actions, explanation, sizing, uncertain });

function openingSeats(hero) {
  return POSITIONS.map((position, i) => ({
    position,
    stack: position === 'SB' ? 99.5 : position === 'BB' ? 99 : 100,
    committed: position === 'SB' ? 0.5 : position === 'BB' ? 1 : 0,
    status: i < POSITIONS.indexOf(hero) ? 'folded' : 'waiting',
    label: i < POSITIONS.indexOf(hero) ? '已弃牌' : position === 'SB' ? '小盲 0.5' : position === 'BB' ? '大盲 1' : '等待行动',
  }));
}
function seatsWith(hero, changes) {
  return openingSeats(hero).map(s => ({ ...s, ...(changes[s.position] || {}) }));
}
function make(data) {
  const heroCommitted = data.hero === 'SB' ? 0.5 : data.hero === 'BB' ? 1 : 0;
  const q = {
    stage: 'preflop', board: [], pot: 1.5, currentBet: 1, heroCommitted,
    stack: 100 - heroCommitted, minRaiseTo: 2, raiseAllowed: true,
    assumption: '六人无限注德州扑克；盲注 0.5 / 1 BB，无前注、无抽水。筹码为虚拟筹码。',
    history: POSITIONS.slice(0, POSITIONS.indexOf(data.hero)).map(p => `${p} 弃牌`),
    seats: openingSeats(data.hero), ...data,
  };
  q.toCall = q.currentBet - q.heroCommitted;
  q.maxRaiseTo = q.heroCommitted + q.stack;
  q.id = `${q.family}-${q.variant ? 'v' : 'b'}`;
  q.pairId = `${q.family}-${q.variant ? 'b' : 'v'}`;
  q.seats = q.seats.map(s => s.position === q.hero ? { ...s, stack: q.stack, committed: q.heroCommitted, status: 'hero', label: '轮到你行动' } : s);
  return q;
}

const pf1 = {
  family: 'PF01', topic: 'preflop', hero: 'UTG', focus: '起手牌选择',
  objective: numeric('当前合法的最小加注总额是多少？', 2, 'BB', '大盲为 1 BB，尚无人加注；完整加注至少增加 1 BB，因此最小加注到 2 BB。'),
};
const pf2 = {
  family: 'PF02', topic: 'preflop', hero: 'BB', hole: ['Js', '6d'], focus: '免费过牌与跟注成本',
  // H1-4：补上起始筹码口径，桌面上的 99 BB 才能被反推为「100 减去已投入的 1 BB」。
};
const pf3 = {
  family: 'PF03', topic: 'preflop', hero: 'BTN', hole: ['Ah', 'Jc'], focus: '面对再加注',
  pot: 13.5, currentBet: 10, heroCommitted: 2.5, stack: 97.5, minRaiseTo: 17.5,
  history: ['UTG、HJ、CO 弃牌', '你在 BTN 加注到 2.5 BB', 'SB 再加注到 10 BB', 'BB 弃牌'],
  seats: seatsWith('BTN', { SB: { stack: 90, committed: 10, label: '再加注 10', status: 'active' }, BB: { label: '已弃牌', status: 'folded' } }),
  objective: numeric('面对再加注，你还需补多少筹码才能跟注？', 7.5, 'BB', '已投入的 2.5 BB 计入跟注总额，所以本次需补 10 − 2.5 = 7.5 BB。'),
};
const po1 = { family: 'PO01', topic: 'position', hole: ['Ks', 'Ts'], focus: '绝对位置与相对位置' };
const po2 = { family: 'PO02', topic: 'position', hole: ['Qd', 'Jd'], focus: '身后还有谁' };
const po3 = { family: 'PO03', topic: 'position', hole: ['As', '7s'], focus: '翻前与翻后的顺序' };

function odds(data) {
  const { beforePot, bet, equity } = data;
  return make({
    topic: 'odds', hero: 'BTN', stage: 'river', heroCommitted: 0, stack: 90,
    pot: beforePot + bet, currentBet: bet, minRaiseTo: bet * 2, raiseAllowed: false,
    focus: '跟注价格与权益',
    assumption: '单挑、对手已全下，跟注后直接发完牌并摊牌；无抽水、无平局，不考虑未来下注。给定权益是练习假设，不是软件算牌结果。',
    history: [`本轮下注前底池 ${beforePot} BB`, `BB 将剩余 ${bet} BB 全下`, '轮到 BTN（你）决策'],
    seats: POSITIONS.map(position => ({ position, stack: position === 'BB' ? 0 : 90, committed: position === 'BB' ? bet : 0, status: position === 'BB' ? 'allin' : 'folded', label: position === 'BB' ? `全下 ${bet}` : '已弃牌' })),
    objective: numeric('跟注至少需要多少权益才能盈亏平衡？', bet / (beforePot + 2 * bet) * 100, '%', `跟注成本 ÷ 跟注后的总底池 = ${bet} ÷ (${beforePot + bet} + ${bet})。桌面底池已包含对手下注，不要重复加一次。`),
    objectiveActions: equity == null ? null : [equity > bet / (beforePot + 2 * bet) ? 'call' : 'fold'],
    ...data,
  });
}

// P1 is a knowledge exercise. All legal actions are accepted as aligned;
// the unique choice answer checks the rule, without inventing a strategy verdict.
function rules(data) {
  const stage = data.stage || 'river';
  const street = { flop: '翻牌', turn: '转牌', river: '河牌' }[stage];
  const q = make({
    topic: 'handRanking', hero: 'BTN', stage, pot: 4.5, currentBet: 0,
    heroCommitted: 0, stack: 98, minRaiseTo: 1, raiseAllowed: true,
    assumption: '六人无限注德州扑克；盲注 0.5 / 1 BB，无前注、无抽水，全部为虚拟筹码。本题只考规则，动作区任选合法动作。比较题里的甲、乙、丙是独立的五张牌示例，不是同桌对手的暗牌；花色不分大小。',
    history: ['UTG、HJ、CO 弃牌', 'BTN 加注到 2 BB；SB 弃牌，BB 跟注', ...(stage === 'turn' || stage === 'river' ? ['翻牌双方过牌'] : []), ...(stage === 'river' ? ['转牌双方过牌'] : []), `${street} BB 过牌`],
    seats: seatsWith('BTN', { SB: { status: 'folded', committed: 0, label: '已弃牌' }, BB: { status: 'active', stack: 98, committed: 0, label: '过牌' } }),
    ...data,
  });
  // These added scenarios all have chips and an open right to bet/raise.
  const actions = q.currentBet === 0 ? ['check', 'bet', 'fold'] : q.toCall === 0 ? ['check', 'raise', 'fold'] : ['call', 'raise', 'fold'];
  q.strategy = strategy(actions, `${q.objective.explanation} 本题不比较行动收益；任一合法动作都记为与参考一致，知识题按唯一答案判定。`);
  return q;
}

const rulesPreflop = {
  hero: 'UTG', stage: 'preflop', board: [], pot: 1.5, currentBet: 1,
  heroCommitted: 0, stack: 100, minRaiseTo: 2,
  history: ['SB 先贴小盲 0.5 BB', 'BB 先贴大盲 1 BB', '发完手牌，轮到 UTG 首先行动'],
  seats: openingSeats('UTG'),
};
const rulesBigBlind = {
  hero: 'BB', stage: 'preflop', board: [], heroCommitted: 1, stack: 99,
  hole: ['Js', '6d'], focus: '盲注也是本轮投入',
};

const QUESTIONS = [
  make({ ...pf1, variant: false, title: '第一枪，如何入池？', hero: 'UTG', hole: ['As', 'Qs'],
    prompt: '你在枪口位，第一个行动。100 BB 深度，持 A♠ Q♠。选择行动，并说明你为什么愿意或不愿意入池。',
    change: '基础：同花大牌，前位先行动。',
    strategy: strategy(['raise'], 'AQs 具有较强牌力和同花潜力。本题参考主动加注入池，控制开池尺寸，并为身后再加注预留计划。', [2, 3]),
  }),
  make({ ...pf1, variant: true, title: '同一位置，换一手牌', hero: 'UTG', hole: ['7s', '2d'],
    prompt: '位置、筹码和盲注不变，只把手牌换成 7♠ 2♦。你仍是第一个行动。现在怎么选？',
    change: '变化：AQs → 72o；位置和筹码不变。',
    strategy: strategy(['fold'], '72o 缺少高牌、连张与同花潜力，前位身后还有五人。本题参考弃牌，避免为弱牌支付入池成本。'),
  }),
  make({ ...pf2,
  assumption: '六人无限注德州扑克；每人起始 100 BB；盲注 0.5 / 1 BB，无前注、无抽水。桌面座位上的数字是「剩余筹码」，已扣除本人投入底池的部分。筹码为虚拟筹码。',
    variant: false, title: '大盲位的免费机会', pot: 2.5,
    prompt: '前面弃到 BTN，BTN 跟入 1 BB，SB 弃牌。你在 BB 持 J♠ 6♦，无人加注。',
    change: '基础：BTN 仅跟入，大盲无需补筹码。',
    history: ['UTG、HJ、CO 弃牌', 'BTN 跟入 1 BB', 'SB 弃牌'],
    seats: seatsWith('BB', { BTN: { stack: 99, committed: 1, label: '跟入 1', status: 'active' } }),
    objective: numeric('继续这手牌，最少还需投入多少筹码？', 0, 'BB', '你已经支付 1 BB，与当前最高投入相同，可以免费过牌。'),
    strategy: strategy(['check'], '可免费进入翻牌时，J6o 通常不必弃牌，也不需要把底池放大。过牌保留筹码与后续选择。'),
  }),
  make({ ...pf2, variant: true, title: '免费机会消失了', pot: 4.5, currentBet: 3, minRaiseTo: 5,
    prompt: '同样是 J♠ 6♦，但这次 BTN 加注到 3 BB，SB 弃牌。你在大盲位。',
    change: '变化：BTN 从跟入 1 BB 改为加注到 3 BB。',
    history: ['UTG、HJ、CO 弃牌', 'BTN 加注到 3 BB', 'SB 弃牌'],
    seats: seatsWith('BB', { BTN: { stack: 97, committed: 3, label: '加注 3', status: 'active' } }),
    objective: numeric('现在跟注需要补多少筹码？', 2, 'BB', '3 − 已投入的 1 = 2 BB；面对未匹配的下注不能过牌。'),
    strategy: strategy(['fold'], '面对 3 BB 开池，J6o 在不利位置下可玩性较弱。本题参考弃牌；真实防守范围还会随对手开池范围和抽水变化。'),
  }),
  make({ ...pf3, variant: false, title: 'AJo 遇到紧手再加注',
    prompt: '你在按钮位以 A♥ J♣ 开池，SB 再加注到 10 BB。题设给定：SB 的再加注范围偏紧，以 QQ+、AK 为主。',
    change: '基础：给定对手较紧的范围。',
    strategy: strategy(['fold'], 'AJo 容易被这个偏紧范围支配。本题参考弃牌；“有一张 A”本身不足以支持继续投入。'),
  }),
  make({ ...pf3, variant: true, title: '去掉读牌，结论还成立吗？',
    prompt: '同样的 A♥ J♣、位置与下注尺寸。这次没有 SB 的历史样本，也不知道其再加注范围。写下你的选择与最想补充的信息。',
    change: '变化：撤去“对手范围偏紧”这一信息。',
    strategy: strategy(['fold', 'call', 'raise'], '仅凭一次再加注无法确定对手范围。可以选择保守弃牌，但不能把弃牌或继续宣布为唯一最优。应补充对手频率、范围与翻后倾向。', null, true),
  }),
  make({ ...po1, variant: false, hero: 'BTN', title: '按钮位，信息的优势',
    prompt: '前面全部弃牌，你在 BTN 持 K♠ T♠，SB 与 BB 尚未行动。考虑盲位跟注后的位置。',
    change: '基础：BTN 首先入池。',
    objective: choice('若只有盲位跟注，翻后你处于什么位置？', [{ value: 'ip', label: '有利位置 · 后行动' }, { value: 'oop', label: '不利位置 · 先行动' }, { value: 'unknown', label: '无法判断' }], 'ip', '按钮位在翻后相对所有仍在局中的玩家最后行动。'),
    strategy: strategy(['raise'], 'KTs 在按钮位具备可玩性，且翻后拥有信息优势。本题参考小尺寸开池。', [2, 2.5]),
  }),
  make({ ...po1, variant: true, hero: 'SB', title: '同样的牌，小盲位的代价',
    prompt: '前面全部弃牌，你在 SB 持 K♠ T♠，只剩 BB。手牌不变，但翻后行动顺序改变了。',
    change: '变化：BTN → SB。',
    objective: choice('若 BB 跟注，翻后你处于什么位置？', [{ value: 'ip', label: '有利位置 · 后行动' }, { value: 'oop', label: '不利位置 · 先行动' }, { value: 'unknown', label: '无法判断' }], 'oop', '小盲在翻后先于大盲行动；翻前接近最后行动不代表翻后有位置。'),
    strategy: strategy(['raise'], '本题采用简化的加注或弃牌框架，参考加注到 3–4 BB。小盲跟入也存在于一些完整策略中，所以偏离参考不等于规则错误。', [3, 4]),
  }),
  make({ ...po2, variant: false, hero: 'CO', title: '关煞位身后的那个人',
    prompt: 'UTG、HJ 弃牌。你在 CO 持 Q♦ J♦，准备决定是否入池。',
    change: '基础：CO 行动，BTN 尚未表态。',
    objective: choice('谁尚未行动，且跟入后翻后会对你有位置？', [{ value: 'BTN', label: 'BTN · 按钮位' }, { value: 'SB', label: 'SB · 小盲位' }, { value: 'BB', label: 'BB · 大盲位' }], 'BTN', 'CO 虽是后位，BTN 仍可跟注或再加注，并在翻后比 CO 更晚行动。'),
    strategy: strategy(['raise'], 'QJs 适合作为后位开池候选。本题参考加注，同时注意按钮位尚未表态。', [2, 3]),
  }),
  make({ ...po2, variant: true, hero: 'BTN', title: '再向后移动一个座位',
    prompt: '前面全部弃牌。你在 BTN 持 Q♦ J♦，只有两个盲位还没行动。',
    change: '变化：CO → BTN。',
    objective: choice('谁尚未行动，且跟入后翻后会对你有位置？', [{ value: 'none', label: '没有人' }, { value: 'SB', label: 'SB · 小盲位' }, { value: 'BB', label: 'BB · 大盲位' }], 'none', '按钮位在翻后最后行动，两个盲位都无法在翻后对按钮位拥有位置。'),
    strategy: strategy(['raise'], 'QJs 在按钮位可以主动开池；更好的位置有助于后续决策，但并不保证赢下底池。', [2, 2.5]),
  }),
  make({ ...po3, variant: false, hero: 'BB', title: '翻前最后，翻后也最后？', pot: 4, currentBet: 2.5, minRaiseTo: 4,
    prompt: 'BTN 加注到 2.5 BB，SB 弃牌。你在 BB 持 A♠ 7♠。如果你跟注，将与 BTN 单挑。',
    change: '基础：大盲面对按钮位开池。',
    history: ['UTG、HJ、CO 弃牌', 'BTN 加注到 2.5 BB', 'SB 弃牌'],
    seats: seatsWith('BB', { BTN: { stack: 97.5, committed: 2.5, label: '加注 2.5', status: 'active' } }),
    objective: choice('如果你跟注，翻牌圈谁先行动？', [{ value: 'BB', label: 'BB · 你' }, { value: 'BTN', label: 'BTN · 对手' }, { value: 'depends', label: '由翻牌决定' }], 'BB', '翻后从按钮左侧仍在局中的玩家开始，BB 先于 BTN 行动，和翻牌牌面无关。'),
    strategy: strategy(['call', 'raise'], '面对按钮位开池，A7s 可考虑跟注防守；一些范围也会将它用于再加注。参考允许两种动作，加注参考 9–11 BB。', [9, 11]),
  }),
  make({ ...po3, variant: true, hero: 'BTN', title: '翻牌之后，位置兑现', stage: 'flop', board: ['Kh', '8d', '2c'], pot: 5.5, currentBet: 0, heroCommitted: 0, stack: 97.5, minRaiseTo: 1,
    prompt: '你在 BTN 用 A♠ 7♠ 开池到 2.5 BB，BB 跟注。翻牌 K♥ 8♦ 2♣，BB 已过牌，轮到你。',
    change: '变化：你坐在 BTN，观察到 BB 的翻牌行动。',
    history: ['UTG、HJ、CO 弃牌', '你在 BTN 加注到 2.5 BB', 'SB 弃牌，BB 跟注', '翻牌后 BB 过牌'],
    seats: seatsWith('BTN', { SB: { status: 'folded', committed: 0, label: '已弃牌' }, BB: { status: 'active', stack: 97.5, committed: 0, label: '过牌' } }),
    objective: choice('这一手的翻牌圈，谁最先行动？', [{ value: 'BB', label: 'BB · 对手' }, { value: 'BTN', label: 'BTN · 你' }, { value: 'depends', label: '由手牌决定' }], 'BB', 'BB 先行动并过牌，因此 BTN 可以利用这条信息再决定过牌或下注。'),
    strategy: strategy(['check', 'bet'], '在这个简化牌面，保留摊牌价值的过牌和部分小额持续下注都有策略依据。参考接受过牌或 1.5–2 BB 下注，不声称具体混合频率。', [1.5, 2]),
  }),
  odds({ family: 'OD01', variant: false, title: '半池下注的价格', hole: ['As', 'Qd'], board: ['Ah', '9c', '7d', '4s', '2h'], beforePot: 20, bet: 10, equity: 0.30,
    prompt: '河牌，下注前底池 20 BB，对手全下 10 BB。题设固定你的权益为 30%。先算门槛，再做决定。',
    change: '基础：半池全下，给定权益 30%。',
    strategy: strategy(['call'], '在题设的固定权益和无后续下注模型下，跟注 EV = 30% × 40 − 10 = +2 BB。实际牌局仍需自己估计对手范围。'),
  }),
  odds({ family: 'OD01', variant: true, title: '价格变了，决定呢？', hole: ['As', 'Qd'], board: ['Ah', '9c', '7d', '4s', '2h'], beforePot: 20, bet: 20, equity: 0.30,
    prompt: '同样的手牌、牌面和 30% 给定权益，对手改为全下 20 BB。下注前底池仍为 20 BB。',
    change: '变化：对手全下从 10 BB 增至 20 BB。',
    strategy: strategy(['fold'], '门槛升至约 33.3%。固定 30% 权益下，跟注 EV = 30% × 60 − 20 = −2 BB，模型内参考弃牌。'),
  }),
  odds({ family: 'OD02', variant: false, title: '只剩一张牌的听花', stage: 'turn', hole: ['Ah', 'Qh'], board: ['Kh', '7h', '2c', '9d'], beforePot: 20, bet: 10, equity: 9 / 46,
    prompt: '转牌面对全下 10 BB，下注前底池 20 BB。假设 46 张未知牌中恰好 9 张红桃能让你获胜，其余都输；只剩一张河牌。',
    change: '基础：9 个干净补牌，仅看一张河牌。',
    strategy: strategy(['fold'], '按题设，权益 = 9 / 46 ≈ 19.6%，低于 25% 门槛。对手已全下，没有未来下注可提供隐含赔率。不要把看两张牌的概率用于这里。'),
  }),
  odds({ family: 'OD02', variant: true, title: '听牌也要看价格', stage: 'turn', hole: ['Ah', 'Qh'], board: ['Kh', '7h', '2c', '9d'], beforePot: 20, bet: 5, equity: 9 / 46,
    prompt: '同样的转牌听花和 9 / 46 权益假设。下注前底池仍为 20 BB，但对手只剩 5 BB 并全下。',
    change: '变化：全下金额从 10 BB 降至 5 BB。',
    strategy: strategy(['call'], '门槛降到约 16.7%，低于题设的约 19.6% 权益。固定模型内跟注具有正期望；听牌不是一律跟注或一律弃牌。'),
  }),
  odds({ family: 'OD03', variant: false, title: '抓诈唬的最低门槛', hole: ['Qs', 'Qc'], board: ['As', '9d', '7c', '4h', '2d'], beforePot: 30, bet: 15, equity: 0.20,
    prompt: '河牌你持 QQ，下注前底池 30 BB，对手全下 15 BB。题设假定对其范围的权益恰为 20%。',
    change: '基础：给定 20% 权益。',
    strategy: strategy(['fold'], '需要 25% 权益，而题设只有 20%。模型内跟注 EV = 20% × 60 − 15 = −3 BB，参考弃牌。'),
  }),
  odds({ family: 'OD03', variant: true, title: '算得出价格，猜不出范围', hole: ['Qs', 'Qc'], board: ['As', '9d', '7c', '4h', '2d'], beforePot: 30, bet: 15, equity: null,
    prompt: '同样的 QQ、河牌牌面和下注。这次没有权益估计，也没有对手的诈唬频率。算出门槛后，记录你的选择和缺失的信息。',
    change: '变化：撤去权益估计，保留全部公开信息。',
    strategy: strategy(['fold', 'call'], '25% 是价格门槛，不是这手牌的实际胜率。缺少对手范围时，无法仅凭底池赔率断言跟注或弃牌更好。你的判断应写明假设。', null, true),
  }),
  rules({ family: 'HR01', variant: false, title: '最大的牌型在公共牌上', focus: '皇家同花顺与十种牌型顺序',
    hole: ['7c', '2d'], board: ['As', 'Ks', 'Qs', 'Js', 'Ts'],
    prompt: '公共牌为 A♠ K♠ Q♠ J♠ 10♠，你的手牌为 7♣ 2♦。从七张中选五张，最强牌型是什么？它在十种牌型中排第几？',
    change: '基础：最强五张全部来自公共牌，可不使用手牌。',
    objective: choice('最强牌型及其排名是？', [
      { value: 'royal', label: '皇家同花顺；第一，最大牌型' },
      { value: 'flush', label: '同花；第五' },
      { value: 'straight', label: '顺子；第六' },
    ], 'royal', 'A♠ K♠ Q♠ J♠ 10♠ 是皇家同花顺，也是 A 顶同花顺。由大到小：皇家同花顺 > 同花顺（非皇家）> 四条 > 葫芦 > 同花 > 顺子 > 三条 > 两对 > 一对 > 高牌；可以使用 0、1 或 2 张手牌组成最强五张。'),
  }),
  rules({ family: 'HR01', variant: true, title: '差一张 A，还是皇家吗？', focus: '同花顺识别',
    hole: ['9s', '2d'], board: ['Ks', 'Qs', 'Js', 'Ts', '3c'],
    prompt: '你持 9♠ 2♦，公共牌 K♠ Q♠ J♠ 10♠ 3♣。选出最强五张和牌型。',
    change: '变化：用手牌 9♠ 接上公共牌，顶张从 A 变成 K。',
    objective: choice('最强五张与牌型是？', [
      { value: 'flush', label: 'K♠ Q♠ J♠ 10♠ 9♠ · 普通同花' },
      { value: 'royal', label: 'K♠ Q♠ J♠ 10♠ 9♠ · 皇家同花顺' },
      { value: 'straightFlush', label: 'K♠ Q♠ J♠ 10♠ 9♠ · K 顶同花顺' },
    ], 'straightFlush', '五张黑桃连续，构成 K 顶同花顺；皇家必须是同花色 A K Q J 10。这里只使用一张手牌 9♠，2♦ 不进入最强五张。'),
  }),
  rules({ family: 'HR02', variant: false, title: '四张 A，第五张选谁？', focus: '四条与七选五',
    hole: ['Ah', 'Ad'], board: ['Ac', 'As', 'Kh', '7d', '2c'],
    prompt: '你持 A♥ A♦，公共牌 A♣ A♠ K♥ 7♦ 2♣。从七张中选出最强五张，同时识别牌型。',
    change: '基础：四张相同点数，另取最高的一张踢脚牌。',
    objective: choice('最强组合是？', [
      { value: 'fourAcesSeven', label: 'A♥ A♦ A♣ A♠ 7♦ · 四条' },
      { value: 'fourAcesKing', label: 'A♥ A♦ A♣ A♠ K♥ · 四条' },
      { value: 'trips', label: 'A♥ A♦ A♣ K♥ 7♦ · 三条' },
    ], 'fourAcesKing', '四张 A 是四条；第五张应取剩余牌中最高的 K♥，不能保留更小的 7♦ 或 2♣。四条高于葫芦。'),
  }),
  rules({ family: 'HR02', variant: true, title: '大对子配小三条', focus: '葫芦识别与七选五',
    hole: ['Kh', 'Kd'], board: ['2c', '2s', '2h', '7d', '9c'],
    prompt: '你持 K♥ K♦，公共牌 2♣ 2♠ 2♥ 7♦ 9♣。最强五张是 K♥ K♦ 2♣ 2♠ 2♥，这是什么牌型？',
    change: '变化：四张相同点数变为三条 2 加一对 K。',
    objective: choice('最强五张的牌型是？', [
      { value: 'twoPair', label: '两对：K 和 2' },
      { value: 'trips', label: '只有三条 2' },
      { value: 'fullHouse', label: '葫芦：三条 2 + 一对 K' },
    ], 'fullHouse', '三张 2 与两张 K 组成葫芦，三条部分是 2，不是 K。7♦、9♣ 都不进入最强五张。'),
  }),
  rules({ family: 'HR03', variant: false, title: '七张中的五张红桃', focus: '同花与七选五',
    hole: ['Ah', 'Qh'], board: ['Kh', 'Jh', '9h', '2c', '3d'],
    prompt: '你持 A♥ Q♥，公共牌 K♥ J♥ 9♥ 2♣ 3♦。选出最强五张与牌型。',
    change: '基础：五张红桃，但点数并不连续。',
    objective: choice('最强组合是？', [
      { value: 'flush', label: 'A♥ K♥ Q♥ J♥ 9♥ · 同花' },
      { value: 'royal', label: 'A♥ K♥ Q♥ J♥ 9♥ · 皇家同花顺' },
      { value: 'highCard', label: 'A♥ K♥ Q♥ J♥ 3♦ · 高牌' },
    ], 'flush', '五张红桃构成同花；缺少 10，不能组成顺子或皇家同花顺。最强五张为 A♥ K♥ Q♥ J♥ 9♥，使用两张手牌。'),
  }),
  rules({ family: 'HR03', variant: true, title: '连起来了，却不同花', focus: '顺子与七选五',
    hole: ['Ah', 'Qd'], board: ['Kh', 'Jh', 'Th', '2c', '3d'],
    prompt: '手牌改为 A♥ Q♦，公共牌改为 K♥ J♥ 10♥ 2♣ 3♦。选出最强五张与牌型。',
    change: '变化：Q♥ → Q♦，公共牌 9♥ → 10♥。',
    objective: choice('最强组合是？', [
      { value: 'royal', label: 'A♥ K♥ Q♦ J♥ 10♥ · 皇家同花顺' },
      { value: 'straight', label: 'A♥ K♥ Q♦ J♥ 10♥ · A 顶顺子' },
      { value: 'flush', label: 'A♥ K♥ J♥ 10♥ 3♦ · 同花' },
    ], 'straight', 'A K Q J 10 连续，是 A 顶顺子；Q 为方块，七张中只有四张红桃，既不是同花，也不是皇家同花顺。'),
  }),
  rules({ family: 'HR04', variant: false, title: '三张相同，还是两组对子？', stage: 'flop', focus: '三条与两对识别',
    hole: ['Qs', 'Qh'], board: ['Qd', '7c', '2s'],
    prompt: '比较两组独立五张牌：甲 Q♠ Q♥ Q♦ 7♣ 2♠；乙 K♣ K♦ J♣ J♥ A♠。各是什么牌型，谁更大？',
    change: '基础：三张 Q 与 K、J 两对比较。',
    objective: choice('牌型和大小关系是？', [
      { value: 'b', label: '甲三条，乙两对；乙更大' },
      { value: 'fullHouse', label: '甲葫芦，乙两对；甲更大' },
      { value: 'a', label: '甲三条，乙两对；甲更大' },
    ], 'a', '甲有三张 Q，另外 7、2 不成对，所以是三条而非葫芦。乙有 K、J 两组对子，是两对。先比牌型，三条高于两对。'),
  }),
  rules({ family: 'HR04', variant: true, title: '第二组对子带来什么？', stage: 'flop', focus: '两对与一对识别',
    hole: ['Qs', 'Qh'], board: ['7d', '7c', '2s'],
    prompt: '比较两组独立五张牌：甲 Q♠ Q♥ 7♦ 7♣ 2♠；乙 K♣ K♦ A♥ J♠ 9♣。各是什么牌型，谁更大？',
    change: '变化：甲变为 Q、7 两对，乙只有一对 K。',
    objective: choice('牌型和大小关系是？', [
      { value: 'a', label: '甲两对，乙一对；甲更大' },
      { value: 'b', label: '甲两对，乙一对；乙更大' },
      { value: 'pair', label: '甲一对 Q，乙一对 K；乙更大' },
    ], 'a', '甲同时有 Q 对和 7 对，是两对；乙只有一对 K。两对高于一对，不能只看最大的对子 K 与 Q。'),
  }),
  rules({ family: 'HR05', variant: false, title: 'A 在顺子里一定最大吗？', stage: 'flop', focus: '顺子比顶张',
    hole: ['As', '2d'], board: ['3c', '4h', '5s'],
    prompt: '比较两组独立五张牌：甲 A♠ 2♦ 3♣ 4♥ 5♠；乙 2♥ 3♦ 4♣ 5♥ 6♠。谁的顺子更大？',
    change: '基础：A 在 A2345 中作为最小点数。',
    objective: choice('较大的顺子是？', [
      { value: 'a', label: '甲，含 A 所以更大' },
      { value: 'b', label: '乙，6 顶顺子大于 5 顶顺子' },
      { value: 'tie', label: '都是顺子，所以平手' },
    ], 'b', '顺子只比顶张；A2345 是 5 顶，23456 是 6 顶，因此乙更大。A 可用于 A2345 或 10JQKA，不能在顺子中绕接 K A 2。'),
  }),
  rules({ family: 'HR05', variant: true, title: '葫芦先看 K，还是先看三条？', stage: 'flop', focus: '葫芦先比三条',
    hole: ['Kh', 'Kd'], board: ['2c', '2s', '2h'],
    prompt: '比较两组独立五张牌：甲 K♥ K♦ 2♣ 2♠ 2♥；乙 3♠ 3♦ 3♥ 4♣ 4♦。谁的葫芦更大？',
    change: '变化：牌型改为葫芦，要先确定三条部分的点数。',
    objective: choice('较大的葫芦是？', [
      { value: 'a', label: '甲，一对 K 大于一对 4' },
      { value: 'tie', label: '都是葫芦，所以平手' },
      { value: 'b', label: '乙，三条 3 大于三条 2' },
    ], 'b', '葫芦先比较三条，三条 3 胜过三条 2，甲的大对子 K 不能逆转结果。只有三条点数相同时才比较对子。'),
  }),
  rules({ family: 'HR06', variant: false, title: '一对先比谁？', stage: 'flop', focus: '一对先比对子点数',
    hole: ['Ad', 'Ah'], board: ['7c', '6s', '2d'],
    prompt: '比较两组独立五张牌：甲 A♦ A♥ 7♣ 6♠ 2♦；乙 K♣ K♠ Q♣ J♥ 9♥。谁更大？',
    change: '基础：对子不同，乙有更高的其他单张。',
    objective: choice('较大的一手是？', [
      { value: 'a', label: '甲，一对 A 大于一对 K' },
      { value: 'b', label: '乙，Q、J、9 大于 7、6、2' },
      { value: 'tie', label: '都是一对，所以平手' },
    ], 'a', '同为一对，先比对子点数。A 对大于 K 对，不需要再比其余单张；踢脚牌只在对子相同时参与比较。'),
  }),
  rules({ family: 'HR06', variant: true, title: '都是一对 A，踢脚牌说了算', stage: 'flop', focus: '一对的 kicker',
    hole: ['Ad', 'Ah'], board: ['7c', '6s', '2d'],
    prompt: '比较两组独立五张牌：甲 A♦ A♥ 7♣ 6♠ 2♦；乙 A♣ A♠ 9♣ 6♥ 2♥。对子相同，谁更大？',
    change: '变化：乙也变成一对 A，最高踢脚牌为 9。',
    objective: choice('较大的一手及原因是？', [
      { value: 'tie', label: '对子相同，因此平手' },
      { value: 'b', label: '乙，最高踢脚牌 9 大于 7' },
      { value: 'a', label: '甲，方块 A 比梅花 A 大' },
    ], 'b', 'A 对相同，比较其余单张从高到低的序列：乙 9、6、2，甲 7、6、2。第一张踢脚牌就分出大小，乙胜；花色不参与大小比较。'),
  }),
  rules({ family: 'HR07', variant: false, title: '两对：先大对，再小对', stage: 'flop', focus: '两对的两级比较',
    hole: ['Ah', 'Ad'], board: ['2s', '2c', '3h'],
    prompt: '三组独立五张牌：甲 A♥ A♦ 2♠ 2♣ 3♥；乙 K♥ K♦ Q♠ Q♣ A♠；丙 K♣ K♠ J♥ J♦ A♣。把它们从大到小排序。',
    change: '基础：甲的大对是 A；乙、丙的大对同为 K。',
    objective: choice('正确排序是？', [
      { value: 'bac', label: '乙 > 甲 > 丙' },
      { value: 'acb', label: '甲 > 丙 > 乙' },
      { value: 'abc', label: '甲 > 乙 > 丙' },
    ], 'abc', '先比较大对，甲的 A 对胜过 K 对。乙和丙的大对相同，再比小对，Q 对胜过 J 对。因此甲 > 乙 > 丙，踢脚牌尚未用到。'),
  }),
  rules({ family: 'HR07', variant: true, title: '两组对子都一样时', stage: 'flop', focus: '两对的 kicker',
    hole: ['Ah', 'Ad'], board: ['Kh', 'Kc', '7s'],
    prompt: '比较两组独立五张牌：甲 A♥ A♦ K♥ K♣ 7♠；乙 A♠ A♣ K♦ K♠ 9♥。两组对子都相同，谁更大？',
    change: '变化：大对、小对均相同，只剩第五张不同。',
    objective: choice('较大的一手及原因是？', [
      { value: 'b', label: '乙，第五张踢脚牌 9 大于 7' },
      { value: 'tie', label: '两组对子相同，因此平手' },
      { value: 'a', label: '甲，第五张黑桃比红桃大' },
    ], 'b', '两对先比大对，再比小对，两者都相同才比第五张踢脚牌。乙的 9 大于甲的 7；花色无大小。'),
  }),
  rules({ family: 'HR08', variant: false, title: '同花不能只看 A', stage: 'flop', focus: '同花逐张比较',
    hole: ['As', 'Js'], board: ['9s', '5s', '2s'],
    prompt: '比较两组独立五张牌：甲 A♠ J♠ 9♠ 5♠ 2♠；乙 A♥ J♥ 8♥ 7♥ 6♥。谁的同花更大？',
    change: '基础：最高两张相同，要继续向下比较。',
    objective: choice('较大的同花是？', [
      { value: 'tie', label: '最高牌都是 A，因此平手' },
      { value: 'a', label: '甲，比较到第三张时 9 大于 8' },
      { value: 'b', label: '乙，最后两张 7、6 大于 5、2' },
    ], 'a', '两手都是同花且不连续。按从高到低逐张比较：A 相同，J 相同，9 大于 8，甲胜；无需再看第四、第五张，花色不决定大小。'),
  }),
  rules({ family: 'HR08', variant: true, title: '没有成牌，高牌如何比？', stage: 'flop', focus: '高牌识别与逐张比较',
    hole: ['As', 'Jd'], board: ['9c', '5h', '2s'],
    prompt: '比较两组独立五张牌：甲 A♠ J♦ 9♣ 5♥ 2♠；乙 A♥ J♣ 8♦ 7♠ 6♥。这次花色混合，没有对子也不连续。判断牌型与大小。',
    change: '变化：点数不变，打散花色，两手都不再是同花。',
    objective: choice('牌型和大小关系是？', [
      { value: 'b', label: '两手都是高牌；乙更大' },
      { value: 'tie', label: '两手都是高牌；都是 A 所以平手' },
      { value: 'a', label: '两手都是高牌；甲的第三张 9 大于 8' },
    ], 'a', '五张没有对子、顺子或同花，属于高牌。依次比较 A、J 后，第三张 9 胜过 8，所以甲更大。所有五张点数都相同时才平手，花色不能打破平局。'),
  }),
  rules({ ...rulesPreflop, family: 'RF01', variant: false, title: '一手牌的四轮路线', hole: ['As', 'Qd'], focus: '四轮顺序与公共牌数',
    prompt: '假定牌局没有提前结束，将依次进行四轮下注。选择正确的轮次顺序及各轮桌面公共牌总数。',
    change: '基础：从尚未发出公共牌的翻牌前开始。',
    objective: choice('正确的四轮流程是？', [
      { value: 'streets', label: '翻牌前 0 → 翻牌 3 → 转牌 4 → 河牌 5' },
      { value: 'oneEach', label: '翻牌前 0 → 翻牌 1 → 转牌 2 → 河牌 3' },
      { value: 'swapped', label: '翻牌前 0 → 翻牌 3 → 河牌 4 → 转牌 5' },
    ], 'streets', '四轮下注顺序是翻牌前、翻牌、转牌、河牌。公共牌总数依次为 0、3、4、5；翻牌一次发三张，转牌和河牌各增加一张。'),
  }),
  rules({ family: 'RF01', variant: true, title: '河牌是第几张公共牌？', hole: ['As', 'Qd'], board: ['Kh', '9c', '7d', '4s', '2h'], focus: '河牌公共牌总数',
    prompt: '转牌圈行动已结束，刚发出河牌，轮到河牌圈行动。公共牌总共几张？不要把自己的两张手牌算进去。',
    change: '变化：流程走到最后一轮下注。',
    objective: choice('河牌圈公共牌总数是？', [
      { value: '4', label: '4 张' },
      { value: '5', label: '5 张' },
      { value: '7', label: '7 张' },
    ], '5', '河牌是第五张公共牌，河牌圈共有五张公共牌。加上两张私人手牌才是七张可选牌；公共牌本身仍是五张。'),
  }),
  rules({ ...rulesPreflop, family: 'RF02', variant: false, title: '贴盲不等于首先行动', hole: ['Ks', 'Qd'], focus: '翻牌前首轮行动顺序',
    prompt: '六人均在桌，SB、BB 已贴盲，刚发完手牌，尚无人主动行动。按每人第一次获得行动机会排序（不讨论之后的再加注轮转）。',
    change: '基础：翻牌前从大盲左侧的 UTG 开始。',
    objective: choice('翻牌前首轮行动顺序是？', [
      { value: 'blindsFirst', label: 'SB → BB → UTG → HJ → CO → BTN' },
      { value: 'buttonFirst', label: 'BTN → SB → BB → UTG → HJ → CO' },
      { value: 'utgFirst', label: 'UTG → HJ → CO → BTN → SB → BB' },
    ], 'utgFirst', 'SB、BB 先贴的是强制盲注，不是首轮主动行动。翻牌前首先行动的是 UTG，顺序为 UTG → HJ → CO → BTN → SB → BB。'),
  }),
  rules({ family: 'RF02', variant: true, title: '翻牌之后从哪里开始？', stage: 'flop', hero: 'SB', hole: ['Ks', 'Qd'], board: ['Jh', '8c', '2s'], focus: '翻后首轮行动顺序',
    pot: 6, stack: 99, heroCommitted: 0,
    history: ['UTG、HJ、CO、BTN 各跟入 1 BB', 'SB 补齐至 1 BB，BB 过牌', '发出翻牌，六人均未弃牌'],
    seats: seatsWith('SB', Object.fromEntries(POSITIONS.map(position => [position, { stack: 99, committed: 0, status: 'active', label: '尚未行动' }]))),
    prompt: '六人都跟到翻牌且未弃牌、未全下，发出三张公共牌。每人第一次获得行动机会的顺序是什么？',
    change: '变化：从翻牌前进入翻牌，首个行动者改为 SB。',
    objective: choice('此时的行动顺序是？', [
      { value: 'sbFirst', label: 'SB → BB → UTG → HJ → CO → BTN' },
      { value: 'utgFirst', label: 'UTG → HJ → CO → BTN → SB → BB' },
      { value: 'buttonFirst', label: 'BTN → SB → BB → UTG → HJ → CO' },
    ], 'sbFirst', '翻牌、转牌、河牌均从按钮左侧第一个仍在局中且可行动的玩家开始，跳过弃牌和已全下者。本题六人均可行动，因此 SB → BB → UTG → HJ → CO → BTN。'),
  }),
  rules({ family: 'RF03', variant: false, title: '无人下注，怎样保留手牌？', stage: 'flop', hole: ['As', 'Qd'], board: ['Kh', '8c', '2s'], focus: '过牌与下注的条件',
    prompt: '翻牌圈 BB 过牌，本轮还没有任何下注，你也无需补筹码。你想保留手牌，合法动作有哪些？',
    change: '基础：本轮尚无下注，跟注需补 0 BB，筹码充足。',
    objective: choice('所有能保留手牌的合法动作是？', [
      { value: 'callRaise', label: '跟注、加注' },
      { value: 'checkBet', label: '过牌、下注' },
      { value: 'checkRaise', label: '过牌、加注' },
    ], 'checkBet', '无需补筹码时可以过牌；本轮无人下注时可以首先下注。当前没有下注可跟、可加，所以不能跟注或加注。弃牌会放弃这手牌，不符合题目“保留手牌”的条件。'),
  }),
  rules({ family: 'RF03', variant: true, title: '对手下注后，选项变了', stage: 'flop', hole: ['As', 'Qd'], board: ['Kh', '8c', '2s'], focus: '弃牌、跟注与加注的条件',
    pot: 6.5, currentBet: 2, minRaiseTo: 4,
    history: ['UTG、HJ、CO 弃牌', 'BTN 加注到 2 BB；SB 弃牌，BB 跟注', '翻牌 BB 下注 2 BB，轮到 BTN'],
    seats: seatsWith('BTN', { SB: { status: 'folded', committed: 0, label: '已弃牌' }, BB: { status: 'active', stack: 96, committed: 2, label: '下注 2' } }),
    prompt: '相同翻牌，BB 改为下注 2 BB，你本轮尚未投入。双方筹码充足且你有加注权。选择当前全部合法动作。',
    change: '变化：BB 从过牌改为下注 2 BB。',
    objective: choice('全部合法动作是？', [
      { value: 'checkBet', label: '过牌、下注' },
      { value: 'foldCheckRaise', label: '弃牌、过牌、加注' },
      { value: 'foldCallRaise', label: '弃牌、跟注、加注' },
    ], 'foldCallRaise', '面对未匹配的 2 BB，可弃牌放弃手牌，或跟注补 2 BB；有加注权且筹码充足时也可加注，完整加注至少到 4 BB。尚需补筹码，不能过牌；已有下注，继续增加投入应叫加注而非首次下注。'),
  }),
  rules({ ...rulesBigBlind, family: 'RF04', variant: false, title: '大盲已贴，能过牌也能加注', pot: 2.5, currentBet: 1, minRaiseTo: 2,
    prompt: 'BTN 只跟入 1 BB，SB 弃牌。你在 BB 已贴 1 BB，无需补筹码。如果选择增加投入，这叫下注还是加注？',
    change: '基础：盲注已计入本轮最高投入，不能当作无人下注。',
    history: ['UTG、HJ、CO 弃牌', 'BTN 跟入 1 BB', 'SB 弃牌，轮到 BB'],
    seats: seatsWith('BB', { BTN: { stack: 99, committed: 1, status: 'active', label: '跟入 1' } }),
    objective: choice('正确的规则描述是？', [
      { value: 'checkRaise', label: '可以过牌；若增加投入应加注，完整加注至少到 2 BB' },
      { value: 'call', label: '必须再跟注 1 BB 才能继续' },
      { value: 'bet', label: '无人下注，只能首次下注' },
    ], 'checkRaise', '大盲已投入 1 BB，匹配当前最高投入，因此可过牌，不能再跟注。盲注属于有效下注；若增加投入，叫加注，完整加注至少到 2 BB。也可弃牌退出，但本题不把它推荐为策略。'),
  }),
  rules({ ...rulesBigBlind, family: 'RF04', variant: true, title: '大盲面对加注，补多少？', pot: 4.5, currentBet: 3, minRaiseTo: 5,
    prompt: 'BTN 改为加注到 3 BB，SB 弃牌。你在 BB 已贴 1 BB，筹码充足且有加注权。怎样合法地继续或退出？',
    change: '变化：BTN 从跟入 1 BB 改为加注到 3 BB。',
    history: ['UTG、HJ、CO 弃牌', 'BTN 加注到 3 BB', 'SB 弃牌，轮到 BB'],
    seats: seatsWith('BB', { BTN: { stack: 97, committed: 3, status: 'active', label: '加注 3' } }),
    objective: choice('正确的行动与金额描述是？', [
      { value: 'check', label: '已经贴盲，因此仍可过牌' },
      { value: 'callTwo', label: '可弃牌；跟注需补 2 BB；完整加注至少到 5 BB' },
      { value: 'callThree', label: '可弃牌；跟注需再补 3 BB；完整加注至少到 6 BB' },
    ], 'callTwo', '跟注需补 3 − 1 = 2 BB，所以不能过牌。也可弃牌退出；上一完整加注增量是 3 − 1 = 2 BB，再加注至少到 3 + 2 = 5 BB。本题筹码充足，不涉及不足额全下。'),
  }),
];

const QUESTION_MAP = new Map(QUESTIONS.map(q => [q.id, q]));

  __exports['BANK_VERSION'] = BANK_VERSION;
  __exports['TOPICS'] = TOPICS;
  __exports['POSITIONS'] = POSITIONS;
  __exports['POSITION_NAMES'] = POSITION_NAMES;
  __exports['SOURCES'] = SOURCES;
  __exports['QUESTIONS'] = QUESTIONS;
  __exports['QUESTION_MAP'] = QUESTION_MAP;
  return __exports;
})();

// ---- js/engine.js ----
__m['js/engine.js'] = (() => {
  const __exports = {};
const APP_VERSION = '0.1.0-alpha';
const ACTION_NAMES = { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注', raise: '加注' };
const fmt = n => Number(n).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
const requiredEquity = (pot, call) => call / (pot + call);

// H1-3: a decision can be justified by choosing at least one evidence tag, with an
// optional free-text note. Existing callers keep the old free-text rule (4–2000 chars).
const REASON_TAGS = ['位置', '牌力', '赔率与价格', '对手范围', '直觉'];

function availableActions(q) {
  return {
    fold: true,
    check: q.toCall === 0,
    call: q.toCall > 0,
    bet: q.currentBet === 0 && q.raiseAllowed && q.stack > 0,
    raise: q.currentBet > 0 && q.raiseAllowed && q.stack > q.toCall,
  };
}

function validateAction(q, decision) {
  const { action, amount } = decision;
  if (!Object.hasOwn(ACTION_NAMES, action)) return { valid: false, message: '请先选择一个行动。' };
  if (!availableActions(q)[action]) {
    const reasons = { check: `还需跟注 ${fmt(q.toCall)} BB，不能过牌。`, call: '无需补筹码，请选择过牌。', raise: '当前局面无法加注：对手已全下或你没有可加注筹码。', bet: '当前局面不能直接下注。' };
    return { valid: false, message: reasons[action] || '这个行动在当前局面不合法。' };
  }
  if (action === 'raise' || action === 'bet') {
    if (amount === '' || amount == null || !Number.isFinite(Number(amount))) return { valid: false, message: '请填写有限的下注或加注总额。' };
    const total = Number(amount);
    if (Math.abs(total * 2 - Math.round(total * 2)) > 1e-8) return { valid: false, message: '练习室以 0.5 BB 为最小筹码单位。' };
    if (total > q.maxRaiseTo) return { valid: false, message: `超过筹码上限，最多到 ${fmt(q.maxRaiseTo)} BB。` };
    if (total <= q.currentBet) return { valid: false, message: `加注总额必须高于当前 ${fmt(q.currentBet)} BB。` };
    if (total < q.minRaiseTo && total !== q.maxRaiseTo) return { valid: false, message: `最小${action === 'bet' ? '下注' : '加注到'} ${fmt(q.minRaiseTo)} BB；低于最小额仅允许投入全部剩余筹码。` };
  }
  return { valid: true, message: '行动合法' };
}

function validateDecision(q, d, options = {}) {
  const action = validateAction(q, d);
  if (!action.valid) return { ...action, kind: d.action ? 'legality' : 'required' };
  if (q.objective.type === 'number') {
    if (String(d.objectiveAnswer ?? '').trim() === '' || !Number.isFinite(Number(d.objectiveAnswer)) || Number(d.objectiveAnswer) < 0 || (q.objective.unit === '%' && Number(d.objectiveAnswer) > 100)) return { valid: false, kind: 'required', message: '请填写有效的知识题答案；百分比填写 0–100 的数值。' };
  } else if (!q.objective.options.some(o => o.value === d.objectiveAnswer)) return { valid: false, kind: 'required', message: '请选择知识题答案。' };
  if (options.reasonTags) {
    if (!Array.isArray(d.reasonTags) || d.reasonTags.length < 1) return { valid: false, kind: 'required', message: '请至少选择一个判断依据。' };
    if (d.reasonTags.some(tag => !REASON_TAGS.includes(tag))) return { valid: false, kind: 'required', message: '判断依据标签不在允许范围内。' };
    if (typeof d.reason !== 'string' || d.reason.length > 2000) return { valid: false, kind: 'required', message: '补充说明最多 2000 个字符。' };
  } else if (typeof d.reason !== 'string' || d.reason.trim().length < 4 || d.reason.trim().length > 2000) return { valid: false, kind: 'required', message: '请用 4–2000 个字符记录判断理由。' };
  if (!Number.isInteger(Number(d.confidence)) || Number(d.confidence) < 1 || Number(d.confidence) > 5) return { valid: false, kind: 'required', message: '请选择 1–5 级信心。' };
  return { valid: true };
}

function evaluate(q, decision, validationEvents = [], options = {}) {
  const validation = validateDecision(q, decision, options);
  if (!validation.valid) throw new Error(validation.message);
  const o = q.objective;
  const pass = o.type === 'number' ? Math.abs(Number(decision.objectiveAnswer) - o.answer) <= o.tolerance : decision.objectiveAnswer === o.answer;
  const expected = o.type === 'number' ? `${fmt(o.answer)} ${o.unit}` : o.options.find(x => x.value === o.answer).label;
  const checks = [{ label: o.label, pass, expected, received: decision.objectiveAnswer, explanation: o.explanation }];
  if (q.objectiveActions) checks.push({ label: '给定权益模型内的决策', pass: q.objectiveActions.includes(decision.action), expected: q.objectiveActions.map(a => ACTION_NAMES[a]).join(' / '), received: ACTION_NAMES[decision.action], explanation: '仅在题设权益固定、无抽水且无后续下注的模型内，比较跟注与弃牌的期望。' });
  const objectivelyCorrect = checks.every(c => c.pass);
  const aggressive = ['bet', 'raise'].includes(decision.action);
  const sizeMatch = !aggressive || !q.strategy.sizing || (Number(decision.amount) >= q.strategy.sizing[0] && Number(decision.amount) <= q.strategy.sizing[1]);
  const strategyStatus = q.strategy.uncertain ? 'uncertain' : q.strategy.actions.includes(decision.action) && sizeMatch ? 'aligned' : 'different';
  const reviewReasons = [];
  if (!objectivelyCorrect) reviewReasons.push('客观错误');
  if (validationEvents.length) reviewReasons.push('曾触发规则校验');
  if (strategyStatus === 'different') reviewReasons.push('策略待讨论');
  if (strategyStatus === 'uncertain') reviewReasons.push('信息不足');
  if (Number(decision.confidence) <= 2) reviewReasons.push('低信心');
  return { objectivelyCorrect, checks, strategyStatus, strategyExplanation: q.strategy.explanation, referenceActions: q.strategy.actions, referenceSizing: q.strategy.sizing, reviewReasons, needsReview: reviewReasons.length > 0, reasoningAssessment: '理由原文留存，未进行自动语义评分。' };
}

function latestByQuestion(records) {
  const latest = new Map();
  for (const r of records) {
    const prev = latest.get(r.questionId);
    if (!prev || r.createdAt >= prev.createdAt) latest.set(r.questionId, r);
  }
  return latest;
}

function summarize(records) {
  const objectiveCorrect = records.filter(r => r.feedback.objectivelyCorrect).length;
  const judged = records.filter(r => r.feedback.strategyStatus !== 'uncertain');
  const aligned = judged.filter(r => r.feedback.strategyStatus === 'aligned').length;
  const latest = [...latestByQuestion(records).values()];
  return {
    attempts: records.length, uniqueQuestions: latest.length,
    objectiveCorrect, objectiveTotal: records.length,
    objectiveAccuracy: records.length ? objectiveCorrect / records.length : null,
    strategyAligned: aligned, strategyJudged: judged.length,
    uncertain: records.filter(r => r.feedback.strategyStatus === 'uncertain').length,
    reviewCount: latest.filter(r => r.feedback.needsReview).length,
    highConfidenceErrors: records.filter(r => r.decision.confidence >= 4 && !r.feedback.objectivelyCorrect).length,
    ruleInterceptions: records.reduce((sum, r) => sum + (r.validationEvents?.length || 0), 0),
    averageConfidence: records.length ? records.reduce((sum, r) => sum + r.decision.confidence, 0) / records.length : null,
  };
}

function describeDecision(d) {
  return `${ACTION_NAMES[d.action] || d.action}${['bet', 'raise'].includes(d.action) ? `到 ${fmt(d.amount)} BB` : ''}`;
}

  __exports['APP_VERSION'] = APP_VERSION;
  __exports['ACTION_NAMES'] = ACTION_NAMES;
  __exports['fmt'] = fmt;
  __exports['requiredEquity'] = requiredEquity;
  __exports['REASON_TAGS'] = REASON_TAGS;
  __exports['availableActions'] = availableActions;
  __exports['validateAction'] = validateAction;
  __exports['validateDecision'] = validateDecision;
  __exports['evaluate'] = evaluate;
  __exports['latestByQuestion'] = latestByQuestion;
  __exports['summarize'] = summarize;
  __exports['describeDecision'] = describeDecision;
  return __exports;
})();

// ---- js/storage.js ----
__m['js/storage.js'] = (() => {
  const __exports = {};
const DB_NAME = 'poker-lab-v1';
// v2 adds the playHands store (H1). Existing attempts records must stay readable.
const DB_VERSION = 2;
function openDatabase(name = DB_NAME) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const request = indexedDB.open(name, DB_VERSION);
    const timer = setTimeout(() => { settled = true; reject(new Error('数据库打开超时；请关闭其他旧版练习室标签页后刷新。')); }, 8000);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('attempts')) {
        const store = db.createObjectStore('attempts', { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
        store.createIndex('questionId', 'questionId');
      }
      if (!db.objectStoreNames.contains('playHands')) {
        const store = db.createObjectStore('playHands', { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
      }
    };
    request.onsuccess = () => {
      clearTimeout(timer);
      if (settled) { request.result.close(); return; }
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => { clearTimeout(timer); reject(request.error); };
    request.onblocked = () => { clearTimeout(timer); settled = true; reject(new Error('数据库被其他标签页阻塞，请关闭旧标签页后刷新。')); };
  });
}

function saveAttempt(db, attempt) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('attempts', 'readwrite');
    // Stable attempt IDs make a retry safe: a successful prior write is not duplicated.
    tx.objectStore('attempts').put(attempt);
    tx.oncomplete = () => resolve(attempt);
    tx.onabort = () => reject(tx.error || new Error('本地记录事务中断'));
    tx.onerror = () => reject(tx.error || new Error('无法保存到本地数据库'));
  });
}

function readAttempts(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('attempts', 'readonly');
    const request = tx.objectStore('attempts').index('createdAt').getAll();
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error || new Error('无法读取本地记录'));
    tx.onerror = () => reject(tx.error || new Error('无法读取本地记录'));
  });
}

function savePlayHand(db, record) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('playHands', 'readwrite');
    tx.objectStore('playHands').put(record);
    tx.oncomplete = () => resolve(record);
    tx.onabort = () => reject(tx.error || new Error('对局记录事务中断'));
    tx.onerror = () => reject(tx.error || new Error('无法保存对局记录'));
  });
}

function readPlayHands(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('playHands', 'readonly');
    const request = tx.objectStore('playHands').getAll();
    tx.oncomplete = () => resolve(request.result.sort((a, b) => String(a.createdAt || a.startedAt || a.finishedAt || '').localeCompare(String(b.createdAt || b.startedAt || b.finishedAt || ''))));
    tx.onabort = () => reject(tx.error || new Error('无法读取对局记录'));
    tx.onerror = () => reject(tx.error || new Error('无法读取对局记录'));
  });
}

  __exports['DB_NAME'] = DB_NAME;
  __exports['DB_VERSION'] = DB_VERSION;
  __exports['openDatabase'] = openDatabase;
  __exports['saveAttempt'] = saveAttempt;
  __exports['readAttempts'] = readAttempts;
  __exports['savePlayHand'] = savePlayHand;
  __exports['readPlayHands'] = readPlayHands;
  return __exports;
})();

// ---- js/learning.js ----
__m['js/learning.js'] = (() => {
  const { QUESTIONS: QUESTIONS, QUESTION_MAP: QUESTION_MAP } = __m['js/questions.js'];
  const { latestByQuestion: latestByQuestion } = __m['js/engine.js'];
  const __exports = {};

// P2 metadata only: no changes to questions, evaluation or the attempts store.
const ATTRIBUTION_TAGS = ['规则', '位置', '范围', '概率', '结果偏差', '情绪'];
const TOPIC_ORDER = ['handRanking', 'position', 'odds', 'preflop'];
const DIAGNOSTIC_ITEMS = [
  { questionId: 'HR01-b', category: '牌型识别' },
  { questionId: 'HR02-v', category: '牌型识别' },
  { questionId: 'PO01-v', category: '位置' },
  { questionId: 'OD01-b', category: '赔率' },
  { questionId: 'RF01-b', category: '下注流程' },
  { questionId: 'RF03-v', category: '下注流程' },
];
const STAGE_POLICY = { minimumQuestions: 5, accuracyThreshold: 0.6, coverageTarget: 8 };

function normalizeAttribution(selfNote = '', tags = []) {
  return {
    selfNote: String(selfNote).trim().slice(0, 1000),
    tags: ATTRIBUTION_TAGS.filter(tag => Array.isArray(tags) && tags.includes(tag)),
  };
}

function diagnosisSummary(records, runId) {
  const answered = [...latestByQuestion(records.filter(r => r.diagnosis?.runId === runId)).values()];
  const mistakes = answered.filter(r => !r.feedback.objectivelyCorrect).map(r => ({
    questionId: r.questionId, topic: r.topic, category: r.diagnosis.category,
  }));
  const recommendedTopics = TOPIC_ORDER.filter(topic => mistakes.some(m => m.topic === topic));
  return { answeredCount: answered.length, total: DIAGNOSTIC_ITEMS.length,
    objectiveCorrect: answered.length - mistakes.length, mistakes,
    recommendedTopics: recommendedTopics.length ? recommendedTopics : ['preflop'] };
}

function stageProgress(records, topic) {
  const topicQuestions = QUESTIONS.filter(q => q.topic === topic);
  const ids = new Set(topicQuestions.map(q => q.id));
  const latest = [...latestByQuestion(records.filter(r => r.topic === topic && ids.has(r.questionId))).values()];
  const uniqueQuestions = latest.length;
  const objectiveCorrect = latest.filter(r => r.feedback.objectivelyCorrect).length;
  const objectiveAccuracy = uniqueQuestions ? objectiveCorrect / uniqueQuestions : null;
  const coverageTarget = Math.min(STAGE_POLICY.coverageTarget, topicQuestions.length);
  const accuracyMet = uniqueQuestions >= STAGE_POLICY.minimumQuestions && objectiveAccuracy >= STAGE_POLICY.accuracyThreshold;
  const coverageMet = coverageTarget > 0 && uniqueQuestions >= coverageTarget;
  const index = TOPIC_ORDER.indexOf(topic);
  return { topic, eligible: accuracyMet || coverageMet,
    basis: accuracyMet ? 'accuracy' : coverageMet ? 'coverage' : null,
    uniqueQuestions, objectiveCorrect, objectiveAccuracy, ...STAGE_POLICY, coverageTarget,
    nextTopic: index >= 0 ? TOPIC_ORDER[index + 1] || null : null };
}

function topicEntry(records, topic, mistakes = []) {
  const mistaken = mistakes.find(m => m.topic === topic && QUESTION_MAP.has(m.questionId));
  if (mistaken) return mistaken.questionId;
  const seen = new Set(records.map(r => r.questionId));
  const list = QUESTIONS.filter(q => q.topic === topic && !q.variant);
  return (list.find(q => !seen.has(q.id)) || list[0])?.id;
}

  __exports['ATTRIBUTION_TAGS'] = ATTRIBUTION_TAGS;
  __exports['TOPIC_ORDER'] = TOPIC_ORDER;
  __exports['DIAGNOSTIC_ITEMS'] = DIAGNOSTIC_ITEMS;
  __exports['STAGE_POLICY'] = STAGE_POLICY;
  __exports['normalizeAttribution'] = normalizeAttribution;
  __exports['diagnosisSummary'] = diagnosisSummary;
  __exports['stageProgress'] = stageProgress;
  __exports['topicEntry'] = topicEntry;
  return __exports;
})();

// ---- js/reports.js ----
__m['js/reports.js'] = (() => {
  const { APP_VERSION: APP_VERSION, summarize: summarize, describeDecision: describeDecision, fmt: fmt } = __m['js/engine.js'];
  const { BANK_VERSION: BANK_VERSION, TOPICS: TOPICS, SOURCES: SOURCES, QUESTIONS: QUESTIONS } = __m['js/questions.js'];
  const { TOPIC_ORDER: TOPIC_ORDER, stageProgress: stageProgress } = __m['js/learning.js'];
  const __exports = {};

const COACH_BRIEF = '请作为 Game Theory Coach 阅读本报告：先区分客观错误、策略偏离和信息不足；结合题设、判断理由、信心与重复作答分析思维模式。策略参考不是 GTO 解，不将合法的不同策略直接判错。优先讨论高信心客观错误与重复卡点，再给出一个下一步练习建议。不要推断真实资金盈亏，也不要把样本内正确率当作实战水平。';

function buildReport(records, storageMode = 'indexeddb') {
  return {
    format: 'poker-lab-coach-report', schemaVersion: 1, appVersion: APP_VERSION,
    bankVersion: BANK_VERSION, exportedAt: new Date().toISOString(), storageMode,
    units: 'BB（大盲，虚拟筹码）', coachBrief: COACH_BRIEF,
    scoringPolicy: { objective: '每次完整作答的客观检查全部通过才记一次正确；未将策略偏离混入客观错误。', strategy: '策略一致率排除信息不足题；参考由人工编写，非求解器。', review: '按每题最新一次记录计算，包含客观错误、规则拦截、策略待讨论、信息不足或低信心。', reasoning: '判断依据标签与理由原文保留，未进行自动语义评分。', diagnosis: '诊断是完整情境作答，与普通练习一起计入作答和覆盖统计；跳过未作答题不计数。', attribution: '自释与归因标签为学员自我报告，不评分，不修改决策反馈，也不表示真实输赢。', stage: '每方向按不同题最新客观结果：至少 5 题且通过率 ≥60%，或覆盖 min(8, 该方向总题数) 题。只提示与标记，覆盖达标不代表掌握。' },
    summary: summarize(records),
    byTopic: Object.fromEntries(Object.keys(TOPICS).map(topic => [topic, summarize(records.filter(r => r.topic === topic))])),
    stages: TOPIC_ORDER.map(topic => stageProgress(records, topic)),
    sources: SOURCES, attempts: [...records].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  };
}

const escapeMd = value => String(value ?? '').replace(/[\\`*_{}\[\]<>#|]/g, '\\$&');
const verdict = r => !r.feedback.objectivelyCorrect ? '客观错误' : r.feedback.strategyStatus === 'uncertain' ? '客观检查通过 · 信息不足' : r.feedback.strategyStatus === 'different' ? '客观检查通过 · 策略待讨论' : '客观检查通过 · 符合参考';

function reportMarkdown(report) {
  const s = report.summary;
  const lines = [
    '# Poker-Lab 训练复盘', '', `导出时间：${report.exportedAt}  `, `应用版本：${report.appVersion} · 题库：${report.bankVersion} · 数据模式：${report.storageMode}`, '',
    '## 给 Game Theory Coach', '', report.coachBrief, '',
    '## 训练概览', '',
    `- 已作答 ${s.attempts} 次，覆盖 ${s.uniqueQuestions} / ${QUESTIONS.length} 题。`,
    `- 客观检查：${s.objectiveCorrect} / ${s.objectiveTotal} 次全部通过${s.objectiveAccuracy == null ? '（暂无数据）' : `（${fmt(s.objectiveAccuracy * 100)}%）`}。`,
    `- 策略参考一致：${s.strategyAligned} / ${s.strategyJudged} 次；信息不足 ${s.uncertain} 次另计。`,
    `- 当前待回顾 ${s.reviewCount} 题；高信心客观错误 ${s.highConfidenceErrors} 次；规则拦截 ${s.ruleInterceptions} 次。`,
    '', '说明：正确率按作答次数统计，含已提交的诊断题；跳过未作答题不计数。待回顾按每题最新记录统计。没有真实资金、实战胜率或盈利数据。理由、自释和标签不评分。', '',
    ...(report.stages ? ['## 阶段提示', '', report.scoringPolicy.stage, '', ...report.stages.map(h => `- ${TOPICS[h.topic]}：${h.eligible ? `可进入下一方向${h.nextTopic ? `「${TOPICS[h.nextTopic]}」` : '（可任选方向巩固）'}；${h.basis === 'accuracy' ? '客观通过率达标' : '覆盖题数达标，不代表掌握'}` : '继续积累练习'}。不同题 ${h.uniqueQuestions}，最新客观通过 ${h.objectiveCorrect} 题${h.objectiveAccuracy == null ? '' : `（${fmt(h.objectiveAccuracy * 100)}%）`}。`), ''] : []),
    '## 逐次记录', '',
  ];
  for (const [i, r] of report.attempts.entries()) {
    const q = r.questionSnapshot;
    lines.push(`### ${i + 1}. ${escapeMd(q.title)} · ${r.questionId}`, '',
      `- 时间：${r.createdAt}；会话：${r.sessionId}；记录：${r.id}`,
      `- 方向：${TOPICS[r.topic]}；题型：${r.variant ? '变式' : '基础'}；${q.change}`,
      `- 局面：${escapeMd(q.prompt)}`, `- 模型假设：${escapeMd(q.assumption)}`,
      `- 手牌：${q.hole.join(' ')}；公共牌：${q.board.join(' ') || '未发出'}；位置：${q.hero}。`,
      `- 当前底池（含对手下注）：${q.pot} BB；待跟注：${q.toCall} BB；你的剩余筹码：${q.stack} BB。`,
      `- 过程：${q.history.join(' → ') || '你第一个行动'}。`,
      `- 行动：${describeDecision(r.decision)}；信心：${r.decision.confidence} / 5；用时：${Math.round(r.durationMs / 1000)} 秒。`,
      `- 结果：${verdict(r)}；待回顾原因：${r.feedback.reviewReasons.join('、') || '无'}。`, '',
      ...(r.diagnosis ? [
        '**入门诊断**', '',
        `- 批次：${escapeMd(r.diagnosis.runId)}；${escapeMd(r.diagnosis.category)}；第 ${r.diagnosis.index} / ${r.diagnosis.total} 题；状态：${{ 'in-progress': '进行中', completed: '已完成', skipped: '已跳过余下题目' }[r.diagnosis.status]}。`,
        `- 本题误区方向：${TOPICS[r.diagnosis.mistakenTopic] || '无客观错误'}。`,
        ...(r.diagnosis.result ? [`- 截至本条已答 ${r.diagnosis.result.answeredCount} / ${r.diagnosis.result.total} 题；误区：${r.diagnosis.result.mistakes.map(m => `${escapeMd(m.questionId)} → ${TOPICS[m.topic]}`).join('、') || '无'}；建议先练：${r.diagnosis.result.recommendedTopics.map(t => TOPICS[t]).join('、')}。`] : []),
        ...(r.diagnosis.finishedAt ? [`- 结束时间：${r.diagnosis.finishedAt}。`] : []), '',
      ] : []),
      ...(Array.isArray(r.decision.reasonTags) && r.decision.reasonTags.length ? [`**判断依据（标签）**：${r.decision.reasonTags.map(escapeMd).join(' / ')}`, ''] : []),
      '**判断理由（原文）**', '', ...(String(r.decision.reason || '').trim() ? String(r.decision.reason).split('\n').map(line => `> ${escapeMd(line)}`) : ['> 未填写补充说明']), '',
      ...(r.attribution ? ['**自释与归因（学员自我报告，不参与评分）**', '', ...String(r.attribution.selfNote || '未填写自释').split('\n').map(line => `> ${escapeMd(line)}`), '', `归因标签：${r.attribution.tags.map(escapeMd).join(' / ') || '未选择'}。`, ''] : []),
      ...(r.stageHint?.eligible ? [`阶段标记（提交时）：可进入下一方向；${r.stageHint.basis === 'accuracy' ? '客观通过率达标' : '覆盖题数达标，不代表掌握'}；${r.stageHint.uniqueQuestions} 道不同题，客观通过 ${r.stageHint.objectiveCorrect} 题。`, ''] : []),
      '**客观检查**', '', ...r.feedback.checks.map(c => `- ${c.pass ? '通过' : '待纠正'}：${escapeMd(c.label)}；回答 ${escapeMd(c.received)}；参考 ${escapeMd(c.expected)}。${escapeMd(c.explanation)}`), '',
      '**策略与不确定性**', '', escapeMd(r.feedback.strategyExplanation), '',
      `合法性拦截：${r.validationEvents?.length || 0} 次。`,
      ...(r.validationEvents || []).map(e => `- ${e.at}：${escapeMd(e.message)}`), '',
    );
  }
  lines.push('## 使用边界与依据', '', '固定题库练习，不是完整对局或 GTO 求解器。给定权益是简化模型假设；策略应随对手范围、筹码和环境调整。报告由用户手动交给教练，不自动发送。', '', ...report.sources.map(s => `- [${s.title}](${s.url})`), '');
  return lines.join('\n');
}

function downloadReport(records, format, storageMode) {
  const report = buildReport(records, storageMode);
  const body = format === 'json' ? JSON.stringify(report, null, 2) : reportMarkdown(report);
  const mime = format === 'json' ? 'application/json;charset=utf-8' : 'text/markdown;charset=utf-8';
  const blob = new Blob([body], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `poker-lab-${new Date().toISOString().replace(/[:.]/g, '-')}.${format === 'json' ? 'json' : 'md'}`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return { filename: a.download, size: blob.size };
}

  __exports['COACH_BRIEF'] = COACH_BRIEF;
  __exports['buildReport'] = buildReport;
  __exports['reportMarkdown'] = reportMarkdown;
  __exports['downloadReport'] = downloadReport;
  return __exports;
})();

// ---- js/rules.js ----
__m['js/rules.js'] = (() => {
  const { availableActions: availableActions, validateAction: validateAction } = __m['js/engine.js'];
  const { POSITIONS: POSITIONS, QUESTION_MAP: QUESTION_MAP } = __m['js/questions.js'];
  const __exports = {};

// R1 teaching content is separate from the training bank and its attempts.
const RULES_PROGRESS_KEY = 'poker-lab-v1:rules-progress';
const CHAPTERS = [
  { id: 'positions', title: '牌桌与位置', topic: 'position' },
  { id: 'streets', title: '四轮下注', topic: 'handRanking' },
  { id: 'actions', title: '五个行动', topic: 'handRanking' },
  { id: 'hands', title: '十种牌型', topic: 'handRanking' },
  { id: 'equity', title: '概率与胜率', topic: 'odds' },
];
const STREETS = [
  { id: 'preflop', name: '翻牌前', count: 0 }, { id: 'flop', name: '翻牌', count: 3 },
  { id: 'turn', name: '转牌', count: 4 }, { id: 'river', name: '河牌', count: 5 },
];
const STREET_BOARD = ['Kd', '7c', '2h', '4h', '9c'];

function actionOrder(stage, folded = []) {
  const order = stage === 'preflop' ? POSITIONS : ['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN'];
  return order.filter(position => !folded.includes(position));
}

function positionTable(stage, active, folded = []) {
  return {
    hero: 'BTN', hole: ['As', 'Ah'], stage, board: stage === 'preflop' ? [] : STREET_BOARD.slice(0, 3),
    pot: stage === 'preflop' ? 1.5 : 6,
    seats: POSITIONS.map(position => ({
      position, stack: stage !== 'preflop' ? 99 : position === 'SB' ? 99.5 : position === 'BB' ? 99 : 100,
      status: folded.includes(position) ? 'folded' : 'waiting',
      label: folded.includes(position) ? '已弃牌' : position === active ? '当前行动' : position === 'SB' ? '小盲 0.5 BB' : position === 'BB' ? '大盲 1 BB' : '等待行动',
    })),
  };
}

const ACTION_SCENARIOS = [
  { id: 'unopened', title: '无人下注', questionId: 'RF03-b', description: '本轮尚无人下注，你无需补筹码。' },
  { id: 'facing-bet', title: '面对下注', questionId: 'RF03-v', description: '对手已下注，轮到你回应。' },
  { id: 'big-blind', title: '大盲无人加注', questionId: 'RF04-b', description: '你已贴 1 BB，其他玩家只跟到 1 BB；贴盲也是本轮投入。' },
  { id: 'big-blind-raised', title: '大盲面对加注', questionId: 'RF04-v', description: '你已贴 1 BB，但对手加注到 3 BB，仍需补筹码。' },
].map(item => ({ ...item, situation: QUESTION_MAP.get(item.questionId) }));

// Both the availability and the complete size validation come from engine.js.
function inspectAction(situation, action, amount) {
  return { available: availableActions(situation), validation: validateAction(situation, { action, amount }) };
}

const HAND_RANKINGS = [
  { name: '皇家同花顺', cards: ['As', 'Ks', 'Qs', 'Js', 'Ts'], explanation: '同花色的 A、K、Q、J、10，是最大的同花顺。' },
  { name: '同花顺', cards: ['Ks', 'Qs', 'Js', 'Ts', '9s'], explanation: '五张连续点数且同花色；此档示例不含皇家同花顺。' },
  { name: '四条', cards: ['Ah', 'Ad', 'Ac', 'As', 'Kh'], explanation: '四张同点数，加一张踢脚牌。' },
  { name: '葫芦', cards: ['Kh', 'Kd', '2c', '2s', '2h'], explanation: '三条加一对；先比三条的点数。' },
  { name: '同花', cards: ['Ah', 'Kh', 'Qh', 'Jh', '9h'], explanation: '五张同花色但不连续，按点数逐张比较。' },
  { name: '顺子', cards: ['Ah', 'Kh', 'Qd', 'Jh', 'Th'], explanation: '五张连续点数；A 也可用于 A、2、3、4、5 的最小顺子。' },
  { name: '三条', cards: ['Qs', 'Qh', 'Qd', '7c', '2s'], explanation: '三张同点数，加两张不同点数的牌。' },
  { name: '两对', cards: ['Qs', 'Qh', '7d', '7c', '2s'], explanation: '两组对子，加一张踢脚牌；先比大对，再比小对。' },
  { name: '一对', cards: ['Ad', 'Ah', '7c', '6s', '2d'], explanation: '一组对子，加三张不同点数的牌。' },
  { name: '高牌', cards: ['As', 'Jd', '9c', '5h', '2s'], explanation: '没有组成以上牌型，按点数从大到小逐张比较。' },
];
// A fixed teaching example, independently checked over all 21 subsets by run-r1.
const SEVEN_EXAMPLE = {
  hole: ['Ah', 'Ad'], board: ['Ac', 'As', 'Kh', '7d', '2s'],
  best: ['Ah', 'Ad', 'Ac', 'As', 'Kh'], name: '四条',
  explanation: '四张 A 加 K 踢脚牌组成最强五张；7♦ 和 2♠ 不入选。',
};

// Approved strings from the current 2026-11-28 TASK.md; never reformat equities.
const EQUITY_BOUNDARIES = [
  '胜率（equity）= 在当前已知信息下赢下底池的概率',
  '「vs 随机手牌」是一个 unrealistic 的假设：真实对手会弃掉垃圾牌，留下的都比随机强',
  '胜率随 三个变量 变化：人数、对手范围、公共牌',
];
const STARTING_HANDS = [
  ['AA', '85.2'], ['KK', '82.4'], ['QQ', '79.8'], ['JJ', '77.5'], ['TT', '75.0'],
  ['99', '72.1'], ['88', '69.2'], ['AKs', '66.9'], ['AQs', '66.2'], ['AKo', '65.4'],
];
const STARTING_SCOPE = '单挑 · 翻牌前 · vs 随机手牌';
const STARTING_LIMIT = '此表仅回答『单挑、翻牌前、对随机手牌』一种情形，不是决策计算器。';
const EQUITY_DEMOS = [
  {
    id: 'A', title: 'AA vs KK', matchup: 'A♠A♥ vs K♠K♥', hero: ['As', 'Ah'], villain: ['Ks', 'Kh'],
    board: ['Kd', '7c', '2h', '4h', '9c'], equities: ['82.6%', '8.6%', '4.5%', '0.0%'],
    readings: ['翻牌前，AA 领先 KK；后续公共牌会改变局面。', '翻牌对手中暗三条（K♦），一手牌没变，胜率从 82.6% 掉到 8.6%', '转牌 4♥，对手仍是三条 K；只剩河牌待发。', '河牌 9♣，对手三条 K 胜出，牌面已确定。'],
  },
  {
    id: 'B', title: 'AA vs 76s', matchup: 'A♠A♥ vs 7♠6♠', hero: ['As', 'Ah'], villain: ['7s', '6s'],
    board: ['7h', '8s', '9s', '2d', '3h'], equities: ['78.1%', '38.5%', '56.8%', '100%'],
    readings: ['翻牌前，AA 领先同花连张；公共牌尚未发出。', '翻牌对手拿到顺子听牌+同花听牌，被压到 38.5%', '转牌一张废牌，对手没成，回升到 56.8%', '河牌 3♥，对手的听牌未完成，AA 胜出。'],
  },
  {
    id: 'C', title: 'AKs vs QQ', matchup: 'A♠K♠ vs Q♠Q♥', hero: ['As', 'Ks'], villain: ['Qs', 'Qh'],
    board: [], equities: ['45.9%'], readings: ['AKs 对 QQ 是接近抛硬币的经典局面'],
  },
];
const PEOPLE_EQUITIES = [{ opponents: 1, equity: '85.2%' }, { opponents: 2, equity: '73.5%' }, { opponents: 3, equity: '63.7%' }, { opponents: 5, equity: '49.3%' }];
const PEOPLE_EQUITY_NOTE = '1 家为精确枚举值 85.2%；2、3、5 家为 15 万次蒙特卡洛估计，误差约 ±0.3%。';
const PEOPLE_READING = '6 人桌全下时，最强起手牌也只有约 49%——接近抛硬币。';
const EQUITY_SOURCE = '上述胜率为精确枚举计算所得（翻牌前为全部 1,712,304 种公共牌组合穷举；翻牌后为剩余牌穷举；人数影响为 15 万次蒙特卡洛）。不是估算，也不是 Solver。';

const quiz = (id, prompt, options, answer, explanation) => ({ id, prompt, options, answer, explanation });
const QUIZZES = {
  positions: [
    quiz('first-preflop', '翻牌前，谁第一个行动？', ['UTG 枪口位', 'SB 小盲位', 'BB 大盲位'], 'UTG 枪口位', '贴盲在先，翻牌前从大盲左侧的 UTG 开始行动。'),
    quiz('first-postflop', '翻牌后，六人都仍在局中，谁第一个行动？', ['BTN 按钮位', 'SB 小盲位', 'UTG 枪口位'], 'SB 小盲位', '从按钮左侧仍在局中的玩家开始；本题小盲仍在局中。'),
  ],
  streets: [
    quiz('river-count', '河牌时共有几张公共牌？', ['3 张', '4 张', '5 张'], '5 张', '公共牌依次为 0、3、4、5 张。'),
    quiz('turn-card', '转牌是第几张公共牌？', ['第 2 张', '第 4 张', '第 5 张'], '第 4 张', '翻牌先发三张，转牌再发第四张。'),
  ],
  actions: [
    quiz('no-bet', '无人下注且筹码充足、允许下注时，哪些动作合法？', ['弃牌、过牌、下注', '过牌、跟注、加注', '跟注、下注、加注'], '弃牌、过牌、下注', '无需补筹码可过牌；无人下注可下注。引擎也允许弃牌，但合法不代表建议这么做。'),
    quiz('facing-check', '面对下注且仍需补筹码，能否过牌？', ['可以', '不可以'], '不可以', '尚需补筹码时不能过牌，应在合法选项中回应。'),
    quiz('blind-check', '大盲已贴 1 BB，一定可以免费过牌吗？', ['一定可以', '仅当无需再补筹码', '永远不可以'], '仅当无需再补筹码', '无人加注时可过牌；面对加注后仍需补差额，不能免费过牌。'),
  ],
  hands: [
    quiz('largest', '最大的牌型是哪一种？', ['四条', '皇家同花顺', '葫芦'], '皇家同花顺', '皇家同花顺位于十档牌型的第一档。'),
    quiz('flush-straight', '同花与顺子相比，哪种更大？', ['同花', '顺子'], '同花', '同花在顺子之上。'),
    quiz('seven-five', '两张手牌加五张公共牌，最终用几张比大小？', ['必须用全部 7 张', '最强的 5 张', '只用 2 张手牌'], '最强的 5 张', '从七张里选最强五张，可以使用零张、一张或两张手牌。'),
  ],
  equity: [
    quiz('variables', '胜率会随哪三个变量变化？', ['人数、对手范围、公共牌', '只看自己的两张手牌', '只看上一手输赢'], '人数、对手范围、公共牌', '人数、对手范围和公共牌共同改变当前胜率。'),
    quiz('random-table', '「vs 随机手牌」的表能直接当作决策依据吗？', ['能，胜率高就该打', '不能，真实范围和局面会变'], '不能，真实范围和局面会变', STARTING_LIMIT),
  ],
};

function gradeQuiz(chapter, selections) {
  const questions = QUIZZES[chapter];
  if (!questions) throw new Error('未知规则章节。');
  const answers = {};
  for (const q of questions) {
    const answer = selections[q.id];
    if (q.options.includes(answer)) answers[q.id] = { answer, correct: answer === q.answer };
  }
  const answered = Object.keys(answers).length, correct = Object.values(answers).filter(a => a.correct).length;
  return { answers, answered, correct, completed: answered === questions.length && correct === questions.length };
}

function createRulesProgress({ key = RULES_PROGRESS_KEY, getStorage = () => globalThis.localStorage } = {}) {
  let progress = { version: 1, chapters: {} }, persistent = true;
  try {
    const stored = JSON.parse(getStorage().getItem(key) || 'null');
    if (stored?.version === 1) for (const { id } of CHAPTERS) {
      const answers = stored.chapters?.[id]?.answers;
      if (answers && typeof answers === 'object') progress.chapters[id] = gradeQuiz(id, Object.fromEntries(Object.entries(answers).map(([qid, result]) => [qid, result?.answer])));
    }
  } catch { persistent = false; }
  return {
    get progress() { return progress; }, get persistent() { return persistent; }, key,
    submit(chapter, selections) {
      const result = gradeQuiz(chapter, selections);
      if (result.answered !== QUIZZES[chapter].length) throw new Error('请先回答本节全部小测。');
      progress = { ...progress, chapters: { ...progress.chapters, [chapter]: result } };
      try { getStorage().setItem(key, JSON.stringify(progress)); persistent = true; }
      catch { persistent = false; }
      return result;
    },
  };
}

  __exports['RULES_PROGRESS_KEY'] = RULES_PROGRESS_KEY;
  __exports['CHAPTERS'] = CHAPTERS;
  __exports['STREETS'] = STREETS;
  __exports['STREET_BOARD'] = STREET_BOARD;
  __exports['actionOrder'] = actionOrder;
  __exports['positionTable'] = positionTable;
  __exports['ACTION_SCENARIOS'] = ACTION_SCENARIOS;
  __exports['inspectAction'] = inspectAction;
  __exports['HAND_RANKINGS'] = HAND_RANKINGS;
  __exports['SEVEN_EXAMPLE'] = SEVEN_EXAMPLE;
  __exports['EQUITY_BOUNDARIES'] = EQUITY_BOUNDARIES;
  __exports['STARTING_HANDS'] = STARTING_HANDS;
  __exports['STARTING_SCOPE'] = STARTING_SCOPE;
  __exports['STARTING_LIMIT'] = STARTING_LIMIT;
  __exports['EQUITY_DEMOS'] = EQUITY_DEMOS;
  __exports['PEOPLE_EQUITIES'] = PEOPLE_EQUITIES;
  __exports['PEOPLE_EQUITY_NOTE'] = PEOPLE_EQUITY_NOTE;
  __exports['PEOPLE_READING'] = PEOPLE_READING;
  __exports['EQUITY_SOURCE'] = EQUITY_SOURCE;
  __exports['QUIZZES'] = QUIZZES;
  __exports['gradeQuiz'] = gradeQuiz;
  __exports['createRulesProgress'] = createRulesProgress;
  return __exports;
})();

// ---- js/rules-view.js ----
__m['js/rules-view.js'] = (() => {
  const { ACTION_NAMES: ACTION_NAMES, availableActions: availableActions, fmt: fmt } = __m['js/engine.js'];
  const { TOPICS: TOPICS } = __m['js/questions.js'];
  const { CHAPTERS: CHAPTERS, STREETS: STREETS, STREET_BOARD: STREET_BOARD, actionOrder: actionOrder, positionTable: positionTable, ACTION_SCENARIOS: ACTION_SCENARIOS, inspectAction: inspectAction, HAND_RANKINGS: HAND_RANKINGS, SEVEN_EXAMPLE: SEVEN_EXAMPLE, EQUITY_BOUNDARIES: EQUITY_BOUNDARIES, STARTING_HANDS: STARTING_HANDS, STARTING_SCOPE: STARTING_SCOPE, STARTING_LIMIT: STARTING_LIMIT, EQUITY_DEMOS: EQUITY_DEMOS, PEOPLE_EQUITIES: PEOPLE_EQUITIES, PEOPLE_READING: PEOPLE_READING, PEOPLE_EQUITY_NOTE: PEOPLE_EQUITY_NOTE, EQUITY_SOURCE: EQUITY_SOURCE, QUIZZES: QUIZZES, createRulesProgress: createRulesProgress } = __m['js/rules.js'];
  const __exports = {};

// The existing app supplies its real card/table renderers. All events stay local
// to this view; only the existing data-enter-topic button enters training.
function mountRules(root, { card, renderTable, escape, storageKey, getStorage }) {
  const progress = createRulesProgress({ key: storageKey, getStorage });
  const state = { chapter: 0, positionStage: 'preflop', positionStep: 0, smallBlindFolded: false, street: 0, scenario: 0, action: '', amount: ACTION_SCENARIOS[0].situation.minRaiseTo, hand: 0, showBest: false, demo: 0, demoStreet: 0, people: 0, selections: {}, quizMessage: '' };
  for (const { id } of CHAPTERS) state.selections[id] = Object.fromEntries(Object.entries(progress.progress.chapters[id]?.answers || {}).map(([qid, result]) => [qid, result.answer]));
  const button = (key, value, label, selected = false) => `<button type="button" class="button secondary" data-rules-${key}="${value}" data-rules-focus="${key}-${value}" aria-pressed="${selected}">${label}</button>`;
  const cards = codes => codes.map(code => card(code)).join('');
  const publicCards = (board, count) => `<div class="rules-cards rules-board" role="group" aria-label="公共牌，共 ${count} 张">${Array.from({ length: 5 }, (_, i) => card(board[i], i >= count)).join('')}</div>`;
  const meter = (equity, label) => `<meter class="rules-meter" min="0" max="100" value="${parseFloat(equity)}" aria-label="${escape(label)}" aria-valuetext="${equity}">${equity}</meter>`;
  const foldedSeats = () => state.positionStage === 'flop' && state.smallBlindFolded ? ['SB'] : [];

  function positionsHTML() {
    const folded = foldedSeats(), order = actionOrder(state.positionStage, folded), active = order[state.positionStep];
    return `<p>六座位顺序：<strong>UTG 枪口 → HJ → CO → BTN 按钮 → SB 小盲 → BB 大盲</strong>。</p>
      <p>SB 强制 0.5 大盲、BB 强制 1 大盲（先贴钱，后说话）。翻牌前 UTG 先行动，BB 最后；翻牌后从按钮位左侧仍在局中的玩家先行动。</p>
      <div class="rules-controls" role="group" aria-label="对比翻前与翻后行动顺序">${button('position-stage', 'preflop', '翻牌前', state.positionStage === 'preflop')}${button('position-stage', 'flop', '翻牌后', state.positionStage === 'flop')}</div>
      ${state.positionStage === 'flop' ? `<label class="choice-label rules-fold"><input type="checkbox" data-rules-fold data-rules-focus="fold" ${state.smallBlindFolded ? 'checked' : ''}>假设 SB 已弃牌，观察谁先行动</label>` : ''}
      <div class="rules-table">${renderTable(positionTable(state.positionStage, active, folded), active)}</div>
      <ol class="rules-order" aria-label="当前行动顺序">${order.map((position, i) => `<li ${i === state.positionStep ? 'aria-current="step"' : ''}>${i + 1}. ${position}${i === state.positionStep ? ' · 当前' : ''}</li>`).join('')}</ol>
      <p class="rules-status" role="status">${state.positionStage === 'preflop' ? '翻牌前' : '翻牌后'}：第 ${state.positionStep + 1} / ${order.length} 位，当前行动 ${active}。${folded.length ? 'SB 已弃牌，从 BB 开始。' : ''}</p>
      <div class="rules-controls"><button class="button primary" data-rules-position-next data-rules-focus="position-next" ${state.positionStep === order.length - 1 ? 'disabled' : ''}>一步一步走 →</button><button class="button secondary" data-rules-position-reset data-rules-focus="position-reset">重新开始</button></div>
      <p class="rules-note">这里演示每轮的起始行动顺序；若有人加注，仍需补筹码的玩家还要继续回应。</p>`;
  }

  function streetsHTML() {
    const street = STREETS[state.street];
    return `<p>翻牌前 0 张 → 翻牌 3 张 → 转牌 4 张 → 河牌 5 张。翻牌一次发三张，转牌与河牌各发一张。</p>
      <ol class="rules-order" aria-label="四轮下注">${STREETS.map((item, i) => `<li ${i === state.street ? 'aria-current="step"' : ''}>${item.name} · ${item.count} 张</li>`).join('')}</ol>
      <div class="rules-felt">${publicCards(STREET_BOARD, street.count)}</div>
      <p class="rules-status" role="status">当前是第 ${state.street + 1} / 4 轮：${street.name}；共 ${street.count} 张公共牌。</p>
      <div class="rules-controls"><button class="button primary" data-rules-street-next data-rules-focus="street-next" ${state.street === 3 ? 'disabled' : ''}>${state.street === 0 ? '进入翻牌 · 发三张' : state.street === 3 ? '五张公共牌已发齐' : '发下一张 →'}</button><button class="button secondary" data-rules-street-reset data-rules-focus="street-reset">重新发牌</button></div>`;
  }

  function actionResultHTML() {
    if (!state.action) return '点击任一行动，查看合法性与原因。';
    const q = ACTION_SCENARIOS[state.scenario].situation;
    const { validation } = inspectAction(q, state.action, state.amount);
    const reasons = { fold: '弃牌退出此手；规则允许不代表教学建议。', check: '当前无需补筹码，可以过牌。', call: `补入 ${fmt(Math.min(q.toCall, q.stack))} BB，回应当前下注。`, bet: `本轮总投入 ${escape(state.amount)} BB，通过当前局面的金额校验。`, raise: `本轮加注到 ${escape(state.amount)} BB，通过当前局面的金额校验。` };
    return `<strong class="${validation.valid ? 'passed' : 'failed'}">${ACTION_NAMES[state.action]}：${validation.valid ? '合法' : '不合法'}</strong><p>${escape(validation.message)}${validation.valid ? `。${reasons[state.action]}` : ''}</p>`;
  }

  function actionsHTML() {
    const scenario = ACTION_SCENARIOS[state.scenario], q = scenario.situation, legal = availableActions(q);
    return `<p>弃牌：退出此手。过牌：仅当无需补筹码。跟注：仅当需要补筹码。下注：仅当本轮无人下注，且允许下注、仍有筹码。加注：已有下注、允许加注且筹码足够，并满足金额限制。</p>
      <p>完整加注不能低于最小加注额；不足最小额的全下由当前局面的筹码上限校验。金额表示<strong>本轮总投入，包含已投入筹码</strong>。</p>
      <div class="rules-controls" role="group" aria-label="选择行动局面">${ACTION_SCENARIOS.map((item, i) => button('scenario', i, item.title, i === state.scenario)).join('')}</div>
      <div class="rules-callout"><h3>${scenario.title}</h3><p>${scenario.description}</p><dl class="rules-facts"><div><dt>当前下注</dt><dd>${fmt(q.currentBet)} BB</dd></div><div><dt>你已投入</dt><dd>${fmt(q.heroCommitted)} BB</dd></div><div><dt>仍需跟注</dt><dd>${fmt(q.toCall)} BB</dd></div><div><dt>最低下注／加注到</dt><dd>${fmt(q.minRaiseTo)} BB</dd></div><div><dt>最多投入到</dt><dd>${fmt(q.maxRaiseTo)} BB</dd></div></dl></div>
      <label class="rules-amount-label" for="rules-amount">试填下注／加注总额（BB）</label><div class="input-unit rules-amount"><input type="number" inputmode="decimal" id="rules-amount" data-rules-focus="amount" step="0.5" value="${escape(state.amount)}" aria-describedby="rules-amount-help"><span>BB</span></div><p id="rules-amount-help" class="rules-note">可试填低于最小额或超出上限的金额，查看具体原因；练习室以 0.5 BB 为最小筹码单位。</p>
      <div class="rules-controls rules-actions" role="group" aria-label="五个行动均可点击查看判定">${Object.entries(ACTION_NAMES).map(([id, name]) => button('action', id, `${name}<small>${legal[id] ? '当前可选，金额另行校验' : '当前受限，点击看原因'}</small>`, state.action === id)).join('')}</div>
      <div id="rules-action-result" class="rules-callout" role="status" aria-live="polite">${actionResultHTML()}</div><p class="rules-note">本节只检查规则合法性；合法不等于最佳策略。</p>`;
  }

  function handsHTML() {
    const hand = HAND_RANKINGS[state.hand];
    const sevenCards = codes => codes.map(code => `<span class="rules-picked-card ${state.showBest && SEVEN_EXAMPLE.best.includes(code) ? 'is-best' : ''}">${card(code)}${state.showBest ? `<small>${SEVEN_EXAMPLE.best.includes(code) ? '✓ 入选' : '未入选'}</small>` : ''}</span>`).join('');
    return `<p>从大到小：${HAND_RANKINGS.map(item => item.name).join(' > ')}。</p>
      <ol class="rules-rankings" aria-label="十种牌型，按大小降序">${HAND_RANKINGS.map((item, i) => `<li>${button('hand', i, `<span>${i + 1}. ${item.name}</span>`, state.hand === i)}</li>`).join('')}</ol>
      <div class="rules-callout" role="status"><h3>第 ${state.hand + 1} 档 · ${hand.name}</h3><div class="rules-cards" role="group" aria-label="${hand.name}的五张示例牌">${cards(hand.cards)}</div><p>${hand.explanation}</p></div>
      <h3>7 选 5：只取最强五张</h3><p>从两张手牌与五张公共牌中选最强五张；可以使用零张、一张或两张手牌。</p>
      <div class="rules-seven"><div><h4>你的两张手牌</h4><div class="rules-cards" role="group" aria-label="七选五示例的手牌">${sevenCards(SEVEN_EXAMPLE.hole)}</div></div><div><h4>五张公共牌</h4><div class="rules-cards" role="group" aria-label="七选五示例的公共牌">${sevenCards(SEVEN_EXAMPLE.board)}</div></div></div>
      <button class="button primary" data-rules-best data-rules-focus="best" aria-pressed="${state.showBest}">${state.showBest ? '收起高亮' : '高亮最强五张'}</button><p class="rules-status" role="status">${state.showBest ? `${SEVEN_EXAMPLE.name}：${SEVEN_EXAMPLE.explanation}` : '先试着找出五张，再点击查看。'}</p>`;
  }

  function equityHTML() {
    const demo = EQUITY_DEMOS[state.demo], street = STREETS[state.demoStreet], equity = demo.equities[state.demoStreet], people = PEOPLE_EQUITIES[state.people];
    return `<ol class="rules-boundaries">${EQUITY_BOUNDARIES.map(text => `<li>${escape(text)}</li>`).join('')}</ol>
      <h3>5.1 · 起手牌强弱阶梯</h3><p>MEEPLE LAB 169 起手牌表 · 本任务书核定的 10 项节选<br><strong>${STARTING_SCOPE}</strong> · 胜率单位：%</p>
      <ol class="rules-ladder" aria-label="核定起手牌，按胜率降序">${STARTING_HANDS.map(([hand, value]) => `<li><strong>${hand}</strong><span class="bar" aria-hidden="true"><span style="width:${value}%"></span></span><span>${value}</span></li>`).join('')}</ol>
      <p class="rules-note">s 表示同花色，o 表示不同花色。阶梯按核定数字降序排列。</p><p class="rules-callout">${STARTING_LIMIT}</p>
      <h3>5.2 · 公共牌改变胜率</h3><div class="rules-controls" role="group" aria-label="选择胜率演示">${EQUITY_DEMOS.map((item, i) => button('demo', i, `${item.id} · ${item.title}`, state.demo === i)).join('')}</div>
      <div class="rules-matchup"><h4>演示 ${demo.id} · ${demo.matchup}</h4><div class="rules-versus"><div><p>第一视角</p><div class="rules-cards" role="group" aria-label="第一视角手牌">${cards(demo.hero)}</div></div><strong>vs</strong><div><p>对手</p><div class="rules-cards" role="group" aria-label="对手手牌">${cards(demo.villain)}</div></div></div>
      <div class="rules-felt">${publicCards(demo.board, street.count)}</div>
      <div class="rules-equity-status" role="status" aria-live="polite"><span>${street.name} · 第一视角胜率</span><strong data-rules-equity>${equity}</strong>${meter(equity, '当前第一视角胜率')}<p>${demo.readings[state.demoStreet]}</p></div>
      <div class="rules-controls"><button class="button primary" data-rules-demo-next data-rules-focus="demo-next" ${state.demoStreet === demo.equities.length - 1 ? 'disabled' : ''}>发下一张 →</button><button class="button secondary" data-rules-demo-reset data-rules-focus="demo-reset">回到翻牌前</button></div>
      <p class="rules-note">${demo.id === 'C' ? '演示 C 仅提供翻牌前数据。' : '翻牌一次发三张，随后每次发一张。'}</p></div>
      <h3>5.3 · 人数的影响（AA 为例）</h3><div class="rules-controls" role="group" aria-label="选择对手人数">${PEOPLE_EQUITIES.map((item, i) => button('people', i, `vs ${item.opponents} 家 · ${item.equity}`, state.people === i)).join('')}</div>
      <div class="rules-equity-status" role="status"><span>AA vs ${people.opponents} 家</span><strong>${people.equity}</strong>${meter(people.equity, `AA 对 ${people.opponents} 家的胜率`)}</div><p>${PEOPLE_READING}</p><p class="rules-note">${PEOPLE_EQUITY_NOTE}</p>
      <aside class="rules-source" aria-label="胜率数据来源与口径"><h3>数据来源与口径</h3><p>起手牌阶梯引用用户提供的 MEEPLE LAB 169 起手牌表；对战演示与人数影响使用 R1 任务书核定值（2026-11-28），保留原始精度与口径。</p><p>${EQUITY_SOURCE}</p></aside>`;
  }

  function quizHTML(chapter) {
    const saved = progress.progress.chapters[chapter.id], selected = state.selections[chapter.id];
    return `<section class="rules-quiz" aria-labelledby="rules-quiz-title"><h3 id="rules-quiz-title">本节小测 · ${QUIZZES[chapter.id].length} 题</h3><p>全部答对即标记本节完成，可反复作答。此处仅记录规则学习进度，不计入训练次数或报告。</p>
      <form id="rules-quiz" novalidate>${QUIZZES[chapter.id].map((q, i) => `<fieldset class="form-step"><legend>${i + 1}. ${q.prompt}</legend><div class="choice-list">${q.options.map((option, j) => `<label class="choice-label"><input type="radio" name="${q.id}" value="${escape(option)}" data-rules-quiz-option data-rules-focus="quiz-${q.id}-${j}" ${selected[q.id] === option ? 'checked' : ''}>${escape(option)}</label>`).join('')}</div>${saved?.answers[q.id] ? `<p class="rules-answer ${saved.answers[q.id].correct ? 'passed' : 'failed'}">上次提交：${saved.answers[q.id].correct ? '答对' : `答错；正确答案：${escape(q.answer)}`}。${escape(q.explanation)}</p>` : ''}</fieldset>`).join('')}
      <button class="button primary" type="submit" data-rules-focus="quiz-submit">检查并保存小测</button><p id="rules-quiz-result" role="status" aria-live="polite" tabindex="-1">${escape(state.quizMessage) || (saved ? `上次答对 ${saved.correct} / ${QUIZZES[chapter.id].length} 题${saved.completed ? '，本节已完成。' : '，可以重答。'}` : '尚未提交本节小测。')}</p></form>
      <p class="rules-note" role="status">${progress.persistent ? '学习进度保存在当前浏览器。' : '进度暂存于本页；本地保存不可用，关闭或刷新后可能丢失。'}</p></section>`;
  }

  function render(focusKey) {
    const chapter = CHAPTERS[state.chapter], completed = CHAPTERS.filter(c => progress.progress.chapters[c.id]?.completed).length;
    root.innerHTML = `<div class="view-header"><div><div class="eyebrow">LEARN THE RULES</div><h1>规则入门</h1><p>从认识牌桌开始，再去练习决策。已完成 ${completed} / 5 节。</p></div></div>
      <nav class="rules-chapters" aria-label="规则入门五节导航">${CHAPTERS.map((c, i) => `<button type="button" data-rules-chapter="${i}" data-rules-focus="chapter-${i}" ${i === state.chapter ? 'aria-current="step"' : ''}><span>${i + 1}. ${c.title}</span><small>${progress.progress.chapters[c.id]?.completed ? '✓ 已完成' : '待学习'}</small></button>`).join('')}</nav>
      <article class="rules-lesson panel" aria-labelledby="rules-chapter-title"><div class="eyebrow">${state.chapter === 4 ? '教学参考 · 核定数据演示' : '规则事实'}</div><h2 id="rules-chapter-title" tabindex="-1">第 ${state.chapter + 1} 节 · ${chapter.title}</h2>${[positionsHTML, streetsHTML, actionsHTML, handsHTML, equityHTML][state.chapter]()}${quizHTML(chapter)}
      <div class="rules-controls rules-lesson-footer"><button class="button secondary" data-rules-chapter="${state.chapter - 1}" data-rules-focus="previous" ${state.chapter === 0 ? 'disabled' : ''}>← 上一节</button><button class="button secondary" data-rules-chapter="${state.chapter + 1}" data-rules-focus="next" ${state.chapter === 4 ? 'disabled' : ''}>下一节 →</button><button class="button primary" data-enter-topic="${chapter.topic}">去练${TOPICS[chapter.topic]} ↗</button></div></article>`;
    if (focusKey) {
      const target = root.querySelector(`[data-rules-focus="${focusKey}"]`);
      (target && !target.disabled ? target : root.querySelector('#rules-chapter-title'))?.focus({ preventScroll: true });
    }
  }

  function onClick(event) {
    const target = event.target.closest('button');
    if (!target || target.disabled) return;
    const d = target.dataset, focus = d.rulesFocus;
    if (d.rulesChapter !== undefined) {
      const next = Number(d.rulesChapter);
      if (!Number.isInteger(next) || !CHAPTERS[next]) return;
      state.chapter = next; state.quizMessage = ''; render();
      const heading = root.querySelector('#rules-chapter-title');
      heading?.focus({ preventScroll: true }); heading?.scrollIntoView({ block: 'start' }); return;
    }
    if (d.rulesPositionStage !== undefined) { state.positionStage = d.rulesPositionStage; state.positionStep = 0; }
    else if (d.rulesPositionNext !== undefined) state.positionStep = Math.min(state.positionStep + 1, actionOrder(state.positionStage, foldedSeats()).length - 1);
    else if (d.rulesPositionReset !== undefined) state.positionStep = 0;
    else if (d.rulesStreetNext !== undefined) state.street = Math.min(3, state.street + 1);
    else if (d.rulesStreetReset !== undefined) state.street = 0;
    else if (d.rulesScenario !== undefined) { state.scenario = Number(d.rulesScenario); state.action = ''; state.amount = ACTION_SCENARIOS[state.scenario].situation.minRaiseTo; }
    else if (d.rulesAction !== undefined) state.action = d.rulesAction;
    else if (d.rulesHand !== undefined) state.hand = Number(d.rulesHand);
    else if (d.rulesBest !== undefined) state.showBest = !state.showBest;
    else if (d.rulesDemo !== undefined) { state.demo = Number(d.rulesDemo); state.demoStreet = 0; }
    else if (d.rulesDemoNext !== undefined) state.demoStreet = Math.min(state.demoStreet + 1, EQUITY_DEMOS[state.demo].equities.length - 1);
    else if (d.rulesDemoReset !== undefined) state.demoStreet = 0;
    else if (d.rulesPeople !== undefined) state.people = Number(d.rulesPeople);
    else return;
    render(focus);
  }

  function onChange(event) {
    const target = event.target;
    if (target.dataset.rulesFold !== undefined) { state.smallBlindFolded = target.checked; state.positionStep = 0; render('fold'); }
    if (target.dataset.rulesQuizOption !== undefined) state.selections[CHAPTERS[state.chapter].id][target.name] = target.value;
  }
  function onInput(event) {
    if (event.target.id !== 'rules-amount') return;
    state.amount = event.target.value;
    root.querySelector('#rules-action-result').innerHTML = actionResultHTML();
  }
  function onSubmit(event) {
    if (event.target.id !== 'rules-quiz') return;
    event.preventDefault();
    const chapter = CHAPTERS[state.chapter];
    for (const q of QUIZZES[chapter.id]) state.selections[chapter.id][q.id] = event.target.querySelector(`[name="${q.id}"]:checked`)?.value;
    try {
      const result = progress.submit(chapter.id, state.selections[chapter.id]);
      state.quizMessage = `答对 ${result.correct} / ${QUIZZES[chapter.id].length} 题${result.completed ? '，本节已完成。' : '，看看解析再试一次。'}`;
    } catch (error) { state.quizMessage = error.message; }
    render(); root.querySelector('#rules-quiz-result')?.focus({ preventScroll: true });
  }
  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  root.addEventListener('input', onInput);
  root.addEventListener('submit', onSubmit);
  render();
  return { render, get progress() { return progress.progress; } };
}

  __exports['mountRules'] = mountRules;
  return __exports;
})();

// ---- js/play-engine.js ----
__m['js/play-engine.js'] = (() => {
  const { FULL_DECK: FULL_DECK, shuffle: shuffle, makeRng: makeRng, seedFromText: seedFromText, cardLabel: cardLabel } = __m['js/cards.js'];
  const { scoreBest: scoreBest, bestFive: bestFive, categoryOf: categoryOf, compareScores: compareScores } = __m['js/evaluator.js'];
  const __exports = {};
// Head-up no-limit hold'em state machine for the H1 play mode.
// Rules follow the H1 task book §3: button = small blind, button acts first preflop,
// big blind acts first after the flop, 0.5 BB chip unit, no rake, no ante.

const START_STACK = 100;
const SMALL_BLIND = 0.5;
const BIG_BLIND = 1;
const STREETS = ['preflop', 'flop', 'turn', 'river'];
const STREET_NAMES = { preflop: '翻牌前', flop: '翻牌', turn: '转牌', river: '河牌' };
const STREET_CARDS = { preflop: 0, flop: 3, turn: 4, river: 5 };

const round2 = n => Math.round(n * 100) / 100;
const roundHalf = n => Math.round(n * 2) / 2;
const opponent = seat => (seat === 'hero' ? 'ai' : 'hero');
const positionOf = (state, seat) => (state.sbSeat === seat ? 'SB' : 'BB');

function createHand({ handNo = 1, button = 'hero', stacks = { hero: START_STACK, ai: START_STACK }, seed = 'h1' } = {}) {
  const rng = makeRng(seedFromText(`${seed}:${handNo}`));
  const deck = shuffle(FULL_DECK, rng);
  const hole = { hero: [deck[0], deck[2]], ai: [deck[1], deck[3]] };
  const sbSeat = button, bbSeat = opponent(button);
  const rest = { hero: stacks.hero, ai: stacks.ai };
  rest[sbSeat] = roundHalf(rest[sbSeat] - SMALL_BLIND);
  rest[bbSeat] = roundHalf(rest[bbSeat] - BIG_BLIND);
  return {
    handNo, seed, button, sbSeat, bbSeat,
    street: 'preflop', board: [], deck: deck.slice(4),
    hole, stacks: rest,
    pot: roundHalf(SMALL_BLIND + BIG_BLIND),
    streetInvested: { [sbSeat]: SMALL_BLIND, [bbSeat]: BIG_BLIND },
    currentBet: BIG_BLIND, lastRaiseSize: BIG_BLIND, raiseCount: 0,
    acted: { hero: false, ai: false },
    toAct: sbSeat, actions: [], finished: false, result: null,
    startStacks: { ...stacks },
  };
}

function legalFor(state, seat) {
  const toCallRaw = round2(state.currentBet - state.streetInvested[seat]);
  const stack = state.stacks[seat];
  const toCall = Math.min(toCallRaw, stack);
  const maxRaiseTo = roundHalf(state.streetInvested[seat] + stack);
  const minRaiseTo = Math.min(roundHalf(state.currentBet + state.lastRaiseSize), maxRaiseTo);
  const opponentAllIn = state.seats
    ? state.seats.some(other => other !== seat && !state.folded[other] && state.stacks[other] === 0)
    : state.stacks[opponent(seat)] === 0;
  const canBet = !opponentAllIn && state.currentBet === 0 && stack > 0;
  const canRaise = !opponentAllIn && state.currentBet > 0 && stack > toCallRaw && stack > 0;
  return {
    fold: true,
    check: toCallRaw === 0,
    call: toCallRaw > 0 && stack > 0,
    bet: canBet,
    raise: canRaise,
    toCall,
    toCallRaw,
    pot: state.pot,
    stack,
    minRaiseTo,
    maxRaiseTo,
    allInCall: toCallRaw >= stack,
    requiredEquity: toCallRaw > 0 ? round2(toCallRaw / (state.pot + toCallRaw)) : 0,
  };
}

function validatePlayAction(state, seat, decision) {
  if (state.finished) return { valid: false, message: '本手已经结束。' };
  if (state.toAct !== seat) return { valid: false, message: '还没轮到你行动。' };
  const legal = legalFor(state, seat);
  const { action } = decision;
  if (!['fold', 'check', 'call', 'bet', 'raise'].includes(action)) return { valid: false, message: '请选择一个行动。' };
  if (!legal[action]) {
    const reasons = {
      check: `还需跟注 ${legal.toCall} BB，不能过牌。`,
      call: '无需补筹码，请选择过牌。',
      bet: '当前已有人下注，不能直接下注。',
      raise: '当前没有可加注的空间（对手已全下或你没有更多筹码）。',
    };
    return { valid: false, message: reasons[action] || '这个行动当前不合法。' };
  }
  if (action === 'bet' || action === 'raise') {
    if (decision.amount === '' || decision.amount == null || !Number.isFinite(Number(decision.amount))) return { valid: false, message: '请填写下注或加注总额。' };
    const total = Number(decision.amount);
    if (Math.abs(total * 2 - Math.round(total * 2)) > 1e-8) return { valid: false, message: '筹码单位为 0.5 BB，请输入 0.5 的整数倍。' };
    if (total > legal.maxRaiseTo) return { valid: false, message: `超过筹码上限，最多到 ${legal.maxRaiseTo} BB。` };
    if (total <= state.currentBet) return { valid: false, message: `加注总额必须高于当前 ${state.currentBet} BB。` };
    if (total < legal.minRaiseTo && total !== legal.maxRaiseTo) return { valid: false, message: `最小加注到 ${legal.minRaiseTo} BB；低于最小额只允许全下。` };
  }
  return { valid: true };
}

function logAction(state, seat, action, amount, extra = {}) {
  state.actions.push({
    seat, street: state.street, action,
    amount: amount == null ? null : roundHalf(amount),
    pot: state.pot, board: state.board.slice(), ...extra,
  });
}

function commit(state, seat, amount) {
  const paid = roundHalf(Math.min(amount, state.stacks[seat]));
  state.stacks[seat] = roundHalf(state.stacks[seat] - paid);
  state.streetInvested[seat] = roundHalf(state.streetInvested[seat] + paid);
  state.pot = round2(state.pot + paid);
  return paid;
}

function applyAction(state, seat, decision) {
  const validation = validatePlayAction(state, seat, decision);
  if (!validation.valid) throw new Error(validation.message);
  const next = structuredClone(state);
  const other = opponent(seat);
  next.actions = state.actions.map(a => ({ ...a }));

  if (decision.action === 'fold') {
    logAction(next, seat, 'fold', null);
    return finishByFold(next, other, seat);
  }

  if (decision.action === 'check') {
    next.acted[seat] = true;
    logAction(next, seat, 'check', null);
  } else if (decision.action === 'call') {
    const legal = legalFor(state, seat);
    commit(next, seat, legal.toCallRaw);
    next.acted[seat] = true;
    logAction(next, seat, 'call', legal.toCallRaw, { allIn: next.stacks[seat] === 0 });
  } else {
    const total = Number(decision.amount);
    const add = round2(total - state.streetInvested[seat]);
    commit(next, seat, add);
    const raiseSize = round2(total - state.currentBet);
    next.currentBet = roundHalf(total);
    next.lastRaiseSize = raiseSize > 0 ? raiseSize : state.lastRaiseSize;
    next.raiseCount = state.raiseCount + 1;
    next.acted[seat] = true;
    next.acted[other] = false;
    logAction(next, seat, decision.action, total, { allIn: next.stacks[seat] === 0 });
  }

  const otherToCall = round2(next.currentBet - next.streetInvested[other]);
  const someoneAllIn = next.stacks.hero === 0 || next.stacks.ai === 0;

  if ((next.acted[other] && otherToCall === 0) || (someoneAllIn && otherToCall === 0)) {
    return closeStreet(next);
  }
  next.toAct = other;
  return next;
}

function closeStreet(state) {
  const next = structuredClone(state);
  next.actions = state.actions.map(a => ({ ...a }));
  if (next.street === 'river') return showdown(next);

  const someoneAllIn = next.stacks.hero === 0 || next.stacks.ai === 0;
  next.street = STREETS[STREETS.indexOf(next.street) + 1];
  const target = STREET_CARDS[next.street];
  while (next.board.length < target && next.deck.length) next.board.push(next.deck.shift());
  next.currentBet = 0;
  next.lastRaiseSize = BIG_BLIND;
  next.raiseCount = 0;
  next.streetInvested = { hero: 0, ai: 0 };
  next.acted = { hero: false, ai: false };
  next.toAct = next.bbSeat;

  if (someoneAllIn) {
    // No more betting possible: deal the rest of the board and go to showdown.
    while (next.board.length < 5 && next.deck.length) next.board.push(next.deck.shift());
    return showdown(next);
  }
  return next;
}

function bestFiveOf(hole, board) {
  if (board.length < 3) return null;
  return bestFive([...hole, ...board]);
}

function showdown(state) {
  const next = structuredClone(state);
  next.actions = state.actions.map(a => ({ ...a }));
  const heroCards = [...next.hole.hero, ...next.board];
  const aiCards = [...next.hole.ai, ...next.board];
  const heroScore = scoreBest(heroCards);
  const aiScore = scoreBest(aiCards);
  const cmp = compareScores(heroScore, aiScore);
  const pot = next.pot;
  let winner, heroGain;
  if (cmp > 0) { winner = 'hero'; heroGain = pot; }
  else if (cmp < 0) { winner = 'ai'; heroGain = 0; }
  else {
    winner = 'split';
    const half = roundHalf(pot / 2);
    heroGain = Math.min(half, pot);
  }
  next.stacks.hero = round2(next.stacks.hero + heroGain);
  next.stacks.ai = round2(next.stacks.ai + (pot - heroGain));
  next.finished = true;
  next.toAct = null;
  next.result = {
    type: 'showdown', winner, pot,
    heroDelta: round2(next.stacks.hero - next.startStacks.hero),
    aiDelta: round2(next.stacks.ai - next.startStacks.ai),
    heroCategory: categoryOf(heroScore), aiCategory: categoryOf(aiScore),
    heroBest: bestFiveOf(next.hole.hero, next.board),
    aiBest: bestFiveOf(next.hole.ai, next.board),
  };
  return next;
}

function finishByFold(state, winner, folder) {
  const next = structuredClone(state);
  next.actions = state.actions.map(a => ({ ...a }));
  next.stacks[winner] = round2(next.stacks[winner] + next.pot);
  next.finished = true;
  next.toAct = null;
  next.result = {
    type: 'fold', winner, pot: next.pot, foldedBy: folder,
    heroDelta: round2(next.stacks.hero - next.startStacks.hero),
    aiDelta: round2(next.stacks.ai - next.startStacks.ai),
    heroBest: null, aiBest: null,
  };
  return next;
}

const handPositionOf = positionOf;

// Human-readable trace of the hand so far, used by the result panel.
function actionTrace(state) {
  return state.actions.map(entry => {
    const who = entry.seat === 'hero' ? '你' : 'AI';
    const name = { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注到', raise: '加注到' }[entry.action] || entry.action;
    return `${STREET_NAMES[entry.street]} · ${who} ${name}${entry.amount == null ? '' : ` ${entry.amount} BB`}`;
  });
}

function boardLabel(board) {
  return board.map(cardLabel).join(' ');
}

  __exports['START_STACK'] = START_STACK;
  __exports['SMALL_BLIND'] = SMALL_BLIND;
  __exports['BIG_BLIND'] = BIG_BLIND;
  __exports['STREETS'] = STREETS;
  __exports['STREET_NAMES'] = STREET_NAMES;
  __exports['STREET_CARDS'] = STREET_CARDS;
  __exports['createHand'] = createHand;
  __exports['legalFor'] = legalFor;
  __exports['validatePlayAction'] = validatePlayAction;
  __exports['applyAction'] = applyAction;
  __exports['handPositionOf'] = handPositionOf;
  __exports['actionTrace'] = actionTrace;
  __exports['boardLabel'] = boardLabel;
  return __exports;
})();

// ---- js/play-session.js ----
__m['js/play-session.js'] = (() => {
  const { createHand: createHand, legalFor: legalFor, applyAction: applyAction, validatePlayAction: validatePlayAction, STREET_NAMES: STREET_NAMES, actionTrace: actionTrace, START_STACK: START_STACK } = __m['js/play-engine.js'];
  const { preflopAction: preflopAction, postflopAction: postflopAction, createEquityCache: createEquityCache, HERO_RANGE_COMBOS: HERO_RANGE_COMBOS } = __m['js/ai.js'];
  const { makeRng: makeRng, seedFromText: seedFromText } = __m['js/cards.js'];
  const { equityVsRange: equityVsRange } = __m['js/equity.js'];
  const __exports = {};
// Session controller for the head-up play mode: owns the current hand, drives the AI,
// and produces the per-hand record that goes to IndexedDB (store: playHands).

function createSession({ seed = 'h1-session', button = 'hero', handNo = 1, equityCache = createEquityCache() } = {}) {
  const getEquity = equityCache;
  const hands = [];
  let hand = createHand({ handNo, button, stacks: { hero: START_STACK, ai: START_STACK }, seed });
  let handStartedAt = Date.now();
  let handSaved = false;
  const reasons = new Map(); // action index → { reason, equity }

  const opponentRange = HERO_RANGE_COMBOS;

  function positionOf(seat) {
    return hand.sbSeat === seat ? 'SB' : 'BB';
  }

  function recordAction(extra) {
    const last = hand.actions[hand.actions.length - 1];
    if (last) Object.assign(last, extra);
  }

  return {
    get hand() { return hand; },
    get hands() { return hands; },
    get position() { return positionOf('hero'); },
    legal(seat = 'hero') { return legalFor(hand, seat); },
    needsAi() { return !hand.finished && hand.toAct === 'ai'; },
    heroToAct() { return !hand.finished && hand.toAct === 'hero'; },

    validate(decision) { return validatePlayAction(hand, 'hero', decision); },

    heroAct(decision) {
      const validation = validatePlayAction(hand, 'hero', decision);
      if (!validation.valid) return { ok: false, message: validation.message };
      const before = legalFor(hand, 'hero');
      hand = applyAction(hand, 'hero', decision);
      recordAction({
        by: 'hero',
        legalBefore: {
          toCall: before.toCallRaw, pot: before.pot, minRaiseTo: before.minRaiseTo,
          maxRaiseTo: before.maxRaiseTo, requiredEquity: before.requiredEquity,
          check: before.check, call: before.call, bet: before.bet, raise: before.raise,
        },
      });
      return { ok: true };
    },

    aiTurn() {
      if (hand.finished || hand.toAct !== 'ai') return null;
      const started = performance.now();
      const legal = legalFor(hand, 'ai');
      const rng = makeRng(seedFromText(JSON.stringify([seed, hand.handNo, hand.street, hand.actions.length, 'action'])));
      let decision, equity = null;
      if (hand.street === 'preflop') {
        decision = preflopAction({
          position: positionOf('ai'), hole: hand.hole.ai, currentBet: hand.currentBet,
          streetInvested: hand.streetInvested.ai, stackLeft: hand.stacks.ai,
          raiseCount: hand.raiseCount, rng, canRaise: legal.raise, toCall: legal.toCallRaw,
        });
      } else {
        const sampled = getEquity({ seed, handNo: hand.handNo, hole: hand.hole.ai, board: hand.board, street: hand.street, iterations: 3000 });
        equity = sampled.equity;
        decision = postflopAction({
          street: hand.street, pot: legal.pot, toCall: legal.toCallRaw, currentBet: hand.currentBet,
          streetInvested: hand.streetInvested.ai, stackLeft: hand.stacks.ai, equity, rng, canBet: legal.bet, canRaise: legal.raise,
        });
      }
      const elapsedMs = Math.round((performance.now() - started) * 10) / 10;
      const chosen = { action: decision.action, amount: decision.amount };
      let reason = decision.reason;
      if (chosen.action === 'raise' || chosen.action === 'bet') {
        if (chosen.amount < legal.minRaiseTo) {
          chosen.amount = legal.minRaiseTo;
          reason += `（受最小加注限制，改为 ${chosen.amount} BB）`;
        } else if (chosen.amount > legal.maxRaiseTo) {
          chosen.amount = legal.maxRaiseTo;
          reason += `（受筹码上限限制，改为 ${chosen.amount} BB）`;
        }
      }
      const validation = validatePlayAction(hand, 'ai', chosen);
      const fallback = validation.valid ? null : validation.message;
      if (fallback) {
        chosen.action = legal.toCall > 0 ? 'call' : 'check';
        chosen.amount = null;
        reason = `原计划无法执行：${fallback}；实际${chosen.action === 'call' ? `跟注 ${legal.toCall} BB` : '过牌'}`;
      } else if (chosen.amount != null) {
        reason += `；实际${chosen.action === 'raise' ? '加注到' : '下注到'} ${chosen.amount} BB`;
      }
      hand = applyAction(hand, 'ai', chosen);
      recordAction({ by: 'ai', reason, equity, elapsedMs, position: positionOf('ai') });
      reasons.set(hand.actions.length - 1, { reason, equity });
      return { decision: chosen, reason, equity, elapsedMs, fallback };
    },

    // Equity of the human hand against the AI's plausible range, for teaching display.
    heroEquityOnDemand(iterations = 3000) {
      const sampled = equityVsRange({ hole: hand.hole.hero, board: hand.board, range: opponentRange, iterations, rng: makeRng(seedFromText(JSON.stringify([seed, hand.handNo, hand.street, hand.board, 'hero-equity']))) });
      return sampled;
    },

    finishRecord() {
      if (!hand.finished || handSaved) return null;
      handSaved = true;
      const record = {
        id: `play-${hand.handNo}-${seed}-${Date.now()}`,
        kind: 'play-hand', seed, handNo: hand.handNo, button: hand.button,
        street: hand.street, board: hand.board, hole: hand.hole,
        result: hand.result, actions: hand.actions,
        net: { hero: 0, ai: 0 },
        createdAt: new Date(handStartedAt).toISOString(),
        startedAt: new Date(handStartedAt).toISOString(),
        finishedAt: new Date().toISOString(),
        notes: '单挑练习：每手双方各 100 BB，盲注 0.5/1；AI 为启发式+实时胜率，非 GTO。',
      };
      hands.push(record);
      return record;
    },

    nextHand() {
      const button = hand.button === 'hero' ? 'ai' : 'hero';
      hand = createHand({ handNo: hand.handNo + 1, button, stacks: { hero: START_STACK, ai: START_STACK }, seed });
      handStartedAt = Date.now();
      handSaved = false;
      reasons.clear();
      return hand;
    },

    streetName() { return STREET_NAMES[hand.street] || ''; },
    trace() { return actionTrace(hand); },
    sessionNet() {
      const done = hands.reduce((acc, h) => ({ hero: acc.hero + h.result.heroDelta, ai: acc.ai + h.result.aiDelta }), { hero: 0, ai: 0 });
      if (hand.finished && !hands.some(h => h.handNo === hand.handNo)) {
        return { hero: done.hero + hand.result.heroDelta, ai: done.ai + hand.result.aiDelta };
      }
      return done;
    },
  };
}

  __exports['createSession'] = createSession;
  return __exports;
})();

// ---- js/play-view.js ----
__m['js/play-view.js'] = (() => {
  const { createSession: createSession } = __m['js/play-session.js'];
  const { STREET_NAMES: STREET_NAMES } = __m['js/play-engine.js'];
  const { cardLabel: cardLabel, isRed: isRed } = __m['js/cards.js'];
  const __exports = {};
// H1-1 interface: head-up table against one AI, with live equity on demand.

const ACTION_NAMES = { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注', raise: '加注' };
const POSITION_NAMES = { SB: '按钮位 · 小盲', BB: '大盲' };

function mountPlay(root, { escape, fmt, onFinish } = {}) {
  let session = createSession({ seed: `poker-lab-${Date.now()}` });
  const ui = { selected: null, amount: '', message: '', showReasons: true, equity: null, thinking: false, saving: false };

  const hand = () => session.hand;

  function card(code, extra = '') {
    if (!code) return '<span class="card empty" aria-hidden="true">♠</span>';
    const label = code[0] === 'T' ? '10' : code[0];
    const suit = { s: '♠', h: '♥', d: '♦', c: '♣' }[code[1]];
    return `<span class="card ${isRed(code) ? 'red' : ''} ${extra}" role="img" aria-label="${label}${suit}"><span>${label}</span><span class="suit">${suit}</span><span class="pip" aria-hidden="true">${suit}</span></span>`;
  }
  const back = () => '<span class="card play-back" role="img" aria-label="AI 手牌（暗牌）"></span>';

  function scoreHTML() {
    const net = session.sessionNet();
    const cls = net.hero > 0 ? 'passed' : net.hero < 0 ? 'failed' : '';
    return `<div class="play-scores">
      <div><span>本场净胜负</span><strong class="${cls}">${net.hero > 0 ? '+' : ''}${fmt(net.hero)} BB</strong></div>
      <div><span>手数</span><strong>第 ${hand().handNo} 手</strong></div>
      <div><span>位置</span><strong>${POSITION_NAMES[session.position] || '—'}</strong></div>
      <div><span>当前街</span><strong>${STREET_NAMES[hand().street] || '—'}</strong></div>
    </div>`;
  }

  function tableHTML() {
    const state = hand();
    const legal = session.legal();
    const aiBest = state.finished && state.result?.aiBest ? new Set(state.result.aiBest) : null;
    const heroBest = state.finished && state.result?.heroBest ? new Set(state.result.heroBest) : null;
    const boardCards = Array.from({ length: 5 }, (_, i) => state.board[i]
      ? card(state.board[i], state.board[i] && heroBest?.has(state.board[i]) ? 'best-five' : '')
      : card(null)).join('');
    return `<div class="play-table">
      <div class="play-seat">
        <div class="play-seat-head"><span class="play-avatar">AI</span><div><strong>对手（${POSITION_NAMES[state.sbSeat === 'ai' ? 'SB' : 'BB']}）</strong><small>剩余 ${fmt(state.stacks.ai)} BB</small></div></div>
        <div class="play-hole">${state.finished ? state.hole.ai.map(c => card(c, aiBest?.has(c) ? 'best-five' : '')).join('') : `${back()}${back()}`}</div>
      </div>
      <div class="play-center">
        <div class="play-pot">底池 <strong>${fmt(state.pot)}</strong> <small>BB</small></div>
        <div class="community play-board" role="group" aria-label="公共牌">${boardCards}</div>
        <div class="play-meta">${state.finished ? '本手结束' : `${STREET_NAMES[state.street]} · 需补 ${fmt(legal.toCallRaw)} BB${legal.toCallRaw > 0 ? ` · 底池赔率要求 ${Math.round(legal.requiredEquity * 100)}%` : ''}`}</div>
        ${ui.thinking ? '<div class="play-thinking" role="status">AI 思考中…</div>' : ''}
      </div>
      <div class="play-seat play-hero-seat">
        <div class="play-seat-head"><span class="play-avatar hero">你</span><div><strong>你的手牌（${POSITION_NAMES[session.position]}）</strong><small>剩余 ${fmt(state.stacks.hero)} BB</small></div></div>
        <div class="play-hole">${state.hole.hero.map(c => card(c, heroBest?.has(c) ? 'best-five' : '')).join('')}</div>
      </div>
      <div class="play-log-block">
        <div class="play-log-head"><strong>行动轨迹</strong><label class="play-toggle"><input type="checkbox" data-play-reasons ${ui.showReasons ? 'checked' : ''}>显示 AI 理由</label></div>
        <ol class="play-log">${state.actions.length ? state.actions.map((a, i) => logItem(a, i)).join('') : '<li class="play-log-empty">盲注已放入底池，轮到你行动。</li>'}</ol>
      </div>
    </div>`;
  }

  function logItem(action, index) {
    const who = action.seat === 'hero' ? '你' : 'AI';
    const name = ACTION_NAMES[action.action] || action.action;
    const amount = action.amount == null ? '' : ` 到 ${fmt(action.amount)} BB`;
    const reason = action.reason && ui.showReasons ? `<small class="play-reason">${escape(action.reason)}</small>` : '';
    return `<li class="play-log-item ${action.seat}"><span class="play-log-street">${STREET_NAMES[action.street]}</span><strong>${who}</strong> ${name}${amount}${reason}</li>`;
  }

  function actionPanelHTML() {
    const state = hand();
    if (state.finished) return resultHTML();
    if (!session.heroToAct()) return `<div class="decision-title"><h2>等对手行动</h2><small>${STREET_NAMES[state.street]}</small></div><p class="field-note">现在是 AI 的回合，它的动作会立刻出现在左侧轨迹里。</p>`;
    const legal = session.legal();
    const aggressive = state.currentBet > 0 ? 'raise' : 'bet';
    const selected = ui.selected;
    const options = [
      { id: 'fold', name: '弃牌', detail: '退出本手' },
      { id: 'check', name: '过牌', detail: legal.check ? '无需补筹码' : `还需跟注 ${fmt(legal.toCall)} BB` },
      { id: 'call', name: '跟注', detail: legal.call ? `${fmt(legal.toCall)} BB` : state.stacks.hero === 0 ? '你没有更多筹码' : '无需补筹码' },
      { id: aggressive, name: aggressive === 'raise' ? '加注' : '下注', detail: legal[aggressive] ? '自定尺寸' : state.stacks.ai === 0 ? '对手已全下' : '你没有更多筹码' },
    ];
    const equity = ui.equity;
    return `<div class="decision-title"><h2>你的行动</h2><small><i class="live-dot"></i>第 ${state.handNo} 手 · ${STREET_NAMES[state.street]}</small></div>
      <div class="actions play-actions" role="group" aria-label="行动选择">
        ${options.map(o => `<button type="button" class="action-button" data-play-action="${o.id}" aria-pressed="${selected === o.id}" ${legal[o.id] ? '' : 'disabled'}>${o.name}<span>${o.detail}</span></button>`).join('')}
      </div>
      ${['bet', 'raise'].includes(selected) ? `<div class="raise-field"><label for="play-amount">${selected === 'raise' ? '加注到' : '下注'}（本轮总投入，含已下筹码）</label>
        <div class="input-unit"><input id="play-amount" type="number" inputmode="decimal" step="0.5" min="0.5" max="${legal.maxRaiseTo}" value="${escape(ui.amount || legal.minRaiseTo)}"><span>BB</span></div>
        <div class="field-note">最少到 ${fmt(legal.minRaiseTo)} BB · 最多 ${fmt(legal.maxRaiseTo)} BB（全下）</div></div>` : ''}
      <div class="form-error" id="play-error" role="alert" ${ui.message ? '' : 'hidden'}>${escape(ui.message)}</div>
      <button class="button primary submit-button" type="button" data-play-submit ${selected && !ui.thinking ? '' : 'disabled'}>确认${selected ? ACTION_NAMES[selected] : '行动'}<span aria-hidden="true">→</span></button>
      <div class="play-tools">
        <button class="button secondary" type="button" data-play-equity>${equity ? '重新估算胜率' : '看我的估算胜率'}</button>
        <span class="field-note">对 AI 的翻后范围做 3000 次抽样，只用于学习参考</span>
      </div>
      ${equity ? `<div class="play-equity" role="status"><strong>${Math.round(equity.equity * 100)}%</strong><span>你的手牌对 AI 范围${equity.method === 'exact' ? '（河牌精确枚举）' : '（3000 次抽样）'}；跟注需要 ${Math.round(legal.requiredEquity * 100)}%</span></div>` : ''}`;
  }

  function resultHTML() {
    const state = hand();
    const r = state.result;
    const won = r.winner === 'hero', lost = r.winner === 'ai';
    const headline = r.type === 'fold'
      ? `${r.foldedBy === 'hero' ? '你弃牌' : 'AI 弃牌'} · ${won ? '你赢' : 'AI 赢'} ${fmt(r.pot)} BB`
      : won ? `摊牌你赢 ${fmt(r.pot)} BB` : lost ? `摊牌 AI 赢 ${fmt(r.pot)} BB` : `摊牌平局 · 各取 ${fmt(r.pot / 2)} BB`;
    return `<div class="play-result">
      <div class="eyebrow">HAND OVER</div>
      <h2 class="${won ? 'passed' : lost ? 'failed' : ''}">${headline}</h2>
      <p class="play-result-line">本手你 ${r.heroDelta >= 0 ? '+' : ''}${fmt(r.heroDelta)} BB · AI ${r.aiDelta >= 0 ? '+' : ''}${fmt(r.aiDelta)} BB</p>
      ${r.type === 'showdown' ? `<p class="play-result-line">你：${escape(r.heroCategory)}${r.heroBest ? `（${r.heroBest.map(cardLabel).join(' ')}）` : ''}<br>AI：${escape(r.aiCategory)}${r.aiBest ? `（${r.aiBest.map(cardLabel).join(' ')}）` : ''}</p>` : ''}
      ${r.type === 'fold' ? `<p class="field-note">${r.foldedBy === 'ai' ? '对手弃牌' : '你已弃牌'}，底牌仅复盘可见</p>` : ''}
      <div class="play-result-actions">
        <button class="button primary" type="button" data-play-next>再来一手 →</button>
        <button class="button secondary" type="button" data-play-export>导出本场记录</button>
      </div>
      <p class="field-note">每手双方重置为 100 BB，按钮位轮流；本场净胜负累计在顶部。记录已写入本浏览器，导出后可交给教练复盘。</p>
    </div>`;
  }

  function render() {
    root.innerHTML = `<div class="view-header play-header"><div><div class="eyebrow">HEAD-UP TABLE</div><h1>打一局：你 vs 1 个 AI</h1><p>单挑、每人 100 BB、盲注 0.5 / 1。按钮位＝小盲，翻前先行动；翻后大盲先行动。</p></div>${scoreHTML()}<button class="button secondary" type="button" data-play-new ${ui.thinking ? 'disabled' : ''}>开始新的一场</button></div><p role="status">${escape(ui.message)}</p>
      <div class="play-grid">
        <article class="table-card">${tableHTML()}</article>
        <aside class="decision-card" aria-label="行动与结算">${ui.thinking ? '<div class="decision-title"><h2>AI 正在行动</h2></div><p class="field-note">它正在用蒙特卡洛算胜率，通常几十毫秒。</p>' : actionPanelHTML()}</aside>
      </div>
      <p class="field-note play-disclaimer">AI 是「范围表 + 实时胜率」的启发式对手：会跟牌、会弃牌、会在胜率高时下注，但它不读你的具体倾向、不是 GTO。它的每一步理由都可以打开查看，用来对照你自己的判断。</p>`;
  }

  function syncAmountFromInput() {
    const input = root.querySelector('#play-amount');
    if (input) ui.amount = input.value;
  }

  function afterHeroAction() {
    if (hand().finished) return finishHand();
    if (session.needsAi()) return runAi();
    ui.thinking = false;
    render();
  }

  function runAi() {
    ui.thinking = true;
    ui.message = '';
    render();
    setTimeout(() => {
      let guard = 0;
      try {
        while (session.needsAi() && guard++ < 12) session.aiTurn();
      } catch (error) {
        ui.thinking = false;
        ui.message = `AI 出错：${error.message}`;
        render();
        return;
      }
      ui.thinking = false;
      if (hand().finished) finishHand(); else render();
    }, 220);
  }

  function finishHand() {
    const record = session.finishRecord();
    ui.selected = null;
    ui.amount = '';
    ui.equity = null;
    render();
    if (record && onFinish) onFinish(record);
  }

  function exportSession() {
    const payload = {
      format: 'poker-lab-play-session', schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      note: '单挑练习记录：每手双方各 100 BB，盲注 0.5/1；AI 为启发式 + 实时胜率，非 GTO。筹码为虚拟筹码。',
      hands: session.hands,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `poker-lab-play-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    ui.message = session.hands.length ? `已导出 ${session.hands.length} 手记录。` : '还没有已完成的一手可以导出。';
    render();
  }

  root.addEventListener('click', event => {
    const actionButton = event.target.closest('[data-play-action]');
    if (actionButton) {
      if (actionButton.disabled || ui.thinking) return;
      ui.selected = actionButton.dataset.playAction;
      ui.message = '';
      const legal = session.legal();
      ui.amount = ui.amount || String(legal.minRaiseTo);
      render();
      return;
    }
    if (event.target.closest('[data-play-submit]')) {
      if (ui.thinking || !ui.selected) return;
      syncAmountFromInput();
      const legal = session.legal();
      const decision = { action: ui.selected, amount: ['bet', 'raise'].includes(ui.selected) ? ui.amount : null };
      const result = session.heroAct(decision);
      if (!result.ok) { ui.message = result.message; render(); return; }
      ui.selected = null;
      ui.equity = null;
      afterHeroAction();
      return;
    }
    if (event.target.closest('[data-play-equity]')) {
      const button = event.target.closest('[data-play-equity]');
      button.disabled = true;
      button.textContent = '计算中…';
      setTimeout(() => {
        try { ui.equity = session.heroEquityOnDemand(3000); }
        catch (error) { ui.message = `胜率计算失败：${error.message}`; }
        render();
      }, 30);
      return;
    }
    if (event.target.closest('[data-play-next]')) {
      session.nextHand();
      ui.selected = null; ui.amount = ''; ui.equity = null; ui.message = '';
      render();
      // The button alternates, so every other hand starts with the AI to act.
      if (session.needsAi()) runAi();
      return;
    }
    if (event.target.closest('[data-play-new]')) { if (!ui.thinking) reset(); return; }
    if (event.target.closest('[data-play-export]')) { exportSession(); return; }
  });

  root.addEventListener('change', event => {
    if (event.target.matches('[data-play-reasons]')) { ui.showReasons = event.target.checked; render(); }
  });
  root.addEventListener('input', event => {
    if (event.target.id === 'play-amount') ui.amount = event.target.value;
  });

  function reset() {
    session = createSession({ seed: `poker-lab-${Date.now()}` });
    ui.selected = null; ui.amount = ''; ui.equity = null; ui.thinking = false;
    ui.message = '已开始新的一场，上场的记录仍在本地';
    render();
  }
  render();
  return {
    reset,
    get session() { return session; },
    destroy() { root.innerHTML = ''; },
  };
}

  __exports['mountPlay'] = mountPlay;
  return __exports;
})();

// ---- js/multi-engine.js ----
__m['js/multi-engine.js'] = (() => {
  const { FULL_DECK: FULL_DECK, shuffle: shuffle, makeRng: makeRng, seedFromText: seedFromText } = __m['js/cards.js'];
  const { scoreBest: scoreBest, bestFive: bestFive, categoryOf: categoryOf } = __m['js/evaluator.js'];
  const { legalFor: legalFor, validatePlayAction: validatePlayAction, STREETS: STREETS, STREET_CARDS: STREET_CARDS } = __m['js/play-engine.js'];
  const __exports = {};
const SEATS = ['hero', 'ai1', 'ai2', 'ai3']; // clockwise; physical seats never change
const map = value => Object.fromEntries(SEATS.map(s => [s, value]));
function createHand({ seed = 'h2', handNo = 1, button = 0 } = {}) {
  const deck = shuffle(FULL_DECK, makeRng(seedFromText(`${seed}:${handNo}`)));
  const positions = {};
  ['BTN', 'SB', 'BB', 'UTG'].forEach((p, i) => { positions[SEATS[(button + i) % 4]] = p; });
  const sbSeat = SEATS.find(s => positions[s] === 'SB'), bbSeat = SEATS.find(s => positions[s] === 'BB');
  const stacks = map(100), invested = map(0);
  stacks[sbSeat] -= 0.5; stacks[bbSeat] -= 1; invested[sbSeat] = 0.5; invested[bbSeat] = 1;
  return { seed, handNo, button, seats: [...SEATS], positions, sbSeat, bbSeat,
    hole: Object.fromEntries(SEATS.map((s, i) => [s, [deck[i], deck[i + 4]]])), deck: deck.slice(8),
    stacks, startStacks: map(100), invested, streetInvested: { ...invested }, folded: map(false), acted: map(false),
    street: 'preflop', board: [], pot: 1.5, currentBet: 1, lastRaiseSize: 1, raiseCount: 0,
    toAct: SEATS.find(s => positions[s] === 'UTG'), actions: [], finished: false, result: null };
}
const activeSeats = state => state.seats.filter(s => !state.folded[s]);
const actionOrder = state => (state.street === 'preflop' ? ['UTG', 'BTN', 'SB', 'BB'] : ['SB', 'BB', 'UTG', 'BTN']).map(p => state.seats.find(s => state.positions[s] === p));
function assertNoSidePot(state) {
  const live = activeSeats(state), first = state.invested[live[0]];
  if (live.some(s => state.invested[s] !== first)) throw new Error('需要边池：摊牌时未弃牌玩家累计投入不等，停止结算。');
}
function showdown(state) {
  assertNoSidePot(state);
  const scores = Object.fromEntries(activeSeats(state).map(s => [s, scoreBest([...state.hole[s], ...state.board])]));
  const best = Math.max(...Object.values(scores));
  return settle(state, Object.keys(scores).filter(s => scores[s] === best), 'showdown', scores);
}
function settle(state, winners, type, scores = {}) {
  // Award whole half-BB units clockwise starting left of the button; dead money stays in pot.
  const order = Array.from({ length: 4 }, (_, i) => SEATS[(state.button + i + 1) % 4]).filter(s => winners.includes(s));
  const units = Math.round(state.pot * 2), each = Math.floor(units / winners.length), odd = units % winners.length;
  order.forEach((s, i) => { state.stacks[s] += (each + (i < odd ? 1 : 0)) / 2; });
  state.finished = true; state.toAct = null;
  state.result = { type, winner: winners.length > 1 ? 'split' : winners[0], winners, pot: state.pot,
    heroDelta: state.stacks.hero - 100, deltas: Object.fromEntries(SEATS.map(s => [s, state.stacks[s] - 100])),
    categories: Object.fromEntries(Object.entries(scores).map(([s, score]) => [s, categoryOf(score)])),
    best: Object.fromEntries(Object.keys(scores).map(s => [s, bestFive([...state.hole[s], ...state.board])])) };
  return state;
}
function closeStreet(state) {
  if (state.street === 'river' || activeSeats(state).some(s => state.stacks[s] === 0)) {
    while (state.board.length < 5) state.board.push(state.deck.shift());
    return showdown(state);
  }
  state.street = STREETS[STREETS.indexOf(state.street) + 1];
  while (state.board.length < STREET_CARDS[state.street]) state.board.push(state.deck.shift());
  state.currentBet = 0; state.lastRaiseSize = 1; state.raiseCount = 0;
  state.streetInvested = map(0); state.acted = map(false);
  state.toAct = actionOrder(state).find(s => !state.folded[s]);
  return state;
}
function applyAction(state, seat, decision) {
  const valid = validatePlayAction(state, seat, decision);
  if (!valid.valid) throw new Error(valid.message);
  const next = structuredClone(state), legal = legalFor(state, seat);
  const action = decision.action;
  let paid = 0;
  if (action === 'fold') next.folded[seat] = true;
  else if (action === 'call') paid = legal.toCall;
  else if (action === 'bet' || action === 'raise') {
    paid = Number(decision.amount) - next.streetInvested[seat];
    next.lastRaiseSize = Number(decision.amount) - next.currentBet;
    next.currentBet = Number(decision.amount); next.raiseCount++;
    next.acted = map(false);
  }
  next.stacks[seat] -= paid; next.invested[seat] += paid; next.streetInvested[seat] += paid; next.pot += paid;
  next.acted[seat] = true;
  next.actions.push({ seat, position: state.positions[seat], street: state.street, action,
    amount: ['bet', 'raise'].includes(action) ? Number(decision.amount) : action === 'call' ? paid : null,
    paid, pot: state.pot, board: [...state.board], allIn: next.stacks[seat] === 0,
    legalBefore: { ...legal, requiredEquity: legal.toCall / (legal.pot + legal.toCall) } });
  const live = activeSeats(next);
  if (live.length === 1) return settle(next, live, 'fold');
  const pending = live.filter(s => next.stacks[s] > 0 && (!next.acted[s] || next.streetInvested[s] < next.currentBet));
  if (!pending.length) return closeStreet(next);
  const order = actionOrder(next), index = order.indexOf(seat);
  next.toAct = Array.from({ length: 4 }, (_, i) => order[(index + i + 1) % 4]).find(s => pending.includes(s));
  return next;
}

  __exports['SEATS'] = SEATS;
  __exports['createHand'] = createHand;
  __exports['activeSeats'] = activeSeats;
  __exports['actionOrder'] = actionOrder;
  __exports['assertNoSidePot'] = assertNoSidePot;
  __exports['showdown'] = showdown;
  __exports['applyAction'] = applyAction;
  __exports['legalFor'] = legalFor;
  __exports['validatePlayAction'] = validatePlayAction;
  return __exports;
})();

// ---- js/multi-ai.js ----
__m['js/multi-ai.js'] = (() => {
  const { SB_OPEN: SB_OPEN, BB_DEFEND: BB_DEFEND, BB_VALUE_3BET: BB_VALUE_3BET, CONTINUE_VS_3BET: CONTINUE_VS_3BET, postflopAction: postflopAction } = __m['js/ai.js'];
  const { expandRange: expandRange, comboKey: comboKey } = __m['js/equity.js'];
  const __exports = {};
const UTG_OPEN = ['22+','A2s+','A2o+','KTs+','QTs+','JTs','T9s','98s'];
const UTG_DEFEND = ['22+','A2s+','A2o+','K9s+','KTo+','QTs+','JTs','T9s'];
const OPEN_RANGES = { UTG: expandRange(UTG_OPEN), BTN: expandRange(SB_OPEN), SB: expandRange(SB_OPEN), BB: expandRange(BB_DEFEND) };
const sets = Object.fromEntries(Object.entries({ UTG_OPEN, UTG_DEFEND, SB_OPEN, BB_DEFEND, BB_VALUE_3BET, CONTINUE_VS_3BET }).map(([k, v]) => [k, new Set(expandRange(v).map(comboKey))]));
function preflopAction({ position, hole, raiseCount, currentBet, legal }) {
  const has = key => sets[key].has(comboKey(hole));
  const choose = (action, reason, amount = null) => ({ action, reason, amount });
  const raise = (amount, reason) => legal.raise ? choose('raise', reason, Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, amount))) : choose(legal.call ? 'call' : 'check', `${reason}；无加注空间`);
  if (raiseCount === 0) {
    if (position === 'BB') return has('BB_VALUE_3BET') ? raise(4, 'BB 价值范围，加注到 4 BB') : choose('check', '无人加注，BB 过牌');
    return has(position === 'UTG' ? 'UTG_OPEN' : 'SB_OPEN') ? raise(position === 'SB' ? 3 : 2.5, `${position} 开池范围内`) : choose('fold', `${position} 开池范围外，弃牌`);
  }
  if (raiseCount === 1) {
    if (has('BB_VALUE_3BET')) return raise(Math.ceil(currentBet * 3 * 2) / 2, '价值范围，3bet 到开池额 × 3');
    return has(position === 'UTG' ? 'UTG_DEFEND' : 'BB_DEFEND') ? choose('call', '防守范围内，跟注') : choose('fold', '防守范围外，弃牌');
  }
  return has('CONTINUE_VS_3BET') ? choose('call', '99+ / AK，面对 3bet 继续') : choose('fold', '面对 3bet，范围外弃牌');
}
function multiPostflopAction({ eAll, opponentCount, ...args }) {
  const decision = postflopAction({ ...args, equity: eAll ** (1 / opponentCount) });
  decision.reason = decision.reason.replace(/(?:河牌)?胜率约 \d+%/g, `${opponentCount + 1} 家胜率约 ${Math.round(eAll * 100)}%`);
  return decision;
}

  __exports['UTG_OPEN'] = UTG_OPEN;
  __exports['UTG_DEFEND'] = UTG_DEFEND;
  __exports['OPEN_RANGES'] = OPEN_RANGES;
  __exports['preflopAction'] = preflopAction;
  __exports['multiPostflopAction'] = multiPostflopAction;
  return __exports;
})();

// ---- js/multi-equity.js ----
__m['js/multi-equity.js'] = (() => {
  const { FULL_DECK: FULL_DECK, makeRng: makeRng, seedFromText: seedFromText } = __m['js/cards.js'];
  const { scoreBest: scoreBest } = __m['js/evaluator.js'];
  const __exports = {};
// Joint range sampling: reject the entire tuple on collision, preserving equal
// weight for every compatible combination of opponents' starting ranges.

const CARD_INDEX = Object.fromEntries(FULL_DECK.map((card, index) => [card, index]));

function shares(holes, board, totals, scores, cards) {
  let best = -Infinity, count = 0;
  for (let i = 0; i < holes.length; i++) {
    cards[0] = holes[i][0]; cards[1] = holes[i][1];
    for (let j = 0; j < board.length; j++) cards[j + 2] = board[j];
    cards.length = board.length + 2;
    const score = scores[i] = scoreBest(cards);
    if (score > best) { best = score; count = 1; }
    else if (score === best) count++;
  }
  for (let i = 0; i < holes.length; i++) if (scores[i] === best) totals[i] += 1 / count;
}
function multiEquity({ hole, board = [], opponents, iterations = 3000, rng = makeRng(1) }) {
  const dead = new Set([...hole, ...board]);
  const ranges = opponents.map(o => o.range.filter(c => c.every(x => !dead.has(x))));
  if (!ranges.length || ranges.some(r => !r.length)) throw new Error('多路胜率：对手范围为空');
  const totals = Array(ranges.length + 1).fill(0);
  // Reuse scratch storage across samples to avoid GC pressure during decisions.
  const used = new Uint8Array(52), deadMask = new Uint8Array(52);
  for (const card of dead) deadMask[CARD_INDEX[card]] = 1;
  const holes = new Array(ranges.length + 1), deck = new Array(52), runout = new Array(5);
  holes[0] = hole;
  for (let i = 0; i < board.length; i++) runout[i] = board[i];
  const scores = new Float64Array(holes.length), cards = new Array(7);
  let accepted = 0, attempts = 0;
  while (accepted < iterations) {
    if (++attempts > iterations * 1000) throw new Error('多路胜率：找不到足够的不冲突手牌组合');
    used.set(deadMask);
    let collision = false;
    for (let i = 0; i < ranges.length; i++) {
      const range = ranges[i];
      const h = range.length === 1 ? range[0] : range[Math.floor(rng() * range.length)];
      const a = CARD_INDEX[h[0]], b = CARD_INDEX[h[1]];
      if (used[a] || used[b]) { collision = true; break; }
      used[a] = used[b] = 1; holes[i + 1] = h;
    }
    if (collision) continue;
    let deckLength = 0;
    for (let i = 0; i < FULL_DECK.length; i++) if (!used[i]) deck[deckLength++] = FULL_DECK[i];
    for (let k = 0; k < 5 - board.length; k++) {
      const j = k + Math.floor(rng() * (deckLength - k));
      const swap = deck[k]; deck[k] = deck[j]; deck[j] = swap;
      runout[board.length + k] = deck[k];
    }
    shares(holes, runout, totals, scores, cards); accepted++;
  }
  return { equity: totals[0] / iterations, equities: totals.map(v => v / iterations), samples: iterations, method: 'monte-carlo' };
}
// Every recursive push is paired with a pop, including non-leaf branches.
function forEachRunout(deck, needed, visit) {
  const picked = [];
  function walk(start) {
    if (picked.length === needed) { visit(picked); return; }
    for (let i = start; i <= deck.length - (needed - picked.length); i++) {
      picked.push(deck[i]);
      walk(i + 1);
      picked.pop();
    }
  }
  walk(0);
}
function exactMultiEquity({ holes, board = [] }) {
  const cards = [...holes.flat(), ...board];
  if (new Set(cards).size !== cards.length) throw new Error('重复牌');
  const dead = new Set(cards), deck = FULL_DECK.filter(c => !dead.has(c));
  const totals = holes.map(() => 0), needed = 5 - board.length;
  const scores = [], evaluatedCards = [];
  let samples = 0;
  forEachRunout(deck, needed, picked => {
    shares(holes, [...board, ...picked], totals, scores, evaluatedCards);
    samples++;
  });
  return { equities: totals.map(v => v / samples), samples, method: 'exact' };
}
function createMultiEquityCache() {
  const cache = new Map();
  return ({ seed, handNo, hole, board, opponents }) => {
    // Ranges are static by position within a hand. Keep opponent order because
    // it also determines sampling order and the returned equities array.
    const canonicalHole = [...hole].sort();
    const key = JSON.stringify([seed, handNo, canonicalHole, board, opponents.map(o => [o.seat, o.position])]);
    if (!cache.has(key)) {
      if (cache.size > 128) cache.clear();
      cache.set(key, multiEquity({ hole: canonicalHole, board, opponents, rng: makeRng(seedFromText(`${key}:equity`)) }));
    }
    return cache.get(key);
  };
}

  __exports['multiEquity'] = multiEquity;
  __exports['forEachRunout'] = forEachRunout;
  __exports['exactMultiEquity'] = exactMultiEquity;
  __exports['createMultiEquityCache'] = createMultiEquityCache;
  return __exports;
})();

// ---- js/play-review.js ----
__m['js/play-review.js'] = (() => {
  const __exports = {};
function reviewHand(actions) {
  const flags = [];
  for (const a of actions) {
    if (a.seat !== 'hero' || !Number.isFinite(a.eAll)) continue;
    const { toCall, pot } = a.legalBefore;
    const required = toCall / (pot + toCall);
    const type = a.action === 'call' && a.eAll < required ? 'price'
      : a.action === 'fold' && a.eAll >= required + 0.15 ? 'fold-lead' : null;
    if (type) flags.push({ street: a.street, action: a.action, eAll: a.eAll, required, type });
  }
  const severity = f => f.type === 'price' ? f.required - f.eAll : f.eAll - f.required;
  return { flags, worst: flags.reduce((w, f) => !w || severity(f) > severity(w) ? f : w, null) };
}
const flagText = f => `${f.type === 'price' ? '跟注价格不足' : '弃掉领先'}：胜率约 ${Math.round(f.eAll * 100)}%，${f.type === 'price' ? '需要' : '只需'} ${Math.round(f.required * 100)}%`;

  __exports['reviewHand'] = reviewHand;
  __exports['flagText'] = flagText;
  return __exports;
})();

// ---- js/multi-session.js ----
__m['js/multi-session.js'] = (() => {
  const { createHand: createHand, legalFor: legalFor, validatePlayAction: validatePlayAction, applyAction: applyAction, activeSeats: activeSeats } = __m['js/multi-engine.js'];
  const { OPEN_RANGES: OPEN_RANGES, preflopAction: preflopAction, multiPostflopAction: multiPostflopAction } = __m['js/multi-ai.js'];
  const { createMultiEquityCache: createMultiEquityCache } = __m['js/multi-equity.js'];
  const { makeRng: makeRng, seedFromText: seedFromText } = __m['js/cards.js'];
  const { reviewHand: reviewHand } = __m['js/play-review.js'];
  const __exports = {};
const APPROXIMATION = 'eHu = e_all^(1/n) 假设对手之间独立，真实多路胜率会略高于该换算，因此 AI 在多人桌会偏保守一点。对手按开局范围等权抽样，不逐街收窄；BB 使用 BB_DEFEND。翻前按范围表；翻牌、转牌、河牌各 3000 次抽样，均为近似（多路河牌不做精确枚举，组合数到千万级）。';
function createSession({ seed = 'h2-session', handNo = 1, button = 0, equityCache = createMultiEquityCache() } = {}) {
  let hand = createHand({ seed, handNo, button }), saved = false, startedAt = new Date().toISOString();
  const hands = [];
  function equity(seat) {
    if (hand.street === 'preflop') return null;
    const opponents = activeSeats(hand).filter(s => s !== seat).map(s => ({ seat: s, range: OPEN_RANGES[hand.positions[s]] }));
    return equityCache({ seed, handNo: hand.handNo, hole: hand.hole[seat], board: hand.board, opponents });
  }
  function act(seat, decision, sampled, reason = null, elapsedMs = null) {
    hand = applyAction(hand, seat, decision);
    Object.assign(hand.actions.at(-1), { by: seat === 'hero' ? 'hero' : 'ai', eAll: sampled?.equity ?? null, equity: sampled?.equity ?? null,
      equitySamples: sampled?.samples ?? null, equityMethod: sampled?.method ?? null, reason, elapsedMs });
    if (hand.finished) hand.review = reviewHand(hand.actions);
  }
  return {
    get hand() { return hand; }, get hands() { return hands; }, get position() { return hand.positions.hero; },
    legal(seat = 'hero') { return legalFor(hand, seat); },
    validate(decision) { return validatePlayAction(hand, 'hero', decision); },
    heroToAct() { return !hand.finished && hand.toAct === 'hero'; },
    needsAi() { return !hand.finished && hand.toAct !== 'hero'; },
    heroAct(decision) {
      const valid = validatePlayAction(hand, 'hero', decision);
      if (!valid.valid) return { ok: false, message: valid.message };
      act('hero', decision, ['call', 'fold'].includes(decision.action) ? equity('hero') : null); return { ok: true };
    },
    aiTurn() {
      if (hand.finished || hand.toAct === 'hero') return null;
      const start = performance.now(), seat = hand.toAct, legal = legalFor(hand, seat), sampled = equity(seat);
      const rng = makeRng(seedFromText(JSON.stringify([seed, hand.handNo, hand.street, hand.actions.length, 'action'])));
      const decision = hand.street === 'preflop'
        ? preflopAction({ position: hand.positions[seat], hole: hand.hole[seat], raiseCount: hand.raiseCount, currentBet: hand.currentBet, legal })
        : multiPostflopAction({ street: hand.street, eAll: sampled?.equity ?? null, opponentCount: activeSeats(hand).length - 1,
          pot: hand.pot, toCall: legal.toCall, currentBet: hand.currentBet, streetInvested: hand.streetInvested[seat],
          stackLeft: hand.stacks[seat], rng, canBet: legal.bet, canRaise: legal.raise });
      if (['bet', 'raise'].includes(decision.action)) decision.amount = Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, decision.amount));
      // No silent fallback: an illegal AI decision must fail the simulation and stop the UI.
      const elapsedMs = performance.now() - start;
      act(seat, decision, sampled, decision.reason, elapsedMs);
      return { decision, eAll: sampled?.equity ?? null, elapsedMs, fallback: null };
    },
    heroEquityOnDemand() { return equity('hero'); },
    finishRecord() {
      if (!hand.finished || saved) return null;
      saved = true;
      const record = structuredClone({ id: `play-h2-${seed}-${hand.handNo}-${startedAt}`, kind: 'play-hand', seed,
        handNo: hand.handNo, button: hand.button, seats: hand.seats, positions: hand.positions, position: hand.positions.hero,
        street: hand.street, board: hand.board, hole: hand.hole, result: hand.result, actions: hand.actions, review: hand.review,
        net: this.sessionNet(), createdAt: startedAt, startedAt, finishedAt: new Date().toISOString(), notes: APPROXIMATION });
      hands.push(record); return record;
    },
    nextHand() {
      if (!hand.finished) throw new Error('请先完成当前手');
      this.finishRecord();
      hand = createHand({ seed, handNo: hand.handNo + 1, button: (hand.button + 1) % 4 }); saved = false; startedAt = new Date().toISOString();
      return hand;
    },
    sessionNet() {
      const net = Object.fromEntries(hand.seats.map(s => [s, 0]));
      const results = hands.map(h => h.result);
      if (hand.finished && !hands.some(h => h.handNo === hand.handNo)) results.push(hand.result);
      for (const r of results) for (const s of hand.seats) net[s] += r.deltas[s];
      return net;
    },
  };
}

  __exports['APPROXIMATION'] = APPROXIMATION;
  __exports['createSession'] = createSession;
  return __exports;
})();

// ---- js/play-history.js ----
__m['js/play-history.js'] = (() => {
  const { cardLabel: cardLabel } = __m['js/cards.js'];
  const { STREET_NAMES: STREET_NAMES } = __m['js/play-engine.js'];
  const { flagText: flagText } = __m['js/play-review.js'];
  const __exports = {};
const ACTION_NAMES = { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注到', raise: '加注到' };
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = e => Number.isFinite(e) ? `${Math.round(e * 100)}%` : '未记录';
function traceHTML(actions = []) {
  return `<ol class="multi-trace">${actions.map(a => `<li>${escape(STREET_NAMES[a.street] || a.street)} · ${escape(a.seat === 'hero' ? '你' : a.seat)} ${escape(a.position || '')} · ${escape(ACTION_NAMES[a.action] || a.action)} ${a.amount == null ? '' : `${escape(a.amount)} BB`} ${a.allIn ? '（全下）' : ''}<small>当时底池 ${escape(a.legalBefore?.pot ?? a.pot ?? '未记录')} BB · 需补 ${escape(a.legalBefore?.toCall ?? '未记录')} BB · ${a.street === 'preflop' ? '翻前按范围表' : `e_all ${pct(a.eAll ?? a.equity)}`}</small>${a.reason ? `<small>${escape(a.reason)}</small>` : ''}</li>`).join('')}</ol>`;
}
function reviewHTML(review) {
  if (!review) return '<p>旧记录：未生成自动复盘标记。</p>';
  return review.flags.length ? `<div class="multi-flags" role="status"><strong>${review.flags.length} 项价格标记</strong>${review.flags.map(f => `<p>${escape(STREET_NAMES[f.street])} · ${escape(flagText(f))}</p>`).join('')}</div>` : '<p>0 项标记 · 本手无可证实的价格错误</p>';
}
function exportPayload(hands) {
  return { format: 'poker-lab-play-session', schemaVersion: 1, exportedAt: new Date().toISOString(), hands };
}
function downloadHands(hands) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(exportPayload(hands), null, 2)], { type: 'application/json;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = 'poker-lab-play-hands.json';
  document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}
function historyHTML(records) {
  const list = [...records].sort((a, b) => String(b.createdAt || b.startedAt || '').localeCompare(String(a.createdAt || a.startedAt || ''))).slice(0, 50);
  return `<h1>历史对局</h1><p>最近 50 手 · 共 ${records.length} 手；导出包含全部对局。</p><button class="button secondary" data-hands-export>导出全部对局 JSON</button>${list.length ? list.map(r => {
    const delta = r.result?.heroDelta ?? 0, position = r.position || r.positions?.hero || (r.button === 'hero' ? 'SB' : 'BB');
    return `<details class="history-record multi-history"><summary>${escape(r.createdAt || r.startedAt || '时间未记录')} · ${escape(position)} · ${delta > 0 ? '赢' : delta < 0 ? '输' : '平'} · 你 ${delta >= 0 ? '+' : ''}${escape(delta)} BB · 标记 ${r.review?.flags?.length ?? '未记录'}</summary><div class="record-body"><p>公共牌：${escape((r.board || []).map(cardLabel).join(' ') || '无')}</p>${Object.entries(r.hole || {}).map(([s, h]) => `<p>${escape(s === 'hero' ? '你' : s)}：${escape(h.map(cardLabel).join(' '))}</p>`).join('')}${reviewHTML(r.review)}${traceHTML(r.actions)}</div></details>`;
  }).join('') : '<div class="empty"><h2>还没有可读取的对局</h2><p>完成一手后会出现在这里。请使用保存记录时的浏览器与访问地址。</p></div>'}`;
}
async function renderPlayHistory(root, readRecords) {
  root.innerHTML = '<p role="status">正在读取历史对局…</p>';
  try {
    const records = await readRecords(); root.innerHTML = historyHTML(records);
    root.querySelector('[data-hands-export]').onclick = () => downloadHands(records);
  } catch (error) { root.innerHTML = `<h1>历史对局</h1><p role="alert">无法读取对局记录：${escape(error.message)}</p><p>请恢复本地数据库后重新进入此页。</p>`; }
}

  __exports['ACTION_NAMES'] = ACTION_NAMES;
  __exports['escape'] = escape;
  __exports['traceHTML'] = traceHTML;
  __exports['reviewHTML'] = reviewHTML;
  __exports['exportPayload'] = exportPayload;
  __exports['downloadHands'] = downloadHands;
  __exports['historyHTML'] = historyHTML;
  __exports['renderPlayHistory'] = renderPlayHistory;
  return __exports;
})();

// ---- js/multi-view.js ----
__m['js/multi-view.js'] = (() => {
  const { createSession: createSession, APPROXIMATION: APPROXIMATION } = __m['js/multi-session.js'];
  const { STREET_NAMES: STREET_NAMES } = __m['js/play-engine.js'];
  const { cardLabel: cardLabel } = __m['js/cards.js'];
  const { escape: escape, ACTION_NAMES: ACTION_NAMES, traceHTML: traceHTML, reviewHTML: reviewHTML, downloadHands: downloadHands } = __m['js/play-history.js'];
  const __exports = {};
function mountMulti(root, { onFinish } = {}) {
  const session = createSession({ seed: `h2-${Date.now()}` });
  let busy = false, error = '', storage = '', selected = '', amount = '', stopped = false;
  const cards = list => list.map(c => `<span class="multi-card ${/[hd]$/.test(c) ? 'red' : ''}">${escape(cardLabel(c))}</span>`).join('');
  function render() {
    const h = session.hand, legal = session.legal(), net = session.sessionNet().hero;
    root.innerHTML = `<div class="view-header"><div><div class="eyebrow">FOUR PLAYER TABLE</div><h1>四人桌：你 + 3 个 AI</h1><p>每手各 100 BB · 盲注 0.5 / 1 BB · 无前注、无抽水</p><p>第 ${h.handNo} 手 · 你在 ${session.position} · 本场 ${net >= 0 ? '+' : ''}${net} BB</p></div></div>
      <div class="multi-layout"><article class="table-card"><div class="multi-table">${['ai2','ai1','ai3','hero'].map(s => `<section class="multi-seat seat-${s} ${h.toAct === s ? 'acting' : ''}" aria-label="${s === 'hero' ? '你的座位' : s}"><strong>${s === 'hero' ? '你' : s.toUpperCase()} · ${h.positions[s]} ${h.positions[s] === 'BTN' ? 'Ⓓ' : ''}</strong><small>${h.stacks[s]} BB ${h.folded[s] ? '· 已弃牌' : ''}</small><div>${s === 'hero' || h.finished ? cards(h.hole[s]) : '<span class="multi-card">♠</span><span class="multi-card">♠</span>'}</div></section>`).join('')}
      <div class="multi-center"><strong>底池 ${h.pot} BB</strong><div class="multi-board">${cards(h.board)}</div><small>${STREET_NAMES[h.street]} · ${h.finished ? '本手结束' : `轮到 ${h.toAct === 'hero' ? '你' : h.toAct}`}</small></div></div></article>
      <aside class="decision-card">${error ? `<p role="alert">${escape(error)}</p>` : ''}${busy ? '<p role="status">AI 思考中…</p>' : ''}${h.finished ? `<h2>本手结束 · 你 ${h.result.heroDelta >= 0 ? '+' : ''}${h.result.heroDelta} BB</h2>${reviewHTML(h.review)}<p role="status">${escape(storage)}</p><button class="button primary" data-multi-next ${busy ? 'disabled' : ''}>再来一手 →</button><button class="button secondary" data-multi-export>导出本场记录</button>` : session.heroToAct() && !busy && !stopped ? `<h2>你的行动</h2><p>需补 ${legal.toCall} BB · 跟注需要 ${Math.round(100 * legal.toCall / (legal.pot + legal.toCall))}%</p><div class="actions">${['fold','check','call', h.currentBet ? 'raise' : 'bet'].map(a => `<button class="action-button" data-multi-action="${a}" aria-pressed="${selected === a}" ${legal[a] ? '' : 'disabled'}>${ACTION_NAMES[a]}</button>`).join('')}</div>${['bet','raise'].includes(selected) ? `<label for="multi-amount">本轮总投入（BB）</label><input id="multi-amount" type="number" step="0.5" min="${legal.minRaiseTo}" max="${legal.maxRaiseTo}" value="${escape(amount)}"><p>最少 ${legal.minRaiseTo} · 最多 ${legal.maxRaiseTo}（全下）</p>` : ''}<button class="button primary" data-multi-submit ${selected ? '' : 'disabled'}>确认行动</button>` : !h.finished && !busy ? '<p>等待对手行动</p>' : ''}</aside></div>
      <details class="multi-log" open><summary>逐街行动与理由</summary>${traceHTML(h.actions)}</details><p class="field-note">${APPROXIMATION}</p><p class="field-note">AI 使用范围表与胜率阈值，非 GTO。位置每手轮转，你的物理座位固定在下方。平分底池的不足 0.5 BB 份额，按按钮左侧起顺时针分配奇数筹码。</p>`;
  }
  async function finish() {
    const record = session.finishRecord();
    if (!record) return;
    busy = true; storage = '正在保存本地记录…'; render();
    try { if (!onFinish) throw new Error('本地保存不可用'); await onFinish(record); storage = '记录已保存到本浏览器。'; }
    catch (e) { storage = `保存失败：${e.message}。请导出本场记录，刷新后未保存记录会丢失。`; }
    busy = false; render();
  }
  function drive() {
    if (session.hand.finished) { void finish(); return; }
    if (!session.needsAi()) { busy = false; render(); return; }
    busy = true; render();
    setTimeout(() => {
      try { session.aiTurn(); busy = false; drive(); }
      catch (e) { busy = false; stopped = true; error = `对局停止：${e.message}`; render(); }
    }, 40);
  }
  root.addEventListener('input', e => { if (e.target.id === 'multi-amount') amount = e.target.value; });
  root.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.hasAttribute('data-multi-export')) { downloadHands(session.hands); return; }
    if (busy || stopped) return;
    if (b.dataset.multiAction) { selected = b.dataset.multiAction; amount = String(session.legal().minRaiseTo); error = ''; render(); }
    if (b.hasAttribute('data-multi-submit')) {
      try {
        const result = session.heroAct({ action: selected, amount });
        if (!result.ok) { error = result.message; render(); return; }
        selected = ''; error = ''; drive();
      } catch (e) { stopped = true; error = `对局停止：${e.message}`; render(); }
    }
    if (b.hasAttribute('data-multi-next')) { session.nextHand(); selected = ''; amount = ''; storage = ''; drive(); }
  });
  render(); drive();
  return { session };
}

  __exports['mountMulti'] = mountMulti;
  return __exports;
})();

// ---- js/app.js ----
__m['js/app.js'] = (() => {
  const { QUESTIONS: QUESTIONS, QUESTION_MAP: QUESTION_MAP, TOPICS: TOPICS, POSITIONS: POSITIONS, POSITION_NAMES: POSITION_NAMES, BANK_VERSION: BANK_VERSION } = __m['js/questions.js'];
  const { APP_VERSION: APP_VERSION, availableActions: availableActions, validateDecision: validateDecision, evaluate: evaluate, summarize: summarize, latestByQuestion: latestByQuestion, describeDecision: describeDecision, fmt: fmt, REASON_TAGS: REASON_TAGS } = __m['js/engine.js'];
  const { openDatabase: openDatabase, saveAttempt: saveAttempt, readAttempts: readAttempts, savePlayHand: savePlayHand, readPlayHands: readPlayHands, DB_NAME: DB_NAME } = __m['js/storage.js'];
  const { downloadReport: downloadReport } = __m['js/reports.js'];
  const { ATTRIBUTION_TAGS: ATTRIBUTION_TAGS, DIAGNOSTIC_ITEMS: DIAGNOSTIC_ITEMS, normalizeAttribution: normalizeAttribution, diagnosisSummary: diagnosisSummary, stageProgress: stageProgress, topicEntry: topicEntry } = __m['js/learning.js'];
  const { mountRules: mountRules } = __m['js/rules-view.js'];
  const { mountPlay: mountPlay } = __m['js/play-view.js'];
  const { mountMulti: mountMulti } = __m['js/multi-view.js'];
  const { renderPlayHistory: renderPlayHistory } = __m['js/play-history.js'];
  const __exports = {};

const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
const date = iso => new Date(iso).toLocaleString('zh-CN', { hour12: false });
const pct = n => n == null ? '—' : `${Math.round(n * 100)}%`;
const stageNames = { preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌' };
const viewNames = { rules: '规则入门', play: '打一局', multi: '四人桌', hands: '历史对局', practice: '练习室', review: '错题回顾', history: '训练记录', stats: '数据概览' };
let rulesView = null;
let playView = null;
let multiView = null;
const testName = new URLSearchParams(location.search).get('testdb');
const isTest = /^poker-lab-test-[a-zA-Z0-9-]+$/.test(testName || '');
const databaseName = isTest ? testName : DB_NAME;
const state = { view: 'practice', topic: 'all', mode: 'base', currentId: 'PF01-b', drafts: new Map(), records: [], db: null, loading: true, error: '', unsaved: new Set(), saving: false, sessionId: uuid(), reviewFilter: 'all', historyTopic: 'all', historyResult: 'all', onboarding: null, reflectionDrafts: new Map(), revealed: new Set() };

function questions() { return QUESTIONS.filter(q => (state.topic === 'all' || state.topic === q.topic) && (state.mode === 'all' || q.variant === (state.mode === 'variant'))); }
function currentQuestion() { return QUESTION_MAP.get(state.currentId); }
function draft() {
  if (!state.drafts.has(state.currentId)) state.drafts.set(state.currentId, { action: '', amount: currentQuestion().minRaiseTo, objectiveAnswer: '', reason: '', reasonTags: [], confidence: '', startedAt: Date.now(), validationEvents: [], record: null });
  return state.drafts.get(state.currentId);
}
function captureDraft() {
  const form = $('#decision-form');
  if (!form) return;
  const d = draft();
  d.amount = form.querySelector('[name=amount]')?.value ?? d.amount;
  d.objectiveAnswer = currentQuestion().objective.type === 'number' ? form.querySelector('[name=objective]')?.value ?? '' : form.querySelector('[name=objective]:checked')?.value ?? '';
  d.reason = form.querySelector('[name=reason]')?.value ?? '';
  const tagInputs = typeof form.querySelectorAll === 'function' ? form.querySelectorAll('[name=reasonTag]:checked') : null;
  if (tagInputs) d.reasonTags = [...tagInputs].map(input => input.value);
  d.confidence = form.querySelector('[name=confidence]:checked')?.value ?? '';
}

function card(code, empty = false) {
  if (empty) return '<span class="card empty" aria-hidden="true">♠</span>';
  const ranks = { T: '10' }, suits = { s: '♠', h: '♥', d: '♦', c: '♣' }, suitNames = { s: '黑桃', h: '红桃', d: '方块', c: '梅花' };
  const rank = ranks[code[0]] || code[0], suit = suits[code[1]];
  return `<span class="card ${['h', 'd'].includes(code[1]) ? 'red' : ''}" role="img" aria-label="${suitNames[code[1]]}${rank}"><span>${rank}</span><span class="suit">${suit}</span><span class="pip" aria-hidden="true">${suit}</span></span>`;
}
function renderTable(q, activePosition = null) {
  const heroIndex = POSITIONS.indexOf(q.hero);
  return `<div class="table-stage" role="group" aria-label="六人牌桌，${stageNames[q.stage]}，你在 ${q.hero}">
    <span class="table-label">NO LIMIT HOLD’EM · 6 MAX</span><span class="table-blinds">虚拟筹码 · 0.5 / 1 BB</span>
    <div class="table-rail" aria-hidden="true"></div>
    <div class="table-center"><div class="table-wordmark" aria-hidden="true">POKER LAB</div><div class="pot"><i class="chips" aria-hidden="true"></i><small>底池</small> ${fmt(q.pot)} <small>BB</small></div><div class="pot-caption">含对手已投入的筹码</div><div class="community" role="group" aria-label="公共牌">${Array.from({ length: 5 }, (_, i) => card(q.board[i], !q.board[i])).join('')}</div><div class="street-label">${q.stage === 'preflop' ? '尚未发出公共牌' : stageNames[q.stage]}</div></div>
    ${q.seats.map(s => {
      const hero = s.position === q.hero, index = (POSITIONS.indexOf(s.position) - heroIndex + 6) % 6;
      return `<div class="seat at-${index} ${hero ? 'hero-seat' : ''} ${s.status === 'folded' ? 'folded' : ''}${s.position === activePosition ? ' rules-active-seat' : ''}" role="group" ${s.position === activePosition ? 'aria-current="step" ' : ''}aria-label="${s.position} ${POSITION_NAMES[s.position]}，${hero ? '你' : s.label}，剩余 ${s.stack} BB${s.position === activePosition ? '，当前行动' : ''}">
        ${hero ? `<div class="hero-cards" role="group" aria-label="你的手牌">${q.hole.map(c => card(c)).join('')}</div>` : s.status !== 'folded' ? '<div class="mini-cards" aria-hidden="true"><i></i><i></i></div>' : ''}
        <div class="seat-info"><div class="seat-top">${s.position}${hero ? ' · 你' : ''}</div><div class="seat-stack">${fmt(s.stack)} <small>BB</small></div>${s.position === 'BTN' ? '<span class="dealer" aria-label="庄家按钮">D</span>' : ''}</div><div class="seat-action">${s.label}</div>
      </div>`;
    }).join('')}</div>`;
}

function formHTML(q, d) {
  const legal = availableActions(q), aggressiveAction = q.currentBet > 0 ? 'raise' : 'bet';
  const actions = [{ id: 'fold', name: '弃牌', detail: '退出此手' }, { id: 'check', name: '过牌', detail: legal.check ? '无需补筹码' : '当前不可用' }, { id: 'call', name: '跟注', detail: legal.call ? `${fmt(Math.min(q.toCall, q.stack))} BB` : '当前不可用' }, { id: aggressiveAction, name: aggressiveAction === 'raise' ? '加注' : '下注', detail: legal[aggressiveAction] ? '自定尺寸' : '对手已全下' }];
  return `<div class="decision-title"><h2>你的决策</h2><small><i class="live-dot"></i>轮到你行动</small></div>
    <form id="decision-form" novalidate>
      <fieldset class="form-step"><legend class="step-label"><span class="step-number">1</span>选择一个行动</legend><div class="actions" role="group" aria-label="行动选择">${actions.map(a => `<button type="button" class="action-button" data-action="${a.id}" aria-pressed="${d.action === a.id}" ${legal[a.id] ? '' : 'disabled'} title="${a.detail}">${a.name}<span>${a.detail}</span></button>`).join('')}</div>
      <div class="raise-field" id="raise-field" ${['bet', 'raise'].includes(d.action) ? '' : 'hidden'}><label for="amount">${aggressiveAction === 'raise' ? '加注到' : '下注'}（本轮总投入，含已下筹码）</label><div class="input-unit"><input id="amount" name="amount" type="number" inputmode="decimal" step="0.5" min="0.5" max="${q.maxRaiseTo}" value="${escape(d.amount)}"><span>BB</span></div><div class="field-note">完整${aggressiveAction === 'raise' ? '加注' : '下注'}至少到 ${fmt(q.minRaiseTo)} BB · 最多 ${fmt(q.maxRaiseTo)} BB</div></div></fieldset>
      <fieldset class="form-step"><legend class="step-label"><span class="step-number">2</span>${q.topic === 'position' ? '确认位置' : q.topic === 'odds' ? '算一下价格' : '确认规则'}</legend><label class="objective-label" ${q.objective.type === 'number' ? 'for="objective-answer"' : ''}>${q.objective.label}</label>
      ${q.objective.type === 'number' ? `<div class="input-unit"><input name="objective" id="objective-answer" type="number" inputmode="decimal" step="any" min="0" ${q.objective.unit === '%' ? 'max="100"' : ''} placeholder="填写你的答案" value="${escape(d.objectiveAnswer)}" aria-label="${q.objective.label}"><span>${q.objective.unit}</span></div>${q.objective.unit === '%' ? '<div class="field-note">填写百分数，例如 25 表示 25%；允许四舍五入。</div>' : ''}` : `<div class="choice-list">${q.objective.options.map(o => `<label class="choice-label"><input type="radio" name="objective" value="${o.value}" ${d.objectiveAnswer === o.value ? 'checked' : ''}>${o.label}</label>`).join('')}</div>`}</fieldset>
      <div class="form-step"><div class="step-label"><span class="step-number">3</span>记录判断依据（至少选 1 个）</div>
      <div class="reason-tags">${REASON_TAGS.map(tag => `<label class="reason-tag"><input type="checkbox" name="reasonTag" value="${tag}" ${(d.reasonTags || []).includes(tag) ? 'checked' : ''}>${tag}</label>`).join('')}</div>
      <label class="step-label reason-note-label" for="reason">补充说明（可选）</label><textarea id="reason" name="reason" rows="2" maxlength="2000" placeholder="为什么这么选？还不确定的是…">${escape(d.reason)}</textarea></div>
      <fieldset class="form-step"><legend class="confidence-heading">你对这个决定有多大信心？</legend><div class="confidence-options">${[1, 2, 3, 4, 5].map(n => `<label><input type="radio" name="confidence" value="${n}" ${Number(d.confidence) === n ? 'checked' : ''} aria-label="信心 ${n} 级"><span>${n}</span></label>`).join('')}</div><div class="confidence-caption"><span>还在探索</span><span>非常确定</span></div></fieldset>
      <div class="form-error" id="form-error" role="alert" hidden></div><button class="button primary submit-button" type="submit" ${state.loading || state.saving ? 'disabled' : ''}>提交决策<span aria-hidden="true">→</span></button><p class="form-footnote">提交后展示反馈，并记录你的思考过程</p>
    </form>`;
}

function attributionHTML(r) {
  const a = state.reflectionDrafts.get(r.id) || r.attribution || { selfNote: '', tags: [] };
  return `<form id="attribution-form" data-record-id="${r.id}" class="feedback-section">
    <label class="step-label" for="self-note">1 · 先自释（可选）</label>
    <textarea id="self-note" name="selfNote" rows="3" maxlength="1000" placeholder="这一步我卡在哪？为什么这么选？">${escape(a.selfNote)}</textarea>
    <fieldset class="form-step attribution-tags"><legend class="step-label">2 · 再选择归因标签（可多选）</legend>${ATTRIBUTION_TAGS.map(tag => `<label class="choice-label"><input type="checkbox" name="attributionTag" value="${tag}" ${a.tags.includes(tag) ? 'checked' : ''}>${tag}</label>`).join('')}</fieldset>
    <p class="field-note">自释和标签是你的复盘，不参与客观评分。最多 1000 字，保存后计入本条记录。</p>
    <button class="button primary" type="submit" ${state.saving ? 'disabled' : ''}>保存归因并查看反馈</button>
    <button class="text-button" type="button" data-skip-attribution="${r.id}">稍后归因，先看反馈</button>
    <p class="field-note" role="status">${state.reflectionDrafts.has(r.id) ? '当前归因尚未保存。' : r.attribution ? '归因已记入本条记录，可继续修改。' : '也可以留空，直接查看反馈。'}</p>
  </form>`;
}

function stageHintHTML(h) {
  if (!h?.eligible) return '';
  return `<div class="stage-hint"><strong>✓ 可进入下一方向${h.nextTopic ? `：${TOPICS[h.nextTopic]}` : ' · 也可任选方向巩固'}</strong><p>${h.basis === 'accuracy' ? `${h.uniqueQuestions} 道不同题的最新客观通过率 ${pct(h.objectiveAccuracy)}，已达 ${pct(h.accuracyThreshold)} 门槛。` : `已覆盖 ${h.uniqueQuestions} 道不同题，达到 ${h.coverageTarget} 题覆盖门槛；覆盖不代表掌握，建议继续回顾错题。`}可继续练习当前方向。</p>${h.nextTopic ? `<button class="button secondary" data-enter-topic="${h.nextTopic}">去练${TOPICS[h.nextTopic]} →</button>` : ''}</div>`;
}

function recordLearningHTML(r) {
  const a = r.attribution, d = r.diagnosis;
  return `${d ? `<p>入门诊断 · ${escape(d.category)} · 第 ${d.index} / ${d.total} 题 · ${{ 'in-progress': '进行中', completed: '已完成', skipped: '已跳过余下题目' }[d.status]}${d.mistakenTopic ? `；误区方向：${TOPICS[d.mistakenTopic]}` : ''}</p><p>诊断批次：${escape(d.runId)}${d.status !== 'in-progress' ? `；建议先练：${(d.result?.recommendedTopics || []).map(t => TOPICS[t]).join('、')}` : ''}</p>` : ''}
    ${a ? `<strong>自释（原文）</strong><blockquote class="feedback-reason">${escape(a.selfNote) || '未填写'}</blockquote><p>归因标签：${a.tags.map(escape).join(' / ') || '未选择'}</p>` : ''}
    ${r.stageHint?.eligible ? `<p>提交时阶段标记：可进入下一方向（${r.stageHint.basis === 'accuracy' ? '客观通过率达标' : '覆盖题数达标，不代表掌握'}）。</p>` : ''}`;
}

function feedbackHTML(r) {
  const f = r.feedback, q = r.questionSnapshot;
  const revealed = state.revealed.has(r.id) || !!r.attribution;
  const diagnostic = state.onboarding?.phase === 'active';
  const header = `<div class="feedback-top" id="feedback" tabindex="-1"><div class="eyebrow">DECISION REVIEW</div><h2>先回看自己的选择</h2><p>${describeDecision(r.decision)} · 信心 ${r.decision.confidence} / 5</p></div>${attributionHTML(r)}`;
  const saved = `<div class="feedback-saved">${state.unsaved.has(r.id) ? '⚠ 此条暂未写入数据库，请导出或重试保存' : '✓ 已保存至此浏览器的本地数据库'}</div>`;
  if (!revealed) return header + saved;
  return `${header}
    <div class="feedback-section"><h3 class="${f.objectivelyCorrect ? 'passed' : 'failed'}">${f.objectivelyCorrect ? '✓ 客观检查通过' : '↺ 存在客观错误'}</h3><ul>${f.checks.map(c => `<li class="${c.pass ? 'passed' : 'failed'}">${c.pass ? '✓' : '×'} ${escape(c.label)}<br>参考：${escape(c.expected)}。${escape(c.explanation)}</li>`).join('')}</ul></div>
    <div class="feedback-section"><h3 class="${f.strategyStatus === 'uncertain' ? 'uncertain' : ''}">${f.strategyStatus === 'uncertain' ? '◇ 不确定判断 · 信息不足' : f.strategyStatus === 'aligned' ? '◈ 策略参考 · 与参考一致' : '◈ 策略参考 · 值得讨论'}</h3><p>${escape(f.strategyExplanation)}</p>${!q.objectiveActions && f.strategyStatus === 'different' ? '<p>这是策略差异，不计为客观错误。</p>' : ''}</div>
    <details class="feedback-section"><summary>你的判断依据与记录</summary>${reasonHTML(r.decision)}<p>判断依据与补充说明仅留存原文，未自动评分。${r.validationEvents.length ? `曾触发 ${r.validationEvents.length} 次合法动作校验。` : ''}</p></details>
    ${diagnostic ? `<div class="feedback-buttons"><button class="button primary" data-diagnosis-next="true">${state.onboarding.index + 1 === DIAGNOSTIC_ITEMS.length ? '查看诊断建议 →' : '继续下一道诊断题 →'}</button></div>` : `${stageHintHTML(stageProgress(state.records, q.topic))}<div class="feedback-buttons"><button class="button primary" data-jump="${q.pairId}">练对应${q.variant ? '基础题' : '变式'} <span aria-hidden="true">↗</span></button><button class="button secondary" data-next="true">${questions().findIndex(x => x.id === q.id) === questions().length - 1 ? '查看本轮记录' : '继续下一题 →'}</button><button class="text-button" data-retry="${q.id}">再练一次本题</button></div>`}
    ${saved}`;
}

function diagnosisResultHTML(result, status) {
  return `<p>${status === 'completed' ? '诊断完成' : '本次诊断未全部完成'}：${result.answeredCount} / ${result.total} 题，客观通过 ${result.objectiveCorrect} 题。</p>
    ${result.mistakes.length ? `<p>发现的误区：${result.mistakes.map(m => `${escape(m.category)}（${escape(m.questionId)} → ${TOPICS[m.topic]}）`).join('；')}。</p>` : '<p>已作答题未发现客观错误；样本只用于安排练习起点。</p>'}
    <p>建议先练${result.recommendedTopics.map(t => `「${TOPICS[t]}」`).join('、')}，也可自由选择方向。</p>
    <div class="export-buttons">${result.recommendedTopics.map(t => `<button class="button primary" data-enter-topic="${t}">去练${TOPICS[t]} →</button>`).join('')}</div>`;
}

function latestDiagnosis() { return state.records.findLast(r => r.diagnosis)?.diagnosis; }

function renderOnboarding() {
  const o = state.onboarding;
  if (o.phase === 'intro') return `<section class="panel onboarding"><div class="eyebrow">FIND YOUR START</div><h1>先用 6 题，找到练习起点。</h1><p>牌型识别 2 题、位置 1 题、赔率 1 题、下注流程 2 题。沿用情境作答，选择行动、回答知识题、简述理由和信心。</p><p>答错的题会对应到训练方向；已提交的诊断作答进入记录。随时可跳过。</p><div class="export-buttons"><button class="button primary" data-diagnosis-start="true" ${state.loading ? 'disabled' : ''}>开始诊断 →</button><button class="button secondary" data-diagnosis-skip="true">跳过，直接练习</button></div></section>`;
  if (o.phase === 'result') {
    const last = state.records.findLast(r => r.diagnosis?.runId === o.runId);
    return `<section class="panel onboarding"><h1>从你的误区开始练。</h1>${diagnosisResultHTML(diagnosisSummary(state.records, o.runId), last?.diagnosis.status)}<button class="text-button" data-diagnosis-skip="true">自由选择训练方向</button></section>`;
  }
  const q = currentQuestion(), d = draft(), item = DIAGNOSTIC_ITEMS[o.index];
  return `<div class="view-header"><div><div class="eyebrow">FIND YOUR START</div><h1>入门诊断 · ${o.index + 1} / ${DIAGNOSTIC_ITEMS.length}</h1><p>${item.category} · 已提交的作答会保留，随时可跳过。</p></div><button class="button secondary" data-diagnosis-skip="true">跳过余下诊断，直接练习</button></div>
    <div class="practice-grid"><article class="table-card"><div class="scenario-heading"><h2>${q.title}</h2><p>${q.prompt}</p></div>${renderTable(q)}<div class="history-line"><strong>行动轨迹</strong>${q.history.map(escape).join(' → ')}</div><details class="assumptions"><summary>题设与训练假设</summary><p>${q.assumption}</p></details></article><aside class="decision-card" aria-label="诊断作答与反馈">${d.record ? feedbackHTML(d.record) : formHTML(q, d)}</aside></div>`;
}

function renderPractice() {
  if (state.onboarding) { $('#practice-view').innerHTML = renderOnboarding(); return; }
  const q = currentQuestion(), d = draft(), list = questions(), index = list.findIndex(x => x.id === q.id);
  const seen = new Set(state.records.map(r => r.questionId));
  const baseCount = QUESTIONS.filter(q => !q.variant).length, variantCount = QUESTIONS.length - baseCount;
  const topicList = QUESTIONS.filter(q => state.topic === 'all' || q.topic === state.topic);
  const topicBase = topicList.filter(q => !q.variant).length, topicVariant = topicList.length - topicBase;
  $('#practice-view').innerHTML = `<div class="intro"><div><div class="eyebrow">THE DECISION ROOM</div><h1>在牌桌上，练习更好的决策。</h1><p>观察局面，写下判断。让每一次练习，都留下思考的痕迹。</p></div><div class="intro-metric"><div class="progress-ring" style="--progress:${seen.size / QUESTIONS.length * 100}%"><span>${seen.size}<small>/ ${QUESTIONS.length}</small></span></div><div><strong>你的训练足迹</strong><small>${baseCount} 道基础 + ${variantCount} 道变式</small></div></div></div>
    <details class="panel diagnosis-summary"><summary>${latestDiagnosis() ? '查看最近诊断与方向建议' : '做一次可跳过的入门诊断'}</summary>${latestDiagnosis()?.result ? diagnosisResultHTML(latestDiagnosis().result, latestDiagnosis().status) : '<p>6 道情境题，帮助找到练习起点。</p>'}<button class="text-button" data-diagnosis-start="true">重新开始 6 题诊断</button></details>
    ${state.topic !== 'all' ? stageHintHTML(stageProgress(state.records, state.topic)) : ''}
    <div class="filters"><div class="topic-filters" role="group" aria-label="训练方向">${Object.entries({ all: '全部训练', ...TOPICS }).map(([id, name]) => `<button data-topic="${id}" aria-pressed="${id === state.topic}">${name}</button>`).join('')}</div><label class="mode-select"><span>题型</span><select id="mode-select" aria-label="题型"><option value="base" ${state.mode === 'base' ? 'selected' : ''}>基础题 · ${topicBase} 道</option><option value="variant" ${state.mode === 'variant' ? 'selected' : ''}>变式题 · ${topicVariant} 道</option><option value="all" ${state.mode === 'all' ? 'selected' : ''}>全部 · ${topicList.length} 道</option></select></label></div>
    <div class="practice-grid"><div><article class="table-card"><div class="scenario-heading"><div class="meta-line"><span class="tag ${q.variant ? 'variant' : ''}">${q.variant ? '变式训练' : '基础训练'}</span><span>${TOPICS[q.topic]}</span><span>·</span><span>${String(index + 1).padStart(2, '0')} / ${String(list.length).padStart(2, '0')}</span></div><h2>${q.title}</h2><p>${q.prompt}</p></div>${renderTable(q)}<div class="table-facts"><div><span>你的位置</span><strong>${q.hero}<small>${POSITION_NAMES[q.hero]}</small></strong></div><div><span>跟注需补</span><strong>${fmt(q.toCall)}<small>BB</small></strong></div><div><span>你的剩余筹码</span><strong>${fmt(q.stack)}<small>BB</small></strong></div></div><div class="history-line"><strong>行动轨迹</strong>${q.history.length ? q.history.map(escape).join('<span class="arrow">→</span>') : '盲注已放入底池，轮到你第一个行动。'}</div><details class="assumptions"><summary>题设与训练假设</summary><p>${q.assumption}<br>${q.change}</p></details></article>
    <nav class="question-pager" aria-label="题目导航"><button class="pager-arrow" data-offset="-1" ${index === 0 ? 'disabled' : ''}>← 上一题</button><div class="question-dots">${list.map((item, i) => `<button data-question="${item.id}" class="${i === index ? 'current' : ''} ${seen.has(item.id) ? 'done' : ''}" ${i === index ? 'aria-current="step"' : ''} aria-label="第 ${i + 1} 题：${item.title}${seen.has(item.id) ? '，已练习' : ''}">${i + 1}</button>`).join('')}</div><button class="pager-arrow" data-offset="1" ${index === list.length - 1 ? 'disabled' : ''}>下一题 →</button></nav></div>
    <aside class="decision-card" aria-label="作答与反馈">${d.record ? feedbackHTML(d.record) : formHTML(q, d)}</aside></div>`;
}

function badges(r) {
  const f = r.feedback;
  return `${!f.objectivelyCorrect ? '<span class="badge error">客观错误</span> ' : '<span class="badge">客观通过</span> '}<span class="badge ${f.strategyStatus === 'aligned' ? '' : 'warn'}">${{ aligned: '符合参考', different: '策略待讨论', uncertain: '信息不足' }[f.strategyStatus]}</span>${r.decision.confidence <= 2 ? ' <span class="badge warn">低信心</span>' : ''}`;
}
function reasonHTML(decision) {
  if (!decision) return '';
  const tags = Array.isArray(decision.reasonTags) ? decision.reasonTags : [];
  const text = String(decision.reason || '').trim();
  if (!tags.length && !text) return '<blockquote class="feedback-reason">未填写</blockquote>';
  return `${tags.length ? `<p class="reason-tag-line">判断依据：${tags.map(tag => `<span class="reason-chip">${escape(tag)}</span>`).join(' ')}</p>` : '<p class="reason-tag-line">判断依据：旧记录未使用标签</p>'}${text ? `<blockquote class="feedback-reason">${escape(text)}</blockquote>` : ''}`;
}

function emptyState(title, description) { return `<div class="empty"><div class="empty-icon" aria-hidden="true">♧</div><h2>${title}</h2><p>${description}</p><button class="button primary" data-view="practice">去练习室 →</button></div>`; }
function exportButtons() { return '<div class="export-buttons"><button class="button secondary" data-export="json">↓ 导出 JSON</button><button class="button primary" data-export="md">↓ 导出 Markdown</button></div>'; }
function renderReview() {
  const pending = [...latestByQuestion(state.records).values()].filter(r => r.feedback.needsReview).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const list = pending.filter(r => state.reviewFilter === 'all' || (state.reviewFilter === 'objective' && !r.feedback.objectivelyCorrect) || (state.reviewFilter === 'strategy' && r.feedback.strategyStatus === 'different') || (state.reviewFilter === 'uncertain' && r.feedback.strategyStatus === 'uncertain') || (state.reviewFilter === 'confidence' && r.decision.confidence <= 2) || (state.reviewFilter === 'rules' && r.validationEvents.length));
  $('#review-view').innerHTML = `<div class="view-header"><div><div class="eyebrow">REFLECT & REPEAT</div><h1>把卡住的地方，再想一遍。</h1><p>${pending.length} 题待回顾 · 以每题最新记录为准，复训通过后自动更新。</p></div></div><div class="review-filters" role="group" aria-label="回顾类型">${Object.entries({ all: '全部待回顾', objective: '客观错误', strategy: '策略待讨论', uncertain: '信息不足', confidence: '低信心', rules: '规则校验' }).map(([key, name]) => `<button data-review-filter="${key}" aria-pressed="${state.reviewFilter === key}">${name}</button>`).join('')}</div>${list.length ? `<div class="review-grid">${list.map(r => { const q = r.questionSnapshot; return `<article class="review-card"><div class="meta-line"><span>${TOPICS[r.topic]} · ${r.variant ? '变式' : '基础'}</span><span>${q.id}</span></div><h2>${escape(q.title)}</h2><div>${badges(r)}</div><p>上次选择：${describeDecision(r.decision)} · 信心 ${r.decision.confidence} / 5</p>${reasonHTML(r.decision)}<p>回顾原因：${r.feedback.reviewReasons.map(escape).join('、')}</p><div class="export-buttons"><button class="button primary" data-retry="${q.id}">重练本题</button><button class="button secondary" data-jump="${q.pairId}">练对应${q.variant ? '基础题' : '变式'}</button></div></article>`; }).join('')}</div>` : emptyState(pending.length ? '这个分类暂时没有待回顾题' : state.records.length ? '暂时没有待回顾题' : '回顾，从第一次思考开始', pending.length ? '可切换分类，或继续新练习。' : '客观错误、策略差异、信息不足与低信心都会在这里留下入口。')}`;
}

function renderHistory() {
  const list = [...state.records].reverse().filter(r => (state.historyTopic === 'all' || r.topic === state.historyTopic) && (state.historyResult === 'all' || (state.historyResult === 'error' && !r.feedback.objectivelyCorrect) || (state.historyResult === 'uncertain' && r.feedback.strategyStatus === 'uncertain')));
  $('#history-view').innerHTML = `<div class="view-header"><div><div class="eyebrow">YOUR THINKING JOURNAL</div><h1>记录决定，也记录为什么。</h1><p>共 ${state.records.length} 次作答 · 导出包含全部记录，可手动交给 Game Theory Coach。</p></div>${exportButtons()}</div><div class="history-toolbar"><div><select id="history-topic" aria-label="记录训练方向">${Object.entries({ all: '全部训练方向', ...TOPICS }).map(([id, name]) => `<option value="${id}" ${id === state.historyTopic ? 'selected' : ''}>${name}</option>`).join('')}</select> <select id="history-result" aria-label="记录结果"><option value="all" ${state.historyResult === 'all' ? 'selected' : ''}>全部结果</option><option value="error" ${state.historyResult === 'error' ? 'selected' : ''}>客观错误</option><option value="uncertain" ${state.historyResult === 'uncertain' ? 'selected' : ''}>信息不足</option></select></div><span>显示 ${list.length} 条 · 点击展开详情</span></div>${list.length ? `<div class="history-list">${list.map(r => `<details class="history-record"><summary><div class="record-title"><strong>${escape(r.questionSnapshot.title)}</strong><small>${date(r.createdAt)} · ${r.questionId}${state.unsaved.has(r.id) ? ' · 未持久化' : ''}</small></div><div class="record-decision">${describeDecision(r.decision)}<small>信心 ${r.decision.confidence} / 5 · ${Math.round(r.durationMs / 1000)} 秒</small></div><div class="record-badges">${badges(r)}</div></summary><div class="record-body"><p>${escape(r.questionSnapshot.prompt)}</p><strong>判断依据</strong>${reasonHTML(r.decision)}${recordLearningHTML(r)}${r.feedback.checks.map(c => `<p>${c.pass ? '✓' : '×'} ${escape(c.label)}：回答 ${escape(c.received)} / 参考 ${escape(c.expected)}</p>`).join('')}<p>${escape(r.feedback.strategyExplanation)}</p><p>规则拦截：${r.validationEvents.length} 次。${r.validationEvents.map(e => escape(e.message)).join('；')}</p><button class="button secondary" data-retry="${r.questionId}">再练这道题</button></div></details>`).join('')}</div>` : emptyState(state.records.length ? '没有匹配的记录' : '你的第一条训练记录，等你开始。', '每次完整提交都会保存局面、行动、理由、信心与反馈。')}`;
}

function renderStats() {
  const s = summarize(state.records);
  $('#stats-view').innerHTML = `<div class="view-header"><div><div class="eyebrow">SMALL STEPS, VISIBLE PROGRESS</div><h1>看见自己的决策习惯。</h1><p>统计只描述这份固定题库中的练习，帮助找到下一步方向。</p></div>${exportButtons()}</div><div class="summary-strip"><div class="stat-tile"><span>累计作答</span><strong>${s.attempts}</strong><small>覆盖 ${s.uniqueQuestions} / ${QUESTIONS.length} 道题</small></div><div class="stat-tile"><span>客观检查通过率</span><strong>${pct(s.objectiveAccuracy)}</strong><small>${s.objectiveCorrect} / ${s.objectiveTotal} 次全部通过</small></div><div class="stat-tile"><span>待回顾题目</span><strong>${s.reviewCount}</strong><small>按每题最新记录计算</small></div><div class="stat-tile"><span>平均信心</span><strong>${s.averageConfidence == null ? '—' : s.averageConfidence.toFixed(1)}</strong><small>5 级量表 · 自我报告</small></div></div><div class="charts-grid"><section class="panel"><h2>各训练方向，分别看进步</h2><p class="panel-subtitle">客观检查全部通过的作答次数 / 该方向总作答次数。阶段提示另按每道不同题的最新结果：至少 5 题且通过率 ≥60%，或覆盖满 min(8, 该方向题量) 题。</p>${Object.entries(TOPICS).map(([id, name]) => { const t = summarize(state.records.filter(r => r.topic === id)); return `<div class="topic-row"><header><span>${name}</span><small>${t.objectiveCorrect} / ${t.attempts} · ${pct(t.objectiveAccuracy)}</small></header><div class="bar" role="img" aria-label="${name}客观通过率 ${pct(t.objectiveAccuracy)}"><span style="width:${(t.objectiveAccuracy || 0) * 100}%"></span></div><footer>已练习 ${t.uniqueQuestions} / ${QUESTIONS.filter(q => q.topic === id).length} 题</footer>${stageHintHTML(stageProgress(state.records, id))}</div>`; }).join('')}</section><section class="panel"><h2>信心与判断，是否一致？</h2><p class="panel-subtitle">每个信心等级的客观通过率；样本少时不作能力推断。</p><div class="calibration">${[1, 2, 3, 4, 5].map(n => { const t = summarize(state.records.filter(r => r.decision.confidence === n)); return `<div class="calibration-row"><span>信心 ${n} 级</span><div class="bar"><span style="width:${(t.objectiveAccuracy || 0) * 100}%"></span></div><span>${t.objectiveCorrect} / ${t.attempts}</span></div>`; }).join('')}</div><div class="insight">高信心（4–5 级）客观错误 <strong>${s.highConfidenceErrors}</strong> 次。${s.highConfidenceErrors ? '可以从这些记录开始，检查是否忽略了价格、行动顺序或题设。' : '持续记录，逐渐观察你的信心如何对应实际判断。'}</div></section></div><div class="stats-explainer">策略参考一致 ${s.strategyAligned} / ${s.strategyJudged} 次；信息不足 ${s.uncertain} 次单列。已提交记录中共触发 ${s.ruleInterceptions} 次规则校验。诊断题与普通练习一起计入统计；跳过未作答题不计数。策略偏离不混入客观错误，理由、自释与标签不评分，不以输赢评价决策。</div>`;
}

function renderStatus() {
  const pending = [...latestByQuestion(state.records).values()].filter(r => r.feedback.needsReview).length;
  $('#review-count').textContent = pending;
  $('#storage-status').innerHTML = `<i></i>${state.loading ? '正在连接本地数据库' : state.unsaved.size ? `${state.unsaved.size} 条记录尚未持久化` : state.db ? '本地自动保存已就绪' : '临时模式 · 请及时导出'}`;
  $('#notice').innerHTML = `${isTest ? '<div class="notice-box test-banner">隔离测试环境：此页不会写入你的正式训练数据库。</div>' : ''}${state.error ? `<div class="notice-box">${escape(state.error)} ${state.unsaved.size ? `本页有 ${state.unsaved.size} 条记录尚未持久化，关闭或刷新会丢失，请先导出。` : '请先导出本页记录，再尝试刷新。'}<button class="button secondary" id="retry-storage">重试本地保存</button><button class="button secondary" data-export="json">导出 JSON</button></div>` : ''}`;
}
function renderDataViews() { renderReview(); renderHistory(); renderStats(); renderStatus(); }
function mountPlayView() {
  if (!playView) {
    playView = mountPlay($('#play-view'), {
      escape, fmt,
      onFinish: record => { if (state.db) savePlayHand(state.db, record).catch(error => { toast(`对局记录保存失败：${error.message}`); }); },
    });
  }
}

function showView(view, focus = false) {
  if (!viewNames[view]) view = 'practice';
  captureDraft();
  state.view = view;
  if (view === 'rules' && !rulesView) rulesView = mountRules($('#rules-view'), { card, renderTable, escape, storageKey: `${databaseName}:rules-progress` });
  if (view === 'play') mountPlayView();
  if (view === 'multi' && !multiView) multiView = mountMulti($('#multi-view'), { onFinish: record => {
    if (!state.db) return Promise.reject(new Error('本地数据库不可用'));
    return savePlayHand(state.db, record);
  } });
  if (view === 'hands') void renderPlayHistory($('#hands-view'), () => {
    if (!state.db) throw new Error('本地数据库尚未就绪或不可用');
    return readPlayHands(state.db);
  });
  for (const key of Object.keys(viewNames)) $(`#${key}-view`).hidden = key !== view;
  for (const btn of document.querySelectorAll('.main-nav button')) {
    if (btn.dataset.view === view) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
  }
  $('#view-label').textContent = viewNames[view];
  if (location.hash !== `#${view}`) history.replaceState(null, '', `#${view}`);
  if (focus) { $('#main').focus({ preventScroll: true }); window.scrollTo({ top: 0, behavior: 'instant' }); }
}
function changeQuestion(id, retry = false) {
  if (state.saving || !QUESTION_MAP.has(id)) return;
  captureDraft();
  if (retry) state.drafts.delete(id);
  state.currentId = id;
  renderPractice();
}
async function jumpQuestion(id) {
  const q = QUESTION_MAP.get(id);
  if (!q || state.saving) return;
  if (state.onboarding) await skipDiagnosis();
  captureDraft();
  state.topic = 'all'; state.mode = q.variant ? 'variant' : 'base';
  changeQuestion(id, true);
  showView('practice', true);
}
function toast(message) {
  $('#toast').textContent = message; $('#toast').hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { $('#toast').hidden = true; }, 4500);
}

function rememberOnboarding() {
  try { localStorage.setItem(`${databaseName}:onboarding-dismissed`, '1'); } catch { /* A preference must never block practice. */ }
}

function beginDiagnosis() {
  if (state.loading || state.saving) return;
  captureDraft();
  state.onboarding = { phase: 'active', runId: uuid(), index: 0 };
  state.currentId = DIAGNOSTIC_ITEMS[0].questionId;
  state.drafts.delete(state.currentId);
  renderPractice(); showView('practice', true);
}

function nextDiagnostic() {
  const o = state.onboarding;
  if (state.saving || o?.phase !== 'active' || !draft().record) return;
  if (o.index + 1 === DIAGNOSTIC_ITEMS.length) o.phase = 'result';
  else {
    o.index++;
    state.currentId = DIAGNOSTIC_ITEMS[o.index].questionId;
    state.drafts.delete(state.currentId);
  }
  renderPractice(); $('#main').focus({ preventScroll: true });
}

async function skipDiagnosis() {
  if (state.saving) return;
  const o = state.onboarding;
  const last = o?.runId ? state.records.findLast(r => r.diagnosis?.runId === o.runId) : null;
  if (last && last.diagnosis.status === 'in-progress') {
    state.saving = true;
    await persistRecord({ ...last, diagnosis: { ...last.diagnosis, status: 'skipped', finishedAt: new Date().toISOString(), result: diagnosisSummary(state.records, o.runId) } });
    state.saving = false;
  }
  rememberOnboarding();
  state.onboarding = null;
  state.topic = 'all'; state.mode = currentQuestion().variant ? 'variant' : 'base';
  if (o?.phase === 'active' || o?.phase === 'result') state.drafts.delete(state.currentId);
  renderPractice(); renderDataViews();
}

async function enterTopic(topic) {
  if (state.loading || state.saving || !TOPICS[topic]) return;
  if (state.onboarding) await skipDiagnosis();
  captureDraft();
  const id = topicEntry(state.records, topic, latestDiagnosis()?.result?.mistakes);
  state.topic = topic; state.mode = QUESTION_MAP.get(id).variant ? 'variant' : 'base';
  changeQuestion(id, true); showView('practice', true);
}

async function persistRecord(record) {
  const r = { ...record, persistence: 'indexeddb' };
  try {
    if (!state.db) throw new Error('本地数据库暂不可用。');
    await saveAttempt(state.db, r);
    state.unsaved.delete(r.id);
    if (!state.unsaved.size) state.error = '';
  } catch (error) {
    r.persistence = 'memory'; state.unsaved.add(r.id); state.error = `本地保存未完成：${error.message || '浏览器拒绝写入'}。`;
  }
  const index = state.records.findIndex(existing => existing.id === r.id);
  if (index < 0) state.records.push(r); else state.records[index] = r;
  state.records.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const d of state.drafts.values()) if (d.record?.id === r.id) d.record = r;
  return r;
}

function captureReflection() {
  const form = $('#attribution-form');
  if (!form) return;
  state.reflectionDrafts.set(form.dataset.recordId, {
    selfNote: form.querySelector('[name=selfNote]').value,
    tags: [...form.querySelectorAll('[name=attributionTag]:checked')].map(input => input.value),
  });
  const status = form.querySelector('[role=status]');
  if (status) status.textContent = '当前归因尚未保存。';
}

async function submitAttribution(event) {
  event.preventDefault();
  if (state.saving) return;
  captureReflection();
  const id = event.target.dataset.recordId;
  const r = state.records.find(record => record.id === id), a = state.reflectionDrafts.get(id);
  if (!r || !a) return;
  state.saving = true;
  for (const control of event.target.querySelectorAll('input, textarea, button')) control.disabled = true;
  await persistRecord({ ...r, attribution: normalizeAttribution(a.selfNote, a.tags) });
  state.reflectionDrafts.delete(id); state.revealed.add(id); state.saving = false;
  renderPractice(); renderDataViews();
}

async function submitDecision(event) {
  event.preventDefault();
  if (state.saving || state.loading || draft().record) return;
  captureDraft();
  const q = currentQuestion(), d = draft();
  const decision = { action: d.action, amount: ['bet', 'raise'].includes(d.action) ? Number(d.amount) : null, objectiveAnswer: d.objectiveAnswer, reason: d.reason.trim(), reasonTags: d.reasonTags || [], confidence: Number(d.confidence) };
  // Preserve blank amount for validation; Number('') would otherwise silently become zero.
  if (['bet', 'raise'].includes(d.action) && String(d.amount).trim() === '') decision.amount = '';
  const validation = validateDecision(q, decision, { reasonTags: true });
  if (!validation.valid) {
    if (validation.kind === 'legality') d.validationEvents.push({ at: new Date().toISOString(), message: validation.message, action: d.action, amount: d.amount });
    const error = $('#form-error'); error.textContent = validation.message; error.hidden = false;
    error.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return;
  }
  state.saving = true;
  const submit = $('#decision-form [type=submit]'); submit.disabled = true; submit.textContent = '正在保存…';
  const r = { id: uuid(), schemaVersion: 1, appVersion: APP_VERSION, bankVersion: BANK_VERSION, sessionId: state.sessionId, createdAt: new Date().toISOString(), questionId: q.id, familyId: q.family, topic: q.topic, variant: q.variant, questionSnapshot: structuredClone(q), decision, feedback: evaluate(q, decision, d.validationEvents, { reasonTags: true }), validationEvents: structuredClone(d.validationEvents), durationMs: Math.max(0, Date.now() - d.startedAt), persistence: 'indexeddb' };
  const o = state.onboarding;
  if (o?.phase === 'active') {
    const completed = o.index + 1 === DIAGNOSTIC_ITEMS.length;
    r.diagnosis = { runId: o.runId, index: o.index + 1, total: DIAGNOSTIC_ITEMS.length,
      category: DIAGNOSTIC_ITEMS[o.index].category, status: completed ? 'completed' : 'in-progress',
      mistakenTopic: r.feedback.objectivelyCorrect ? null : q.topic,
      ...(completed ? { finishedAt: r.createdAt } : {}) };
    r.diagnosis.result = diagnosisSummary([...state.records, r], o.runId);
    if (completed) rememberOnboarding();
  }
  const progress = stageProgress([...state.records, r], q.topic);
  if (progress.eligible) r.stageHint = { ...progress, checkedAt: r.createdAt };
  d.record = await persistRecord(r); state.saving = false;
  renderPractice(); renderDataViews();
  $('#feedback')?.focus({ preventScroll: true });
}

async function retryStorage() {
  if (state.saving) return;
  state.saving = true;
  const btn = $('#retry-storage'); if (btn) { btn.disabled = true; btn.textContent = '正在重试…'; }
  try {
    if (state.db) state.db.close();
    state.db = await openDatabase(databaseName);
    for (const r of state.records.filter(r => state.unsaved.has(r.id))) {
      await saveAttempt(state.db, { ...r, persistence: 'indexeddb' });
      r.persistence = 'indexeddb'; state.unsaved.delete(r.id);
    }
    state.error = '';
    await refreshRecords();
    toast('本地记录已保存。');
  } catch (error) { state.error = `本地保存仍未完成：${error.message}。`; }
  finally { state.saving = false; renderPractice(); renderDataViews(); }
}

async function refreshRecords() {
  if (!state.db) return;
  try {
    const saved = await readAttempts(state.db), map = new Map(saved.map(r => [r.id, r]));
    for (const r of state.records) if (state.unsaved.has(r.id)) map.set(r.id, r);
    state.records = [...map.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const d of state.drafts.values()) if (d.record && map.has(d.record.id)) d.record = map.get(d.record.id);
    renderDataViews();
  } catch (error) { state.error = `无法读取本地记录：${error.message}。`; renderStatus(); }
}

document.addEventListener('submit', event => {
  if (event.target.id === 'decision-form') return submitDecision(event);
  if (event.target.id === 'attribution-form') return submitAttribution(event);
});
document.addEventListener('input', event => {
  if (event.target.closest('#decision-form')) captureDraft();
  if (event.target.closest('#attribution-form')) captureReflection();
});
document.addEventListener('change', event => {
  if (event.target.closest('#decision-form')) captureDraft();
  if (event.target.closest('#attribution-form')) captureReflection();
  if (event.target.id === 'mode-select') { if (state.saving) return; captureDraft(); state.mode = event.target.value; state.currentId = questions()[0].id; renderPractice(); }
  if (event.target.id === 'history-topic') { state.historyTopic = event.target.value; renderHistory(); }
  if (event.target.id === 'history-result') { state.historyResult = event.target.value; renderHistory(); }
});
document.addEventListener('click', async event => {
  const button = event.target.closest('button'); if (!button || button.disabled) return;
  if (button.dataset.view) { showView(button.dataset.view, true); return; }
  if (button.dataset.export) {
    const result = downloadReport(state.records, button.dataset.export, state.unsaved.size || !state.db ? 'mixed-or-memory' : 'indexeddb');
    toast(`已发起导出 ${state.records.length} 条记录：${result.filename}`); return;
  }
  if (button.id === 'retry-storage') { retryStorage(); return; }
  if (button.dataset.reviewFilter) { state.reviewFilter = button.dataset.reviewFilter; renderReview(); return; }
  if (state.saving) return;
  if (button.dataset.diagnosisStart) { beginDiagnosis(); return; }
  if (button.dataset.diagnosisSkip) { await skipDiagnosis(); return; }
  if (button.dataset.diagnosisNext) { nextDiagnostic(); return; }
  if (button.dataset.enterTopic) { await enterTopic(button.dataset.enterTopic); return; }
  if (button.dataset.skipAttribution) { state.revealed.add(button.dataset.skipAttribution); renderPractice(); return; }
  if (button.dataset.topic) { captureDraft(); state.topic = button.dataset.topic; state.currentId = questions()[0].id; renderPractice(); }
  if (button.dataset.action) {
    captureDraft(); draft().action = button.dataset.action;
    for (const b of document.querySelectorAll('[data-action]')) b.setAttribute('aria-pressed', b.dataset.action === draft().action);
    $('#raise-field').hidden = !['bet', 'raise'].includes(draft().action);
    $('#form-error').hidden = true;
  }
  if (button.dataset.question) changeQuestion(button.dataset.question);
  if (button.dataset.offset) { const list = questions(), index = list.findIndex(q => q.id === state.currentId) + Number(button.dataset.offset); if (list[index]) changeQuestion(list[index].id); }
  if (button.dataset.retry) await jumpQuestion(button.dataset.retry);
  if (button.dataset.jump) await jumpQuestion(button.dataset.jump);
  if (button.dataset.next) { const list = questions(), index = list.findIndex(q => q.id === state.currentId); if (list[index + 1]) changeQuestion(list[index + 1].id); else { showView('history', true); toast('这一组已走到最后，可在记录中复盘，或切换变式继续训练。'); } }
  if (button.id === 'help-button') $('#help-dialog').showModal();
  if (button.id === 'close-help') $('#help-dialog').close();
});
// Dialog close does not bubble; capture covers the close button, Escape and close().
document.addEventListener('close', event => {
  if (event.target.id === 'help-dialog') $('#help-button').focus();
}, true);
window.addEventListener('hashchange', () => showView(location.hash.slice(1)));
window.addEventListener('focus', () => { if (!state.loading && !state.saving) refreshRecords(); });

async function boot() {
  renderPractice(); renderDataViews(); showView(location.hash.slice(1));
  if (location.protocol === 'file:') state.error = '请通过 python3 server.py 启动，并使用 http://127.0.0.1:8765 访问。';
  else try { state.db = await openDatabase(databaseName); state.records = await readAttempts(state.db); }
  catch (error) { state.error = `数据库不可用：${error.message}。本次训练将进入临时模式。`; }
  let dismissed = state.records.some(r => ['completed', 'skipped'].includes(r.diagnosis?.status));
  try { dismissed ||= localStorage.getItem(`${databaseName}:onboarding-dismissed`) === '1'; } catch { /* Optional preference. */ }
  if (!dismissed) state.onboarding = { phase: 'intro' };
  else if (latestDiagnosis()?.result) {
    const result = latestDiagnosis().result, topic = result.recommendedTopics[0];
    state.currentId = topicEntry(state.records, topic, result.mistakes);
    state.topic = topic; state.mode = currentQuestion().variant ? 'variant' : 'base';
  }
  state.loading = false; renderPractice(); renderDataViews();
  document.documentElement.dataset.ready = 'true';
}
boot().catch(error => { $('#practice-view').innerHTML = `<div class="fatal">练习室初始化失败：${escape(error.message)}。请查看 README，并通过本地服务重新打开。</div>`; });

  return __exports;
})();

// 入口
__m['js/app.js'];
