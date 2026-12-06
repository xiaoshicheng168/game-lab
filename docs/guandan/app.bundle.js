/* Bundled for static hosting. Each source module keeps its own scope. */
const __m = Object.create(null);

// ---- js/engine/cards.js ----
__m['js/engine/cards.js'] = (() => {
  const __exports = {};
const RANKS = Object.freeze(['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A']);
const SUITS = Object.freeze(['S', 'H', 'D', 'C']);
const isJoker = card => card.rank === 'SJ' || card.rank === 'BJ';
const isWild = (card, level) => card.rank === level && card.suit === 'H';
const naturalPower = card => ({ J: 11, Q: 12, K: 13, A: 14, SJ: 16, BJ: 17 }[card.rank] ?? Number(card.rank));
const power = (card, level) => isJoker(card) ? naturalPower(card) : card.rank === level ? 15 : naturalPower(card);

function assertLevel(level) {
  if (!RANKS.includes(level)) throw new RangeError('级牌必须为 2–10、J、Q、K、A。');
}

// Physical identity is independent of the current level or a wildcard declaration.
function createDeck() {
  return [0, 1].flatMap(copy => [...RANKS.flatMap(rank => SUITS.map(suit => ({
    id: `${copy}-${suit}-${rank}`, rank, suit, naturalPower: naturalPower({ rank }),
  }))), ...['SJ', 'BJ'].map(rank => ({ id: `${copy}-${rank}`, rank, suit: null, naturalPower: naturalPower({ rank }) }))]);
}

function cardsError(cards) {
  if (!Array.isArray(cards) || !cards.length) return '请选择至少一张牌。';
  const ids = new Set();
  const faces = new Map();
  for (const card of cards) {
    if (!card || typeof card.id !== 'string' || !card.id ||
        !(isJoker(card) ? card.suit === null : RANKS.includes(card.rank) && SUITS.includes(card.suit))) return '牌面或实体 id 无效。';
    if (ids.has(card.id)) return '同一张实体牌不能重复使用。';
    ids.add(card.id);
    const face = `${card.rank}:${card.suit}`;
    faces.set(face, (faces.get(face) || 0) + 1);
    if (faces.get(face) > 2) return '两副牌中同花色同点数最多有两张。';
  }
  return null;
}

// Rejection sampling avoids modulo bias; injectable randomness is for offline tests.
function deal(randomIndex = limit => {
  const word = new Uint32Array(1);
  const ceiling = Math.floor(2 ** 32 / limit) * limit;
  do { globalThis.crypto.getRandomValues(word); } while (word[0] >= ceiling);
  return word[0] % limit;
}) {
  const deck = createDeck();
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1);
    if (!Number.isInteger(j) || j < 0 || j > i) throw new RangeError('洗牌随机索引越界。');
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return Array.from({ length: 4 }, (_, seat) => deck.filter((_, index) => index % 4 === seat));
}

  __exports['RANKS'] = RANKS;
  __exports['SUITS'] = SUITS;
  __exports['isJoker'] = isJoker;
  __exports['isWild'] = isWild;
  __exports['naturalPower'] = naturalPower;
  __exports['power'] = power;
  __exports['assertLevel'] = assertLevel;
  __exports['createDeck'] = createDeck;
  __exports['cardsError'] = cardsError;
  __exports['deal'] = deal;
  return __exports;
})();

// ---- js/engine/patterns.js ----
__m['js/engine/patterns.js'] = (() => {
  const { RANKS: RANKS, SUITS: SUITS, power: power } = __m['js/engine/cards.js'];
  const __exports = {};

// Rank templates constrain the search before enumerating wildcard assignments.
// A=1 exists only in the low-end window; no circular K-A-2 sequence is generated.
const rankAt = n => n === 1 ? 'A' : RANKS[n - 2];
function* patterns(size, level) {
  const group = (type, ranks, top, suit = null) => ({ type, ranks, power: top, suit });
  if (size === 1) for (const rank of [...RANKS, 'SJ', 'BJ']) yield group('single', [rank], power({ rank }, level));
  if ([2, 3].includes(size) || size >= 4 && size <= 10) {
    const type = size === 2 ? 'pair' : size === 3 ? 'triple' : 'bomb';
    for (const rank of RANKS) yield group(type, Array(size).fill(rank), power({ rank }, level));
  }
  if (size === 4) yield group('jokerBomb', ['SJ', 'SJ', 'BJ', 'BJ'], 17);
  if (size === 5) {
    for (const three of RANKS) for (const two of RANKS) {
      if (three !== two) yield group('triplePair', [three, three, three, two, two], power({ rank: three }, level));
    }
  }
  const runs = size === 5 ? [['straight', 5, 1], ['straightFlush', 5, 1]]
    : size === 6 ? [['tripleRun', 3, 2], ['tripleLadder', 2, 3]] : [];
  for (const [type, length, copies] of runs) for (let start = 1; start + length - 1 <= 14; start += 1) {
    const ranks = Array.from({ length }, (_, i) => Array(copies).fill(rankAt(start + i))).flat();
    for (const suit of type === 'straightFlush' ? SUITS : [null]) yield group(type, ranks, start + length - 1, suit);
  }
}

  __exports['patterns'] = patterns;
  return __exports;
})();

// ---- js/engine/identify.js ----
__m['js/engine/identify.js'] = (() => {
  const { assertLevel: assertLevel, cardsError: cardsError, isWild: isWild, isJoker: isJoker, SUITS: SUITS, naturalPower: naturalPower } = __m['js/engine/cards.js'];
  const { patterns: patterns } = __m['js/engine/patterns.js'];
  const __exports = {};

const TYPE_NAMES = Object.freeze({ single: '单张', pair: '对子', triple: '三同张', triplePair: '三带对',
  tripleRun: '三连对', tripleLadder: '三同连张', straight: '顺子', straightFlush: '同花顺', bomb: '炸弹', jokerBomb: '四大天王' });

function interpretationKey(play) {
  return JSON.stringify([play.type, play.power, play.size,
    play.canonical.map(c => [c.id, c.rank, c.suit]).sort((a, b) => a[0].localeCompare(b[0]))]);
}

function makePlay(pattern, resolved, physical) {
  const original = new Map(physical.map(c => [c.id, c]));
  const canonical = resolved.map(c => ({ id: c.id, rank: c.rank, suit: c.suit, naturalPower: naturalPower(c) }))
    .sort((a, b) => pattern.ranks.indexOf(a.rank) - pattern.ranks.indexOf(b.rank) || a.id.localeCompare(b.id));
  const wildUse = canonical.filter(c => c.rank !== original.get(c.id).rank || c.suit !== original.get(c.id).suit)
    .map(c => ({ wildId: c.id, asRank: c.rank, asSuit: c.suit }));
  return { type: pattern.type, power: pattern.power, size: physical.length, wildUse, canonical };
}

function identify(cards, level) {
  assertLevel(level);
  if (cardsError(cards)) return [];
  const wilds = cards.filter(c => isWild(c, level)).sort((a, b) => a.id.localeCompare(b.id));
  const fixed = cards.filter(c => !isWild(c, level));
  const found = new Map();
  for (const pattern of patterns(cards.length, level)) {
    const missing = [...pattern.ranks];
    let fits = true;
    for (const card of fixed) {
      const index = missing.indexOf(card.rank);
      if (index < 0 || pattern.suit && card.suit !== pattern.suit) { fits = false; break; }
      missing.splice(index, 1);
    }
    if (!fits || missing.some(rank => isJoker({ rank }))) continue;
    // Each wildcard has its own id. Distinct rank/suit assignments stay distinct,
    // including swapped assignments to the two physical hearts. Never cap results.
    function assign(index, ranks, replacements) {
      if (index === wilds.length) {
        const play = makePlay(pattern, [...fixed, ...replacements], cards);
        found.set(interpretationKey(play), play);
        return;
      }
      for (const rank of new Set(ranks)) {
        const rest = [...ranks];
        rest.splice(rest.indexOf(rank), 1);
        for (const suit of pattern.suit ? [pattern.suit] : SUITS) {
          assign(index + 1, rest, [...replacements, { id: wilds[index].id, rank, suit }]);
        }
      }
    }
    assign(0, missing, []);
  }
  return [...found.values()].sort((a, b) => a.wildUse.length - b.wildUse.length ||
    a.power - b.power || interpretationKey(a).localeCompare(interpretationKey(b)));
}

function invalidReason(cards, level) {
  const error = cardsError(cards);
  if (error) return `牌型不成立：${error}`;
  if (identify(cards, level).length) return '';
  if (cards.some(isJoker)) return '牌型不成立：王只能单出或组成两小王加两大王的四大天王，不能成对子、三张或连张；逢人配也不能当王。';
  return '牌型不成立：点数、数量或花色不符合十种牌型。顺子／同花顺固定 5 张，三连对固定 3 对，三同连张固定 2 个三张；连张中的级牌按自然点数。';
}

  __exports['TYPE_NAMES'] = TYPE_NAMES;
  __exports['interpretationKey'] = interpretationKey;
  __exports['makePlay'] = makePlay;
  __exports['identify'] = identify;
  __exports['invalidReason'] = invalidReason;
  return __exports;
})();

// ---- js/engine/compare.js ----
__m['js/engine/compare.js'] = (() => {
  const { assertLevel: assertLevel } = __m['js/engine/cards.js'];
  const __exports = {};

const INCOMPARABLE = null;
const tier = play => play.type === 'jokerBomb' ? 5 : play.type === 'bomb' ? (play.size >= 6 ? 4 : play.size === 5 ? 2 : 1)
  : play.type === 'straightFlush' ? 3 : 0;

// Inputs are declarations from identify(), not raw cards. 1 / 0 / -1 / null.
function compare(a, b, level) {
  assertLevel(level);
  const left = tier(a), right = tier(b);
  if (left !== right) return Math.sign(left - right);
  if (!left && (a.type !== b.type || a.size !== b.size)) return INCOMPARABLE;
  if (a.type === 'bomb' && a.size !== b.size) return Math.sign(a.size - b.size);
  return Math.sign(a.power - b.power);
}

  __exports['INCOMPARABLE'] = INCOMPARABLE;
  __exports['compare'] = compare;
  return __exports;
})();

// ---- js/engine/moves.js ----
__m['js/engine/moves.js'] = (() => {
  const { assertLevel: assertLevel, cardsError: cardsError, isWild: isWild, isJoker: isJoker } = __m['js/engine/cards.js'];
  const { patterns: patterns } = __m['js/engine/patterns.js'];
  const { makePlay: makePlay, interpretationKey: interpretationKey } = __m['js/engine/identify.js'];
  const { compare: compare } = __m['js/engine/compare.js'];
  const __exports = {};

// One physical witness per available rank/suit template, not every equivalent
// subset of a 27-card hand. All ten types and all legal sizes are searched.
function legalMoves(hand, level, current = null) {
  assertLevel(level);
  if (cardsError(hand)) return [];
  const fixed = hand.filter(c => !isWild(c, level));
  const wilds = hand.filter(c => isWild(c, level));
  const results = new Map();
  for (let size = 1; size <= Math.min(10, hand.length); size += 1) for (const pattern of patterns(size, level)) {
    if (current && compare({ ...pattern, size }, current, level) !== 1) continue;
    const cards = [], resolved = [], missing = [];
    for (const rank of pattern.ranks) {
      const card = fixed.find(c => c.rank === rank && (!pattern.suit || c.suit === pattern.suit) && !cards.includes(c));
      if (card) { cards.push(card); resolved.push(card); }
      else missing.push(rank);
    }
    if (missing.length > wilds.length || missing.some(rank => isJoker({ rank }))) continue;
    missing.forEach((rank, index) => {
      const wild = wilds[index];
      cards.push(wild);
      resolved.push({ id: wild.id, rank, suit: pattern.suit || wild.suit });
    });
    const play = makePlay(pattern, resolved, cards);
    results.set(interpretationKey(play), { cards, play });
  }
  return [...results.values()];
}

  __exports['legalMoves'] = legalMoves;
  return __exports;
})();

// ---- js/engine/table.js ----
__m['js/engine/table.js'] = (() => {
  const { assertLevel: assertLevel, cardsError: cardsError, deal: deal } = __m['js/engine/cards.js'];
  const { identify: identify, interpretationKey: interpretationKey, invalidReason: invalidReason } = __m['js/engine/identify.js'];
  const { compare: compare } = __m['js/engine/compare.js'];
  const { legalMoves: legalMoves } = __m['js/engine/moves.js'];
  const __exports = {};

const fail = (code, message, extra = {}) => ({ ok: false, code, message, ...extra });
const partnerOf = seat => (seat + 2) % 4;

class Table {
  // Seats 0 → 1 → 2 → 3 are counterclockwise: bottom, right, top, left.
  // The caller explicitly selects the initial lead; there is no tribute logic.
  constructor({ hands = deal(), level = '2', leadSeat = 0 } = {}) {
    assertLevel(level);
    if (!Array.isArray(hands) || hands.length !== 4 || hands.some(h => !Array.isArray(h) || !h.length)) throw new Error('需要四家非空手牌。');
    const error = cardsError(hands.flat());
    if (error) throw new Error(error);
    if (!Number.isInteger(leadSeat) || leadSeat < 0 || leadSeat > 3) throw new Error('领出座位无效。');
    this.hands = hands.map(hand => hand.map(card => ({ ...card })));
    this.level = level;
    this.leadSeat = leadSeat;
    this.turnSeat = leadSeat;
    this.finishOrder = [];
    this.ended = false;
    this.result = null;
    this.unresolved = null;
    this.history = [];
    this.roundNumber = 1;
    this.trick = this.newTrick(leadSeat);
  }

  newTrick(leadSeat) { return { leadSeat, maximum: null, lastSeat: null, passed: [], awaiting: [], records: [] }; }
  activeSeats() { return [0, 1, 2, 3].filter(seat => this.hands[seat].length); }
  nextSeat(seat) {
    for (let step = 1; step <= 4; step += 1) if (this.hands[(seat + step) % 4].length) return (seat + step) % 4;
    return null;
  }
  checkTurn(seat) {
    if (this.ended) return fail('ENDED', '本副已结束。');
    if (this.unresolved) return fail('UNRESOLVED_RULE', this.unresolved);
    if (seat !== this.turnSeat) return fail('NOT_YOUR_TURN', '尚未轮到你出牌。');
    return null;
  }
  hints(seat) {
    return this.checkTurn(seat) ? [] : legalMoves(this.hands[seat], this.level, this.trick.maximum?.play || null);
  }

  play(seat, cards, declaration = null) {
    const turnError = this.checkTurn(seat);
    if (turnError) return turnError;
    if (!Array.isArray(cards) || !cards.length) return fail('INVALID_PATTERN', '牌型不成立：请选择至少一张牌。');
    const owned = this.hands[seat];
    if (new Set(cards.map(c => c?.id)).size !== cards.length || cards.some(c => !owned.some(h => h.id === c?.id && h.rank === c.rank && h.suit === c.suit))) {
      return fail('NOT_IN_HAND', '你手里没有这些牌：实体 id、牌面不匹配，或重复使用了同一张牌。');
    }
    const options = identify(cards, this.level);
    if (!options.length) return fail('INVALID_PATTERN', invalidReason(cards, this.level));
    let chosen;
    if (declaration) {
      let key;
      try { key = interpretationKey(declaration); } catch { /* Invalid declaration is reported below. */ }
      chosen = options.find(p => interpretationKey(p) === key);
      if (!chosen) return fail('INVALID_DECLARATION', '牌型不成立：所声明的逢人配替代方案不合法。');
    }
    const maximum = this.trick.maximum;
    const available = options.filter(p => !maximum || compare(p, maximum.play, this.level) === 1);
    if ((chosen && maximum && compare(chosen, maximum.play, this.level) !== 1) || !available.length) {
      return fail('CANNOT_BEAT', '不能压过当前牌：普通牌须同牌型同张数且更大；平手由先出者保留牌权，炸弹按层级比较。');
    }
    if (!chosen && available.length > 1) return fail('CHOOSE_INTERPRETATION', '有多种合法解释，请先选择牌型及逢人配替代方案。', { options: available });
    chosen ||= available[0];
    const ids = new Set(cards.map(c => c.id));
    const physical = owned.filter(c => ids.has(c.id));
    this.hands[seat] = owned.filter(c => !ids.has(c.id));
    const record = { action: 'play', seat, cards: physical, play: chosen };
    this.trick.records.push(record);
    this.trick.maximum = record;
    this.trick.lastSeat = seat;
    this.trick.passed = [];
    // Finished players are removed. Only still-active responders can pass.
    this.trick.awaiting = this.activeSeats().filter(s => s !== seat);
    if (!this.hands[seat].length) this.finishOrder.push(seat);
    // R-接风-1: with only one player holding cards, end immediately, before any wind/pass.
    if (this.finishOrder.length === 3) {
      this.ended = true;
      this.result = [...this.finishOrder, ...this.activeSeats()];
      this.turnSeat = null;
      this.history.push(this.trick);
      return { ok: true, ended: true, result: [...this.result], play: chosen };
    }
    this.turnSeat = this.nextSeat(seat);
    return { ok: true, play: chosen, roundEnded: false };
  }

  pass(seat) {
    const turnError = this.checkTurn(seat);
    if (turnError) return turnError;
    if (!this.trick.maximum) return fail('LEAD_CANNOT_PASS', '本圈由你领出，必须先出牌，不能过牌。');
    this.trick.records.push({ action: 'pass', seat });
    this.trick.passed.push(seat);
    this.trick.awaiting = this.trick.awaiting.filter(s => s !== seat);
    if (this.trick.awaiting.length) {
      this.turnSeat = this.nextSeat(seat);
      return { ok: true, roundEnded: false };
    }
    const last = this.trick.lastSeat;
    const partner = partnerOf(last);
    // R-接风-1: an active partner receives the wind first; otherwise use the
    // finisher's next active seat in counterclockwise order (including double-down).
    const nextLead = this.hands[last].length ? last
      : this.hands[partner].length ? partner : this.nextSeat(last);
    this.history.push(this.trick);
    this.leadSeat = nextLead;
    this.turnSeat = nextLead;
    this.roundNumber += 1;
    this.trick = this.newTrick(nextLead);
    return { ok: true, roundEnded: true, leadSeat: nextLead, wind: nextLead !== last };
  }
}

  __exports['partnerOf'] = partnerOf;
  __exports['Table'] = Table;
  return __exports;
})();

