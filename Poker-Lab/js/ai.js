// Head-up AI for the H1 play mode. Heuristic + live equity, explicitly NOT GTO.
// Every range and threshold below is taken verbatim from the H1 task book (§4).
import { handNotation, makeRng, seedFromText } from './cards.js';
import { expandRange, equityVsRange } from './equity.js';

// §4.1 AI opening range on the button (small blind).
export const SB_OPEN = [
  '22+', 'A2s+', 'A2o+',
  'K5s+', 'Q7s+', 'J8s+',
  'T8s', 'T9s', '97s', '98s', '86s', '87s', '75s', '76s', '65s', '54s',
  'K9o+', 'Q9o+', 'J9o+', 'T9o',
];
// §4.1 AI defending range in the big blind.
export const BB_DEFEND = [
  '22+', 'A2s+', 'A2o+', 'K2s+', 'Q2s+', 'J2s+',
  'T7s+', '96s+', '85s+', '74s+', '63s+', '53s', '43s',
  'K8o+', 'Q9o+', 'J9o+', 'T9o', '98o', '87o',
];
// Top of each range used for 3-bet / 4-bet decisions (§4.1).
export const SB_VALUE_3BET = ['77+', 'AJs+', 'AJo+', 'KQs'];
export const BB_VALUE_3BET = ['TT+', 'AK', 'AQs'];
export const CONTINUE_VS_3BET = ['99+', 'AK'];

// The range the AI puts the human on after the flop. The task book does not fix a
// single number here, so we reuse the human's own plausible opening/defending range.
// Documented as an approximation in RECEIPT.md.
export const HERO_POSTFLOP_RANGE = [...SB_OPEN, ...BB_DEFEND];

const toKeys = tokens => new Set(expandRange(tokens).map(combo => [...combo].sort().join('')));
const keyOf = hole => [...hole].sort().join('');

export const RANGE_KEYS = {
  open: toKeys(SB_OPEN),
  defend: toKeys(BB_DEFEND),
  openValue: toKeys(SB_VALUE_3BET),
  defendValue: toKeys(BB_VALUE_3BET),
  continueVs3bet: toKeys(CONTINUE_VS_3BET),
};

export const HERO_RANGE_COMBOS = expandRange(HERO_POSTFLOP_RANGE);

export const inRange = (keys, hole) => keys.has(keyOf(hole));
const pctInt = e => `${Math.round(e * 100)}%`;
const half = x => Math.max(0.5, Math.round(x * 2) / 2);
const clampTo = (x, max) => Math.min(half(x), max);

// §4.1 preflop. position is 'SB' (button) or 'BB'.
// raiseCount = number of raises already made this street by either player.
export function preflopAction({ position, hole, currentBet, streetInvested, stackLeft, raiseCount, rng, canRaise = true, toCall = 0 }) {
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
export function postflopAction({ street, pot, toCall, currentBet, streetInvested, stackLeft, equity, rng, canBet = true, canRaise = null }) {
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
export function createEquityCache() {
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
