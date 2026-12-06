// Offline P1 acceptance. No HTTP, browser database, external packages or Solver.
import { readFile, writeFile } from 'node:fs/promises';
import { createHash, webcrypto } from 'node:crypto';
import { Script, createContext } from 'node:vm';
import * as bank from '../js/questions.js';
import * as engine from '../js/engine.js';
import * as learning from '../js/learning.js';
import { DB_NAME } from '../js/storage.js';
import { buildReport, reportMarkdown } from '../js/reports.js';
import { assert, validDecision } from './engine-tests.js';

const { QUESTIONS, QUESTION_MAP, TOPICS, POSITIONS } = bank;
const { availableActions, validateAction, validateDecision, evaluate, summarize } = engine;
const added = QUESTIONS.filter(q => q.topic === 'handRanking');
const baseline = JSON.parse(await readFile(new URL('./evidence/p1-baseline.json', import.meta.url), 'utf8'));
const hash = value => createHash('sha256').update(value).digest('hex');
const results = [];
let halted = false;
async function test(label, fn) {
  if (halted) return;
  try {
    await fn();
    results.push({ label, passed: true });
    console.log(`PASS ${label}`);
  } catch (error) {
    halted = true;
    results.push({ label, passed: false, error: error.message });
    console.error(`FAIL ${label}: ${error.message}`);
  }
}

// Independent five-card rule oracle, used only for checking the fixed content.
// Lexicographic keys encode category followed by the actual tie breakers.
const ranks = '23456789TJQKA';
const categories = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺', '皇家同花顺'];
function compare(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] || 0) - (b[i] || 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}
function five(cards) {
  assert(cards.length === 5 && new Set(cards).size === 5, '无效五张牌');
  const values = cards.map(c => ranks.indexOf(c[0]) + 2).sort((a, b) => b - a);
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  const groups = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const flush = cards.every(c => c[1] === cards[0][1]);
  const straight = counts.size === 5 && (values[0] - values[4] === 4 ? values[0] : values.join() === '14,5,4,3,2' ? 5 : 0);
  if (flush && straight) return [straight === 14 ? 10 : 9, straight];
  if (groups[0][1] === 4) return [8, groups[0][0], groups[1][0]];
  if (groups[0][1] === 3 && groups[1][1] === 2) return [7, groups[0][0], groups[1][0]];
  if (flush) return [6, ...values];
  if (straight) return [5, straight];
  if (groups[0][1] === 3) return [4, ...groups.map(g => g[0])];
  if (groups[0][1] === 2 && groups[1][1] === 2) return [3, ...groups.map(g => g[0])];
  if (groups[0][1] === 2) return [2, ...groups.map(g => g[0])];
  return [1, ...values];
}
function* combinations(cards, size = 5, start = 0, prefix = []) {
  if (!size) { yield prefix; return; }
  for (let i = start; i <= cards.length - size; i++) yield* combinations(cards, size - 1, i + 1, [...prefix, cards[i]]);
}
const cardKey = cards => [...cards].sort().join(' ');
const answerLabel = q => q.objective.options.find(o => o.value === q.objective.answer).label;
function printedCards(text) {
  const suits = { '♠': 's', '♥': 'h', '♦': 'd', '♣': 'c' };
  return [...text.matchAll(/(10|[2-9TJQKA])([♠♥♦♣])/g)].map(([, rank, suit]) => (rank === '10' ? 'T' : rank) + suits[suit]);
}