// ---- js/engine/index.js ----
__m['js/engine/index.js'] = (() => {
  const { RANKS: RANKS, SUITS: SUITS, createDeck: createDeck, deal: deal, power: power, naturalPower: naturalPower, isWild: isWild, isJoker: isJoker } = __m['js/engine/cards.js'];
  const { identify: identify, interpretationKey: interpretationKey, invalidReason: invalidReason, TYPE_NAMES: TYPE_NAMES } = __m['js/engine/identify.js'];
  const { compare: compare, INCOMPARABLE: INCOMPARABLE } = __m['js/engine/compare.js'];
  const { legalMoves: legalMoves } = __m['js/engine/moves.js'];
  const { Table: Table, partnerOf: partnerOf } = __m['js/engine/table.js'];
  const __exports = {};

  __exports['RANKS'] = RANKS;
  __exports['SUITS'] = SUITS;
  __exports['createDeck'] = createDeck;
  __exports['deal'] = deal;
  __exports['power'] = power;
  __exports['naturalPower'] = naturalPower;
  __exports['isWild'] = isWild;
  __exports['isJoker'] = isJoker;
  __exports['identify'] = identify;
  __exports['interpretationKey'] = interpretationKey;
  __exports['invalidReason'] = invalidReason;
  __exports['TYPE_NAMES'] = TYPE_NAMES;
  __exports['compare'] = compare;
  __exports['INCOMPARABLE'] = INCOMPARABLE;
  __exports['legalMoves'] = legalMoves;
  __exports['Table'] = Table;
  __exports['partnerOf'] = partnerOf;
  return __exports;
})();

// ---- js/ai.js ----
__m['js/ai.js'] = (() => {
  const { legalMoves: legalMoves, power: power, isWild: isWild, isJoker: isJoker, partnerOf: partnerOf, TYPE_NAMES: TYPE_NAMES } = __m['js/engine/index.js'];
  const __exports = {};

const AI_DELAY_MS = 400;
// Leave half the 200 ms allowance for the last bounded engine call and fallback.
const AI_BUDGET_MS = 100;
const isBomb = play => ['bomb', 'straightFlush', 'jokerBomb'].includes(play.type);
const byText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const ordered = (hand, level) => [...hand].sort((a, b) => power(a, level) - power(b, level) || byText(a.id, b.id));
const without = (hand, cards) => {
  const ids = new Set(cards.map(c => c.id));
  return hand.filter(c => !ids.has(c.id));
};
const TIMEOUT = Symbol('AI budget');

// Deliberately expose no other player's cards or history to the policy.
function observeTable(table, seat = table.turnSeat) {
  return { seat, level: table.level, hand: table.hands[seat].map(c => ({ ...c })),
    counts: table.hands.map(hand => hand.length),
    maximum: table.trick.maximum ? { seat: table.trick.maximum.seat, play: table.trick.maximum.play } : null };
}

// Greedy disjoint cover. Every iteration removes >= 1 physical card (<= 27
// iterations). Re-enumeration finds witnesses among the remaining copies.
// This cover estimates structure, never authorizes a play or invents a rule.
function decomposeHand(hand, level, check = () => {}, initialMoves = null) {
  let rest = ordered(hand, level);
  const groups = [];
  while (rest.length) {
    check();
    const moves = initialMoves || legalMoves(rest, level);
    initialMoves = null;
    check();
    let best, bestValue = -Infinity;
    for (const move of moves) {
      // Protect complete natural bombs; prefer large combinations and avoid
      // spending a wildcard when a comparable natural group is available.
      const wilds = move.cards.filter(c => isWild(c, level)).length;
      const value = (isBomb(move.play) ? 650 : 0) + (move.cards.length - 1) * 100 - wilds * 120 - move.play.power;
      if (value > bestValue) { best = move; bestValue = value; }
    }
    if (!best) throw new Error('AI 无法为非空手牌找到合法分组。');
    groups.push(best);
    rest = without(rest, best.cards);
  }
  return groups;
}

function moveCost(move, groups, level) {
  const ids = new Set(move.cards.map(c => c.id));
  let broken = 0;
  for (const group of groups) {
    const used = group.cards.filter(c => ids.has(c.id)).length;
    if (used && (used < group.cards.length || isBomb(group.play) && !isBomb(move.play))) broken += 1;
  }
  const reserved = move.cards.reduce((total, c) => total +
    (isWild(c, level) ? 120 : isJoker(c) ? 100 : c.rank === level ? 80 : 0), 0);
  // Bomb >> broken group >> size >> rank. Reserve costs also prevent a wild
  // declared as a low single from appearing cheaper than a natural small card.
  const cost = Number(isBomb(move.play)) * 10000000 + broken * 100000 - move.cards.length * 1000 +
    move.play.power * 10 + reserved;
  return { cost, broken, reserved };
}

function decide(observation, { now = () => performance.now() } = {}) {
  const started = now();
  const { seat, level, counts, maximum } = observation;
  const hand = ordered(observation.hand, level);
  if (!hand.length) throw new Error('已出完的席位不能调用 AI 决策。');
  const check = () => { if (now() - started >= AI_BUDGET_MS) throw TIMEOUT; };
  const result = (action, reason, move = null, extra = {}) => ({ action, reason, ...(move || {}),
    timedOut: false, ...extra, elapsedMs: now() - started });
  let moves;
  try {
    check();
    moves = legalMoves(hand, level, maximum?.play || null);
    check();
    const finish = moves.filter(m => m.cards.length === hand.length)
      .sort((a, b) => Number(isBomb(a.play)) - Number(isBomb(b.play)) || a.play.power - b.play.power)[0];
    if (finish) return result('play', `出完：用${TYPE_NAMES[finish.play.type]}一次走完剩余 ${hand.length} 张。`, finish);
    if (!moves.length) return result('pass', '过牌：没有能压过当前最大牌的合法出法。');
    const allMoves = maximum ? null : moves;
    const groups = decomposeHand(hand, level, check, allMoves);
    check();
    const teammate = maximum && maximum.seat === partnerOf(seat);
    if (teammate && groups.length > 2) return result('pass', '过牌：当前是队友的牌，自己还不能在一两手内出完，让队友保留牌权。');
    const opponent = maximum && maximum.seat !== seat && !teammate;
    const remaining = opponent ? counts[maximum.seat] : null;
    const danger = opponent && remaining > 0 && remaining <= 5;
    const urgent = danger && remaining <= 3;
    const ranked = moves.map(move => ({ ...move, evaluation: moveCost(move, groups, level) }))
      .sort((a, b) => a.evaluation.cost - b.evaluation.cost);
    if (!maximum) {
      // Do not break a protected group on lead. If only intact bombs remain,
      // lead a whole bomb; the bomb restriction concerns following normal plays.
      const intact = ranked.filter(move => move.evaluation.broken === 0);
      const move = (intact.length ? intact : ranked)[0];
      check();
      return result('play', `领出：先走${TYPE_NAMES[move.play.type]}，一次出 ${move.cards.length} 张，在完整分组中优先多张低点组合。`, move);
    }
    const ordinary = ranked.find(move => !isBomb(move.play));
    if (ordinary) {
      check();
      const structure = ordinary.evaluation.broken ? '为跟牌需拆开部分结构' : '保留其余完整结构';
      const prefix = urgent ? `拦截：对手只剩 ${remaining} 张，用` : teammate ? '跟牌：自己已接近出完，用' : '跟牌：用';
      return result('play', `${prefix}代价最低的${TYPE_NAMES[ordinary.play.type]}压过，${structure}。`, ordinary);
    }
    for (const move of ranked) {
      check();
      if (danger) return result('play', `用炸弹：对手只剩 ${remaining} 张，没有普通牌能压过，拦下这手避免他走完。`, move);
      const rest = without(hand, move.cards);
      // Only a bounded one-hand check, no lookahead into other players' cards.
      if (rest.length <= 10 && legalMoves(rest, level).some(m => m.cards.length === rest.length)) {
        check();
        return result('play', '用炸弹：炸完后自己的剩余手牌能再一手出完。', move);
      }
    }
    check();
    return result('pass', '过牌：只有炸弹能压过，当前不符合拦截或炸后再一手出完的条件，保留炸弹。');
  } catch (error) {
    if (error !== TIMEOUT) throw error;
    if (maximum) return result('pass', '过牌：本步思考达到时间预算，退化为能过就过。', null, { timedOut: true });
    // A single always exists in a nonempty valid hand. Use an engine declaration
    // even for the emergency play (including a lone wildcard).
    const emergencyCards = hand.filter((c, index) => index === 0 || isWild(c, level));
    const singles = moves?.filter(m => m.play.type === 'single') || emergencyCards.flatMap(c => legalMoves([c], level));
    const move = singles.sort((a, b) => a.play.power - b.play.power ||
      Number(isWild(a.cards[0], level)) - Number(isWild(b.cards[0], level)))[0];
    return result('play', '领出：本步思考达到时间预算，退化为最小合法单张。', move, { timedOut: true });
  }
}

  __exports['AI_DELAY_MS'] = AI_DELAY_MS;
  __exports['AI_BUDGET_MS'] = AI_BUDGET_MS;
  __exports['isBomb'] = isBomb;
  __exports['observeTable'] = observeTable;
  __exports['decomposeHand'] = decomposeHand;
  __exports['moveCost'] = moveCost;
  __exports['decide'] = decide;
  return __exports;
})();

// ---- js/rules-content.js ----
__m['js/rules-content.js'] = (() => {
  const __exports = {};
// GUANDAN-G0 核定内容：正文、题干与答案逐字保留任务书；每题选项采用业务方补充题库。
const LESSONS = [
  {
    "id": 1,
    "title": "第 1 节 · 牌桌与搭档",
    "ruleMarkdown": "- 使用 **2 副** 扑克牌（含大小王），共 **108 张**；4 人，每人 **27 张**。\n- **2 对 2**：你与**对家**是搭档，另外两人是对方搭档。\n- 按**逆时针**方向依次抓牌、出牌。\n- 出完牌的先后顺序依次称为：**上游（头游）→ 二游 → 三游 → 下游（末游）**。\n- **一圈**：一轮出牌中，**连续三人过牌**时该圈结束，由**最后出牌的人**在下一圈领出。",
    "quizLabel": "小测（3 题）",
    "questions": [
      {
        "id": "l1q1",
        "question": "掼蛋用几副牌、共多少张？",
        "answer": "2 副，108 张",
        "options": ["2 副，108 张", "1 副，54 张", "2 副，104 张"]
      },
      {
        "id": "l1q2",
        "question": "你的搭档是谁？",
        "answer": "对家（你对面那位）",
        "options": ["对家（你对面那位）", "上家", "下家"]
      },
      {
        "id": "l1q3",
        "question": "一圈什么时候结束？",
        "answer": "连续三人过牌时",
        "options": ["连续三人过牌时", "四人都出过一次牌后", "有人主动喊停时"]
      }
    ]
  },
  {
    "id": 2,
    "title": "第 2 节 · 级牌与牌点大小",
    "ruleMarkdown": "- 牌点从大到小：**大王 > 小王 > 级牌 > A > K > Q > J > 10 > 9 > 8 > 7 > 6 > 5 > 4 > 3 > 2**\n- **当前打到几，那个点数就是级牌**。首副牌从 **2** 打起，级牌为 2。级牌共 **8 张**（两副牌该点数全部）。\n- **A 可以当最小的 1**：在组成 三连对、三同连张、顺子、同花顺 时，A 可视作最小牌点 1 使用。\n- **级牌在顺子 / 三连对 / 三同连张里，只能按级牌本身的牌点插带**。例如打 2 时，一手 A-2-3-4-5 的顺子里，2 只能算 2 的位置，不能算最大。",
    "quizLabel": "小测（3 题）",
    "questions": [
      {
        "id": "l2q1",
        "question": "打 5 时，牌点最小的是哪张？",
        "answer": "2",
        "options": ["2", "3", "4"]
      },
      {
        "id": "l2q2",
        "question": "打 2 时，顺子 A-2-3-4-5 里的 2 算什么位置？",
        "answer": "按 2 的位置，不能当最大",
        "options": ["按 2 的位置，不能当最大", "按最大的位置", "这手不算顺子"]
      },
      {
        "id": "l2q3",
        "question": "级牌一共几张？",
        "answer": "8 张",
        "options": ["8 张", "4 张", "2 张"]
      }
    ]
  },
  {
    "id": 3,
    "title": "第 3 节 · 十种牌型",
    "ruleMarkdown": "| # | 牌型 | 示例 | 说明 |\n|---|------|------|------|\n| 1 | 单张 | 7 | 一张牌 |\n| 2 | 对子 | 44 | 两张同点数 |\n| 3 | 三同张 | 666 | 三张同点数 |\n| 4 | 三带对 | 666 + 77 | 三张 + 一对 |\n| 5 | 三连对 | 334455 | **3 对连续**，共 6 张 |\n| 6 | 三同连张 | 333444 | **2 个连续三张**，共 6 张 |\n| 7 | 顺子 | 45678 | **只许 5 张连续** |\n| 8 | 同花顺 | ♠45678 | 5 张同花色且连续 |\n| 9 | 炸弹 | 7777 | **4 张及以上**同点数 |\n| 10 | 四大天王 | 大王×2 + 小王×2 | 最大牌型 |",
    "quizLabel": "小测（3 题）",
    "questions": [
      {
        "id": "l3q1",
        "question": "顺子必须是几张？",
        "answer": "5 张",
        "options": ["5 张", "3 张起即可", "6 张"]
      },
      {
        "id": "l3q2",
        "question": "334455 属于什么牌型？",
        "answer": "三连对",
        "options": ["三连对", "三同连张", "顺子"]
      },
      {
        "id": "l3q3",
        "question": "666 + 77 属于什么牌型？",
        "answer": "三带对",
        "options": ["三带对", "三同连张", "三同张"]
      }
    ]
  },
  {
    "id": 4,
    "title": "第 4 节 · 大小比较与炸弹层级",
    "ruleMarkdown": "**不同牌型之间，从大到小：**\n\n> **四大天王 > 超过五张数的炸弹 > 同花顺 > 五张数炸弹 > 四张数炸弹 > 七种普通牌型**\n\n七种普通牌型 = 单张、对子、三同张、三带对、三连对、三同连张、顺子。\n\n要点：\n- **同花顺卡在 5 张炸和 6 张炸之间**：同花顺 > 五张炸，但六张炸 > 同花顺。\n- **七种普通牌型之间不能互相压**：对子压不了单张，顺子压不了对子。只能同牌型、同张数比牌点。\n- **三带对只比三同张的牌点**，不比较所带的那一对。所以 666+77 与 666+KK **一样大**。\n- **炸弹比法**：张数多者大；张数相同，比牌点。",
    "quizLabel": "小测（4 题）",
    "questions": [
      {
        "id": "l4q1",
        "question": "同花顺和五张炸弹，谁大？",
        "answer": "同花顺",
        "options": ["同花顺", "五张炸弹", "一样大"]
      },
      {
        "id": "l4q2",
        "question": "六张炸弹和同花顺，谁大？",
        "answer": "六张炸弹",
        "options": ["六张炸弹", "同花顺", "一样大"]
      },
      {
        "id": "l4q3",
        "question": "666+77 对上 666+KK，谁大？",
        "answer": "一样大（只比三张）",
        "options": ["一样大（只比三张）", "666+KK 大", "666+77 大"]
      },
      {
        "id": "l4q4",
        "question": "对子能压单张吗？",
        "answer": "不能，不同牌型不能互压",
        "options": ["不能，不同牌型不能互压", "能，对子比单张大", "能，只看牌点大小"]
      }
    ]
  },
  {
    "id": 5,
    "title": "第 5 节 · 逢人配（红桃级牌）",
    "ruleMarkdown": "- **红桃级牌**是「逢人配」，可代替**除大小王以外**的任意一张牌，参与各种牌型组合。\n- 两副牌 → 每局有 **2 张** 红桃级牌，即 2 个万能牌。\n- 搭配牌型时，要把红桃级牌**摆在它所替代的那个牌点位置上**，必要时说明所替代的牌型与牌点。\n- 例：打 7 时，红桃 7 可以当任意一张非王牌使用。",
    "quizLabel": "小测（3 题）",
    "questions": [
      {
        "id": "l5q1",
        "question": "逢人配指的是哪张牌？",
        "answer": "红桃级牌",
        "options": ["红桃级牌", "任意一种级牌", "大王"]
      },
      {
        "id": "l5q2",
        "question": "逢人配能当大王用吗？",
        "answer": "不能，大小王除外",
        "options": ["不能，大小王除外", "能，可以当任何牌", "只能当小王"]
      },
      {
        "id": "l5q3",
        "question": "打 7 时，场上有几张逢人配？",
        "answer": "2 张（两张红桃 7）",
        "options": ["2 张（两张红桃 7）", "1 张", "8 张"]
      }
    ]
  },
  {
    "id": 6,
    "title": "第 6 节 · 一局流程与升级",
    "ruleMarkdown": "**出牌与接风**\n- 逆时针出牌，可以不压、选择过牌。\n- **连续三人过牌**，本圈结束，最后出牌者下一圈领出。\n- **三人出完牌**，本副结束。\n- **接风（借风出牌）**：当**上游或二游**打完最后一手牌，其余各家都不压牌时，由**其搭档**承接下一圈领出牌权。\n\n**升级**\n- 只有**上游一方**能升级，按搭档的游数决定升几级：\n  - 头游 + 搭档二游 → **升 3 级**\n  - 头游 + 搭档三游 → **升 2 级**\n  - 头游 + 搭档末游 → **升 1 级**\n- 从 2 打起，逐级升到 A。\n\n**进贡与还贡**（从第二副牌开始）\n- 出牌前，**下游**向**上游**进贡全手牌中最大的一张，**红桃级牌除外**（如打 2，红桃 2 不进贡）。\n- 上游还一张**牌点不超过 10** 的牌；若全手牌都大于 10，则还最小的一张。\n- **首圈由下游领出牌**。\n- **双下**（对方两人分别拿到头游和二游）：双下方两人都要进贡，上游选牌点较大的那张，搭档选较小的，并对应还牌。\n- **抗贡**：进贡方在进贡前抓到**两个大王**，可以抗贡，不进贡，首圈改由上游领出。\n\n**过 A（获胜条件）**\n- **A 必打**。\n- **过 A 的条件**：打 A 级时，一方**有人拿到上游，且其搭档不是下游**。\n- 也就是说：**头游 + 搭档末游，不能过 A**。",
    "quizLabel": "小测（4 题）",
    "questions": [
      {
        "id": "l6q1",
        "question": "头游 + 搭档三游，升几级？",
        "answer": "2 级",
        "options": ["2 级", "1 级", "3 级"]
      },
      {
        "id": "l6q2",
        "question": "进贡时，红桃级牌要不要进贡？",
        "answer": "不进贡（红桃级牌除外）",
        "options": ["不进贡（红桃级牌除外）", "必须进贡", "只有双下时才进贡"]
      },
      {
        "id": "l6q3",
        "question": "什么情况下可以抗贡？",
        "answer": "进贡前抓到两个大王",
        "options": ["进贡前抓到两个大王", "进贡前抓到两个小王", "手牌全是级牌"]
      },
      {
        "id": "l6q4",
        "question": "打 A 时，头游 + 搭档末游，算不算过 A？",
        "answer": "不算，搭档不能是下游",
        "options": ["不算，搭档不能是下游", "算，只要有人头游就行", "算，下一局再看"]
      }
    ]
  }
];

const HIERARCHY = [
  "四大天王",
  "超过五张数的炸弹",
  "同花顺",
  "五张数炸弹",
  "四张数炸弹",
  "七种普通牌型"
];

const SOURCES = [
  "淮安市地方标准《掼蛋术语与定义》DB3208/T 173-2022",
  "国家体育总局棋牌运动管理中心 掼蛋（掼牌）竞赛规则",
  "参考条目：https://baike.baidu.com/item/掼蛋"
];

const VARIANT = "本模块采用**江苏（淮安）主流竞技规则**。民间存在若干变体，例如：顺子张数、三连对是否允许 2 对、同花顺在炸弹层级中的位置、过 A 所需局数等。若你所在牌局规则不同，以当地约定为准，可在此处记录你们的差异。";

const QUESTION_COUNT = LESSONS.reduce((total, lesson) => total + lesson.questions.length, 0);

  __exports['LESSONS'] = LESSONS;
  __exports['HIERARCHY'] = HIERARCHY;
  __exports['SOURCES'] = SOURCES;
  __exports['VARIANT'] = VARIANT;
  __exports['QUESTION_COUNT'] = QUESTION_COUNT;
  return __exports;
})();

