import { ACTION_NAMES, availableActions, fmt } from './engine.js';
import { TOPICS } from './questions.js';
import { CHAPTERS, STREETS, STREET_BOARD, actionOrder, positionTable, ACTION_SCENARIOS, inspectAction, HAND_RANKINGS, SEVEN_EXAMPLE, EQUITY_BOUNDARIES, STARTING_HANDS, STARTING_SCOPE, STARTING_LIMIT, EQUITY_DEMOS, PEOPLE_EQUITIES, PEOPLE_READING, PEOPLE_EQUITY_NOTE, EQUITY_SOURCE, QUIZZES, createRulesProgress } from './rules.js';

// The existing app supplies its real card/table renderers. All events stay local
// to this view; only the existing data-enter-topic button enters training.
export function mountRules(root, { card, renderTable, escape, storageKey, getStorage }) {
  const progress = createRulesProgress({ key: storageKey, getStorage });
  const state = { chapter: 0, positionStage: 'preflop', positionStep: 0, smallBlindFolded: false, street: 0, scenario: 0, action: '', amount: ACTION_SCENARIOS[0].situation.minRaiseTo, hand: 0, showBest: false, demo: 0, demoStreet: 0, people: 0, selections: {}, quizMessage: '' };
  for (const { id } of CHAPTERS) state.selections[id] = Object.fromEntries(Object.entries(progress.progress.chapters[id]?.answers || {}).map(([qid, result]) => [qid, result.answer]));
  const button = (key, value, label, selected = false) => `<button type="button" class="button secondary" data-rules-${key}="${value}" data-rules-focus="${key}-${value}" aria-pressed="${selected}">${label}</button>`;
  const cards = codes => codes.map(code => card(code)).join('');
  const publicCards = (board, count) => `<div class="rules-cards rules-board" role="group" aria-label="公共牌，共 ${count} 张">${Array.from({ length: 5 }, (_, i) => card(board[i], i >= count)).join('')}</div>`;
  const meter = (equity, label) => `<meter class="rules-meter" min="0" max="100" value="${parseFloat(equity)}" aria-label="${escape(label)}" aria-valuetext="${equity}">${equity}</meter>`;
  const foldedSeats = () => state.positionStage === 'flop' && state.smallBlindFolded ? ['SB'] : [];

  function positionsHTML() {
    const folded = foldedSeats(), order = actionOrder(state.positionStage, folded), active = order[state.positionStep];
    return `<p>六座位顺序：<strong>UTG 枪口 → HJ → CO → BTN 按钮 → SB 小盲 → BB 大盲</strong>。</p>
      <p>SB 强制 0.5 大盲、BB 强制 1 大盲（先贴钱，后说话）。翻牌前 UTG 先行动，BB 最后；翻牌后从按钮位左侧仍在局中的玩家先行动。</p>
      <div class="rules-controls" role="group" aria-label="对比翻前与翻后行动顺序">${button('position-stage', 'preflop', '翻牌前', state.positionStage === 'preflop')}${button('position-stage', 'flop', '翻牌后', state.positionStage === 'flop')}</div>
      ${state.positionStage === 'flop' ? `<label class="choice-label rules-fold"><input type="checkbox" data-rules-fold data-rules-focus="fold" ${state.smallBlindFolded ? 'checked' : ''}>假设 SB 已弃牌，观察谁先行动</label>` : ''}
      <div class="rules-table">${renderTable(positionTable(state.positionStage, active, folded), active)}</div>
      <ol class="rules-order" aria-label="当前行动顺序">${order.map((position, i) => `<li ${i === state.positionStep ? 'aria-current="step"' : ''}>${i + 1}. ${position}${i === state.positionStep ? ' · 当前' : ''}</li>`).join('')}</ol>
      <p class="rules-status" role="status">${state.positionStage === 'preflop' ? '翻牌前' : '翻牌后'}：第 ${state.positionStep + 1} / ${order.length} 位，当前行动 ${active}。${folded.length ? 'SB 已弃牌，从 BB 开始。' : ''}</p>
      <div class="rules-controls"><button class="button primary" data-rules-position-next data-rules-focus="position-next" ${state.positionStep === order.length - 1 ? 'disabled' : ''}>一步一步走 →</button><button class="button secondary" data-rules-position-reset data-rules-focus="position-reset">重新开始</button></div>
      <p class="rules-note">这里演示每轮的起始行动顺序；若有人加注，仍需补筹码的玩家还要继续回应。</p>`;
  }

  function streetsHTML() {
    const street = STREETS[state.street];
    return `<p>翻牌前 0 张 → 翻牌 3 张 → 转牌 4 张 → 河牌 5 张。翻牌一次发三张，转牌与河牌各发一张。</p>
      <ol class="rules-order" aria-label="四轮下注">${STREETS.map((item, i) => `<li ${i === state.street ? 'aria-current="step"' : ''}>${item.name} · ${item.count} 张</li>`).join('')}</ol>
      <div class="rules-felt">${publicCards(STREET_BOARD, street.count)}</div>
      <p class="rules-status" role="status">当前是第 ${state.street + 1} / 4 轮：${street.name}；共 ${street.count} 张公共牌。</p>
      <div class="rules-controls"><button class="button primary" data-rules-street-next data-rules-focus="street-next" ${state.street === 3 ? 'disabled' : ''}>${state.street === 0 ? '进入翻牌 · 发三张' : state.street === 3 ? '五张公共牌已发齐' : '发下一张 →'}</button><button class="button secondary" data-rules-street-reset data-rules-focus="street-reset">重新发牌</button></div>`;
  }

  function actionResultHTML() {
    if (!state.action) return '点击任一行动，查看合法性与原因。';
    const q = ACTION_SCENARIOS[state.scenario].situation;
    const { validation } = inspectAction(q, state.action, state.amount);
    const reasons = { fold: '弃牌退出此手；规则允许不代表教学建议。', check: '当前无需补筹码，可以过牌。', call: `补入 ${fmt(Math.min(q.toCall, q.stack))} BB，回应当前下注。`, bet: `本轮总投入 ${escape(state.amount)} BB，通过当前局面的金额校验。`, raise: `本轮加注到 ${escape(state.amount)} BB，通过当前局面的金额校验。` };
    return `<strong class="${validation.valid ? 'passed' : 'failed'}">${ACTION_NAMES[state.action]}：${validation.valid ? '合法' : '不合法'}</strong><p>${escape(validation.message)}${validation.valid ? `。${reasons[state.action]}` : ''}</p>`;
  }

  function actionsHTML() {
    const scenario = ACTION_SCENARIOS[state.scenario], q = scenario.situation, legal = availableActions(q);
    return `<p>弃牌：退出此手。过牌：仅当无需补筹码。跟注：仅当需要补筹码。下注：仅当本轮无人下注，且允许下注、仍有筹码。加注：已有下注、允许加注且筹码足够，并满足金额限制。</p>
      <p>完整加注不能低于最小加注额；不足最小额的全下由当前局面的筹码上限校验。金额表示<strong>本轮总投入，包含已投入筹码</strong>。</p>
      <div class="rules-controls" role="group" aria-label="选择行动局面">${ACTION_SCENARIOS.map((item, i) => button('scenario', i, item.title, i === state.scenario)).join('')}</div>
      <div class="rules-callout"><h3>${scenario.title}</h3><p>${scenario.description}</p><dl class="rules-facts"><div><dt>当前下注</dt><dd>${fmt(q.currentBet)} BB</dd></div><div><dt>你已投入</dt><dd>${fmt(q.heroCommitted)} BB</dd></div><div><dt>仍需跟注</dt><dd>${fmt(q.toCall)} BB</dd></div><div><dt>最低下注／加注到</dt><dd>${fmt(q.minRaiseTo)} BB</dd></div><div><dt>最多投入到</dt><dd>${fmt(q.maxRaiseTo)} BB</dd></div></dl></div>
      <label class="rules-amount-label" for="rules-amount">试填下注／加注总额（BB）</label><div class="input-unit rules-amount"><input type="number" inputmode="decimal" id="rules-amount" data-rules-focus="amount" step="0.5" value="${escape(state.amount)}" aria-describedby="rules-amount-help"><span>BB</span></div><p id="rules-amount-help" class="rules-note">可试填低于最小额或超出上限的金额，查看具体原因；练习室以 0.5 BB 为最小筹码单位。</p>
      <div class="rules-controls rules-actions" role="group" aria-label="五个行动均可点击查看判定">${Object.entries(ACTION_NAMES).map(([id, name]) => button('action', id, `${name}<small>${legal[id] ? '当前可选，金额另行校验' : '当前受限，点击看原因'}</small>`, state.action === id)).join('')}</div>
      <div id="rules-action-result" class="rules-callout" role="status" aria-live="polite">${actionResultHTML()}</div><p class="rules-note">本节只检查规则合法性；合法不等于最佳策略。</p>`;
  }

  function handsHTML() {
    const hand = HAND_RANKINGS[state.hand];
    const sevenCards = codes => codes.map(code => `<span class="rules-picked-card ${state.showBest && SEVEN_EXAMPLE.best.includes(code) ? 'is-best' : ''}">${card(code)}${state.showBest ? `<small>${SEVEN_EXAMPLE.best.includes(code) ? '✓ 入选' : '未入选'}</small>` : ''}</span>`).join('');
    return `<p>从大到小：${HAND_RANKINGS.map(item => item.name).join(' > ')}。</p>
      <ol class="rules-rankings" aria-label="十种牌型，按大小降序">${HAND_RANKINGS.map((item, i) => `<li>${button('hand', i, `<span>${i + 1}. ${item.name}</span>`, state.hand === i)}</li>`).join('')}</ol>
      <div class="rules-callout" role="status"><h3>第 ${state.hand + 1} 档 · ${hand.name}</h3><div class="rules-cards" role="group" aria-label="${hand.name}的五张示例牌">${cards(hand.cards)}</div><p>${hand.explanation}</p></div>
      <h3>7 选 5：只取最强五张</h3><p>从两张手牌与五张公共牌中选最强五张；可以使用零张、一张或两张手牌。</p>
      <div class="rules-seven"><div><h4>你的两张手牌</h4><div class="rules-cards" role="group" aria-label="七选五示例的手牌">${sevenCards(SEVEN_EXAMPLE.hole)}</div></div><div><h4>五张公共牌</h4><div class="rules-cards" role="group" aria-label="七选五示例的公共牌">${sevenCards(SEVEN_EXAMPLE.board)}</div></div></div>
      <button class="button primary" data-rules-best data-rules-focus="best" aria-pressed="${state.showBest}">${state.showBest ? '收起高亮' : '高亮最强五张'}</button><p class="rules-status" role="status">${state.showBest ? `${SEVEN_EXAMPLE.name}：${SEVEN_EXAMPLE.explanation}` : '先试着找出五张，再点击查看。'}</p>`;
  }

  function equityHTML() {
    const demo = EQUITY_DEMOS[state.demo], street = STREETS[state.demoStreet], equity = demo.equities[state.demoStreet], people = PEOPLE_EQUITIES[state.people];
    return `<ol class="rules-boundaries">${EQUITY_BOUNDARIES.map(text => `<li>${escape(text)}</li>`).join('')}</ol>
      <h3>5.1 · 起手牌强弱阶梯</h3><p>MEEPLE LAB 169 起手牌表 · 本任务书核定的 10 项节选<br><strong>${STARTING_SCOPE}</strong> · 胜率单位：%</p>
      <ol class="rules-ladder" aria-label="核定起手牌，按胜率降序">${STARTING_HANDS.map(([hand, value]) => `<li><strong>${hand}</strong><span class="bar" aria-hidden="true"><span style="width:${value}%"></span></span><span>${value}</span></li>`).join('')}</ol>
      <p class="rules-note">s 表示同花色，o 表示不同花色。阶梯按核定数字降序排列。</p><p class="rules-callout">${STARTING_LIMIT}</p>
      <h3>5.2 · 公共牌改变胜率</h3><div class="rules-controls" role="group" aria-label="选择胜率演示">${EQUITY_DEMOS.map((item, i) => button('demo', i, `${item.id} · ${item.title}`, state.demo === i)).join('')}</div>
      <div class="rules-matchup"><h4>演示 ${demo.id} · ${demo.matchup}</h4><div class="rules-versus"><div><p>第一视角</p><div class="rules-cards" role="group" aria-label="第一视角手牌">${cards(demo.hero)}</div></div><strong>vs</strong><div><p>对手</p><div class="rules-cards" role="group" aria-label="对手手牌">${cards(demo.villain)}</div></div></div>
      <div class="rules-felt">${publicCards(demo.board, street.count)}</div>
      <div class="rules-equity-status" role="status" aria-live="polite"><span>${street.name} · 第一视角胜率</span><strong data-rules-equity>${equity}</strong>${meter(equity, '当前第一视角胜率')}<p>${demo.readings[state.demoStreet]}</p></div>
      <div class="rules-controls"><button class="button primary" data-rules-demo-next data-rules-focus="demo-next" ${state.demoStreet === demo.equities.length - 1 ? 'disabled' : ''}>发下一张 →</button><button class="button secondary" data-rules-demo-reset data-rules-focus="demo-reset">回到翻牌前</button></div>
      <p class="rules-note">${demo.id === 'C' ? '演示 C 仅提供翻牌前数据。' : '翻牌一次发三张，随后每次发一张。'}</p></div>
      <h3>5.3 · 人数的影响（AA 为例）</h3><div class="rules-controls" role="group" aria-label="选择对手人数">${PEOPLE_EQUITIES.map((item, i) => button('people', i, `vs ${item.opponents} 家 · ${item.equity}`, state.people === i)).join('')}</div>
      <div class="rules-equity-status" role="status"><span>AA vs ${people.opponents} 家</span><strong>${people.equity}</strong>${meter(people.equity, `AA 对 ${people.opponents} 家的胜率`)}</div><p>${PEOPLE_READING}</p><p class="rules-note">${PEOPLE_EQUITY_NOTE}</p>
      <aside class="rules-source" aria-label="胜率数据来源与口径"><h3>数据来源与口径</h3><p>起手牌阶梯引用用户提供的 MEEPLE LAB 169 起手牌表；对战演示与人数影响使用 R1 任务书核定值（2026-11-28），保留原始精度与口径。</p><p>${EQUITY_SOURCE}</p></aside>`;
  }

  function quizHTML(chapter) {
    const saved = progress.progress.chapters[chapter.id], selected = state.selections[chapter.id];
    return `<section class="rules-quiz" aria-labelledby="rules-quiz-title"><h3 id="rules-quiz-title">本节小测 · ${QUIZZES[chapter.id].length} 题</h3><p>全部答对即标记本节完成，可反复作答。此处仅记录规则学习进度，不计入训练次数或报告。</p>
      <form id="rules-quiz" novalidate>${QUIZZES[chapter.id].map((q, i) => `<fieldset class="form-step"><legend>${i + 1}. ${q.prompt}</legend><div class="choice-list">${q.options.map((option, j) => `<label class="choice-label"><input type="radio" name="${q.id}" value="${escape(option)}" data-rules-quiz-option data-rules-focus="quiz-${q.id}-${j}" ${selected[q.id] === option ? 'checked' : ''}>${escape(option)}</label>`).join('')}</div>${saved?.answers[q.id] ? `<p class="rules-answer ${saved.answers[q.id].correct ? 'passed' : 'failed'}">上次提交：${saved.answers[q.id].correct ? '答对' : `答错；正确答案：${escape(q.answer)}`}。${escape(q.explanation)}</p>` : ''}</fieldset>`).join('')}
      <button class="button primary" type="submit" data-rules-focus="quiz-submit">检查并保存小测</button><p id="rules-quiz-result" role="status" aria-live="polite" tabindex="-1">${escape(state.quizMessage) || (saved ? `上次答对 ${saved.correct} / ${QUIZZES[chapter.id].length} 题${saved.completed ? '，本节已完成。' : '，可以重答。'}` : '尚未提交本节小测。')}</p></form>
      <p class="rules-note" role="status">${progress.persistent ? '学习进度保存在当前浏览器。' : '进度暂存于本页；本地保存不可用，关闭或刷新后可能丢失。'}</p></section>`;
  }

  function render(focusKey) {
    const chapter = CHAPTERS[state.chapter], completed = CHAPTERS.filter(c => progress.progress.chapters[c.id]?.completed).length;
    root.innerHTML = `<div class="view-header"><div><div class="eyebrow">LEARN THE RULES</div><h1>规则入门</h1><p>从认识牌桌开始，再去练习决策。已完成 ${completed} / 5 节。</p></div></div>
      <nav class="rules-chapters" aria-label="规则入门五节导航">${CHAPTERS.map((c, i) => `<button type="button" data-rules-chapter="${i}" data-rules-focus="chapter-${i}" ${i === state.chapter ? 'aria-current="step"' : ''}><span>${i + 1}. ${c.title}</span><small>${progress.progress.chapters[c.id]?.completed ? '✓ 已完成' : '待学习'}</small></button>`).join('')}</nav>
      <article class="rules-lesson panel" aria-labelledby="rules-chapter-title"><div class="eyebrow">${state.chapter === 4 ? '教学参考 · 核定数据演示' : '规则事实'}</div><h2 id="rules-chapter-title" tabindex="-1">第 ${state.chapter + 1} 节 · ${chapter.title}</h2>${[positionsHTML, streetsHTML, actionsHTML, handsHTML, equityHTML][state.chapter]()}${quizHTML(chapter)}
      <div class="rules-controls rules-lesson-footer"><button class="button secondary" data-rules-chapter="${state.chapter - 1}" data-rules-focus="previous" ${state.chapter === 0 ? 'disabled' : ''}>← 上一节</button><button class="button secondary" data-rules-chapter="${state.chapter + 1}" data-rules-focus="next" ${state.chapter === 4 ? 'disabled' : ''}>下一节 →</button><button class="button primary" data-enter-topic="${chapter.topic}">去练${TOPICS[chapter.topic]} ↗</button></div></article>`;
    if (focusKey) {
      const target = root.querySelector(`[data-rules-focus="${focusKey}"]`);
      (target && !target.disabled ? target : root.querySelector('#rules-chapter-title'))?.focus({ preventScroll: true });
    }
  }

  function onClick(event) {
    const target = event.target.closest('button');
    if (!target || target.disabled) return;
    const d = target.dataset, focus = d.rulesFocus;
    if (d.rulesChapter !== undefined) {
      const next = Number(d.rulesChapter);
      if (!Number.isInteger(next) || !CHAPTERS[next]) return;
      state.chapter = next; state.quizMessage = ''; render();
      const heading = root.querySelector('#rules-chapter-title');
      heading?.focus({ preventScroll: true }); heading?.scrollIntoView({ block: 'start' }); return;
    }
    if (d.rulesPositionStage !== undefined) { state.positionStage = d.rulesPositionStage; state.positionStep = 0; }
    else if (d.rulesPositionNext !== undefined) state.positionStep = Math.min(state.positionStep + 1, actionOrder(state.positionStage, foldedSeats()).length - 1);
    else if (d.rulesPositionReset !== undefined) state.positionStep = 0;
    else if (d.rulesStreetNext !== undefined) state.street = Math.min(3, state.street + 1);
    else if (d.rulesStreetReset !== undefined) state.street = 0;
    else if (d.rulesScenario !== undefined) { state.scenario = Number(d.rulesScenario); state.action = ''; state.amount = ACTION_SCENARIOS[state.scenario].situation.minRaiseTo; }
    else if (d.rulesAction !== undefined) state.action = d.rulesAction;
    else if (d.rulesHand !== undefined) state.hand = Number(d.rulesHand);
    else if (d.rulesBest !== undefined) state.showBest = !state.showBest;
    else if (d.rulesDemo !== undefined) { state.demo = Number(d.rulesDemo); state.demoStreet = 0; }
    else if (d.rulesDemoNext !== undefined) state.demoStreet = Math.min(state.demoStreet + 1, EQUITY_DEMOS[state.demo].equities.length - 1);
    else if (d.rulesDemoReset !== undefined) state.demoStreet = 0;
    else if (d.rulesPeople !== undefined) state.people = Number(d.rulesPeople);
    else return;
    render(focus);
  }

  function onChange(event) {
    const target = event.target;
    if (target.dataset.rulesFold !== undefined) { state.smallBlindFolded = target.checked; state.positionStep = 0; render('fold'); }
    if (target.dataset.rulesQuizOption !== undefined) state.selections[CHAPTERS[state.chapter].id][target.name] = target.value;
  }
  function onInput(event) {
    if (event.target.id !== 'rules-amount') return;
    state.amount = event.target.value;
    root.querySelector('#rules-action-result').innerHTML = actionResultHTML();
  }
  function onSubmit(event) {
    if (event.target.id !== 'rules-quiz') return;
    event.preventDefault();
    const chapter = CHAPTERS[state.chapter];
    for (const q of QUIZZES[chapter.id]) state.selections[chapter.id][q.id] = event.target.querySelector(`[name="${q.id}"]:checked`)?.value;
    try {
      const result = progress.submit(chapter.id, state.selections[chapter.id]);
      state.quizMessage = `答对 ${result.correct} / ${QUIZZES[chapter.id].length} 题${result.completed ? '，本节已完成。' : '，看看解析再试一次。'}`;
    } catch (error) { state.quizMessage = error.message; }
    render(); root.querySelector('#rules-quiz-result')?.focus({ preventScroll: true });
  }
  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  root.addEventListener('input', onInput);
  root.addEventListener('submit', onSubmit);
  render();
  return { render, get progress() { return progress.progress; } };
}
