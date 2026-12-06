import { QUESTIONS, QUESTION_MAP } from './questions.js';
import { latestByQuestion } from './engine.js';

// P2 metadata only: no changes to questions, evaluation or the attempts store.
export const ATTRIBUTION_TAGS = ['规则', '位置', '范围', '概率', '结果偏差', '情绪'];
export const TOPIC_ORDER = ['handRanking', 'position', 'odds', 'preflop'];
export const DIAGNOSTIC_ITEMS = [
  { questionId: 'HR01-b', category: '牌型识别' },
  { questionId: 'HR02-v', category: '牌型识别' },
  { questionId: 'PO01-v', category: '位置' },
  { questionId: 'OD01-b', category: '赔率' },
  { questionId: 'RF01-b', category: '下注流程' },
  { questionId: 'RF03-v', category: '下注流程' },
];
export const STAGE_POLICY = { minimumQuestions: 5, accuracyThreshold: 0.6, coverageTarget: 8 };

export function normalizeAttribution(selfNote = '', tags = []) {
  return {
    selfNote: String(selfNote).trim().slice(0, 1000),
    tags: ATTRIBUTION_TAGS.filter(tag => Array.isArray(tags) && tags.includes(tag)),
  };
}

export function diagnosisSummary(records, runId) {
  const answered = [...latestByQuestion(records.filter(r => r.diagnosis?.runId === runId)).values()];
  const mistakes = answered.filter(r => !r.feedback.objectivelyCorrect).map(r => ({
    questionId: r.questionId, topic: r.topic, category: r.diagnosis.category,
  }));
  const recommendedTopics = TOPIC_ORDER.filter(topic => mistakes.some(m => m.topic === topic));
  return { answeredCount: answered.length, total: DIAGNOSTIC_ITEMS.length,
    objectiveCorrect: answered.length - mistakes.length, mistakes,
    recommendedTopics: recommendedTopics.length ? recommendedTopics : ['preflop'] };
}

export function stageProgress(records, topic) {
  const topicQuestions = QUESTIONS.filter(q => q.topic === topic);
  const ids = new Set(topicQuestions.map(q => q.id));
  const latest = [...latestByQuestion(records.filter(r => r.topic === topic && ids.has(r.questionId))).values()];
  const uniqueQuestions = latest.length;
  const objectiveCorrect = latest.filter(r => r.feedback.objectivelyCorrect).length;
  const objectiveAccuracy = uniqueQuestions ? objectiveCorrect / uniqueQuestions : null;
  const coverageTarget = Math.min(STAGE_POLICY.coverageTarget, topicQuestions.length);
  const accuracyMet = uniqueQuestions >= STAGE_POLICY.minimumQuestions && objectiveAccuracy >= STAGE_POLICY.accuracyThreshold;
  const coverageMet = coverageTarget > 0 && uniqueQuestions >= coverageTarget;
  const index = TOPIC_ORDER.indexOf(topic);
  return { topic, eligible: accuracyMet || coverageMet,
    basis: accuracyMet ? 'accuracy' : coverageMet ? 'coverage' : null,
    uniqueQuestions, objectiveCorrect, objectiveAccuracy, ...STAGE_POLICY, coverageTarget,
    nextTopic: index >= 0 ? TOPIC_ORDER[index + 1] || null : null };
}

export function topicEntry(records, topic, mistakes = []) {
  const mistaken = mistakes.find(m => m.topic === topic && QUESTION_MAP.has(m.questionId));
  if (mistaken) return mistaken.questionId;
  const seen = new Set(records.map(r => r.questionId));
  const list = QUESTIONS.filter(q => q.topic === topic && !q.variant);
  return (list.find(q => !seen.has(q.id)) || list[0])?.id;
}