// ---- js/progress.js ----
__m['js/progress.js'] = (() => {
  const { LESSONS: LESSONS, QUESTION_COUNT: QUESTION_COUNT } = __m['js/rules-content.js'];
  const __exports = {};

const PROGRESS_KEY = 'guandan-lab:progress';
const questions = new Map(LESSONS.flatMap(lesson => lesson.questions.map(question => [question.id, question])));

function stableHash(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return hash >>> 0;
}

function choicesFor(lesson, questionIndex) {
  const question = lesson.questions[questionIndex];
  // 按题目 id 与选项文字的稳定哈希排序；同题刷新不变，不改动原始选项。
  return question.options
    .map((value, index) => ({ value, index, hash: stableHash(`${question.id}:${value}`) }))
    .sort((left, right) => left.hash - right.hash || left.index - right.index)
    .map(option => option.value);
}

function gradeAnswer(questionId, value) {
  const question = questions.get(questionId);
  return Boolean(question && value === question.answer);
}

function sanitizeProgress(raw) {
  const clean = { version: 1, lesson: 1, answers: {} };
  if (!raw || raw.version !== 1) return clean;
  if (Number.isInteger(raw.lesson) && raw.lesson >= 1 && raw.lesson <= LESSONS.length) clean.lesson = raw.lesson;
  if (!raw.answers || typeof raw.answers !== 'object' || Array.isArray(raw.answers)) return clean;
  for (const [id, question] of questions) {
    const entry = Object.hasOwn(raw.answers, id) ? raw.answers[id] : null;
    if (entry && question.options.includes(entry.value)) {
      clean.answers[id] = { value: entry.value, checked: entry.checked === true };
    }
  }
  return clean;
}

class ProgressStore {
  constructor(storageFactory = () => globalThis.localStorage) {
    this.data = sanitizeProgress(null);
    this.storage = null;
    this.status = '进度保存在此浏览器。';
    try {
      this.storage = storageFactory();
      if (!this.storage) throw new Error('Storage unavailable');
      const saved = this.storage.getItem(PROGRESS_KEY);
      if (saved !== null) this.data = sanitizeProgress(JSON.parse(saved));
    } catch {
      this.status = this.storage
        ? '旧进度无法读取，已从空白进度开始。'
        : '浏览器存储不可用，本次进度仅在当前页面保留。';
    }
  }

  save() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(PROGRESS_KEY, JSON.stringify(this.data));
      this.status = '进度已保存在此浏览器。';
      return true;
    } catch {
      this.status = '进度未能保存，刷新后可能丢失；仍可继续学习。';
      return false;
    }
  }

  selectLesson(id) {
    if (!Number.isInteger(id) || id < 1 || id > LESSONS.length) return false;
    this.data.lesson = id;
    this.save();
    return true;
  }

  selectAnswer(id, value) {
    if (!questions.get(id)?.options.includes(value)) return false;
    this.data.answers[id] = { value, checked: false };
    this.save();
    return true;
  }

  checkAnswer(id) {
    if (!this.data.answers[id]) return false;
    this.data.answers[id].checked = true;
    this.save();
    return true;
  }

  summary() {
    const lessons = LESSONS.map(lesson => {
      let checked = 0;
      let correct = 0;
      for (const question of lesson.questions) {
        const entry = this.data.answers[question.id];
        if (entry?.checked) {
          checked += 1;
          if (gradeAnswer(question.id, entry.value)) correct += 1;
        }
      }
      return { id: lesson.id, total: lesson.questions.length, checked, correct };
    });
    return {
      total: QUESTION_COUNT,
      checked: lessons.reduce((sum, lesson) => sum + lesson.checked, 0),
      correct: lessons.reduce((sum, lesson) => sum + lesson.correct, 0),
      lessons,
    };
  }
}

  __exports['PROGRESS_KEY'] = PROGRESS_KEY;
  __exports['choicesFor'] = choicesFor;
  __exports['gradeAnswer'] = gradeAnswer;
  __exports['sanitizeProgress'] = sanitizeProgress;
  __exports['ProgressStore'] = ProgressStore;
  return __exports;
})();

// ---- js/content-renderer.js ----
__m['js/content-renderer.js'] = (() => {
  const __exports = {};
// Only the Markdown subset present in the approved TASK is supported.
// All text uses text nodes; content is never interpreted as HTML.
function element(tag, attributes = {}, text = null) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  if (text !== null) node.textContent = text;
  return node;
}

function appendInline(node, markdown) {
  const parts = markdown.split(/(\*\*[^*]+\*\*)/g);
  for (const part of parts) {
    if (part.startsWith('**') && part.endsWith('**')) {
      node.append(element('strong', {}, part.slice(2, -2)));
    } else {
      node.append(document.createTextNode(part));
    }
  }
  return node;
}

function parseBlocks(markdown) {
  const blocks = [];
  const lines = markdown.split('\n');
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line === '') { index += 1; continue; }
    if (line.startsWith('|')) {
      const rows = [];
      while (index < lines.length && lines[index].startsWith('|')) {
        const cells = lines[index].slice(1, -1).split('|').map(cell => cell.trim());
        if (!cells.every(cell => /^:?-+:?$/.test(cell))) rows.push(cells);
        index += 1;
      }
      blocks.push({ type: 'table', rows });
    } else if (/^\s*- /.test(line)) {
      const items = [];
      while (index < lines.length && /^\s*- /.test(lines[index])) {
        const match = lines[index].match(/^(\s*)- (.*)$/);
        const item = { text: match[2], children: [] };
        if (match[1].length > 0 && items.length > 0) items.at(-1).children.push(item);
        else items.push(item);
        index += 1;
      }
      blocks.push({ type: 'list', items });
    } else if (line.startsWith('> ')) {
      blocks.push({ type: 'quote', text: line.slice(2) });
      index += 1;
    } else {
      blocks.push({ type: 'paragraph', text: line });
      index += 1;
    }
  }
  return blocks;
}

function renderList(items) {
  const list = element('ul');
  for (const item of items) {
    const li = appendInline(element('li'), item.text);
    if (item.children.length) li.append(renderList(item.children));
    list.append(li);
  }
  return list;
}

function renderMarkdown(markdown) {
  const fragment = document.createDocumentFragment();
  for (const block of parseBlocks(markdown)) {
    if (block.type === 'list') fragment.append(renderList(block.items));
    else if (block.type === 'table') {
      const table = element('table', { class: 'rule-table', 'aria-label': '十种牌型' });
      const head = element('thead');
      const body = element('tbody');
      block.rows.forEach((cells, index) => {
        const row = element('tr');
        for (const cell of cells) row.append(appendInline(element(index === 0 ? 'th' : 'td', index === 0 ? { scope: 'col' } : {}), cell));
        (index === 0 ? head : body).append(row);
      });
      table.append(head, body);
      fragment.append(table);
    } else if (block.type === 'quote') {
      const quote = element('blockquote');
      quote.append(appendInline(element('p'), block.text));
      fragment.append(quote);
    } else fragment.append(appendInline(element('p'), block.text));
  }
  return fragment;
}

  __exports['element'] = element;
  __exports['appendInline'] = appendInline;
  __exports['parseBlocks'] = parseBlocks;
  __exports['renderMarkdown'] = renderMarkdown;
  return __exports;
})();

