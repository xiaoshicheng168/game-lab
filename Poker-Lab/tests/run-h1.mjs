import { Script, createContext } from 'node:vm';
import { mountPlay } from '../js/play-view.js';
import { QUESTION_MAP } from '../js/questions.js';
// H1 tests: evaluator correctness, equity vectors, AI threshold branches, and a
// 1000-hand head-up simulation. Run: node tests/run-h1.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { FULL_DECK, makeRng, handNotation } from '../js/cards.js';
import { scoreBest, scoreBestNaive, categoryOf } from '../js/evaluator.js';
import { exactEquity, expandRange, equityVsRange } from '../js/equity.js';
import { preflopAction, postflopAction, RANGE_KEYS, inRange, HERO_RANGE_COMBOS, createEquityCache } from '../js/ai.js';
import { createHand, legalFor, applyAction, validatePlayAction, START_STACK } from '../js/play-engine.js';
import { createSession } from '../js/play-session.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const results = [];
async function test(label, fn) {
  const started = performance.now();
  try {
    const detail = await fn();
    results.push({ label, passed: true, ms: Math.round(performance.now() - started), detail: detail || null });
    console.log(`PASS ${label}${detail ? ` — ${detail}` : ''}`);
  } catch (error) {
    results.push({ label, passed: false, ms: Math.round(performance.now() - started), error: error.message });
    console.log(`FAIL ${label}: ${error.message}`);
  }
}
function assert(condition, message) { if (!condition) throw new Error(message); }
function near(actual, expected, tolerance, label) {
  if (Math.abs(actual - expected) > tolerance) throw new Error(`${label}: 得到 ${actual}，期望 ${expected}（容差 ±${tolerance}）`);
}

// ---------------------------------------------------------------- evaluator

await test('求值器：快速版与朴素版在 100000 手随机 7 张牌上完全一致', () => {
  const rng = makeRng(20261201);
  let mismatches = 0;
  for (let i = 0; i < 100000; i++) {
    const deck = FULL_DECK.slice();
    for (let k = 0; k < 7; k++) { const j = k + Math.floor(rng() * (deck.length - k)); [deck[k], deck[j]] = [deck[j], deck[k]]; }
    const cards = deck.slice(0, 7);
    if (scoreBest(cards) !== scoreBestNaive(cards)) mismatches++;
  }
  assert(mismatches === 0, `有 ${mismatches} 手结果不一致`);
  return '0 处差异';
});

await test('求值器：牌型类别识别（含 A-2-3-4-5 轮子顺）', () => {
  const cases = [
    [['As', 'Ks', 'Qs', 'Js', 'Ts', '2h', '3d'], '同花顺'],
    [['9s', '9h', '9d', '9c', '2s', '3h', '4d'], '四条'],
    [['9s', '9h', '9d', '2c', '2s', '3h', '4d'], '葫芦'],
    [['As', 'Ks', '9s', '5s', '2s', '3h', '4d'], '同花'],
    [['As', '2h', '3d', '4c', '5s', '9h', 'Kd'], '顺子'],
    [['9s', '9h', '9d', '2c', '7s', '3h', '4d'], '三条'],
    [['9s', '9h', '2d', '2c', '7s', '3h', '4d'], '两对'],
    [['9s', '9h', 'Kd', '2c', '7s', '3h', '4d'], '一对'],
    [['As', 'Kh', 'Qd', '9c', '7s', '3h', '2d'], '高牌'],
  ];
  for (const [cards, expected] of cases) {
    const got = categoryOf(scoreBest(cards));
    assert(got === expected, `${cards.join(' ')} 应为 ${expected}，实际 ${got}`);
  }
  const wheel = scoreBest(['As', '2h', '3d', '4c', '5s', '9h', 'Kd']);
  const sixHigh = scoreBest(['2s', '3h', '4d', '5c', '6s', '9h', 'Kd']);
  assert(sixHigh > wheel, '6 高顺应大于 5 高轮子顺');
  return '9 类牌型 + 轮子顺排序正确';
});

