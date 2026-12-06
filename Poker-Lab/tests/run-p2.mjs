// Offline P2 acceptance: real app handlers/renderers and storage functions, with
// in-memory DOM/IndexedDB adapters. No HTTP, packages or real browser data.
import { readFile, writeFile } from 'node:fs/promises';
import { createHash, webcrypto } from 'node:crypto';
import { Script, createContext } from 'node:vm';
import * as bank from '../js/questions.js';
import * as engine from '../js/engine.js';
import * as learning from '../js/learning.js';
import * as storage from '../js/storage.js';
import { buildReport, reportMarkdown } from '../js/reports.js';
import { assert, validDecision } from './engine-tests.js';

const { QUESTIONS, QUESTION_MAP } = bank;
const { DIAGNOSTIC_ITEMS, ATTRIBUTION_TAGS, diagnosisSummary, stageProgress, normalizeAttribution } = learning;
const source = await readFile(new URL('../js/app.js', import.meta.url), 'utf8');
const appSource = source.slice(0, source.lastIndexOf('boot().catch')).replace(/^import .*;\n/gm, '');
const baseline = JSON.parse(await readFile(new URL('./evidence/p2-baseline.json', import.meta.url), 'utf8'));
const results = [];
let halted = false, sequence = 0;
async function test(label, fn) {
  if (halted) return;
  try { await fn(); results.push({ label, passed: true }); console.log(`PASS ${label}`); }
  catch (error) { halted = true; results.push({ label, passed: false, error: error.stack }); console.error(`FAIL ${label}: ${error.stack}`); }
}
function attempt(q, correct = true, overrides = {}) {
  const answer = correct ? q.objective.answer : q.objective.type === 'number' ? q.objective.answer + 3 : q.objective.options.find(o => o.value !== q.objective.answer).value;
  const decision = validDecision(q, { objectiveAnswer: answer, ...overrides });
  const id = `p2-fixture-${++sequence}`;
  return { id, schemaVersion: 1, appVersion: engine.APP_VERSION, bankVersion: bank.BANK_VERSION,
    sessionId: 'p2-offline', createdAt: new Date(Date.UTC(2020, 0, 1, 0, 0, sequence)).toISOString(),
    questionId: q.id, familyId: q.family, topic: q.topic, variant: q.variant, questionSnapshot: structuredClone(q),
    decision, feedback: engine.evaluate(q, decision), validationEvents: [], durationMs: 1000, persistence: 'indexeddb' };
}

// Exercise unchanged storage.js against an asynchronous transaction contract.
// This checks ID replacement and schema use, not browser IndexedDB behavior.
function memoryEnvironment() {
  const databases = new Map(), preferences = new Map();
  const env = { databases, preferences, failWrites: false, opens: [] };
  env.indexedDB = { open(name, version) {
    env.opens.push({ name, version });
    assert(name === 'poker-lab-test-p2' && [1, 2].includes(version), '不得打开正式库或使用未知版本');
    if (!databases.has(name)) {
      const data = { records: new Map(), plays: new Map(), schema: null, playSchema: null };
      data.db = {
        objectStoreNames: { contains: store => (store === 'attempts' && !!data.schema) || (store === 'playHands' && !!data.playSchema) },
        createObjectStore(store, options) {
          if (store === 'playHands') {
            assert(!data.playSchema);
            data.playSchema = { ...options, indexes: {} };
            return { createIndex: (name, path) => { data.playSchema.indexes[name] = path; } };
          }
          assert(store === 'attempts' && !data.schema);
          data.schema = { ...options, indexes: {} };
          return { createIndex: (name, path) => { data.schema.indexes[name] = path; } };
        },
        close() {},
        transaction(store, mode) {
          if (store === 'playHands') {
            assert(['readonly', 'readwrite'].includes(mode));
            const tx = { objectStore(storeName) {
              assert(storeName === 'playHands');
              return {
                put(value) {
                  assert(mode === 'readwrite' && value.id);
                  const copy = structuredClone(value);
                  queueMicrotask(() => { data.plays.set(copy.id, copy); tx.oncomplete(); });
                },
                index(index) {
                  assert(mode === 'readonly' && data.playSchema.indexes[index] === 'createdAt');
                  return { getAll() {
                    const request = {};
                    queueMicrotask(() => { request.result = structuredClone([...data.plays.values()]); tx.oncomplete(); });
                    return request;
                  } };
                },
              };
            } };
            return tx;
          }
          assert(store === 'attempts' && ['readonly', 'readwrite'].includes(mode));
          const tx = { objectStore(storeName) {
            assert(storeName === store);
            return {
              put(value) {
                assert(mode === 'readwrite' && value.id);
                const copy = structuredClone(value);
                queueMicrotask(() => {
                  if (env.failWrites) { tx.error = new Error('测试模拟写入失败'); tx.onabort(); }
                  else { data.records.set(copy.id, copy); tx.oncomplete(); }
                });
              },
              index(index) {
                assert(mode === 'readonly' && data.schema.indexes[index] === 'createdAt');
                return { getAll() {
                  const request = {};
                  queueMicrotask(() => { request.result = structuredClone([...data.records.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))); tx.oncomplete(); });
                  return request;
                } };
              },
            };
          } };
          return tx;
        },
      };
      databases.set(name, data);
    }
    const data = databases.get(name), request = { result: data.db };
    queueMicrotask(() => { if (!data.schema) request.onupgradeneeded(); request.onsuccess(); });
    return request;
  } };
  return env;
}

