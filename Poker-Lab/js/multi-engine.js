import { FULL_DECK, shuffle, makeRng, seedFromText } from './cards.js';
import { scoreBest, bestFive, categoryOf } from './evaluator.js';
import { legalFor, validatePlayAction, STREETS, STREET_CARDS } from './play-engine.js';
export { legalFor, validatePlayAction };
export const SEATS = ['hero', 'ai1', 'ai2', 'ai3']; // clockwise; physical seats never change
const map = value => Object.fromEntries(SEATS.map(s => [s, value]));
export function createHand({ seed = 'h2', handNo = 1, button = 0 } = {}) {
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
export const activeSeats = state => state.seats.filter(s => !state.folded[s]);
export const actionOrder = state => (state.street === 'preflop' ? ['UTG', 'BTN', 'SB', 'BB'] : ['SB', 'BB', 'UTG', 'BTN']).map(p => state.seats.find(s => state.positions[s] === p));
export function assertNoSidePot(state) {
  const live = activeSeats(state), first = state.invested[live[0]];
  if (live.some(s => state.invested[s] !== first)) throw new Error('需要边池：摊牌时未弃牌玩家累计投入不等，停止结算。');
}
export function showdown(state) {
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
export function applyAction(state, seat, decision) {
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
