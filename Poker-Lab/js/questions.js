export const BANK_VERSION = '1.1.0';
export const TOPICS = { preflop: '翻前决策', position: '位置意识', odds: '底池赔率', handRanking: '规则与牌型' };
export const POSITIONS = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
export const POSITION_NAMES = { UTG: '枪口位', HJ: '劫位', CO: '关煞位', BTN: '按钮位', SB: '小盲位', BB: '大盲位' };
export const SOURCES = [
  { title: 'PokerStars Learn · 德州扑克规则', url: 'https://www.pokerstars.com/poker/learn/lesson/texas-holdem-rules/' },
  { title: 'PokerStars Learn · 位置', url: 'https://www.pokerstars.com/poker/learn/lesson/position/' },
  { title: 'PokerStars Learn · 底池赔率', url: 'https://www.pokerstars.com/poker/learn/lesson/pot-odds/' },
  { title: 'PokerStars · 牌型与同型比较', url: 'https://www.pokerstars.com/poker/games/rules/hand-rankings/' },
  { title: 'PokerStars · 德州扑克下注流程与行动', url: 'https://www.pokerstars.com/poker/games/texas-holdem/' },
];

const numeric = (label, answer, unit = 'BB', explanation = '') => ({ type: 'number', label, answer, unit, tolerance: unit === '%' ? 0.15 : 0.001, explanation });
const choice = (label, options, answer, explanation) => ({ type: 'choice', label, options, answer, explanation });
const strategy = (actions, explanation, sizing = null, uncertain = false) => ({ actions, explanation, sizing, uncertain });

function openingSeats(hero) {
  return POSITIONS.map((position, i) => ({
    position,
    stack: position === 'SB' ? 99.5 : position === 'BB' ? 99 : 100,
    committed: position === 'SB' ? 0.5 : position === 'BB' ? 1 : 0,
    status: i < POSITIONS.indexOf(hero) ? 'folded' : 'waiting',
    label: i < POSITIONS.indexOf(hero) ? '已弃牌' : position === 'SB' ? '小盲 0.5' : position === 'BB' ? '大盲 1' : '等待行动',
  }));
}
function seatsWith(hero, changes) {
  return openingSeats(hero).map(s => ({ ...s, ...(changes[s.position] || {}) }));
}
function make(data) {
  const heroCommitted = data.hero === 'SB' ? 0.5 : data.hero === 'BB' ? 1 : 0;
  const q = {
    stage: 'preflop', board: [], pot: 1.5, currentBet: 1, heroCommitted,
    stack: 100 - heroCommitted, minRaiseTo: 2, raiseAllowed: true,
    assumption: '六人无限注德州扑克；盲注 0.5 / 1 BB，无前注、无抽水。筹码为虚拟筹码。',
    history: POSITIONS.slice(0, POSITIONS.indexOf(data.hero)).map(p => `${p} 弃牌`),
    seats: openingSeats(data.hero), ...data,
  };
  q.toCall = q.currentBet - q.heroCommitted;
  q.maxRaiseTo = q.heroCommitted + q.stack;
  q.id = `${q.family}-${q.variant ? 'v' : 'b'}`;
  q.pairId = `${q.family}-${q.variant ? 'b' : 'v'}`;
  q.seats = q.seats.map(s => s.position === q.hero ? { ...s, stack: q.stack, committed: q.heroCommitted, status: 'hero', label: '轮到你行动' } : s);
  return q;
}

const pf1 = {
  family: 'PF01', topic: 'preflop', hero: 'UTG', focus: '起手牌选择',
  objective: numeric('当前合法的最小加注总额是多少？', 2, 'BB', '大盲为 1 BB，尚无人加注；完整加注至少增加 1 BB，因此最小加注到 2 BB。'),
};
const pf2 = {
  family: 'PF02', topic: 'preflop', hero: 'BB', hole: ['Js', '6d'], focus: '免费过牌与跟注成本',
  // H1-4：补上起始筹码口径，桌面上的 99 BB 才能被反推为「100 减去已投入的 1 BB」。
};
const pf3 = {
  family: 'PF03', topic: 'preflop', hero: 'BTN', hole: ['Ah', 'Jc'], focus: '面对再加注',
  pot: 13.5, currentBet: 10, heroCommitted: 2.5, stack: 97.5, minRaiseTo: 17.5,
  history: ['UTG、HJ、CO 弃牌', '你在 BTN 加注到 2.5 BB', 'SB 再加注到 10 BB', 'BB 弃牌'],
  seats: seatsWith('BTN', { SB: { stack: 90, committed: 10, label: '再加注 10', status: 'active' }, BB: { label: '已弃牌', status: 'folded' } }),
  objective: numeric('面对再加注，你还需补多少筹码才能跟注？', 7.5, 'BB', '已投入的 2.5 BB 计入跟注总额，所以本次需补 10 − 2.5 = 7.5 BB。'),
};
const po1 = { family: 'PO01', topic: 'position', hole: ['Ks', 'Ts'], focus: '绝对位置与相对位置' };
const po2 = { family: 'PO02', topic: 'position', hole: ['Qd', 'Jd'], focus: '身后还有谁' };
const po3 = { family: 'PO03', topic: 'position', hole: ['As', '7s'], focus: '翻前与翻后的顺序' };

function odds(data) {
  const { beforePot, bet, equity } = data;
  return make({
    topic: 'odds', hero: 'BTN', stage: 'river', heroCommitted: 0, stack: 90,
    pot: beforePot + bet, currentBet: bet, minRaiseTo: bet * 2, raiseAllowed: false,
    focus: '跟注价格与权益',
    assumption: '单挑、对手已全下，跟注后直接发完牌并摊牌；无抽水、无平局，不考虑未来下注。给定权益是练习假设，不是软件算牌结果。',
    history: [`本轮下注前底池 ${beforePot} BB`, `BB 将剩余 ${bet} BB 全下`, '轮到 BTN（你）决策'],
    seats: POSITIONS.map(position => ({ position, stack: position === 'BB' ? 0 : 90, committed: position === 'BB' ? bet : 0, status: position === 'BB' ? 'allin' : 'folded', label: position === 'BB' ? `全下 ${bet}` : '已弃牌' })),
    objective: numeric('跟注至少需要多少权益才能盈亏平衡？', bet / (beforePot + 2 * bet) * 100, '%', `跟注成本 ÷ 跟注后的总底池 = ${bet} ÷ (${beforePot + bet} + ${bet})。桌面底池已包含对手下注，不要重复加一次。`),
    objectiveActions: equity == null ? null : [equity > bet / (beforePot + 2 * bet) ? 'call' : 'fold'],
    ...data,
  });
}