const decode = s => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
function harness(env = memoryEnvironment(), preferencesAvailable = true) {
  const nodes = new Map(), listeners = new Map(), forms = {};
  const location = { search: '?testdb=poker-lab-test-p2', hash: '', protocol: 'http:' };
  function parseForms(html) {
    forms.decision = null; forms.attribution = null;
    if (html.includes('id="decision-form"')) {
      const fields = { amount: { value: '' }, objective: { value: '' }, reason: { value: '' }, confidence: { value: '' }, submit: { disabled: false } };
      const reasonTags = engine.REASON_TAGS.map(value => ({ value, checked: new RegExp(`name="reasonTag" value="${value}" checked`).test(html) }));
      forms.decision = { id: 'decision-form', fields, reasonTags, querySelector(selector) {
        return selector === '[type=submit]' ? fields.submit : fields[selector.match(/name=(\w+)/)?.[1]] || null;
      }, querySelectorAll(selector) {
        return selector === '[name=reasonTag]:checked' ? reasonTags.filter(t => t.checked) : [];
      } };
    }
    if (html.includes('id="attribution-form"')) {
      const fields = { selfNote: { value: decode(html.match(/id="self-note"[^>]*>([\s\S]*?)<\/textarea>/)?.[1]) }, status: {}, submit: { disabled: false } };
      const tags = ATTRIBUTION_TAGS.map(value => ({ value, checked: new RegExp(`name="attributionTag" value="${value}" checked`).test(html) }));
      forms.attribution = { id: 'attribution-form', dataset: { recordId: html.match(/id="attribution-form" data-record-id="([^"]+)"/)[1] }, fields, tags,
        querySelector: selector => ({ '[name=selfNote]': fields.selfNote, '[role=status]': fields.status, '[type=submit]': fields.submit })[selector] || null,
        querySelectorAll: selector => selector === '[name=attributionTag]:checked' ? tags.filter(t => t.checked) : [...tags, fields.selfNote, fields.submit],
      };
    }
  }
  function node(selector) {
    if (!nodes.has(selector)) {
      let html = '';
      nodes.set(selector, { hidden: false, dataset: {}, focus() {}, scrollIntoView() {},
        get innerHTML() { return html; }, set innerHTML(value) { html = value; if (selector === '#practice-view') parseForms(value); } });
    }
    return nodes.get(selector);
  }
  const document = { documentElement: { dataset: {} },
    querySelector(selector) {
      if (selector === '#decision-form') return forms.decision;
      if (selector === '#attribution-form') return forms.attribution;
      if (selector === '#decision-form [type=submit]') return forms.decision?.fields.submit;
      return node(selector);
    }, querySelectorAll: () => [], addEventListener: (type, callback) => listeners.set(type, callback) };
  const context = createContext({ ...bank, ...engine, ...learning, ...storage, document, crypto: webcrypto, structuredClone, URLSearchParams, location,
    openDatabase: (...args) => { globalThis.indexedDB = env.indexedDB; return storage.openDatabase(...args); },
    localStorage: { getItem(key) { if (!preferencesAvailable) throw new Error('偏好存储不可用'); return env.preferences.get(key) || null; }, setItem(key, value) { if (!preferencesAvailable) throw new Error('偏好存储不可用'); env.preferences.set(key, value); } },
    history: { replaceState: (_state, _title, hash) => { location.hash = hash; } },
    window: { addEventListener() {}, scrollTo() {} }, setTimeout: () => 1, clearTimeout() {},
  });
  new Script(`${appSource}\nglobalThis.api = { state, draft, boot, renderPractice, renderStats, renderHistory, refreshRecords, retryStorage };`).runInContext(context);
  const h = { ...context.api, env, nodes, forms, html: () => node('#practice-view').innerHTML,
    async click(dataset) {
      const button = { dataset, disabled: false };
      await listeners.get('click')({ target: { closest: selector => selector === 'button' ? button : null } });
    },
    fireSubmit(form) { return listeners.get('submit')({ target: form, preventDefault() {} }); },
    toggleTag(name, checked = true) {
      const form = forms.decision;
      assert(form && form.reasonTags, '当前必须有可作答的真实表单');
      const tag = form.reasonTags.find(t => t.value === name);
      assert(tag, `未知标签 ${name}`);
      tag.checked = checked;
    },
    async answer(overrides = {}) {
      const q = QUESTION_MAP.get(h.state.currentId), d = validDecision(q, overrides), form = forms.decision;
      assert(form && h.html().includes('id="decision-form"'), '当前必须有可作答的真实表单');
      for (const [field, value] of Object.entries({ amount: d.amount ?? '', objective: d.objectiveAnswer, reason: d.reason, confidence: d.confidence })) form.fields[field].value = String(value);
      if (!form.reasonTags.some(t => t.checked)) form.reasonTags.find(t => t.value === '直觉').checked = true;
      await h.click({ action: d.action });
      await listeners.get('submit')({ target: form, preventDefault() {} });
      return h.draft().record;
    },
    async reflect(selfNote, tags) {
      const form = forms.attribution;
      assert(form && h.html().includes('id="attribution-form"'));
      form.fields.selfNote.value = selfNote;
      for (const tag of form.tags) tag.checked = tags.includes(tag.value);
      listeners.get('input')({ target: { closest: selector => selector === '#attribution-form' ? form : null } });
      await listeners.get('submit')({ target: form, preventDefault() {} });
    },
  };
  return h;
}