// ---------------------------------------------------------------- equity vectors

const VECTORS = [
  { name: 'A♠A♥ vs K♠K♥ 翻牌前', hole: ['As', 'Ah'], villain: ['Ks', 'Kh'], board: [], expect: 82.637 },
  { name: 'A♠A♥ vs K♠K♥ 公共牌 K♦7♣2♥', hole: ['As', 'Ah'], villain: ['Ks', 'Kh'], board: ['Kd', '7c', '2h'], expect: 8.586 },
  { name: 'A♠A♥ vs K♠K♥ 公共牌 K♦7♣2♥4♥', hole: ['As', 'Ah'], villain: ['Ks', 'Kh'], board: ['Kd', '7c', '2h', '4h'], expect: 4.545 },
  { name: 'A♠A♥ vs 7♠6♠ 翻牌前', hole: ['As', 'Ah'], villain: ['7s', '6s'], board: [], expect: 78.083 },
  { name: 'A♠A♥ vs 7♠6♠ 公共牌 7♥8♠9♠', hole: ['As', 'Ah'], villain: ['7s', '6s'], board: ['7h', '8s', '9s'], expect: 38.535 },
  { name: 'A♠A♥ vs 7♠6♠ 公共牌 7♥8♠9♠2♦', hole: ['As', 'Ah'], villain: ['7s', '6s'], board: ['7h', '8s', '9s', '2d'], expect: 56.818 },
  { name: 'A♠K♠ vs Q♠Q♥ 翻牌前', hole: ['As', 'Ks'], villain: ['Qs', 'Qh'], board: [], expect: 45.883 },
];

for (const vector of VECTORS) {
  await test(`胜率向量：${vector.name} = ${vector.expect}%`, () => {
    const result = exactEquity({ hole: vector.hole, villainHole: vector.villain, board: vector.board });
    near(result.equity * 100, vector.expect, 0.05, vector.name);
    return `${(result.equity * 100).toFixed(3)}%（${result.samples} 种牌面穷举）`;
  });
}

await test('蒙特卡洛与精确枚举一致（翻牌，3000 次，容差 ±1.2%）', () => {
  const range = [['Ks', 'Kh']];
  const exact = exactEquity({ hole: ['As', 'Ah'], villainHole: ['Ks', 'Kh'], board: ['Kd', '7c', '2h'] }).equity;
  const sampled = equityVsRange({ hole: ['As', 'Ah'], board: ['Kd', '7c', '2h'], range, iterations: 3000, rng: makeRng(42) }).equity;
  near(sampled * 100, exact * 100, 1.2, 'MC vs exact');
  return `精确 ${(exact * 100).toFixed(2)}% / 抽样 ${(sampled * 100).toFixed(2)}%`;
});

await test('河牌使用精确枚举而非抽样', () => {
  const result = equityVsRange({ hole: ['As', 'Ah'], board: ['Kd', '7c', '2h', '4h', '9c'], range: expandRange(['22+', 'A2s+']), iterations: 3000, rng: makeRng(3) });
  assert(result.method === 'exact', `河牌方法应为 exact，实际 ${result.method}`);
  assert(result.samples > 0, '样本数应大于 0');
  return `${result.samples} 个对手组合精确枚举`;
});

// ---------------------------------------------------------------- AI ranges

await test('范围展开：按钮位 / 大盲位 / 3bet 子范围', () => {
  const open = expandRange(['22+', 'A2s+', 'A2o+']);
  assert(open.length === 78 + 48 + 144, `22+/A2s+/A2o+ 组合数应 270，实际 ${open.length}`);
  assert(inRange(RANGE_KEYS.open, ['As', 'Ks']), 'AKs 应在开池范围');
  assert(!inRange(RANGE_KEYS.open, ['7s', '2h']), '72o 不应在开池范围');
  return `开池 ${RANGE_KEYS.open.size} 组合 / 防守 ${RANGE_KEYS.defend.size} 组合`;
});

