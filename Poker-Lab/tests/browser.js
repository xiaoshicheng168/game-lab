import { engineTests, assert } from './engine-tests.js';
import { openDatabase, saveAttempt, readAttempts } from '../js/storage.js';
import { buildReport, reportMarkdown } from '../js/reports.js';

const results = [], name = `poker-lab-test-${crypto.randomUUID()}`;
const frame = document.querySelector('#app-frame');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, message, timeout = 8000) { const start = Date.now(); while (Date.now() - start < timeout) { if (fn()) return; await sleep(40); } throw new Error(message); }
async function test(label, fn) {
  const li = document.createElement('li');
  try { await fn(); li.textContent = `PASS · ${label}`; li.style.color = '#286640'; results.push({ label, pass: true }); }
  catch (error) { li.textContent = `FAIL · ${label}：${error.message}`; li.style.color = '#b0463e'; results.push({ label, pass: false, error: error.message }); }
  document.querySelector('#results').append(li);
}
const doc = () => frame.contentDocument;
const click = selector => { const el = doc().querySelector(selector); assert(el, `找不到 ${selector}`); assert(!el.disabled, `${selector} 不可用`); el.click(); };
function fill(selector, value) { const el = doc().querySelector(selector); assert(el, `找不到 ${selector}`); el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
async function showView(view) {
  click(`.main-nav [data-view="${view}"]`);
  await until(() => doc().querySelector(`#${view}-view`)?.hidden === false && doc().querySelector(`.main-nav [data-view="${view}"]`)?.getAttribute('aria-current') === 'page', `未进入 ${view} 视图`);
}
async function enterPractice() {
  await until(() => doc()?.documentElement.dataset.ready === 'true', '应用尚未就绪');
  await showView('practice');
  // Use the real P2 skip action; do not seed preferences or bypass app state.
  if (doc().querySelector('#practice-view [data-diagnosis-skip]')) click('#practice-view [data-diagnosis-skip]');
  await until(() => !doc().querySelector('#practice-view [data-diagnosis-skip]') && !!doc().querySelector('#practice-view [data-topic="position"]') && !!doc().querySelector('#mode-select'), '跳过诊断后未出现练习筛选器');
}
async function selectQuestion(topic, mode, id) {
  await enterPractice();
  click(`#practice-view [data-topic="${topic}"]`); fill('#mode-select', mode);
  click(`#practice-view [data-question="${id}"]`);
  assert(doc().querySelector(`#practice-view [data-topic="${topic}"]`).getAttribute('aria-pressed') === 'true', '训练方向未选中');
  assert(doc().querySelector('#mode-select').value === mode, '题型未选中');
  assert(doc().querySelector(`#practice-view [data-question="${id}"]`).getAttribute('aria-current') === 'step', `当前题目不是 ${id}`);
}
async function storedPlayHands() {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 2);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('playHands', 'readonly').objectStore('playHands').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

async function storedAttempts() {
  const db = await openDatabase(name);
  try { return await readAttempts(db); }
  finally { db.close(); }
}
function readBlob(blob, win) {
  return new Promise((resolve, reject) => {
    const reader = new win.FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('导出文件读取失败'));
    reader.onabort = () => reject(new Error('导出文件读取被中断'));
    reader.readAsText(blob, 'UTF-8');
  });
}
async function captureDownloads(selectors) {
  const downloads = [], blobs = new Map(), win = frame.contentWindow;
  const originalClick = win.HTMLAnchorElement.prototype.click, originalCreateObjectURL = win.URL.createObjectURL;
  // Read the actual download Blobs without CSP-blocked fetch or Downloads writes.
  try {
    win.URL.createObjectURL = function (blob) {
      const url = originalCreateObjectURL.call(this, blob);
      blobs.set(url, blob);
      return url;
    };
    win.HTMLAnchorElement.prototype.click = function () { downloads.push({ url: this.href, filename: this.download }); };
    for (const selector of selectors) click(selector);
    assert(downloads.length === selectors.length, '导出按钮未生成对应数量的下载');
    assert(downloads.every(download => blobs.has(download.url)), '下载链接未对应到生成的 Blob');
    return await Promise.all(downloads.map(async download => ({ ...download, text: await readBlob(blobs.get(download.url), win) })));
  } finally {
    win.HTMLAnchorElement.prototype.click = originalClick;
    win.URL.createObjectURL = originalCreateObjectURL;
    for (const url of blobs.keys()) win.URL.revokeObjectURL(url);
  }
}
async function submit({ action = 'raise', amount = '2.5', answer = '2', reason = '我的判断是根据前位牌力和开池成本做选择。', confidence = '4', tags = ['牌力'] } = {}) {
  click(`#decision-form [data-action=${action}]`);
  if (['raise', 'bet'].includes(action)) fill('#decision-form [name=amount]', amount);
  fill('#decision-form [name=objective]', answer); fill('#decision-form [name=reason]', reason); click(`#decision-form [name=confidence][value="${confidence}"]`);
  for (const tag of tags) doc().querySelector(`#decision-form [name=reasonTag][value="${tag}"]`).click();
  click('#decision-form [type=submit]');
  await until(() => !doc().querySelector('#decision-form') && !!doc().querySelector('#feedback') && !!doc().querySelector('[data-skip-attribution]'), '提交后没有归因与反馈入口');
  // P2 keeps answer feedback behind the optional reflection step.
  click('[data-skip-attribution]');
  await until(() => !!doc().querySelector('.decision-card .feedback-section h3'), '跳过归因后未揭示反馈');
}
async function reloadFrame({ refresh = false } = {}) {
  const previousDocument = doc();
  if (refresh) frame.contentWindow.location.reload();
  else frame.src = `../?testdb=${name}`;
  // The old document keeps ready=true until navigation commits. A delay alone
  // can pass against that stale document and race every following UI test.
  await until(() => {
    const current = doc();
    return current && current !== previousDocument && current.documentElement.dataset.ready === 'true' && new URL(current.URL).searchParams.get('testdb') === name;
  }, '应用新文档启动超时');
  await enterPractice();
}

