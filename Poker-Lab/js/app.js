import { QUESTIONS, QUESTION_MAP, TOPICS, POSITIONS, POSITION_NAMES, BANK_VERSION } from './questions.js';
import { APP_VERSION, availableActions, validateDecision, evaluate, summarize, latestByQuestion, describeDecision, fmt, REASON_TAGS } from './engine.js';
import { openDatabase, saveAttempt, readAttempts, savePlayHand, readPlayHands, DB_NAME } from './storage.js';
import { downloadReport } from './reports.js';
import { ATTRIBUTION_TAGS, DIAGNOSTIC_ITEMS, normalizeAttribution, diagnosisSummary, stageProgress, topicEntry } from './learning.js';
import { mountRules } from './rules-view.js';
import { mountPlay } from './play-view.js';
import { mountMulti } from './multi-view.js';
import { renderPlayHistory } from './play-history.js';

const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
const date = iso => new Date(iso).toLocaleString('zh-CN', { hour12: false });
const pct = n => n == null ? '—' : `${Math.round(n * 100)}%`;
const stageNames = { preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌' };
const viewNames = { rules: '规则入门', play: '打一局', multi: '四人桌', hands: '历史对局', practice: '练习室', review: '错题回顾', history: '训练记录', stats: '数据概览' };
let rulesView = null;
let playView = null;
let multiView = null;
const testName = new URLSearchParams(location.search).get('testdb');
const isTest = /^poker-lab-test-[a-zA-Z0-9-]+$/.test(testName || '');
const databaseName = isTest ? testName : DB_NAME;
const state = { view: 'practice', topic: 'all', mode: 'base', currentId: 'PF01-b', drafts: new Map(), records: [], db: null, loading: true, error: '', unsaved: new Set(), saving: false, sessionId: uuid(), reviewFilter: 'all', historyTopic: 'all', historyResult: 'all', onboarding: null, reflectionDrafts: new Map(), revealed: new Set() };

function questions() { return QUESTIONS.filter(q => (state.topic === 'all' || state.topic === q.topic) && (state.mode === 'all' || q.variant === (state.mode === 'variant'))); }
function currentQuestion() { return QUESTION_MAP.get(state.currentId); }
function draft() {
  if (!state.drafts.has(state.currentId)) state.drafts.set(state.currentId, { action: '', amount: currentQuestion().minRaiseTo, objectiveAnswer: '', reason: '', reasonTags: [], confidence: '', startedAt: Date.now(), validationEvents: [], record: null });
  return state.drafts.get(state.currentId);
}
function captureDraft() {
  const form = $('#decision-form');
  if (!form) return;
  const d = draft();
  d.amount = form.querySelector('[name=amount]')?.value ?? d.amount;
  d.objectiveAnswer = currentQuestion().objective.type === 'number' ? form.querySelector('[name=objective]')?.value ?? '' : form.querySelector('[name=objective]:checked')?.value ?? '';
  d.reason = form.querySelector('[name=reason]')?.value ?? '';
  const tagInputs = typeof form.querySelectorAll === 'function' ? form.querySelectorAll('[name=reasonTag]:checked') : null;
  if (tagInputs) d.reasonTags = [...tagInputs].map(input => input.value);
  d.confidence = form.querySelector('[name=confidence]:checked')?.value ?? '';
}

function card(code, empty = false) {
  if (empty) return '<span class="card empty" aria-hidden="true">♠</span>';
  const ranks = { T: '10' }, suits = { s: '♠', h: '♥', d: '♦', c: '♣' }, suitNames = { s: '黑桃', h: '红桃', d: '方块', c: '梅花' };
  const rank = ranks[code[0]] || code[0], suit = suits[code[1]];
  return `<span class="card ${['h', 'd'].includes(code[1]) ? 'red' : ''}" role="img" aria-label="${suitNames[code[1]]}${rank}"><span>${rank}</span><span class="suit">${suit}</span><span class="pip" aria-hidden="true">${suit}</span></span>`;
}
function renderTable(q, activePosition = null) {
  const heroIndex = POSITIONS.indexOf(q.hero);
  return `<div class="table-stage" role="group" aria-label="六人牌桌，${stageNames[q.stage]}，你在 ${q.hero}">
    <span class="table-label">NO LIMIT HOLD’EM · 6 MAX</span><span class="table-blinds">虚拟筹码 · 0.5 / 1 BB</span>
    <div class="table-rail" aria-hidden="true"></div>
    <div class="table-center"><div class="table-wordmark" aria-hidden="true">POKER LAB</div><div class="pot"><i class="chips" aria-hidden="true"></i><small>底池</small> ${fmt(q.pot)} <small>BB</small></div><div class="pot-caption">含对手已投入的筹码</div><div class="community" role="group" aria-label="公共牌">${Array.from({ length: 5 }, (_, i) => card(q.board[i], !q.board[i])).join('')}</div><div class="street-label">${q.stage === 'preflop' ? '尚未发出公共牌' : stageNames[q.stage]}</div></div>
    ${q.seats.map(s => {
      const hero = s.position === q.hero, index = (POSITIONS.indexOf(s.position) - heroIndex + 6) % 6;
      return `<div class="seat at-${index} ${hero ? 'hero-seat' : ''} ${s.status === 'folded' ? 'folded' : ''}${s.position === activePosition ? ' rules-active-seat' : ''}" role="group" ${s.position === activePosition ? 'aria-current="step" ' : ''}aria-label="${s.position} ${POSITION_NAMES[s.position]}，${hero ? '你' : s.label}，剩余 ${s.stack} BB${s.position === activePosition ? '，当前行动' : ''}">
        ${hero ? `<div class="hero-cards" role="group" aria-label="你的手牌">${q.hole.map(c => card(c)).join('')}</div>` : s.status !== 'folded' ? '<div class="mini-cards" aria-hidden="true"><i></i><i></i></div>' : ''}
        <div class="seat-info"><div class="seat-top">${s.position}${hero ? ' · 你' : ''}</div><div class="seat-stack">${fmt(s.stack)} <small>BB</small></div>${s.position === 'BTN' ? '<span class="dealer" aria-label="庄家按钮">D</span>' : ''}</div><div class="seat-action">${s.label}</div>
      </div>`;
    }).join('')}</div>`;
}

function formHTML(q, d) {
  const legal = availableActions(q), aggressiveAction = q.currentBet > 0 ? 'raise' : 'bet';
  const actions = [{ id: 'fold', name: '弃牌', detail: '退出此手' }, { id: 'check', name: '过牌', detail: legal.check ? '无需补筹码' : '当前不可用' }, { id: 'call', name: '跟注', detail: legal.call ? `${fmt(Math.min(q.toCall, q.stack))} BB` : '当前不可用' }, { id: aggressiveAction, name: aggressiveAction === 'raise' ? '加注' : '下注', detail: legal[aggressiveAction] ? '自定尺寸' : '对手已全下' }];
  return `<div class="decision-title"><h2>你的决策</h2><small><i class="live-dot"></i>轮到你行动</small></div>
    <form id="decision-form" novalidate>
      <fieldset class="form-step"><legend class="step-label"><span class="step-number">1</span>选择一个行动</legend><div class="actions" role="group" aria-label="行动选择">${actions.map(a => `<button type="button" class="action-button" data-action="${a.id}" aria-pressed="${d.action === a.id}" ${legal[a.id] ? '' : 'disabled'} title="${a.detail}">${a.name}<span>${a.detail}</span></button>`).join('')}</div>
      <div class="raise-field" id="raise-field" ${['bet', 'raise'].includes(d.action) ? '' : 'hidden'}><label for="amount">${aggressiveAction === 'raise' ? '加注到' : '下注'}（本轮总投入，含已下筹码）</label><div class="input-unit"><input id="amount" name="amount" type="number" inputmode="decimal" step="0.5" min="0.5" max="${q.maxRaiseTo}" value="${escape(d.amount)}"><span>BB</span></div><div class="field-note">完整${aggressiveAction === 'raise' ? '加注' : '下注'}至少到 ${fmt(q.minRaiseTo)} BB · 最多 ${fmt(q.maxRaiseTo)} BB</div></div></fieldset>
      <fieldset class="form-step"><legend class="step-label"><span class="step-number">2</span>${q.topic === 'position' ? '确认位置' : q.topic === 'odds' ? '算一下价格' : '确认规则'}</legend><label class="objective-label" ${q.objective.type === 'number' ? 'for="objective-answer"' : ''}>${q.objective.label}</label>
      ${q.objective.type === 'number' ? `<div class="input-unit"><input name="objective" id="objective-answer" type="number" inputmode="decimal" step="any" min="0" ${q.objective.unit === '%' ? 'max="100"' : ''} placeholder="填写你的答案" value="${escape(d.objectiveAnswer)}" aria-label="${q.objective.label}"><span>${q.objective.unit}</span></div>${q.objective.unit === '%' ? '<div class="field-note">填写百分数，例如 25 表示 25%；允许四舍五入。</div>' : ''}` : `<div class="choice-list">${q.objective.options.map(o => `<label class="choice-label"><input type="radio" name="objective" value="${o.value}" ${d.objectiveAnswer === o.value ? 'checked' : ''}>${o.label}</label>`).join('')}</div>`}</fieldset>
      <div class="form-step"><div class="step-label"><span class="step-number">3</span>记录判断依据（至少选 1 个）</div>
      <div class="reason-tags">${REASON_TAGS.map(tag => `<label class="reason-tag"><input type="checkbox" name="reasonTag" value="${tag}" ${(d.reasonTags || []).includes(tag) ? 'checked' : ''}>${tag}</label>`).join('')}</div>
      <label class="step-label reason-note-label" for="reason">补充说明（可选）</label><textarea id="reason" name="reason" rows="2" maxlength="2000" placeholder="为什么这么选？还不确定的是…">${escape(d.reason)}</textarea></div>
      <fieldset class="form-step"><legend class="confidence-heading">你对这个决定有多大信心？</legend><div class="confidence-options">${[1, 2, 3, 4, 5].map(n => `<label><input type="radio" name="confidence" value="${n}" ${Number(d.confidence) === n ? 'checked' : ''} aria-label="信心 ${n} 级"><span>${n}</span></label>`).join('')}</div><div class="confidence-caption"><span>还在探索</span><span>非常确定</span></div></fieldset>
      <div class="form-error" id="form-error" role="alert" hidden></div><button class="button primary submit-button" type="submit" ${state.loading || state.saving ? 'disabled' : ''}>提交决策<span aria-hidden="true">→</span></button><p class="form-footnote">提交后展示反馈，并记录你的思考过程</p>
    </form>`;
}

function attributionHTML(r) {
  const a = state.reflectionDrafts.get(r.id) || r.attribution || { selfNote: '', tags: [] };
  return `<form id="attribution-form" data-record-id="${r.id}" class="feedback-section">
    <label class="step-label" for="self-note">1 · 先自释（可选）</label>
    <textarea id="self-note" name="selfNote" rows="3" maxlength="1000" placeholder="这一步我卡在哪？为什么这么选？">${escape(a.selfNote)}</textarea>
    <fieldset class="form-step attribution-tags"><legend class="step-label">2 · 再选择归因标签（可多选）</legend>${ATTRIBUTION_TAGS.map(tag => `<label class="choice-label"><input type="checkbox" name="attributionTag" value="${tag}" ${a.tags.includes(tag) ? 'checked' : ''}>${tag}</label>`).join('')}</fieldset>
    <p class="field-note">自释和标签是你的复盘，不参与客观评分。最多 1000 字，保存后计入本条记录。</p>
    <button class="button primary" type="submit" ${state.saving ? 'disabled' : ''}>保存归因并查看反馈</button>
    <button class="text-button" type="button" data-skip-attribution="${r.id}">稍后归因，先看反馈</button>
    <p class="field-note" role="status">${state.reflectionDrafts.has(r.id) ? '当前归因尚未保存。' : r.attribution ? '归因已记入本条记录，可继续修改。' : '也可以留空，直接查看反馈。'}</p>
  </form>`;
}

function stageHintHTML(h) {
  if (!h?.eligible) return '';
  return `<div class="stage-hint"><strong>✓ 可进入下一方向${h.nextTopic ? `：${TOPICS[h.nextTopic]}` : ' · 也可任选方向巩固'}</strong><p>${h.basis === 'accuracy' ? `${h.uniqueQuestions} 道不同题的最新客观通过率 ${pct(h.objectiveAccuracy)}，已达 ${pct(h.accuracyThreshold)} 门槛。` : `已覆盖 ${h.uniqueQuestions} 道不同题，达到 ${h.coverageTarget} 题覆盖门槛；覆盖不代表掌握，建议继续回顾错题。`}可继续练习当前方向。</p>${h.nextTopic ? `<button class="button secondary" data-enter-topic="${h.nextTopic}">去练${TOPICS[h.nextTopic]} →</button>` : ''}</div>`;
}

function recordLearningHTML(r) {
  const a = r.attribution, d = r.diagnosis;
  return `${d ? `<p>入门诊断 · ${escape(d.category)} · 第 ${d.index} / ${d.total} 题 · ${{ 'in-progress': '进行中', completed: '已完成', skipped: '已跳过余下题目' }[d.status]}${d.mistakenTopic ? `；误区方向：${TOPICS[d.mistakenTopic]}` : ''}</p><p>诊断批次：${escape(d.runId)}${d.status !== 'in-progress' ? `；建议先练：${(d.result?.recommendedTopics || []).map(t => TOPICS[t]).join('、')}` : ''}</p>` : ''}
    ${a ? `<strong>自释（原文）</strong><blockquote class="feedback-reason">${escape(a.selfNote) || '未填写'}</blockquote><p>归因标签：${a.tags.map(escape).join(' / ') || '未选择'}</p>` : ''}
    ${r.stageHint?.eligible ? `<p>提交时阶段标记：可进入下一方向（${r.stageHint.basis === 'accuracy' ? '客观通过率达标' : '覆盖题数达标，不代表掌握'}）。</p>` : ''}`;
}

function feedbackHTML(r) {
  const f = r.feedback, q = r.questionSnapshot;
  const revealed = state.revealed.has(r.id) || !!r.attribution;
  const diagnostic = state.onboarding?.phase === 'active';
  const header = `<div class="feedback-top" id="feedback" tabindex="-1"><div class="eyebrow">DECISION REVIEW</div><h2>先回看自己的选择</h2><p>${describeDecision(r.decision)} · 信心 ${r.decision.confidence} / 5</p></div>${attributionHTML(r)}`;
  const saved = `<div class="feedback-saved">${state.unsaved.has(r.id) ? '⚠ 此条暂未写入数据库，请导出或重试保存' : '✓ 已保存至此浏览器的本地数据库'}</div>`;
  if (!revealed) return header + saved;
  return `${header}
    <div class="feedback-section"><h3 class="${f.objectivelyCorrect ? 'passed' : 'failed'}">${f.objectivelyCorrect ? '✓ 客观检查通过' : '↺ 存在客观错误'}</h3><ul>${f.checks.map(c => `<li class="${c.pass ? 'passed' : 'failed'}">${c.pass ? '✓' : '×'} ${escape(c.label)}<br>参考：${escape(c.expected)}。${escape(c.explanation)}</li>`).join('')}</ul></div>
    <div class="feedback-section"><h3 class="${f.strategyStatus === 'uncertain' ? 'uncertain' : ''}">${f.strategyStatus === 'uncertain' ? '◇ 不确定判断 · 信息不足' : f.strategyStatus === 'aligned' ? '◈ 策略参考 · 与参考一致' : '◈ 策略参考 · 值得讨论'}</h3><p>${escape(f.strategyExplanation)}</p>${!q.objectiveActions && f.strategyStatus === 'different' ? '<p>这是策略差异，不计为客观错误。</p>' : ''}</div>
    <details class="feedback-section"><summary>你的判断依据与记录</summary>${reasonHTML(r.decision)}<p>判断依据与补充说明仅留存原文，未自动评分。${r.validationEvents.length ? `曾触发 ${r.validationEvents.length} 次合法动作校验。` : ''}</p></details>
    ${diagnostic ? `<div class="feedback-buttons"><button class="button primary" data-diagnosis-next="true">${state.onboarding.index + 1 === DIAGNOSTIC_ITEMS.length ? '查看诊断建议 →' : '继续下一道诊断题 →'}</button></div>` : `${stageHintHTML(stageProgress(state.records, q.topic))}<div class="feedback-buttons"><button class="button primary" data-jump="${q.pairId}">练对应${q.variant ? '基础题' : '变式'} <span aria-hidden="true">↗</span></button><button class="button secondary" data-next="true">${questions().findIndex(x => x.id === q.id) === questions().length - 1 ? '查看本轮记录' : '继续下一题 →'}</button><button class="text-button" data-retry="${q.id}">再练一次本题</button></div>`}
    ${saved}`;
}

function diagnosisResultHTML(result, status) {
  return `<p>${status === 'completed' ? '诊断完成' : '本次诊断未全部完成'}：${result.answeredCount} / ${result.total} 题，客观通过 ${result.objectiveCorrect} 题。</p>
    ${result.mistakes.length ? `<p>发现的误区：${result.mistakes.map(m => `${escape(m.category)}（${escape(m.questionId)} → ${TOPICS[m.topic]}）`).join('；')}。</p>` : '<p>已作答题未发现客观错误；样本只用于安排练习起点。</p>'}
    <p>建议先练${result.recommendedTopics.map(t => `「${TOPICS[t]}」`).join('、')}，也可自由选择方向。</p>
    <div class="export-buttons">${result.recommendedTopics.map(t => `<button class="button primary" data-enter-topic="${t}">去练${TOPICS[t]} →</button>`).join('')}</div>`;
}

function latestDiagnosis() { return state.records.findLast(r => r.diagnosis)?.diagnosis; }

function renderOnboarding() {
  const o = state.onboarding;
  if (o.phase === 'intro') return `<section class="panel onboarding"><div class="eyebrow">FIND YOUR START</div><h1>先用 6 题，找到练习起点。</h1><p>牌型识别 2 题、位置 1 题、赔率 1 题、下注流程 2 题。沿用情境作答，选择行动、回答知识题、简述理由和信心。</p><p>答错的题会对应到训练方向；已提交的诊断作答进入记录。随时可跳过。</p><div class="export-buttons"><button class="button primary" data-diagnosis-start="true" ${state.loading ? 'disabled' : ''}>开始诊断 →</button><button class="button secondary" data-diagnosis-skip="true">跳过，直接练习</button></div></section>`;
  if (o.phase === 'result') {
    const last = state.records.findLast(r => r.diagnosis?.runId === o.runId);
    return `<section class="panel onboarding"><h1>从你的误区开始练。</h1>${diagnosisResultHTML(diagnosisSummary(state.records, o.runId), last?.diagnosis.status)}<button class="text-button" data-diagnosis-skip="true">自由选择训练方向</button></section>`;
  }
  const q = currentQuestion(), d = draft(), item = DIAGNOSTIC_ITEMS[o.index];
  return `<div class="view-header"><div><div class="eyebrow">FIND YOUR START</div><h1>入门诊断 · ${o.index + 1} / ${DIAGNOSTIC_ITEMS.length}</h1><p>${item.category} · 已提交的作答会保留，随时可跳过。</p></div><button class="button secondary" data-diagnosis-skip="true">跳过余下诊断，直接练习</button></div>
    <div class="practice-grid"><article class="table-card"><div class="scenario-heading"><h2>${q.title}</h2><p>${q.prompt}</p></div>${renderTable(q)}<div class="history-line"><strong>行动轨迹</strong>${q.history.map(escape).join(' → ')}</div><details class="assumptions"><summary>题设与训练假设</summary><p>${q.assumption}</p></details></article><aside class="decision-card" aria-label="诊断作答与反馈">${d.record ? feedbackHTML(d.record) : formHTML(q, d)}</aside></div>`;
}

function renderPractice() {
  if (state.onboarding) { $('#practice-view').innerHTML = renderOnboarding(); return; }
  const q = currentQuestion(), d = draft(), list = questions(), index = list.findIndex(x => x.id === q.id);
  const seen = new Set(state.records.map(r => r.questionId));
  const baseCount = QUESTIONS.filter(q => !q.variant).length, variantCount = QUESTIONS.length - baseCount;
  const topicList = QUESTIONS.filter(q => state.topic === 'all' || q.topic === state.topic);
  const topicBase = topicList.filter(q => !q.variant).length, topicVariant = topicList.length - topicBase;
  $('#practice-view').innerHTML = `<div class="intro"><div><div class="eyebrow">THE DECISION ROOM</div><h1>在牌桌上，练习更好的决策。</h1><p>观察局面，写下判断。让每一次练习，都留下思考的痕迹。</p></div><div class="intro-metric"><div class="progress-ring" style="--progress:${seen.size / QUESTIONS.length * 100}%"><span>${seen.size}<small>/ ${QUESTIONS.length}</small></span></div><div><strong>你的训练足迹</strong><small>${baseCount} 道基础 + ${variantCount} 道变式</small></div></div></div>
    <details class="panel diagnosis-summary"><summary>${latestDiagnosis() ? '查看最近诊断与方向建议' : '做一次可跳过的入门诊断'}</summary>${latestDiagnosis()?.result ? diagnosisResultHTML(latestDiagnosis().result, latestDiagnosis().status) : '<p>6 道情境题，帮助找到练习起点。</p>'}<button class="text-button" data-diagnosis-start="true">重新开始 6 题诊断</button></details>
    ${state.topic !== 'all' ? stageHintHTML(stageProgress(state.records, state.topic)) : ''}
    <div class="filters"><div class="topic-filters" role="group" aria-label="训练方向">${Object.entries({ all: '全部训练', ...TOPICS }).map(([id, name]) => `<button data-topic="${id}" aria-pressed="${id === state.topic}">${name}</button>`).join('')}</div><label class="mode-select"><span>题型</span><select id="mode-select" aria-label="题型"><option value="base" ${state.mode === 'base' ? 'selected' : ''}>基础题 · ${topicBase} 道</option><option value="variant" ${state.mode === 'variant' ? 'selected' : ''}>变式题 · ${topicVariant} 道</option><option value="all" ${state.mode === 'all' ? 'selected' : ''}>全部 · ${topicList.length} 道</option></select></label></div>
    <div class="practice-grid"><div><article class="table-card"><div class="scenario-heading"><div class="meta-line"><span class="tag ${q.variant ? 'variant' : ''}">${q.variant ? '变式训练' : '基础训练'}</span><span>${TOPICS[q.topic]}</span><span>·</span><span>${String(index + 1).padStart(2, '0')} / ${String(list.length).padStart(2, '0')}</span></div><h2>${q.title}</h2><p>${q.prompt}</p></div>${renderTable(q)}<div class="table-facts"><div><span>你的位置</span><strong>${q.hero}<small>${POSITION_NAMES[q.hero]}</small></strong></div><div><span>跟注需补</span><strong>${fmt(q.toCall)}<small>BB</small></strong></div><div><span>你的剩余筹码</span><strong>${fmt(q.stack)}<small>BB</small></strong></div></div><div class="history-line"><strong>行动轨迹</strong>${q.history.length ? q.history.map(escape).join('<span class="arrow">→</span>') : '盲注已放入底池，轮到你第一个行动。'}</div><details class="assumptions"><summary>题设与训练假设</summary><p>${q.assumption}<br>${q.change}</p></details></article>
    <nav class="question-pager" aria-label="题目导航"><button class="pager-arrow" data-offset="-1" ${index === 0 ? 'disabled' : ''}>← 上一题</button><div class="question-dots">${list.map((item, i) => `<button data-question="${item.id}" class="${i === index ? 'current' : ''} ${seen.has(item.id) ? 'done' : ''}" ${i === index ? 'aria-current="step"' : ''} aria-label="第 ${i + 1} 题：${item.title}${seen.has(item.id) ? '，已练习' : ''}">${i + 1}</button>`).join('')}</div><button class="pager-arrow" data-offset="1" ${index === list.length - 1 ? 'disabled' : ''}>下一题 →</button></nav></div>
    <aside class="decision-card" aria-label="作答与反馈">${d.record ? feedbackHTML(d.record) : formHTML(q, d)}</aside></div>`;
}

function badges(r) {
  const f = r.feedback;
  return `${!f.objectivelyCorrect ? '<span class="badge error">客观错误</span> ' : '<span class="badge">客观通过</span> '}<span class="badge ${f.strategyStatus === 'aligned' ? '' : 'warn'}">${{ aligned: '符合参考', different: '策略待讨论', uncertain: '信息不足' }[f.strategyStatus]}</span>${r.decision.confidence <= 2 ? ' <span class="badge warn">低信心</span>' : ''}`;
}
function reasonHTML(decision) {
  if (!decision) return '';
  const tags = Array.isArray(decision.reasonTags) ? decision.reasonTags : [];
  const text = String(decision.reason || '').trim();
  if (!tags.length && !text) return '<blockquote class="feedback-reason">未填写</blockquote>';
  return `${tags.length ? `<p class="reason-tag-line">判断依据：${tags.map(tag => `<span class="reason-chip">${escape(tag)}</span>`).join(' ')}</p>` : '<p class="reason-tag-line">判断依据：旧记录未使用标签</p>'}${text ? `<blockquote class="feedback-reason">${escape(text)}</blockquote>` : ''}`;
}

function emptyState(title, description) { return `<div class="empty"><div class="empty-icon" aria-hidden="true">♧</div><h2>${title}</h2><p>${description}</p><button class="button primary" data-view="practice">去练习室 →</button></div>`; }
function exportButtons() { return '<div class="export-buttons"><button class="button secondary" data-export="json">↓ 导出 JSON</button><button class="button primary" data-export="md">↓ 导出 Markdown</button></div>'; }
function renderReview() {
  const pending = [...latestByQuestion(state.records).values()].filter(r => r.feedback.needsReview).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const list = pending.filter(r => state.reviewFilter === 'all' || (state.reviewFilter === 'objective' && !r.feedback.objectivelyCorrect) || (state.reviewFilter === 'strategy' && r.feedback.strategyStatus === 'different') || (state.reviewFilter === 'uncertain' && r.feedback.strategyStatus === 'uncertain') || (state.reviewFilter === 'confidence' && r.decision.confidence <= 2) || (state.reviewFilter === 'rules' && r.validationEvents.length));
  $('#review-view').innerHTML = `<div class="view-header"><div><div class="eyebrow">REFLECT & REPEAT</div><h1>把卡住的地方，再想一遍。</h1><p>${pending.length} 题待回顾 · 以每题最新记录为准，复训通过后自动更新。</p></div></div><div class="review-filters" role="group" aria-label="回顾类型">${Object.entries({ all: '全部待回顾', objective: '客观错误', strategy: '策略待讨论', uncertain: '信息不足', confidence: '低信心', rules: '规则校验' }).map(([key, name]) => `<button data-review-filter="${key}" aria-pressed="${state.reviewFilter === key}">${name}</button>`).join('')}</div>${list.length ? `<div class="review-grid">${list.map(r => { const q = r.questionSnapshot; return `<article class="review-card"><div class="meta-line"><span>${TOPICS[r.topic]} · ${r.variant ? '变式' : '基础'}</span><span>${q.id}</span></div><h2>${escape(q.title)}</h2><div>${badges(r)}</div><p>上次选择：${describeDecision(r.decision)} · 信心 ${r.decision.confidence} / 5</p>${reasonHTML(r.decision)}<p>回顾原因：${r.feedback.reviewReasons.map(escape).join('、')}</p><div class="export-buttons"><button class="button primary" data-retry="${q.id}">重练本题</button><button class="button secondary" data-jump="${q.pairId}">练对应${q.variant ? '基础题' : '变式'}</button></div></article>`; }).join('')}</div>` : emptyState(pending.length ? '这个分类暂时没有待回顾题' : state.records.length ? '暂时没有待回顾题' : '回顾，从第一次思考开始', pending.length ? '可切换分类，或继续新练习。' : '客观错误、策略差异、信息不足与低信心都会在这里留下入口。')}`;
}

function renderHistory() {
  const list = [...state.records].reverse().filter(r => (state.historyTopic === 'all' || r.topic === state.historyTopic) && (state.historyResult === 'all' || (state.historyResult === 'error' && !r.feedback.objectivelyCorrect) || (state.historyResult === 'uncertain' && r.feedback.strategyStatus === 'uncertain')));
  $('#history-view').innerHTML = `<div class="view-header"><div><div class="eyebrow">YOUR THINKING JOURNAL</div><h1>记录决定，也记录为什么。</h1><p>共 ${state.records.length} 次作答 · 导出包含全部记录，可手动交给 Game Theory Coach。</p></div>${exportButtons()}</div><div class="history-toolbar"><div><select id="history-topic" aria-label="记录训练方向">${Object.entries({ all: '全部训练方向', ...TOPICS }).map(([id, name]) => `<option value="${id}" ${id === state.historyTopic ? 'selected' : ''}>${name}</option>`).join('')}</select> <select id="history-result" aria-label="记录结果"><option value="all" ${state.historyResult === 'all' ? 'selected' : ''}>全部结果</option><option value="error" ${state.historyResult === 'error' ? 'selected' : ''}>客观错误</option><option value="uncertain" ${state.historyResult === 'uncertain' ? 'selected' : ''}>信息不足</option></select></div><span>显示 ${list.length} 条 · 点击展开详情</span></div>${list.length ? `<div class="history-list">${list.map(r => `<details class="history-record"><summary><div class="record-title"><strong>${escape(r.questionSnapshot.title)}</strong><small>${date(r.createdAt)} · ${r.questionId}${state.unsaved.has(r.id) ? ' · 未持久化' : ''}</small></div><div class="record-decision">${describeDecision(r.decision)}<small>信心 ${r.decision.confidence} / 5 · ${Math.round(r.durationMs / 1000)} 秒</small></div><div class="record-badges">${badges(r)}</div></summary><div class="record-body"><p>${escape(r.questionSnapshot.prompt)}</p><strong>判断依据</strong>${reasonHTML(r.decision)}${recordLearningHTML(r)}${r.feedback.checks.map(c => `<p>${c.pass ? '✓' : '×'} ${escape(c.label)}：回答 ${escape(c.received)} / 参考 ${escape(c.expected)}</p>`).join('')}<p>${escape(r.feedback.strategyExplanation)}</p><p>规则拦截：${r.validationEvents.length} 次。${r.validationEvents.map(e => escape(e.message)).join('；')}</p><button class="button secondary" data-retry="${r.questionId}">再练这道题</button></div></details>`).join('')}</div>` : emptyState(state.records.length ? '没有匹配的记录' : '你的第一条训练记录，等你开始。', '每次完整提交都会保存局面、行动、理由、信心与反馈。')}`;
}

function renderStats() {
  const s = summarize(state.records);
  $('#stats-view').innerHTML = `<div class="view-header"><div><div class="eyebrow">SMALL STEPS, VISIBLE PROGRESS</div><h1>看见自己的决策习惯。</h1><p>统计只描述这份固定题库中的练习，帮助找到下一步方向。</p></div>${exportButtons()}</div><div class="summary-strip"><div class="stat-tile"><span>累计作答</span><strong>${s.attempts}</strong><small>覆盖 ${s.uniqueQuestions} / ${QUESTIONS.length} 道题</small></div><div class="stat-tile"><span>客观检查通过率</span><strong>${pct(s.objectiveAccuracy)}</strong><small>${s.objectiveCorrect} / ${s.objectiveTotal} 次全部通过</small></div><div class="stat-tile"><span>待回顾题目</span><strong>${s.reviewCount}</strong><small>按每题最新记录计算</small></div><div class="stat-tile"><span>平均信心</span><strong>${s.averageConfidence == null ? '—' : s.averageConfidence.toFixed(1)}</strong><small>5 级量表 · 自我报告</small></div></div><div class="charts-grid"><section class="panel"><h2>各训练方向，分别看进步</h2><p class="panel-subtitle">客观检查全部通过的作答次数 / 该方向总作答次数。阶段提示另按每道不同题的最新结果：至少 5 题且通过率 ≥60%，或覆盖满 min(8, 该方向题量) 题。</p>${Object.entries(TOPICS).map(([id, name]) => { const t = summarize(state.records.filter(r => r.topic === id)); return `<div class="topic-row"><header><span>${name}</span><small>${t.objectiveCorrect} / ${t.attempts} · ${pct(t.objectiveAccuracy)}</small></header><div class="bar" role="img" aria-label="${name}客观通过率 ${pct(t.objectiveAccuracy)}"><span style="width:${(t.objectiveAccuracy || 0) * 100}%"></span></div><footer>已练习 ${t.uniqueQuestions} / ${QUESTIONS.filter(q => q.topic === id).length} 题</footer>${stageHintHTML(stageProgress(state.records, id))}</div>`; }).join('')}</section><section class="panel"><h2>信心与判断，是否一致？</h2><p class="panel-subtitle">每个信心等级的客观通过率；样本少时不作能力推断。</p><div class="calibration">${[1, 2, 3, 4, 5].map(n => { const t = summarize(state.records.filter(r => r.decision.confidence === n)); return `<div class="calibration-row"><span>信心 ${n} 级</span><div class="bar"><span style="width:${(t.objectiveAccuracy || 0) * 100}%"></span></div><span>${t.objectiveCorrect} / ${t.attempts}</span></div>`; }).join('')}</div><div class="insight">高信心（4–5 级）客观错误 <strong>${s.highConfidenceErrors}</strong> 次。${s.highConfidenceErrors ? '可以从这些记录开始，检查是否忽略了价格、行动顺序或题设。' : '持续记录，逐渐观察你的信心如何对应实际判断。'}</div></section></div><div class="stats-explainer">策略参考一致 ${s.strategyAligned} / ${s.strategyJudged} 次；信息不足 ${s.uncertain} 次单列。已提交记录中共触发 ${s.ruleInterceptions} 次规则校验。诊断题与普通练习一起计入统计；跳过未作答题不计数。策略偏离不混入客观错误，理由、自释与标签不评分，不以输赢评价决策。</div>`;
}

function renderStatus() {
  const pending = [...latestByQuestion(state.records).values()].filter(r => r.feedback.needsReview).length;
  $('#review-count').textContent = pending;
  $('#storage-status').innerHTML = `<i></i>${state.loading ? '正在连接本地数据库' : state.unsaved.size ? `${state.unsaved.size} 条记录尚未持久化` : state.db ? '本地自动保存已就绪' : '临时模式 · 请及时导出'}`;
  $('#notice').innerHTML = `${isTest ? '<div class="notice-box test-banner">隔离测试环境：此页不会写入你的正式训练数据库。</div>' : ''}${state.error ? `<div class="notice-box">${escape(state.error)} ${state.unsaved.size ? `本页有 ${state.unsaved.size} 条记录尚未持久化，关闭或刷新会丢失，请先导出。` : '请先导出本页记录，再尝试刷新。'}<button class="button secondary" id="retry-storage">重试本地保存</button><button class="button secondary" data-export="json">导出 JSON</button></div>` : ''}`;
}
function renderDataViews() { renderReview(); renderHistory(); renderStats(); renderStatus(); }
function mountPlayView() {
  if (!playView) {
    playView = mountPlay($('#play-view'), {
      escape, fmt,
      onFinish: record => { if (state.db) savePlayHand(state.db, record).catch(error => { toast(`对局记录保存失败：${error.message}`); }); },
    });
  }
}

function showView(view, focus = false) {
  if (!viewNames[view]) view = 'practice';
  captureDraft();
  state.view = view;
  if (view === 'rules' && !rulesView) rulesView = mountRules($('#rules-view'), { card, renderTable, escape, storageKey: `${databaseName}:rules-progress` });
  if (view === 'play') mountPlayView();
  if (view === 'multi' && !multiView) multiView = mountMulti($('#multi-view'), { onFinish: record => {
    if (!state.db) return Promise.reject(new Error('本地数据库不可用'));
    return savePlayHand(state.db, record);
  } });
  if (view === 'hands') void renderPlayHistory($('#hands-view'), () => {
    if (!state.db) throw new Error('本地数据库尚未就绪或不可用');
    return readPlayHands(state.db);
  });
  for (const key of Object.keys(viewNames)) $(`#${key}-view`).hidden = key !== view;
  for (const btn of document.querySelectorAll('.main-nav button')) {
    if (btn.dataset.view === view) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
  }
  $('#view-label').textContent = viewNames[view];
  if (location.hash !== `#${view}`) history.replaceState(null, '', `#${view}`);
  if (focus) { $('#main').focus({ preventScroll: true }); window.scrollTo({ top: 0, behavior: 'instant' }); }
}
function changeQuestion(id, retry = false) {
  if (state.saving || !QUESTION_MAP.has(id)) return;
  captureDraft();
  if (retry) state.drafts.delete(id);
  state.currentId = id;
  renderPractice();
}
async function jumpQuestion(id) {
  const q = QUESTION_MAP.get(id);
  if (!q || state.saving) return;
  if (state.onboarding) await skipDiagnosis();
  captureDraft();
  state.topic = 'all'; state.mode = q.variant ? 'variant' : 'base';
  changeQuestion(id, true);
  showView('practice', true);
}
function toast(message) {
  $('#toast').textContent = message; $('#toast').hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { $('#toast').hidden = true; }, 4500);
}