await test('AI 翻前：范围内加注 2.5，范围外弃牌', () => {
  const raise = preflopAction({ position: 'SB', hole: ['As', 'Ks'], currentBet: 1, streetInvested: 0.5, stackLeft: 99.5, raiseCount: 0, rng: makeRng(1) });
  assert(raise.action === 'raise' && raise.amount === 2.5, `AKs 应加注到 2.5，实际 ${raise.action} ${raise.amount}`);
  const fold = preflopAction({ position: 'SB', hole: ['7s', '2h'], currentBet: 1, streetInvested: 0.5, stackLeft: 99.5, raiseCount: 0, rng: makeRng(1) });
  assert(fold.action === 'fold', `72o 应弃牌，实际 ${fold.action}`);
  return 'AKs 加注 2.5 / 72o 弃牌';
});

await test('AI 翻后阈值：无人下注分支（e=0.80 / 0.60 / 0.50 / 0.30）', () => {
  const base = { street: 'flop', pot: 5, toCall: 0, currentBet: 0, streetInvested: 0, stackLeft: 95 };
  const strong = postflopAction({ ...base, equity: 0.80, rng: () => 0.5 });
  assert(strong.action === 'bet' && strong.amount === 3.5, `e=0.80 应下注 2/3 池到 3.5，实际 ${strong.action} ${strong.amount}`);
  const slow = postflopAction({ ...base, equity: 0.80, rng: () => 0.1 });
  assert(slow.action === 'check', `e=0.80 且抽到慢打区间应过牌，实际 ${slow.action}`);
  const medium = postflopAction({ ...base, equity: 0.60, rng: () => 0.5 });
  assert(medium.action === 'bet' && medium.amount === 2.5, `e=0.60 应下注 1/2 池到 2.5，实际 ${medium.amount}`);
  const flat = postflopAction({ ...base, equity: 0.50, rng: () => 0.5 });
  assert(flat.action === 'check', `e=0.50 应过牌，实际 ${flat.action}`);
  const weakCheck = postflopAction({ ...base, equity: 0.30, rng: () => 0.9 });
  assert(weakCheck.action === 'check', `e=0.30 未触发诈唬时应过牌，实际 ${weakCheck.action}`);
  const bluff = postflopAction({ ...base, equity: 0.30, rng: () => 0.05 });
  assert(bluff.action === 'bet', `e=0.30 触发 15% 诈唬应下注，实际 ${bluff.action}`);
  return '4 个分支 + 慢打 + 诈唬';
});

await test('AI 翻后阈值：面对下注（e=0.90 / 0.50 / 0.26 / 0.20）', () => {
  const base = { street: 'turn', pot: 10, toCall: 5, currentBet: 5, streetInvested: 0, stackLeft: 60 };
  const raise = postflopAction({ ...base, equity: 0.90, rng: () => 0.5 });
  assert(raise.action === 'raise' && raise.amount === 15, `e=0.90 应加注到 15，实际 ${raise.action} ${raise.amount}`);
  const call = postflopAction({ ...base, equity: 0.50, rng: () => 0.5 });
  assert(call.action === 'call', `e=0.50（需要 33%）应跟注，实际 ${call.action}`);
  const thin = postflopAction({ ...base, equity: 0.36, rng: () => 0.5 });
  assert(thin.action === 'call', `e=0.36 刚过 33% 应 80% 跟注，实际 ${thin.action}`);
  const thinFold = postflopAction({ ...base, equity: 0.36, rng: () => 0.9 });
  assert(thinFold.action === 'fold', `e=0.36 抽到 20% 弃牌区间应弃牌，实际 ${thinFold.action}`);
  const fold = postflopAction({ ...base, equity: 0.20, rng: () => 0.5 });
  assert(fold.action === 'fold', `e=0.20 应弃牌，实际 ${fold.action}`);
  return '加注 / 跟注 / 薄跟 / 弃牌';
});

