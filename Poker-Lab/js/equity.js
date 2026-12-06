// Equity estimation for the head-up play mode.
// Preflop / flop / turn: Monte Carlo over the opponent's range.
// River: exact enumeration (no sampling needed).
import { FULL_DECK, RANKS, SUITS, valueOf, suitOf, RANK_VALUE, makeRng } from './cards.js';
import { scoreBest, compareScores } from './evaluator.js';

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
export function expandToken(token) {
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

export function expandRange(tokens) {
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

export const comboKey = combo => [...combo].sort().join('');

export function removeCombosWith(combos, dead) {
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
export function equityVsRange({ hole, board = [], range, iterations = 3000, rng = makeRng(1), exactRiver = true }) {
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
export function equityVsHand({ hole, villainHole, board = [], iterations = 3000, rng = makeRng(7) }) {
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
export function exactEquity({ hole, villainHole, board = [] }) {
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

export { RANK_VALUE, suitOf };
