# H1-FIX · 修复任务书（业务方签发）

依据：Codex 只读评审（`/tmp/codex-review.log`）+ 业务方逐条复现。
施工方：Codex CLI。业务方只验收，不参与编码。

## 硬规则

1. 只改本任务书列出的行为；**不得改动 42 题题库内容**（唯一例外：FIX-2 指定的 PF02-b）。
2. `engine.js` 的 `validateDecision` / `evaluate` 默认行为（不传新增参数时）必须保持不变。
3. 不发布公网，不动 `site-publish/`。
4. 每项都要有可复现的测试；测试必须走**正式运行路径**，不得在测试里另写一套近似逻辑。
5. 全部改完跑完，回写 `RECEIPT.md` 新增段落，**停下等业务方复核**；遇规格冲突停下报告，不要自行扩大授权。

---

## FIX-1（阻断）AI 非法尺寸被静默改成全下

**现状**：`play-session.js` 的 `aiTurn()` 里
`if (chosen.amount > legal.maxRaiseTo || chosen.amount < legal.minRaiseTo) chosen.amount = legal.maxRaiseTo;`
`ai.js` 的 4bet 上限是固定 9 BB。当最小再加注 > 9 时（例：玩家 3bet 到 8，最小再加注 13.5），AI 被改成**全下 100 BB**，理由仍显示「再加注到 9 BB」。

**复现**（业务方已确认）：
```js
let hand = createHand({ handNo: 1, button: 'ai', seed: 'review36' });
hand = applyAction(hand, 'ai', { action: 'raise', amount: 2.5 });
hand = applyAction(hand, 'hero', { action: 'raise', amount: 8 });
legalFor(hand, 'ai').minRaiseTo  // 13.5，而 ai.js 计划 9
```

**要求**：
- 计划额 **低于** `minRaiseTo` → 提高到 `minRaiseTo`（不是全下）。
- 计划额 **高于** `maxRaiseTo` → 收紧到 `maxRaiseTo`。
- 调整后仍不合法（例如 `minRaiseTo` 超过筹码上限）→ 退化为跟注（`toCall>0`）或过牌。
- **理由必须由最终执行的动作生成**：若尺寸被调整，理由末尾追加实际值，例如「…再加注到 9 BB（受最小加注限制，改为 13.5 BB）」。
- 严禁「计划 X、执行全下、理由仍写 X」。

**测试**：固定种子 `review36` 的整手回归（走 `createSession().aiTurn()`），断言 AI 最终动作金额在 `[minRaiseTo, maxRaiseTo]` 内，且理由中的金额等于实际金额。

---

## FIX-2（阻断）PF02 修正越权影响变式题

**现状**：`js/questions.js` 把新 `assumption` 写在共享的 `pf2` 对象上，`PF02-b` 与 `PF02-v` 都继承了它。TASK §2.1 只授权第 2 题（PF02-b）。

**要求**：
- 撤掉 `pf2` 上的 `assumption`，恢复为题池默认值。
- 只在 `PF02-b` 的 `make({ ...pf2, variant: false, ... })` 里加该 `assumption`，文字与 TASK §2.1 逐字一致。
- 重设 `tests/evidence/p1-baseline.json` 中 `PF02-b`、`PF02-v` 的题目哈希（`PF02-v` 应回到与默认 assumption 一致的内容）。
- 在 RECEIPT 里写清：两题都核过，`PF02-v` 已恢复原文。

---

## FIX-3（重要）对局记录写入后读不出来

**现状**：`storage.js` 的 `readPlayHands()` 用 `createdAt` 索引；`play-session.js` 生成的记录只有 `startedAt` / `finishedAt`，没有 `createdAt`，因此索引里没有条目，`getAll()` 返回空。

**要求**：
- 记录补 `createdAt`（取 `startedAt` 的值）。
- `readPlayHands()` 兼容已写入的无 `createdAt` 旧记录：改用 store 的 `getAll()` 后在内存按时间排序，或双路径读取。
- 增加真实「写入 → 重新打开连接 → 读回」测试，断言条数与字段。

