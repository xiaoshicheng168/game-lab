# 掼蛋-Lab G5 · 复盘与导出 施工任务书（收尾阶段）

- 任务编号：GUANDAN-G5
- 发起方：Game Theory Coach（业务顾问 + 训练内容负责人）
- 施工方：Codex CLI
- 项目：`/Users/xiaoshicheng168/OpenBot/Agents/agent-cb8bea18-527f-4e3a-8cf9-cab0ccbbc3cb/Guandan-Lab`
- 状态：待施工
- **说明：这是本阶段最后一个施工任务。完成后不再新增功能，转入用户实际练习。**

---

## 零、硬约束（违反即停）

1. **只改 Guandan-Lab**。Poker-Lab 全目录哈希必须保持不变，收尾给出对比证据。
2. 保留 G0–G4 全部能力（六节+20题+演示、引擎、打一场、AI、显示排序、升级/进贡/抗贡/过A），不得回退。
3. **不得修改** `identify.js`、`compare.js`、`patterns.js`、`moves.js`、`ai.js` 的判定与决策逻辑（可以**调用** `ai.js` 的 `decide` 来生成参考选择，但不得改它）。
4. 不引入依赖、不调用模型、不启动服务。
5. 存储：**不引入 IndexedDB**。用内存保存当前场次 + `localStorage` 保存最近 5 场（键 `guandan-lab:matches`）；超限时按时间淘汰最旧的。

## 一、目标

让每一场打完留下**可分析的记录**，能导出成文件交给教练，并能从记录里看出「哪几手偏离了更优选择」。

## 二、记录什么（核心）

### 2.1 每一次轮到你时的决策点

每条记录必须包含：

| 字段 | 说明 |
|---|---|
| `deal` | 第几副 |
| `round` | 第几圈（该副内） |
| `step` | 该副第几个动作（全局递增） |
| `level` | 当时级牌 |
| `handBefore` | 你出牌前的完整手牌（牌的 id/rank/suit） |
| `countsBefore` | 三家剩余张数 |
| `maximum` | 当前最大牌（若是领出则为 null）：`{seat, type, power, cards}` |
| `legalMoves` | **当时所有合法出法**：数组，每项 `{type, power, size, cards}`。数量上限 30 条，超出则记录总数与前 30 条 |
| `chosen` | 你的实际选择：`{action: 'play'|'pass', play?: {type,power,size,cards}}` |
| `reference` | **参考选择**：调用 `ai.js` 的 `decide` 在你同一信息集下给出的选择（`{action, play?, reason}`）。不得修改 ai.js |
| `deviation` | 偏离标记：`none`（与参考一致）/ `suboptimal`（同 type 可选更小 power 或更多张数）/ `costlier`（可算出代价差）/ `reference_unavailable` |
| `deviationDetail` | 中文一句话，如「同样能压，你用了 A 对，参考用 7 对，多花 6 点」 |
| `elapsedMs` | 你这个决策花的时间（从上一次你的动作结束算起） |

### 2.2 其他也要记

- **每次 AI 动作**：座位、出牌/过牌、牌型、张数、AI 自己给的中文理由。
- **每副结果**：四人游数、哪队升级、升几级、进贡/还贡/抗贡明细、谁先领出。
- **整场结果**：谁过 A、共几副、总动作数。

### 2.3 偏离判定的口径（业务方核定）

`deviation` 只做**可机械化判断**的偏离，不做主观评价：

1. **跟牌时**：若 `legalMoves` 中存在 type 相同、张数相同、power 更低的一手，而你不是出的这一手 → 标 `suboptimal`，`deviationDetail` 写明「同样能压，可用更小的 X（power N），你用了 Y（power M）」。
2. **跟牌时**若你出了炸弹但 `legalMoves` 中存在非炸弹出法 → 标 `suboptimal`，说明「有普通牌可压，你先用了炸弹」。
3. **领出时**：若 `legalMoves` 中存在张数更多的一手，而你出了张数更少的 → 标 `costlier`，说明「可以一次出 N 张，你只出了 M 张」。（仅作提示，不判错——因为留牌有时是合理的。）
4. 以上都不成立 → `none`。
5. 若 `ai.js` 因任何原因没有给出参考选择 → `reference_unavailable`，不得中断对局。

