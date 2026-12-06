// Head-up no-limit hold'em state machine for the H1 play mode.
// Rules follow the H1 task book §3: button = small blind, button acts first preflop,
// big blind acts first after the flop, 0.5 BB chip unit, no rake, no ante.
import { FULL_DECK, shuffle, makeRng, seedFromText, cardLabel } from './cards.js';
import { scoreBest, bestFive, categoryOf, compareScores } from './evaluator.js';

export const START_STACK = 100;
export const SMALL_BLIND = 0.5;
export const BIG_BLIND = 1;
export const STREETS = ['preflop', 'flop', 'turn', 'river'];
export const STREET_NAMES = { preflop: '翻牌前', flop: '翻牌', turn: '转牌', river: '河牌' };
export const STREET_CARDS = { preflop: 0, flop: 3, turn: 4, river: 5 };

const round2 = n => Math.round(n * 100) / 100;
const roundHalf = n => Math.round(n * 2) / 2;
const opponent = seat => (seat === 'hero' ? 'ai' : 'hero');
const positionOf = (state, seat) => (state.sbSeat === seat ? 'SB' : 'BB');

export function createHand({ handNo = 1, button = 'hero', stacks = { hero: START_STACK, ai: START_STACK }, seed = 'h1' } = {}) {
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

export function legalFor(state, seat) {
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

export function validatePlayAction(state, seat, decision) {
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

export function applyAction(state, seat, decision) {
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

export const handPositionOf = positionOf;

// Human-readable trace of the hand so far, used by the result panel.
export function actionTrace(state) {
  return state.actions.map(entry => {
    const who = entry.seat === 'hero' ? '你' : 'AI';
    const name = { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注到', raise: '加注到' }[entry.action] || entry.action;
    return `${STREET_NAMES[entry.street]} · ${who} ${name}${entry.amount == null ? '' : ` ${entry.amount} BB`}`;
  });
}

export function boardLabel(board) {
  return board.map(cardLabel).join(' ');
}
