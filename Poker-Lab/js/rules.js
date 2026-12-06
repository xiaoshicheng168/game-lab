import { availableActions, validateAction } from './engine.js';
import { POSITIONS, QUESTION_MAP } from './questions.js';

// R1 teaching content is separate from the training bank and its attempts.
export const RULES_PROGRESS_KEY = 'poker-lab-v1:rules-progress';
export const CHAPTERS = [
  { id: 'positions', title: '牌桌与位置', topic: 'position' },
  { id: 'streets', title: '四轮下注', topic: 'handRanking' },
  { id: 'actions', title: '五个行动', topic: 'handRanking' },
  { id: 'hands', title: '十种牌型', topic: 'handRanking' },
  { id: 'equity', title: '概率与胜率', topic: 'odds' },
];
export const STREETS = [
  { id: 'preflop', name: '翻牌前', count: 0 }, { id: 'flop', name: '翻牌', count: 3 },
  { id: 'turn', name: '转牌', count: 4 }, { id: 'river', name: '河牌', count: 5 },
];
export const STREET_BOARD = ['Kd', '7c', '2h', '4h', '9c'];

export function actionOrder(stage, folded = []) {
  const order = stage === 'preflop' ? POSITIONS : ['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN'];
  return order.filter(position => !folded.includes(position));
}

export function positionTable(stage, active, folded = []) {
  return {
    hero: 'BTN', hole: ['As', 'Ah'], stage, board: stage === 'preflop' ? [] : STREET_BOARD.slice(0, 3),
    pot: stage === 'preflop' ? 1.5 : 6,
    seats: POSITIONS.map(position => ({
      position, stack: stage !== 'preflop' ? 99 : position === 'SB' ? 99.5 : position === 'BB' ? 99 : 100,
      status: folded.includes(position) ? 'folded' : 'waiting',
      label: folded.includes(position) ? '已弃牌' : position === active ? '当前行动' : position === 'SB' ? '小盲 0.5 BB' : position === 'BB' ? '大盲 1 BB' : '等待行动',
    })),
  };
}

export const ACTION_SCENARIOS = [
  { id: 'unopened', title: '无人下注', questionId: 'RF03-b', description: '本轮尚无人下注，你无需补筹码。' },
  { id: 'facing-bet', title: '面对下注', questionId: 'RF03-v', description: '对手已下注，轮到你回应。' },
  { id: 'big-blind', title: '大盲无人加注', questionId: 'RF04-b', description: '你已贴 1 BB，其他玩家只跟到 1 BB；贴盲也是本轮投入。' },
  { id: 'big-blind-raised', title: '大盲面对加注', questionId: 'RF04-v', description: '你已贴 1 BB，但对手加注到 3 BB，仍需补筹码。' },
].map(item => ({ ...item, situation: QUESTION_MAP.get(item.questionId) }));

// Both the availability and the complete size validation come from engine.js.
export function inspectAction(situation, action, amount) {
  return { available: availableActions(situation), validation: validateAction(situation, { action, amount }) };
}

export const HAND_RANKINGS = [
  { name: '皇家同花顺', cards: ['As', 'Ks', 'Qs', 'Js', 'Ts'], explanation: '同花色的 A、K、Q、J、10，是最大的同花顺。' },
  { name: '同花顺', cards: ['Ks', 'Qs', 'Js', 'Ts', '9s'], explanation: '五张连续点数且同花色；此档示例不含皇家同花顺。' },
  { name: '四条', cards: ['Ah', 'Ad', 'Ac', 'As', 'Kh'], explanation: '四张同点数，加一张踢脚牌。' },
  { name: '葫芦', cards: ['Kh', 'Kd', '2c', '2s', '2h'], explanation: '三条加一对；先比三条的点数。' },
  { name: '同花', cards: ['Ah', 'Kh', 'Qh', 'Jh', '9h'], explanation: '五张同花色但不连续，按点数逐张比较。' },
  { name: '顺子', cards: ['Ah', 'Kh', 'Qd', 'Jh', 'Th'], explanation: '五张连续点数；A 也可用于 A、2、3、4、5 的最小顺子。' },
  { name: '三条', cards: ['Qs', 'Qh', 'Qd', '7c', '2s'], explanation: '三张同点数，加两张不同点数的牌。' },
  { name: '两对', cards: ['Qs', 'Qh', '7d', '7c', '2s'], explanation: '两组对子，加一张踢脚牌；先比大对，再比小对。' },
  { name: '一对', cards: ['Ad', 'Ah', '7c', '6s', '2d'], explanation: '一组对子，加三张不同点数的牌。' },
  { name: '高牌', cards: ['As', 'Jd', '9c', '5h', '2s'], explanation: '没有组成以上牌型，按点数从大到小逐张比较。' },
];
// A fixed teaching example, independently checked over all 21 subsets by run-r1.
export const SEVEN_EXAMPLE = {
  hole: ['Ah', 'Ad'], board: ['Ac', 'As', 'Kh', '7d', '2s'],
  best: ['Ah', 'Ad', 'Ac', 'As', 'Kh'], name: '四条',
  explanation: '四张 A 加 K 踢脚牌组成最强五张；7♦ 和 2♠ 不入选。',
};