await test('AI 理由中的百分比为整数且取自本次胜率', () => {
  const result = postflopAction({ street: 'flop', pot: 6, toCall: 3, currentBet: 3, streetInvested: 0, stackLeft: 90, equity: 0.6213, rng: () => 0.5 });
  assert(/%/.test(result.reason), '理由应含百分比');
  assert(!/\d+\.\d+%/.test(result.reason), `理由里不应出现小数百分比：${result.reason}`);
  assert(result.reason.includes('62%'), `应取自 0.6213 的整数 62%：${result.reason}`);
  return result.reason;
});

// ---------------------------------------------------------------- 1000-hand simulation

await test('1000 手模拟：零非法行动、零死循环、每步 ≤300ms、筹码守恒 200 BB', () => {
  const rng = makeRng(90210);
  let maxDecision = 0, maxActions = 0, totalDecisions = 0, showdowns = 0, folds = 0;
  for (let handIndex = 1; handIndex <= 1000; handIndex++) {
    const session = createSession({ handNo: handIndex, button: handIndex % 2 ? 'hero' : 'ai', seed: 'sim' });
    let hand = session.hand;
    let guard = 0;
    while (!hand.finished) {
      if (++guard > 200) throw new Error(`第 ${handIndex} 手超过 200 个行动，疑似死循环`);
      const seat = hand.toAct;
      const legal = legalFor(hand, seat);
      let decision;
      if (seat === 'ai') {
        const started = performance.now();
        const result = session.aiTurn();
        maxDecision = Math.max(maxDecision, performance.now() - started);
        totalDecisions++;
        assert(!result.fallback, `AI 非法计划：${result.fallback}`);
        decision = result.decision;
        if (['bet', 'raise'].includes(decision.action)) {
          assert(decision.amount >= legal.minRaiseTo && decision.amount <= legal.maxRaiseTo, 'AI 尺寸超出合法区间');
          assert(result.reason.endsWith(`${decision.amount} BB`), 'AI 理由与实际金额不一致');
        }
      } else {
        // Random-but-legal human policy, so the simulation explores every branch.
        const options = ['fold', 'check', 'call', 'bet', 'raise'].filter(a => legal[a]);
        const action = options[Math.floor(rng() * options.length)];
        decision = { action, amount: null };
        if (action === 'bet' || action === 'raise') {
          const steps = Math.max(0, Math.round((legal.maxRaiseTo - legal.minRaiseTo) * 2));
          const pick = legal.minRaiseTo + 0.5 * Math.floor(rng() * (steps + 1));
          decision.amount = Math.min(legal.maxRaiseTo, Math.round(pick * 2) / 2);
        }
      }
      const validation = validatePlayAction(hand, seat, decision);
      if (!validation.valid) throw new Error(`第 ${handIndex} 手 ${seat} 非法行动 ${JSON.stringify(decision)}：${validation.message}`);
      const acted = hand.actions.length;
      if (seat === 'hero') assert(session.heroAct(decision).ok, '玩家行动失败');
      hand = session.hand;
      maxActions = Math.max(maxActions, hand.actions.length);
      assert(hand.actions.length === acted + 1, '每个行动都应被记录');
      const chips = Math.round((hand.stacks.hero + hand.stacks.ai + (hand.finished ? 0 : hand.pot)) * 100) / 100;
      if (chips !== 200) throw new Error(`第 ${handIndex} 手筹码不守恒：${chips}`);
    }
    if (hand.result.type === 'showdown') showdowns++; else folds++;
    assert(hand.board.length <= 5, '公共牌不应超过 5 张');
  }
  assert(maxDecision <= 300, `单步决策最长 ${maxDecision.toFixed(1)}ms，超过 300ms 预算`);
  return `摊牌 ${showdowns} / 弃牌结束 ${folds}；单步最长 ${maxDecision.toFixed(0)}ms；一手最多 ${maxActions} 个行动；AI 决策 ${totalDecisions} 次`;
});