// ---- js/demos.js ----
__m['js/demos.js'] = (() => {
  const { LESSONS: LESSONS, HIERARCHY: HIERARCHY } = __m['js/rules-content.js'];
  const { element: element, appendInline: appendInline } = __m['js/content-renderer.js'];
  const __exports = {};

// Fixed teaching examples only. There is no hand evaluator or deal generation.
const comparisonNotes = LESSONS[3].ruleMarkdown.split('\n').filter(line => line.startsWith('- ')).map(line => line.slice(2));
const sameSuit = ['4', '5', '6', '7', '8'].map(rank => ({ rank, suit: '♠' }));
const bomb = ['♠', '♥', '♣', '♦', '♠', '♣'].map(suit => ({ rank: '7', suit }));
const triple = ['♠', '♣', '♦'].map(suit => ({ rank: '6', suit }));
const pair = rank => ['♠', '♣'].map(suit => ({ rank, suit }));

const COMPARISONS = [
  {
    id: 'straight-five', title: '同花顺 vs 五张炸弹',
    left: { label: '同花顺', cards: sameSuit }, right: { label: '五张炸弹', cards: bomb.slice(0, 5) },
    result: '同花顺', winner: 'left', reason: comparisonNotes[0],
  },
  {
    id: 'six-straight', title: '六张炸弹 vs 同花顺',
    left: { label: '六张炸弹', cards: bomb }, right: { label: '同花顺', cards: sameSuit },
    result: '六张炸弹', winner: 'left', reason: comparisonNotes[0],
  },
  {
    id: 'full-house', title: '666+77 vs 666+KK',
    left: { label: '666+77', cards: [...triple, ...pair('7')] }, right: { label: '666+KK', cards: [...triple, ...pair('K')] },
    result: '一样大（只比三张）', winner: 'equal', reason: comparisonNotes[2],
  },
  {
    id: 'pair-single', title: '对子 vs 单张',
    left: { label: '对子 · 44', cards: pair('4') }, right: { label: '单张 · 7', cards: [{ rank: '7', suit: '♣' }] },
    result: '不能，不同牌型不能互压', winner: 'incomparable', reason: comparisonNotes[1],
  },
  {
    id: 'kings-six', title: '四大天王 vs 六张炸弹',
    left: { label: '四大天王', cards: ['大王', '大王', '小王', '小王'].map(rank => ({ rank, suit: '' })) },
    right: { label: '六张炸弹', cards: bomb },
    result: '四大天王', winner: 'left', reason: HIERARCHY.join(' > '),
  },
];

const WILDCARD = {
  level: '7',
  wild: { rank: '7', suit: '♥' },
  target: { rank: '6', suit: '♠' },
  targetIndex: 2,
  hand: sameSuit,
  result: '同花顺 · ♠45678',
  context: LESSONS[4].ruleMarkdown.split('\n')[3].slice(2),
  explanation: LESSONS[4].ruleMarkdown.split('\n')[2].slice(2),
};

function cardLabel(card) {
  const suits = { '♠': '黑桃', '♥': '红桃', '♣': '梅花', '♦': '方块' };
  return `${suits[card.suit] || ''}${card.rank}`;
}

function renderCard(card) {
  const red = ['♥', '♦'].includes(card.suit) || card.rank === '大王';
  const joker = !card.suit;
  const node = element('span', { class: `playing-card${red ? ' red' : ''}${joker ? ' joker' : ''}`, role: 'img', 'aria-label': cardLabel(card) });
  node.append(element('span', { 'aria-hidden': 'true' }, card.rank));
  if (card.suit) node.append(element('span', { class: 'suit', 'aria-hidden': 'true' }, card.suit));
  return node;
}

function renderHand(hand) {
  const wrapper = element('div', { class: 'hand' });
  wrapper.append(element('h4', {}, hand.label));
  const cards = element('div', { class: 'cards', role: 'group', 'aria-label': hand.label });
  cards.append(...hand.cards.map(renderCard));
  wrapper.append(cards);
  return wrapper;
}

function renderComparisonDemo() {
  const section = element('section', { class: 'demo', 'aria-labelledby': 'compare-title' });
  section.append(element('h3', { id: 'compare-title' }, '动手看一看 · 牌型对压'));
  const controls = element('div', { class: 'demo-tabs', role: 'group', 'aria-label': '选择固定对压案例' });
  const stage = element('div', { class: 'matchup', id: 'compare-stage', role: 'group', 'aria-label': COMPARISONS[0].title });
  const reveal = element('button', { class: 'button primary', type: 'button', 'aria-controls': 'compare-result', 'aria-expanded': 'false' }, '查看结果与原因');
  const result = element('div', { class: 'demo-result', id: 'compare-result', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  result.hidden = true;
  let selected = COMPARISONS[0];
  const buttons = COMPARISONS.map((item, index) => {
    const button = element('button', { class: 'button secondary', type: 'button', 'aria-pressed': index === 0, 'aria-controls': 'compare-stage' }, item.title);
    button.addEventListener('click', () => {
      selected = item;
      buttons.forEach((node, current) => node.setAttribute('aria-pressed', String(current === index)));
      updateStage();
    });
    return button;
  });
  function updateStage() {
    stage.setAttribute('aria-label', selected.title);
    stage.replaceChildren(renderHand(selected.left), element('span', { class: 'versus', 'aria-hidden': 'true' }, 'VS'), renderHand(selected.right));
    result.replaceChildren();
    result.hidden = true;
    reveal.setAttribute('aria-expanded', 'false');
  }
  reveal.addEventListener('click', () => {
    result.hidden = false;
    result.replaceChildren(element('strong', {}, `结果：${selected.result}`), appendInline(element('p'), selected.reason));
    reveal.setAttribute('aria-expanded', 'true');
  });
  controls.append(...buttons);
  updateStage();
  section.append(controls, stage, reveal, result);
  return section;
}

function renderWildcardDemo() {
  const section = element('section', { class: 'demo', 'aria-labelledby': 'wildcard-title' });
  section.append(element('h3', { id: 'wildcard-title' }, '动手看一看 · 红桃级牌替代'));
  section.append(appendInline(element('p'), WILDCARD.context));
  const stage = element('div', { class: 'wildcard-stage' });
  const source = element('div', { class: 'cards', role: 'group', 'aria-label': '红桃级牌' });
  source.append(renderCard(WILDCARD.wild));
  const cards = element('div', { class: 'cards', id: 'wildcard-hand', role: 'group', 'aria-label': '等待补入黑桃6的位置' });
  stage.append(element('p', {}, '红桃级牌'), source, element('p', {}, '把它放到 ♠6 的位置'), cards);
  const toggle = element('button', { type: 'button', class: 'button primary', 'aria-pressed': 'false', 'aria-controls': 'wildcard-hand wildcard-result' }, '用红桃 7 替代 ♠6');
  const result = element('div', { id: 'wildcard-result', class: 'demo-result', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  result.hidden = true;
  let replaced = false;
  function updateCards() {
    cards.replaceChildren(...WILDCARD.hand.map((card, index) => {
      if (index !== WILDCARD.targetIndex) return renderCard(card);
      const slot = element('span', { class: 'wildcard-slot' });
      slot.append(replaced ? renderCard(WILDCARD.wild) : element('span', { class: 'playing-card empty', role: 'img', 'aria-label': '空位：黑桃6' }, '?'));
      slot.append(element('small', {}, replaced ? '作 ♠6' : '♠6 空位'));
      return slot;
    }));
    source.hidden = replaced;
    cards.setAttribute('aria-label', replaced ? '红桃7替代黑桃6，组成黑桃45678同花顺' : '等待补入黑桃6的位置');
  }
  toggle.addEventListener('click', () => {
    replaced = !replaced;
    updateCards();
    toggle.setAttribute('aria-pressed', String(replaced));
    toggle.textContent = replaced ? '还原红桃 7' : '用红桃 7 替代 ♠6';
    result.hidden = !replaced;
    result.replaceChildren();
    if (replaced) result.append(element('strong', {}, WILDCARD.result), appendInline(element('p'), WILDCARD.explanation));
  });
  updateCards();
  section.append(stage, toggle, result);
  return section;
}

  __exports['COMPARISONS'] = COMPARISONS;
  __exports['WILDCARD'] = WILDCARD;
  __exports['renderComparisonDemo'] = renderComparisonDemo;
  __exports['renderWildcardDemo'] = renderWildcardDemo;
  return __exports;
})();

// ---- js/rules-view.js ----
__m['js/rules-view.js'] = (() => {
  const { LESSONS: LESSONS, SOURCES: SOURCES, VARIANT: VARIANT } = __m['js/rules-content.js'];
  const { choicesFor: choicesFor, gradeAnswer: gradeAnswer } = __m['js/progress.js'];
  const { element: element, appendInline: appendInline, renderMarkdown: renderMarkdown } = __m['js/content-renderer.js'];
  const { renderComparisonDemo: renderComparisonDemo, renderWildcardDemo: renderWildcardDemo } = __m['js/demos.js'];
  const __exports = {};

function renderNavigation(nav) {
  for (const lesson of LESSONS) {
    const link = element('a', { href: `#lesson-${lesson.id}`, class: 'chapter-link', id: `chapter-${lesson.id}` });
    link.append(element('span', {}, lesson.title), element('small', { id: `chapter-progress-${lesson.id}` }, `答对 0 / ${lesson.questions.length}`));
    nav.append(link);
  }
}

function updateProgress(store) {
  const summary = store.summary();
  document.getElementById('progress-summary').textContent = `已核对 ${summary.checked} / ${summary.total} 题 · 答对 ${summary.correct} 题`;
  const meter = document.getElementById('quiz-progress');
  meter.max = summary.total;
  meter.value = summary.correct;
  meter.textContent = `${summary.correct} / ${summary.total}`;
  document.getElementById('storage-status').textContent = store.status;
  for (const lesson of summary.lessons) {
    document.getElementById(`chapter-progress-${lesson.id}`).textContent = `答对 ${lesson.correct} / ${lesson.total}`;
    const link = document.getElementById(`chapter-${lesson.id}`);
    if (store.data.lesson === lesson.id) link.setAttribute('aria-current', 'step');
    else link.removeAttribute('aria-current');
  }
}

function renderQuiz(lesson, store) {
  const section = element('section', { class: 'quiz', 'aria-labelledby': 'quiz-title' });
  section.append(element('h3', { id: 'quiz-title' }, lesson.quizLabel), element('p', {}, '选择答案后点击「核对答案」，可修改答案并再次核对。'));
  lesson.questions.forEach((question, index) => {
    const form = element('form', { class: 'quiz-form', 'aria-label': question.question });
    const fieldset = element('fieldset', { 'aria-describedby': `${question.id}-feedback` });
    const legend = element('legend');
    legend.append(element('span', { 'aria-hidden': 'true' }, `${index + 1}. `), element('span', {}, question.question));
    const choices = element('div', { class: 'choices' });
    const feedback = element('p', { id: `${question.id}-feedback`, class: 'feedback', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
    function showFeedback() {
      const entry = store.data.answers[question.id];
      if (!entry?.checked) {
        feedback.textContent = '';
        feedback.className = 'feedback';
        return;
      }
      const correct = gradeAnswer(question.id, entry.value);
      feedback.className = `feedback ${correct ? 'correct' : 'incorrect'}`;
      feedback.textContent = `${correct ? '回答正确。' : '回答不正确。'}正确答案：${question.answer}`;
    }
    choicesFor(lesson, index).forEach((answer, optionIndex) => {
      const id = `${question.id}-option-${optionIndex}`;
      const label = element('label', { class: 'choice', for: id });
      const input = element('input', { type: 'radio', id, name: question.id, value: answer, required: '' });
      input.checked = store.data.answers[question.id]?.value === answer;
      input.addEventListener('change', () => {
        store.selectAnswer(question.id, answer);
        showFeedback();
        updateProgress(store);
      });
      label.append(input, element('span', {}, answer));
      choices.append(label);
    });
    const submit = element('button', { class: 'button secondary', type: 'submit' }, '核对答案');
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!store.checkAnswer(question.id)) {
        feedback.textContent = '请先选择一个答案。';
        return;
      }
      showFeedback();
      updateProgress(store);
    });
    fieldset.append(legend, choices, submit, feedback);
    form.append(fieldset);
    showFeedback();
    section.append(form);
  });
  return section;
}

function renderLesson(host, id, store) {
  const lesson = LESSONS[id - 1];
  host.setAttribute('aria-busy', 'true');
  const title = element('h2', { id: 'lesson-title', class: 'lesson-title', tabindex: '-1' }, lesson.title);
  const copy = element('div', { class: 'rule-copy' });
  copy.append(renderMarkdown(lesson.ruleMarkdown));
  host.replaceChildren(element('p', { class: 'lesson-kicker' }, `规则入门 / ${String(id).padStart(2, '0')}`), title, copy);
  if (id === 4) host.append(renderComparisonDemo());
  if (id === 5) host.append(renderWildcardDemo());
  host.append(renderQuiz(lesson, store));
  const pager = element('nav', { class: 'lesson-pager', 'aria-label': '按顺序浏览课程' });
  if (id > 1) pager.append(element('a', { class: 'button secondary', href: `#lesson-${id - 1}` }, `← 上一节：${LESSONS[id - 2].title.split(' · ')[1]}`));
  if (id < LESSONS.length) pager.append(element('a', { class: 'button primary', href: `#lesson-${id + 1}` }, `下一节：${LESSONS[id].title.split(' · ')[1]} →`));
  else pager.append(element('a', { class: 'button primary', href: '#lesson-1' }, '回到第一节'));
  host.append(pager);
  host.setAttribute('aria-busy', 'false');
  updateProgress(store);
  return title;
}

function renderSources(host) {
  host.append(element('h2', {}, '规则来源'));
  const sources = element('ul', { class: 'source-list' });
  for (const source of SOURCES) {
    const item = element('li');
    if (source.startsWith('参考条目：')) {
      const url = source.slice('参考条目：'.length);
      item.append(document.createTextNode('参考条目：'), element('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, url));
    } else item.textContent = source;
    sources.append(item);
  }
  const variant = element('section', { class: 'variant', 'aria-labelledby': 'variant-title' });
  variant.append(element('h2', { id: 'variant-title' }, '变体提示'), appendInline(element('blockquote'), VARIANT));
  variant.append(element('label', { for: 'variant-notes' }, '记录你们牌局的差异'), element('textarea', { id: 'variant-notes', rows: 3, maxlength: 2000, 'aria-describedby': 'variant-note' }), element('p', { id: 'variant-note', class: 'note' }, '差异记录仅在本次页面中保留，刷新后清空；小测按本模块规则判分。'));
  host.append(sources, variant);
}

  __exports['renderNavigation'] = renderNavigation;
  __exports['updateProgress'] = updateProgress;
  __exports['renderLesson'] = renderLesson;
  __exports['renderSources'] = renderSources;
  return __exports;
})();

// ---- js/match.js ----
__m['js/match.js'] = (() => {
  const { RANKS: RANKS, Table: Table, deal: deal, power: power, naturalPower: naturalPower, isWild: isWild, partnerOf: partnerOf } = __m['js/engine/index.js'];
  const __exports = {};

const teamOf = seat => seat % 2;
const fail = (code, message) => ({ ok: false, code, message });

function upgradedLevel(level, steps) {
  const index = RANKS.indexOf(level);
  if (index < 0 || !Number.isInteger(steps) || steps < 0) throw new RangeError('等级或升级数无效。');
  return RANKS[Math.min(RANKS.length - 1, index + steps)];
}

function checkResult(result) {
  if (!Array.isArray(result) || result.length !== 4 || [...result].sort().join(',') !== '0,1,2,3') {
    throw new Error('结算需要上游、二游、三游、下游四个不同座位。');
  }
}

function calculateUpgrade(result, levels) {
  checkResult(result);
  if (!Array.isArray(levels) || levels.length !== 2 || levels.some(level => !RANKS.includes(level))) {
    throw new Error('需要两队各自的有效等级。');
  }
  const winner = teamOf(result[0]);
  const partnerPlace = result.indexOf(partnerOf(result[0])) + 1;
  const steps = 5 - partnerPlace;
  const nextLevels = [...levels];
  nextLevels[winner] = upgradedLevel(levels[winner], steps);
  return { result: [...result], winner, partnerPlace, steps, beforeLevels: [...levels],
    levels: nextLevels, nextLevel: nextLevels[winner] };
}

// No suit ordering is introduced: equally powerful physical cards are equivalent
// for tribute. Preserve the deal's order when choosing a witness of the maximum.
function tributeCard(hand, level) {
  return hand.filter(card => !isWild(card, level))
    .reduce((best, card) => !best || power(card, level) > power(best, level) ? card : best, null);
}

function canResist(hands, donors) {
  return donors.flatMap(seat => hands[seat]).filter(card => card.rank === 'BJ').length === 2;
}

function calculateSettlement(result, levels, playedLevel) {
  const summary = calculateUpgrade(result, levels);
  // 业务方裁决：按获胜队在本副开始前的等级判资格；levelTeam 仅记录级牌来源。
  const winnerWasAtA = summary.beforeLevels[summary.winner] === 'A';
  const passedA = playedLevel === 'A' && winnerWasAtA && summary.partnerPlace !== 4;
  const aMessage = playedLevel !== 'A' || passedA ? '' : !winnerWasAtA
    ? '本副打 A，但获胜队在本副开始前的等级不是 A：按正常规则升级，本副不触发过 A。'
    : '头游的搭档为末游，未过 A，继续留在 A 级。';
  return { ...summary, passedA, aMessage };
}

function returnChoices(hand, level) {
  const low = hand.filter(card => naturalPower(card) >= 2 && naturalPower(card) <= 10);
  if (low.length) return low;
  const minimum = Math.min(...hand.map(card => power(card, level)));
  return hand.filter(card => power(card, level) === minimum);
}

function prepareTribute(hands, result, level) {
  checkResult(result);
  // Use the existing validator and copy identities; the completed Table is never
  // reused or changed. Exchanges happen exclusively on the upcoming deal.
  const nextHands = new Table({ hands, level }).hands;
  const head = result[0], double = result[1] === partnerOf(head);
  // 双下：头游与二游同队，输方三游、下游都进贡。
  // 单下：头游搭档为三游或末游，由输方游数较差者进贡；末游可能是赢方搭档。
  const losers = result.filter(seat => teamOf(seat) !== teamOf(head));
  const donors = double ? result.slice(2) : losers.slice(-1);
  const pending = { hands: nextHands, level, kind: double ? 'double' : 'single', donors,
    resisted: canResist(nextHands, donors), leadSeat: head, exchanges: [] };
  if (pending.resisted) return pending;
  const tributes = donors.map(from => ({ from, tribute: tributeCard(nextHands[from], level) }));
  if (tributes.some(entry => !entry.tribute)) throw new Error('规则未决：手中只有红桃级牌，无可进贡的牌。完整 27 张发牌不会出现此情形。');
  // Seats increase counterclockwise in Table. Walk 0 → 3 → 2 → 1 clockwise,
  // starting at the head, when two tribute points are equal (§2.3.4).
  const clockwiseDistance = seat => (head - seat + 4) % 4;
  tributes.sort((a, b) => power(b.tribute, level) - power(a.tribute, level)
    || clockwiseDistance(a.from) - clockwiseDistance(b.from));
  pending.exchanges = tributes.map((entry, index) => ({ ...entry, to: index === 0 ? head : partnerOf(head), returned: null, returnMode: null }));
  pending.leadSeat = pending.exchanges[0].from;
  for (const exchange of pending.exchanges) transfer(nextHands, exchange.from, exchange.to, exchange.tribute);
  for (const exchange of pending.exchanges) {
    const choices = returnChoices(nextHands[exchange.to], level);
    if (exchange.to === 0 && choices.length !== 1) continue;
    // A bounded return choice only; G3's play policy is neither called nor changed.
    // Prefer smaller power, so eligible level cards are never actively recommended.
    const card = choices.reduce((best, c) => power(c, level) < power(best, level) ? c : best);
    completeReturn(pending, exchange, card, exchange.to === 0 ? 'unique' : 'ai');
  }
  return pending;
}

function transfer(hands, from, to, card) {
  hands[from] = hands[from].filter(c => c.id !== card.id);
  hands[to].push(card);
}

function completeReturn(pending, exchange, card, mode) {
  transfer(pending.hands, exchange.to, exchange.from, card);
  exchange.returned = card;
  exchange.returnMode = mode;
}

// One Table per deal, with all G1 play/pass logic left untouched. Nothing here
// is persisted or passed to the G3 policy. Injected factories are offline fixtures.
class Match {
  constructor({ tableFactory, dealHands = deal, levels = ['2', '2'], levelTeam = null } = {}) {
    if (levels.length !== 2 || levels.some(level => !RANKS.includes(level))) throw new Error('两队等级无效。');
    if (levelTeam !== null && ![0, 1].includes(levelTeam)) throw new Error('级牌所属队无效。');
    this.dealHands = dealHands;
    this.table = tableFactory ? tableFactory() : new Table({ hands: dealHands(), level: '2', leadSeat: 0 });
    this.levels = [...levels];
    this.levelTeam = levelTeam;
    this.playedLevel = this.table.level;
    this.dealNumber = 1;
    this.phase = 'playing';
    this.settlement = null;
    this.pending = null;
    this.winner = null;
    this.history = [];
  }

  get ready() { return Boolean(this.pending && this.pending.exchanges.every(exchange => exchange.returned)); }
  get legalReturns() {
    return this.pending?.exchanges.some(exchange => exchange.to === 0 && !exchange.returned)
      ? returnChoices(this.pending.hands[0], this.pending.level) : [];
  }
  play(seat, cards, declaration = null) {
    if (this.phase !== 'playing') return fail('BETWEEN_DEALS', '本副已结束，请先完成副间处理。');
    const result = this.table.play(seat, cards, declaration);
    if (result.ok) this.settle();
    return result;
  }
  pass(seat) {
    if (this.phase !== 'playing') return fail('BETWEEN_DEALS', '本副已结束，请先完成副间处理。');
    const result = this.table.pass(seat);
    if (result.ok) this.settle();
    return result;
  }
  settle() {
    if (this.phase !== 'playing' || !this.table.ended) return this.settlement;
    const summary = calculateSettlement(this.table.result, this.levels, this.playedLevel);
    const pending = summary.passedA ? null : prepareTribute(this.dealHands(), summary.result, summary.nextLevel);
    this.settlement = { ...summary, dealNumber: this.dealNumber, playedLevel: this.playedLevel, levelTeam: this.levelTeam };
    this.levels = [...summary.levels];
    this.pending = pending;
    this.phase = summary.passedA ? 'ended' : 'settlement';
    this.winner = summary.passedA ? summary.winner : null;
    this.history.push(this.settlement);
    return this.settlement;
  }
  returnTribute(cardId) {
    if (this.phase !== 'settlement') return fail('NOT_RETURN_PHASE', '当前不在还贡阶段。');
    const exchange = this.pending.exchanges.find(e => e.to === 0 && !e.returned);
    if (!exchange) return fail('NO_RETURN_PENDING', '当前没有需要你选择的还贡。');
    const hand = this.pending.hands[0], card = hand.find(c => c.id === cardId);
    if (!card) return fail('NOT_IN_HAND', '请选择你当前手牌中的一张实体牌还贡。');
    if (!this.legalReturns.some(c => c.id === card.id)) {
      const low = hand.some(c => naturalPower(c) >= 2 && naturalPower(c) <= 10);
      return fail('INVALID_RETURN', low ? '还贡只能选自然点数 2–10 的牌；J、Q、K、A 和王不能还。'
        : '全手牌自然点数都大于 10，只能还当前最小牌。');
    }
    completeReturn(this.pending, exchange, card, 'human');
    return { ok: true, card };
  }
  nextDeal() {
    if (this.phase !== 'settlement') return fail('NOT_SETTLED', this.phase === 'ended' ? '整场已经结束，请重新发牌。' : '请先打完本副。');
    if (!this.ready) return fail('RETURN_REQUIRED', '请先选择并确认还贡牌，再开始下一副。');
    const next = new Table({ hands: this.pending.hands, level: this.pending.level, leadSeat: this.pending.leadSeat });
    const { hands: _hands, ...details } = this.pending;
    this.settlement.tribute = details;
    this.table = next;
    this.levelTeam = this.settlement.winner;
    this.playedLevel = next.level;
    this.dealNumber += 1;
    this.phase = 'playing';
    this.pending = null;
    this.settlement = null;
    return { ok: true };
  }
}

  __exports['teamOf'] = teamOf;
  __exports['upgradedLevel'] = upgradedLevel;
  __exports['calculateUpgrade'] = calculateUpgrade;
  __exports['tributeCard'] = tributeCard;
  __exports['canResist'] = canResist;
  __exports['calculateSettlement'] = calculateSettlement;
  __exports['returnChoices'] = returnChoices;
  __exports['prepareTribute'] = prepareTribute;
  __exports['Match'] = Match;
  return __exports;
})();

// ---- js/recording.js ----
__m['js/recording.js'] = (() => {
  const { legalMoves: legalMoves, identify: identify, interpretationKey: interpretationKey, compare: compare, TYPE_NAMES: TYPE_NAMES } = __m['js/engine/index.js'];
  const { decide: decide, observeTable: observeTable, isBomb: isBomb } = __m['js/ai.js'];
  const __exports = {};

const APP_VERSION = '0.5.0';
const RULE_VERSION = '江苏（淮安）主流竞技规则 / R-接风-1 / G4 裁决 2026-11-28';
const HONESTY = [
  '偏离（deviation）是机械比较，不是棋力评判，不等于你打错了；多解局面需要结合全局。',
  '参考选择来自入门级启发式 AI，不代表最优解；与参考不同不代表打错。',
  '单场记录不足以判断水平，需要多场累积。',
];
const clone = value => JSON.parse(JSON.stringify(value));
const cardCopy = card => ({ id: card.id, rank: card.rank, suit: card.suit });
const snapshotPlay = (cards, play) => ({ type: play.type, power: play.power, size: play.size,
  cards: cards.map(cardCopy), canonical: play.canonical.map(cardCopy), wildUse: clone(play.wildUse) });
const freeze = value => {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};

// The policy receives a detached, frozen observation, including maximum.play.
// No Table, opponent hand, deal factory or random source is passed to it.
function referenceFor(table, { policy = decide, aiOptions } = {}) {
  try {
    const before = JSON.stringify(table);
    const observation = freeze(clone(observeTable(table, 0)));
    const input = JSON.stringify(observation);
    const result = policy(observation, aiOptions);
    if (JSON.stringify(table) !== before || JSON.stringify(observation) !== input) throw new Error('参考调用改变状态');
    if (!result || typeof result.reason !== 'string' || !result.reason) return null;
    if (result.action === 'pass') return observation.maximum ? { action: 'pass', reason: result.reason } : null;
    if (result.action !== 'play' || !Array.isArray(result.cards) || !result.play) return null;
    if (result.cards.some(c => !observation.hand.some(h => h.id === c.id && h.rank === c.rank && h.suit === c.suit))) return null;
    if (!identify(result.cards, observation.level).some(p => interpretationKey(p) === interpretationKey(result.play))) return null;
    if (observation.maximum && compare(result.play, observation.maximum.play, observation.level) !== 1) return null;
    return { action: 'play', play: snapshotPlay(result.cards, result.play), reason: result.reason };
  } catch {
    // Missing/failed/malformed references must never block a valid human action.
    return null;
  }
}

function classifyDeviation({ maximum, legalMoves: moves, chosen, reference }) {
  if (!reference) return { deviation: 'reference_unavailable', deviationDetail: '参考选择暂不可用；本手已记录，对局继续。' };
  if (chosen.action === 'play') {
    const used = chosen.play;
    if (maximum) {
      const smaller = moves.filter(p => p.type === used.type && p.size === used.size && p.power < used.power)
        .sort((a, b) => a.power - b.power)[0];
      if (smaller) return { deviation: 'suboptimal', deviationDetail: `同样能压，可用更小的${TYPE_NAMES[smaller.type]}（power ${smaller.power}），你用了${TYPE_NAMES[used.type]}（power ${used.power}）。`, alternative: smaller };
      const ordinary = moves.find(p => !isBomb(p));
      if (isBomb(used) && ordinary) return { deviation: 'suboptimal', deviationDetail: '有普通牌可压，你先用了炸弹。', alternative: ordinary };
    } else {
      const larger = [...moves].sort((a, b) => b.size - a.size)[0];
      if (larger?.size > used.size) return { deviation: 'costlier', deviationDetail: `可以一次出 ${larger.size} 张，你只出了 ${used.size} 张；仅作提示，留牌也可能合理。`, alternative: larger };
    }
  }
  return { deviation: 'none', deviationDetail: chosen.action === 'pass' ? '本手过牌，未触发机械偏离条件。' : '未触发机械偏离条件。' };
}

const playKey = play => JSON.stringify([play.type, play.power, play.size,
  play.cards.map(c => c.id).sort(), play.canonical.map(c => [c.id, c.rank, c.suit]).sort()]);

// legalMoves enumerates template witnesses, not every interchangeable physical
// subset. Include a Table-validated human variant, then retain the first 30 in
// documented order: chosen, mechanical witness, reference, engine order.
function retainMoves(moves, chosen, reference, alternative) {
  const ordered = new Map();
  for (const play of [chosen.play, alternative, reference?.play, ...moves]) {
    if (play) ordered.set(playKey(play), play);
  }
  const all = [...ordered.values()];
  return { legalMoves: clone(all.slice(0, 30)), legalMovesTotal: all.length, legalMovesTruncated: all.length > 30 };
}

function summarize(record) {
  const decisions = record.decisions, winner = record.winner;
  return { deals: record.deals.length, completedDeals: record.deals.filter(d => d.result).length,
    status: record.status, winner, passedA: record.status === 'ended',
    result: record.status === 'ended' ? `${winner === 0 ? '你方' : '对方'}过 A 获胜`
      : record.status === 'abandoned' ? '已重开，原场未完成' : record.status === 'settlement' ? '副间结算，整场未完成' : '进行中，尚未过 A',
    totalActions: record.deals.reduce((sum, d) => sum + d.actions.length, 0), yourActions: decisions.length,
    suboptimal: decisions.filter(d => d.deviation === 'suboptimal').length,
    costlier: decisions.filter(d => d.deviation === 'costlier').length,
    bombs: decisions.filter(d => d.chosen.action === 'play' && isBomb(d.chosen.play)).length,
    passes: decisions.filter(d => d.chosen.action === 'pass').length, levels: [...record.levels] };
}

const tributeCopy = pending => {
  if (!pending) return null;
  const { hands: _hands, ...details } = pending;
  return clone(details);
};
let sequence = 0;

// Records only accepted actions. The unfinished human turn is held privately,
// captured on entry, and becomes a decision only once play/pass succeeds.
class MatchRecorder {
  constructor(match, { now = () => performance.now(), dateNow = () => new Date().toISOString(),
    referenceOptions, onChange = () => {} } = {}) {
    this.match = match;
    this.now = now; this.dateNow = dateNow; this.referenceOptions = referenceOptions; this.onChange = onChange;
    this.previousHumanEnd = now(); this.pending = null; this.step = 0;
    const startedAt = dateNow();
    this.data = { id: `match-${startedAt}-${++sequence}`, appVersion: APP_VERSION, ruleVersion: RULE_VERSION,
      startedAt, updatedAt: startedAt, endedAt: null, status: match.phase, winner: null,
      levels: [...match.levels], deals: [], decisions: [], summary: null };
    this.addDeal(null);
    this.sync(false);
  }
  addDeal(tribute) {
    const m = this.match;
    this.data.deals.push({ deal: m.dealNumber, level: m.playedLevel, leadSeat: m.table.leadSeat,
      levelsBefore: [...m.levels], tribute, nextTribute: null, result: null, upgrade: null, actions: [] });
  }
  beginTurn() {
    const m = this.match, t = m.table;
    if (this.pending || m.phase !== 'playing' || t.turnSeat !== 0 || t.ended || t.unresolved) return;
    this.pending = { deal: m.dealNumber, round: t.roundNumber, step: this.step + 1,
      dealStep: this.data.deals.at(-1).actions.length + 1, level: t.level,
      handBefore: t.hands[0].map(cardCopy), countsBefore: [1, 2, 3].map(seat => ({ seat, count: t.hands[seat].length })),
      maximum: t.trick.maximum ? { seat: t.trick.maximum.seat, ...snapshotPlay(t.trick.maximum.cards, t.trick.maximum.play) } : null,
      legalMoves: legalMoves(t.hands[0], t.level, t.trick.maximum?.play || null).map(m => snapshotPlay(m.cards, m.play)),
      reference: referenceFor(t, this.referenceOptions) };
  }
  sync(notify = true) {
    const before = JSON.stringify(this.data), m = this.match, d = this.data.deals.at(-1);
    if (m.settlement) {
      const s = m.settlement;
      d.result = [...s.result];
      d.upgrade = { winner: s.winner, steps: s.steps, beforeLevels: [...s.beforeLevels], levels: [...s.levels], passedA: s.passedA, aMessage: s.aMessage };
      d.nextTribute = tributeCopy(m.pending);
    }
    this.data.status = m.phase; this.data.winner = m.winner; this.data.levels = [...m.levels];
    if (m.phase === 'ended') this.data.endedAt ||= this.dateNow();
    this.data.summary = summarize(this.data);
    this.beginTurn();
    if (notify && JSON.stringify(this.data) !== before) this.publish();
  }
  publish() {
    this.data.updatedAt = this.dateNow(); this.data.summary = summarize(this.data);
    this.onChange(this.data);
  }
  act(seat, action, cards, declaration, reason) {
    this.beginTurn();
    const t = this.match.table, round = t.roundNumber, deal = this.match.dealNumber;
    const result = action === 'pass' ? this.match.pass(seat) : this.match.play(seat, cards, declaration);
    if (!result.ok) return result;
    const physical = action === 'play' ? cards.map(cardCopy) : [];
    this.step += 1;
    const chosen = action === 'pass' ? { action } : { action, play: snapshotPlay(physical, result.play) };
    const d = this.data.deals.at(-1);
    d.actions.push({ deal, round, step: this.step, dealStep: d.actions.length + 1, seat, action,
      type: chosen.play?.type || null, size: chosen.play?.size || 0, cards: physical, play: chosen.play || null,
      reason: seat === 0 ? null : reason || 'AI 未提供理由。' });
    if (seat === 0) {
      const p = this.pending;
      const { alternative = null, ...classification } = classifyDeviation({ ...p, chosen });
      this.data.decisions.push({ ...p, ...retainMoves(p.legalMoves, chosen, p.reference, alternative), chosen,
        ...classification, deviationAlternative: alternative ? clone(alternative) : null,
        elapsedMs: Math.max(0, Math.round(this.now() - this.previousHumanEnd)) });
      this.previousHumanEnd = this.now(); this.pending = null;
    }
    this.sync(false); this.publish();
    return result;
  }
  play(seat, cards, declaration = null, reason = null) { return this.act(seat, 'play', cards, declaration, reason); }
  pass(seat, reason = null) { return this.act(seat, 'pass', null, null, reason); }
  returnTribute(id) { const r = this.match.returnTribute(id); if (r.ok) this.sync(); return r; }
  nextDeal() {
    const tribute = tributeCopy(this.match.pending);
    const r = this.match.nextDeal();
    if (r.ok) { this.addDeal(tribute); this.sync(false); this.publish(); }
    return r;
  }
  abandon() {
    if (this.data.status === 'ended' || !this.data.summary.totalActions) return;
    this.data.status = 'abandoned'; this.data.endedAt = this.dateNow(); this.pending = null; this.publish();
  }
}

  __exports['APP_VERSION'] = APP_VERSION;
  __exports['RULE_VERSION'] = RULE_VERSION;
  __exports['HONESTY'] = HONESTY;
  __exports['clone'] = clone;
  __exports['snapshotPlay'] = snapshotPlay;
  __exports['referenceFor'] = referenceFor;
  __exports['classifyDeviation'] = classifyDeviation;
  __exports['retainMoves'] = retainMoves;
  __exports['summarize'] = summarize;
  __exports['MatchRecorder'] = MatchRecorder;
  return __exports;
})();

// ---- js/match-codec.js ----
__m['js/match-codec.js'] = (() => {
  const { naturalPower: naturalPower } = __m['js/engine/index.js'];
  const { clone: clone, summarize: summarize } = __m['js/recording.js'];
  const __exports = {};

// Storage v2 only. Runtime records and coach exports keep their readable shape.
// Each match owns its dictionaries, so the budget does not rely on matches
// sharing hands, plays or reasons with one another.
const face = card => `${card.suit || 'X'}${card.rank}`;
function packCard(card) {
  const physical = card.id.match(/^([01])-(?:([SHDC])-)?(10|[2-9JQKA]|SJ|BJ)$/);
  if (!physical) return `=${JSON.stringify([card.id, card.rank, card.suit, card.naturalPower ?? null])}`;
  const [, copy, suit, rank] = physical;
  const original = `${suit || 'X'}${rank}`;
  // A declaration changes the face, never the physical id (e.g. H20~S3).
  return `${original}${copy}${original === face(card) ? '' : `~${face(card)}`}${Object.hasOwn(card, 'naturalPower') ? '!' : ''}`;
}
function unpackCard(code) {
  if (typeof code !== 'string') throw new Error('invalid card code');
  if (code.startsWith('=')) {
    const [id, rank, suit, power] = JSON.parse(code.slice(1));
    return { id, rank, suit, ...(power === null ? {} : { naturalPower: power }) };
  }
  const match = code.match(/^([SHDCX])(10|[2-9JQKA]|SJ|BJ)([01])(?:~([SHDCX])(10|[2-9JQKA]|SJ|BJ))?(!)?$/);
  if (!match) throw new Error('invalid card code');
  const [, suit, rank, copy, declaredSuit, declaredRank, withPower] = match;
  const card = { id: `${copy}-${suit === 'X' ? '' : `${suit}-`}${rank}`,
    rank: declaredRank || rank, suit: (declaredSuit || suit) === 'X' ? null : declaredSuit || suit };
  if (withPower) card.naturalPower = naturalPower(card);
  return card;
}
const mapTribute = (tribute, card) => tribute === null ? null : { ...tribute,
  exchanges: tribute.exchanges.map(e => ({ ...e, tribute: card(e.tribute), returned: e.returned === null ? null : card(e.returned) })) };
const lookup = (values, index) => {
  if (!Number.isInteger(index) || index < 0 || index >= values.length) throw new Error('invalid dictionary reference');
  return values[index];
};

function packMatch(record) {
  const plays = [], playIds = new Map(), texts = [], textIds = new Map();
  function text(value) {
    if (value === null) return null;
    if (!textIds.has(value)) { textIds.set(value, texts.length); texts.push(value); }
    return textIds.get(value);
  }
  function play(value) {
    if (!value) return null;
    const cards = value.cards.map(packCard), canonical = value.canonical.map(packCard);
    // size and wildUse are derivable from the physical and declared cards.
    const packed = [value.type, value.power, cards, JSON.stringify(cards) === JSON.stringify(canonical) ? null : canonical];
    const key = JSON.stringify(packed);
    if (!playIds.has(key)) { playIds.set(key, plays.length); plays.push(packed); }
    return playIds.get(key);
  }
  const { summary: _summary, deals: _deals, decisions: _decisions, ...metadata } = record;
  const deals = record.deals.map(d => {
    const { actions: _actions, ...details } = d;
    // Real deals start with 27 each. Derive a per-deal baseline for small or
    // mid-deal legacy fixtures, instead of assuming their counts are also 27.
    const first = record.decisions.find(p => p.deal === d.deal);
    const counts = [1, 2, 3].map(seat => first ? first.countsBefore.find(c => c.seat === seat).count
      + d.actions.filter(a => a.step < first.step && a.seat === seat).reduce((n, a) => n + a.size, 0) : 27);
    return { ...details, tribute: mapTribute(d.tribute, packCard), nextTribute: mapTribute(d.nextTribute, packCard),
      ...(counts.every(n => n === 27) ? {} : { counts }),
      // [round, global step, seat, play id (null = pass), reason id]
      actions: d.actions.map(a => [a.round, a.step, a.seat, play(a.play), text(a.reason)]) };
  });
  const decisions = record.decisions.map(d => ({
    step: d.step, handBefore: d.handBefore.map(packCard), maximum: d.maximum ? [d.maximum.seat, play(d.maximum)] : null,
    legalMoves: d.legalMoves.slice(0, 8).map(play), legalTotal: d.legalTotal ?? d.legalMovesTotal,
    reference: d.reference ? [play(d.reference.play), text(d.reference.reason)] : null,
    deviation: d.deviation, deviationDetail: text(d.deviationDetail), deviationAlternative: play(d.deviationAlternative), elapsedMs: d.elapsedMs,
  }));
  return { ...metadata, deals, decisions, plays, texts };
}

function unpackMatch(packed) {
  const { plays: encodedPlays, texts, deals: encodedDeals, decisions: encodedDecisions, ...metadata } = packed;
  if (!Array.isArray(texts) || !texts.every(t => typeof t === 'string')) throw new Error('invalid text dictionary');
  const plays = encodedPlays.map(([type, power, codes, declared]) => {
    const cards = codes.map(unpackCard), canonical = declared === null ? clone(cards) : declared.map(unpackCard);
    const originals = new Map(cards.map(c => [c.id, c]));
    const wildUse = canonical.filter(c => c.rank !== originals.get(c.id).rank || c.suit !== originals.get(c.id).suit)
      .map(c => ({ wildId: c.id, asRank: c.rank, asSuit: c.suit }));
    return { type, power, size: cards.length, cards, canonical, wildUse };
  });
  // Every occurrence is detached, including physical/canonical cards and
  // references to the same play in different decisions or actions.
  const play = index => index === null ? null : clone(lookup(plays, index));
  const text = index => index === null ? null : lookup(texts, index);
  const choice = value => value ? { action: 'play', play: value } : { action: 'pass' };
  const turns = new Map();
  const deals = encodedDeals.map(d => {
    const { counts: initial = [27, 27, 27], actions: encodedActions, ...details } = d;
    if (!Array.isArray(initial) || initial.length !== 3 || !initial.every(n => Number.isInteger(n) && n >= 0)) throw new Error('invalid counts');
    const counts = [...initial];
    const actions = encodedActions.map(([round, step, seat, index, reason], i) => {
      const p = play(index);
      const action = { deal: d.deal, round, step, dealStep: i + 1, seat, action: p ? 'play' : 'pass',
        type: p?.type || null, size: p?.size || 0, cards: p ? clone(p.cards) : [], play: p, reason: text(reason) };
      if (turns.has(step)) throw new Error('duplicate step');
      turns.set(step, { action, level: d.level, countsBefore: counts.map((count, i) => ({ seat: i + 1, count })) });
      if (seat !== 0) counts[seat - 1] -= action.size;
      return action;
    });
    return { ...details, tribute: mapTribute(d.tribute, unpackCard), nextTribute: mapTribute(d.nextTribute, unpackCard), actions };
  });
  const decisions = encodedDecisions.map(d => {
    const turn = turns.get(d.step);
    if (!turn || turn.action.seat !== 0 || !Array.isArray(d.legalMoves) || d.legalMoves.length > 8
      || !Number.isInteger(d.legalTotal) || d.legalTotal < d.legalMoves.length) throw new Error('invalid decision');
    const { action, level, countsBefore } = turn;
    return { deal: action.deal, round: action.round, step: action.step, dealStep: action.dealStep, level,
      handBefore: d.handBefore.map(unpackCard), countsBefore,
      maximum: d.maximum === null ? null : { seat: d.maximum[0], ...play(d.maximum[1]) },
      legalMoves: d.legalMoves.map(play),
      reference: d.reference === null ? null : { ...choice(play(d.reference[0])), reason: text(d.reference[1]) },
      legalMovesTotal: d.legalTotal, legalMovesTruncated: d.legalTotal > d.legalMoves.length, chosen: choice(clone(action.play)),
      deviation: d.deviation, deviationDetail: text(d.deviationDetail), deviationAlternative: play(d.deviationAlternative), elapsedMs: d.elapsedMs,
      legalTotal: d.legalTotal };
  });
  const record = { ...metadata, deals, decisions };
  record.summary = summarize(record);
  return record;
}

const encodeCompact = records => JSON.stringify({ storageVersion: 2, matches: records.map(packMatch) });
const decodeCompact = data => data.matches.map(unpackMatch);

  __exports['encodeCompact'] = encodeCompact;
  __exports['decodeCompact'] = decodeCompact;
  return __exports;
})();

// ---- js/match-store.js ----
__m['js/match-store.js'] = (() => {
  const { clone: clone } = __m['js/recording.js'];
  const { RANKS: RANKS, TYPE_NAMES: TYPE_NAMES } = __m['js/engine/index.js'];
  const { encodeCompact: encodeCompact, decodeCompact: decodeCompact } = __m['js/match-codec.js'];
  const __exports = {};

const MATCHES_KEY = 'guandan-lab:matches';
const hasRecords = record => Boolean(record?.summary?.totalActions || record?.deals?.some(d => d.result));
const newest = records => [...records].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)
  || b.id.localeCompare(a.id)).slice(0, 5);
const validCard = c => c && typeof c.id === 'string' && [...RANKS, 'SJ', 'BJ'].includes(c.rank)
  && ['S', 'H', 'D', 'C', null].includes(c.suit);
const cardList = c => Array.isArray(c) && c.every(validCard);
const validPlay = p => p && Object.hasOwn(TYPE_NAMES, p.type) && Number.isFinite(p.power) && Number.isInteger(p.size)
  && cardList(p.cards) && p.cards.length === p.size && cardList(p.canonical) && p.canonical.length === p.size
  && Array.isArray(p.wildUse) && p.wildUse.every(w => typeof w.wildId === 'string' && typeof w.asRank === 'string');
const choice = c => c && (c.action === 'pass' || c.action === 'play' && validPlay(c.play));
const seat = n => [0, 1, 2, 3].includes(n);
const levels = l => Array.isArray(l) && l.length === 2 && l.every(r => RANKS.includes(r));
const tribute = t => t === null || t && seat(t.leadSeat) && Array.isArray(t.exchanges)
  && t.exchanges.every(e => seat(e.from) && seat(e.to) && validCard(e.tribute) && (e.returned === null || validCard(e.returned)));
const valid = r => r && typeof r.id === 'string' && Number.isFinite(Date.parse(r.startedAt)) && levels(r.levels)
  && ['playing', 'settlement', 'ended', 'abandoned'].includes(r.status) && [null, 0, 1].includes(r.winner)
  && r.summary && Array.isArray(r.deals) && Array.isArray(r.decisions)
  && r.deals.every(d => Number.isInteger(d.deal) && seat(d.leadSeat) && RANKS.includes(d.level) && levels(d.levelsBefore)
    && (d.result === null || Array.isArray(d.result) && d.result.length === 4 && d.result.every(seat))
    && (d.upgrade === null || d.upgrade && levels(d.upgrade.levels) && levels(d.upgrade.beforeLevels) && [0, 1].includes(d.upgrade.winner))
    && tribute(d.tribute) && tribute(d.nextTribute) && Array.isArray(d.actions) && d.actions.every(a => seat(a.seat) && choice(a)))
  && r.decisions.every(d => cardList(d.handBefore) && Array.isArray(d.countsBefore) && d.countsBefore.length === 3
    && d.countsBefore.every(c => seat(c.seat) && Number.isInteger(c.count)) && Number.isInteger(d.step) && Number.isInteger(d.round)
    && Number.isInteger(d.deal) && RANKS.includes(d.level) && Number.isFinite(d.elapsedMs)
    && (d.maximum === null || seat(d.maximum?.seat) && validPlay(d.maximum))
    && Array.isArray(d.legalMoves) && d.legalMoves.length <= 30 && d.legalMoves.every(validPlay)
    && d.legalMovesTotal >= d.legalMoves.length && choice(d.chosen)
    && (d.reference === null || choice(d.reference) && typeof d.reference.reason === 'string')
    && ['none', 'suboptimal', 'costlier', 'reference_unavailable'].includes(d.deviation) && typeof d.deviationDetail === 'string');

function decode(raw) {
  const data = JSON.parse(raw);
  if (Array.isArray(data)) return data; // Read early, uncompressed G5 snapshots too.
  if (data?.storageVersion === 2) return decodeCompact(data);
  // Existing v1 dictionaries remain readable; the next save migrates to v2.
  if (data?.storageVersion !== 1 || !cardList(data.cards) || !Array.isArray(data.matches)) throw new Error('invalid format');
  const cardReviver = (_, value) => {
    if (value && typeof value === 'object' && Object.hasOwn(value, '$c')) {
      if (Object.keys(value).length !== 1 || !Number.isInteger(value.$c) || !data.cards[value.$c]) throw new Error('invalid card reference');
      return { ...data.cards[value.$c] };
    }
    return value;
  };
  const plays = JSON.parse(JSON.stringify(data.plays || []), cardReviver);
  if (!Array.isArray(plays) || !plays.every(validPlay)) throw new Error('invalid plays');
  return JSON.parse(JSON.stringify(data.matches), (_, value) => {
    if (value && typeof value === 'object' && Object.hasOwn(value, '$p')) {
      if (Object.keys(value).length !== 1 || !Number.isInteger(value.$p) || !plays[value.$p]) throw new Error('invalid play reference');
      return clone(plays[value.$p]);
    }
    return cardReviver(_, value);
  });
}

class MatchStore {
  constructor(storageFactory = () => globalThis.localStorage) {
    this.current = null; this.records = []; this.storage = null;
    this.status = '最近 5 场记录保存在此浏览器；刷新后可复盘，不能续打。';
    try {
      this.storage = storageFactory();
      if (!this.storage) throw new Error('unavailable');
      const raw = this.storage.getItem(MATCHES_KEY);
      if (raw !== null) {
        const data = decode(raw);
        if (!Array.isArray(data) || !data.every(valid)) throw new Error('invalid records');
        this.records = newest([...new Map(data.filter(hasRecords).map(r => [r.id, r])).values()]);
      }
    } catch {
      this.status = this.storage ? '旧复盘记录无法读取，本次从空记录开始。' : '浏览器存储不可用，复盘仅在当前页面保留，请及时导出。';
    }
  }
  save(record) {
    this.current = record;
    if (!hasRecords(record)) return false;
    this.records = newest([clone(record), ...this.records.filter(r => r.id !== record.id)]);
    try {
      if (!this.storage) throw new Error('unavailable');
      this.storage.setItem(MATCHES_KEY, encodeCompact(this.records));
      this.status = '最近 5 场记录已保存；刷新后可复盘，不能续打。';
      return true;
    } catch {
      this.status = '复盘未能写入浏览器存储，当前页面记录仍在，请及时导出。';
      return false;
    }
  }
  list() {
    return newest([...(hasRecords(this.current) ? [this.current] : []),
      ...this.records.filter(r => r.id !== this.current?.id)]);
  }
}

  __exports['MATCHES_KEY'] = MATCHES_KEY;
  __exports['hasRecords'] = hasRecords;
  __exports['MatchStore'] = MatchStore;
  return __exports;
})();

// ---- js/game-view.js ----
__m['js/game-view.js'] = (() => {
  const { element: element } = __m['js/content-renderer.js'];
  const { identify: identify, compare: compare, interpretationKey: interpretationKey, TYPE_NAMES: TYPE_NAMES, power: power, naturalPower: naturalPower, isWild: isWild } = __m['js/engine/index.js'];
  const { decide: decide, observeTable: observeTable, AI_DELAY_MS: AI_DELAY_MS } = __m['js/ai.js'];
  const { Match: Match } = __m['js/match.js'];
  const { MatchRecorder: MatchRecorder, HONESTY: HONESTY } = __m['js/recording.js'];
  const { MatchStore: MatchStore } = __m['js/match-store.js'];
  const __exports = {};

const SEATS = ['你', '右侧对手', '对家（队友）', '左侧对手'];
const TEAMS = ['你方', '对方'];
const PLACES = ['上游', '二游', '三游', '下游'];
const SUITS = { S: '♠', H: '♥', D: '♦', C: '♣' };
const SUIT_NAMES = { S: '黑桃', H: '红桃', D: '方块', C: '梅花' };
const copyMark = id => id.startsWith('0-') ? '①' : id.startsWith('1-') ? '②' : '';
const face = c => c.rank === 'SJ' ? '小王' : c.rank === 'BJ' ? '大王' : `${SUITS[c.suit]}${c.rank}`;
const powerName = (p, level) => p === 15 ? `级牌 ${level}` : ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 16: '小王', 17: '大王' }[p] || p);
function playLabel(play, level) {
  const substitutions = play.wildUse.map(w => `红桃${level}${copyMark(w.wildId)} 作 ${face({ rank: w.asRank, suit: w.asSuit })}`).join('；');
  return `${TYPE_NAMES[play.type]} · ${play.size} 张 · 比较点 ${powerName(play.power, level)}${substitutions ? `（${substitutions}）` : ''}`;
}

// Presentation copies only: keep physical cards, declarations and hand order intact.
function cardsForDisplay(cards, play) {
  const resolved = new Map(play?.canonical.map(card => [card.id, card]));
  const display = cards.map(card => ({ ...(resolved.get(card.id) || card) }));
  if (!play || play.type === 'single') return display;
  const run = ['straight', 'straightFlush', 'tripleRun', 'tripleLadder'].includes(play.type);
  const point = card => run && card.rank === 'A' && play.power < 14 ? 1 : naturalPower(card);
  const counts = new Map();
  for (const card of display) counts.set(card.rank, (counts.get(card.rank) || 0) + 1);
  return display.sort((a, b) => (play.type === 'triplePair' ? counts.get(b.rank) - counts.get(a.rank) : 0)
    || point(a) - point(b) || a.id.localeCompare(b.id));
}

function playedCards(id, cards, play) {
  const row = element('div', { ...(id ? { id } : {}), class: 'game-played-cards' });
  row.append(...cardsForDisplay(cards, play).map(card => element('span', {
    class: 'game-played-card', 'data-card-id': card.id,
  }, face(card))));
  return row;
}

function createGameView(host, {
  tableFactory,
  matchFactory = () => new Match({ tableFactory }),
  schedule = (callback, delay) => setTimeout(callback, delay), cancel = id => clearTimeout(id),
  recordStore = new MatchStore(), onRecordsChange = () => {}, recorderOptions = {},
} = {}) {
  let match = matchFactory();
  let table = match.table;
  const makeRecorder = () => new MatchRecorder(match, { ...recorderOptions,
    onChange(record) { recordStore.save(record); onRecordsChange(record); } });
  let recording = makeRecorder();
  let selected = new Set();
  let interpretations = [];
  let declaration = null;
  let timer = null;
  let generation = 0;
  let destroyed = false;
  let paused = false;
  let lastDeviation = null;
  let selectedReturn = null;
  let recent = [null, null, null, null];
  for (const trick of [...table.history, table.trick]) for (const record of trick.records) recent[record.seat] = record;
  const handButtons = new Map();
  const title = element('h1', { id: 'game-title', tabindex: '-1' }, '打一场，从 2 打到过 A。');
  const restart = element('button', { id: 'game-restart', class: 'button secondary', type: 'button' }, '重新发牌');
  const heading = element('div', { class: 'game-heading' });
  const titleGroup = element('div');
  titleGroup.append(element('p', { class: 'eyebrow' }, 'GUANDAN / PLAY TABLE'), title);
  heading.append(titleGroup, restart);
  const notice = element('p', { id: 'game-limit', class: 'game-notice' }, '当前为入门级 AI，会跟牌与保留结构，但不会算牌');
  const honesty = element('p', { class: 'game-ai-boundary' }, '启发式入门级 AI：会用最小代价跟牌、不压队友、保留牌型结构、关键时刻用炸弹；不记牌、不推断对手手牌、不做概率计算、不做深度搜索。因此会显得比真人弱，这是预期结果。');
  const reviewHonesty = element('p', { id: 'game-review-honesty', class: 'game-ai-boundary' }, HONESTY.join(''));
  const recordStatus = element('p', { id: 'game-record-status', class: 'game-ai-boundary', role: 'status' });
  const thoughtLabel = element('label', { class: 'game-thought-toggle', for: 'game-ai-thoughts' });
  const thoughtToggle = element('input', { id: 'game-ai-thoughts', type: 'checkbox', checked: '' });
  thoughtToggle.checked = true;
  thoughtLabel.append(thoughtToggle, '显示 AI 思路');
  const meta = element('p', { id: 'game-meta', class: 'game-meta' });
  const matchMeta = element('p', { id: 'game-match-meta', class: 'game-match-meta', role: 'status', 'aria-live': 'polite' });
  const variant = element('p', { class: 'game-ai-boundary' }, '进贡／还贡按江苏（淮安）规则，实际牌局请以当地约定为准。');
  const board = element('section', { class: 'game-table', 'aria-label': '四人牌桌' });
  const seatNodes = [0, 1, 2, 3].map(seat => element('div', { id: `game-seat-${seat}`, class: `game-seat seat-${seat}` }));
  const center = element('div', { id: 'game-center', class: 'game-center', 'aria-live': 'polite' });
  board.append(...seatNodes, center);
  const outcome = element('section', { id: 'game-result', class: 'game-result panel', 'aria-label': '本副游数', 'aria-live': 'polite' });
  outcome.hidden = true;
  const tributePanel = element('section', { id: 'game-tribute', class: 'game-result panel', 'aria-label': '副间进贡与还贡' });
  tributePanel.hidden = true;
  const nextButton = element('button', { id: 'game-next', class: 'button primary', type: 'button' }, '下一副');
  nextButton.hidden = true;
  const handPanel = element('section', { class: 'game-hand-panel panel', 'aria-labelledby': 'game-hand-title' });
  const handTitle = element('h2', { id: 'game-hand-title' });
  const handHelp = element('p', { class: 'note', id: 'game-hand-help' }, '点击选牌，再点一次取消。手机上可左右滑动两行手牌；红桃级牌标有「配」。');
  const handScroll = element('div', { id: 'game-hand-scroll', class: 'game-hand-scroll', tabindex: '0', role: 'region', 'aria-label': '可横向滚动的手牌', 'aria-describedby': 'game-hand-help' });
  const hand = element('div', { id: 'game-hand', class: 'game-hand', role: 'group', 'aria-label': '你的手牌' });
  handScroll.append(hand);
  const selection = element('p', { id: 'game-selection', role: 'status' }, '未选牌');
  const declarationPanel = element('div', { class: 'game-declaration' });
  const declarationSelect = element('select', { id: 'game-declaration', 'aria-describedby': 'game-declaration-help' });
  declarationPanel.append(element('label', { for: 'game-declaration' }, '按以下解释出牌'), declarationSelect,
    element('p', { id: 'game-declaration-help', class: 'note' }, '逢人配可能有多种解释；出牌前可切换牌型和替代方案。'));
  const controls = element('div', { class: 'game-actions' });
  const playButton = element('button', { id: 'game-play', class: 'button primary', type: 'button' }, '出牌');
  const passButton = element('button', { id: 'game-pass', class: 'button secondary', type: 'button', 'aria-describedby': 'game-pass-reason' }, '过牌');
  const hintButton = element('button', { id: 'game-hint', class: 'button secondary', type: 'button' }, '提示');
  const clearButton = element('button', { id: 'game-clear', class: 'button secondary', type: 'button' }, '取消选择');
  controls.append(playButton, passButton, hintButton, clearButton);
  const passReason = element('p', { id: 'game-pass-reason', class: 'note' });
  const status = element('p', { id: 'game-status', class: 'game-status', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const deviationFeedback = element('p', { id: 'game-deviation', class: 'game-status', role: 'status', 'aria-live': 'polite' });
  deviationFeedback.hidden = true;
  const hints = element('div', { id: 'game-hints', class: 'game-hints', 'aria-live': 'polite' });
  handPanel.append(handTitle, handHelp, handScroll, selection, declarationPanel, controls, passReason, status, hints);
  host.replaceChildren(matchMeta, heading, notice, honesty, reviewHonesty, recordStatus, variant, thoughtLabel, meta, board, deviationFeedback, outcome, tributePanel, nextButton, handPanel);

  function selectedCards() { return table.hands[0].filter(c => selected.has(c.id)); }
  function ownTurn() { return !destroyed && !paused && match.phase === 'playing' && table.turnSeat === 0 && !table.ended && !table.unresolved; }
  function setStatus(text) { status.textContent = text; }
  function updateControls() {
    playButton.disabled = !ownTurn() || !selected.size;
    hintButton.disabled = !ownTurn();
    clearButton.disabled = !selected.size;
    passButton.disabled = !ownTurn() || !table.trick.maximum;
    passReason.textContent = table.ended ? '本副已结束。' : !table.hands[0].length ? '你已出完手牌。' :
      !ownTurn() ? '当前未轮到你，请等待。' : !table.trick.maximum ? '本圈由你领出，必须先出牌，不能过牌。' : '可以过牌，保留当前手牌。';
    for (const button of handButtons.values()) button.disabled = !ownTurn();
  }
  function updateSelection(preferred = null) {
    for (const [id, button] of handButtons) button.setAttribute('aria-pressed', String(selected.has(id)));
    const cards = selectedCards();
    interpretations = identify(cards, table.level);
    const winning = interpretations.filter(p => !table.trick.maximum || compare(p, table.trick.maximum.play, table.level) === 1);
    if (winning.length) interpretations = winning;
    let index = preferred ? interpretations.findIndex(p => interpretationKey(p) === interpretationKey(preferred)) : 0;
    if (index < 0) index = 0;
    declaration = interpretations[index] || null;
    declarationSelect.replaceChildren(...interpretations.map((p, i) => element('option', { value: i }, playLabel(p, table.level))));
    declarationSelect.value = String(index);
    declarationPanel.hidden = !interpretations.length;
    renderSelection();
    updateControls();
  }
  function renderSelection() {
    selection.textContent = selected.size ? `已选 ${selected.size} 张：${cardsForDisplay(selectedCards(), declaration).map(face).join(' ')}` : '未选牌';
  }
  function renderHand() {
    handButtons.clear();
    const cards = [...table.hands[0]].sort((a, b) => power(a, table.level) - power(b, table.level) || a.id.localeCompare(b.id));
    hand.replaceChildren(...cards.map((card, index) => {
      const wild = isWild(card, table.level);
      const button = element('button', { type: 'button', class: `game-card${card.suit === 'H' || card.suit === 'D' || card.rank === 'BJ' ? ' red' : ''}${wild ? ' wild' : ''}`,
        'data-card-id': card.id, 'aria-pressed': 'false', 'aria-label': `${SUIT_NAMES[card.suit] || ''}${card.rank === 'SJ' ? '小王' : card.rank === 'BJ' ? '大王' : card.rank}${wild ? `，逢人配${copyMark(card.id)}` : ''}，手牌第 ${index + 1} 张` });
      button.append(element('strong', { 'aria-hidden': 'true', class: card.rank === '10' ? 'rank-10' : '' }, face(card)), element('small', { 'aria-hidden': 'true' }, wild ? `配${copyMark(card.id)}` : card.rank === table.level ? '级牌' : ''));
      button.addEventListener('click', () => {
        if (!ownTurn()) return;
        if (selected.has(card.id)) selected.delete(card.id); else selected.add(card.id);
        updateSelection();
      });
      handButtons.set(card.id, button);
      return button;
    }));
    handTitle.textContent = `你的手牌 · ${cards.length} 张`;
    updateSelection();
  }
  function renderBoard() {
    match.settle();
    recording.sync();
    recordStatus.textContent = recordStore.status;
    deviationFeedback.hidden = !thoughtToggle.checked || lastDeviation?.deviation !== 'suboptimal';
    deviationFeedback.textContent = lastDeviation?.deviation === 'suboptimal' ? `可选出法提示：${lastDeviation.deviationDetail}（机械比较，不判对错。）` : '';
    matchMeta.textContent = `第 ${match.dealNumber} 副 · 当前级牌 ${match.playedLevel} · 你方等级 ${match.levels[0]} / 对方等级 ${match.levels[1]}`;
    meta.textContent = `当前级牌：${table.level} · 第 ${table.roundNumber} 圈 · 本圈领出：${SEATS[table.leadSeat]} · ${table.ended ? '本副结束' : table.turnSeat === null ? '等待规则确认' : `轮到${SEATS[table.turnSeat]}`}`;
    seatNodes.forEach((node, seat) => {
      const rank = (table.result || table.finishOrder).indexOf(seat);
      const last = recent[seat];
      node.replaceChildren(element('strong', {}, SEATS[seat]), element('span', { class: 'seat-count' }, `剩余 ${table.hands[seat].length} 张`),
        element('small', {}, rank >= 0 ? ['上游', '二游', '三游', '下游'][rank] : table.turnSeat === seat ? '正在出牌' : '等待'),
        element('span', { class: 'seat-action', id: `game-action-${seat}` }, !last ? '最近动作：尚未行动' : last.action === 'pass' ? '最近动作：过牌' : `最近动作：出牌 · ${TYPE_NAMES[last.play.type]} · ${last.play.size} 张`));
      if (last?.action === 'play') node.append(playedCards(`game-action-cards-${seat}`, last.cards, last.play));
      if (seat !== 0) {
        const thought = element('p', { class: 'seat-thought', id: `game-thought-${seat}` }, last?.reason || '尚未作出决策。');
        thought.hidden = !thoughtToggle.checked;
        node.append(thought);
      }
      node.setAttribute('data-active', String(table.turnSeat === seat));
    });
    const max = table.trick.maximum;
    center.replaceChildren(element('p', { class: 'game-center-label' }, '本圈最大牌'));
    if (max) {
      center.append(element('strong', {}, `${SEATS[max.seat]} · ${playLabel(max.play, table.level)}`));
      center.append(playedCards('game-played-cards', max.cards, max.play));
    } else center.append(element('p', { id: 'game-empty-trick' }, '暂无出牌，等待领出。'));
    renderSettlement();
    updateControls();
  }
  function renderSettlement() {
    outcome.hidden = !table.ended;
    handPanel.hidden = table.ended;
    nextButton.hidden = match.phase !== 'settlement';
    nextButton.disabled = !match.ready;
    tributePanel.hidden = !match.pending;
    if (!table.ended) { outcome.replaceChildren(); tributePanel.replaceChildren(); return; }
    const summary = match.settlement;
    const places = seats => seats.map(seat => `${SEATS[seat]}：${PLACES[table.result.indexOf(seat)]}`).join('；');
    outcome.replaceChildren(element('h2', {}, `第 ${match.dealNumber} 副结束 · 游数结果`),
      element('p', {}, `你与队友 · ${places([0, 2])}`), element('p', {}, `对方 · ${places([1, 3])}`),
      element('p', { id: 'game-upgrade' }, `${TEAMS[summary.winner]}升 ${summary.steps} 级：${summary.beforeLevels[summary.winner]} → ${summary.nextLevel}（最高 A）。你方等级 ${match.levels[0]} / 对方等级 ${match.levels[1]}；输方等级不变。`));
    if (match.phase === 'ended') {
      outcome.append(element('h2', { id: 'game-match-result' }, `整场结束 · ${TEAMS[match.winner]}过 A 获胜 · 共打 ${match.dealNumber} 副`));
      tributePanel.replaceChildren();
      return;
    }
    if (summary.aMessage) outcome.append(element('p', { class: 'note' }, summary.aMessage));
    const pending = match.pending;
    tributePanel.replaceChildren(element('h2', {}, `第 ${match.dealNumber + 1} 副 · 打 ${pending.level} · ${pending.resisted ? '自动抗贡' : pending.kind === 'double' ? '双下双贡' : '单下进贡'}`));
    if (pending.resisted) tributePanel.append(element('p', {}, '进贡方合计持有 2 张大王，自动抗贡：不进贡、不还贡。'));
    for (const exchange of pending.exchanges) {
      tributePanel.append(element('p', {}, `${SEATS[exchange.from]} → ${SEATS[exchange.to]} 进贡 ${face(exchange.tribute)}${copyMark(exchange.tribute.id)}；${exchange.returned
        ? `${SEATS[exchange.to]} → ${SEATS[exchange.from]} 还贡 ${face(exchange.returned)}${copyMark(exchange.returned.id)}（${exchange.returnMode === 'unique' ? '唯一合法还牌，自动' : exchange.returnMode === 'human' ? '你选择' : 'AI 自动'}）`
        : '等待你选择还贡牌。'}`));
    }
    tributePanel.append(element('p', { id: 'game-next-lead' }, `下一副首圈由${SEATS[pending.leadSeat]}领出。`));
    if (!match.ready) renderReturnChoice();
    else tributePanel.append(element('p', {}, '副间处理完成，点「下一副」开始出牌。'));
  }
  function renderReturnChoice() {
    const activeMatch = match, activePending = match.pending;
    const help = element('p', { id: 'game-return-help', class: 'note' }, '请选择一张还贡牌，再点「确认还贡」。可还自然点数 2–10（含该范围的级牌）；若全手牌都大于 10，只能还最小牌。');
    const row = element('div', { id: 'game-return-hand', class: 'game-return-hand', role: 'group', 'aria-label': '选择还贡牌', 'aria-describedby': 'game-return-help' });
    const selectionText = element('p', { id: 'game-return-selection', role: 'status' }, '未选择还贡牌');
    const error = element('p', { id: 'game-return-error', class: 'game-return-error', role: 'alert' });
    const confirm = element('button', { id: 'game-return-confirm', class: 'button primary', type: 'button' }, '确认还贡');
    confirm.disabled = !selectedReturn;
    const buttons = new Map();
    for (const card of [...match.pending.hands[0]].sort((a, b) => power(a, match.pending.level) - power(b, match.pending.level) || a.id.localeCompare(b.id))) {
      const button = element('button', { type: 'button', class: 'button secondary game-return-card', 'data-card-id': card.id,
        'aria-pressed': String(selectedReturn === card.id), 'aria-label': `还贡选择：${SUIT_NAMES[card.suit] || ''}${face(card)}${copyMark(card.id)}` }, `${face(card)}${copyMark(card.id)}`);
      button.addEventListener('click', () => {
        if (destroyed || match !== activeMatch || match.pending !== activePending || match.phase !== 'settlement' || match.ready) return;
        selectedReturn = card.id;
        for (const [id, node] of buttons) node.setAttribute('aria-pressed', String(id === card.id));
        selectionText.textContent = `准备还贡：${face(card)}${copyMark(card.id)}`;
        error.textContent = '';
        confirm.disabled = false;
      });
      buttons.set(card.id, button); row.append(button);
    }
    const chosen = match.pending.hands[0].find(card => card.id === selectedReturn);
    if (chosen) selectionText.textContent = `准备还贡：${face(chosen)}${copyMark(chosen.id)}`;
    confirm.addEventListener('click', () => {
      if (destroyed || match !== activeMatch || match.pending !== activePending || confirm.disabled) return;
      const result = recording.returnTribute(selectedReturn);
      if (!result.ok) { error.textContent = result.message; return; }
      selectedReturn = null;
      recordStatus.textContent = recordStore.status;
      renderSettlement(); nextButton.focus();
    });
    tributePanel.append(help, row, selectionText, confirm, error);
  }
  function describeResult(result) {
    if (!result.ok) { setStatus(result.message); return; }
    if (table.ended) setStatus(`本副结束：${table.result.map((seat, i) => `${PLACES[i]} ${SEATS[seat]}`).join('；')}。${TEAMS[match.settlement.winner]}升 ${match.settlement.steps} 级。${match.phase === 'ended' ? '已过 A，整场结束。' : '请查看本副结算和下一副进贡／还贡明细。'}`);
    else if (result.unresolved) setStatus(result.unresolved);
    else if (result.roundEnded) setStatus(`本圈结束，出牌区已清理；${result.wind ? '接风，' : ''}由${SEATS[table.leadSeat]}领出。`);
  }
  function advanceAI() {
    if (destroyed || paused || timer !== null || match.phase !== 'playing' || table.ended || table.unresolved || table.turnSeat === 0) return;
    const token = generation;
    timer = schedule(() => {
      if (token !== generation || destroyed || paused || match.phase !== 'playing') return;
      timer = null;
      const seat = table.turnSeat;
      const decision = decide(observeTable(table, seat));
      const result = decision.action === 'pass' ? recording.pass(seat, decision.reason) : recording.play(seat, decision.cards, decision.play, decision.reason);
      if (result.ok) recent[seat] = decision;
      setStatus(`${SEATS[seat]}${decision.action === 'pass' ? '过牌' : `打出了${playLabel(decision.play, table.level)}`}。`);
      describeResult(result);
      renderBoard();
      if (result.ok) advanceAI();
    }, AI_DELAY_MS);
  }
  playButton.addEventListener('click', () => {
    if (!ownTurn() || !selected.size) return;
    const result = recording.play(0, selectedCards(), declaration);
    if (result.ok) {
      lastDeviation = recording.data.decisions.at(-1);
      recent[0] = table.trick.maximum;
      setStatus(`你打出了${playLabel(result.play, table.level)}。`);
      selected.clear();
      hints.replaceChildren();
      renderHand();
    }
    describeResult(result);
    renderBoard();
    if (result.ok) advanceAI();
  });
  passButton.addEventListener('click', () => {
    if (!ownTurn() || passButton.disabled) return;
    const result = recording.pass(0);
    describeResult(result);
    if (result.ok) { lastDeviation = recording.data.decisions.at(-1); recent[0] = { action: 'pass' }; selected.clear(); hints.replaceChildren(); updateSelection(); }
    renderBoard();
    if (result.ok) advanceAI();
  });
  thoughtToggle.addEventListener('change', renderBoard);
  clearButton.addEventListener('click', () => { selected.clear(); updateSelection(); });
  declarationSelect.addEventListener('change', () => {
    declaration = interpretations[Number(declarationSelect.value)] || null;
    renderSelection();
  });
  hintButton.addEventListener('click', () => {
    if (!ownTurn()) return;
    const byType = new Map();
    for (const move of table.hints(0)) if (!byType.has(move.play.type)) byType.set(move.play.type, move);
    hints.replaceChildren(element('p', {}, byType.size ? '引擎提示：每种当前可出牌型列一组示例，点击即可选中。' : '当前没有可压过的牌，可以过牌。'));
    for (const move of byType.values()) {
      const button = element('button', { type: 'button', class: 'button secondary' }, `${playLabel(move.play, table.level)}：${cardsForDisplay(move.cards, move.play).map(face).join(' ')}`);
      button.addEventListener('click', () => {
        if (!ownTurn()) return;
        selected = new Set(move.cards.map(c => c.id));
        updateSelection(move.play);
      });
      hints.append(button);
    }
  });
  restart.addEventListener('click', () => {
    if (destroyed) return;
    generation += 1;
    if (timer !== null) cancel(timer);
    timer = null;
    recording.abandon();
    match = matchFactory();
    table = match.table;
    recording = makeRecorder(); lastDeviation = null;
    recent = [null, null, null, null];
    selected.clear();
    selectedReturn = null;
    hints.replaceChildren();
    renderHand(); renderBoard();
    setStatus(`已重新发牌，整场重开，双方等级回到 2 比 2。第 1 副打 ${table.level}，由${SEATS[table.leadSeat]}领出。`);
    advanceAI();
  });
  nextButton.addEventListener('click', () => {
    if (destroyed || nextButton.disabled || match.phase !== 'settlement') return;
    const result = recording.nextDeal();
    if (!result.ok) { setStatus(result.message); return; }
    generation += 1;
    if (timer !== null) cancel(timer);
    timer = null;
    table = match.table;
    lastDeviation = null;
    recent = [null, null, null, null];
    selected.clear(); selectedReturn = null; hints.replaceChildren();
    renderHand(); renderBoard();
    setStatus(`第 ${match.dealNumber} 副打 ${table.level}，由${SEATS[table.leadSeat]}领出。`);
    title.focus(); advanceAI();
  });
  renderHand(); renderBoard();
  setStatus(`本轮练习打 ${table.level}，由${SEATS[table.leadSeat]}领出。完成动作后可进入「复盘」并导出记录。`);
  advanceAI();
  return { focus: () => title.focus(), get table() { return table; }, get match() { return match; }, get record() { return recording.data; },
    pause() { paused = true; generation += 1; if (timer !== null) cancel(timer); timer = null; updateControls(); },
    resume() { paused = false; updateControls(); advanceAI(); },
    destroy() { destroyed = true; generation += 1; if (timer !== null) cancel(timer); timer = null; } };
}

  __exports['playLabel'] = playLabel;
  __exports['cardsForDisplay'] = cardsForDisplay;
  __exports['playedCards'] = playedCards;
  __exports['createGameView'] = createGameView;
  return __exports;
})();

// ---- js/review-export.js ----
__m['js/review-export.js'] = (() => {
  const { TYPE_NAMES: TYPE_NAMES } = __m['js/engine/index.js'];
  const { APP_VERSION: APP_VERSION, RULE_VERSION: RULE_VERSION, HONESTY: HONESTY, clone: clone, summarize: summarize } = __m['js/recording.js'];
  const __exports = {};

const SEATS = ['你', '右侧对手', '对家（队友）', '左侧对手'];
const TEAMS = ['你方', '对方'];
const COACH_BRIEF = `请先看 suboptimal 与「用炸弹」两类，再看 costlier。${HONESTY.join('')}不要依据单场判断水平。none 仅表示未触发机械条件，不表示与参考一致。`;
const face = c => c.rank === 'SJ' ? '小王' : c.rank === 'BJ' ? '大王' : `${{ S: '♠', H: '♥', D: '♦', C: '♣' }[c.suit]}${c.rank}`;
const cardsText = cards => cards.map(face).join(' ') || '无';
function playText(play) {
  if (!play) return '无';
  const wild = play.wildUse?.map(w => `${w.wildId} 作 ${face({ rank: w.asRank, suit: w.asSuit })}`).join('；');
  return `${TYPE_NAMES[play.type]} · ${play.size} 张 · power ${play.power}：${cardsText(play.cards)}${wild ? `（逢人配：${wild}）` : ''}`;
}
const choiceText = choice => !choice ? '参考暂不可用' : choice.action === 'pass' ? '过牌' : playText(choice.play);
const resultText = deal => deal.result ? deal.result.map((seat, i) => `${['上游', '二游', '三游', '下游'][i]}：${SEATS[seat]}`).join('；') : '本副尚未结束';
function tributeText(tribute) {
  if (!tribute) return '无';
  if (tribute.resisted) return `抗贡：进贡方合计持有两张大王，不进贡、不还贡；${SEATS[tribute.leadSeat]}先领出。`;
  return `${tribute.kind === 'double' ? '双贡' : '单贡'}：${tribute.exchanges.map(e => `${SEATS[e.from]} → ${SEATS[e.to]} 进贡 ${face(e.tribute)}；还贡 ${e.returned ? face(e.returned) : '待选择'}${e.returnMode ? `（${e.returnMode}）` : ''}`).join('；')}；${SEATS[tribute.leadSeat]}先领出。`;
}

function coachReport(record, exportedAt = new Date().toISOString()) {
  return clone({ format: 'guandan-coach-report', schemaVersion: 1, appVersion: record.appVersion || APP_VERSION,
    exportedAt, ruleVersion: record.ruleVersion || RULE_VERSION, coachBrief: COACH_BRIEF,
    summary: { ...summarize(record), id: record.id, startedAt: record.startedAt, updatedAt: record.updatedAt, endedAt: record.endedAt },
    deals: record.deals, decisions: record.decisions });
}
const exportJSON = (record, exportedAt) => JSON.stringify(coachReport(record, exportedAt), null, 2);

function exportMarkdown(record, exportedAt) {
  const r = coachReport(record, exportedAt), s = r.summary;
  const lines = ['# 掼蛋-Lab 教练复盘报告', '', `导出时间：${r.exportedAt} · 应用 ${r.appVersion} · 格式 v${r.schemaVersion}`,
    '', `规则：${r.ruleVersion}`, '', r.coachBrief, '', '## 场次摘要', '',
    `- 场次：${s.id}；开始：${s.startedAt}；状态：${s.result}`,
    `- 副数：${s.deals}（已完成 ${s.completedDeals}）；总动作数：${s.totalActions}；你的动作数：${s.yourActions}`,
    `- suboptimal：${s.suboptimal}；costlier：${s.costlier}；你用炸弹：${s.bombs}；你过牌：${s.passes}`,
    '', '## 每副结果', ''];
  for (const d of r.deals) {
    lines.push(`### 第 ${d.deal} 副 · 打 ${d.level}`, '', `${resultText(d)}。首圈由${SEATS[d.leadSeat]}领出。`);
    if (d.upgrade) lines.push(`${TEAMS[d.upgrade.winner]}升 ${d.upgrade.steps} 级：${d.upgrade.beforeLevels[d.upgrade.winner]} → ${d.upgrade.levels[d.upgrade.winner]}。${d.upgrade.passedA ? '已过 A。' : d.upgrade.aMessage}`);
    lines.push(`本副开局贡还：${tributeText(d.tribute)}`, `本副结算后的下一副贡还：${tributeText(d.nextTribute)}`, '', 'AI 动作：', '');
    for (const a of d.actions.filter(a => a.seat !== 0)) lines.push(`- 第 ${a.step} 步 / 第 ${a.round} 圈 · ${SEATS[a.seat]}：${choiceText(a)}；${a.reason}`);
    lines.push('');
  }
  lines.push('## 逐条决策点', '', 'step 为整场递增动作号；dealStep 为副内动作号。用时从上一次你的动作结束计起（首手从开场），包含等待其他席位和副间处理。',
    '', '合法出法按引擎模板给代表实体，不穷举等价实体组合；实际选择、偏离依据、参考优先，其后为引擎顺序。最多保存前 30 条，判定使用截断前全集。', '');
  for (const d of r.decisions) {
    lines.push(`### 第 ${d.deal} 副 · 第 ${d.round} 圈 · 第 ${d.step} 步（副内 ${d.dealStep}）`, '',
      `- 级牌：${d.level}；用时：${d.elapsedMs} ms`,
      `- 手牌：${cardsText(d.handBefore)}`,
      `- 三家剩牌：${d.countsBefore.map(c => `${SEATS[c.seat]} ${c.count}`).join('；')}`,
      `- 最大牌：${d.maximum ? `${SEATS[d.maximum.seat]} · ${playText(d.maximum)}` : '无，由你领出'}`,
      `- 你的选择：${choiceText(d.chosen)}`, `- 参考选择：${choiceText(d.reference)}；${d.reference?.reason || '未提供参考'}`,
      `- 偏离：${d.deviation}；${d.deviationDetail}`,
      `- 合法出法：共 ${d.legalMovesTotal} 条，保存 ${d.legalMoves.length} 条${d.legalMovesTruncated ? '（已截断）' : ''}`, '');
    for (const p of d.legalMoves) lines.push(`  - ${playText(p)}`);
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

function downloadReport(record, format) {
  const markdown = format === 'markdown';
  const blob = new Blob([markdown ? exportMarkdown(record) : exportJSON(record)], { type: markdown ? 'text/markdown;charset=utf-8' : 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url;
  link.download = `guandan-${record.startedAt.replace(/[:.]/g, '-')}.${markdown ? 'md' : 'json'}`;
  document.body.append(link);
  try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

  __exports['SEATS'] = SEATS;
  __exports['TEAMS'] = TEAMS;
  __exports['COACH_BRIEF'] = COACH_BRIEF;
  __exports['face'] = face;
  __exports['cardsText'] = cardsText;
  __exports['playText'] = playText;
  __exports['choiceText'] = choiceText;
  __exports['resultText'] = resultText;
  __exports['tributeText'] = tributeText;
  __exports['coachReport'] = coachReport;
  __exports['exportJSON'] = exportJSON;
  __exports['exportMarkdown'] = exportMarkdown;
  __exports['downloadReport'] = downloadReport;
  return __exports;
})();

// ---- js/review-view.js ----
__m['js/review-view.js'] = (() => {
  const { element: element } = __m['js/content-renderer.js'];
  const { TYPE_NAMES: TYPE_NAMES } = __m['js/engine/index.js'];
  const { isBomb: isBomb } = __m['js/ai.js'];
  const { HONESTY: HONESTY, summarize: summarize } = __m['js/recording.js'];
  const { playedCards: playedCards } = __m['js/game-view.js'];
  const { SEATS: SEATS, TEAMS: TEAMS, choiceText: choiceText, playText: playText, resultText: resultText, tributeText: tributeText, downloadReport: downloadReport } = __m['js/review-export.js'];
  const __exports = {};

function createReviewView(host, store, { download = downloadReport } = {}) {
  let selectedId = null, filter = 'all';
  const title = element('h1', { id: 'review-title', tabindex: '-1' }, '复盘：回看选择，再谈判断。');
  const honesty = element('div', { class: 'review-honesty panel' });
  honesty.append(...HONESTY.map(text => element('p', {}, text)));
  const picker = element('select', { id: 'review-match', 'aria-label': '选择复盘场次' });
  const storageStatus = element('p', { id: 'review-storage', role: 'status', class: 'note' });
  const summary = element('section', { id: 'review-summary', class: 'review-summary panel', 'aria-label': '场次摘要' });
  const controls = element('div', { class: 'review-controls' });
  const filters = element('div', { class: 'review-filters', role: 'group', 'aria-label': '筛选决策点' });
  const list = element('div', { id: 'review-decisions' });
  const message = element('p', { id: 'review-export-status', role: 'status' });
  const buttons = new Map();
  for (const [value, label] of [['all', '全部'], ['deviation', '只看偏离'], ['bomb', '只看用了炸弹']]) {
    const button = element('button', { id: `review-filter-${value}`, class: 'button secondary', type: 'button' }, label);
    button.addEventListener('click', () => { filter = value; renderList(); });
    filters.append(button); buttons.set(value, button);
  }
  controls.append(filters);
  for (const [format, label] of [['json', '导出 JSON'], ['markdown', '导出 Markdown']]) {
    const button = element('button', { id: `review-export-${format}`, type: 'button', class: 'button primary' }, label);
    button.addEventListener('click', () => {
      const record = current(); if (!record) return;
      try { download(record, format); message.textContent = '已发起文件下载，请在浏览器下载列表查看。'; }
      catch { message.textContent = '文件下载未能发起，记录仍保留，可再次导出。'; }
    });
    controls.append(button);
  }
  host.replaceChildren(element('p', { class: 'eyebrow' }, 'GUANDAN / REVIEW'), title, honesty,
    element('label', { for: 'review-match' }, '场次（最近 5 场，含未完成记录）'), picker, storageStatus, summary, controls, message, list);
  const current = () => store.list().find(r => r.id === selectedId);
  picker.addEventListener('change', () => { selectedId = picker.value; message.textContent = ''; renderSummary(); renderList(); });

  function renderSummary() {
    const r = current();
    summary.replaceChildren(element('h2', {}, '场次摘要'));
    if (!r) { summary.append(element('p', {}, '尚无记录，先到「打一局」完成一次动作。')); return; }
    const s = summarize(r);
    summary.append(element('p', { id: 'review-result' }, `${s.result} · ${r.startedAt}`));
    const metrics = element('dl', { class: 'review-metrics' });
    for (const [key, label] of [['deals', '副数'], ['yourActions', '你的动作数'], ['suboptimal', 'suboptimal'], ['costlier', 'costlier'], ['bombs', '用炸弹'], ['passes', '过牌']]) {
      const item = element('div'); item.append(element('dt', {}, label), element('dd', { id: `review-count-${key}` }, String(s[key]))); metrics.append(item);
    }
    summary.append(metrics, element('p', {}, `已完成 ${s.completedDeals} 副 · 总动作 ${s.totalActions} · 你方等级 ${s.levels[0]} / 对方等级 ${s.levels[1]}`),
      element('p', { class: 'note' }, '只看偏离筛选 suboptimal / costlier；none 仅表示未触发机械条件。用时包含其他席位行动及副间等待，并非纯思考时间。'));
  }
  function selectionPanel(label, choice, highlight) {
    const panel = element('section', { class: `review-choice${highlight ? ' review-highlight' : ''}` });
    panel.append(element('h4', {}, label), element('p', {}, choiceText(choice)));
    if (choice?.play) panel.append(playedCards('', choice.play.cards, choice.play));
    if (choice?.reason) panel.append(element('p', { class: 'note' }, choice.reason));
    return panel;
  }
  function decisionNode(d) {
    const deviates = ['suboptimal', 'costlier'].includes(d.deviation);
    const node = element('details', { class: 'review-decision', 'data-step': d.step, 'data-deviation': d.deviation });
    node.append(element('summary', {}, `第 ${d.round} 圈 · 第 ${d.step} 步 · ${d.chosen.action === 'pass' ? '过牌' : TYPE_NAMES[d.chosen.play.type]} · ${d.deviation}`));
    const body = element('div', { class: 'review-detail' });
    body.append(element('p', {}, `打 ${d.level} · 副内第 ${d.dealStep} 步 · 用时 ${d.elapsedMs} ms · ${d.countsBefore.map(c => `${SEATS[c.seat]}剩 ${c.count} 张`).join('；')}`),
      element('h4', {}, '出牌前手牌'), playedCards('', d.handBefore, null), element('h4', {}, '当前最大牌'),
      element('p', {}, d.maximum ? `${SEATS[d.maximum.seat]} · ${playText(d.maximum)}` : '无，由你领出'));
    if (d.maximum) body.append(playedCards('', d.maximum.cards, d.maximum));
    body.append(element('h4', {}, `合法出法 · 共 ${d.legalMovesTotal} 条，保存 ${d.legalMoves.length} 条${d.legalMovesTruncated ? '（已截断）' : ''}`),
      element('p', { class: 'note' }, '按牌型各展示一组代表出法；导出含已保存的全部条目。引擎不穷举等价实体组合，实际选择、偏离依据和参考优先；偏离按截断前全部出法比较。'));
    const groups = new Map();
    for (const p of d.legalMoves) if (!groups.has(p.type)) groups.set(p.type, p);
    for (const p of groups.values()) {
      const sample = element('div', { class: 'review-move' });
      sample.append(element('p', {}, playText(p)), playedCards('', p.cards, p)); body.append(sample);
    }
    if (!groups.size) body.append(element('p', {}, '没有能压过的出法，可过牌。'));
    const choices = element('div', { class: 'review-choices' });
    choices.append(selectionPanel('你的选择', d.chosen, deviates), selectionPanel('参考选择 · 入门 AI', d.reference, false));
    body.append(choices, element('p', { class: deviates ? 'review-deviation-note' : 'note' }, d.deviationDetail));
    node.append(body); return node;
  }
  function renderList() {
    for (const [value, button] of buttons) button.setAttribute('aria-pressed', String(value === filter));
    list.replaceChildren();
    const r = current(); if (!r) return;
    const decisions = r.decisions.filter(d => filter === 'all' || (filter === 'deviation'
      ? ['suboptimal', 'costlier'].includes(d.deviation) : d.chosen.action === 'play' && isBomb(d.chosen.play)));
    list.append(element('p', { id: 'review-visible-count', role: 'status' }, `显示 ${decisions.length} / ${r.decisions.length} 个决策点。`));
    for (const deal of r.deals) {
      const group = element('section', { class: 'review-deal panel', 'data-deal': deal.deal });
      group.append(element('h2', {}, `第 ${deal.deal} 副 · 打 ${deal.level}`),
        element('p', {}, `${resultText(deal)}。首圈由${SEATS[deal.leadSeat]}领出。`));
      if (deal.upgrade) group.append(element('p', {}, `${TEAMS[deal.upgrade.winner]}升 ${deal.upgrade.steps} 级；${deal.upgrade.beforeLevels[deal.upgrade.winner]} → ${deal.upgrade.levels[deal.upgrade.winner]}。${deal.upgrade.passedA ? '已过 A。' : deal.upgrade.aMessage}`));
      group.append(element('p', {}, `本副开局贡还：${tributeText(deal.tribute)}`), element('p', {}, `下一副贡还：${tributeText(deal.nextTribute)}`));
      const subset = decisions.filter(d => d.deal === deal.deal);
      group.append(...subset.map(decisionNode));
      if (!subset.length) group.append(element('p', {}, '此副没有符合筛选的已完成决策。'));
      list.append(group);
    }
  }
  function refresh() {
    const records = store.list();
    if (!records.some(r => r.id === selectedId)) selectedId = records[0]?.id || null;
    picker.replaceChildren(...records.map(r => element('option', { value: r.id }, `${r.startedAt} · ${r.summary.result}`)));
    picker.value = selectedId || ''; picker.disabled = !records.length;
    storageStatus.textContent = store.status;
    for (const b of controls.childNodes) if (b.tagName === 'BUTTON' || b.tagName === 'button') b.disabled = !records.length;
    renderSummary(); renderList();
  }
  refresh();
  return { refresh, focus: () => title.focus() };
}

  __exports['createReviewView'] = createReviewView;
  return __exports;
})();

// ---- js/app.js ----
__m['js/app.js'] = (() => {
  const { LESSONS: LESSONS } = __m['js/rules-content.js'];
  const { ProgressStore: ProgressStore } = __m['js/progress.js'];
  const { renderNavigation: renderNavigation, renderLesson: renderLesson, renderSources: renderSources } = __m['js/rules-view.js'];
  const { createGameView: createGameView } = __m['js/game-view.js'];
  const { MatchStore: MatchStore } = __m['js/match-store.js'];
  const { createReviewView: createReviewView } = __m['js/review-view.js'];
  const __exports = {};

const store = new ProgressStore();
const host = document.getElementById('lesson');
const rulesView = document.getElementById('rules-view');
const gameHost = document.getElementById('game-view');
const rulesEntry = document.getElementById('rules-entry');
const playEntry = document.getElementById('play-entry');
const reviewEntry = document.getElementById('review-entry');
const reviewHost = document.getElementById('review-view');
const matches = new MatchStore();
let review;
function updateReviewEntry() {
  const available = matches.list().length > 0;
  if (!reviewEntry) return;
  reviewEntry.setAttribute('aria-disabled', String(!available));
  if (available) reviewEntry.setAttribute('href', '#review'); else reviewEntry.removeAttribute('href');
  reviewEntry.setAttribute('tabindex', available ? '0' : '-1');
}
updateReviewEntry();
rulesEntry.setAttribute('href', `#lesson-${store.data.lesson}`);
let game;
let renderedLesson = null;
renderNavigation(document.getElementById('chapter-nav'));
renderSources(document.getElementById('sources'));

function showRoute(moveFocus = false) {
  if (location.hash === '#review' && reviewHost && matches.list().length) {
    game?.pause();
    rulesView.hidden = true; gameHost.hidden = true; reviewHost.hidden = false;
    rulesEntry.removeAttribute('aria-current'); playEntry.removeAttribute('aria-current');
    reviewEntry.setAttribute('aria-current', 'page');
    review ||= createReviewView(reviewHost, matches); review.refresh();
    document.getElementById('view-name').textContent = '复盘'; document.title = '复盘 · 掼蛋-Lab';
    if (moveFocus) review.focus();
    return;
  }
  if (location.hash === '#review') history.replaceState(null, '', `#lesson-${store.data.lesson}`);
  if (location.hash === '#play') {
    rulesView.hidden = true;
    gameHost.hidden = false;
    rulesEntry.removeAttribute('aria-current');
    playEntry.setAttribute('aria-current', 'page');
    document.getElementById('view-name').textContent = '打一局';
    if (reviewHost) reviewHost.hidden = true;
    reviewEntry?.removeAttribute('aria-current');
    game ||= createGameView(gameHost, { recordStore: matches, onRecordsChange: updateReviewEntry });
    game.resume();
    document.title = '打一局 · 掼蛋-Lab';
    if (moveFocus) game.focus();
    return;
  }
  const match = location.hash.match(/^#lesson-([1-6])$/);
  // The skip link and footer anchors must retain their native behavior.
  if (!match && moveFocus && location.hash !== '') return;
  const id = match ? Number(match[1]) : store.data.lesson;
  const changed = id !== store.data.lesson;
  if (changed) store.selectLesson(id);
  if (!match && location.hash !== '#main') history.replaceState(null, '', `#lesson-${id}`);
  rulesView.hidden = false;
  game?.pause();
  if (reviewHost) reviewHost.hidden = true;
  reviewEntry?.removeAttribute('aria-current');
  gameHost.hidden = true;
  playEntry.removeAttribute('aria-current');
  rulesEntry.setAttribute('aria-current', 'page');
  rulesEntry.setAttribute('href', `#lesson-${id}`);
  document.getElementById('view-name').textContent = '规则入门';
  if (renderedLesson !== id) {
    renderLesson(host, id, store);
    renderedLesson = id;
  }
  document.title = `${LESSONS[id - 1].title} · 掼蛋-Lab`;
  if (moveFocus) document.getElementById('lesson-title').focus();
}

window.addEventListener('hashchange', () => showRoute(true));
showRoute();

  __exports['showRoute'] = showRoute;
  return __exports;
})();

// 入口
__m['js/app.js'];