// Approved strings from the current 2026-11-28 TASK.md; never reformat equities.
export const EQUITY_BOUNDARIES = [
  '胜率（equity）= 在当前已知信息下赢下底池的概率',
  '「vs 随机手牌」是一个 unrealistic 的假设：真实对手会弃掉垃圾牌，留下的都比随机强',
  '胜率随 三个变量 变化：人数、对手范围、公共牌',
];
export const STARTING_HANDS = [
  ['AA', '85.2'], ['KK', '82.4'], ['QQ', '79.8'], ['JJ', '77.5'], ['TT', '75.0'],
  ['99', '72.1'], ['88', '69.2'], ['AKs', '66.9'], ['AQs', '66.2'], ['AKo', '65.4'],
];
export const STARTING_SCOPE = '单挑 · 翻牌前 · vs 随机手牌';
export const STARTING_LIMIT = '此表仅回答『单挑、翻牌前、对随机手牌』一种情形，不是决策计算器。';
export const EQUITY_DEMOS = [
  {
    id: 'A', title: 'AA vs KK', matchup: 'A♠A♥ vs K♠K♥', hero: ['As', 'Ah'], villain: ['Ks', 'Kh'],
    board: ['Kd', '7c', '2h', '4h', '9c'], equities: ['82.6%', '8.6%', '4.5%', '0.0%'],
    readings: ['翻牌前，AA 领先 KK；后续公共牌会改变局面。', '翻牌对手中暗三条（K♦），一手牌没变，胜率从 82.6% 掉到 8.6%', '转牌 4♥，对手仍是三条 K；只剩河牌待发。', '河牌 9♣，对手三条 K 胜出，牌面已确定。'],
  },
  {
    id: 'B', title: 'AA vs 76s', matchup: 'A♠A♥ vs 7♠6♠', hero: ['As', 'Ah'], villain: ['7s', '6s'],
    board: ['7h', '8s', '9s', '2d', '3h'], equities: ['78.1%', '38.5%', '56.8%', '100%'],
    readings: ['翻牌前，AA 领先同花连张；公共牌尚未发出。', '翻牌对手拿到顺子听牌+同花听牌，被压到 38.5%', '转牌一张废牌，对手没成，回升到 56.8%', '河牌 3♥，对手的听牌未完成，AA 胜出。'],
  },
  {
    id: 'C', title: 'AKs vs QQ', matchup: 'A♠K♠ vs Q♠Q♥', hero: ['As', 'Ks'], villain: ['Qs', 'Qh'],
    board: [], equities: ['45.9%'], readings: ['AKs 对 QQ 是接近抛硬币的经典局面'],
  },
];
export const PEOPLE_EQUITIES = [{ opponents: 1, equity: '85.2%' }, { opponents: 2, equity: '73.5%' }, { opponents: 3, equity: '63.7%' }, { opponents: 5, equity: '49.3%' }];
export const PEOPLE_EQUITY_NOTE = '1 家为精确枚举值 85.2%；2、3、5 家为 15 万次蒙特卡洛估计，误差约 ±0.3%。';
export const PEOPLE_READING = '6 人桌全下时，最强起手牌也只有约 49%——接近抛硬币。';
export const EQUITY_SOURCE = '上述胜率为精确枚举计算所得（翻牌前为全部 1,712,304 种公共牌组合穷举；翻牌后为剩余牌穷举；人数影响为 15 万次蒙特卡洛）。不是估算，也不是 Solver。';

