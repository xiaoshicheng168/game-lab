import { SB_OPEN, BB_DEFEND, BB_VALUE_3BET, CONTINUE_VS_3BET, postflopAction } from './ai.js';
import { expandRange, comboKey } from './equity.js';
export const UTG_OPEN = ['22+','A2s+','A2o+','KTs+','QTs+','JTs','T9s','98s'];
export const UTG_DEFEND = ['22+','A2s+','A2o+','K9s+','KTo+','QTs+','JTs','T9s'];
export const OPEN_RANGES = { UTG: expandRange(UTG_OPEN), BTN: expandRange(SB_OPEN), SB: expandRange(SB_OPEN), BB: expandRange(BB_DEFEND) };
const sets = Object.fromEntries(Object.entries({ UTG_OPEN, UTG_DEFEND, SB_OPEN, BB_DEFEND, BB_VALUE_3BET, CONTINUE_VS_3BET }).map(([k, v]) => [k, new Set(expandRange(v).map(comboKey))]));
export function preflopAction({ position, hole, raiseCount, currentBet, legal }) {
  const has = key => sets[key].has(comboKey(hole));
  const choose = (action, reason, amount = null) => ({ action, reason, amount });
  const raise = (amount, reason) => legal.raise ? choose('raise', reason, Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, amount))) : choose(legal.call ? 'call' : 'check', `${reason}；无加注空间`);
  if (raiseCount === 0) {
    if (position === 'BB') return has('BB_VALUE_3BET') ? raise(4, 'BB 价值范围，加注到 4 BB') : choose('check', '无人加注，BB 过牌');
    return has(position === 'UTG' ? 'UTG_OPEN' : 'SB_OPEN') ? raise(position === 'SB' ? 3 : 2.5, `${position} 开池范围内`) : choose('fold', `${position} 开池范围外，弃牌`);
  }
  if (raiseCount === 1) {
    if (has('BB_VALUE_3BET')) return raise(Math.ceil(currentBet * 3 * 2) / 2, '价值范围，3bet 到开池额 × 3');
    return has(position === 'UTG' ? 'UTG_DEFEND' : 'BB_DEFEND') ? choose('call', '防守范围内，跟注') : choose('fold', '防守范围外，弃牌');
  }
  return has('CONTINUE_VS_3BET') ? choose('call', '99+ / AK，面对 3bet 继续') : choose('fold', '面对 3bet，范围外弃牌');
}
export function multiPostflopAction({ eAll, opponentCount, ...args }) {
  const decision = postflopAction({ ...args, equity: eAll ** (1 / opponentCount) });
  decision.reason = decision.reason.replace(/(?:河牌)?胜率约 \d+%/g, `${opponentCount + 1} 家胜率约 ${Math.round(eAll * 100)}%`);
  return decision;
}
