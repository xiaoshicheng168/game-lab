import { cardLabel } from './cards.js';
import { STREET_NAMES } from './play-engine.js';
import { flagText } from './play-review.js';
export const ACTION_NAMES = { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注到', raise: '加注到' };
export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = e => Number.isFinite(e) ? `${Math.round(e * 100)}%` : '未记录';
export function traceHTML(actions = []) {
  return `<ol class="multi-trace">${actions.map(a => `<li>${escape(STREET_NAMES[a.street] || a.street)} · ${escape(a.seat === 'hero' ? '你' : a.seat)} ${escape(a.position || '')} · ${escape(ACTION_NAMES[a.action] || a.action)} ${a.amount == null ? '' : `${escape(a.amount)} BB`} ${a.allIn ? '（全下）' : ''}<small>当时底池 ${escape(a.legalBefore?.pot ?? a.pot ?? '未记录')} BB · 需补 ${escape(a.legalBefore?.toCall ?? '未记录')} BB · ${a.street === 'preflop' ? '翻前按范围表' : `e_all ${pct(a.eAll ?? a.equity)}`}</small>${a.reason ? `<small>${escape(a.reason)}</small>` : ''}</li>`).join('')}</ol>`;
}
export function reviewHTML(review) {
  if (!review) return '<p>旧记录：未生成自动复盘标记。</p>';
  return review.flags.length ? `<div class="multi-flags" role="status"><strong>${review.flags.length} 项价格标记</strong>${review.flags.map(f => `<p>${escape(STREET_NAMES[f.street])} · ${escape(flagText(f))}</p>`).join('')}</div>` : '<p>0 项标记 · 本手无可证实的价格错误</p>';
}
export function exportPayload(hands) {
  return { format: 'poker-lab-play-session', schemaVersion: 1, exportedAt: new Date().toISOString(), hands };
}
export function downloadHands(hands) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(exportPayload(hands), null, 2)], { type: 'application/json;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = 'poker-lab-play-hands.json';
  document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export function historyHTML(records) {
  const list = [...records].sort((a, b) => String(b.createdAt || b.startedAt || '').localeCompare(String(a.createdAt || a.startedAt || ''))).slice(0, 50);
  return `<h1>历史对局</h1><p>最近 50 手 · 共 ${records.length} 手；导出包含全部对局。</p><button class="button secondary" data-hands-export>导出全部对局 JSON</button>${list.length ? list.map(r => {
    const delta = r.result?.heroDelta ?? 0, position = r.position || r.positions?.hero || (r.button === 'hero' ? 'SB' : 'BB');
    return `<details class="history-record multi-history"><summary>${escape(r.createdAt || r.startedAt || '时间未记录')} · ${escape(position)} · ${delta > 0 ? '赢' : delta < 0 ? '输' : '平'} · 你 ${delta >= 0 ? '+' : ''}${escape(delta)} BB · 标记 ${r.review?.flags?.length ?? '未记录'}</summary><div class="record-body"><p>公共牌：${escape((r.board || []).map(cardLabel).join(' ') || '无')}</p>${Object.entries(r.hole || {}).map(([s, h]) => `<p>${escape(s === 'hero' ? '你' : s)}：${escape(h.map(cardLabel).join(' '))}</p>`).join('')}${reviewHTML(r.review)}${traceHTML(r.actions)}</div></details>`;
  }).join('') : '<div class="empty"><h2>还没有可读取的对局</h2><p>完成一手后会出现在这里。请使用保存记录时的浏览器与访问地址。</p></div>'}`;
}
export async function renderPlayHistory(root, readRecords) {
  root.innerHTML = '<p role="status">正在读取历史对局…</p>';
  try {
    const records = await readRecords(); root.innerHTML = historyHTML(records);
    root.querySelector('[data-hands-export]').onclick = () => downloadHands(records);
  } catch (error) { root.innerHTML = `<h1>历史对局</h1><p role="alert">无法读取对局记录：${escape(error.message)}</p><p>请恢复本地数据库后重新进入此页。</p>`; }
}