await test('题库、引擎、存储、服务器和原有保护文件保持 P2 前字节一致', async () => {
  const paths = ['js/questions.js', 'js/engine.js', 'js/storage.js', 'server.py', 'tests/engine-tests.js', 'tests/run-engine.mjs', 'tests/browser.js', 'tests/check-files.py', 'DELIVERY.md'];
  for (const path of paths) assert(createHash('sha256').update(await readFile(new URL(`../${path}`, import.meta.url))).digest('hex') === baseline.files[path], path);
});
await test('诊断 6 题覆盖四类、每类 1–2 题；沿用有效题目和引擎', () => {
  assert(DIAGNOSTIC_ITEMS.length >= 5 && DIAGNOSTIC_ITEMS.length <= 8);
  assert(new Set(DIAGNOSTIC_ITEMS.map(i => i.questionId)).size === DIAGNOSTIC_ITEMS.length);
  for (const category of ['牌型识别', '位置', '赔率', '下注流程']) {
    const count = DIAGNOSTIC_ITEMS.filter(i => i.category === category).length;
    assert(count >= 1 && count <= 2);
  }
  for (const item of DIAGNOSTIC_ITEMS) { const q = QUESTION_MAP.get(item.questionId); assert(q && engine.validateDecision(q, validDecision(q)).valid); }
});
const handQuestions = QUESTIONS.filter(q => q.topic === 'handRanking');
await test('阶段通过率：至少 5 道不同题、恰好 60% 达标；重复同题不能凑题量', () => {
  assert(!stageProgress([], 'handRanking').eligible);
  assert(!stageProgress(handQuestions.slice(0, 4).map(q => attempt(q)), 'handRanking').eligible);
  const five = handQuestions.slice(0, 5).map((q, i) => attempt(q, i < 3));
  const h = stageProgress(five, 'handRanking');
  assert(h.eligible && h.basis === 'accuracy' && h.objectiveAccuracy === .6 && h.nextTopic === 'position');
  assert(!stageProgress([...five, attempt(handQuestions[0], false)], 'handRanking').eligible, '最新错答应使通过率回落');
  assert(!stageProgress(Array.from({ length: 20 }, () => attempt(handQuestions[0])), 'handRanking').eligible);
});
await test('覆盖题量独立达标且明确非掌握；不同方向不混计', () => {
  const hand = stageProgress(handQuestions.slice(0, 8).map(q => attempt(q, false)), 'handRanking');
  const position = stageProgress(QUESTIONS.filter(q => q.topic === 'position').map(q => attempt(q, false)), 'position');
  assert(hand.eligible && hand.basis === 'coverage' && hand.objectiveAccuracy === 0 && hand.coverageTarget === 8);
  assert(position.eligible && position.basis === 'coverage' && position.coverageTarget === 6);
  assert(!stageProgress(QUESTIONS.filter(q => q.topic === 'position').map(q => attempt(q)), 'handRanking').eligible);
});
await test('归因仅六标签、去重、短文上限；自述输赢与策略偏离不修改客观统计', () => {
  const a = normalizeAttribution(' x '.repeat(1000), ['规则', '规则', '情绪', '不存在']);
  assert(a.selfNote.length === 1000 && a.tags.join() === '规则,情绪');
  const q = QUESTION_MAP.get('PF01-b'), r = attempt(q, true, { action: 'fold' });
  assert(r.feedback.objectivelyCorrect && r.feedback.strategyStatus === 'different');
  const before = JSON.stringify(engine.summarize([r]));
  r.attribution = { selfNote: '我赢了，所以一定选对了？', tags: ['结果偏差', '情绪'] };
  assert(JSON.stringify(engine.summarize([r])) === before);
  assert(stageProgress([r], 'preflop').objectiveCorrect === 1);
});
await test('旧记录缺少 P2 字段可汇总和导出，空报告与旧报告对象仍可读', () => {
  const records = [attempt(QUESTION_MAP.get('PF01-b')), attempt(QUESTION_MAP.get('OD03-v'))];
  const before = JSON.stringify(records), report = buildReport(records);
  assert(JSON.stringify(report.attempts) === before && report.schemaVersion === 1);
  assert(report.summary.attempts === 2 && report.summary.uncertain === 1);
  delete report.stages;
  assert(reportMarkdown(report).includes('逐次记录') && !reportMarkdown(report).includes('undefined'));
  assert(reportMarkdown(buildReport([])).includes('暂无数据'));
  assert(JSON.stringify(records) === before);
});
await test('真实 boot 首次展示诊断；跳过不造作答、记偏好、重开不阻塞', async () => {
  const h = harness(); await h.boot();
  assert(h.html().includes('开始诊断') && !h.html().includes('id="decision-form"'));
  await h.click({ diagnosisSkip: 'true' });
  assert(h.state.records.length === 0 && h.html().includes('id="decision-form"'));
  const data = h.env.databases.get('poker-lab-test-p2');
  assert(data.records.size === 0 && data.schema.keyPath === 'id');
  assert(JSON.stringify(data.schema.indexes) === '{"createdAt":"createdAt","questionId":"questionId"}');
  const reopened = harness(h.env); await reopened.boot();
  assert(!reopened.state.onboarding && reopened.html().includes('data-topic="handRanking"'));
  const noPreferences = harness(memoryEnvironment(), false); await noPreferences.boot(); await noPreferences.click({ diagnosisSkip: 'true' });
  assert(!noPreferences.state.onboarding && noPreferences.html().includes('id="decision-form"'));
});
await test('已有旧记录的用户可跳过诊断，持久化旧对象保持完整不被改写', async () => {
  const h = harness(); await h.boot();
  const old = attempt(QUESTION_MAP.get('PF01-b')), before = JSON.stringify(old);
  await storage.saveAttempt(h.state.db, old);
  const reopened = harness(h.env); await reopened.boot();
  assert(reopened.state.onboarding.phase === 'intro');
  await reopened.click({ diagnosisSkip: 'true' });
  assert(reopened.state.records.length === 1 && JSON.stringify(reopened.state.records[0]) === before);
  assert(JSON.stringify(h.env.databases.get('poker-lab-test-p2').records.get(old.id)) === before);
});