await test('旧 18 题完整对象、ID、family、pairId 逐一保持不变', () => {
  assert(baseline.questions.length === 18);
  for (const old of baseline.questions) {
    const q = QUESTION_MAP.get(old.id);
    assert(q && q.family === old.family && q.pairId === old.pairId && q.topic === old.topic, old.id);
    assert(hash(JSON.stringify(q)) === old.sha256, `${old.id} 的原始内容被修改`);
  }
});
await test('引擎、IndexedDB、服务端口与安全头等 7 个保护文件字节不变', async () => {
  for (const [path, expected] of Object.entries(baseline.protectedFiles)) {
    assert(hash(await readFile(new URL(`../${path}`, import.meta.url))) === expected, `${path} 被修改`);
  }
});
await test('42 题无重复 ID；新方向 24 题、12 组双向配对，原方向仍各 6 题', () => {
  assert(TOPICS.handRanking === '规则与牌型');
  assert(QUESTIONS.length === 42 && QUESTION_MAP.size === 42);
  assert(added.length === 24 && added.filter(q => !q.variant).length === 12);
  assert(new Set(added.map(q => q.family)).size === 12);
  assert(added.filter(q => q.family.startsWith('HR')).length === 16);
  assert(added.filter(q => q.family.startsWith('RF')).length === 8);
  for (const topic of ['preflop', 'position', 'odds']) assert(QUESTIONS.filter(q => q.topic === topic).length === 6);
  for (const q of added) {
    const pair = QUESTION_MAP.get(q.pairId);
    assert(pair?.pairId === q.id && pair.family === q.family && pair.variant !== q.variant && pair.topic === q.topic);
  }
});
for (const q of added) await test(`${q.id}：唯一正确选项；每个干扰项判错；全部合法动作均 aligned`, () => {
  assert(q.objective.type === 'choice' && !q.strategy.uncertain && !q.objectiveActions);
  const options = q.objective.options;
  assert(new Set(options.map(o => o.value)).size === options.length);
  assert(options.filter(o => o.value === q.objective.answer).length === 1);
  const legal = availableActions(q);
  assert(q.strategy.actions.every(a => legal[a]));
  for (const [action, allowed] of Object.entries(legal)) {
    if (!allowed) {
      assert(!validateAction(q, { action, amount: q.minRaiseTo }).valid);
      continue;
    }
    for (const amount of ['bet', 'raise'].includes(action) ? [q.minRaiseTo, q.maxRaiseTo] : [null]) {
      for (const option of options) {
        const d = validDecision(q, { action, amount, objectiveAnswer: option.value });
        assert(validateDecision(q, d).valid);
        const result = evaluate(q, d);
        assert(result.objectivelyCorrect === (option.value === q.objective.answer));
        assert(result.strategyStatus === 'aligned' && !result.reviewReasons.includes('策略待讨论'));
        assert(result.strategyExplanation.includes(q.objective.explanation));
      }
    }
  }
});

