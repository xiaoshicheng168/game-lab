import { createHand, legalFor, validatePlayAction, applyAction, activeSeats } from './multi-engine.js';
import { OPEN_RANGES, preflopAction, multiPostflopAction } from './multi-ai.js';
import { createMultiEquityCache } from './multi-equity.js';
import { makeRng, seedFromText } from './cards.js';
import { reviewHand } from './play-review.js';
export const APPROXIMATION = 'eHu = e_all^(1/n) 假设对手之间独立，真实多路胜率会略高于该换算，因此 AI 在多人桌会偏保守一点。对手按开局范围等权抽样，不逐街收窄；BB 使用 BB_DEFEND。翻前按范围表；翻牌、转牌、河牌各 3000 次抽样，均为近似（多路河牌不做精确枚举，组合数到千万级）。';
export function createSession({ seed = 'h2-session', handNo = 1, button = 0, equityCache = createMultiEquityCache() } = {}) {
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
