export function reviewHand(actions) {
  const flags = [];
  for (const a of actions) {
    if (a.seat !== 'hero' || !Number.isFinite(a.eAll)) continue;
    const { toCall, pot } = a.legalBefore;
    const required = toCall / (pot + toCall);
    const type = a.action === 'call' && a.eAll < required ? 'price'
      : a.action === 'fold' && a.eAll >= required + 0.15 ? 'fold-lead' : null;
    if (type) flags.push({ street: a.street, action: a.action, eAll: a.eAll, required, type });
  }
  const severity = f => f.type === 'price' ? f.required - f.eAll : f.eAll - f.required;
  return { flags, worst: flags.reduce((w, f) => !w || severity(f) > severity(w) ? f : w, null) };
}
export const flagText = f => `${f.type === 'price' ? '跟注价格不足' : '弃掉领先'}：胜率约 ${Math.round(f.eAll * 100)}%，${f.type === 'price' ? '需要' : '只需'} ${Math.round(f.required * 100)}%`;
