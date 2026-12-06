import { openDatabase, savePlayHand, readPlayHands } from '../js/storage.js';
import { createSession } from '../js/play-session.js';
import { mountPlay } from '../js/play-view.js';
const output = document.querySelector('#results');
const results = [];
const assert = (ok, text) => { if (!ok) throw new Error(text); };
async function test(name, fn) {
  try { await fn(); results.push({ name, passed: true }); }
  catch (error) { results.push({ name, passed: false, error: error.message }); }
  output.textContent = JSON.stringify(results, null, 2);
}
await test('FIX-3 真实 IndexedDB 写入、关闭、重开、读回新旧记录', async () => {
  const name = `poker-lab-test-h1-fix-${Date.now()}`;
  const session = createSession({ seed: 'database' });
  session.heroAct({ action: 'fold' });
  const record = session.finishRecord();
  assert(record.createdAt === record.startedAt, 'createdAt 必须取 startedAt');
  const legacy = { ...record, id: 'legacy', startedAt: '2000-01-01T00:00:00.000Z' };
  delete legacy.createdAt;
  let db = await openDatabase(name);
  await savePlayHand(db, record);
  await savePlayHand(db, legacy);
  db.close();
  db = await openDatabase(name);
  const rows = await readPlayHands(db);
  db.close();
  assert(rows.length === 2 && rows[0].id === 'legacy', '旧记录仍可读且按时间排序');
  assert(JSON.stringify(rows[1]) === JSON.stringify(record), '完整字段往返一致');
  assert(!('createdAt' in rows[0]), '不改写旧记录');
});
await test('FIX-4/8/9 实际视图：弃牌亮牌、禁用原因、明确新场按钮', () => {
  const root = document.querySelector('#fixture');
  const view = mountPlay(root, { escape: s => String(s ?? ''), fmt: String });
  assert(root.querySelector('[data-play-action="check"]').textContent.includes('还需跟注 0.5 BB'), '过牌说明');
  root.querySelector('[data-play-action="fold"]').click();
  root.querySelector('[data-play-submit]').click();
  assert(!root.querySelector('.play-back'), '弃牌结束亮出 AI 底牌');
  assert(root.textContent.includes('底牌仅复盘可见'), '复盘说明');
  assert(view.session.hands.length === 1, '已完成手牌保留');
  root.querySelector('[data-play-new]').click();
  assert(view.session.hands.length === 0 && root.textContent.includes('已开始新的一场，上场的记录仍在本地'), '显式重置提示');
});
await test('FIX-4 实际 app 导航：退出再进入保留当前手与本场累计', async () => {
  const frame = document.createElement('iframe');
  frame.src = `../index.html?testdb=poker-lab-test-navigation-${Date.now()}#play`;
  document.body.append(frame);
  await new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
  const doc = frame.contentDocument;
  const until = async fn => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 50)); } throw new Error('页面等待超时'); };
  await until(() => doc.querySelector('[data-play-action="fold"]'));
  doc.querySelector('[data-play-action="fold"]').click();
  doc.querySelector('[data-play-submit]').click();
  const before = doc.querySelector('#play-view').innerHTML;
  doc.querySelector('[data-view="practice"]').click();
  doc.querySelector('[data-view="play"]').click();
  assert(doc.querySelector('#play-view').innerHTML === before, '导航必须保留完整会话视图');
  doc.querySelector('[data-play-new]').click();
  assert(doc.querySelector('#play-view').textContent.includes('已开始新的一场'), 'app 新场按钮');
});
output.dataset.passed = String(results.every(r => r.passed));
