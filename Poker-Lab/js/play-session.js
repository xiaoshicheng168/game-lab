// Session controller for the head-up play mode: owns the current hand, drives the AI,
// and produces the per-hand record that goes to IndexedDB (store: playHands).
import { createHand, legalFor, applyAction, validatePlayAction, STREET_NAMES, actionTrace, START_STACK } from './play-engine.js';
import { preflopAction, postflopAction, createEquityCache, HERO_RANGE_COMBOS } from './ai.js';
import { makeRng, seedFromText } from './cards.js';
import { equityVsRange } from './equity.js';

export function createSession({ seed = 'h1-session', button = 'hero', handNo = 1, equityCache = createEquityCache() } = {}) {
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