await test('对局流程：盲注、翻前按钮先行动、翻后大盲先行动', () => {
  let hand = createHand({ handNo: 1, button: 'hero', seed: 'order' });
  assert(hand.toAct === 'hero', '翻前应由按钮位（小盲）先行动');
  assert(hand.stacks.hero === 99.5 && hand.stacks.ai === 99, '盲注应从筹码中扣除');
  hand = applyAction(hand, 'hero', { action: 'call', amount: null });
  hand = applyAction(hand, 'ai', { action: 'check', amount: null });
  assert(hand.street === 'flop' && hand.board.length === 3, '双方跟注/过牌后应进入翻牌');
  assert(hand.toAct === 'ai', '翻后应由大盲位先行动');
  return '盲注 0.5/1，翻前 SB 先，翻后 BB 先';
});

await test('最小加注规则与 0.5 BB 单位校验', () => {
  let hand = createHand({ handNo: 1, button: 'hero', seed: 'minraise' });
  const bad = validatePlayAction(hand, 'hero', { action: 'raise', amount: 1.25 });
  assert(!bad.valid && bad.message.includes('0.5'), `1.25 应被拒绝，实际 ${bad.message}`);
  const small = validatePlayAction(hand, 'hero', { action: 'raise', amount: 1.5 });
  assert(!small.valid && small.message.includes('最小加注到 2'), `1.5 应低于最小加注 2，实际 ${small.message}`);
  hand = applyAction(hand, 'hero', { action: 'raise', amount: 3 });
  const legal = legalFor(hand, 'ai');
  assert(legal.minRaiseTo === 5, `加注到 3（增量为 2）后最小再加注应到 5，实际 ${legal.minRaiseTo}`);
  return '非法尺寸被拦、最小加注 3 → 5';
});

await test('全下后不再允许加注，只能跟注或弃牌', () => {
  let hand = createHand({ handNo: 1, button: 'hero', seed: 'allin' });
  hand = applyAction(hand, 'hero', { action: 'raise', amount: 100 });
  const legal = legalFor(hand, 'ai');
  assert(legal.call && !legal.raise, `面对全下应只能跟注/弃牌，实际 raise=${legal.raise}`);
  hand = applyAction(hand, 'ai', { action: 'call', amount: null });
  assert(hand.finished && hand.result.type === 'showdown', '全下跟注后应直接摊牌');
  return '全下 → 跟注 → 摊牌';
});

await test('会话：盲注位置互换、净胜负累计、记录可导出', () => {
  const session = createSession({ seed: 'sess' });
  let guard = 0;
  while (!session.hand.finished && guard++ < 100) {
    if (session.needsAi()) { session.aiTurn(); continue; }
    const legal = session.legal();
    session.heroAct(legal.check ? { action: 'check', amount: null } : { action: 'call', amount: null });
  }
  const first = session.hand.button;
  const record = session.finishRecord();
  assert(record && record.actions.length > 0, '应产生含行动的对局记录');
  const next = session.nextHand();
  assert(next.button !== first, '再来一手应交换按钮位');
  assert(session.hands.length === 1, '已完成的手应进入会话记录');
  return `第 1 手按钮 ${first} → 第 2 手 ${next.button}，记录含 ${record.actions.length} 个行动`;
});

await test('AI 决策耗时（含 3000 次抽样）在本机预算内', () => {
  const session = createSession({ seed: 'timing' });
  let hand = createHand({ handNo: 3, button: 'hero', seed: 'timing' });
  // Force a flop decision: hero calls, AI checks, then AI acts first on the flop.
  hand = applyAction(hand, 'hero', { action: 'call', amount: null });
  hand = applyAction(hand, 'ai', { action: 'check', amount: null });
  assert(hand.street === 'flop' && hand.toAct === 'ai', '应进入翻牌且 AI 先行动');
  const started = performance.now();
  equityVsRange({ hole: hand.hole.ai, board: hand.board, range: HERO_RANGE_COMBOS, iterations: 3000, rng: makeRng(9) });
  const elapsed = performance.now() - started;
  assert(elapsed < 300, `翻牌 3000 次抽样耗时 ${elapsed.toFixed(0)}ms，超过 300ms`);
  void session;
  return `翻牌 3000 次抽样 ${elapsed.toFixed(0)}ms`;
});