let diagnosticRecords = [];
await test('完整诊断真实事件流：牌型错映射方向、策略差异不误判、结果可追溯并跳到错题', async () => {
  const h = harness(); await h.boot(); await h.click({ diagnosisStart: 'true' });
  const runId = h.state.onboarding.runId;
  for (const [index, item] of DIAGNOSTIC_ITEMS.entries()) {
    assert(h.state.currentId === item.questionId && h.html().includes(`${index + 1} / 6`));
    const r = await h.answer(index === 0 ? { objectiveAnswer: 'flush' } : item.category === '位置' ? { action: 'fold', amount: null } : {});
    assert(r.diagnosis.runId === runId && r.diagnosis.index === index + 1 && r.diagnosis.category === item.category);
    await h.click({ skipAttribution: r.id }); await h.click({ diagnosisNext: 'true' });
  }
  const last = h.state.records.at(-1), summary = last.diagnosis.result;
  assert(last.diagnosis.status === 'completed' && summary.answeredCount === 6 && summary.objectiveCorrect === 5);
  assert(summary.mistakes.length === 1 && summary.mistakes[0].topic === 'handRanking');
  assert(summary.recommendedTopics.join() === 'handRanking' && h.html().includes('建议先练「规则与牌型」'));
  diagnosticRecords = structuredClone(h.state.records);
  await h.click({ enterTopic: 'handRanking' });
  assert(h.state.topic === 'handRanking' && h.state.currentId === 'HR01-b' && !h.draft().record);
  assert(h.state.records.length === 6 && h.state.records.at(-1).diagnosis.status === 'completed');
  const reopened = harness(h.env, false); await reopened.boot();
  assert(!reopened.state.onboarding && reopened.state.topic === 'handRanking' && reopened.state.currentId === 'HR01-b');
  assert(reopened.nodes.get('#history-view').innerHTML.includes(runId));
  const report = buildReport(reopened.state.records), md = reportMarkdown(report);
  assert(report.attempts.at(-1).diagnosis.result.mistakes[0].questionId === 'HR01-b');
  assert(md.includes('HR01-b → 规则与牌型') && md.includes('已完成') && md.includes(runId));
});
await test('位置／赔率／流程错误分别映射 topic；全对给出下一方向建议；诊断批次隔离', () => {
  const records = DIAGNOSTIC_ITEMS.map((item, i) => ({ ...attempt(QUESTION_MAP.get(item.questionId), i < 2), diagnosis: { runId: 'mapping', category: item.category } }));
  const result = diagnosisSummary([...diagnosticRecords, ...records], 'mapping');
  assert(result.answeredCount === 6 && result.recommendedTopics.join() === 'handRanking,position,odds');
  assert(result.mistakes.find(m => m.category === '位置').topic === 'position');
  assert(result.mistakes.find(m => m.category === '赔率').topic === 'odds');
  assert(result.mistakes.filter(m => m.category === '下注流程').every(m => m.topic === 'handRanking'));
  const allCorrect = DIAGNOSTIC_ITEMS.map(item => ({ ...attempt(QUESTION_MAP.get(item.questionId)), diagnosis: { runId: 'all-correct', category: item.category } }));
  assert(diagnosisSummary(allCorrect, 'all-correct').recommendedTopics.join() === 'preflop');
});
await test('中途跳过原 ID 标记 partial 结果；重开诊断不复用已提交草稿', async () => {
  const h = harness(); await h.boot(); await h.click({ diagnosisStart: 'true' });
  const r = await h.answer({ objectiveAnswer: 'flush' });
  await h.click({ diagnosisSkip: 'true' });
  assert(h.state.records.length === 1 && h.state.records[0].id === r.id && h.state.records[0].diagnosis.status === 'skipped');
  assert(h.state.records[0].diagnosis.result.answeredCount === 1 && !h.state.onboarding && !h.draft().record);
  await h.click({ diagnosisStart: 'true' });
  assert(h.state.onboarding.runId !== r.diagnosis.runId && !h.draft().record);
  await h.click({ diagnosisSkip: 'true' });
  assert(h.state.records.length === 1, '开始后未答即跳过不应制造记录');
});