function rememberOnboarding() {
  try { localStorage.setItem(`${databaseName}:onboarding-dismissed`, '1'); } catch { /* A preference must never block practice. */ }
}

function beginDiagnosis() {
  if (state.loading || state.saving) return;
  captureDraft();
  state.onboarding = { phase: 'active', runId: uuid(), index: 0 };
  state.currentId = DIAGNOSTIC_ITEMS[0].questionId;
  state.drafts.delete(state.currentId);
  renderPractice(); showView('practice', true);
}

function nextDiagnostic() {
  const o = state.onboarding;
  if (state.saving || o?.phase !== 'active' || !draft().record) return;
  if (o.index + 1 === DIAGNOSTIC_ITEMS.length) o.phase = 'result';
  else {
    o.index++;
    state.currentId = DIAGNOSTIC_ITEMS[o.index].questionId;
    state.drafts.delete(state.currentId);
  }
  renderPractice(); $('#main').focus({ preventScroll: true });
}

async function skipDiagnosis() {
  if (state.saving) return;
  const o = state.onboarding;
  const last = o?.runId ? state.records.findLast(r => r.diagnosis?.runId === o.runId) : null;
  if (last && last.diagnosis.status === 'in-progress') {
    state.saving = true;
    await persistRecord({ ...last, diagnosis: { ...last.diagnosis, status: 'skipped', finishedAt: new Date().toISOString(), result: diagnosisSummary(state.records, o.runId) } });
    state.saving = false;
  }
  rememberOnboarding();
  state.onboarding = null;
  state.topic = 'all'; state.mode = currentQuestion().variant ? 'variant' : 'base';
  if (o?.phase === 'active' || o?.phase === 'result') state.drafts.delete(state.currentId);
  renderPractice(); renderDataViews();
}