await test('FIX-1 review36 正式会话整手：9 修正至 13.5，理由同步', () => {
  const session = createSession({ button: 'ai', seed: 'review36' });
  assert(session.aiTurn().decision.amount === 2.5, 'AI 开池');
  assert(session.heroAct({ action: 'raise', amount: 8 }).ok, '玩家 3bet');
  const legal = session.legal('ai');
  const result = session.aiTurn();
  assert(result.decision.amount === 13.5 && result.decision.amount >= legal.minRaiseTo && result.decision.amount <= legal.maxRaiseTo, '必须改到 13.5');
  assert(result.reason.includes('受最小加注限制，改为 13.5 BB') && result.reason.endsWith('13.5 BB'), '理由金额');
  assert(session.hand.actions.at(-1).reason === result.reason, '记录理由');
  for (let i = 0; !session.hand.finished && i < 100; i++) {
    if (session.needsAi()) session.aiTurn();
    else assert(session.heroAct({ action: session.legal().check ? 'check' : 'call' }).ok, '玩家行动');
  }
  const record = session.finishRecord();
  assert(record && record.createdAt === record.startedAt, '完成整手并补 createdAt');
});

await test('FIX-6 公开接口 50/150 BB：短筹码全下后禁止 bet/raise', () => {
  let hand = createHand({ stacks: { hero: 50, ai: 150 } });
  hand = applyAction(hand, 'hero', { action: 'raise', amount: 50 });
  const legal = legalFor(hand, 'ai');
  assert(legal.call && legal.fold && !legal.check && !legal.bet && !legal.raise, '只能跟注或弃牌');
  assert(!validatePlayAction(hand, 'ai', { action: 'raise', amount: 100 }).valid, '拒绝再次加注');
  hand = applyAction(hand, 'ai', { action: 'call' });
  assert(hand.finished && hand.stacks.hero + hand.stacks.ai === 200, '摊牌守恒');
});

await test('FIX-5 同种子重放；缓存命中/未命中不改变正式会话行动', () => {
  const cache = createEquityCache();
  function replay(equityCache) {
    const session = createSession({ seed: 'replay', equityCache });
    let decisions = [];
    for (let n = 0; n < 12; n++) {
      let steps = 0;
      while (!session.hand.finished) {
        assert(++steps < 100, '回放死循环');
        if (session.needsAi()) {
          const r = session.aiTurn();
          decisions.push({ decision: r.decision, reason: r.reason, equity: r.equity });
        } else session.heroAct({ action: session.legal().check ? 'check' : 'call' });
      }
      session.finishRecord(); session.nextHand();
    }
    assert(decisions.some(d => d.equity !== null), '必须覆盖翻后抽样');
    return JSON.stringify(decisions);
  }
  const cold = replay(cache), warm = replay(cache), fresh = replay(createEquityCache());
  assert(cold === warm && warm === fresh, '命中缓存不能改变概率分支');
  const args = { seed: 'one', handNo: 1, street: 'flop', hole: ['As', 'Ah'], board: ['Kd', '7c', '2h'] };
  const first = cache(args);
  assert(cache(args) === first, '应命中');
  for (const extra of [{ seed: 'two' }, { handNo: 2 }, { street: 'turn' }, { board: ['Kd', '7c', '3h'] }, { range: [['Ks', 'Kh']] }]) {
    assert(cache({ ...args, ...extra }) !== first, '上下文或范围不同不能命中');
  }
});

