// Joint range sampling: reject the entire tuple on collision, preserving equal
// weight for every compatible combination of opponents' starting ranges.
import { FULL_DECK, makeRng, seedFromText } from './cards.js';
import { scoreBest } from './evaluator.js';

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
export function multiEquity({ hole, board = [], opponents, iterations = 3000, rng = makeRng(1) }) {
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
export function forEachRunout(deck, needed, visit) {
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
export function exactMultiEquity({ holes, board = [] }) {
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
export function createMultiEquityCache() {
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