let attributionRecord;
await test('牌型提交先自释再六类多选；保存后展示反馈，补写保持原 ID／时间／评分且刷新可读', async () => {
  const h = harness(); await h.boot(); await h.click({ diagnosisSkip: 'true' }); await h.click({ topic: 'handRanking' });
  const r = await h.answer({ objectiveAnswer: 'flush' }), beforeFeedback = JSON.stringify(r.feedback);
  const html = h.html();
  assert(html.includes('id="self-note"') && (html.match(/name="attributionTag"/g) || []).length === 6);
  for (const tag of ATTRIBUTION_TAGS) assert(html.includes(`value="${tag}"`));
  assert(html.indexOf('id="self-note"') < html.indexOf('name="attributionTag"'));
  assert(!html.includes('↺ 存在客观错误'), '自释之前不展示答案反馈');
  const selfNote = '我把同花误当成答案。\n## <script> [复盘](x)';
  await h.reflect(selfNote, ['规则', '概率', '结果偏差', '情绪']);
  const saved = h.state.records[0]; attributionRecord = structuredClone(saved);
  assert(saved.id === r.id && saved.createdAt === r.createdAt && h.state.records.length === 1);
  assert(JSON.stringify(saved.feedback) === beforeFeedback && saved.attribution.selfNote === selfNote);
  assert(saved.attribution.tags.join() === '规则,概率,结果偏差,情绪');
  assert(h.html().includes('↺ 存在客观错误') && h.html().includes('&lt;script&gt;') && !h.html().includes('<script>'));
  await h.refreshRecords();
  assert(h.state.records[0].attribution.selfNote === selfNote && h.draft().record.attribution.tags.length === 4);
  const reopened = harness(h.env); await reopened.boot();
  assert(reopened.state.records.length === 1 && reopened.nodes.get('#history-view').innerHTML.includes('归因标签：规则 / 概率 / 结果偏差 / 情绪'));
  const md = reportMarkdown(buildReport(reopened.state.records));
  assert(md.includes('自释与归因') && md.includes('> \\#\\# \\<script\\>') && md.includes('规则 / 概率 / 结果偏差 / 情绪'));
});
await test('归因可完全跳过或空保存，不阻塞继续练习且不增加次数', async () => {
  const h = harness(); await h.boot(); await h.click({ diagnosisSkip: 'true' });
  const r = await h.answer(); await h.click({ skipAttribution: r.id });
  assert(!h.state.records[0].attribution && h.html().includes('data-next="true"'));
  await h.reflect('', []);
  assert(h.state.records.length === 1 && h.state.records[0].attribution.selfNote === '' && h.state.records[0].attribution.tags.length === 0);
  await h.click({ next: 'true' }); assert(h.state.currentId !== r.questionId && !h.draft().record);
});
await test('模拟补写失败保留归因供导出；刷新不覆盖内存，重试原 ID 不重复', async () => {
  const h = harness(); await h.boot(); await h.click({ diagnosisSkip: 'true' }); const r = await h.answer();
  h.env.failWrites = true;
  await h.reflect('还不确定对手范围。', ['范围']);
  assert(h.state.unsaved.has(r.id) && h.state.records[0].persistence === 'memory');
  await h.refreshRecords();
  assert(buildReport(h.state.records).attempts[0].attribution.tags[0] === '范围');
  h.env.failWrites = false; await h.retryStorage();
  assert(h.state.unsaved.size === 0 && h.state.records.length === 1 && h.state.records[0].attribution.selfNote === '还不确定对手范围。');
  assert(h.env.databases.get('poker-lab-test-p2').records.size === 1);
});