---

## FIX-4（重要）重新进入「打一局」会清空本场

**现状**：`app.js` 的 `mountPlayView()` 在视图已存在时调用 `playView.reset()`，清空当前手、净胜负与 `session.hands`，导出只能导出内存里剩下的东西。

**要求**：
- 切换视图**保留**现有会话。
- 新增明确的「开始新的一场」按钮（放在打一局页头），只有点它才重置并提示「已开始新的一场，上场的记录仍在本地」。
- 本场结束时仍能导出全部已完成手牌。

---

## FIX-5（重要）随机源未按规格派生

**现状**：胜率抽样与概率分支（慢打 30%、诈唬 15%/10%、薄跟 80/20、翻前 50/50）共用一条按「种子 + 手数」初始化的有状态 RNG。TASK §4.3 要求以「场次 + 手数 + 街 + 行动序号」派生。

**要求**：
- 胜率抽样用**独立**随机源，种子由「场次 + 手数 + 街 + 公共牌」派生。
- 行动概率用另一条随机源，**每次决策新建**，种子由「场次 + 手数 + 街 + 行动序号」派生。
- 缓存键包含场次、手数、街、公共牌、对手范围身份（不允许只按手牌+公共牌命中）。
- 测试：同 `seed` 重放同一行动序列结果完全一致；缓存命中与未命中不影响行动分支的结果。

---

## FIX-6（重要）对手全下时仍允许加注

**现状**：`play-engine.js` 的 `legalFor()` 只用 `stack > toCallRaw` 判断可加注，未检查对手是否已全下。双方等筹码时碰不到，但这是规则接口缺陷。

**要求**：
- 若对手 `stacks === 0`，`raise` / `bet` 必须为 `false`。
- 用公开接口构造 50 / 150 BB 不等筹码局面验证：50 BB 一方全下后，另一方只能跟注或弃牌。

---

## FIX-7（重要）1000 手验收测试与正式路径不一致

**现状**：`tests/run-h1.mjs` 的模拟自己实现了一套 AI 决策与尺寸修正（1500 次抽样、低于最小值改最小加注），正式会话是 3000 次抽样、低于最小值改为全下。测试全绿不代表正式路径正确。

**要求**：
- 1000 手模拟改为调用 `createSession().aiTurn()` 与 `session.heroAct()`，不另写决策逻辑。
- 断言：零非法行动、零死循环、每手筹码和恒为 200 BB、单步 ≤300 ms、每次 AI 动作金额在合法区间。
- 顺带补：河牌分支（精确枚举）与 `e` 落在阈值边界（0.45 / 0.55 / 0.75 / 0.85）两侧的用例。

---

## FIX-8（次要）弃牌结束不亮底牌

TASK §6.5 要求结束面板「双方底牌亮出」。现在只有摊牌才亮。改为**任何结束**都亮出 AI 底牌，并在面板标注「对手弃牌，底牌仅复盘可见」。

---

## FIX-9（次要）禁用按钮不说原因

TASK §6.3 要求非法动作「置灰并给出原因」。现在只写「当前不可用」。改为具体原因：还需跟注 X BB / 无需补筹码 / 对手已全下 / 你没有更多筹码。

---

## 交付

1. 跑通：`node tests/run-engine.mjs`、`node tests/run-p1.mjs`、`node tests/run-p2.mjs`、`node tests/run-r1.mjs`、`node tests/run-h1.mjs`、`python3 tests/check-files.py`，全部通过。
2. 若某项导致既有基线冲突，只重设**与本次改动直接相关**的哈希，并在 RECEIPT 里逐条列明，不许批量重设。
3. `RECEIPT.md` 追加「H1-FIX」段落：每项改了什么文件与行为、测试证据、未做项、遗留风险。
4. 完成后停下，等业务方浏览器验收。