// P1 is a knowledge exercise. All legal actions are accepted as aligned;
// the unique choice answer checks the rule, without inventing a strategy verdict.
function rules(data) {
  const stage = data.stage || 'river';
  const street = { flop: '翻牌', turn: '转牌', river: '河牌' }[stage];
  const q = make({
    topic: 'handRanking', hero: 'BTN', stage, pot: 4.5, currentBet: 0,
    heroCommitted: 0, stack: 98, minRaiseTo: 1, raiseAllowed: true,
    assumption: '六人无限注德州扑克；盲注 0.5 / 1 BB，无前注、无抽水，全部为虚拟筹码。本题只考规则，动作区任选合法动作。比较题里的甲、乙、丙是独立的五张牌示例，不是同桌对手的暗牌；花色不分大小。',
    history: ['UTG、HJ、CO 弃牌', 'BTN 加注到 2 BB；SB 弃牌，BB 跟注', ...(stage === 'turn' || stage === 'river' ? ['翻牌双方过牌'] : []), ...(stage === 'river' ? ['转牌双方过牌'] : []), `${street} BB 过牌`],
    seats: seatsWith('BTN', { SB: { status: 'folded', committed: 0, label: '已弃牌' }, BB: { status: 'active', stack: 98, committed: 0, label: '过牌' } }),
    ...data,
  });
  // These added scenarios all have chips and an open right to bet/raise.
  const actions = q.currentBet === 0 ? ['check', 'bet', 'fold'] : q.toCall === 0 ? ['check', 'raise', 'fold'] : ['call', 'raise', 'fold'];
  q.strategy = strategy(actions, `${q.objective.explanation} 本题不比较行动收益；任一合法动作都记为与参考一致，知识题按唯一答案判定。`);
  return q;
}

const rulesPreflop = {
  hero: 'UTG', stage: 'preflop', board: [], pot: 1.5, currentBet: 1,
  heroCommitted: 0, stack: 100, minRaiseTo: 2,
  history: ['SB 先贴小盲 0.5 BB', 'BB 先贴大盲 1 BB', '发完手牌，轮到 UTG 首先行动'],
  seats: openingSeats('UTG'),
};
const rulesBigBlind = {
  hero: 'BB', stage: 'preflop', board: [], heroCommitted: 1, stack: 99,
  hole: ['Js', '6d'], focus: '盲注也是本轮投入',
};

