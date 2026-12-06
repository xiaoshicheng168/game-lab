// Offline R1 acceptance. Uses actual renderers/events and the existing P2 memory
// transaction adapter. Never opens a socket or a real browser/database.
import { readFile, writeFile } from 'node:fs/promises';
import { createHash, webcrypto } from 'node:crypto';
import { Script, createContext } from 'node:vm';
import * as bank from '../js/questions.js';
import * as engine from '../js/engine.js';
import * as storage from '../js/storage.js';
import * as learning from '../js/learning.js';
import * as rules from '../js/rules.js';
import { mountRules } from '../js/rules-view.js';
import { buildReport, reportMarkdown } from '../js/reports.js';
import { assert, validDecision } from './engine-tests.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const hash = value => createHash('sha256').update(value).digest('hex');
const taskURL = new URL('../../Poker-Lab-handoff/R1-规则入门/TASK.md', import.meta.url);
const task = await readFile(taskURL, 'utf8'), plainTask = task.replace(/\*\*/g, '');
const source = await read('../js/app.js'), htmlSource = await read('../index.html');
const appSource = source.slice(0, source.lastIndexOf('boot().catch')).replace(/^import .*;\n/gm, '');
const baseline = JSON.parse(await read('./evidence/r1-baseline.json'));
const p2Source = await read('./run-p2.mjs');
const adapterSource = p2Source.slice(p2Source.indexOf('function memoryEnvironment()'), p2Source.indexOf('const decode ='));
const adapterContext = createContext({ assert, queueMicrotask, structuredClone });
new Script(`${adapterSource}\nglobalThis.makeEnvironment = memoryEnvironment;`).runInContext(adapterContext);
const results = [];
let halted = false;
async function test(label, fn) {
  if (halted) return;
  try { await fn(); results.push({ label, passed: true }); console.log(`PASS ${label}`); }
  catch (error) { halted = true; results.push({ label, passed: false, error: error.stack }); console.error(`FAIL ${label}: ${error.stack}`); }
}
const same = (actual, expected, message = '内容不一致') => assert(JSON.stringify(actual) === JSON.stringify(expected), `${message}: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`);
const decode = value => String(value ?? '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function attributes(text) {
  return Object.fromEntries([...text.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([, name, value]) => [name, decode(value ?? '')]));
}
function element(attrs, text = '') {
  const dataset = Object.fromEntries(Object.entries(attrs).filter(([k]) => k.startsWith('data-')).map(([k, v]) => [k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()), v]));
  return { ...attrs, dataset, disabled: Object.hasOwn(attrs, 'disabled'), textContent: text,
    setAttribute(key, value) { this[key] = value; }, removeAttribute(key) { delete this[key]; }, closest() { return null; } };
}

