import { QUESTIONS, QUESTION_MAP, POSITIONS } from '../js/questions.js';
import { validateAction, validateDecision, evaluate, summarize, requiredEquity, latestByQuestion } from '../js/engine.js';
import { buildReport, reportMarkdown } from '../js/reports.js';

export function assert(condition, message = '断言失败') { if (!condition) throw new Error(message); }
export function validDecision(q, overrides = {}) {
  const action = q.strategy.actions[0];
  return { action, amount: ['raise', 'bet'].includes(action) ? q.strategy.sizing?.[0] || q.minRaiseTo : null, objectiveAnswer: q.objective.answer, reason: '根据位置、跟注成本与题设范围做出判断。', confidence: 4, ...overrides };
}

export async function engineTests(test) {
  await test('18 题、9 组双向配对、三个方向各 3+3 题', () => {
    // Preserve this V0.1 contract on its original topics; P1 adds a separate topic.
    const legacyTopics = ['preflop', 'position', 'odds'];
    const legacy = QUESTIONS.filter(q => legacyTopics.includes(q.topic));
    assert(legacy.length === 18 && new Map(legacy.map(q => [q.id, q])).size === 18);
    assert(legacy.filter(q => !q.variant).length === 9);
    assert(new Set(legacy.map(q => q.family)).size === 9);
    for (const topic of legacyTopics) for (const variant of [false, true]) assert(legacy.filter(q => q.topic === topic && q.variant === variant).length === 3);
    for (const q of QUESTIONS) { const pair = QUESTION_MAP.get(q.pairId); assert(pair && pair.pairId === q.id && pair.family === q.family && pair.variant !== q.variant); }
  });
  for (const q of QUESTIONS) {
    await test(`${q.id} · 牌面、座位、筹码、参考决策及客观答案一致`, () => {
      const cards = [...q.hole, ...q.board];
      assert(q.hole.length === 2 && new Set(cards).size === cards.length, '出现重复牌');
      assert(cards.every(c => /^[2-9TJQKA][shdc]$/.test(c)), '非法牌');
      assert(q.board.length === ({ preflop: 0, flop: 3, turn: 4, river: 5 })[q.stage], '公共牌数量不符');
      assert(q.seats.length === 6 && new Set(q.seats.map(s => s.position)).size === 6);
      assert(q.seats.every(s => POSITIONS.includes(s.position) && s.stack >= 0 && s.committed >= 0));
      assert(q.seats.filter(s => s.status === 'hero').length === 1);
      assert(q.toCall === q.currentBet - q.heroCommitted && q.toCall >= 0);
      assert(q.maxRaiseTo === q.stack + q.heroCommitted && q.stack >= q.toCall);
      if (q.stage === 'preflop') assert(q.seats.reduce((sum, s) => sum + s.committed, 0) === q.pot, '翻前底池与各座位投入不一致');
      const d = validDecision(q);
      assert(validateDecision(q, d).valid, '参考行动不合法');
      const f = evaluate(q, d);
      assert(f.objectivelyCorrect && f.strategyStatus !== 'different');
      const wrong = { ...d, objectiveAnswer: q.objective.type === 'number' ? q.objective.answer + 3 : q.objective.options.find(o => o.value !== q.objective.answer).value };
      assert(!evaluate(q, wrong).objectivelyCorrect, '错误答案未识别');
      if (q.topic === 'odds') assert(Math.abs(q.objective.answer / 100 - requiredEquity(q.pot, q.toCall)) < 1e-10);
    });
  }
  await test('动作边界：过牌、跟注、最小加注、超额、非有限值与半盲单位', () => {
    const q = QUESTION_MAP.get('PF03-b');
    assert(!validateAction(q, { action: 'check' }).valid);
    assert(validateAction(q, { action: 'raise', amount: 17.5 }).valid);
    for (const amount of [-1, 0, 10, 17, 100.5, 17.75, NaN, Infinity, '', null]) assert(!validateAction(q, { action: 'raise', amount }).valid, `非法金额 ${amount} 被接受`);
    assert(validateAction(q, { action: 'raise', amount: 100 }).valid);
    assert(!validateAction(q, { action: 'dance' }).valid);
    const free = QUESTION_MAP.get('PF02-b');
    assert(validateAction(free, { action: 'check' }).valid && !validateAction(free, { action: 'call' }).valid);
    const allin = QUESTION_MAP.get('OD01-b');
    assert(!validateAction(allin, { action: 'raise', amount: 20 }).valid);
  });
  await test('下注与加注区分；低于最小额仅支持剩余筹码全下', () => {
    const q = QUESTION_MAP.get('PO03-v');
    assert(validateAction(q, { action: 'bet', amount: 1 }).valid);
    assert(!validateAction(q, { action: 'raise', amount: 1 }).valid);
    const short = { ...q, stack: 0.5, maxRaiseTo: 0.5 };
    assert(validateAction(short, { action: 'bet', amount: 0.5 }).valid);
    const shortRaise = { ...QUESTION_MAP.get('PF03-b'), stack: 12.5, maxRaiseTo: 15 };
    assert(validateAction(shortRaise, { action: 'raise', amount: 15 }).valid);
    assert(!validateAction(shortRaise, { action: 'raise', amount: 14 }).valid);
  });
  await test('必填与范围校验：知识题、理由、信心', () => {
    const q = QUESTION_MAP.get('PF01-b');
    for (const overrides of [{ objectiveAnswer: '' }, { objectiveAnswer: Infinity }, { objectiveAnswer: -1 }, { reason: '   ' }, { reason: 'a'.repeat(2001) }, { confidence: '' }, { confidence: 6 }, { confidence: 2.5 }, { action: '' }]) assert(!validateDecision(q, validDecision(q, overrides)).valid);
    assert(!validateDecision(QUESTION_MAP.get('OD01-b'), validDecision(QUESTION_MAP.get('OD01-b'), { objectiveAnswer: 101 })).valid);
    const p = QUESTION_MAP.get('PO01-b');
    assert(!validateDecision(p, validDecision(p, { objectiveAnswer: 'invalid-option' })).valid);
  });
  await test('赔率分母、四舍五入容差与固定模型的决策检查', () => {
    assert(requiredEquity(30, 10) === .25);
    assert(requiredEquity(40, 20) === 1 / 3);
    const q = QUESTION_MAP.get('OD01-v');
    assert(evaluate(q, validDecision(q, { objectiveAnswer: 33.3 })).objectivelyCorrect);
    assert(!evaluate(q, validDecision(q, { objectiveAnswer: 30 })).objectivelyCorrect);
    assert(!evaluate(q, validDecision(q, { action: 'call' })).objectivelyCorrect);
  });
  await test('策略差异和信息不足不混入客观错误；低信心、规则拦截进入回顾', () => {
    const q = QUESTION_MAP.get('PF01-b');
    const f = evaluate(q, validDecision(q, { action: 'fold' }));
    assert(f.objectivelyCorrect && f.strategyStatus === 'different' && f.needsReview);
    const u = QUESTION_MAP.get('OD03-v');
    assert(evaluate(u, validDecision(u, { action: 'call' })).strategyStatus === 'uncertain');
    assert(evaluate(q, validDecision(q, { confidence: 1 })).needsReview);
    assert(evaluate(q, validDecision(q), [{ message: '曾错误加注' }]).reviewReasons.includes('曾触发规则校验'));
  });
  await test('历史统计与最新回顾分别计算，报告保留理由并转义 Markdown', () => {
    const q = QUESTION_MAP.get('PF01-b');
    const make = (id, decision, createdAt) => ({ id, questionId: q.id, topic: q.topic, questionSnapshot: q, decision, createdAt, feedback: evaluate(q, decision), validationEvents: [], sessionId: 'test-session', durationMs: 5000, variant: false });
    const records = [make('1', validDecision(q, { objectiveAnswer: 9, reason: '<script>alert(1)</script>\n## 新标题 [链接](x)' }), '2026-11-28T00:00:00Z'), make('2', validDecision(q), '2026-11-28T00:01:00Z')];
    const s = summarize(records);
    assert(s.attempts === 2 && s.objectiveCorrect === 1 && s.reviewCount === 0 && s.highConfidenceErrors === 1);
    assert(latestByQuestion(records).get(q.id).id === '2');
    const report = buildReport(records), text = reportMarkdown(report);
    assert(JSON.parse(JSON.stringify(report)).attempts[0].decision.reason === records[0].decision.reason);
    assert(text.includes('\\<script\\>') && text.includes('> \\#\\# 新标题'));
    assert(text.includes('Game Theory Coach') && text.includes('test-session'));
    assert(buildReport([]).summary.objectiveAccuracy === null && reportMarkdown(buildReport([])).includes('暂无数据'));
  });
}