await test('十种牌型的独立规则校验及降序教学文本', () => {
  const examples = [
    ['As', 'Ks', 'Qs', 'Js', 'Ts'], ['Ks', 'Qs', 'Js', 'Ts', '9s'],
    ['Ah', 'Ad', 'Ac', 'As', 'Kh'], ['Kh', 'Kd', '2c', '2s', '2h'],
    ['Ah', 'Kh', 'Qh', 'Jh', '9h'], ['Ah', 'Kh', 'Qd', 'Jh', 'Th'],
    ['Qs', 'Qh', 'Qd', '7c', '2s'], ['Qs', 'Qh', '7d', '7c', '2s'],
    ['Ad', 'Ah', '7c', '6s', '2d'], ['As', 'Jd', '9c', '5h', '2s'],
  ];
  examples.forEach((cards, i) => assert(five(cards)[0] === 10 - i, categories[9 - i]));
  for (let i = 1; i < examples.length; i++) assert(compare(five(examples[i - 1]), five(examples[i])) > 0);
  const order = QUESTION_MAP.get('HR01-b').objective.explanation;
  assert(order.includes('皇家同花顺 > 同花顺（非皇家）> 四条 > 葫芦 > 同花 > 顺子 > 三条 > 两对 > 一对 > 高牌'));
});
const sevenFixtures = [
  ['HR01-b', 'royal', ['As', 'Ks', 'Qs', 'Js', 'Ts'], [10, 14], 0],
  ['HR01-v', 'straightFlush', ['Ks', 'Qs', 'Js', 'Ts', '9s'], [9, 13], 1],
  ['HR02-b', 'fourAcesKing', ['Ah', 'Ad', 'Ac', 'As', 'Kh'], [8, 14, 13], 2],
  ['HR02-v', 'fullHouse', ['Kh', 'Kd', '2c', '2s', '2h'], [7, 2, 13], 2],
  ['HR03-b', 'flush', ['Ah', 'Kh', 'Qh', 'Jh', '9h'], [6, 14, 13, 12, 11, 9], 2],
  ['HR03-v', 'straight', ['Ah', 'Kh', 'Qd', 'Jh', 'Th'], [5, 14], 2],
];
for (const [id, answer, cards, key, holeCount] of sevenFixtures) await test(`${id}：穷举 21 个五张子集验证最强组合与牌型`, () => {
  const q = QUESTION_MAP.get(id);
  const subsets = [...combinations([...q.hole, ...q.board])];
  assert(subsets.length === 21);
  subsets.sort((a, b) => compare(five(b), five(a)));
  assert(compare(five(subsets[0]), key) === 0 && cardKey(subsets[0]) === cardKey(cards));
  assert(subsets.filter(c => compare(five(c), key) === 0).length === 1, '最强五张应唯一');
  assert(q.objective.answer === answer && answerLabel(q).includes(categories[key[0] - 1]));
  const printed = printedCards(answerLabel(q));
  if (printed.length) assert(cardKey(printed) === cardKey(cards), '答案里的五张与实际最佳组合不一致');
  assert(cards.filter(c => q.hole.includes(c)).length === holeCount);
});
const comparisons = [
  ['HR04-b', [4, 3]], ['HR04-v', [3, 2]], ['HR05-b', [5, 5]], ['HR05-v', [7, 7]],
  ['HR06-b', [2, 2]], ['HR06-v', [2, 2]], ['HR07-b', [3, 3, 3]], ['HR07-v', [3, 3]],
  ['HR08-b', [6, 6]], ['HR08-v', [1, 1]],
];
for (const [id, types] of comparisons) await test(`${id}：从题面提取牌组，按牌型和逐级点数独立判胜`, () => {
  const q = QUESTION_MAP.get(id), cards = printedCards(q.prompt);
  assert(cards.length === 5 * types.length);
  const hands = types.map((_, i) => cards.slice(i * 5, i * 5 + 5));
  assert(cardKey(hands[0]) === cardKey([...q.hole, ...q.board]), '甲的牌与桌面不符');
  hands.forEach((hand, i) => assert(five(hand)[0] === types[i], '牌型识别错误'));
  const sorted = hands.map((hand, i) => ({ key: five(hand), id: 'abc'[i] })).sort((a, b) => compare(b.key, a.key));
  assert(compare(sorted[0].key, sorted[1].key) > 0, '不应平手');
  const expected = hands.length === 3 ? sorted.map(h => h.id).join('') : sorted[0].id;
  assert(q.objective.answer === expected, `正确答案应是 ${expected}`);
});
await test('验收样例：皇家最大、222KK 葫芦、AA 的 9 踢脚胜 7', () => {
  assert(QUESTION_MAP.get('HR01-b').objective.answer === 'royal');
  assert(answerLabel(QUESTION_MAP.get('HR01-b')).includes('第一，最大牌型'));
  assert(five(['Kh', 'Kd', '2c', '2s', '2h']).join() === '7,2,13');
  assert(answerLabel(QUESTION_MAP.get('HR02-v')) === '葫芦：三条 2 + 一对 K');
  const q = QUESTION_MAP.get('HR06-v');
  assert(printedCards(q.prompt).join() === ['Ad', 'Ah', '7c', '6s', '2d', 'Ac', 'As', '9c', '6h', '2h'].join());
  assert(q.objective.answer === 'b' && answerLabel(q).includes('9 大于 7'));
});
await test('下注流程与验收样例：0/3/4/5、UTG 起行动、翻后 SB 起行动', () => {
  assert(answerLabel(QUESTION_MAP.get('RF01-b')) === '翻牌前 0 → 翻牌 3 → 转牌 4 → 河牌 5');
  const river = QUESTION_MAP.get('RF01-v');
  assert(river.stage === 'river' && river.board.length === 5 && river.objective.answer === '5');
  const pre = QUESTION_MAP.get('RF02-b');
  assert(answerLabel(pre) === POSITIONS.join(' → '));
  assert(pre.hero === 'UTG' && pre.history.slice(0, 2).every(s => s.includes('先贴')));
  assert(pre.seats.every(s => s.status !== 'folded'));
  assert(answerLabel(QUESTION_MAP.get('RF02-v')) === ['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN'].join(' → '));
});
await test('行动条件：过牌、跟注、弃牌、下注/加注及已贴盲的区别', () => {
  const fixtures = [
    ['RF03-b', ['fold', 'check', 'bet'], 'checkBet', 0],
    ['RF03-v', ['fold', 'call', 'raise'], 'foldCallRaise', 2],
    ['RF04-b', ['fold', 'check', 'raise'], 'checkRaise', 0],
    ['RF04-v', ['fold', 'call', 'raise'], 'callTwo', 2],
  ];
  for (const [id, legal, answer, toCall] of fixtures) {
    const q = QUESTION_MAP.get(id);
    assert(q.objective.answer === answer && q.toCall === toCall);
    for (const action of Object.keys(engine.ACTION_NAMES)) {
      assert(availableActions(q)[action] === legal.includes(action), `${id}: ${action}`);
      assert(validateAction(q, { action, amount: q.minRaiseTo }).valid === legal.includes(action));
    }
  }
  assert(QUESTION_MAP.get('RF04-v').minRaiseTo === 5);
});