function harness(env = adapterContext.makeEnvironment()) {
  const nodes = new Map(), events = new Map(), rulesEvents = new Map();
  let focus = '', radioSelections = {};
  const location = { search: '?testdb=poker-lab-test-p2', hash: '', protocol: 'http:' };
  function node(selector) {
    if (!nodes.has(selector)) {
      let value = '';
      nodes.set(selector, { hidden: false, dataset: {}, focus() { focus = selector; }, scrollIntoView() {},
        get innerHTML() { return value; }, set innerHTML(html) {
          value = html;
          if (selector === '#rules-view') {
            radioSelections = {};
            for (const match of html.matchAll(/<input\b([^>]+)>/g)) {
              const attrs = attributes(match[1]);
              if (attrs.type === 'radio' && Object.hasOwn(attrs, 'checked')) radioSelections[attrs.name] = attrs.value;
            }
          }
        },
        addEventListener(type, fn) { rulesEvents.set(type, fn); },
        querySelector(selector) {
          if (selector.startsWith('[data-rules-focus=')) {
            const key = selector.match(/="([^"]+)"/)[1];
            const match = [...value.matchAll(/<(button|input)\b([^>]+)>/g)].find(m => attributes(m[2])['data-rules-focus'] === key);
            if (!match) return null;
            return { ...element(attributes(match[2])), focus() { focus = selector; } };
          }
          return node(selector);
        },
      });
    }
    return nodes.get(selector);
  }
  const nav = [...htmlSource.matchAll(/<button\b([^>]*data-view="[^"]+"[^>]*)>/g)].map(match => element(attributes(match[1])));
  const preferences = { getItem: key => env.preferences.get(key) ?? null, setItem: (key, value) => env.preferences.set(key, value) };
  const document = { documentElement: { dataset: {} },
    querySelector: selector => ['#decision-form', '#attribution-form'].includes(selector) ? null : node(selector),
    querySelectorAll: selector => selector === '.main-nav button' ? nav : [],
    addEventListener: (type, fn) => events.set(type, fn),
  };
  const context = createContext({ ...bank, ...engine, ...storage, ...learning, document, crypto: webcrypto, structuredClone, URLSearchParams, location,
    localStorage: preferences, openDatabase: (...args) => { globalThis.indexedDB = env.indexedDB; return storage.openDatabase(...args); },
    mountRules: (root, options) => mountRules(root, { ...options, getStorage: () => preferences }),
    history: { replaceState: (_a, _b, hash) => { location.hash = hash; } },
    window: { addEventListener() {}, scrollTo() {} }, setTimeout: () => 1, clearTimeout() {},
  });
  new Script(`${appSource}\nglobalThis.api = { state, boot, refreshRecords, card, renderTable, showView };`).runInContext(context);
  const clickEvent = button => ({ target: { closest: selector => selector === 'button' ? button : null } });
  return {
    ...context.api, env, nodes, location, nav, preferences, html: () => node('#rules-view').innerHTML, get focus() { return focus; },
    async navigate(view) {
      const button = nav.find(b => b.dataset.view === view); assert(button, `导航缺少 ${view}`);
      await events.get('click')(clickEvent(button));
    },
    async click(attribute, value = '') {
      const match = [...node('#rules-view').innerHTML.matchAll(/<button\b([^>]+)>([\s\S]*?)<\/button>/g)].find(m => attributes(m[1])[attribute] === String(value));
      assert(match, `未渲染按钮 ${attribute}=${value}`);
      const button = element(attributes(match[1]), match[2]);
      if (button.disabled) return;
      const event = clickEvent(button);
      rulesEvents.get('click')(event); await events.get('click')(event);
    },
    async amount(value) {
      assert(node('#rules-view').innerHTML.includes('id="rules-amount"'));
      const event = { target: { id: 'rules-amount', value, closest: () => null } };
      rulesEvents.get('input')(event); await events.get('input')(event);
      return node('#rules-action-result').innerHTML;
    },
    async foldSmallBlind(checked) {
      const event = { target: { dataset: { rulesFold: '' }, checked, closest: () => null } };
      rulesEvents.get('change')(event); await events.get('change')(event);
    },
    async answer(chapter, correct = true, omitLast = false) {
      const questions = rules.QUIZZES[chapter];
      for (const q of omitLast ? questions.slice(0, -1) : questions) {
        const value = correct ? q.answer : q.options.find(o => o !== q.answer);
        assert(node('#rules-view').innerHTML.includes(`name="${q.id}"`));
        radioSelections[q.id] = value;
        const event = { target: { dataset: { rulesQuizOption: '' }, name: q.id, value, closest: () => null } };
        rulesEvents.get('change')(event); await events.get('change')(event);
      }
      const form = { id: 'rules-quiz', querySelector: selector => {
        const name = selector.match(/name="([^"]+)"/)[1];
        return radioSelections[name] === undefined ? null : { value: radioSelections[name] };
      } };
      let prevented = false;
      const event = { target: form, preventDefault() { prevented = true; } };
      rulesEvents.get('submit')(event); await events.get('submit')(event); assert(prevented);
    },
  };
}