await test('FIX-7 阈值两侧与等号、河牌无慢打及 10% 诈唬边界', () => {
  const base = { street: 'flop', pot: 12, toCall: 0, currentBet: 0, streetInvested: 0, stackLeft: 90, rng: () => 0.1 };
  for (const [threshold, below, above] of [[0.45, 'bet', 'check'], [0.55, 'check', 'bet'], [0.75, 'bet', 'check']]) {
    for (const delta of [-0.000001, 0, 0.000001]) {
      assert(postflopAction({ ...base, equity: threshold + delta }).action === (delta < 0 ? below : above), `阈值 ${threshold} / ${delta}`);
    }
  }
  for (const delta of [-0.000001, 0, 0.000001]) {
    assert(postflopAction({ ...base, toCall: 5, currentBet: 5, equity: 0.85 + delta }).action === (delta < 0 ? 'call' : 'raise'), '0.85 边界');
  }
  for (const [e, action, amount] of [[0.549999, 'check', null], [0.55, 'bet', 6], [0.550001, 'bet', 6], [0.749999, 'bet', 6], [0.75, 'bet', 8], [0.750001, 'bet', 8]]) {
    const r = postflopAction({ ...base, street: 'river', equity: e });
    assert(r.action === action && r.amount === amount, `河牌 ${e}`);
  }
  assert(postflopAction({ ...base, street: 'river', equity: 0.349999, rng: () => 0.099 }).action === 'bet', '河牌诈唬');
  assert(postflopAction({ ...base, street: 'river', equity: 0.35, rng: () => 0 }).action === 'check', '0.35 不诈唬');
  assert(postflopAction({ ...base, street: 'river', equity: 0.3, rng: () => 0.1 }).action === 'check', '10% 边界');
  const exact = equityVsRange({ hole: ['As', 'Ah'], board: ['Kd', '7c', '2h', '4h', '9c'], range: [['Ks', 'Kh']], rng: () => { throw new Error('河牌不能抽样'); } });
  assert(exact.method === 'exact' && exact.equity === 0 && exact.samples === 1, '河牌精确枚举结果');
});

await test('FIX-2 PF02-b 精确文字；PF02-v 恢复题池默认值', () => {
  assert(QUESTION_MAP.get('PF02-b').assumption === '六人无限注德州扑克；每人起始 100 BB；盲注 0.5 / 1 BB，无前注、无抽水。桌面座位上的数字是「剩余筹码」，已扣除本人投入底池的部分。筹码为虚拟筹码。', '基础题文字');
  assert(QUESTION_MAP.get('PF02-v').assumption === '六人无限注德州扑克；盲注 0.5 / 1 BB，无前注、无抽水。筹码为虚拟筹码。', '变式题恢复默认');
});