async function enterTopic(topic) {
  if (state.loading || state.saving || !TOPICS[topic]) return;
  if (state.onboarding) await skipDiagnosis();
  captureDraft();
  const id = topicEntry(state.records, topic, latestDiagnosis()?.result?.mistakes);
  state.topic = topic; state.mode = QUESTION_MAP.get(id).variant ? 'variant' : 'base';
  changeQuestion(id, true); showView('practice', true);
}

async function persistRecord(record) {
  const r = { ...record, persistence: 'indexeddb' };
  try {
    if (!state.db) throw new Error('本地数据库暂不可用。');
    await saveAttempt(state.db, r);
    state.unsaved.delete(r.id);
    if (!state.unsaved.size) state.error = '';
  } catch (error) {
    r.persistence = 'memory'; state.unsaved.add(r.id); state.error = `本地保存未完成：${error.message || '浏览器拒绝写入'}。`;
  }
  const index = state.records.findIndex(existing => existing.id === r.id);
  if (index < 0) state.records.push(r); else state.records[index] = r;
  state.records.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const d of state.drafts.values()) if (d.record?.id === r.id) d.record = r;
  return r;
}

function captureReflection() {
  const form = $('#attribution-form');
  if (!form) return;
  state.reflectionDrafts.set(form.dataset.recordId, {
    selfNote: form.querySelector('[name=selfNote]').value,
    tags: [...form.querySelectorAll('[name=attributionTag]:checked')].map(input => input.value),
  });
  const status = form.querySelector('[role=status]');
  if (status) status.textContent = '当前归因尚未保存。';
}

