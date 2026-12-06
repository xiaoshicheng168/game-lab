import { APP_VERSION, summarize, describeDecision, fmt } from './engine.js';
import { BANK_VERSION, TOPICS, SOURCES, QUESTIONS } from './questions.js';
import { TOPIC_ORDER, stageProgress } from './learning.js';

export const COACH_BRIEF = '请作为 Game Theory Coach 阅读本报告：先区分客观错误、策略偏离和信息不足；结合题设、判断理由、信心与重复作答分析思维模式。策略参考不是 GTO 解，不将合法的不同策略直接判错。优先讨论高信心客观错误与重复卡点，再给出一个下一步练习建议。不要推断真实资金盈亏，也不要把样本内正确率当作实战水平。';

export function buildReport(records, storageMode = 'indexeddb') {
  return {
    format: 'poker-lab-coach-report', schemaVersion: 1, appVersion: APP_VERSION,
    bankVersion: BANK_VERSION, exportedAt: new Date().toISOString(), storageMode,
    units: 'BB（大盲，虚拟筹码）', coachBrief: COACH_BRIEF,
    scoringPolicy: { objective: '每次完整作答的客观检查全部通过才记一次正确；未将策略偏离混入客观错误。', strategy: '策略一致率排除信息不足题；参考由人工编写，非求解器。', review: '按每题最新一次记录计算，包含客观错误、规则拦截、策略待讨论、信息不足或低信心。', reasoning: '判断依据标签与理由原文保留，未进行自动语义评分。', diagnosis: '诊断是完整情境作答，与普通练习一起计入作答和覆盖统计；跳过未作答题不计数。', attribution: '自释与归因标签为学员自我报告，不评分，不修改决策反馈，也不表示真实输赢。', stage: '每方向按不同题最新客观结果：至少 5 题且通过率 ≥60%，或覆盖 min(8, 该方向总题数) 题。只提示与标记，覆盖达标不代表掌握。' },
    summary: summarize(records),
    byTopic: Object.fromEntries(Object.keys(TOPICS).map(topic => [topic, summarize(records.filter(r => r.topic === topic))])),
    stages: TOPIC_ORDER.map(topic => stageProgress(records, topic)),
    sources: SOURCES, attempts: [...records].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  };
}

