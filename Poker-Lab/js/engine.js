export const APP_VERSION = '0.1.0-alpha';
export const ACTION_NAMES = { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注', raise: '加注' };
export const fmt = n => Number(n).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
export const requiredEquity = (pot, call) => call / (pot + call);

// H1-3: a decision can be justified by choosing at least one evidence tag, with an
// optional free-text note. Existing callers keep the old free-text rule (4–2000 chars).
export const REASON_TAGS = ['位置', '牌力', '赔率与价格', '对手范围', '直觉'];

export function availableActions(q) {
  return {
    fold: true,
    check: q.toCall === 0,
    call: q.toCall > 0,
    bet: q.currentBet === 0 && q.raiseAllowed && q.stack > 0,
    raise: q.currentBet > 0 && q.raiseAllowed && q.stack > q.toCall,
  };
}

export function validateAction(q, decision) {
  const { action, amount } = decision;
  if (!Object.hasOwn(ACTION_NAMES, action)) return { valid: false, message: '请先选择一个行动。' };
  if (!availableActions(q)[action]) {
    const reasons = { check: `还需跟注 ${fmt(q.toCall)} BB，不能过牌。`, call: '无需补筹码，请选择过牌。', raise: '当前局面无法加注：对手已全下或你没有可加注筹码。', bet: '当前局面不能直接下注。' };
    return { valid: false, message: reasons[action] || '这个行动在当前局面不合法。' };
  }
  if (action === 'raise' || action === 'bet') {
    if (amount === '' || amount == null || !Number.isFinite(Number(amount))) return { valid: false, message: '请填写有限的下注或加注总额。' };
    const total = Number(amount);
    if (Math.abs(total * 2 - Math.round(total * 2)) > 1e-8) return { valid: false, message: '练习室以 0.5 BB 为最小筹码单位。' };
    if (total > q.maxRaiseTo) return { valid: false, message: `超过筹码上限，最多到 ${fmt(q.maxRaiseTo)} BB。` };
    if (total <= q.currentBet) return { valid: false, message: `加注总额必须高于当前 ${fmt(q.currentBet)} BB。` };
    if (total < q.minRaiseTo && total !== q.maxRaiseTo) return { valid: false, message: `最小${action === 'bet' ? '下注' : '加注到'} ${fmt(q.minRaiseTo)} BB；低于最小额仅允许投入全部剩余筹码。` };
  }
  return { valid: true, message: '行动合法' };
}

export function validateDecision(q, d, options = {}) {
  const action = validateAction(q, d);
  if (!action.valid) return { ...action, kind: d.action ? 'legality' : 'required' };
  if (q.objective.type === 'number') {
    if (String(d.objectiveAnswer ?? '').trim() === '' || !Number.isFinite(Number(d.objectiveAnswer)) || Number(d.objectiveAnswer) < 0 || (q.objective.unit === '%' && Number(d.objectiveAnswer) > 100)) return { valid: false, kind: 'required', message: '请填写有效的知识题答案；百分比填写 0–100 的数值。' };
  } else if (!q.objective.options.some(o => o.value === d.objectiveAnswer)) return { valid: false, kind: 'required', message: '请选择知识题答案。' };
  if (options.reasonTags) {
    if (!Array.isArray(d.reasonTags) || d.reasonTags.length < 1) return { valid: false, kind: 'required', message: '请至少选择一个判断依据。' };
    if (d.reasonTags.some(tag => !REASON_TAGS.includes(tag))) return { valid: false, kind: 'required', message: '判断依据标签不在允许范围内。' };
    if (typeof d.reason !== 'string' || d.reason.length > 2000) return { valid: false, kind: 'required', message: '补充说明最多 2000 个字符。' };
  } else if (typeof d.reason !== 'string' || d.reason.trim().length < 4 || d.reason.trim().length > 2000) return { valid: false, kind: 'required', message: '请用 4–2000 个字符记录判断理由。' };
  if (!Number.isInteger(Number(d.confidence)) || Number(d.confidence) < 1 || Number(d.confidence) > 5) return { valid: false, kind: 'required', message: '请选择 1–5 级信心。' };
  return { valid: true };
}

export function evaluate(q, decision, validationEvents = [], options = {}) {
  const validation = validateDecision(q, decision, options);
  if (!validation.valid) throw new Error(validation.message);
  const o = q.objective;
  const pass = o.type === 'number' ? Math.abs(Number(decision.objectiveAnswer) - o.answer) <= o.tolerance : decision.objectiveAnswer === o.answer;
  const expected = o.type === 'number' ? `${fmt(o.answer)} ${o.unit}` : o.options.find(x => x.value === o.answer).label;
  const checks = [{ label: o.label, pass, expected, received: decision.objectiveAnswer, explanation: o.explanation }];
  if (q.objectiveActions) checks.push({ label: '给定权益模型内的决策', pass: q.objectiveActions.includes(decision.action), expected: q.objectiveActions.map(a => ACTION_NAMES[a]).join(' / '), received: ACTION_NAMES[decision.action], explanation: '仅在题设权益固定、无抽水且无后续下注的模型内，比较跟注与弃牌的期望。' });
  const objectivelyCorrect = checks.every(c => c.pass);
  const aggressive = ['bet', 'raise'].includes(decision.action);
  const sizeMatch = !aggressive || !q.strategy.sizing || (Number(decision.amount) >= q.strategy.sizing[0] && Number(decision.amount) <= q.strategy.sizing[1]);
  const strategyStatus = q.strategy.uncertain ? 'uncertain' : q.strategy.actions.includes(decision.action) && sizeMatch ? 'aligned' : 'different';
  const reviewReasons = [];
  if (!objectivelyCorrect) reviewReasons.push('客观错误');
  if (validationEvents.length) reviewReasons.push('曾触发规则校验');
  if (strategyStatus === 'different') reviewReasons.push('策略待讨论');
  if (strategyStatus === 'uncertain') reviewReasons.push('信息不足');
  if (Number(decision.confidence) <= 2) reviewReasons.push('低信心');
  return { objectivelyCorrect, checks, strategyStatus, strategyExplanation: q.strategy.explanation, referenceActions: q.strategy.actions, referenceSizing: q.strategy.sizing, reviewReasons, needsReview: reviewReasons.length > 0, reasoningAssessment: '理由原文留存，未进行自动语义评分。' };
}

export function latestByQuestion(records) {
  const latest = new Map();
  for (const r of records) {
    const prev = latest.get(r.questionId);
    if (!prev || r.createdAt >= prev.createdAt) latest.set(r.questionId, r);
  }
  return latest;
}

export function summarize(records) {
  const objectiveCorrect = records.filter(r => r.feedback.objectivelyCorrect).length;
  const judged = records.filter(r => r.feedback.strategyStatus !== 'uncertain');
  const aligned = judged.filter(r => r.feedback.strategyStatus === 'aligned').length;
  const latest = [...latestByQuestion(records).values()];
  return {
    attempts: records.length, uniqueQuestions: latest.length,
    objectiveCorrect, objectiveTotal: records.length,
    objectiveAccuracy: records.length ? objectiveCorrect / records.length : null,
    strategyAligned: aligned, strategyJudged: judged.length,
    uncertain: records.filter(r => r.feedback.strategyStatus === 'uncertain').length,
    reviewCount: latest.filter(r => r.feedback.needsReview).length,
    highConfidenceErrors: records.filter(r => r.decision.confidence >= 4 && !r.feedback.objectivelyCorrect).length,
    ruleInterceptions: records.reduce((sum, r) => sum + (r.validationEvents?.length || 0), 0),
    averageConfidence: records.length ? records.reduce((sum, r) => sum + r.decision.confidence, 0) / records.length : null,
  };
}

export function describeDecision(d) {
  return `${ACTION_NAMES[d.action] || d.action}${['bet', 'raise'].includes(d.action) ? `到 ${fmt(d.amount)} BB` : ''}`;
}