async function submitAttribution(event) {
  event.preventDefault();
  if (state.saving) return;
  captureReflection();
  const id = event.target.dataset.recordId;
  const r = state.records.find(record => record.id === id), a = state.reflectionDrafts.get(id);
  if (!r || !a) return;
  state.saving = true;
  for (const control of event.target.querySelectorAll('input, textarea, button')) control.disabled = true;
  await persistRecord({ ...r, attribution: normalizeAttribution(a.selfNote, a.tags) });
  state.reflectionDrafts.delete(id); state.revealed.add(id); state.saving = false;
  renderPractice(); renderDataViews();
}

async function submitDecision(event) {
  event.preventDefault();
  if (state.saving || state.loading || draft().record) return;
  captureDraft();
  const q = currentQuestion(), d = draft();
  const decision = { action: d.action, amount: ['bet', 'raise'].includes(d.action) ? Number(d.amount) : null, objectiveAnswer: d.objectiveAnswer, reason: d.reason.trim(), reasonTags: d.reasonTags || [], confidence: Number(d.confidence) };
  // Preserve blank amount for validation; Number('') would otherwise silently become zero.
  if (['bet', 'raise'].includes(d.action) && String(d.amount).trim() === '') decision.amount = '';
  const validation = validateDecision(q, decision, { reasonTags: true });
  if (!validation.valid) {
    if (validation.kind === 'legality') d.validationEvents.push({ at: new Date().toISOString(), message: validation.message, action: d.action, amount: d.amount });
    const error = $('#form-error'); error.textContent = validation.message; error.hidden = false;
    error.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return;
  }
  state.saving = true;
  const submit = $('#decision-form [type=submit]'); submit.disabled = true; submit.textContent = '正在保存…';
  const r = { id: uuid(), schemaVersion: 1, appVersion: APP_VERSION, bankVersion: BANK_VERSION, sessionId: state.sessionId, createdAt: new Date().toISOString(), questionId: q.id, familyId: q.family, topic: q.topic, variant: q.variant, questionSnapshot: structuredClone(q), decision, feedback: evaluate(q, decision, d.validationEvents, { reasonTags: true }), validationEvents: structuredClone(d.validationEvents), durationMs: Math.max(0, Date.now() - d.startedAt), persistence: 'indexeddb' };
  const o = state.onboarding;
  if (o?.phase === 'active') {
    const completed = o.index + 1 === DIAGNOSTIC_ITEMS.length;
    r.diagnosis = { runId: o.runId, index: o.index + 1, total: DIAGNOSTIC_ITEMS.length,
      category: DIAGNOSTIC_ITEMS[o.index].category, status: completed ? 'completed' : 'in-progress',
      mistakenTopic: r.feedback.objectivelyCorrect ? null : q.topic,
      ...(completed ? { finishedAt: r.createdAt } : {}) };
    r.diagnosis.result = diagnosisSummary([...state.records, r], o.runId);
    if (completed) rememberOnboarding();
  }
  const progress = stageProgress([...state.records, r], q.topic);
  if (progress.eligible) r.stageHint = { ...progress, checkedAt: r.createdAt };
  d.record = await persistRecord(r); state.saving = false;
  renderPractice(); renderDataViews();
  $('#feedback')?.focus({ preventScroll: true });
}

