import { createSession, APPROXIMATION } from './multi-session.js';
import { STREET_NAMES } from './play-engine.js';
import { cardLabel } from './cards.js';
import { escape, ACTION_NAMES, traceHTML, reviewHTML, downloadHands } from './play-history.js';
export function mountMulti(root, { onFinish } = {}) {
  const session = createSession({ seed: `h2-${Date.now()}` });
  let busy = false, error = '', storage = '', selected = '', amount = '', stopped = false;
  const cards = list => list.map(c => `<span class="multi-card ${/[hd]$/.test(c) ? 'red' : ''}">${escape(cardLabel(c))}</span>`).join('');
  function render() {
    const h = session.hand, legal = session.legal(), net = session.sessionNet().hero;
    root.innerHTML = `<div class="view-header"><div><div class="eyebrow">FOUR PLAYER TABLE</div><h1>四人桌：你 + 3 个 AI</h1><p>每手各 100 BB · 盲注 0.5 / 1 BB · 无前注、无抽水</p><p>第 ${h.handNo} 手 · 你在 ${session.position} · 本场 ${net >= 0 ? '+' : ''}${net} BB</p></div></div>
      <div class="multi-layout"><article class="table-card"><div class="multi-table">${['ai2','ai1','ai3','hero'].map(s => `<section class="multi-seat seat-${s} ${h.toAct === s ? 'acting' : ''}" aria-label="${s === 'hero' ? '你的座位' : s}"><strong>${s === 'hero' ? '你' : s.toUpperCase()} · ${h.positions[s]} ${h.positions[s] === 'BTN' ? 'Ⓓ' : ''}</strong><small>${h.stacks[s]} BB ${h.folded[s] ? '· 已弃牌' : ''}</small><div>${s === 'hero' || h.finished ? cards(h.hole[s]) : '<span class="multi-card">♠</span><span class="multi-card">♠</span>'}</div></section>`).join('')}
      <div class="multi-center"><strong>底池 ${h.pot} BB</strong><div class="multi-board">${cards(h.board)}</div><small>${STREET_NAMES[h.street]} · ${h.finished ? '本手结束' : `轮到 ${h.toAct === 'hero' ? '你' : h.toAct}`}</small></div></div></article>
      <aside class="decision-card">${error ? `<p role="alert">${escape(error)}</p>` : ''}${busy ? '<p role="status">AI 思考中…</p>' : ''}${h.finished ? `<h2>本手结束 · 你 ${h.result.heroDelta >= 0 ? '+' : ''}${h.result.heroDelta} BB</h2>${reviewHTML(h.review)}<p role="status">${escape(storage)}</p><button class="button primary" data-multi-next ${busy ? 'disabled' : ''}>再来一手 →</button><button class="button secondary" data-multi-export>导出本场记录</button>` : session.heroToAct() && !busy && !stopped ? `<h2>你的行动</h2><p>需补 ${legal.toCall} BB · 跟注需要 ${Math.round(100 * legal.toCall / (legal.pot + legal.toCall))}%</p><div class="actions">${['fold','check','call', h.currentBet ? 'raise' : 'bet'].map(a => `<button class="action-button" data-multi-action="${a}" aria-pressed="${selected === a}" ${legal[a] ? '' : 'disabled'}>${ACTION_NAMES[a]}</button>`).join('')}</div>${['bet','raise'].includes(selected) ? `<label for="multi-amount">本轮总投入（BB）</label><input id="multi-amount" type="number" step="0.5" min="${legal.minRaiseTo}" max="${legal.maxRaiseTo}" value="${escape(amount)}"><p>最少 ${legal.minRaiseTo} · 最多 ${legal.maxRaiseTo}（全下）</p>` : ''}<button class="button primary" data-multi-submit ${selected ? '' : 'disabled'}>确认行动</button>` : !h.finished && !busy ? '<p>等待对手行动</p>' : ''}</aside></div>
      <details class="multi-log" open><summary>逐街行动与理由</summary>${traceHTML(h.actions)}</details><p class="field-note">${APPROXIMATION}</p><p class="field-note">AI 使用范围表与胜率阈值，非 GTO。位置每手轮转，你的物理座位固定在下方。平分底池的不足 0.5 BB 份额，按按钮左侧起顺时针分配奇数筹码。</p>`;
  }
  async function finish() {
    const record = session.finishRecord();
    if (!record) return;
    busy = true; storage = '正在保存本地记录…'; render();
    try { if (!onFinish) throw new Error('本地保存不可用'); await onFinish(record); storage = '记录已保存到本浏览器。'; }
    catch (e) { storage = `保存失败：${e.message}。请导出本场记录，刷新后未保存记录会丢失。`; }
    busy = false; render();
  }
  function drive() {
    if (session.hand.finished) { void finish(); return; }
    if (!session.needsAi()) { busy = false; render(); return; }
    busy = true; render();
    setTimeout(() => {
      try { session.aiTurn(); busy = false; drive(); }
      catch (e) { busy = false; stopped = true; error = `对局停止：${e.message}`; render(); }
    }, 40);
  }
  root.addEventListener('input', e => { if (e.target.id === 'multi-amount') amount = e.target.value; });
  root.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.hasAttribute('data-multi-export')) { downloadHands(session.hands); return; }
    if (busy || stopped) return;
    if (b.dataset.multiAction) { selected = b.dataset.multiAction; amount = String(session.legal().minRaiseTo); error = ''; render(); }
    if (b.hasAttribute('data-multi-submit')) {
      try {
        const result = session.heroAct({ action: selected, amount });
        if (!result.ok) { error = result.message; render(); return; }
        selected = ''; error = ''; drive();
      } catch (e) { stopped = true; error = `对局停止：${e.message}`; render(); }
    }
    if (b.hasAttribute('data-multi-next')) { session.nextHand(); selected = ''; amount = ''; storage = ''; drive(); }
  });
  render(); drive();
  return { session };
}