**明确写在页面上**：这些标记只是**机械比较**，不等于「你打错了」；掼蛋有大量多解局面，最终判断要结合全局。

## 三、界面

### 3.1 复盘视图（侧边栏新增「复盘」，仅在有记录时可进入）

1. 顶部：场次摘要（几副、结果、你的动作总数、`suboptimal` 数、`costlier` 数、用炸弹次数、过牌次数）。
2. 按副分组的决策点列表，每条可展开：
   - 你的手牌（用牌面渲染，复用现有卡牌组件）
   - 当前最大牌
   - 合法出法（按 type 分组，各列一组示例）
   - 你的选择 vs 参考选择（并排显示，偏离的高亮）
   - 偏离说明（中文）
3. 筛选：只看偏离 / 只看用了炸弹 / 全部。
4. 「导出 JSON」「导出 Markdown」两个按钮。

### 3.2 对局中的提示（可选但需实现）

- 若开了「显示 AI 思路」，在你每次出牌后，若该手被标 `suboptimal`，在反馈区给一行**中性提示**：如「你也可以用 7 对（更小）压过」。不打断、不弹窗。

## 四、导出格式

### 4.1 JSON

顶层：`{ format: 'guandan-coach-report', schemaVersion: 1, appVersion, exportedAt, ruleVersion, coachBrief, summary, deals: [...], decisions: [...] }`

`coachBrief` 必须是可读的中文给教练的话，内容包含：
- 请先看 `suboptimal` 与「用炸弹」两类，再看 `costlier`
- 提醒：机械比较不等于打错，多解局面需结合全局
- 提醒：不要依据单场判断水平

### 4.2 Markdown

人可读版本：场次摘要 → 每副结果 → 逐条决策点（手牌、最大牌、你的选择、参考、偏离说明）。手牌用 `♠A` 这类字符表示。

## 五、验收

新增 `tests/run-g5.mjs`：

1. **记录完整性**：模拟一场（程序驱动，不用浏览器），断言每条决策点字段齐全、不为 undefined。
2. **legalMoves 正确**：抽查 20 条，断言 `chosen` 一定在 `legalMoves` 中（或 `action==='pass'`）。
3. **偏离判定**：构造 6 组场景（同型更小可选未用、有普通牌却用炸弹、领出张数更少、一致、pass、无参考）逐条验证 `deviation` 与 `deviationDetail` 文案。
4. **参考选择不改状态**：调用 `decide` 生成参考后，断言 `Table` 状态、手牌、随机源未变（AI 决策不得有副作用）。
5. **导出**：JSON 可 `JSON.parse`，字段齐全；Markdown 含场次摘要与逐条决策点；两者都不修改内存记录。
6. **localStorage 上限**：连续保存 7 场后，只保留最近 5 场，且最旧的被淘汰。
7. **复盘视图渲染**：DOM fixture 断言摘要数字、决策点条数、筛选生效、导出按钮存在；320/375px 无横向溢出。
8. **回归**：G0 55、G1 99、G2 23、G3 55、G4 62 全部仍通过；Poker-Lab 哈希未变。

## 六、交付

更新 `Guandan-Lab/RECEIPT.md`：新增「G5 复盘与导出」章节（记录字段、偏离口径、导出格式、测试结果、未决项、Poker-Lab 哈希对比）。更新 `README.md`。

**不启动 HTTP 服务器**（浏览器验收由发起方执行）。

## 七、诚实声明（须写入 RECEIPT 与页面）

- `deviation` 是**机械比较**，不是棋力评判。
- 参考选择来自**入门级启发式 AI**，不是最优解；与参考不同不代表打错。
- 单场记录不足以判断水平，需要多场累积。