function attempt(q, id, overrides = {}) {
  const decision = validDecision(q, overrides);
  return { id, schemaVersion: 1, appVersion: engine.APP_VERSION, bankVersion: q.topic === 'handRanking' ? bank.BANK_VERSION : baseline.bankVersion,
    sessionId: 'p1-offline', createdAt: `2026-11-28T00:00:0${id}Z`, questionId: q.id, familyId: q.family, topic: q.topic, variant: q.variant,
    questionSnapshot: structuredClone(q), decision, feedback: evaluate(q, decision), validationEvents: [], durationMs: 5000, persistence: 'indexeddb' };
}
const records = [attempt(QUESTION_MAP.get('PF01-b'), '1'), attempt(QUESTION_MAP.get('HR06-v'), '2', { objectiveAnswer: 'tie' }), attempt(QUESTION_MAP.get('HR06-v'), '3')];
await test('新旧记录混合统计、复训回顾、JSON/Markdown 导出且历史不变', () => {
  const before = JSON.stringify(records), summary = summarize(records);
  assert(summary.attempts === 3 && summary.uniqueQuestions === 2 && summary.objectiveCorrect === 2 && summary.reviewCount === 0);
  const report = buildReport(records), md = reportMarkdown(report);
  assert(report.schemaVersion === 1 && report.byTopic.handRanking.attempts === 2);
  assert(report.byTopic.preflop.attempts === 1 && report.attempts[0].bankVersion === '1.0.0');
  assert(md.includes('规则与牌型') && md.includes('覆盖 2 / 42 题'));
  assert(JSON.stringify(JSON.parse(JSON.stringify(report)).attempts) === before);
  assert(JSON.stringify(records) === before, '导出或统计修改了历史记录');
});

await test('离线执行真实视图函数：新方向筛选、题型计数、配对导航与统计/历史', async () => {
  const source = await readFile(new URL('../js/app.js', import.meta.url), 'utf8');
  // Run actual render functions with string sinks; no event loop, DOM/browser or IndexedDB.
  const renderSource = source.slice(0, source.indexOf("document.addEventListener('submit'" )).replace(/^import .*;\n/gm, '');
  const nodes = new Map();
  const document = { querySelector(selector) { if (!nodes.has(selector)) nodes.set(selector, {}); return nodes.get(selector); } };
  const context = createContext({ ...bank, ...engine, ...learning, DB_NAME, document, crypto: webcrypto, URLSearchParams, location: { search: '' } });
  new Script(`${renderSource}\nglobalThis.harness = { state, draft, renderPractice, renderStats, renderHistory };`).runInContext(context);
  const { state, draft, renderPractice, renderStats, renderHistory } = context.harness;
  for (const topic of ['all', ...Object.keys(TOPICS)]) for (const mode of ['base', 'variant', 'all']) {
    state.topic = topic; state.mode = mode;
    const selected = QUESTIONS.filter(q => (topic === 'all' || q.topic === topic) && (mode === 'all' || q.variant === (mode === 'variant')));
    state.currentId = selected[0].id;
    renderPractice();
    const html = nodes.get('#practice-view').innerHTML;
    const ids = [...html.matchAll(/data-question="([^"]+)"/g)].map(m => m[1]);
    assert(ids.join() === selected.map(q => q.id).join(), `${topic}/${mode} 筛选错误`);
    assert(html.includes('data-topic="handRanking"') && html.includes('规则与牌型'));
    assert(html.includes('/ 42</small>') && html.includes('21 道基础 + 21 道变式'));
    if (topic === 'handRanking') assert(html.includes('基础题 · 12 道') && html.includes('变式题 · 12 道') && html.includes('全部 · 24 道'));
  }
  state.topic = 'handRanking'; state.mode = 'variant'; state.currentId = 'HR06-v'; state.records = records;
  // P2 first offers optional reflection; reveal feedback before checking the existing pair link.
  draft().record = records[2]; state.revealed.add(records[2].id); renderPractice();
  assert(nodes.get('#practice-view').innerHTML.includes('data-jump="HR06-b"'));
  renderStats();
  const stats = nodes.get('#stats-view').innerHTML;
  assert((stats.match(/class="topic-row"/g) || []).length === 4);
  assert(stats.includes('覆盖 2 / 42 道题') && stats.includes('已练习 1 / 24 题') && !stats.includes('三个方向'));
  state.historyTopic = 'handRanking'; renderHistory();
  const history = nodes.get('#history-view').innerHTML;
  assert((history.match(/class="history-record"/g) || []).length === 2);
  assert(history.includes('value="handRanking" selected>规则与牌型'));
});

const report = {
  scope: 'Offline fixed-content acceptance, V0.1 compatibility, independent hand-rule checks and actual renderer string output; no HTTP, browser layout or IndexedDB integration.',
  executedAt: new Date().toISOString(), nodeVersion: process.version,
  totals: { tests: results.length, passed: results.filter(r => r.passed).length, failed: results.filter(r => !r.passed).length },
  stoppedOnFirstFailure: halted, results,
};
await writeFile(new URL('./evidence/p1-results.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report.totals));
process.exitCode = halted ? 1 : 0;