async function retryStorage() {
  if (state.saving) return;
  state.saving = true;
  const btn = $('#retry-storage'); if (btn) { btn.disabled = true; btn.textContent = '正在重试…'; }
  try {
    if (state.db) state.db.close();
    state.db = await openDatabase(databaseName);
    for (const r of state.records.filter(r => state.unsaved.has(r.id))) {
      await saveAttempt(state.db, { ...r, persistence: 'indexeddb' });
      r.persistence = 'indexeddb'; state.unsaved.delete(r.id);
    }
    state.error = '';
    await refreshRecords();
    toast('本地记录已保存。');
  } catch (error) { state.error = `本地保存仍未完成：${error.message}。`; }
  finally { state.saving = false; renderPractice(); renderDataViews(); }
}

async function refreshRecords() {
  if (!state.db) return;
  try {
    const saved = await readAttempts(state.db), map = new Map(saved.map(r => [r.id, r]));
    for (const r of state.records) if (state.unsaved.has(r.id)) map.set(r.id, r);
    state.records = [...map.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const d of state.drafts.values()) if (d.record && map.has(d.record.id)) d.record = map.get(d.record.id);
    renderDataViews();
  } catch (error) { state.error = `无法读取本地记录：${error.message}。`; renderStatus(); }
}

document.addEventListener('submit', event => {
  if (event.target.id === 'decision-form') return submitDecision(event);
  if (event.target.id === 'attribution-form') return submitAttribution(event);
});
document.addEventListener('input', event => {
  if (event.target.closest('#decision-form')) captureDraft();
  if (event.target.closest('#attribution-form')) captureReflection();
});
document.addEventListener('change', event => {
  if (event.target.closest('#decision-form')) captureDraft();
  if (event.target.closest('#attribution-form')) captureReflection();
  if (event.target.id === 'mode-select') { if (state.saving) return; captureDraft(); state.mode = event.target.value; state.currentId = questions()[0].id; renderPractice(); }
  if (event.target.id === 'history-topic') { state.historyTopic = event.target.value; renderHistory(); }
  if (event.target.id === 'history-result') { state.historyResult = event.target.value; renderHistory(); }
});
document.addEventListener('click', async event => {
  const button = event.target.closest('button'); if (!button || button.disabled) return;
  if (button.dataset.view) { showView(button.dataset.view, true); return; }
  if (button.dataset.export) {
    const result = downloadReport(state.records, button.dataset.export, state.unsaved.size || !state.db ? 'mixed-or-memory' : 'indexeddb');
    toast(`已发起导出 ${state.records.length} 条记录：${result.filename}`); return;
  }
  if (button.id === 'retry-storage') { retryStorage(); return; }
  if (button.dataset.reviewFilter) { state.reviewFilter = button.dataset.reviewFilter; renderReview(); return; }
  if (state.saving) return;
  if (button.dataset.diagnosisStart) { beginDiagnosis(); return; }
  if (button.dataset.diagnosisSkip) { await skipDiagnosis(); return; }
  if (button.dataset.diagnosisNext) { nextDiagnostic(); return; }
  if (button.dataset.enterTopic) { await enterTopic(button.dataset.enterTopic); return; }
  if (button.dataset.skipAttribution) { state.revealed.add(button.dataset.skipAttribution); renderPractice(); return; }
  if (button.dataset.topic) { captureDraft(); state.topic = button.dataset.topic; state.currentId = questions()[0].id; renderPractice(); }
  if (button.dataset.action) {
    captureDraft(); draft().action = button.dataset.action;
    for (const b of document.querySelectorAll('[data-action]')) b.setAttribute('aria-pressed', b.dataset.action === draft().action);
    $('#raise-field').hidden = !['bet', 'raise'].includes(draft().action);
    $('#form-error').hidden = true;
  }
  if (button.dataset.question) changeQuestion(button.dataset.question);
  if (button.dataset.offset) { const list = questions(), index = list.findIndex(q => q.id === state.currentId) + Number(button.dataset.offset); if (list[index]) changeQuestion(list[index].id); }
  if (button.dataset.retry) await jumpQuestion(button.dataset.retry);
  if (button.dataset.jump) await jumpQuestion(button.dataset.jump);
  if (button.dataset.next) { const list = questions(), index = list.findIndex(q => q.id === state.currentId); if (list[index + 1]) changeQuestion(list[index + 1].id); else { showView('history', true); toast('这一组已走到最后，可在记录中复盘，或切换变式继续训练。'); } }
  if (button.id === 'help-button') $('#help-dialog').showModal();
  if (button.id === 'close-help') $('#help-dialog').close();
});
// Dialog close does not bubble; capture covers the close button, Escape and close().
document.addEventListener('close', event => {
  if (event.target.id === 'help-dialog') $('#help-button').focus();
}, true);
window.addEventListener('hashchange', () => showView(location.hash.slice(1)));
window.addEventListener('focus', () => { if (!state.loading && !state.saving) refreshRecords(); });