await test('FIX-4/8/9 正式 mountPlay 与 app 挂载：会话保留、完整导出、亮牌、具体原因', async () => {
  const listeners = {};
  const rootNode = { innerHTML: '', addEventListener: (type, fn) => { listeners[type] = fn; }, querySelector: () => null };
  const saved = [];
  const actualNow = Date.now;
  Date.now = () => 1796500000000;
  const actualTimers = globalThis.setTimeout;
  const actualDocument = globalThis.document;
  const actualCreateURL = URL.createObjectURL;
  const actualRevokeURL = URL.revokeObjectURL;
  let exported;
  const pending = [];
  globalThis.setTimeout = fn => { pending.push(fn); };
  globalThis.document = { body: { append() {} }, createElement: () => ({ click() {}, remove() {} }) };
  URL.createObjectURL = blob => { exported = blob; return 'blob:test'; };
  URL.revokeObjectURL = () => {};
  try {
    const source = await readFile(new URL('../js/app.js', import.meta.url), 'utf8');
    const mountSource = source.slice(source.indexOf('function mountPlayView()'), source.indexOf('\nfunction showView'));
    const context = createContext({ mountPlay, $: () => rootNode, escape: String, fmt: String, state: { db: {} }, savePlayHand: async (_, record) => { saved.push(record); } });
    new Script(`let playView = null; ${mountSource}; mountPlayView();`).runInContext(context);
    const view = new Script('playView').runInContext(context);
    function click(selector, dataset = {}) {
      listeners.click({ target: { closest: s => s === selector ? { dataset } : null } });
    }
    function flush() { while (pending.length) pending.shift()(); }
    assert(rootNode.innerHTML.includes('还需跟注 0.5 BB'), '初始过牌禁用原因');
    const first = view.session;
    new Script('mountPlayView()').runInContext(context);
    assert(view.session === first, '重新进入不重置当前手');
    click('[data-play-action]', { playAction: 'fold' }); click('[data-play-submit]');
    assert(view.session.hands.length === 1 && saved.length === 1, '已完成手写入');
    assert(!rootNode.innerHTML.includes('class="card play-back"') && rootNode.innerHTML.includes('你已弃牌，底牌仅复盘可见'), '你弃牌也亮牌');
    const net = JSON.stringify(view.session.sessionNet());
    new Script('mountPlayView()').runInContext(context);
    assert(view.session === first && JSON.stringify(view.session.sessionNet()) === net, '保留累计输赢');
    let sawAiFold = false, sawNoCall = false, sawAllIn = false;
    for (let n = 0; n < 20; n++) {
      click('[data-play-next]'); flush();
      let guard = 0;
      while (!view.session.hand.finished && guard++ < 100) {
        const legal = view.session.legal();
        if (!legal.call) sawNoCall ||= rootNode.innerHTML.includes('无需补筹码');
        if (view.session.hand.stacks.ai === 0) sawAllIn ||= rootNode.innerHTML.includes('对手已全下');
        click('[data-play-action]', { playAction: legal.check ? 'check' : 'call' }); click('[data-play-submit]'); flush();
      }
      assert(view.session.hand.finished, '完整手牌不能死循环');
      if (view.session.hand.result.foldedBy === 'ai') {
        sawAiFold = true;
        assert(rootNode.innerHTML.includes('对手弃牌，底牌仅复盘可见') && !rootNode.innerHTML.includes('class="card play-back"'), '对手弃牌亮牌与说明');
      }
    }
    assert(sawAiFold && sawNoCall, '覆盖 AI 弃牌与无需补筹码');
    click('[data-play-export]');
    const payload = JSON.parse(await exported.text());
    assert(payload.hands.length === 21 && payload.hands.length === saved.length, '导出全部完成手牌');
    new Script('mountPlayView()').runInContext(context);
    assert(view.session.hands.length === 21, '重新进入保留全部记录');
    click('[data-play-new]');
    assert(view.session !== first && view.session.hands.length === 0 && saved.length === 21, '只有新场按钮重置，本地旧记录仍在');
    assert(rootNode.innerHTML.includes('已开始新的一场，上场的记录仍在本地'), '新场提示');
    return '真实控制器/渲染器/事件处理器；DOM 与下载适配器（真实 IndexedDB 另见浏览器测试页）';
  } finally {
    Date.now = actualNow;
    globalThis.setTimeout = actualTimers; globalThis.document = actualDocument;
    URL.createObjectURL = actualCreateURL; URL.revokeObjectURL = actualRevokeURL;
  }
});

// ---------------------------------------------------------------- static checks

await test('静态：新模块无语法错误', () => {
  const files = ['js/cards.js', 'js/evaluator.js', 'js/equity.js', 'js/ai.js', 'js/play-engine.js', 'js/play-session.js'];
  for (const file of files) {
    const result = spawnSync(process.execPath, ['--check', file], { cwd: root, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(`${file}: ${result.stderr.split('\n')[0]}`);
  }
  return files.join('、');
});

const passed = results.filter(r => r.passed).length;
await mkdir(`${root}tests/evidence`, { recursive: true });
await writeFile(`${root}tests/evidence/h1-results.json`, JSON.stringify({ ranAt: new Date().toISOString(), passed, total: results.length, results }, null, 2));
console.log(`\n${passed}/${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