async function run() {
  await engineTests(test);
  let db;
  await test('IndexedDB 真实写入、幂等重试、关闭重开与读取', async () => {
    db = await openDatabase(`${name}-storage`);
    const r = { id: 'idempotent', createdAt: new Date().toISOString(), questionId: 'PF01-b', reason: '中文记录' };
    await saveAttempt(db, r); await saveAttempt(db, r);
    assert((await readAttempts(db)).length === 1);
    db.close(); db = await openDatabase(`${name}-storage`);
    assert((await readAttempts(db))[0].reason === '中文记录'); db.close();
  });
  await test('桌面真实页面启动，六座位和双手牌渲染，无横向溢出', async () => {
    await reloadFrame();
    assert(doc().querySelectorAll('.seat').length === 6);
    assert(doc().querySelectorAll('.hero-cards .card').length === 2);
    for (const group of doc().querySelectorAll('.table-stage, .community, .seat, .hero-cards')) {
      assert(group.getAttribute('role') === 'group' && group.getAttribute('aria-label')?.trim(), '牌桌分组缺少角色或名称');
    }
    for (const card of doc().querySelectorAll('.card:not(.empty)')) assert(card.getAttribute('role') === 'img');
    assert(doc().documentElement.scrollWidth <= frame.clientWidth + 1);
    assert(doc().querySelector('#notice').textContent.includes('隔离测试'));
  });
  await test('帮助弹窗关闭后回焦到触发按钮', async () => {
    const dialog = doc().querySelector('#help-dialog'), trigger = doc().querySelector('#help-button');
    for (const close of [() => click('#close-help'), () => dialog.close()]) {
      doc().querySelector('[data-view=practice]').focus();
      click('#help-button'); assert(dialog.open);
      close();
      await until(() => !dialog.open && doc().activeElement === trigger, '帮助关闭后未回焦到触发按钮');
    }
  });
  await test('非法加注拦截：展示原因且不写作答记录', async () => {
    click('[data-action=raise]'); fill('[name=amount]', '1.5'); fill('[name=objective]', '2'); fill('[name=reason]', '检验加注尺寸的合法性'); click('[name=confidence][value="5"]'); click('[type=submit]');
    await until(() => !doc().querySelector('#form-error').hidden, '没有校验反馈');
    assert(doc().querySelector('#form-error').textContent.includes('最小'));
    db = await openDatabase(name); assert((await readAttempts(db)).length === 0); db.close();
  });
  await test('合法提交、连点去重、理由安全渲染、错误题进入回顾', async () => {
    await submit({ answer: '3', reason: '<img src=x onerror=alert(1)> 我认为需要先看位置。', confidence: '5' });
    assert(doc().querySelector('.decision-card').textContent.includes('存在客观错误'));
    assert(!doc().querySelector('.feedback-reason img'), '理由被当作 HTML 执行');
    assert(doc().querySelector('.feedback-saved').textContent.includes('已保存'));
    db = await openDatabase(name); const rows = await readAttempts(db); db.close();
    assert(rows.length === 1 && rows[0].validationEvents.length === 1);
    click('[data-view=review]'); assert(doc().querySelectorAll('.review-card').length === 1);
  });
  await test('对应变式复训、基础重练通过后移出回顾，历史继续保留', async () => {
    click('#review-view [data-jump="PF01-v"]');
    assert(doc().querySelector('.scenario-heading h2').textContent === '同一位置，换一手牌');
    await submit({ action: 'fold' });
    click('[data-jump="PF01-b"]'); await submit();
    click('[data-view=review]'); assert(doc().querySelectorAll('.review-card').length === 0);
    click('[data-view=history]'); assert(doc().querySelectorAll('.history-record').length === 3);
  });
  await test('刷新页面后历史与统计恢复，导出包括题设、理由、错误和教练提示', async () => {
    await reloadFrame({ refresh: true });
    await showView('history'); assert(doc().querySelectorAll('.history-record').length === 3);
    await showView('stats'); assert(doc().querySelector('.stat-tile strong').textContent === '3');
    db = await openDatabase(name); const rows = await readAttempts(db); db.close();
    const report = buildReport(rows), md = reportMarkdown(report);
    assert(report.attempts.length === 3 && report.attempts[0].questionSnapshot.id === 'PF01-b');
    assert(report.summary.objectiveCorrect === 2 && report.summary.reviewCount === 0);
    assert(md.includes('Game Theory Coach') && md.includes('判断理由') && md.includes('高信心客观错误 1 次'));
  });
  await test('真实导出按钮生成 JSON 与 Markdown 下载，文件内容可读', async () => {
    await showView('history');
    assert(doc().querySelectorAll('.history-record').length === 3, '导出前应恢复 3 条历史记录');
    const downloads = await captureDownloads(['#history-view [data-export=json]', '#history-view [data-export=md]']);
    assert(downloads.length === 2 && downloads[0].filename.endsWith('.json') && downloads[1].filename.endsWith('.md'));
    const json = JSON.parse(downloads[0].text), md = downloads[1].text;
    assert(json.attempts.length === 3 && md.includes('给 Game Theory Coach'));
    assert(JSON.stringify(json.attempts) === JSON.stringify(await storedAttempts()), 'JSON 下载未完整保留数据库记录');
    // Each button creates its own report timestamp; compare all other content.
    const exportedAt = /^导出时间：(\S+)/m.exec(md)?.[1];
    assert(exportedAt && Number.isFinite(Date.parse(exportedAt)), 'Markdown 缺少有效导出时间');
    assert(md === reportMarkdown({ ...json, exportedAt }), 'Markdown 下载与同批 JSON 记录不一致');
  });
  await test('位置题选择、无下注时动作状态、草稿切页保留', async () => {
    await selectQuestion('position', 'base', 'PO01-b');
    assert(doc().querySelectorAll('.choice-label').length === 3);
    click('[name=objective][value=ip]'); fill('[name=reason]', '位置题草稿保留测试');
    await showView('history'); await enterPractice();
    assert(doc().querySelector('[name=reason]').value === '位置题草稿保留测试');
    assert(doc().querySelector('[name=objective][value=ip]').checked, '位置选择草稿未保留');
    await selectQuestion('preflop', 'base', 'PF02-b');
    assert(!doc().querySelector('[data-action=check]').disabled && doc().querySelector('[data-action=call]').disabled);
    await selectQuestion('odds', 'base', 'OD01-b'); assert(doc().querySelector('[data-action=raise]').disabled);
  });
  await test('信息不足题保留数学检查，不把跟注判为客观错误', async () => {
    await selectQuestion('odds', 'variant', 'OD03-v');
    await submit({ action: 'call', answer: '25', reason: '缺少对手诈唬频率，跟注只是一项待检验假设。', confidence: '2' });
    assert(doc().querySelector('.decision-card').textContent.includes('客观检查通过'));
    assert(doc().querySelector('.decision-card').textContent.includes('不确定判断'));
    const rows = await storedAttempts(), row = rows.findLast(r => r.questionId === 'OD03-v');
    assert(rows.length === 4 && row?.decision.action === 'call', '信息不足题未作为第 4 条作答保存');
    assert(row.feedback.objectivelyCorrect && row.feedback.checks.every(check => check.pass) && row.feedback.strategyStatus === 'uncertain', '数学通过与策略不确定应分开记录');
    await showView('review'); assert(doc().querySelectorAll('.review-card').length === 1);
  });
  await test('375px 与 320px 手机布局：各视图无横向溢出、牌桌完整', async () => {
    for (const width of [375, 320]) {
      frame.style.width = `${width}px`; await sleep(80);
      for (const view of ['practice', 'review', 'history', 'stats']) {
        click(`[data-view=${view}]`); await sleep(20);
        assert(doc().documentElement.scrollWidth <= width + 1, `${width}px ${view} 横向溢出 ${doc().documentElement.scrollWidth}`);
      }
      click('[data-view=practice]');
      const table = doc().querySelector('.table-stage').getBoundingClientRect();
      for (const seat of doc().querySelectorAll('.seat')) { const rect = seat.getBoundingClientRect(); assert(rect.left >= table.left && rect.right <= table.right, `${width}px 座位越界`); }
    }
    frame.style.width = '375px';
  });
  await test('数据库写入失败：真实界面不误报已保存，可导出并重试', async () => {
    await selectQuestion('preflop', 'base', 'PF02-b');
    const before = await storedAttempts(), reason = '大盲已经匹配投入，可以免费过牌。';
    assert(before.length === 4, `写入失败用例应以 4 条已保存记录开始，实际 ${before.length} 条`);
    const win = frame.contentWindow, original = win.IDBDatabase.prototype.transaction;
    let failedWrites = 0;
    win.IDBDatabase.prototype.transaction = function (...args) {
      if (this.name === name && args[1] === 'readwrite') { failedWrites++; throw new Error('QA 模拟配额写入失败'); }
      return original.apply(this, args);
    };
    try { await submit({ action: 'check', answer: '0', reason }); }
    finally { win.IDBDatabase.prototype.transaction = original; }
    assert(failedWrites === 1, '未拦截到本次作答的唯一写入');
    const failedId = doc().querySelector('#attribution-form').dataset.recordId;
    assert(failedId && !before.some(r => r.id === failedId), '失败作答必须具有新的稳定 ID');
    assert(doc().querySelector('#notice').textContent.includes('QA 模拟配额写入失败'), '未显示真实写入错误');
    assert(doc().querySelector('#notice').textContent.includes('1 条记录尚未持久化'), '未标记唯一未持久化记录');
    assert(!doc().querySelector('.feedback-saved').textContent.includes('已保存至'), '写入失败却误报已保存');
    assert(doc().querySelector('.feedback-saved').textContent.includes('暂未写入数据库'), '反馈未明确标记内存记录');
    assert(JSON.stringify(await storedAttempts()) === JSON.stringify(before), '写入失败后数据库记录发生变化');
    await showView('history');
    assert(doc().querySelectorAll('.history-record').length === 5 && doc().querySelector('#history-view').textContent.includes('未持久化'), '历史未保留失败作答');
    const downloads = await captureDownloads(['#notice [data-export=json]', '#history-view [data-export=md]']);
    assert(downloads[0].filename.endsWith('.json') && downloads[1].filename.endsWith('.md'));
    const report = JSON.parse(downloads[0].text), pending = report.attempts.find(r => r.id === failedId);
    assert(report.attempts.length === 5 && report.storageMode === 'mixed-or-memory', '导出遗漏内存记录或误报为全部已持久化');
    assert(pending?.persistence === 'memory' && pending.questionId === 'PF02-b' && pending.decision.action === 'check' && pending.decision.reason === reason && pending.feedback.objectivelyCorrect, '失败作答内容未完整导出');
    assert(JSON.stringify(report.attempts.filter(r => r.id !== failedId)) === JSON.stringify(before), '导出改变了原有记录');
    assert(downloads[1].text.includes(failedId) && downloads[1].text.includes(reason) && downloads[1].text.includes('mixed-or-memory'), 'Markdown 未保留失败作答及数据模式');
    await enterPractice();
    click('#retry-storage');
    await until(() => !doc().querySelector('#retry-storage') && doc().querySelector('.feedback-saved')?.textContent.includes('已保存至'), '重试保存未完成或反馈未更新');
    assert(!doc().querySelector('#notice').textContent.includes('未持久化') && doc().querySelector('#storage-status').textContent.includes('本地自动保存已就绪'), '重试后仍显示未持久化');
    const after = await storedAttempts();
    assert(after.length === 5 && after.length === before.length + 1, '重试应只新增 1 条记录，总数为 5');
    assert(after.filter(r => r.id === failedId).length === 1, '重试改变 ID 或重复写入');
    assert(JSON.stringify(after.find(r => r.id === failedId)) === JSON.stringify({ ...pending, persistence: 'indexeddb' }), '重试修改了失败作答内容');
    assert(JSON.stringify(after.filter(r => r.id !== failedId)) === JSON.stringify(before), '重试修改了原有记录');
    await reloadFrame({ refresh: true }); await showView('history');
    assert(doc().querySelectorAll('.history-record').length === 5 && !doc().querySelector('#history-view').textContent.includes('未持久化'), '刷新后重试记录未恢复');
    assert(JSON.stringify(await storedAttempts()) === JSON.stringify(after), '重开后记录变化');
  });
  await test('打一局：单挑视图渲染、盲注、AI 行动并推进街', async () => {
    await showView('play');
    await until(() => !!doc().querySelector('#play-view [data-play-action]'), '打一局视图未渲染行动按钮');
    const view = doc().querySelector('#play-view');
    assert(view.textContent.includes('底池') && view.textContent.includes('1.5'), '开局底池应为 1.5 BB');
    assert(doc().querySelectorAll('#play-view .play-back').length === 2, 'AI 手牌应显示两张暗牌');
    assert(doc().querySelectorAll('#play-view .play-hero-seat .card').length === 2, '应显示你的两张手牌');
    click('#play-view [data-play-action=call]');
    click('#play-view [data-play-submit]');
    await until(() => doc().querySelectorAll('#play-view .play-log-item').length >= 2, 'AI 未行动');
    const items = [...doc().querySelectorAll('#play-view .play-log-item')].map(li => li.textContent);
    assert(items.some(text => text.includes('AI')), '行动轨迹应记录 AI 的行动');
  });
  await test('打一局：打完一手、结算、再来一手并写入 playHands', async () => {
    const view = () => doc().querySelector('#play-view');
    let guard = 0;
    while (!view().querySelector('[data-play-next]') && guard++ < 30) {
      const submitButton = view().querySelector('[data-play-submit]');
      const check = view().querySelector('[data-play-action=check]');
      const call = view().querySelector('[data-play-action=call]');
      const action = check && !check.disabled ? check : call && !call.disabled ? call : null;
      if (submitButton && !submitButton.disabled) view().querySelector('[data-play-submit]').click();
      else if (submitButton && action) {
        action.click();
        await until(() => !view().querySelector('[data-play-submit]')?.disabled, '选择行动后确认按钮仍不可用');
        view().querySelector('[data-play-submit]').click();
      }
      await sleep(320);
    }
    assert(view().querySelector('[data-play-next]'), '未能打到本手结束');
    const text = view().textContent;
    assert(/本手你 [+-]/.test(text), '结算面板未显示本手净胜负');
    const hands = await storedPlayHands();
    assert(hands.length >= 1, '对局记录未写入 playHands');
    const record = hands[hands.length - 1];
    assert(record.kind === 'play-hand' && Array.isArray(record.actions), '对局记录结构不完整');
    assert(record.actions.some(a => a.seat === 'hero') && record.actions.every(a => a.street), '对局记录缺少行动或街信息');
    assert(Array.isArray(record.hole.hero) && record.hole.hero.length === 2 && record.hole.hero.every(c => /^[2-9TJQKA][shdc]$/.test(c)), `手牌未记录：${JSON.stringify(record.hole)}`);
    const handNoBefore = (view().textContent.match(/第 (\d+) 手/) || [])[1];
    view().querySelector('[data-play-next]').click();
    // The new hand may already be over (an AI fold), so either a live action panel or a
    // fresh result panel counts as a started hand.
    await until(() => !!view().querySelector('[data-play-submit]') || !!view().querySelector('[data-play-next]'), '再来一手未开始新局');
    const handNoAfter = (view().textContent.match(/第 (\d+) 手/) || [])[1];
    assert(Number(handNoAfter) === Number(handNoBefore) + 1, `再来一手手数未递增：${handNoBefore} → ${handNoAfter}`);
    // The button alternates: when the AI is on the button it must act on its own, and the
    // human must not be offered actions out of turn.
    const aiFirst = view().textContent.includes('（按钮位 · 小盲）');
    if (aiFirst) {
      await until(() => view().querySelectorAll('.play-log-item').length >= 1, 'AI 在按钮位却没有自动行动');
      assert(view().querySelector('.play-log-item').textContent.includes('AI'), 'AI 的行动未写入轨迹');
    }
  });
  await test('H1-3 判断依据：不选标签被拦、只选标签可提交并写入 reasonTags', async () => {
    await enterPractice();
    await selectQuestion('position', 'base', 'PO01-b');
    click('#decision-form [data-action=fold]');
    click('#decision-form [name=objective][value=ip]');
    fill('#decision-form [name=reason]', '');
    click('#decision-form [name=confidence][value="4"]');
    click('#decision-form [type=submit]');
    await sleep(120);
    const error = doc().querySelector('#form-error');
    assert(error && !error.hidden && error.textContent.includes('请至少选择一个判断依据'), '未选标签应被拦并提示');
    assert(doc().querySelector('#decision-form'), '被拦时不应生成记录');
    doc().querySelector('#decision-form [name=reasonTag][value="位置"]').click();
    click('#decision-form [type=submit]');
    await until(() => !!doc().querySelector('[data-skip-attribution]'), '只选标签应能提交');
    const recordId = doc().querySelector('#attribution-form').dataset.recordId;
    const saved = (await storedAttempts()).find(r => r.id === recordId);
    assert(saved && JSON.stringify(saved.decision.reasonTags) === '["位置"]' && saved.decision.reason === '', '记录应保存标签与空补充说明');
    click('[data-skip-attribution]');
    await until(() => !!doc().querySelector('.decision-card .feedback-section h3'), '反馈未展开');
    const cardText = doc().querySelector('#practice-view .decision-card').textContent.replace(/\s+/g, ' ');
    assert(cardText.includes('判断依据：位置'), `反馈应展示判断依据标签，实际：${cardText.slice(0, 200)}`);
  });
  await test('旧记录（无 reasonTags）仍可展开查看与导出', async () => {
    const existing = (await storedAttempts())[0];
    assert(existing, '需要至少一条已保存记录');
    const legacy = JSON.parse(JSON.stringify(existing));
    legacy.id = 'legacy-no-tags';
    legacy.createdAt = new Date(Date.now() - 86400000).toISOString();
    delete legacy.decision.reasonTags;
    legacy.decision.reason = '这是一条加入标签之前留下的旧理由。';
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 2);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('attempts', 'readwrite');
      tx.objectStore('attempts').put(legacy);
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
    db.close();
    await reloadFrame({ refresh: true });
    await showView('history');
    const record = doc().querySelector(`.history-record summary`);
    const details = [...doc().querySelectorAll('.history-record')].find(node => node.textContent.includes('加入标签之前'));
    assert(details, '旧记录未出现在训练记录中');
    details.open = true;
    assert(details.textContent.includes('旧记录未使用标签'), '旧记录应按「未使用标签」展示');
    assert(details.textContent.includes('这是一条加入标签之前留下的旧理由'), '旧记录的理由原文应保留');
    const downloads = await captureDownloads(['#history-view [data-export=md]']);
    assert(downloads[0].text.includes('这是一条加入标签之前留下的旧理由'), '导出应保留旧记录理由');
    void record;
  });
  await test('320 像素：打一局无横向滚动', async () => {
    const frameStyle = frame.getAttribute('style') || '';
    frame.setAttribute('style', `${frameStyle};width:320px;max-width:none`);
    await sleep(260);
    await showView('play');
    await until(() => !!doc().querySelector('#play-view [data-play-action]'), '窄屏下打一局未渲染');
    const root = doc().documentElement;
    assert(root.scrollWidth <= root.clientWidth + 1, `320px 出现横向滚动：${root.scrollWidth} > ${root.clientWidth}`);
    assert(doc().querySelector('#play-view .play-scores').getBoundingClientRect().width <= 320, '计分区超出 320px');
    frame.setAttribute('style', frameStyle);
  });
  // Unload to release application database handles before deleting only the test databases.
  const previousDocument = doc();
  frame.src = 'about:blank';
  await until(() => doc() && doc() !== previousDocument && doc().URL === 'about:blank', '测试应用未卸载');
  await test('清理专用测试数据库，不触及正式训练库', async () => {
    localStorage.removeItem(`${name}:onboarding-dismissed`);
    for (const id of [name, `${name}-storage`]) await new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase(id); request.onsuccess = resolve; request.onerror = () => reject(request.error); request.onblocked = () => reject(new Error('测试数据库被占用'));
    });
  });
  const failures = results.filter(r => !r.pass);
  document.querySelector('#result').textContent = `${results.length - failures.length} / ${results.length} 通过${failures.length ? `，${failures.length} 项失败` : '，全部通过'}`;
  document.documentElement.dataset.testStatus = failures.length ? 'failed' : 'passed';
  document.documentElement.dataset.testResults = JSON.stringify(results);
}
run().catch(error => { document.querySelector('#result').textContent = `测试运行中断：${error.stack}`; document.documentElement.dataset.testStatus = 'failed'; });