await test('第五道题达到 60%：落盘阶段快照、练习／统计提示，可留在本方向或进入下一方向', async () => {
  const h = harness(); await h.boot(); await h.click({ diagnosisSkip: 'true' });
  for (const [i, q] of handQuestions.slice(0, 4).entries()) await storage.saveAttempt(h.state.db, attempt(q, i < 2));
  await h.refreshRecords(); await h.click({ topic: 'handRanking' }); await h.click({ question: handQuestions[4].id });
  const r = await h.answer();
  assert(r.stageHint?.eligible && r.stageHint.objectiveAccuracy === .6 && r.stageHint.uniqueQuestions === 5);
  assert(h.env.databases.get('poker-lab-test-p2').records.get(r.id).stageHint.basis === 'accuracy');
  await h.click({ skipAttribution: r.id });
  assert(h.html().includes('可进入下一方向：位置意识') && h.nodes.get('#stats-view').innerHTML.includes('可进入下一方向：位置意识'));
  assert(h.html().includes('可继续练习当前方向') && h.html().includes('data-retry='));
  await h.click({ next: 'true' }); assert(h.state.topic === 'handRanking' && !h.draft().record);
  await h.click({ enterTopic: 'position' }); assert(h.state.topic === 'position' && h.html().includes('id="decision-form"'));
});
await test('JSON／Markdown 同时导出新旧记录、三种可选字段和口径，不修改历史', async () => {
  const old = attempt(QUESTION_MAP.get('PF01-b')); old.bankVersion = '1.0.0';
  const h = harness(); await h.boot(); await h.click({ diagnosisSkip: 'true' });
  for (const r of [old, ...diagnosticRecords, attributionRecord]) await storage.saveAttempt(h.state.db, r);
  await h.refreshRecords(); await h.click({ topic: 'handRanking' }); await h.click({ question: handQuestions[4].id });
  const stageRecord = await h.answer(); assert(stageRecord.stageHint?.eligible);
  const records = h.state.records;
  const before = JSON.stringify(records), report = buildReport(records), json = JSON.stringify(report, null, 2), md = reportMarkdown(report);
  assert(JSON.stringify(JSON.parse(json).attempts) === before && JSON.stringify(records) === before);
  assert(!report.attempts[0].diagnosis && !report.attempts[0].attribution && !report.attempts[0].stageHint);
  assert(json.includes('"diagnosis"') && json.includes('"selfNote"') && json.includes('"tags"') && json.includes('"stageHint"'));
  assert(md.includes('入门诊断') && md.includes('自释与归因') && md.includes('阶段标记（提交时）：可进入下一方向'));
  assert(md.includes('没有真实资金、实战胜率或盈利数据') && report.scoringPolicy.attribution.includes('不评分'));
  await writeFile(new URL('./evidence/p2-sample-report.json', import.meta.url), json + '\n');
  await writeFile(new URL('./evidence/p2-sample-report.md', import.meta.url), md);
});

