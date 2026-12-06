// H1-1 interface: head-up table against one AI, with live equity on demand.
import { createSession } from './play-session.js';
import { STREET_NAMES } from './play-engine.js';
import { cardLabel, isRed } from './cards.js';

const ACTION_NAMES = { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注', raise: '加注' };
const POSITION_NAMES = { SB: '按钮位 · 小盲', BB: '大盲' };

export function mountPlay(root, { escape, fmt, onFinish } = {}) {
  let session = createSession({ seed: `poker-lab-${Date.now()}` });
  const ui = { selected: null, amount: '', message: '', showReasons: true, equity: null, thinking: false, saving: false };

  const hand = () => session.hand;

  function card(code, extra = '') {
    if (!code) return '<span class="card empty" aria-hidden="true">♠</span>';
    const label = code[0] === 'T' ? '10' : code[0];
    const suit = { s: '♠', h: '♥', d: '♦', c: '♣' }[code[1]];
    return `<span class="card ${isRed(code) ? 'red' : ''} ${extra}" role="img" aria-label="${label}${suit}"><span>${label}</span><span class="suit">${suit}</span><span class="pip" aria-hidden="true">${suit}</span></span>`;
  }
  const back = () => '<span class="card play-back" role="img" aria-label="AI 手牌（暗牌）"></span>';

  function scoreHTML() {
    const net = session.sessionNet();
    const cls = net.hero > 0 ? 'passed' : net.hero < 0 ? 'failed' : '';
    return `<div class="play-scores">
      <div><span>本场净胜负</span><strong class="${cls}">${net.hero > 0 ? '+' : ''}${fmt(net.hero)} BB</strong></div>
      <div><span>手数</span><strong>第 ${hand().handNo} 手</strong></div>
      <div><span>位置</span><strong>${POSITION_NAMES[session.position] || '—'}</strong></div>
      <div><span>当前街</span><strong>${STREET_NAMES[hand().street] || '—'}</strong></div>
    </div>`;
  }

  function tableHTML() {
    const state = hand();
    const legal = session.legal();
    const aiBest = state.finished && state.result?.aiBest ? new Set(state.result.aiBest) : null;
    const heroBest = state.finished && state.result?.heroBest ? new Set(state.result.heroBest) : null;
    const boardCards = Array.from({ length: 5 }, (_, i) => state.board[i]
      ? card(state.board[i], state.board[i] && heroBest?.has(state.board[i]) ? 'best-five' : '')
      : card(null)).join('');
    return `<div class="play-table">
      <div class="play-seat">
        <div class="play-seat-head"><span class="play-avatar">AI</span><div><strong>对手（${POSITION_NAMES[state.sbSeat === 'ai' ? 'SB' : 'BB']}）</strong><small>剩余 ${fmt(state.stacks.ai)} BB</small></div></div>
        <div class="play-hole">${state.finished ? state.hole.ai.map(c => card(c, aiBest?.has(c) ? 'best-five' : '')).join('') : `${back()}${back()}`}</div>
      </div>
      <div class="play-center">
        <div class="play-pot">底池 <strong>${fmt(state.pot)}</strong> <small>BB</small></div>
        <div class="community play-board" role="group" aria-label="公共牌">${boardCards}</div>
        <div class="play-meta">${state.finished ? '本手结束' : `${STREET_NAMES[state.street]} · 需补 ${fmt(legal.toCallRaw)} BB${legal.toCallRaw > 0 ? ` · 底池赔率要求 ${Math.round(legal.requiredEquity * 100)}%` : ''}`}</div>
        ${ui.thinking ? '<div class="play-thinking" role="status">AI 思考中…</div>' : ''}
      </div>
      <div class="play-seat play-hero-seat">
        <div class="play-seat-head"><span class="play-avatar hero">你</span><div><strong>你的手牌（${POSITION_NAMES[session.position]}）</strong><small>剩余 ${fmt(state.stacks.hero)} BB</small></div></div>
        <div class="play-hole">${state.hole.hero.map(c => card(c, heroBest?.has(c) ? 'best-five' : '')).join('')}</div>
      </div>
      <div class="play-log-block">
        <div class="play-log-head"><strong>行动轨迹</strong><label class="play-toggle"><input type="checkbox" data-play-reasons ${ui.showReasons ? 'checked' : ''}>显示 AI 理由</label></div>
        <ol class="play-log">${state.actions.length ? state.actions.map((a, i) => logItem(a, i)).join('') : '<li class="play-log-empty">盲注已放入底池，轮到你行动。</li>'}</ol>
      </div>
    </div>`;
  }

  function logItem(action, index) {
    const who = action.seat === 'hero' ? '你' : 'AI';
    const name = ACTION_NAMES[action.action] || action.action;
    const amount = action.amount == null ? '' : ` 到 ${fmt(action.amount)} BB`;
    const reason = action.reason && ui.showReasons ? `<small class="play-reason">${escape(action.reason)}</small>` : '';
    return `<li class="play-log-item ${action.seat}"><span class="play-log-street">${STREET_NAMES[action.street]}</span><strong>${who}</strong> ${name}${amount}${reason}</li>`;
  }

  function actionPanelHTML() {
    const state = hand();
    if (state.finished) return resultHTML();
    if (!session.heroToAct()) return `<div class="decision-title"><h2>等对手行动</h2><small>${STREET_NAMES[state.street]}</small></div><p class="field-note">现在是 AI 的回合，它的动作会立刻出现在左侧轨迹里。</p>`;
    const legal = session.legal();
    const aggressive = state.currentBet > 0 ? 'raise' : 'bet';
    const selected = ui.selected;
    const options = [
      { id: 'fold', name: '弃牌', detail: '退出本手' },
      { id: 'check', name: '过牌', detail: legal.check ? '无需补筹码' : `还需跟注 ${fmt(legal.toCall)} BB` },
      { id: 'call', name: '跟注', detail: legal.call ? `${fmt(legal.toCall)} BB` : state.stacks.hero === 0 ? '你没有更多筹码' : '无需补筹码' },
      { id: aggressive, name: aggressive === 'raise' ? '加注' : '下注', detail: legal[aggressive] ? '自定尺寸' : state.stacks.ai === 0 ? '对手已全下' : '你没有更多筹码' },
    ];
    const equity = ui.equity;
    return `<div class="decision-title"><h2>你的行动</h2><small><i class="live-dot"></i>第 ${state.handNo} 手 · ${STREET_NAMES[state.street]}</small></div>
      <div class="actions play-actions" role="group" aria-label="行动选择">
        ${options.map(o => `<button type="button" class="action-button" data-play-action="${o.id}" aria-pressed="${selected === o.id}" ${legal[o.id] ? '' : 'disabled'}>${o.name}<span>${o.detail}</span></button>`).join('')}
      </div>
      ${['bet', 'raise'].includes(selected) ? `<div class="raise-field"><label for="play-amount">${selected === 'raise' ? '加注到' : '下注'}（本轮总投入，含已下筹码）</label>
        <div class="input-unit"><input id="play-amount" type="number" inputmode="decimal" step="0.5" min="0.5" max="${legal.maxRaiseTo}" value="${escape(ui.amount || legal.minRaiseTo)}"><span>BB</span></div>
        <div class="field-note">最少到 ${fmt(legal.minRaiseTo)} BB · 最多 ${fmt(legal.maxRaiseTo)} BB（全下）</div></div>` : ''}
      <div class="form-error" id="play-error" role="alert" ${ui.message ? '' : 'hidden'}>${escape(ui.message)}</div>
      <button class="button primary submit-button" type="button" data-play-submit ${selected && !ui.thinking ? '' : 'disabled'}>确认${selected ? ACTION_NAMES[selected] : '行动'}<span aria-hidden="true">→</span></button>
      <div class="play-tools">
        <button class="button secondary" type="button" data-play-equity>${equity ? '重新估算胜率' : '看我的估算胜率'}</button>
        <span class="field-note">对 AI 的翻后范围做 3000 次抽样，只用于学习参考</span>
      </div>
      ${equity ? `<div class="play-equity" role="status"><strong>${Math.round(equity.equity * 100)}%</strong><span>你的手牌对 AI 范围${equity.method === 'exact' ? '（河牌精确枚举）' : '（3000 次抽样）'}；跟注需要 ${Math.round(legal.requiredEquity * 100)}%</span></div>` : ''}`;
  }

  function resultHTML() {
    const state = hand();
    const r = state.result;
    const won = r.winner === 'hero', lost = r.winner === 'ai';
    const headline = r.type === 'fold'
      ? `${r.foldedBy === 'hero' ? '你弃牌' : 'AI 弃牌'} · ${won ? '你赢' : 'AI 赢'} ${fmt(r.pot)} BB`
      : won ? `摊牌你赢 ${fmt(r.pot)} BB` : lost ? `摊牌 AI 赢 ${fmt(r.pot)} BB` : `摊牌平局 · 各取 ${fmt(r.pot / 2)} BB`;
    return `<div class="play-result">
      <div class="eyebrow">HAND OVER</div>
      <h2 class="${won ? 'passed' : lost ? 'failed' : ''}">${headline}</h2>
      <p class="play-result-line">本手你 ${r.heroDelta >= 0 ? '+' : ''}${fmt(r.heroDelta)} BB · AI ${r.aiDelta >= 0 ? '+' : ''}${fmt(r.aiDelta)} BB</p>
      ${r.type === 'showdown' ? `<p class="play-result-line">你：${escape(r.heroCategory)}${r.heroBest ? `（${r.heroBest.map(cardLabel).join(' ')}）` : ''}<br>AI：${escape(r.aiCategory)}${r.aiBest ? `（${r.aiBest.map(cardLabel).join(' ')}）` : ''}</p>` : ''}
      ${r.type === 'fold' ? `<p class="field-note">${r.foldedBy === 'ai' ? '对手弃牌' : '你已弃牌'}，底牌仅复盘可见</p>` : ''}
      <div class="play-result-actions">
        <button class="button primary" type="button" data-play-next>再来一手 →</button>
        <button class="button secondary" type="button" data-play-export>导出本场记录</button>
      </div>
      <p class="field-note">每手双方重置为 100 BB，按钮位轮流；本场净胜负累计在顶部。记录已写入本浏览器，导出后可交给教练复盘。</p>
    </div>`;
  }

  function render() {
    root.innerHTML = `<div class="view-header play-header"><div><div class="eyebrow">HEAD-UP TABLE</div><h1>打一局：你 vs 1 个 AI</h1><p>单挑、每人 100 BB、盲注 0.5 / 1。按钮位＝小盲，翻前先行动；翻后大盲先行动。</p></div>${scoreHTML()}<button class="button secondary" type="button" data-play-new ${ui.thinking ? 'disabled' : ''}>开始新的一场</button></div><p role="status">${escape(ui.message)}</p>
      <div class="play-grid">
        <article class="table-card">${tableHTML()}</article>
        <aside class="decision-card" aria-label="行动与结算">${ui.thinking ? '<div class="decision-title"><h2>AI 正在行动</h2></div><p class="field-note">它正在用蒙特卡洛算胜率，通常几十毫秒。</p>' : actionPanelHTML()}</aside>
      </div>
      <p class="field-note play-disclaimer">AI 是「范围表 + 实时胜率」的启发式对手：会跟牌、会弃牌、会在胜率高时下注，但它不读你的具体倾向、不是 GTO。它的每一步理由都可以打开查看，用来对照你自己的判断。</p>`;
  }

  function syncAmountFromInput() {
    const input = root.querySelector('#play-amount');
    if (input) ui.amount = input.value;
  }

  function afterHeroAction() {
    if (hand().finished) return finishHand();
    if (session.needsAi()) return runAi();
    ui.thinking = false;
    render();
  }

  function runAi() {
    ui.thinking = true;
    ui.message = '';
    render();
    setTimeout(() => {
      let guard = 0;
      try {
        while (session.needsAi() && guard++ < 12) session.aiTurn();
      } catch (error) {
        ui.thinking = false;
        ui.message = `AI 出错：${error.message}`;
        render();
        return;
      }
      ui.thinking = false;
      if (hand().finished) finishHand(); else render();
    }, 220);
  }

  function finishHand() {
    const record = session.finishRecord();
    ui.selected = null;
    ui.amount = '';
    ui.equity = null;
    render();
    if (record && onFinish) onFinish(record);
  }

  function exportSession() {
    const payload = {
      format: 'poker-lab-play-session', schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      note: '单挑练习记录：每手双方各 100 BB，盲注 0.5/1；AI 为启发式 + 实时胜率，非 GTO。筹码为虚拟筹码。',
      hands: session.hands,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `poker-lab-play-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    ui.message = session.hands.length ? `已导出 ${session.hands.length} 手记录。` : '还没有已完成的一手可以导出。';
    render();
  }

  root.addEventListener('click', event => {
    const actionButton = event.target.closest('[data-play-action]');
    if (actionButton) {
      if (actionButton.disabled || ui.thinking) return;
      ui.selected = actionButton.dataset.playAction;
      ui.message = '';
      const legal = session.legal();
      ui.amount = ui.amount || String(legal.minRaiseTo);
      render();
      return;
    }
    if (event.target.closest('[data-play-submit]')) {
      if (ui.thinking || !ui.selected) return;
      syncAmountFromInput();
      const legal = session.legal();
      const decision = { action: ui.selected, amount: ['bet', 'raise'].includes(ui.selected) ? ui.amount : null };
      const result = session.heroAct(decision);
      if (!result.ok) { ui.message = result.message; render(); return; }
      ui.selected = null;
      ui.equity = null;
      afterHeroAction();
      return;
    }
    if (event.target.closest('[data-play-equity]')) {
      const button = event.target.closest('[data-play-equity]');
      button.disabled = true;
      button.textContent = '计算中…';
      setTimeout(() => {
        try { ui.equity = session.heroEquityOnDemand(3000); }
        catch (error) { ui.message = `胜率计算失败：${error.message}`; }
        render();
      }, 30);
      return;
    }
    if (event.target.closest('[data-play-next]')) {
      session.nextHand();
      ui.selected = null; ui.amount = ''; ui.equity = null; ui.message = '';
      render();
      // The button alternates, so every other hand starts with the AI to act.
      if (session.needsAi()) runAi();
      return;
    }
    if (event.target.closest('[data-play-new]')) { if (!ui.thinking) reset(); return; }
    if (event.target.closest('[data-play-export]')) { exportSession(); return; }
  });

  root.addEventListener('change', event => {
    if (event.target.matches('[data-play-reasons]')) { ui.showReasons = event.target.checked; render(); }
  });
  root.addEventListener('input', event => {
    if (event.target.id === 'play-amount') ui.amount = event.target.value;
  });

  function reset() {
    session = createSession({ seed: `poker-lab-${Date.now()}` });
    ui.selected = null; ui.amount = ''; ui.equity = null; ui.thinking = false;
    ui.message = '已开始新的一场，上场的记录仍在本地';
    render();
  }
  render();
  return {
    reset,
    get session() { return session; },
    destroy() { root.innerHTML = ''; },
  };
}