// Independent five-card oracle: category, then the real poker tie breakers.
const ranks = '23456789TJQKA';
function five(cards) {
  assert(cards.length === 5 && new Set(cards).size === 5);
  const values = cards.map(c => ranks.indexOf(c[0]) + 2).sort((a, b) => b - a);
  const counts = new Map(); values.forEach(v => counts.set(v, (counts.get(v) || 0) + 1));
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
function compare(a, b) { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return Math.sign(d); } return 0; }
function* combinations(cards, start = 0, prefix = []) {
  if (prefix.length === 5) { yield prefix; return; }
  for (let i = start; i <= cards.length - (5 - prefix.length); i++) yield* combinations(cards, i + 1, [...prefix, cards[i]]);
}
const cardKey = cards => [...cards].sort().join(' ');
function printedCards(text) {
  const suits = { '♠': 's', '♥': 'h', '♦': 'd', '♣': 'c' };
  return [...text.matchAll(/(10|[2-9TJQKA])([♠♥♦♣])/g)].map(([, rank, suit]) => (rank === '10' ? 'T' : rank) + suits[suit]);
}
const demoRow = id => task.split('\n').find(line => line.startsWith(`| ${id} |`)).split('|').slice(1, -1).map(cell => cell.trim());
const boardHTML = html => html.match(/<div class="rules-cards rules-board"[^>]*>([\s\S]*?)<\/div>/)[1];
const boardCount = html => (boardHTML(html).match(/role="img"/g) || []).length;
function normalizedReport(records) { const report = buildReport(records); report.exportedAt = '2026-11-28T00:00:00.000Z'; return report; }

await test('施工边界：42 题、引擎、存储、服务器、统计/报告和原测试字节不变', async () => {
  const protectedPaths = ['js/questions.js', 'js/engine.js', 'js/storage.js', 'js/learning.js', 'js/reports.js', 'server.py', 'tests/browser.js', 'tests/browser.html', 'tests/run-engine.mjs', 'tests/run-p1.mjs', 'tests/run-p2.mjs', 'tests/engine-tests.js', 'tests/check-files.py', 'tests/evidence/p1-baseline.json', 'tests/evidence/p2-baseline.json'];
  for (const path of protectedPaths) assert(hash(await read(`../${path}`)) === baseline.files[path], path);
  assert(bank.QUESTIONS.length === 42 && hash(task) === baseline.taskSha256, '题数或任务书发生变化');
  const p2 = JSON.parse(await read('./evidence/p2-baseline.json'));
  assert(p2.files['tests/browser.js'] === hash(await read('./browser.js')));
  assert(p2.scope.includes('2026-11-28') && p2.scope.includes('授权的 P3 浏览器测试适配'));
});

let h;
await test('真实导航：入口在练习室之前，#rules 可直达，离开/返回不重复挂载', async () => {
  assert(htmlSource.indexOf('data-view="rules"') < htmlSource.indexOf('data-view="practice"'));
  h = harness(); h.location.hash = '#rules'; await h.boot();
  assert(h.location.hash === '#rules' && !h.nodes.get('#rules-view').hidden);
  assert(h.nav.find(n => n.dataset.view === 'rules')['aria-current'] === 'page');
  assert(h.html().includes('规则入门五节导航') && h.html().includes('第 1 节'));
  assert((h.html().match(/<button[^>]+data-rules-chapter="[0-4]"/g) || []).length === 6, '五个导航按钮及下一节按钮');
  await h.navigate('history'); assert(h.nodes.get('#rules-view').hidden);
  await h.navigate('rules'); await h.click('data-rules-position-next');
  assert(h.html().includes('当前行动 HJ'), '若重复绑定，一次点击会跨两位');
});