const escapeMd = value => String(value ?? '').replace(/[\\`*_{}\[\]<>#|]/g, '\\$&');
const verdict = r => !r.feedback.objectivelyCorrect ? '客观错误' : r.feedback.strategyStatus === 'uncertain' ? '客观检查通过 · 信息不足' : r.feedback.strategyStatus === 'different' ? '客观检查通过 · 策略待讨论' : '客观检查通过 · 符合参考';

export function reportMarkdown(report) {
  const s = report.summary;
  const lines = [
    '# Poker-Lab 训练复盘', '', `导出时间：${report.exportedAt}  `, `应用版本：${report.appVersion} · 题库：${report.bankVersion} · 数据模式：${report.storageMode}`, '',
    '## 给 Game Theory Coach', '', report.coachBrief, '',
    '## 训练概览', '',
    `- 已作答 ${s.attempts} 次，覆盖 ${s.uniqueQuestions} / ${QUESTIONS.length} 题。`,
    `- 客观检查：${s.objectiveCorrect} / ${s.objectiveTotal} 次全部通过${s.objectiveAccuracy == null ? '（暂无数据）' : `（${fmt(s.objectiveAccuracy * 100)}%）`}。`,
    `- 策略参考一致：${s.strategyAligned} / ${s.strategyJudged} 次；信息不足 ${s.uncertain} 次另计。`,
    `- 当前待回顾 ${s.reviewCount} 题；高信心客观错误 ${s.highConfidenceErrors} 次；规则拦截 ${s.ruleInterceptions} 次。`,
    '', '说明：正确率按作答次数统计，含已提交的诊断题；跳过未作答题不计数。待回顾按每题最新记录统计。没有真实资金、实战胜率或盈利数据。理由、自释和标签不评分。', '',
    ...(report.stages ? ['## 阶段提示', '', report.scoringPolicy.stage, '', ...report.stages.map(h => `- ${TOPICS[h.topic]}：${h.eligible ? `可进入下一方向${h.nextTopic ? `「${TOPICS[h.nextTopic]}」` : '（可任选方向巩固）'}；${h.basis === 'accuracy' ? '客观通过率达标' : '覆盖题数达标，不代表掌握'}` : '继续积累练习'}。不同题 ${h.uniqueQuestions}，最新客观通过 ${h.objectiveCorrect} 题${h.objectiveAccuracy == null ? '' : `（${fmt(h.objectiveAccuracy * 100)}%）`}。`), ''] : []),
    '## 逐次记录', '',
  ];
  for (const [i, r] of report.attempts.entries()) {
    const q = r.questionSnapshot;
    lines.push(`### ${i + 1}. ${escapeMd(q.title)} · ${r.questionId}`, '',
      `- 时间：${r.createdAt}；会话：${r.sessionId}；记录：${r.id}`,
      `- 方向：${TOPICS[r.topic]}；题型：${r.variant ? '变式' : '基础'}；${q.change}`,
      `- 局面：${escapeMd(q.prompt)}`, `- 模型假设：${escapeMd(q.assumption)}`,
      `- 手牌：${q.hole.join(' ')}；公共牌：${q.board.join(' ') || '未发出'}；位置：${q.hero}。`,
      `- 当前底池（含对手下注）：${q.pot} BB；待跟注：${q.toCall} BB；你的剩余筹码：${q.stack} BB。`,
      `- 过程：${q.history.join(' → ') || '你第一个行动'}。`,
      `- 行动：${describeDecision(r.decision)}；信心：${r.decision.confidence} / 5；用时：${Math.round(r.durationMs / 1000)} 秒。`,
      `- 结果：${verdict(r)}；待回顾原因：${r.feedback.reviewReasons.join('、') || '无'}。`, '',
      ...(r.diagnosis ? [
        '**入门诊断**', '',
        `- 批次：${escapeMd(r.diagnosis.runId)}；${escapeMd(r.diagnosis.category)}；第 ${r.diagnosis.index} / ${r.diagnosis.total} 题；状态：${{ 'in-progress': '进行中', completed: '已完成', skipped: '已跳过余下题目' }[r.diagnosis.status]}。`,
        `- 本题误区方向：${TOPICS[r.diagnosis.mistakenTopic] || '无客观错误'}。`,
        ...(r.diagnosis.result ? [`- 截至本条已答 ${r.diagnosis.result.answeredCount} / ${r.diagnosis.result.total} 题；误区：${r.diagnosis.result.mistakes.map(m => `${escapeMd(m.questionId)} → ${TOPICS[m.topic]}`).join('、') || '无'}；建议先练：${r.diagnosis.result.recommendedTopics.map(t => TOPICS[t]).join('、')}。`] : []),
        ...(r.diagnosis.finishedAt ? [`- 结束时间：${r.diagnosis.finishedAt}。`] : []), '',
      ] : []),
      ...(Array.isArray(r.decision.reasonTags) && r.decision.reasonTags.length ? [`**判断依据（标签）**：${r.decision.reasonTags.map(escapeMd).join(' / ')}`, ''] : []),
      '**判断理由（原文）**', '', ...(String(r.decision.reason || '').trim() ? String(r.decision.reason).split('\n').map(line => `> ${escapeMd(line)}`) : ['> 未填写补充说明']), '',
      ...(r.attribution ? ['**自释与归因（学员自我报告，不参与评分）**', '', ...String(r.attribution.selfNote || '未填写自释').split('\n').map(line => `> ${escapeMd(line)}`), '', `归因标签：${r.attribution.tags.map(escapeMd).join(' / ') || '未选择'}。`, ''] : []),
      ...(r.stageHint?.eligible ? [`阶段标记（提交时）：可进入下一方向；${r.stageHint.basis === 'accuracy' ? '客观通过率达标' : '覆盖题数达标，不代表掌握'}；${r.stageHint.uniqueQuestions} 道不同题，客观通过 ${r.stageHint.objectiveCorrect} 题。`, ''] : []),
      '**客观检查**', '', ...r.feedback.checks.map(c => `- ${c.pass ? '通过' : '待纠正'}：${escapeMd(c.label)}；回答 ${escapeMd(c.received)}；参考 ${escapeMd(c.expected)}。${escapeMd(c.explanation)}`), '',
      '**策略与不确定性**', '', escapeMd(r.feedback.strategyExplanation), '',
      `合法性拦截：${r.validationEvents?.length || 0} 次。`,
      ...(r.validationEvents || []).map(e => `- ${e.at}：${escapeMd(e.message)}`), '',
    );
  }
  lines.push('## 使用边界与依据', '', '固定题库练习，不是完整对局或 GTO 求解器。给定权益是简化模型假设；策略应随对手范围、筹码和环境调整。报告由用户手动交给教练，不自动发送。', '', ...report.sources.map(s => `- [${s.title}](${s.url})`), '');
  return lines.join('\n');
}

export function downloadReport(records, format, storageMode) {
  const report = buildReport(records, storageMode);
  const body = format === 'json' ? JSON.stringify(report, null, 2) : reportMarkdown(report);
  const mime = format === 'json' ? 'application/json;charset=utf-8' : 'text/markdown;charset=utf-8';
  const blob = new Blob([body], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `poker-lab-${new Date().toISOString().replace(/[:.]/g, '-')}.${format === 'json' ? 'json' : 'md'}`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return { filename: a.download, size: blob.size };
}