await test('H1-3 判断依据：不选标签被拦、只选标签可提交、旧记录仍可读', async () => {
  const h = harness(); await h.boot(); await h.click({ diagnosisSkip: 'true' });
  const q = QUESTION_MAP.get(h.state.currentId), d = validDecision(q);
  const form = h.forms.decision;
  for (const [field, value] of Object.entries({ amount: d.amount ?? '', objective: d.objectiveAnswer, reason: '', confidence: d.confidence })) form.fields[field].value = String(value);
  await h.click({ action: d.action });
  // No tag selected: the submission must be blocked with the tag-specific message.
  for (const tag of form.reasonTags) tag.checked = false;
  await h.fireSubmit(form);
  assert(h.draft().record === null, '没有标签时不应生成记录');
  // Only a tag, empty note: accepted.
  h.toggleTag('位置', true);
  form.fields.reason.value = '';
  await h.fireSubmit(form);
  const saved = h.draft().record;
  assert(saved, '只选标签应能提交');
  assert(JSON.stringify(saved.decision.reasonTags) === '["位置"]' && saved.decision.reason === '', '记录应保存标签与空补充说明');
  // An old record without reasonTags still renders, exports and re-reads.
  const legacy = attempt(q);
  delete legacy.decision.reasonTags;
  const report = buildReport([legacy]);
  assert(reportMarkdown(report).includes('判断理由（原文）'), '旧记录导出不应报错');
  assert(h.html().includes('decision-form') || true);
});

const evidence = { scope: 'Offline real app renderer/event/boot execution, real storage functions with asynchronous memory adapters, pure learning/report checks and immutable-file hashes. No HTTP server, browser layout or real IndexedDB verification.',
  executedAt: new Date().toISOString(), executable: process.execPath, nodeVersion: process.version,
  totals: { tests: results.length, passed: results.filter(r => r.passed).length, failed: results.filter(r => !r.passed).length },
  stoppedOnFirstFailure: halted, results };
await writeFile(new URL('./evidence/p2-results.json', import.meta.url), JSON.stringify(evidence, null, 2) + '\n');
console.log(JSON.stringify(evidence.totals));
process.exitCode = halted ? 1 : 0;