async function boot() {
  renderPractice(); renderDataViews(); showView(location.hash.slice(1));
  if (location.protocol === 'file:') state.error = '请通过 python3 server.py 启动，并使用 http://127.0.0.1:8765 访问。';
  else try { state.db = await openDatabase(databaseName); state.records = await readAttempts(state.db); }
  catch (error) { state.error = `数据库不可用：${error.message}。本次训练将进入临时模式。`; }
  let dismissed = state.records.some(r => ['completed', 'skipped'].includes(r.diagnosis?.status));
  try { dismissed ||= localStorage.getItem(`${databaseName}:onboarding-dismissed`) === '1'; } catch { /* Optional preference. */ }
  if (!dismissed) state.onboarding = { phase: 'intro' };
  else if (latestDiagnosis()?.result) {
    const result = latestDiagnosis().result, topic = result.recommendedTopics[0];
    state.currentId = topicEntry(state.records, topic, result.mistakes);
    state.topic = topic; state.mode = currentQuestion().variant ? 'variant' : 'base';
  }
  state.loading = false; renderPractice(); renderDataViews();
  document.documentElement.dataset.ready = 'true';
}
boot().catch(error => { $('#practice-view').innerHTML = `<div class="fatal">练习室初始化失败：${escape(error.message)}。请查看 README，并通过本地服务重新打开。</div>`; });