const quiz = (id, prompt, options, answer, explanation) => ({ id, prompt, options, answer, explanation });
export const QUIZZES = {
  positions: [
    quiz('first-preflop', '翻牌前，谁第一个行动？', ['UTG 枪口位', 'SB 小盲位', 'BB 大盲位'], 'UTG 枪口位', '贴盲在先，翻牌前从大盲左侧的 UTG 开始行动。'),
    quiz('first-postflop', '翻牌后，六人都仍在局中，谁第一个行动？', ['BTN 按钮位', 'SB 小盲位', 'UTG 枪口位'], 'SB 小盲位', '从按钮左侧仍在局中的玩家开始；本题小盲仍在局中。'),
  ],
  streets: [
    quiz('river-count', '河牌时共有几张公共牌？', ['3 张', '4 张', '5 张'], '5 张', '公共牌依次为 0、3、4、5 张。'),
    quiz('turn-card', '转牌是第几张公共牌？', ['第 2 张', '第 4 张', '第 5 张'], '第 4 张', '翻牌先发三张，转牌再发第四张。'),
  ],
  actions: [
    quiz('no-bet', '无人下注且筹码充足、允许下注时，哪些动作合法？', ['弃牌、过牌、下注', '过牌、跟注、加注', '跟注、下注、加注'], '弃牌、过牌、下注', '无需补筹码可过牌；无人下注可下注。引擎也允许弃牌，但合法不代表建议这么做。'),
    quiz('facing-check', '面对下注且仍需补筹码，能否过牌？', ['可以', '不可以'], '不可以', '尚需补筹码时不能过牌，应在合法选项中回应。'),
    quiz('blind-check', '大盲已贴 1 BB，一定可以免费过牌吗？', ['一定可以', '仅当无需再补筹码', '永远不可以'], '仅当无需再补筹码', '无人加注时可过牌；面对加注后仍需补差额，不能免费过牌。'),
  ],
  hands: [
    quiz('largest', '最大的牌型是哪一种？', ['四条', '皇家同花顺', '葫芦'], '皇家同花顺', '皇家同花顺位于十档牌型的第一档。'),
    quiz('flush-straight', '同花与顺子相比，哪种更大？', ['同花', '顺子'], '同花', '同花在顺子之上。'),
    quiz('seven-five', '两张手牌加五张公共牌，最终用几张比大小？', ['必须用全部 7 张', '最强的 5 张', '只用 2 张手牌'], '最强的 5 张', '从七张里选最强五张，可以使用零张、一张或两张手牌。'),
  ],
  equity: [
    quiz('variables', '胜率会随哪三个变量变化？', ['人数、对手范围、公共牌', '只看自己的两张手牌', '只看上一手输赢'], '人数、对手范围、公共牌', '人数、对手范围和公共牌共同改变当前胜率。'),
    quiz('random-table', '「vs 随机手牌」的表能直接当作决策依据吗？', ['能，胜率高就该打', '不能，真实范围和局面会变'], '不能，真实范围和局面会变', STARTING_LIMIT),
  ],
};

export function gradeQuiz(chapter, selections) {
  const questions = QUIZZES[chapter];
  if (!questions) throw new Error('未知规则章节。');
  const answers = {};
  for (const q of questions) {
    const answer = selections[q.id];
    if (q.options.includes(answer)) answers[q.id] = { answer, correct: answer === q.answer };
  }
  const answered = Object.keys(answers).length, correct = Object.values(answers).filter(a => a.correct).length;
  return { answers, answered, correct, completed: answered === questions.length && correct === questions.length };
}

export function createRulesProgress({ key = RULES_PROGRESS_KEY, getStorage = () => globalThis.localStorage } = {}) {
  let progress = { version: 1, chapters: {} }, persistent = true;
  try {
    const stored = JSON.parse(getStorage().getItem(key) || 'null');
    if (stored?.version === 1) for (const { id } of CHAPTERS) {
      const answers = stored.chapters?.[id]?.answers;
      if (answers && typeof answers === 'object') progress.chapters[id] = gradeQuiz(id, Object.fromEntries(Object.entries(answers).map(([qid, result]) => [qid, result?.answer])));
    }
  } catch { persistent = false; }
  return {
    get progress() { return progress; }, get persistent() { return persistent; }, key,
    submit(chapter, selections) {
      const result = gradeQuiz(chapter, selections);
      if (result.answered !== QUIZZES[chapter].length) throw new Error('请先回答本节全部小测。');
      progress = { ...progress, chapters: { ...progress.chapters, [chapter]: result } };
      try { getStorage().setItem(key, JSON.stringify(progress)); persistent = true; }
      catch { persistent = false; }
      return result;
    },
  };
}