export const QUESTIONS = [
  make({ ...pf1, variant: false, title: '第一枪，如何入池？', hero: 'UTG', hole: ['As', 'Qs'],
    prompt: '你在枪口位，第一个行动。100 BB 深度，持 A♠ Q♠。选择行动，并说明你为什么愿意或不愿意入池。',
    change: '基础：同花大牌，前位先行动。',
    strategy: strategy(['raise'], 'AQs 具有较强牌力和同花潜力。本题参考主动加注入池，控制开池尺寸，并为身后再加注预留计划。', [2, 3]),
  }),
  make({ ...pf1, variant: true, title: '同一位置，换一手牌', hero: 'UTG', hole: ['7s', '2d'],
    prompt: '位置、筹码和盲注不变，只把手牌换成 7♠ 2♦。你仍是第一个行动。现在怎么选？',
    change: '变化：AQs → 72o；位置和筹码不变。',
    strategy: strategy(['fold'], '72o 缺少高牌、连张与同花潜力，前位身后还有五人。本题参考弃牌，避免为弱牌支付入池成本。'),
  }),
  make({ ...pf2,
  assumption: '六人无限注德州扑克；每人起始 100 BB；盲注 0.5 / 1 BB，无前注、无抽水。桌面座位上的数字是「剩余筹码」，已扣除本人投入底池的部分。筹码为虚拟筹码。',
    variant: false, title: '大盲位的免费机会', pot: 2.5,
    prompt: '前面弃到 BTN，BTN 跟入 1 BB，SB 弃牌。你在 BB 持 J♠ 6♦，无人加注。',
    change: '基础：BTN 仅跟入，大盲无需补筹码。',
    history: ['UTG、HJ、CO 弃牌', 'BTN 跟入 1 BB', 'SB 弃牌'],
    seats: seatsWith('BB', { BTN: { stack: 99, committed: 1, label: '跟入 1', status: 'active' } }),
    objective: numeric('继续这手牌，最少还需投入多少筹码？', 0, 'BB', '你已经支付 1 BB，与当前最高投入相同，可以免费过牌。'),
    strategy: strategy(['check'], '可免费进入翻牌时，J6o 通常不必弃牌，也不需要把底池放大。过牌保留筹码与后续选择。'),
  }),
  make({ ...pf2, variant: true, title: '免费机会消失了', pot: 4.5, currentBet: 3, minRaiseTo: 5,
    prompt: '同样是 J♠ 6♦，但这次 BTN 加注到 3 BB，SB 弃牌。你在大盲位。',
    change: '变化：BTN 从跟入 1 BB 改为加注到 3 BB。',
    history: ['UTG、HJ、CO 弃牌', 'BTN 加注到 3 BB', 'SB 弃牌'],
    seats: seatsWith('BB', { BTN: { stack: 97, committed: 3, label: '加注 3', status: 'active' } }),
    objective: numeric('现在跟注需要补多少筹码？', 2, 'BB', '3 − 已投入的 1 = 2 BB；面对未匹配的下注不能过牌。'),
    strategy: strategy(['fold'], '面对 3 BB 开池，J6o 在不利位置下可玩性较弱。本题参考弃牌；真实防守范围还会随对手开池范围和抽水变化。'),
  }),
  make({ ...pf3, variant: false, title: 'AJo 遇到紧手再加注',
    prompt: '你在按钮位以 A♥ J♣ 开池，SB 再加注到 10 BB。题设给定：SB 的再加注范围偏紧，以 QQ+、AK 为主。',
    change: '基础：给定对手较紧的范围。',
    strategy: strategy(['fold'], 'AJo 容易被这个偏紧范围支配。本题参考弃牌；“有一张 A”本身不足以支持继续投入。'),
  }),
  make({ ...pf3, variant: true, title: '去掉读牌，结论还成立吗？',
    prompt: '同样的 A♥ J♣、位置与下注尺寸。这次没有 SB 的历史样本，也不知道其再加注范围。写下你的选择与最想补充的信息。',
    change: '变化：撤去“对手范围偏紧”这一信息。',
    strategy: strategy(['fold', 'call', 'raise'], '仅凭一次再加注无法确定对手范围。可以选择保守弃牌，但不能把弃牌或继续宣布为唯一最优。应补充对手频率、范围与翻后倾向。', null, true),
  }),
  make({ ...po1, variant: false, hero: 'BTN', title: '按钮位，信息的优势',
    prompt: '前面全部弃牌，你在 BTN 持 K♠ T♠，SB 与 BB 尚未行动。考虑盲位跟注后的位置。',
    change: '基础：BTN 首先入池。',
    objective: choice('若只有盲位跟注，翻后你处于什么位置？', [{ value: 'ip', label: '有利位置 · 后行动' }, { value: 'oop', label: '不利位置 · 先行动' }, { value: 'unknown', label: '无法判断' }], 'ip', '按钮位在翻后相对所有仍在局中的玩家最后行动。'),
    strategy: strategy(['raise'], 'KTs 在按钮位具备可玩性，且翻后拥有信息优势。本题参考小尺寸开池。', [2, 2.5]),
  }),
  make({ ...po1, variant: true, hero: 'SB', title: '同样的牌，小盲位的代价',
    prompt: '前面全部弃牌，你在 SB 持 K♠ T♠，只剩 BB。手牌不变，但翻后行动顺序改变了。',
    change: '变化：BTN → SB。',
    objective: choice('若 BB 跟注，翻后你处于什么位置？', [{ value: 'ip', label: '有利位置 · 后行动' }, { value: 'oop', label: '不利位置 · 先行动' }, { value: 'unknown', label: '无法判断' }], 'oop', '小盲在翻后先于大盲行动；翻前接近最后行动不代表翻后有位置。'),
    strategy: strategy(['raise'], '本题采用简化的加注或弃牌框架，参考加注到 3–4 BB。小盲跟入也存在于一些完整策略中，所以偏离参考不等于规则错误。', [3, 4]),
  }),
  make({ ...po2, variant: false, hero: 'CO', title: '关煞位身后的那个人',
    prompt: 'UTG、HJ 弃牌。你在 CO 持 Q♦ J♦，准备决定是否入池。',
    change: '基础：CO 行动，BTN 尚未表态。',
    objective: choice('谁尚未行动，且跟入后翻后会对你有位置？', [{ value: 'BTN', label: 'BTN · 按钮位' }, { value: 'SB', label: 'SB · 小盲位' }, { value: 'BB', label: 'BB · 大盲位' }], 'BTN', 'CO 虽是后位，BTN 仍可跟注或再加注，并在翻后比 CO 更晚行动。'),
    strategy: strategy(['raise'], 'QJs 适合作为后位开池候选。本题参考加注，同时注意按钮位尚未表态。', [2, 3]),
  }),
  make({ ...po2, variant: true, hero: 'BTN', title: '再向后移动一个座位',
    prompt: '前面全部弃牌。你在 BTN 持 Q♦ J♦，只有两个盲位还没行动。',
    change: '变化：CO → BTN。',
    objective: choice('谁尚未行动，且跟入后翻后会对你有位置？', [{ value: 'none', label: '没有人' }, { value: 'SB', label: 'SB · 小盲位' }, { value: 'BB', label: 'BB · 大盲位' }], 'none', '按钮位在翻后最后行动，两个盲位都无法在翻后对按钮位拥有位置。'),
    strategy: strategy(['raise'], 'QJs 在按钮位可以主动开池；更好的位置有助于后续决策，但并不保证赢下底池。', [2, 2.5]),
  }),
  make({ ...po3, variant: false, hero: 'BB', title: '翻前最后，翻后也最后？', pot: 4, currentBet: 2.5, minRaiseTo: 4,
    prompt: 'BTN 加注到 2.5 BB，SB 弃牌。你在 BB 持 A♠ 7♠。如果你跟注，将与 BTN 单挑。',
    change: '基础：大盲面对按钮位开池。',
    history: ['UTG、HJ、CO 弃牌', 'BTN 加注到 2.5 BB', 'SB 弃牌'],
    seats: seatsWith('BB', { BTN: { stack: 97.5, committed: 2.5, label: '加注 2.5', status: 'active' } }),
    objective: choice('如果你跟注，翻牌圈谁先行动？', [{ value: 'BB', label: 'BB · 你' }, { value: 'BTN', label: 'BTN · 对手' }, { value: 'depends', label: '由翻牌决定' }], 'BB', '翻后从按钮左侧仍在局中的玩家开始，BB 先于 BTN 行动，和翻牌牌面无关。'),
    strategy: strategy(['call', 'raise'], '面对按钮位开池，A7s 可考虑跟注防守；一些范围也会将它用于再加注。参考允许两种动作，加注参考 9–11 BB。', [9, 11]),
  }),
  make({ ...po3, variant: true, hero: 'BTN', title: '翻牌之后，位置兑现', stage: 'flop', board: ['Kh', '8d', '2c'], pot: 5.5, currentBet: 0, heroCommitted: 0, stack: 97.5, minRaiseTo: 1,
    prompt: '你在 BTN 用 A♠ 7♠ 开池到 2.5 BB，BB 跟注。翻牌 K♥ 8♦ 2♣，BB 已过牌，轮到你。',
    change: '变化：你坐在 BTN，观察到 BB 的翻牌行动。',
    history: ['UTG、HJ、CO 弃牌', '你在 BTN 加注到 2.5 BB', 'SB 弃牌，BB 跟注', '翻牌后 BB 过牌'],
    seats: seatsWith('BTN', { SB: { status: 'folded', committed: 0, label: '已弃牌' }, BB: { status: 'active', stack: 97.5, committed: 0, label: '过牌' } }),
    objective: choice('这一手的翻牌圈，谁最先行动？', [{ value: 'BB', label: 'BB · 对手' }, { value: 'BTN', label: 'BTN · 你' }, { value: 'depends', label: '由手牌决定' }], 'BB', 'BB 先行动并过牌，因此 BTN 可以利用这条信息再决定过牌或下注。'),
    strategy: strategy(['check', 'bet'], '在这个简化牌面，保留摊牌价值的过牌和部分小额持续下注都有策略依据。参考接受过牌或 1.5–2 BB 下注，不声称具体混合频率。', [1.5, 2]),
  }),
  odds({ family: 'OD01', variant: false, title: '半池下注的价格', hole: ['As', 'Qd'], board: ['Ah', '9c', '7d', '4s', '2h'], beforePot: 20, bet: 10, equity: 0.30,
    prompt: '河牌，下注前底池 20 BB，对手全下 10 BB。题设固定你的权益为 30%。先算门槛，再做决定。',
    change: '基础：半池全下，给定权益 30%。',
    strategy: strategy(['call'], '在题设的固定权益和无后续下注模型下，跟注 EV = 30% × 40 − 10 = +2 BB。实际牌局仍需自己估计对手范围。'),
  }),
  odds({ family: 'OD01', variant: true, title: '价格变了，决定呢？', hole: ['As', 'Qd'], board: ['Ah', '9c', '7d', '4s', '2h'], beforePot: 20, bet: 20, equity: 0.30,
    prompt: '同样的手牌、牌面和 30% 给定权益，对手改为全下 20 BB。下注前底池仍为 20 BB。',
    change: '变化：对手全下从 10 BB 增至 20 BB。',
    strategy: strategy(['fold'], '门槛升至约 33.3%。固定 30% 权益下，跟注 EV = 30% × 60 − 20 = −2 BB，模型内参考弃牌。'),
  }),
  odds({ family: 'OD02', variant: false, title: '只剩一张牌的听花', stage: 'turn', hole: ['Ah', 'Qh'], board: ['Kh', '7h', '2c', '9d'], beforePot: 20, bet: 10, equity: 9 / 46,
    prompt: '转牌面对全下 10 BB，下注前底池 20 BB。假设 46 张未知牌中恰好 9 张红桃能让你获胜，其余都输；只剩一张河牌。',
    change: '基础：9 个干净补牌，仅看一张河牌。',
    strategy: strategy(['fold'], '按题设，权益 = 9 / 46 ≈ 19.6%，低于 25% 门槛。对手已全下，没有未来下注可提供隐含赔率。不要把看两张牌的概率用于这里。'),
  }),
  odds({ family: 'OD02', variant: true, title: '听牌也要看价格', stage: 'turn', hole: ['Ah', 'Qh'], board: ['Kh', '7h', '2c', '9d'], beforePot: 20, bet: 5, equity: 9 / 46,
    prompt: '同样的转牌听花和 9 / 46 权益假设。下注前底池仍为 20 BB，但对手只剩 5 BB 并全下。',
    change: '变化：全下金额从 10 BB 降至 5 BB。',
    strategy: strategy(['call'], '门槛降到约 16.7%，低于题设的约 19.6% 权益。固定模型内跟注具有正期望；听牌不是一律跟注或一律弃牌。'),
  }),
  odds({ family: 'OD03', variant: false, title: '抓诈唬的最低门槛', hole: ['Qs', 'Qc'], board: ['As', '9d', '7c', '4h', '2d'], beforePot: 30, bet: 15, equity: 0.20,
    prompt: '河牌你持 QQ，下注前底池 30 BB，对手全下 15 BB。题设假定对其范围的权益恰为 20%。',
    change: '基础：给定 20% 权益。',
    strategy: strategy(['fold'], '需要 25% 权益，而题设只有 20%。模型内跟注 EV = 20% × 60 − 15 = −3 BB，参考弃牌。'),
  }),
  odds({ family: 'OD03', variant: true, title: '算得出价格，猜不出范围', hole: ['Qs', 'Qc'], board: ['As', '9d', '7c', '4h', '2d'], beforePot: 30, bet: 15, equity: null,
    prompt: '同样的 QQ、河牌牌面和下注。这次没有权益估计，也没有对手的诈唬频率。算出门槛后，记录你的选择和缺失的信息。',
    change: '变化：撤去权益估计，保留全部公开信息。',
    strategy: strategy(['fold', 'call'], '25% 是价格门槛，不是这手牌的实际胜率。缺少对手范围时，无法仅凭底池赔率断言跟注或弃牌更好。你的判断应写明假设。', null, true),
  }),
  rules({ family: 'HR01', variant: false, title: '最大的牌型在公共牌上', focus: '皇家同花顺与十种牌型顺序',
    hole: ['7c', '2d'], board: ['As', 'Ks', 'Qs', 'Js', 'Ts'],
    prompt: '公共牌为 A♠ K♠ Q♠ J♠ 10♠，你的手牌为 7♣ 2♦。从七张中选五张，最强牌型是什么？它在十种牌型中排第几？',
    change: '基础：最强五张全部来自公共牌，可不使用手牌。',
    objective: choice('最强牌型及其排名是？', [
      { value: 'royal', label: '皇家同花顺；第一，最大牌型' },
      { value: 'flush', label: '同花；第五' },
      { value: 'straight', label: '顺子；第六' },
    ], 'royal', 'A♠ K♠ Q♠ J♠ 10♠ 是皇家同花顺，也是 A 顶同花顺。由大到小：皇家同花顺 > 同花顺（非皇家）> 四条 > 葫芦 > 同花 > 顺子 > 三条 > 两对 > 一对 > 高牌；可以使用 0、1 或 2 张手牌组成最强五张。'),
  }),
  rules({ family: 'HR01', variant: true, title: '差一张 A，还是皇家吗？', focus: '同花顺识别',
    hole: ['9s', '2d'], board: ['Ks', 'Qs', 'Js', 'Ts', '3c'],
    prompt: '你持 9♠ 2♦，公共牌 K♠ Q♠ J♠ 10♠ 3♣。选出最强五张和牌型。',
    change: '变化：用手牌 9♠ 接上公共牌，顶张从 A 变成 K。',
    objective: choice('最强五张与牌型是？', [
      { value: 'flush', label: 'K♠ Q♠ J♠ 10♠ 9♠ · 普通同花' },
      { value: 'royal', label: 'K♠ Q♠ J♠ 10♠ 9♠ · 皇家同花顺' },
      { value: 'straightFlush', label: 'K♠ Q♠ J♠ 10♠ 9♠ · K 顶同花顺' },
    ], 'straightFlush', '五张黑桃连续，构成 K 顶同花顺；皇家必须是同花色 A K Q J 10。这里只使用一张手牌 9♠，2♦ 不进入最强五张。'),
  }),
  rules({ family: 'HR02', variant: false, title: '四张 A，第五张选谁？', focus: '四条与七选五',
    hole: ['Ah', 'Ad'], board: ['Ac', 'As', 'Kh', '7d', '2c'],
    prompt: '你持 A♥ A♦，公共牌 A♣ A♠ K♥ 7♦ 2♣。从七张中选出最强五张，同时识别牌型。',
    change: '基础：四张相同点数，另取最高的一张踢脚牌。',
    objective: choice('最强组合是？', [
      { value: 'fourAcesSeven', label: 'A♥ A♦ A♣ A♠ 7♦ · 四条' },
      { value: 'fourAcesKing', label: 'A♥ A♦ A♣ A♠ K♥ · 四条' },
      { value: 'trips', label: 'A♥ A♦ A♣ K♥ 7♦ · 三条' },
    ], 'fourAcesKing', '四张 A 是四条；第五张应取剩余牌中最高的 K♥，不能保留更小的 7♦ 或 2♣。四条高于葫芦。'),
  }),
  rules({ family: 'HR02', variant: true, title: '大对子配小三条', focus: '葫芦识别与七选五',
    hole: ['Kh', 'Kd'], board: ['2c', '2s', '2h', '7d', '9c'],
    prompt: '你持 K♥ K♦，公共牌 2♣ 2♠ 2♥ 7♦ 9♣。最强五张是 K♥ K♦ 2♣ 2♠ 2♥，这是什么牌型？',
    change: '变化：四张相同点数变为三条 2 加一对 K。',
    objective: choice('最强五张的牌型是？', [
      { value: 'twoPair', label: '两对：K 和 2' },
      { value: 'trips', label: '只有三条 2' },
      { value: 'fullHouse', label: '葫芦：三条 2 + 一对 K' },
    ], 'fullHouse', '三张 2 与两张 K 组成葫芦，三条部分是 2，不是 K。7♦、9♣ 都不进入最强五张。'),
  }),
  rules({ family: 'HR03', variant: false, title: '七张中的五张红桃', focus: '同花与七选五',
    hole: ['Ah', 'Qh'], board: ['Kh', 'Jh', '9h', '2c', '3d'],
    prompt: '你持 A♥ Q♥，公共牌 K♥ J♥ 9♥ 2♣ 3♦。选出最强五张与牌型。',
    change: '基础：五张红桃，但点数并不连续。',
    objective: choice('最强组合是？', [
      { value: 'flush', label: 'A♥ K♥ Q♥ J♥ 9♥ · 同花' },
      { value: 'royal', label: 'A♥ K♥ Q♥ J♥ 9♥ · 皇家同花顺' },
      { value: 'highCard', label: 'A♥ K♥ Q♥ J♥ 3♦ · 高牌' },
    ], 'flush', '五张红桃构成同花；缺少 10，不能组成顺子或皇家同花顺。最强五张为 A♥ K♥ Q♥ J♥ 9♥，使用两张手牌。'),
  }),
  rules({ family: 'HR03', variant: true, title: '连起来了，却不同花', focus: '顺子与七选五',
    hole: ['Ah', 'Qd'], board: ['Kh', 'Jh', 'Th', '2c', '3d'],
    prompt: '手牌改为 A♥ Q♦，公共牌改为 K♥ J♥ 10♥ 2♣ 3♦。选出最强五张与牌型。',
    change: '变化：Q♥ → Q♦，公共牌 9♥ → 10♥。',
    objective: choice('最强组合是？', [
      { value: 'royal', label: 'A♥ K♥ Q♦ J♥ 10♥ · 皇家同花顺' },
      { value: 'straight', label: 'A♥ K♥ Q♦ J♥ 10♥ · A 顶顺子' },
      { value: 'flush', label: 'A♥ K♥ J♥ 10♥ 3♦ · 同花' },
    ], 'straight', 'A K Q J 10 连续，是 A 顶顺子；Q 为方块，七张中只有四张红桃，既不是同花，也不是皇家同花顺。'),
  }),
  rules({ family: 'HR04', variant: false, title: '三张相同，还是两组对子？', stage: 'flop', focus: '三条与两对识别',
    hole: ['Qs', 'Qh'], board: ['Qd', '7c', '2s'],
    prompt: '比较两组独立五张牌：甲 Q♠ Q♥ Q♦ 7♣ 2♠；乙 K♣ K♦ J♣ J♥ A♠。各是什么牌型，谁更大？',
    change: '基础：三张 Q 与 K、J 两对比较。',
    objective: choice('牌型和大小关系是？', [
      { value: 'b', label: '甲三条，乙两对；乙更大' },
      { value: 'fullHouse', label: '甲葫芦，乙两对；甲更大' },
      { value: 'a', label: '甲三条，乙两对；甲更大' },
    ], 'a', '甲有三张 Q，另外 7、2 不成对，所以是三条而非葫芦。乙有 K、J 两组对子，是两对。先比牌型，三条高于两对。'),
  }),
  rules({ family: 'HR04', variant: true, title: '第二组对子带来什么？', stage: 'flop', focus: '两对与一对识别',
    hole: ['Qs', 'Qh'], board: ['7d', '7c', '2s'],
    prompt: '比较两组独立五张牌：甲 Q♠ Q♥ 7♦ 7♣ 2♠；乙 K♣ K♦ A♥ J♠ 9♣。各是什么牌型，谁更大？',
    change: '变化：甲变为 Q、7 两对，乙只有一对 K。',
    objective: choice('牌型和大小关系是？', [
      { value: 'a', label: '甲两对，乙一对；甲更大' },
      { value: 'b', label: '甲两对，乙一对；乙更大' },
      { value: 'pair', label: '甲一对 Q，乙一对 K；乙更大' },
    ], 'a', '甲同时有 Q 对和 7 对，是两对；乙只有一对 K。两对高于一对，不能只看最大的对子 K 与 Q。'),
  }),
  rules({ family: 'HR05', variant: false, title: 'A 在顺子里一定最大吗？', stage: 'flop', focus: '顺子比顶张',
    hole: ['As', '2d'], board: ['3c', '4h', '5s'],
    prompt: '比较两组独立五张牌：甲 A♠ 2♦ 3♣ 4♥ 5♠；乙 2♥ 3♦ 4♣ 5♥ 6♠。谁的顺子更大？',
    change: '基础：A 在 A2345 中作为最小点数。',
    objective: choice('较大的顺子是？', [
      { value: 'a', label: '甲，含 A 所以更大' },
      { value: 'b', label: '乙，6 顶顺子大于 5 顶顺子' },
      { value: 'tie', label: '都是顺子，所以平手' },
    ], 'b', '顺子只比顶张；A2345 是 5 顶，23456 是 6 顶，因此乙更大。A 可用于 A2345 或 10JQKA，不能在顺子中绕接 K A 2。'),
  }),
  rules({ family: 'HR05', variant: true, title: '葫芦先看 K，还是先看三条？', stage: 'flop', focus: '葫芦先比三条',
    hole: ['Kh', 'Kd'], board: ['2c', '2s', '2h'],
    prompt: '比较两组独立五张牌：甲 K♥ K♦ 2♣ 2♠ 2♥；乙 3♠ 3♦ 3♥ 4♣ 4♦。谁的葫芦更大？',
    change: '变化：牌型改为葫芦，要先确定三条部分的点数。',
    objective: choice('较大的葫芦是？', [
      { value: 'a', label: '甲，一对 K 大于一对 4' },
      { value: 'tie', label: '都是葫芦，所以平手' },
      { value: 'b', label: '乙，三条 3 大于三条 2' },
    ], 'b', '葫芦先比较三条，三条 3 胜过三条 2，甲的大对子 K 不能逆转结果。只有三条点数相同时才比较对子。'),
  }),
  rules({ family: 'HR06', variant: false, title: '一对先比谁？', stage: 'flop', focus: '一对先比对子点数',
    hole: ['Ad', 'Ah'], board: ['7c', '6s', '2d'],
    prompt: '比较两组独立五张牌：甲 A♦ A♥ 7♣ 6♠ 2♦；乙 K♣ K♠ Q♣ J♥ 9♥。谁更大？',
    change: '基础：对子不同，乙有更高的其他单张。',
    objective: choice('较大的一手是？', [
      { value: 'a', label: '甲，一对 A 大于一对 K' },
      { value: 'b', label: '乙，Q、J、9 大于 7、6、2' },
      { value: 'tie', label: '都是一对，所以平手' },
    ], 'a', '同为一对，先比对子点数。A 对大于 K 对，不需要再比其余单张；踢脚牌只在对子相同时参与比较。'),
  }),
  rules({ family: 'HR06', variant: true, title: '都是一对 A，踢脚牌说了算', stage: 'flop', focus: '一对的 kicker',
    hole: ['Ad', 'Ah'], board: ['7c', '6s', '2d'],
    prompt: '比较两组独立五张牌：甲 A♦ A♥ 7♣ 6♠ 2♦；乙 A♣ A♠ 9♣ 6♥ 2♥。对子相同，谁更大？',
    change: '变化：乙也变成一对 A，最高踢脚牌为 9。',
    objective: choice('较大的一手及原因是？', [
      { value: 'tie', label: '对子相同，因此平手' },
      { value: 'b', label: '乙，最高踢脚牌 9 大于 7' },
      { value: 'a', label: '甲，方块 A 比梅花 A 大' },
    ], 'b', 'A 对相同，比较其余单张从高到低的序列：乙 9、6、2，甲 7、6、2。第一张踢脚牌就分出大小，乙胜；花色不参与大小比较。'),
  }),
  rules({ family: 'HR07', variant: false, title: '两对：先大对，再小对', stage: 'flop', focus: '两对的两级比较',
    hole: ['Ah', 'Ad'], board: ['2s', '2c', '3h'],
    prompt: '三组独立五张牌：甲 A♥ A♦ 2♠ 2♣ 3♥；乙 K♥ K♦ Q♠ Q♣ A♠；丙 K♣ K♠ J♥ J♦ A♣。把它们从大到小排序。',
    change: '基础：甲的大对是 A；乙、丙的大对同为 K。',
    objective: choice('正确排序是？', [
      { value: 'bac', label: '乙 > 甲 > 丙' },
      { value: 'acb', label: '甲 > 丙 > 乙' },
      { value: 'abc', label: '甲 > 乙 > 丙' },
    ], 'abc', '先比较大对，甲的 A 对胜过 K 对。乙和丙的大对相同，再比小对，Q 对胜过 J 对。因此甲 > 乙 > 丙，踢脚牌尚未用到。'),
  }),
  rules({ family: 'HR07', variant: true, title: '两组对子都一样时', stage: 'flop', focus: '两对的 kicker',
    hole: ['Ah', 'Ad'], board: ['Kh', 'Kc', '7s'],
    prompt: '比较两组独立五张牌：甲 A♥ A♦ K♥ K♣ 7♠；乙 A♠ A♣ K♦ K♠ 9♥。两组对子都相同，谁更大？',
    change: '变化：大对、小对均相同，只剩第五张不同。',
    objective: choice('较大的一手及原因是？', [
      { value: 'b', label: '乙，第五张踢脚牌 9 大于 7' },
      { value: 'tie', label: '两组对子相同，因此平手' },
      { value: 'a', label: '甲，第五张黑桃比红桃大' },
    ], 'b', '两对先比大对，再比小对，两者都相同才比第五张踢脚牌。乙的 9 大于甲的 7；花色无大小。'),
  }),
  rules({ family: 'HR08', variant: false, title: '同花不能只看 A', stage: 'flop', focus: '同花逐张比较',
    hole: ['As', 'Js'], board: ['9s', '5s', '2s'],
    prompt: '比较两组独立五张牌：甲 A♠ J♠ 9♠ 5♠ 2♠；乙 A♥ J♥ 8♥ 7♥ 6♥。谁的同花更大？',
    change: '基础：最高两张相同，要继续向下比较。',
    objective: choice('较大的同花是？', [
      { value: 'tie', label: '最高牌都是 A，因此平手' },
      { value: 'a', label: '甲，比较到第三张时 9 大于 8' },
      { value: 'b', label: '乙，最后两张 7、6 大于 5、2' },
    ], 'a', '两手都是同花且不连续。按从高到低逐张比较：A 相同，J 相同，9 大于 8，甲胜；无需再看第四、第五张，花色不决定大小。'),
  }),
  rules({ family: 'HR08', variant: true, title: '没有成牌，高牌如何比？', stage: 'flop', focus: '高牌识别与逐张比较',
    hole: ['As', 'Jd'], board: ['9c', '5h', '2s'],
    prompt: '比较两组独立五张牌：甲 A♠ J♦ 9♣ 5♥ 2♠；乙 A♥ J♣ 8♦ 7♠ 6♥。这次花色混合，没有对子也不连续。判断牌型与大小。',
    change: '变化：点数不变，打散花色，两手都不再是同花。',
    objective: choice('牌型和大小关系是？', [
      { value: 'b', label: '两手都是高牌；乙更大' },
      { value: 'tie', label: '两手都是高牌；都是 A 所以平手' },
      { value: 'a', label: '两手都是高牌；甲的第三张 9 大于 8' },
    ], 'a', '五张没有对子、顺子或同花，属于高牌。依次比较 A、J 后，第三张 9 胜过 8，所以甲更大。所有五张点数都相同时才平手，花色不能打破平局。'),
  }),
  rules({ ...rulesPreflop, family: 'RF01', variant: false, title: '一手牌的四轮路线', hole: ['As', 'Qd'], focus: '四轮顺序与公共牌数',
    prompt: '假定牌局没有提前结束，将依次进行四轮下注。选择正确的轮次顺序及各轮桌面公共牌总数。',
    change: '基础：从尚未发出公共牌的翻牌前开始。',
    objective: choice('正确的四轮流程是？', [
      { value: 'streets', label: '翻牌前 0 → 翻牌 3 → 转牌 4 → 河牌 5' },
      { value: 'oneEach', label: '翻牌前 0 → 翻牌 1 → 转牌 2 → 河牌 3' },
      { value: 'swapped', label: '翻牌前 0 → 翻牌 3 → 河牌 4 → 转牌 5' },
    ], 'streets', '四轮下注顺序是翻牌前、翻牌、转牌、河牌。公共牌总数依次为 0、3、4、5；翻牌一次发三张，转牌和河牌各增加一张。'),
  }),
  rules({ family: 'RF01', variant: true, title: '河牌是第几张公共牌？', hole: ['As', 'Qd'], board: ['Kh', '9c', '7d', '4s', '2h'], focus: '河牌公共牌总数',
    prompt: '转牌圈行动已结束，刚发出河牌，轮到河牌圈行动。公共牌总共几张？不要把自己的两张手牌算进去。',
    change: '变化：流程走到最后一轮下注。',
    objective: choice('河牌圈公共牌总数是？', [
      { value: '4', label: '4 张' },
      { value: '5', label: '5 张' },
      { value: '7', label: '7 张' },
    ], '5', '河牌是第五张公共牌，河牌圈共有五张公共牌。加上两张私人手牌才是七张可选牌；公共牌本身仍是五张。'),
  }),
  rules({ ...rulesPreflop, family: 'RF02', variant: false, title: '贴盲不等于首先行动', hole: ['Ks', 'Qd'], focus: '翻牌前首轮行动顺序',
    prompt: '六人均在桌，SB、BB 已贴盲，刚发完手牌，尚无人主动行动。按每人第一次获得行动机会排序（不讨论之后的再加注轮转）。',
    change: '基础：翻牌前从大盲左侧的 UTG 开始。',
    objective: choice('翻牌前首轮行动顺序是？', [
      { value: 'blindsFirst', label: 'SB → BB → UTG → HJ → CO → BTN' },
      { value: 'buttonFirst', label: 'BTN → SB → BB → UTG → HJ → CO' },
      { value: 'utgFirst', label: 'UTG → HJ → CO → BTN → SB → BB' },
    ], 'utgFirst', 'SB、BB 先贴的是强制盲注，不是首轮主动行动。翻牌前首先行动的是 UTG，顺序为 UTG → HJ → CO → BTN → SB → BB。'),
  }),
  rules({ family: 'RF02', variant: true, title: '翻牌之后从哪里开始？', stage: 'flop', hero: 'SB', hole: ['Ks', 'Qd'], board: ['Jh', '8c', '2s'], focus: '翻后首轮行动顺序',
    pot: 6, stack: 99, heroCommitted: 0,
    history: ['UTG、HJ、CO、BTN 各跟入 1 BB', 'SB 补齐至 1 BB，BB 过牌', '发出翻牌，六人均未弃牌'],
    seats: seatsWith('SB', Object.fromEntries(POSITIONS.map(position => [position, { stack: 99, committed: 0, status: 'active', label: '尚未行动' }]))),
    prompt: '六人都跟到翻牌且未弃牌、未全下，发出三张公共牌。每人第一次获得行动机会的顺序是什么？',
    change: '变化：从翻牌前进入翻牌，首个行动者改为 SB。',
    objective: choice('此时的行动顺序是？', [
      { value: 'sbFirst', label: 'SB → BB → UTG → HJ → CO → BTN' },
      { value: 'utgFirst', label: 'UTG → HJ → CO → BTN → SB → BB' },
      { value: 'buttonFirst', label: 'BTN → SB → BB → UTG → HJ → CO' },
    ], 'sbFirst', '翻牌、转牌、河牌均从按钮左侧第一个仍在局中且可行动的玩家开始，跳过弃牌和已全下者。本题六人均可行动，因此 SB → BB → UTG → HJ → CO → BTN。'),
  }),
  rules({ family: 'RF03', variant: false, title: '无人下注，怎样保留手牌？', stage: 'flop', hole: ['As', 'Qd'], board: ['Kh', '8c', '2s'], focus: '过牌与下注的条件',
    prompt: '翻牌圈 BB 过牌，本轮还没有任何下注，你也无需补筹码。你想保留手牌，合法动作有哪些？',
    change: '基础：本轮尚无下注，跟注需补 0 BB，筹码充足。',
    objective: choice('所有能保留手牌的合法动作是？', [
      { value: 'callRaise', label: '跟注、加注' },
      { value: 'checkBet', label: '过牌、下注' },
      { value: 'checkRaise', label: '过牌、加注' },
    ], 'checkBet', '无需补筹码时可以过牌；本轮无人下注时可以首先下注。当前没有下注可跟、可加，所以不能跟注或加注。弃牌会放弃这手牌，不符合题目“保留手牌”的条件。'),
  }),
  rules({ family: 'RF03', variant: true, title: '对手下注后，选项变了', stage: 'flop', hole: ['As', 'Qd'], board: ['Kh', '8c', '2s'], focus: '弃牌、跟注与加注的条件',
    pot: 6.5, currentBet: 2, minRaiseTo: 4,
    history: ['UTG、HJ、CO 弃牌', 'BTN 加注到 2 BB；SB 弃牌，BB 跟注', '翻牌 BB 下注 2 BB，轮到 BTN'],
    seats: seatsWith('BTN', { SB: { status: 'folded', committed: 0, label: '已弃牌' }, BB: { status: 'active', stack: 96, committed: 2, label: '下注 2' } }),
    prompt: '相同翻牌，BB 改为下注 2 BB，你本轮尚未投入。双方筹码充足且你有加注权。选择当前全部合法动作。',
    change: '变化：BB 从过牌改为下注 2 BB。',
    objective: choice('全部合法动作是？', [
      { value: 'checkBet', label: '过牌、下注' },
      { value: 'foldCheckRaise', label: '弃牌、过牌、加注' },
      { value: 'foldCallRaise', label: '弃牌、跟注、加注' },
    ], 'foldCallRaise', '面对未匹配的 2 BB，可弃牌放弃手牌，或跟注补 2 BB；有加注权且筹码充足时也可加注，完整加注至少到 4 BB。尚需补筹码，不能过牌；已有下注，继续增加投入应叫加注而非首次下注。'),
  }),
  rules({ ...rulesBigBlind, family: 'RF04', variant: false, title: '大盲已贴，能过牌也能加注', pot: 2.5, currentBet: 1, minRaiseTo: 2,
    prompt: 'BTN 只跟入 1 BB，SB 弃牌。你在 BB 已贴 1 BB，无需补筹码。如果选择增加投入，这叫下注还是加注？',
    change: '基础：盲注已计入本轮最高投入，不能当作无人下注。',
    history: ['UTG、HJ、CO 弃牌', 'BTN 跟入 1 BB', 'SB 弃牌，轮到 BB'],
    seats: seatsWith('BB', { BTN: { stack: 99, committed: 1, status: 'active', label: '跟入 1' } }),
    objective: choice('正确的规则描述是？', [
      { value: 'checkRaise', label: '可以过牌；若增加投入应加注，完整加注至少到 2 BB' },
      { value: 'call', label: '必须再跟注 1 BB 才能继续' },
      { value: 'bet', label: '无人下注，只能首次下注' },
    ], 'checkRaise', '大盲已投入 1 BB，匹配当前最高投入，因此可过牌，不能再跟注。盲注属于有效下注；若增加投入，叫加注，完整加注至少到 2 BB。也可弃牌退出，但本题不把它推荐为策略。'),
  }),
  rules({ ...rulesBigBlind, family: 'RF04', variant: true, title: '大盲面对加注，补多少？', pot: 4.5, currentBet: 3, minRaiseTo: 5,
    prompt: 'BTN 改为加注到 3 BB，SB 弃牌。你在 BB 已贴 1 BB，筹码充足且有加注权。怎样合法地继续或退出？',
    change: '变化：BTN 从跟入 1 BB 改为加注到 3 BB。',
    history: ['UTG、HJ、CO 弃牌', 'BTN 加注到 3 BB', 'SB 弃牌，轮到 BB'],
    seats: seatsWith('BB', { BTN: { stack: 97, committed: 3, status: 'active', label: '加注 3' } }),
    objective: choice('正确的行动与金额描述是？', [
      { value: 'check', label: '已经贴盲，因此仍可过牌' },
      { value: 'callTwo', label: '可弃牌；跟注需补 2 BB；完整加注至少到 5 BB' },
      { value: 'callThree', label: '可弃牌；跟注需再补 3 BB；完整加注至少到 6 BB' },
    ], 'callTwo', '跟注需补 3 − 1 = 2 BB，所以不能过牌。也可弃牌退出；上一完整加注增量是 3 − 1 = 2 BB，再加注至少到 3 + 2 = 5 BB。本题筹码充足，不涉及不足额全下。'),
  }),
];

export const QUESTION_MAP = new Map(QUESTIONS.map(q => [q.id, q]));