await test('第 1 节：六座位逐步高亮，翻前/翻后顺序及弃牌跳过正确', async () => {
  for (const [stage, expected] of [['preflop', ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB']], ['flop', ['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN']]]) {
    same(rules.actionOrder(stage), expected);
    await h.click('data-rules-position-stage', stage);
    for (let i = 0; i < expected.length; i++) {
      assert(h.html().includes(`当前行动 ${expected[i]}`));
      assert((h.html().match(/rules-active-seat/g) || []).length === 1);
      assert(h.html().includes(h.renderTable(rules.positionTable(stage, expected[i]), expected[i])), '必须使用真实共享牌桌');
      await h.click('data-rules-position-next');
    }
  }
  await h.foldSmallBlind(true);
  assert(h.html().includes('当前行动 BB') && h.html().includes('第 1 / 5 位'));
  same(rules.actionOrder('flop', ['SB', 'BB']), ['UTG', 'HJ', 'CO', 'BTN']);
  assert(h.html().includes('0.5 大盲') && h.html().includes('1 大盲'));
});

await test('第 2 节：真实点击逐街发牌 0/3/4/5、轮次及重置', async () => {
  await h.click('data-rules-chapter', 1);
  for (const [i, count] of [0, 3, 4, 5].entries()) {
    assert(boardCount(h.html()) === count && h.html().includes(`第 ${i + 1} / 4 轮`));
    await h.click('data-rules-street-next');
  }
  await h.click('data-rules-street-reset'); assert(boardCount(h.html()) === 0);
});

await test('第 3 节：四个局面 × 五个行动 × 金额边界，直接与引擎返回逐项比对', async () => {
  await h.click('data-rules-chapter', 2);
  for (const [i, scenario] of rules.ACTION_SCENARIOS.entries()) {
    const q = scenario.situation;
    await h.click('data-rules-scenario', i);
    for (const action of Object.keys(engine.ACTION_NAMES)) {
      for (const amount of ['', null, 'abc', Infinity, -1, 0, 0.25, q.currentBet, q.minRaiseTo - 0.5, q.minRaiseTo, q.maxRaiseTo, q.maxRaiseTo + 0.5]) {
        const actual = rules.inspectAction(q, action, amount);
        same(actual.available, engine.availableActions(q));
        same(actual.validation, engine.validateAction(q, { action, amount }));
      }
      await h.click('data-rules-action', action);
      const expected = engine.validateAction(q, { action, amount: q.minRaiseTo });
      assert(h.html().includes(`${engine.ACTION_NAMES[action]}：${expected.valid ? '合法' : '不合法'}`));
      assert(h.html().includes(expected.message));
    }
    const message = await h.amount('0.25');
    assert(message.includes(engine.validateAction(q, { action: 'raise', amount: '0.25' }).message));
  }
  // Existing engine exceptions and all-in/short-stack states are not reimplemented.
  for (const q of bank.QUESTIONS) for (const action of Object.keys(engine.ACTION_NAMES)) {
    same(rules.inspectAction(q, action, q.maxRaiseTo).validation, engine.validateAction(q, { action, amount: q.maxRaiseTo }));
  }
});

await test('第 4 节：十档名称降序、每档五张实际牌型与点击示例正确', async () => {
  same(rules.HAND_RANKINGS.map(h => h.name), ['皇家同花顺', '同花顺', '四条', '葫芦', '同花', '顺子', '三条', '两对', '一对', '高牌']);
  await h.click('data-rules-chapter', 3);
  for (const [i, hand] of rules.HAND_RANKINGS.entries()) {
    assert(five(hand.cards)[0] === 10 - i);
    await h.click('data-rules-hand', i);
    assert(h.html().includes(`第 ${i + 1} 档 · ${hand.name}`));
    for (const card of hand.cards) assert(h.html().includes(h.card(card)));
    assert(h.html().includes(`data-rules-hand="${i}" data-rules-focus="hand-${i}" aria-pressed="true"`));
  }
});

await test('7 选 5：穷举全部 21 组合，唯一最强五张及真实高亮一致', async () => {
  const example = rules.SEVEN_EXAMPLE, all = [...example.hole, ...example.board];
  assert(all.length === 7 && new Set(all).size === 7);
  const subsets = [...combinations(all)].sort((a, b) => compare(five(b), five(a)));
  assert(subsets.length === 21 && cardKey(subsets[0]) === cardKey(example.best));
  same(five(subsets[0]), [8, 14, 13]);
  assert(subsets.filter(s => compare(five(s), five(subsets[0])) === 0).length === 1);
  await h.click('data-rules-best');
  const selected = [...h.html().matchAll(/<span class="rules-picked-card is-best">([\s\S]*?)<small>/g)].map(m => m[1]);
  assert(selected.length === 5);
  for (const c of example.best) assert(selected.some(html => html === h.card(c)));
  await h.click('data-rules-best'); assert(!h.html().includes('rules-picked-card is-best'));
});

await test('第 5 节：边界/来源原文、起手牌全部核定值逐字比对且降序', async () => {
  for (const text of [...rules.EQUITY_BOUNDARIES, rules.STARTING_SCOPE, rules.STARTING_LIMIT, rules.EQUITY_SOURCE, rules.PEOPLE_READING]) assert(plainTask.includes(text), text);
  const row = task.split('\n').find(line => line.startsWith('按强弱降序展示'));
  const expected = [...row.matchAll(/([AKQJT2-9]{2}[so]?) (\d+\.\d+)/g)].map(m => [m[1], m[2]]);
  same([...rules.STARTING_HANDS].sort(), expected.sort(), '不得改数字或自行增加胜率');
  assert(rules.STARTING_HANDS.every((item, i, list) => !i || Number(list[i - 1][1]) >= Number(item[1])));
  await h.click('data-rules-chapter', 4);
  for (const text of [...rules.EQUITY_BOUNDARIES, rules.STARTING_SCOPE, rules.STARTING_LIMIT, rules.EQUITY_SOURCE, rules.PEOPLE_READING]) assert(decode(h.html()).includes(text));
  for (const [hand, value] of expected) assert(h.html().includes(`<strong>${hand}</strong>`) && h.html().includes(`<span>${value}</span>`));
  assert(h.html().includes('MEEPLE LAB 169 起手牌表'));
});

await test('第 5 节：A/B/C 牌面与每街胜率直接比对当前 TASK.md，点击和胜率条同步', async () => {
  for (const [i, demo] of rules.EQUITY_DEMOS.entries()) {
    const row = demoRow(demo.id);
    same(demo.matchup, row[1]); same(demo.equities, row[3].split(' → '));
    same([...demo.hero, ...demo.villain], printedCards(row[1]));
    same(demo.board, printedCards(row[2]));
    await h.click('data-rules-demo', i);
    for (const [street, equity] of demo.equities.entries()) {
      assert(h.html().includes(`<strong data-rules-equity>${equity}</strong>`));
      assert(h.html().includes(`value="${parseFloat(equity)}" aria-label="当前第一视角胜率" aria-valuetext="${equity}"`));
      assert(h.html().includes(demo.readings[street]));
      assert(boardCount(h.html()) === rules.STREETS[street].count);
      for (const c of demo.board.slice(0, rules.STREETS[street].count)) assert(boardHTML(h.html()).includes(h.card(c)));
      const visibleText = decode(h.html().replace(/<[^>]*>/g, ''));
      // H1-4（Poker-Lab-handoff/H1-德州单挑/TASK.md §2.2）授权把人数影响里的 1 家胜率
      // 从 85.0% 统一为起手牌表里的 85.2%，其余数字仍必须能在 R1 任务书中逐字找到。
      const laterApproved = new Set(['85.2%', '0.3%']); // 后者来自 H1 §2.2 的口径说明「误差约 ±0.3%」。
      for (const percentage of visibleText.match(/\d+(?:\.\d+)?%/g) || []) assert(task.includes(percentage) || laterApproved.has(percentage), `出现未核定胜率 ${percentage}`);
      await h.click('data-rules-demo-next');
    }
    await h.click('data-rules-demo-reset'); assert(boardCount(h.html()) === 0);
  }
  assert(task.includes(rules.EQUITY_DEMOS[0].readings[1]));
  assert(task.includes(rules.EQUITY_DEMOS[1].readings[1]) && task.includes(rules.EQUITY_DEMOS[1].readings[2]));
  assert(task.includes(rules.EQUITY_DEMOS[2].readings[0]));
});

await test('牌面唯一性：每组完整用牌及所有街均无重复，同一物理牌仅出现一次', () => {
  for (const demo of rules.EQUITY_DEMOS) {
    const all = [...demo.hero, ...demo.villain, ...demo.board];
    assert(all.length === (demo.id === 'C' ? 4 : 9) && all.every(c => /^[2-9TJQKA][shdc]$/.test(c)));
    assert(new Set(all).size === all.length, demo.id);
    for (let street = 0; street < demo.equities.length; street++) {
      const used = [...demo.hero, ...demo.villain, ...demo.board.slice(0, rules.STREETS[street].count)];
      assert(new Set(used).size === used.length, `${demo.id}/${street}`);
    }
  }
});

await test('人数影响：四项百分比逐字比对任务书、切换人数同步展示', async () => {
  const row = task.split('\n').find(line => line.startsWith('`AA vs 1 家'));
  const expected = [...row.matchAll(/vs (\d+) 家 (\d+\.\d+%)/g)].map(m => ({ opponents: Number(m[1]), equity: m[2] }));
  // H1-4 授权把 1 家从 85.0% 改为与起手牌表一致的精确枚举值 85.2%（H1 任务书 §2.2）。
  expected[0] = { ...expected[0], equity: '85.2%' };
  same(rules.PEOPLE_EQUITIES, expected);
  for (const [i, item] of expected.entries()) {
    await h.click('data-rules-people', i);
    assert(h.html().includes(`<span>AA vs ${item.opponents} 家</span><strong>${item.equity}</strong>`));
    assert(h.html().includes(`aria-label="AA 对 ${item.opponents} 家的胜率" aria-valuetext="${item.equity}"`));
  }
});

await test('真实小测事件：缺答不落盘，错答/纠正可保存，刷新恢复五节；attempts/统计/导出不变', async () => {
  const q = bank.QUESTION_MAP.get('PF01-b'), decision = validDecision(q);
  const record = { id: 'r1-existing-attempt', schemaVersion: 1, appVersion: engine.APP_VERSION, bankVersion: bank.BANK_VERSION, sessionId: 'r1-offline', createdAt: '2026-11-28T00:00:00.000Z', questionId: q.id, familyId: q.family, topic: q.topic, variant: q.variant, questionSnapshot: structuredClone(q), decision, feedback: engine.evaluate(q, decision), validationEvents: [], durationMs: 1000, persistence: 'indexeddb' };
  await storage.saveAttempt(h.state.db, record); await h.refreshRecords();
  const data = h.env.databases.get('poker-lab-test-p2');
  const before = JSON.stringify(h.state.records), dbBefore = JSON.stringify([...data.records]), schemaBefore = JSON.stringify(data.schema);
  const statsBefore = JSON.stringify(engine.summarize(h.state.records));
  const reportBefore = normalizedReport(h.state.records), markdownBefore = reportMarkdown(reportBefore);
  let writes = 0;
  const transaction = data.db.transaction;
  data.db.transaction = (...args) => { if (args[1] === 'readwrite') writes++; return transaction(...args); };
  const opens = h.env.opens.length;
  await h.click('data-rules-chapter', 0);
  await h.answer('positions', true, true);
  assert(h.html().includes('请先回答本节全部小测') && !h.env.preferences.has('poker-lab-test-p2:rules-progress'));
  await h.answer('positions', false);
  let saved = JSON.parse(h.env.preferences.get('poker-lab-test-p2:rules-progress'));
  assert(!saved.chapters.positions.completed && saved.chapters.positions.correct === 0 && h.html().includes('答错'));
  for (const [i, chapter] of rules.CHAPTERS.entries()) {
    assert(rules.QUIZZES[chapter.id].length === [2, 2, 3, 3, 2][i]);
    await h.click('data-rules-chapter', i); await h.answer(chapter.id);
    assert(h.html().includes('本节已完成') && h.html().includes('答对'));
    assert(h.focus === '#rules-quiz-result');
  }
  saved = JSON.parse(h.env.preferences.get('poker-lab-test-p2:rules-progress'));
  assert(rules.CHAPTERS.every(c => saved.chapters[c.id].completed) && h.html().includes('已完成 5 / 5 节'));
  assert(writes === 0 && h.env.opens.length === opens, '小测不得建立或写入数据库');
  assert(JSON.stringify([...data.records]) === dbBefore && JSON.stringify(data.schema) === schemaBefore);
  assert(JSON.stringify(h.state.records) === before && JSON.stringify(engine.summarize(h.state.records)) === statsBefore);
  const reportAfter = normalizedReport(h.state.records);
  same(reportAfter, reportBefore); assert(reportMarkdown(reportAfter) === markdownBefore);
  same([...h.env.preferences.keys()], ['poker-lab-test-p2:rules-progress'], '仅允许独立学习进度键');
  const reopened = harness(h.env); reopened.location.hash = '#rules'; await reopened.boot();
  assert(reopened.html().includes('已完成 5 / 5 节') && reopened.html().includes('上次提交：答对'));
  assert(JSON.stringify(reopened.state.records) === before && writes === 0);
});

await test('localStorage 独立键、不可用/损坏降级及内容规范化，不接入训练存储', () => {
  const memory = new Map(), storage = { getItem: key => memory.get(key), setItem: (key, value) => memory.set(key, value) };
  const progress = rules.createRulesProgress({ getStorage: () => storage });
  const choices = Object.fromEntries(rules.QUIZZES.positions.map(q => [q.id, q.answer]));
  progress.submit('positions', choices); same([...memory.keys()], ['poker-lab-v1:rules-progress']);
  const failed = rules.createRulesProgress({ getStorage: () => { throw new Error('不可用'); } });
  assert(!failed.persistent); failed.submit('positions', choices); assert(failed.progress.chapters.positions.completed && !failed.persistent);
  const malformed = rules.createRulesProgress({ getStorage: () => ({ getItem: () => '{', setItem() { throw new Error('满'); } }) });
  malformed.submit('positions', choices); assert(!malformed.persistent && malformed.progress.chapters.positions.completed);
  const forged = rules.createRulesProgress({ getStorage: () => ({ getItem: () => JSON.stringify({ version: 1, chapters: { positions: { completed: true, answers: { 'first-preflop': { answer: '<script>', correct: true } } } } }) }) });
  assert(!forged.progress.chapters.positions.completed && forged.progress.chapters.positions.answered === 0);
});

await test('学后跳转：五节均进入对应练习方向，跳转本身不新增作答', async () => {
  const before = JSON.stringify(h.state.records);
  for (const [i, chapter] of rules.CHAPTERS.entries()) {
    await h.navigate('rules'); await h.click('data-rules-chapter', i); await h.click('data-enter-topic', chapter.topic);
    assert(h.location.hash === '#practice' && h.state.topic === chapter.topic && !h.state.onboarding);
    assert(JSON.stringify(h.state.records) === before);
  }
});

await test('窄屏静态约束：五列导航可收缩、内容可换行，320/375px 牌桌/五张牌几何留在容器内', async () => {
  const css = await read('../styles.css');
  assert(css.includes('.main-nav{display:grid;grid-template-columns:repeat(5,minmax(0,1fr))'));
  assert(css.includes('#rules-view{min-width:0;overflow-wrap:anywhere}') && css.includes('.rules-controls{display:flex;flex-wrap:wrap;'));
  for (const viewport of [303, 305, 318, 320, 375]) {
    const tableWidth = viewport - 24 - 2;
    const center = viewport <= 340 ? 50 : tableWidth * .135;
    assert(center - 77 / 2 >= 0 && center + 77 / 2 <= tableWidth);
    const boardWidth = viewport - 24 - 2 - 28 - 26 - 24;
    assert(5 * 29 + 4 * 6 <= boardWidth, `五张牌在 ${viewport}px 无法容纳`);
    const navWidth = viewport - 32 + 10, buttonWidth = (navWidth - 4 * 2) / 5;
    assert(4 * 10 + 4 <= buttonWidth);
  }
});

const report = {
  scope: 'Offline R1 content, real render/event integration, P2 memory IndexedDB transactions, exact comparison to the current TASK.md, independent 21-combination oracle and static width arithmetic. No HTTP server, browser layout or real browser storage accessed.',
  executedAt: new Date().toISOString(), nodeVersion: process.version, taskSource: taskURL.pathname, taskSha256: hash(task),
  totals: { tests: results.length, passed: results.filter(r => r.passed).length, failed: results.filter(r => !r.passed).length },
  stoppedOnFirstFailure: halted, results,
};
await writeFile(new URL('./evidence/r1-results.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report.totals));
process.exitCode = halted ? 1 : 0;
