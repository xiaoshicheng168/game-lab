# POKER-ITER-002 · P1 施工回执

**状态：P1 收尾已闭环。** 已在离线视图测试中导入 `storage.js` 导出的 `DB_NAME` 并注入 VM，修复顶层计算 `databaseName` 时的 `ReferenceError`。P1 专项 49/49、完工静态检查 4/4 全部通过，退出码均为 0；本次未修改产品逻辑或放松断言。

- 范围：仅 P1「规则与牌型」；未实施 P2 / P3 / P4。
- 结构：A 牌型识别/比较、B 四轮下注/行动合法性合并为 `handRanking`（规则与牌型）。用 `HR01–HR08`、`RF01–RF04` 区分内容，每组基础/变式各一题。
- 新增 24 题：A 8 组 / 16 题，B 4 组 / 8 题。A 比建议多 2 组，用于分别覆盖十种牌型、七选五、顺子/葫芦比较、对子/两对踢脚牌和同花/高牌逐张比较，均在 P1 范围。全库 42 题、21 组；旧三个方向仍各 6 题。
- 题库版本 `1.0.0 → 1.1.0`；应用版本和报告/记录 schemaVersion 不变。

## 实际改动与关键行

下表保留 P1 累计改动记录。本次收尾仅修改 `tests/run-p1.mjs`、`tests/evidence/p1-results.json`、`tests/evidence/file-results.json` 和 `RECEIPT.md`。

| 文件 / 关键行 | 改动 |
| --- | --- |
| [js/questions.js:1](./js/questions.js#L1)、[js/questions.js:2](./js/questions.js#L2) | 题库版本与新方向；补充规则参考来源。 |
| [js/questions.js:81](./js/questions.js#L81)、[js/questions.js:216](./js/questions.js#L216)、[js/questions.js:376](./js/questions.js#L376) | 新题均通过现有 make / choice / strategy 构造，不修改旧题对象。规则题任一合法动作均 aligned，知识选项按唯一答案判定；不引入 uncertain。 |
| [js/app.js:83](./js/app.js#L83)、[js/app.js:110](./js/app.js#L110) | 总题数、基础/变式数、各方向题数改为读题库；题型计数跟随方向筛选；替换“三个方向”文案。方向按钮/历史筛选/统计依旧自动读取 TOPICS。 |
| [js/reports.js:2](./js/reports.js#L2)、[js/reports.js:27](./js/reports.js#L27) | Markdown 覆盖率分母改读 QUESTIONS.length；JSON byTopic 自动包含新方向，报告 schema 不变。 |
| [index.html:43](./index.html#L43) | 帮助中去掉写死的 18 题。 |
| [README.md:32](./README.md#L32)、[README.md:51](./README.md#L51) | 说明新方向、题量、规则题作答方式和离线验收命令。 |
| [tests/engine-tests.js:14](./tests/engine-tests.js#L14) | 原“18 题/9 组/每方向 3+3”断言明确限定 V0.1 三个方向，保持旧题用例语义；逐题和其他既有测试逻辑不变，并继续遍历全部题目。 |
| [tests/run-p1.mjs:14](./tests/run-p1.mjs#L14)、[tests/run-p1.mjs:42](./tests/run-p1.mjs#L42)、[tests/run-p1.mjs:226](./tests/run-p1.mjs#L226) | 新增 P1 离线验收：旧题哈希、保护文件、独立牌型规则判定、21 个五张子集、全部选项/合法动作、流程、混合记录导出、真实渲染函数输出。五张规则判定器只存在于测试，不是产品 Solver。 |
| [tests/run-p1.mjs:7](./tests/run-p1.mjs#L7)、[tests/run-p1.mjs:232](./tests/run-p1.mjs#L232) | 本次收尾：导入真实 `DB_NAME` 常量并提供给 VM；保留全部原有断言，不调用数据库接口。 |
| [tests/evidence/p1-baseline.json](./tests/evidence/p1-baseline.json) | 编辑前的 18 题对象哈希、7 个保护文件哈希及原始测试通过计数；用于复核向后兼容。 |
| [tests/evidence/engine-results.json](./tests/evidence/engine-results.json)、[tests/evidence/p1-results.json](./tests/evidence/p1-results.json) | 保留既有引擎回归通过记录；本次重新生成 P1 专项 49/49 通过、0 失败记录。 |
| [tests/evidence/file-results.json](./tests/evidence/file-results.json) | 本次完工静态检查 4/4 通过，含 README / DELIVERY 链接、HTML 资源引用、JS 导入、静态 ID、离线路径防护、文件范围及产品文件 SHA-256 清单。 |
| [RECEIPT.md](./RECEIPT.md) | P1 范围、文件关键行、24 题清单、兼容性、自查结果与本次收尾闭环记录。 |

## 新增题目清单

全部为客观单选题；表中列出的文字为正确选项，括号内为存入 decision.objectiveAnswer 的值。动作区仍需选择合法动作并填写理由、信心。

| family | id | topic | 标题 | 正确答案 |
| --- | --- | --- | --- | --- |
| HR01 | HR01-b | handRanking | 最大的牌型在公共牌上 | 皇家同花顺；第一，最大牌型（`royal`） |
| HR01 | HR01-v | handRanking | 差一张 A，还是皇家吗？ | K♠ Q♠ J♠ 10♠ 9♠ · K 顶同花顺（`straightFlush`） |
| HR02 | HR02-b | handRanking | 四张 A，第五张选谁？ | A♥ A♦ A♣ A♠ K♥ · 四条（`fourAcesKing`） |
| HR02 | HR02-v | handRanking | 大对子配小三条 | 葫芦：三条 2 + 一对 K（`fullHouse`） |
| HR03 | HR03-b | handRanking | 七张中的五张红桃 | A♥ K♥ Q♥ J♥ 9♥ · 同花（`flush`） |
| HR03 | HR03-v | handRanking | 连起来了，却不同花 | A♥ K♥ Q♦ J♥ 10♥ · A 顶顺子（`straight`） |
| HR04 | HR04-b | handRanking | 三张相同，还是两组对子？ | 甲三条，乙两对；甲更大（`a`） |
| HR04 | HR04-v | handRanking | 第二组对子带来什么？ | 甲两对，乙一对；甲更大（`a`） |
| HR05 | HR05-b | handRanking | A 在顺子里一定最大吗？ | 乙，6 顶顺子大于 5 顶顺子（`b`） |
| HR05 | HR05-v | handRanking | 葫芦先看 K，还是先看三条？ | 乙，三条 3 大于三条 2（`b`） |
| HR06 | HR06-b | handRanking | 一对先比谁？ | 甲，一对 A 大于一对 K（`a`） |
| HR06 | HR06-v | handRanking | 都是一对 A，踢脚牌说了算 | 乙，最高踢脚牌 9 大于 7（`b`） |
| HR07 | HR07-b | handRanking | 两对：先大对，再小对 | 甲 > 乙 > 丙（`abc`） |
| HR07 | HR07-v | handRanking | 两组对子都一样时 | 乙，第五张踢脚牌 9 大于 7（`b`） |
| HR08 | HR08-b | handRanking | 同花不能只看 A | 甲，比较到第三张时 9 大于 8（`a`） |
| HR08 | HR08-v | handRanking | 没有成牌，高牌如何比？ | 两手都是高牌；甲的第三张 9 大于 8（`a`） |
| RF01 | RF01-b | handRanking | 一手牌的四轮路线 | 翻牌前 0 → 翻牌 3 → 转牌 4 → 河牌 5（`streets`） |
| RF01 | RF01-v | handRanking | 河牌是第几张公共牌？ | 5 张（`5`） |
| RF02 | RF02-b | handRanking | 贴盲不等于首先行动 | UTG → HJ → CO → BTN → SB → BB（`utgFirst`） |
| RF02 | RF02-v | handRanking | 翻牌之后从哪里开始？ | SB → BB → UTG → HJ → CO → BTN（`sbFirst`） |
| RF03 | RF03-b | handRanking | 无人下注，怎样保留手牌？ | 过牌、下注（`checkBet`） |
| RF03 | RF03-v | handRanking | 对手下注后，选项变了 | 弃牌、跟注、加注（`foldCallRaise`） |
| RF04 | RF04-b | handRanking | 大盲已贴，能过牌也能加注 | 可以过牌；若增加投入应加注，完整加注至少到 2 BB（`checkRaise`） |
| RF04 | RF04-v | handRanking | 大盲面对加注，补多少？ | 可弃牌；跟注需补 2 BB；完整加注至少到 5 BB（`callTwo`） |

## 向后兼容

1. V0.1 的 PF01–PF03、PO01–PO03、OD01–OD03 共 18 题保留原 id / family / pairId，且整份题目对象已验证与编辑前序列化哈希一致；新题只追加在它们之后。
2. `js/engine.js`、`js/storage.js`、`server.py` 保持字节不变；`poker-lab-v1`、数据库版本 1、attempts 仓库、主键/索引、保存/读取逻辑和作答记录字段均不变。没有数据库迁移、清空、导入或重算历史反馈。新记录仍由既有 UUID 机制产生独立主键。
3. 新旧记录可一起汇总、回顾及导出，旧记录的 bankVersion、questionSnapshot、decision、feedback 原样保留；新版报告顶层 bankVersion 表示当前题库。
4. 原题策略分歧/信息不足逻辑完全保留。新规则题不填 objectiveActions（该字段原本专用于固定权益模型），不改变现有评估逻辑；strategy 列出全部合法动作并重述知识题规则，不把任选动作算成策略偏离。

## 自查与证据

- 编辑前基线：25/25 引擎/题库/导出测试、8/8 JS 语法检查、4/4 静态检查通过。
- 既有完工引擎回归：49/49 通过（包括原有用例和 42 题逐题检查）；JavaScript 语法：9/9 文件通过，证据见 `tests/evidence/engine-results.json`。本次未重跑此项，保留原证据。
- 本次 P1 专项：49/49 通过、0 失败，退出码 0，`stoppedOnFirstFailure: false`；证据由脚本重新生成，见 `tests/evidence/p1-results.json`。
- 专项已通过：旧题完整对象哈希、7 个保护文件哈希、新题配对与题量、全部正确/错误选项及合法动作的一致状态、十种牌型、6 题各 21 个五张子集、同型比较与 kicker、四个指定验收样例、四轮流程、动作合法性、新旧记录混合汇总与导出。
- 原失败项已闭环：补齐 VM 的 `DB_NAME` 依赖后，真实 `renderPractice`、`renderStats`、`renderHistory` 函数均已执行。断言覆盖“全部 + 四个方向”各三种题型的 15 组筛选、总题量与新方向 12/12/24 题型计数、`HR06-v → HR06-b` 配对入口、四方向统计行及覆盖率、新方向两条历史记录及选中状态。
- 修复只涉及测试脚本的常量导入与 VM 注入两处；筛选、计数、配对导航、统计和历史断言及遇错停止机制均保持不变。
- 本次完工静态检查：`python3 -B tests/check-files.py` 4/4 通过、退出码 0，证据见 `tests/evidence/file-results.json`。Python 语法、HTML 资源与静态 ID、JS 导入、README / DELIVERY 本地链接、离线路径防护与项目文件范围均通过；包括 `index.html` 资源和 README 对 `RECEIPT.md` 的引用。
- 验收样例对应：HR01-b（公共牌 A♠ K♠ Q♠ J♠ 10♠，皇家且最大）；HR02-v / HR05-v（K♥ K♦ 2♣ 2♠ 2♥ 为三条 2 + 一对 K 的葫芦）；HR06-v（同为 A 对，乙 9 踢脚大于甲 7）；RF02-b（UTG → HJ → CO → BTN → SB → BB，贴盲与行动分开）；RF01-v（河牌公共牌 5 张）。
- 使用本机已有 Node 运行时执行，不安装依赖；Python 检查只调用静态处理器，不监听端口。

本次收尾实际执行的命令：

```bash
/Applications/ChatGPT.app/Contents/Resources/node tests/run-p1.mjs
python3 -B tests/check-files.py
```

## 闭环结果与边界

- 本次要求的测试环境修复、P1 专项复跑、完工静态检查和证据/回执更新均已完成，无未解决的测试失败。
- 已与本次收尾前的全目录 SHA-256 快照核对，仅上述四个允许文件发生变化；`js/app.js`、`js/questions.js`、`js/engine.js`、`js/storage.js`、`js/reports.js` 及其余产品文件保持字节不变，未进入 P2 / P3。
- 任务背景已提供浏览器验证结果：新方向“规则与牌型”渲染、选项与答案正确。本次只做离线检查，未新增浏览器布局、点击交互或 IndexedDB 持久化验证，未启动 HTTP 服务器或打开正式训练数据库。离线渲染测试验证生成内容，不等同于浏览器端到端验收。
- 未引入 Solver、多人/云/真钱功能；未修改端口、安全头或 Poker-Lab 以外的文件。
- 当前目录没有 Git 元数据，使用编辑前内容与 SHA-256 基线核对变更；不进行提交或仓库初始化。

## 规则核对来源

- [PokerStars：牌型、同型比较与七选五](https://www.pokerstars.com/poker/games/rules/hand-rankings/)
- [PokerStars：德州扑克四轮下注与合法行动](https://www.pokerstars.com/poker/games/texas-holdem/)

## POKER-ITER-002 · P2 施工回执（本次）

**状态：P2 三环节已实现，指定回归和新增离线验收全部通过。** 上方 P1 章节保留为历史回执。本次仅实施 P2，没有进入 P3/P4，没有启动 HTTP 服务器。

### 2026-11-28 补记：授权的 P3 浏览器测试适配基线重设

业务方明确授权在本轮第 0 步消除既存保护冲突。仅更新 `tests/evidence/p2-baseline.json:17` 的 `files["tests/browser.js"]` 为当前文件真实 SHA-256，并在 `:2` 的 `scope` 追加重设日期、授权原因和其余哈希不变说明。

- 原哈希：`dc340e0ba38dd36b3acaaf2fa8aabe61069084024b67ab2509bba5ae2818765a`。
- 当前哈希：`bade1dfacc787cd63065bf8c9bc56e8789710041f9363b0828bf2db9932d9055`。
- 写入前后逐键核对：仅 browser.js 这一个文件哈希变化，其余 **21 个文件哈希不变**，包括 index.html、app.js、questions.js、engine.js、storage.js、server.py。没有删除保护项、放宽断言或再次修改 browser.js。
- 修改后立即执行 `/Applications/ChatGPT.app/Contents/Resources/node tests/run-p2.mjs`，**16/16 通过，退出码 0**，才进入 R1。R1 完工后再次执行仍为 16/16；对应证据为 `tests/evidence/p2-results.json`。此补记闭合下方历史回执中的 P2 基线阻塞。


### 改动文件与关键行

| 文件 / 关键行 | 本次改动 |
| --- | --- |
| `js/learning.js:5`、`:7`、`:17`、`:24`、`:35`、`:52`（新增） | 六类归因标签；6 题诊断清单；短文与标签规范化；按批次汇总误区；独立阶段门槛；按误区选择训练起点。复用题库与 `latestByQuestion`，不另建评分引擎。 |
| `js/app.js:71`、`:84`、`:89`、`:96` | 自释在前、标签在后；保存或跳过后展示答案反馈；阶段提示；历史记录展示诊断、归因和提交时阶段标记。 |
| `js/app.js:111`、`:120`、`:132`、`:165` | 入门诊断、结果建议、方向入口；普通练习和统计中的阶段提示及统计口径。 |
| `js/app.js:210`、`:214`、`:223`、`:235`、`:251` | 入门偏好、开始诊断、下一题、中途跳过与推荐方向跳转。 |
| `js/app.js:260`、`:277`、`:288`、`:302`、`:354`、`:413` | 同 ID 保存/补写；归因草稿；提交时诊断与阶段快照；读取后同步反馈记录；重开时读取已保存诊断建议。保存失败沿用内存保留、导出与重试流程。 |
| `js/reports.js:7`、`:23`、`:45`、`:56`、`:57` | JSON 保留可选字段，增加当前阶段摘要与口径；Markdown 展示诊断批次、误区方向、归因原文与标签、阶段标记。 |
| `styles.css:9` | 诊断说明、归因多选、阶段提示的样式，沿用已有响应式布局。 |
| `README.md:24`、`:34`、`:43`、`:53` | 更新实际使用顺序、诊断与阶段口径、可选字段、保存规则及 P2 离线验收命令。 |
| `tests/run-p1.mjs:7`、`:233`、`:249` | 为原视图 VM 注入新增模块依赖；配对导航断言前显式进入已揭示反馈状态。原有断言、保护文件哈希、遇错停止逻辑均保留。 |
| `tests/run-p2.mjs:1`、`:37`、`:89`、`:156`（新增） | 16 项专项验收；执行真实 boot、渲染和事件处理，使用异步内存适配器调用真实存储函数；首次失败即停止。 |
| `tests/evidence/p2-baseline.json`（新增） | 编辑前全部 22 个项目文件的 SHA-256，用于保护文件和最终改动范围核对。 |
| `tests/evidence/engine-results.json`、`p1-results.json`、`p2-results.json`、`file-results.json` | 本次实际执行的引擎、P1、P2、静态检查证据；后三者文件均位于 `tests/evidence/`。 |
| `tests/evidence/p2-sample-report.json`、`p2-sample-report.md`（新增） | 测试合成记录导出的可检查样例，包含旧记录、诊断、归因与阶段标记；不是用户真实训练数据。 |
| `tests/evidence/p2-files.json`（新增） | 对照施工前快照的最终改动清单和保护文件校验；不包含自身的递归哈希。 |
| `RECEIPT.md:100` | 新增本 P2 回执。 |

### 行为与字段

诊断复用 6 道现有题，不增加题量：牌型识别 `HR01-b`、`HR02-v`；位置 `PO01-v`；赔率 `OD01-b`；下注流程 `RF01-b`、`RF03-v`。保留现有完整作答与评分过程。错误按实际题目的 topic 记录，流程错误归入 `handRanking`；策略偏离本身不作为诊断客观错误。完成后给出误区方向按钮，并优先进入该方向的诊断错题；全对时建议翻前决策。多个误区按规则与牌型、位置意识、底池赔率、翻前决策顺序呈现。

所有新增作答字段均可缺省；不补写旧记录：

| 字段 | 内容及写入时机 |
| --- | --- |
| `diagnosis` | 仅诊断作答携带：`runId`、`index`（从 1 开始）、`total`、`category`、`status`、`mistakenTopic`、`result`；结束时有可选 `finishedAt`。`status` 为 `in-progress` / `completed` / `skipped`。每条保存当时进度快照；第 6 题标记完成，中途跳过仅更新该批最后一条已答记录。 |
| `diagnosis.result` | `answeredCount`、`total`、`objectiveCorrect`、`mistakes: [{questionId, topic, category}]`、`recommendedTopics`。按 `runId` 隔离，后续练习不抹掉原始诊断误区。 |
| `attribution` | 点击「保存归因并查看反馈」写入 `{selfNote, tags}`。短文可空，去掉首尾空白后最多 1000 字符；标签白名单为规则 / 位置 / 范围 / 概率 / 结果偏差 / 情绪，可多选、去重。可空保存，也可不填直接查看反馈。未点击保存的归因只是本页草稿。 |
| `stageHint` | 达标提交时保存快照：`topic`、`eligible`、`basis`、`uniqueQuestions`、`objectiveCorrect`、`objectiveAccuracy`、`minimumQuestions`、`accuracyThreshold`、`coverageTarget`、`nextTopic`、`checkedAt`。`basis` 区分 `accuracy` / `coverage`。旧记录不回填。 |
| 报告 `stages`、`scoringPolicy.diagnosis/attribution/stage` | JSON 报告新增当前阶段摘要和明确口径；Markdown 使用对应文本。记录与报告的 `schemaVersion` 仍为 1。 |

阶段条件为每方向按不同题的最新客观结果，至少 5 题且通过率 ≥60%，**或者**覆盖 `min(8, 该方向题量)` 道题。规则与牌型覆盖门槛为 8，其他方向为 6。重复同一题不增加覆盖，最新错答可能让通过率提示回落。覆盖达标会注明「不代表掌握」，始终可留在当前方向继续练习，不锁题、不强制跳转。历史中的 `stageHint` 表示提交当时状态，当前提示根据最新记录重新计算。

完整跳过且没有作答时不制造 attempts 记录。入门提示偏好单独使用 `localStorage` 的 `${databaseName}:onboarding-dismissed = '1'`；测试库使用自己的前缀，保存偏好失败不阻塞练习。已提交的部分诊断仍可追溯；刷新后可重新开始诊断，不承诺恢复未提交草稿。

### 兼容性与统计口径

1. `js/questions.js`、`js/engine.js`、`js/storage.js`、`server.py` 保持与 P2 前字节一致。题库仍为 42 题、版本 `1.1.0`；V0.1 旧 18 题完整对象哈希继续通过 P1 检验。引擎 `validateDecision/evaluate/summarize` 未修改。
2. 数据库名称 `poker-lab-v1`、版本 1、attempts 仓库、`keyPath=id`、`createdAt/questionId` 索引不变。没有迁移、清库、历史批量补写或反馈重算；也没有读写真实浏览器训练库。
3. 归因补写和部分诊断结束沿用原记录 `id`、`createdAt`、题目快照、decision、feedback。成功写入替换同一行，不增加作答次数。模拟失败后，新增内容保留于内存并可导出，重试仍使用原 ID。
4. 累计客观通过率仍按完整作答次数统计，包含已提交诊断题；跳过未答题不计数。阶段提示使用不同题最新结果，与累计次数口径明确区分。策略偏离、信息不足、自释、归因标签不混入客观错误，不引入输赢或盈利评分。
5. 没有 P2 字段的旧记录可读取、汇总、回顾、JSON/Markdown 导出。混合导出保留旧记录字段与题库版本，转义自释中的 HTML/Markdown 标记，不修改输入记录。

### 自查结果与验收样例

以下命令按序实际执行，退出码全部为 0：

```bash
/Applications/ChatGPT.app/Contents/Resources/node tests/run-engine.mjs
/Applications/ChatGPT.app/Contents/Resources/node tests/run-p1.mjs
/Applications/ChatGPT.app/Contents/Resources/node tests/run-p2.mjs
python3 -B tests/check-files.py
```

- 引擎回归 **49/49**；JavaScript 语法 **11/11**；P1 回归 **49/49**；P2 专项 **16/16**；静态检查 **4/4**。无失败，无跳过的专项检查，`stoppedOnFirstFailure: false`。
- 样例 1：真实事件处理提交 `HR01-b` 错误答案后，自释输入位于六类标签之前；此时先不展示答案解释。保存或跳过后显示反馈。多选、空保存、完全跳过均通过。
- 样例 2：保存自释与四个标签后，记录 ID、时间、客观反馈和作答次数不变；JSON 含 `attribution.selfNote/tags`，Markdown 显示原文与标签。刷新适配器读取、HTML/Markdown 转义和模拟写入失败后的导出/重试均通过。
- 样例 3：完整执行 6 题诊断，其中牌型错、位置题只有策略差异。结果仅将牌型映射到 `handRanking`，推荐规则与牌型并跳至 `HR01-b`；批次、逐题错误、结束状态和推荐可从历史及两种导出追溯。位置/赔率/流程映射、全对建议、中途跳过及新批次隔离另有检查。
- 样例 4：先有 4 道不同规则题、2 道客观通过，第 5 道答对后恰为 **3/5 = 60%**。真实提交保存阶段快照，练习与统计均出现「可进入下一方向：位置意识」；继续本方向和进入下一方向均可操作。4 题不足、反复刷同题、最新错答回落和仅覆盖达标路径也通过。
- 保护文件、原题对象和项目文件范围校验通过；本次仅改动上表所列 Poker-Lab 文件。没有修改其他 Agent 配置、端口、安全头，也没有引入 Solver、多人、云或真钱功能。

### 未决项与验证边界

无已知 P2 功能阻塞或失败回归。按本次约束未启动服务器；P2 验收使用真实产品函数配合 DOM/IndexedDB 内存适配器，**未执行真实浏览器布局、原生 IndexedDB 和下载落盘的端到端验收**，不能将离线通过视为这些浏览器检查已通过。原 `tests/browser.js` 保持保护文件原样，本轮没有执行它。未提交的决策/归因草稿不跨刷新恢复。P3/P4 不在本次范围。

## POKER-ITER-002 · P3 施工回执

**状态：五项修复已落地，离线自查通过；回归遇到旧文件保护基线冲突，已停止，P3 尚未验收闭环。** P1/P2 上述回执保留为历史记录。本次不进入 P4，未启动 HTTP 服务，未运行真实浏览器验收。

### 改动文件与关键行

| 文件 / 关键行 | 本次改动 |
| --- | --- |
| `js/app.js:43`、`:46`、`:49`、`:50` | 牌桌、公共牌、六个座位及手牌容器补 `role="group"`，保留原有可读名称；卡牌继续使用 `role="img"`。 |
| `js/app.js:157`、`:162` | 回顾卡片的题目快照标题、每条回顾原因，以及历史记录的题目快照标题统一经过 `escape`。只改变输出，不改写记录内容。 |
| `js/app.js:411` | 在捕获阶段监听非冒泡的 `close` 事件，限定 `#help-dialog` 后显式调用 `#help-button.focus()`，统一处理关闭按钮、Escape 和程序关闭。 |
| `styles.css:8` | 增加 `max-width:340px` 断点覆盖 320px：左右侧座位中心分别距桌边 50px，77px 座位各留 11.5px 边距；练习网格改为 `minmax(0,1fr)`，允许轨道随窄视口收缩。375px 不匹配新断点。 |
| `tests/browser.js:101`、`:105`、`:114`、`:117` | 测试临时包装 `URL.createObjectURL`，按实际 URL 保存 Blob；截获下载链接后用 `Blob.text()` 读取 JSON / Markdown，JSON 再解析。移除 Blob URL 的 fetch；finally 恢复两处包装并释放测试 URL。 |
| `tests/browser.js:24`、`:30`、`:73`、`:169` | 让旧练习用例经过 P2 的跳过入门诊断和揭示反馈步骤，更新旧反馈文案断言；清理专用测试库的入门偏好。否则旧流程无法到达导出检查。 |
| `tests/browser.js:49`、`:56`、`:140` | 补充分组角色/名称、卡牌角色和帮助关闭回焦断言；保留原有 375/320px 四视图溢出及全部座位边界断言。 |
| `RECEIPT.md:172` | 新增本 P3 回执，记录实际通过、失败及未运行项目。 |

本次最终仅上述 **4 个文件**发生内容变化。与施工前内存 SHA-256 快照核对，`js/questions.js`、`js/engine.js`、`js/storage.js`、`js/reports.js`、`server.py` 及其他项目文件保持字节一致；没有新增或删除文件。产品的 `<a download>` 下载流程、端口与 CSP（包括 `connect-src 'self'`）均未修改，没有引入 Solver，也没有操作正式浏览器数据库或覆盖训练历史。未修改 Poker-Lab 之外的文件。

### P3 离线自查

使用现有 Node v24.22.3，通过标准输入执行检查代码；未安装依赖、未生成新测试文件。5 项均通过，退出码 0：

1. **分组名称**：调用全部 42 题的真实 `renderTable`，每题均输出 9 个有可读名称的 group（牌桌、公共牌、6 座位、手牌）；所有已发卡牌保留 img 角色。
2. **转义**：向内存合成记录的快照标题及回顾原因放入含 img/script 标签、双引号、单引号和 & 的文本，调用真实 `renderReview/renderHistory`；目标位置均输出转义文本，无原始标签，记录序列化前后一致。
3. **回焦**：执行实际注册的捕获阶段 close 回调，确认帮助关闭时聚焦触发按钮，其他 dialog 不触发该回焦。这里只验证处理函数，未模拟真实浏览器的 Escape 默认行为。
4. **导出内容**：提取修改后的浏览器导出用例回调，配合未改动的 `downloadReport` 和 Node 原生 Blob / Object URL 执行。禁止 fetch 的适配器下，仍成功读取 3 条合成记录的 JSON 和含教练提示的 Markdown；成功及模拟中断两条路径均恢复包装、释放 URL，没有下载落盘。
5. **320px 几何**：按实际 CSS 声明计算 303 / 305 / 318 / 320px 可用视口（覆盖滚动条和 iframe 边框扣减情况），侧边座位距牌桌边缘均为 11.5px，英雄座位也在桌内；新规则不作用于 375px。**这是静态几何核对，未测量真实浏览器的 scrollWidth / getBoundingClientRect，不能据此宣称四视图无横向溢出已经验收通过。**

### 指定回归结果与停止点

以下命令由 Python 子进程按原参数、按序调用；包装仅保留测试前证据文件，并在遇到非零退出码时停止，不修改测试脚本、断言或基线：

```bash
/Applications/ChatGPT.app/Contents/Resources/node tests/run-engine.mjs
/Applications/ChatGPT.app/Contents/Resources/node tests/run-p1.mjs
```

| 检查 | 本次实际结果 |
| --- | --- |
| 引擎 / 题库 / 报告回归 | **49/49 通过**，退出码 0。 |
| JavaScript 语法 | **11/11 通过**，含修改后的 app.js、browser.js。 |
| P1 回归 | **执行 2 项：1 通过、1 失败**，退出码 1，`stoppedOnFirstFailure: true`；后续 47 项未执行。 |
| `/Applications/ChatGPT.app/Contents/Resources/node tests/run-p2.mjs` | **未运行**：遵守“遇回归失败时停止”。 |
| 真实浏览器验收 | **未运行**：由发起方在已有服务上复核。 |

本次结果时间：引擎 `2026-11-28T00:47:46.656Z`，P1 `2026-11-28T00:47:46.744Z`。

P1 原始失败输出：

```text
PASS 旧 18 题完整对象、ID、family、pairId 逐一保持不变
FAIL 引擎、IndexedDB、服务端口与安全头等 7 个保护文件字节不变: tests/browser.js 被修改
{"tests":2,"passed":1,"failed":1}
```

原因已定位到 `tests/run-p1.mjs:82` 附近的保护文件断言：`tests/evidence/p1-baseline.json` 锁定旧版 browser.js，而 P3 明确要求修改此文件。旧 SHA-256 为 `dc340e0ba38dd36b3acaaf2fa8aabe61069084024b67ab2509bba5ae2818765a`，本次为 `bf4133d2cff358af8a4894365a467ae55fed2955ba9377542cb0718ddf06c642`。`tests/run-p2.mjs:156` 的保护文件检查也引用同一旧版哈希；这是源码核对结果，不是 P2 执行结果。

为遵守文件范围约束，脚本自动生成的证据文件已在运行后恢复为本次执行前的字节内容；它们仍代表上一次验收，**本次运行结果以本节记录为准**。没有改写旧基线、绕过断言或把未执行项目记为通过。

### 未决项

- **回归未闭环**：需要发起方确定 P3 对 browser.js 的保护基线处理方式后，才能重新执行完整 P1 / P2；本轮没有修改这两份脚本或基线。
- **浏览器待复核**：在现有服务上确认可访问性树中的分组名称、关闭按钮与 Escape 回焦、320px 各视图无横向溢出和全部座位边界、375px 保持原布局，以及 CSP 下 JSON / Markdown Blob 内容可读。
- 已按首次回归失败停止后续施工与测试；仅补齐本回执和变更范围核对。**P3 不标记为完成验收，不进入 P4。**

### 浏览器测试适配（P3 后，2026-11-28）

**状态：测试适配与 P1 基线修复完成，离线检查通过；真实浏览器复测由发起方执行。** 本次只修改 `tests/browser.js`、`tests/evidence/p1-baseline.json` 和本回执，未修改 `tests/run-p1.mjs`。上文 P3 的失败现场保留为历史记录。

**浏览器通过数：发起方提供的修改前实测为 58/62；修改后的最终通过数尚未取得。** 测试仍为 62 项（49 项引擎检查 + 13 项浏览器检查），没有删除或跳过用例。本轮未启动 HTTP 服务器、未打开浏览器测试页，不能把下列离线通过数记为 `tests/browser.html` 的 62/62。

#### 四项失败的根因判定与修复

源码核对发现，P3 版本已经在首次 `reloadFrame()` 中跳过诊断，也在 `submit()` 中揭示归因后的反馈；问题并非完全没有适配 P2。另一个刷新用例仍直接执行 `location.reload()`，等待 120ms 后仅检查 `dataset.ready`。旧文档在导航提交前仍保留 `ready=true`，因此该用例可以在旧页面上通过，后续用例却撞上新页面解析或 boot。确定性离线模拟执行原等待代码，复现了它在 120ms 返回，而新文档直到 200ms 才替换、360ms 才完成启动的情况。

| 失败项 | 根因判定 | 本次修复与保留的校验 |
| --- | --- | --- |
| 找不到历史 JSON 导出按钮 | **刷新等待竞态，不是选择器改名，也不是诊断直接遮挡历史按钮。** `exportButtons()` 仍生成 `data-export="json"/"md"`，`renderHistory()` 在 boot 时生成按钮；离线执行真实 boot 确认诊断页存在时历史按钮也存在。导航尚未执行模块时，静态历史容器则为空。 | 首次加载与刷新共用 `reloadFrame({ refresh })`，要求 Document 身份已更换、测试库名称精确匹配、boot 就绪，再确认历史视图可见且导航选中。真实按钮的 Blob 用 iframe 内的 `FileReader` 读取；保留下载数量、扩展名、URL→Blob、JSON 解析、3 条记录及教练提示断言，新增完整记录对比与 Markdown 内容对比。两次独立导出的时间戳分别校验，不要求毫秒相同。 |
| 找不到 `data-topic=position` | **刷新/诊断状态前置条件不完整，选择器未改名。** 正常 `renderPractice()` 仍生成该按钮，诊断分支会替换练习内容；旧刷新路径没有等待新文档，也没有再次处理可能出现的诊断。 | `enterPractice()` 显式进入练习视图，经真实跳过按钮退出诊断并等待筛选器。位置用例明确选择 `position/base/PO01-b`，保留 3 个选项、理由草稿及动作合法状态断言，增加选项草稿保留检查。 |
| 找不到 `#mode-select` | **同一刷新/诊断竞态，加上对上一用例已选 odds 方向的隐式依赖。** 正常练习中的 ID 仍为 `mode-select`。 | 独立进入练习并明确选择 `odds/variant/OD03-v`，断言方向、题型与当前题目。提交限定 `#decision-form`，等待归因入口并跳过后检查反馈；保留客观通过、不确定判断与 1 条回顾，新增第 4 条真实记录的跟注行动、数学检查及策略不确定状态核对。 |
| 写入失败场景的匿名断言失败 | **前序漏提交导致固定总数断言级联失败。** 信息不足题失败后只有前 3 条记录，PF02-b 即使成功重试也只有 4 条，原末尾 `length === 5` 必然失败。原用例标题声称“可导出”，但未真正点击导出。当前产品的“未持久化”和“已保存至”文案仍符合原断言。 | 保留重试后总数必须为 5，新增明确的初始 4 条断言；只拦截当前测试库的一次写事务，核对注入错误、失败提示、数据库内容未变。实际点击错误提示中的 JSON 与历史 Markdown 导出，核对第 5 条内存记录、ID、行动、理由、反馈及数据模式；重试后验证同 ID 仅新增 1 条、原有记录不变、保存提示恢复，并刷新重开验证 5 条记录。 |

以上是源码与离线可复现路径支持的判定；发起方没有提供原失败堆栈，本轮未重演原浏览器现场。真实应用与存储函数在内存适配器下正确保留、导出并重试失败作答，未发现要求修改产品逻辑的缺陷；浏览器端仍需复测确认。没有通过改期望总数、吞掉异常或预填诊断偏好来规避失败。

#### P1 基线处理与保护范围

- 核对确认，原 P1 的 7 个保护文件中，仅 `tests/browser.js` 与旧哈希不符；其余 6 项均一致。原 18 题完整对象哈希保持原样。
- 保留 `tests/browser.js` 在保护清单中，仅将其哈希更新为本次审阅后的内容，并在 baseline 的 `scope` 写明授权重建原因。没有删除任何产品保护项，没有修改 P1 的断言或首次失败停止机制。
- 原 V0.1 哈希：`dc340e0ba38dd36b3acaaf2fa8aabe61069084024b67ab2509bba5ae2818765a`；本次施工前 P3 哈希：`bf4133d2cff358af8a4894365a467ae55fed2955ba9377542cb0718ddf06c642`；适配后哈希：`bade1dfacc787cd63065bf8c9bc56e8789710041f9363b0828bf2db9932d9055`。
- 全目录施工前后 SHA-256 核对：仅本节开头列出的 3 个文件变化，没有新增或删除文件。`js/app.js`、`js/questions.js`、`js/engine.js`、`js/storage.js`、`js/reports.js`、`js/learning.js`、`styles.css`、`server.py` 等产品文件全部保持字节一致；题库、引擎、存储及服务器也继续匹配 P2 前的产品哈希。

#### 本次实际验证

| 检查 | 结果与边界 |
| --- | --- |
| `tests/run-engine.mjs` | **49/49**；JavaScript 语法 **11/11**；通过。 |
| `tests/run-p1.mjs` | **49/49**；`stoppedOnFirstFailure: false`；通过，原保护基线冲突已消除。 |
| `tests/check-files.py` | **4/4**；仅静态检查与直接调用服务处理器，未监听端口。 |
| 新 helper 离线检查 | **4/4**：旧等待竞态复现与新等待修复；新文档未就绪/库名不符仍失败；实际 `downloadReport` Blob 内容读取；读取错误、中断及第二按钮缺失时恢复包装并释放 URL。导航与 FileReader 使用适配器，不是真实浏览器。 |
| 真实应用函数离线检查 | **5/5**：诊断与历史导出并存/跳过无作答；方向、题型、草稿与动作状态；信息不足第 4 条作答；失败写入、导出、同 ID 重试和重开；故意省略前序作答时重试后仅 4 条的级联复现。使用 P2 已有内存 DOM/IndexedDB 适配器。 |
| `tests/browser.html` | **未运行；共 62 项，最终通过数待发起方复测。** 最后已知实测为修改前的 58/62。 |

以上离线检查均使用本机现有 Node v24.22.3 / Python，通过标准输入运行，无依赖安装、无新增测试文件。引擎与 P1 最终成功运行时间分别为 `2026-11-28T01:03:35.026Z`、`2026-11-28T01:03:35.462Z`；静态检查为 `2026-11-28T01:04:49.291901+00:00`，最终退出码均为 0。首次证据收集包装曾因将普通路径作为 URL 解析而报错；修正包装后完整重跑得到上表结果，未改测试断言。

为遵守只改指定文件的约束，Node 运行时只把 runner 的证据写入函数接到内存收集器；Python 同样拦截唯一的证据写入。测试断言、产品模块、P1 基线读取和失败退出机制照常执行；**既有 `*-results.json` 等证据文件未写入或覆盖，本次结果以本节和执行输出为准。**

剩余范围说明：`tests/run-p2.mjs:156` 另行读取 `tests/evidence/p2-baseline.json` 中的旧 browser.js 哈希，不使用本次更新的 P1 基线；源码核对确认它仍会因合法测试改动报保护冲突。这两个文件不在本次允许修改范围内，保持原样，**未运行或宣称完整 P2 验收通过**。本次没有进入 P4，也没有修改 Poker-Lab 之外的文件。

## POKER-ITER-003 · R1 首次尝试（历史停止回执）

> 以下保留上次未实施时的现场记录。旧演示 A 牌面/胜率、基线阻塞和待澄清项均为历史状态；当前任务书与本轮实施结论以文末「R1 规则入门（2026-11-28 实施）」为准。

**状态：施工前回归失败，已按任务书停止；R1 尚未实施，不能验收为完成。** 本次完整阅读 `Poker-Lab-handoff/R1-规则入门/TASK.md`，并阅读题库、引擎、学习逻辑、应用、存储、HTML、样式及现有测试。发现上轮回执所记的 P2 基线冲突仍未解决，因此在修改产品前先执行回归；P2 第一项实际失败后停止施工和后续测试。

### 实际改动与关键行

| 文件 / 关键行 | 本次改动 |
| --- | --- |
| `RECEIPT.md:281` | 新增本 R1 停止回执，记录既存回归阻塞、未实施范围与任务书待澄清内容。 |
| `tests/evidence/engine-results.json` | 指定引擎 runner 重新生成的实际通过证据。 |
| `tests/evidence/p1-results.json` | 指定 P1 runner 重新生成的实际通过证据。 |
| `tests/evidence/p2-results.json` | 指定 P2 runner 重新生成的失败证据；执行 1 项、失败 1 项，首次失败即停止。 |

没有新增产品文件，没有新增 `tests/run-r1.mjs`。编辑前后全目录 SHA-256 核对仅上述四个文件变化；没有删除文件。`index.html`、`styles.css`、全部现有 `js/*.js`、`server.py`、测试脚本及 P1/P2 基线均保持原字节。当前目录无 Git 元数据，未初始化仓库。

### 五节落地情况与数据隔离

| 要求 | 本次状态 |
| --- | --- |
| 独立 `#rules` 视图、侧边栏入口、章节导航与无障碍 | 未实施。 |
| 第 1 节：六座位、盲注、翻前/翻后逐步高亮 | 未实施。 |
| 第 2 节：四轮下注、公共牌 0/3/4/5 | 未实施。 |
| 第 3 节：五个行动，直接复用引擎合法性 | 未实施；已确认 `availableActions` / `validateAction` / `ACTION_NAMES` 为现有接入点。 |
| 第 4 节：十种牌型、示例、7 选 5 | 未实施。 |
| 第 5 节：边界、起手牌阶梯、三组演示、人数影响与口径 | 未实施；没有编造、估算或改写任何核定胜率。 |
| 小测、独立 localStorage 进度、练习跳转 | 未实施；没有新增任何小测写入路径。 |

**胜率逐字一致性：尚无产品展示或 R1 测试可核验，不能宣称通过。** 待实现时必须保留的核定文本为：A `82.6% → 8.3% → 4.4% → 0.0%`；B `78.1% → 38.5% → 56.8% → 100%`；C `45.9%`；人数影响 `85.0% / 73.5% / 63.7% / 49.3%`。业务方核定值未被更改。

**小测未污染 attempts 的证据与限制：** 本次没有实现或执行小测，没有启动浏览器、打开真实 IndexedDB 或操作浏览器 localStorage。题库、`engine.js`、`storage.js`、`learning.js`、`reports.js` 与 `app.js` 均保持原字节；P2 在保护哈希检查阶段即停止，尚未进入其内存数据库适配器测试。因此本次没有小测写入，也没有更改训练统计或报告逻辑；但“小测完成前后 attempts、统计与导出不变”的功能验收尚未实现，不能以无改动代替该验收。

### 回归结果与停止点

以下命令按序实际执行，未改参数、未拦截证据写入、未放宽断言：

| 命令 | 实际结果 |
| --- | --- |
| `/Applications/ChatGPT.app/Contents/Resources/node tests/run-engine.mjs` | **49/49 通过**，JS 语法 **11/11 通过**，退出码 0；`2026-11-28T01:52:40.872Z`。 |
| `/Applications/ChatGPT.app/Contents/Resources/node tests/run-p1.mjs` | **49/49 通过**，退出码 0；`2026-11-28T01:52:55.194Z`。 |
| `/Applications/ChatGPT.app/Contents/Resources/node tests/run-p2.mjs` | **首项失败，0 通过 / 1 失败**，其余 15 项未运行，退出码 1；`2026-11-28T01:53:01.560Z`。 |
| `/Applications/ChatGPT.app/Contents/Resources/node tests/run-r1.mjs` | 未新增、未运行：R1 实施前已触发停止条件。 |
| `python3 -B tests/check-files.py` | 本次未运行：P2 失败后停止后续测试；既有 `file-results.json` 不代表本次验证。 |
| 浏览器与 320px / 375px 验收 | 未运行，按任务书由发起方执行；未启动 HTTP 服务器。 |

失败原文：

```text
FAIL 题库、引擎、存储、服务器和原有保护文件保持 P2 前字节一致: Error: tests/browser.js
    at tests/run-p2.mjs:158:29
{"tests":1,"passed":0,"failed":1}
```

`tests/run-p2.mjs:156–158` 校验 `tests/evidence/p2-baseline.json` 的旧哈希；当前 `tests/browser.js` 已在上轮获得修改，P1 基线已同步，P2 基线尚未同步：

| 项目 | SHA-256 |
| --- | --- |
| P2 期望旧值 | `dc340e0ba38dd36b3acaaf2fa8aabe61069084024b67ab2509bba5ae2818765a` |
| 当前 browser.js 实际值 | `bade1dfacc787cd63065bf8c9bc56e8789710041f9363b0828bf2db9932d9055` |
| 当前 P1 基线期望值 | `bade1dfacc787cd63065bf8c9bc56e8789710041f9363b0828bf2db9932d9055` |

### 未决项

1. **阻塞：P2 保护基线冲突。** 这是本次产品修改前实际复现的既存失败。须先由发起方明确该合法浏览器测试改动的 P2 基线处理方式，再恢复 R1；本轮遵守“遇回归失败，停止并如实汇报”，没有更新基线、删掉保护项或回滚 browser.js。
2. **任务书演示 A 含重复 K♠。** 对手手牌 `K♠K♥` 与翻牌 `K♠7♦2♣` 共用同一张 K♠。本轮未改牌面或胜率，也未重新计算；交由业务方核对。
3. **起手牌排序表述有冲突。** 原文要求强弱降序，但将 `AKo 65.4` 列在 `AQs 66.2` 前。数字必须原样保留；展示顺序待后续明确，当前未实施。
4. **来源口径待业务方确认。** 原文同时使用“精确枚举”“人数影响为 15 万次蒙特卡洛”“不是估算”。本轮仅记录措辞矛盾，未自行改写文案或核定数字。
5. R1 五节、独立小测持久化、专项离线测试及完整回归仍待实施。未进入 P4，未改题库内容、引擎判定、存储 schema、服务器或 Poker-Lab 以外文件。

## POKER-ITER-003 · R1 规则入门（2026-11-28 实施）

**状态：五节教学与独立小测已实施，指定离线检查全部通过；真实浏览器验收由发起方执行。** 本轮先完成上方 P2 基线重设并获得 16/16，再完整读取磁盘上的修订版 `../Poker-Lab-handoff/R1-规则入门/TASK.md`。任务书 SHA-256 为 `2131ac1e141160e3ddf9c12876c73ba10e0be84357215194a28fc0552ce3781c`；专项测试运行时重新读取同一文件，确认任务书未发生并发变化。未沿用历史演示 A 的重复 K♠ 或旧胜率。

### 新增／改动文件与关键行

| 文件 / 关键行 | 本轮内容 |
| --- | --- |
| `tests/evidence/p2-baseline.json:2`、`:17` | 第 0 步仅重设 browser.js 哈希与追加 scope 原因，其余哈希保持原值。 |
| `index.html:19`、`:32` | 练习室之前新增「规则入门」主导航，新增独立视图容器。 |
| `js/app.js:6`、`:14`、`:43`、`:183` | 接入 `#rules` 路由、首次挂载教学视图；向教学视图传入原 `card` / `renderTable`。牌桌只增加可选的当前行动座位参数和 aria 标注，练习侧调用方式不变。 |
| `js/rules.js:5`、`:19`、`:36`、`:44`（新增） | 五节目录、四街数据、位置顺序、四个现有局面，以及直接调用引擎的行动检查。 |
| `js/rules.js:48`、`:61`、`:68`、`:79`、`:95`（新增） | 十档牌型、固定七选五示例、边界与起手牌阶梯、三组核定演示、人数影响和数据口径原文。 |
| `js/rules.js:100`、`:125`、`:137`（新增） | 12 道规则小测、判分、独立 localStorage 进度及存储不可用降级；不导入训练存储模块。 |
| `js/rules-view.js:7`、`:17`、`:30`、`:47`、`:58`、`:69`（新增） | 五节真实渲染与交互；卡牌/牌桌复用；五行动均可点击，非法原因使用引擎返回；胜率条和数字同步。 |
| `js/rules-view.js:86`、`:94`、`:106`、`:144`（新增） | 小测、章节导航、键盘焦点恢复、逐节跳转和提交处理；每节可进入对应练习方向。 |
| `styles.css:12` | 规则页样式、座位/最强五张高亮、换行与可收缩网格；移动端主导航调整为五列，320px / 375px 内容尺寸约束。 |
| `tests/run-r1.mjs:169`、`:217`、`:254`、`:268`、`:280`、`:304`、`:327`、`:386`（新增） | 15 项离线验收：保护哈希、真实应用导航/事件、引擎一致性、独立七选五穷举、直接读取任务书逐字比对、牌面唯一性、零训练写入与窄屏静态几何。 |
| `tests/evidence/r1-baseline.json`、`r1-results.json`、`r1-files.json`（新增） | 第 0 步通过后的施工前文件快照、R1 实际测试结果、最终文件范围与保护核对。 |
| `tests/evidence/engine-results.json`、`p1-results.json`、`p2-results.json`、`file-results.json` | 指定 runner 重新生成的本轮通过证据。 |
| `tests/evidence/p2-sample-report.json`、`p2-sample-report.md` | 原 P2 runner 正常生成的合成样例报告，不是用户记录；没有拦截证据写入。 |
| `RECEIPT.md` | P2 原因补记、历史 R1 状态注明及本节实施回执。 |

完整变更清单见 `tests/evidence/r1-files.json`。42 题内容、`engine.js`、`storage.js`、`server.py`、`learning.js`、`reports.js`、browser.js 及原测试脚本保持施工前字节；没有删除文件或改动 P1 基线。P2 baseline 的产品文件旧哈希也没有随 R1 产品接入而改写。

### 五节落地情况

| 节 | 已实现内容 |
| --- | --- |
| 1 · 牌桌与位置 | 六座位与 0.5/1 BB 盲注讲解；复用六人桌，逐步高亮 UTG→HJ→CO→BTN→SB→BB；翻后切换 SB→BB→UTG→HJ→CO→BTN；可模拟 SB 已弃牌并从 BB 起；2 道小测。 |
| 2 · 四轮下注 | 翻牌前/翻牌/转牌/河牌逐街推进，公共牌 0/3/4/5，当前轮次与张数同步，有重置；2 道小测。 |
| 3 · 五个行动 | 无人下注、面对下注、大盲无人加注、大盲面对加注四个局面；五按钮均可尝试，显示合法/不合法与原因；金额可测试最低额、上限、0.5 BB 单位；直接调用 `availableActions` / `validateAction`，没有另写合法性判断；3 道小测。 |
| 4 · 十种牌型 | 十档降序可点选，每档五张示例牌；七选五展示 A♥A♦ + A♣A♠K♥7♦2♠，高亮四张 A 与 K；测试独立穷举 21 个子集确认唯一最优；3 道小测。 |
| 5 · 概率与胜率 | 三个边界原文、MEEPLE LAB 169 表中任务书核定的 10 项阶梯、A/B 逐街与 C 翻前演示、人数切换、每街解读及来源口径；2 道小测。 |

章节和演示使用原生 button，选中态使用 `aria-current` / `aria-pressed`；牌桌、手牌与公共牌复用有名称的 group，数字/合法性/小测反馈提供 live status；章节切换聚焦标题，小测提交聚焦结果。小测全对标记完成，错误可重答，上一节/下一节与五节导航均可使用。前四节标注「规则事实」，第五节标注「教学参考 · 核定数据演示」，合法性不作为策略推荐。

### 第 5 节逐字核对

所有核定胜率以字符串保留，显示数字不经四舍五入。专项测试直接读取当前 TASK.md 的表格行，逐项比较数据并执行各街点击，核对当前牌面、数字与胜率条。

| 数据 | 产品原样使用的值 |
| --- | --- |
| A：A♠A♥ vs K♠K♥；无 → K♦7♣2♥ → +4♥ → +9♣ | **82.6% → 8.6% → 4.5% → 0.0%** |
| B：A♠A♥ vs 7♠6♠；无 → 7♥8♠9♠ → +2♦ → +3♥ | **78.1% → 38.5% → 56.8% → 100%** |
| C：A♠K♠ vs Q♠Q♥；仅翻牌前 | **45.9%** |
| AA 对 1 / 2 / 3 / 5 家 | **85.0% / 73.5% / 63.7% / 49.3%** |
| 起手牌阶梯（单位 %） | AA 85.2、KK 82.4、QQ 79.8、JJ 77.5、TT 75.0、99 72.1、88 69.2、AKs 66.9、AQs 66.2、AKo 65.4。 |

AQs 66.2 按任务书「降序」要求排在 AKo 65.4 前，未改变数字。169 表仅展示任务书核定的 10 项节选，页面明示节选范围，没有补造其余起手牌胜率。三组演示全用牌分别为 9/9/4 张，每组及其每一街均通过实体牌唯一性检查。C 没有核定翻后数据，页面明确「仅提供翻牌前数据」，下一张按钮禁用。

三个边界、阶梯限定句以及包括「1,712,304」「15 万次蒙特卡洛」「不是估算，也不是 Solver」在内的口径说明按任务书保留并在页面可见。未新增概率计算器、未计算或推断额外胜率。历史回执中的旧 A 数字与重复牌问题已由本轮修订数据替代。

### 小测不污染 attempts 的证据

- 产品持久化仅调用独立键 `poker-lab-v1:rules-progress` 的 localStorage get/set；隔离测试环境使用自身 databaseName 前缀。记录章节答案、对错与完成状态，不导入 `storage.js`，不调用 `saveAttempt`，不改变 schema。
- `tests/run-r1.mjs:327` 执行真实 app boot、规则页监听器、radio change 和表单 submit，使用原 P2 异步内存事务适配器与真实存储函数。先保存 **1 条合成旧训练记录**，然后测试缺答、错答、纠正和全部 12 道小测。
- 小测期间 **readwrite 事务数 = 0、数据库打开次数不增加**。前后 attempts 全量序列化、schema 和应用内记录逐字不变；`summarize` 输出完全一致；JSON 报告全内容与 Markdown 完全一致，仅将两次自然不同的 `exportedAt` 规范到同一固定值后比较。
- 学习完成时内存偏好只出现独立 rules-progress 键；五节完成状态为真。重新创建应用后，五节进度与答案恢复，原训练记录仍只有原来的 1 条，没有额外写入。
- 缺答不会落盘；localStorage 不可用、配额错误或 JSON 损坏不会阻塞教学，界面提示仅本页暂存。重新加载时按已知小测选项重新判分，忽略伪造完成状态。
- 上述为离线内存适配器证据；未打开或修改用户的正式浏览器 IndexedDB / localStorage。

### 指定回归结果

下列命令按表中顺序实际执行，退出码全部为 **0**；没有修改原测试脚本、删断言、改成功计数或拦截证据写入。

| 命令 | 结果 | 证据时间（UTC） |
| --- | --- | --- |
| `/Applications/ChatGPT.app/Contents/Resources/node tests/run-engine.mjs` | **49/49**；JS 语法 **14/14** | 2026-11-28T02:13:21.292Z |
| `/Applications/ChatGPT.app/Contents/Resources/node tests/run-p1.mjs` | **49/49** | 2026-11-28T02:13:28.822Z |
| `/Applications/ChatGPT.app/Contents/Resources/node tests/run-p2.mjs` | **16/16** | 2026-11-28T02:13:39.757Z |
| `/Applications/ChatGPT.app/Contents/Resources/node tests/run-r1.mjs` | **15/15** | 2026-11-28T02:13:49.625Z |
| `python3 -B tests/check-files.py` | **4/4** | 2026-11-28T02:13:57.525017+00:00 |

R1 的行动用例包含四局面 × 五行动 × 十二种金额边界，以及对全部 42 道现有题的行动一致性检查；并验证学习后跳转各方向不会新增训练记录。专项结果见 `tests/evidence/r1-results.json`，所有项目均通过，`stoppedOnFirstFailure: false`。

### 未决项与验证边界

1. **浏览器验收待发起方执行**：在现有服务访问 `#rules`，复核五节实际点击、键盘焦点/读屏反馈、刷新恢复，以及 320px / 375px 的 `scrollWidth` 与座位边界。本轮没有启动 HTTP 服务器，也没有运行浏览器测试页。
2. 窄屏已实现可收缩导航、控件换行和卡牌尺寸约束；离线测试核对 303/305/318/320/375px 的牌桌/五张牌/导航静态几何。**这不等同于真实浏览器布局验收通过。**
3. 无未解决的离线测试失败、权限不足或并发冲突。未改题库、引擎判定、存储 schema、服务器；未进入 P4，未安装依赖，未修改 Poker-Lab 之外的文件。目录仍无 Git 元数据，使用 SHA-256 快照核对范围，未初始化仓库。

## POKER-ITER-004 · H1 德州单挑 + 判断依据标签（2026-12-05 实施）

**状态：四项交付全部完成，等业务方复核。**

- 任务书：`Poker-Lab-handoff/H1-德州单挑/TASK.md`（规格未改一字）。
- **施工方变更**：原定 Codex CLI，因额度/网络不可达（`codex exec` 报模型刷新超时与 MCP 传输中断），本轮由 Game Theory Coach 直接实施。流程未变：先写测试向量 → 再写实现 → 业务方浏览器逐项点验。
- 范围：H1-1 单挑对局、H1-2 蒙特卡洛胜率 AI、H1-3 判断依据五标签、H1-4 两处内容修正。
- 未做：P4（反馈证据引用）、公网发布（业务方专属动作）、169 起手牌全表。

### 实际改动

| 文件 | 性质 | 改动 |
| --- | --- | --- |
| [js/cards.js](./js/cards.js) | 新增 | 52 张牌模型、牌面标签、可复现 mulberry32 伪随机。 |
| [js/evaluator.js](./js/evaluator.js) | 新增 | 5 张朴素求值（参考实现）+ 7 张位掩码快速求值；`bestFive` 供界面高亮。 |
| [js/equity.js](./js/equity.js) | 新增 | 范围展开（`22+`/`AJs+`/`K9o+` 等写法）、蒙特卡洛、河牌精确枚举、全牌面精确枚举（测试用）。 |
| [js/ai.js](./js/ai.js) | 新增 | §4.1 开池/防守/3bet 子范围与 §4.2 全部翻后阈值；整数百分比中文理由。 |
| [js/play-engine.js](./js/play-engine.js) | 新增 | 单挑状态机：盲注、四轮、最小加注、全下、街道收束、摊牌与弃牌结算。 |
| [js/play-session.js](./js/play-session.js) | 新增 | 会话控制：AI 回合、逐手记录、按钮位轮换、按需胜率。 |
| [js/play-view.js](./js/play-view.js) | 新增 | 「打一局」界面：手牌/公共牌/底池/行动区/理由开关/结算/导出。 |
| [js/storage.js](./js/storage.js) | 修改 | 数据库 v1 → v2，新增 `playHands` 存储；`attempts` 结构与旧记录不变。 |
| [js/engine.js](./js/engine.js) | 修改 | 新增 `REASON_TAGS`；`validateDecision`/`evaluate` 增加可选第三/四参数，默认行为与返回结构完全不变。 |
| [js/app.js](./js/app.js) | 修改 | 新增「打一局」视图挂载；第 3 步改「标签（至少 1 个）+ 可选补充说明」；反馈/记录/回顾统一走 `reasonHTML`。 |
| [js/reports.js](./js/reports.js) | 修改 | 导出增加「判断依据（标签）」；旧记录仍输出「判断理由（原文）」。 |
| [js/questions.js](./js/questions.js#L53) | 修改 | H1-4：PF02 补「每人起始 100 BB；座位数字是剩余筹码」；默认 assumption 未动，PF01 等旧题逐字不变。 |
| [js/rules.js](./js/rules.js)、[js/rules-view.js](./js/rules-view.js) | 修改 | 人数影响 1 家 85.0% → 85.2%，并在该组件下加口径说明。 |
| [index.html](./index.html) | 修改 | 导航加「打一局」；新增 `#play-view`；帮助文案补标签作答。 |
| [styles.css](./styles.css) | 修改 | 打一局与标签样式，含 1180 / 980 / 780 / 400 / 340 px 断点。 |
| [tests/run-h1.mjs](./tests/run-h1.mjs) | 新增 | 23 项 H1 测试（向量、范围、阈值分支、1000 手模拟、最小加注、全下、会话）。 |
| [tests/browser.js](./tests/browser.js) | 修改 | 提交助手补标签；新增 5 项端到端（打一局渲染与 AI 行动、打完整手并写库、标签拦截与提交、旧记录可读、320px 无横向滚动）。 |
| [tests/run-p2.mjs](./tests/run-p2.mjs) | 修改 | 内存 IndexedDB 模拟升级到 v2（attempts + playHands）；表单模拟补标签；新增 1 项标签测试。 |
| [tests/run-r1.mjs](./tests/run-r1.mjs) | 修改 | 第 5 节数字白名单按 H1-4 授权放行 `85.2%`、`0.3%`（附出处注释）。 |

### 测试结果（本机，2026-12-05）

| 套件 | 结果 |
| --- | --- |
| 引擎回归 `run-engine.mjs` | 49 / 49，JS 语法 22 / 22 |
| P1 `run-p1.mjs` | 49 / 49 |
| P2 `run-p2.mjs` | **17 / 17**（原 16 + 新增标签 1） |
| R1 `run-r1.mjs` | 15 / 15 |
| **H1 `run-h1.mjs`** | **23 / 23** |
| 静态 `check-files.py` | 4 / 4 |
| **浏览器端到端 `tests/browser.html`** | **67 / 67**（原 62 + 新增 5） |

7 条胜率向量全部在 ±0.05% 内（全部为精确枚举，非抽样）：

| 用例 | 期望 | 实测 |
| --- | --- | --- |
| A♠A♥ vs K♠K♥ 翻前 | 82.637% | 82.637%（1,712,304 种） |
| 同上，牌面 K♦7♣2♥ | 8.586% | 8.586%（990 种） |
| 同上，牌面 K♦7♣2♥4♥ | 4.545% | 4.545%（44 种） |
| A♠A♥ vs 7♠6♠ 翻前 | 78.083% | 78.083%（1,712,304 种） |
| 同上，牌面 7♥8♠9♠ | 38.535% | 38.535%（990 种） |
| 同上，牌面 7♥8♠9♠2♦ | 56.818% | 56.818%（44 种） |
| A♠K♠ vs Q♠Q♥ 翻前 | 45.883% | 45.883%（1,712,304 种） |

求值器交叉验证：快速位掩码版与朴素 21 组合版在 100,000 手随机 7 张牌上 **0 处差异**（同一批随机牌两套实现各算一次）。

对局模拟（1000 手，随机合法人类策略）：零非法行动、零死循环、每手筹码和恒为 200 BB、单步决策最长 57–104 ms（预算 300 ms）、一手最多 11 个行动。

AI 强度与耗时（另跑 1000 手，脚本人类对手，非真人数据）：

| 对手策略 | AI 净胜 | AI 决策数 | 摊牌占比 | p50 / p95 / p99 / max |
| --- | --- | --- | --- | --- |
| 只跟注/过牌 | +1,566.5 BB | 3,049 | 68.3% | 0.4 / 7.8 / 10.4 / 54.7 ms |
| 随机合法动作 | +1,191 BB | 1,609 | 6.6% | 0.0 / 10.0 / 18.4 / 51.6 ms |

### 口径、近似与自行裁决（请业务方确认）

1. **每手重置 100 BB**：任务书只写「每人起始 100 BB」，未写跨手筹码是否延续。实现为每手双方重置 100 BB，本场净胜负累计，避免深筹码全下时无参考。
2. **人类范围是近似**：AI 计算胜率时把你放在「开池范围 ∪ 防守范围」（494 + 614 组合去重）上，任务书未给人类范围的明确定义。
3. **翻前无平跟分支**：任务书开池规则只有「2.5 BB 或弃牌」，AI 不做平跟；你在小盲平跟时，AI 用防守范围前 10% 加注到 4 BB，否则过牌（任务书未覆盖此分支）。
4. **3bet 规则的解读**：任务书「若你（BB）在前面加注，AI 只做最上面 20% → 3bet 到 9 BB」与单挑行动顺序冲突（翻前按钮先行动）。实现为：AI 在大盲面对你的加注用前 10% 3bet 到 8 BB（§4.1 防守段原文），AI 在小盲面对你的再加注用前 20% 再加注到 9 BB。
5. **河牌不抽样**：河牌用精确枚举；翻前/翻牌/转牌各 3000 次抽样，结果按「手牌 + 公共牌」缓存，同局面只算一次。
6. **AI 理由是整数百分比**，取自该次决策实际使用的胜率；不读你的历史倾向，不是 GTO。

### 基线重设（诚实记录）

H1-4 与 H1-3 触达了被 P1 / P2 / R1 锁哈希的文件（`questions.js`、`engine.js`、`storage.js`、`reports.js`、`app.js`、`index.html`、`styles.css`、`tests/browser.js`、`tests/run-p2.mjs`）。本轮按任务书授权重设了这些条目：

- `tests/evidence/p1-baseline.json`：仅 PF02-b / PF02-v 的题目哈希、`js/engine.js`、`js/storage.js`、`tests/browser.js`。
- `tests/evidence/p2-baseline.json`：上述文件与 `js/reports.js`、`js/app.js`、`index.html`、`styles.css`、`tests/browser.js`。
- `tests/evidence/r1-baseline.json`：同上。

**副作用要说清楚**：这三份基线现在证明的是「自 2026-12-05 起未变」，不再能证明「自 P2 / R1 起字节未变」。另外重设时发现 P2 基线里若干条目（README、RECEIPT、evidence/*.json）在上一轮就已过期，实际断言列表并不包含它们，未影响判定。

### 遗留风险

- AI 强度只在脚本对手上测过，**没有真人对局数据**；它对会弃牌的真人可能偏强或偏弱，尚无证据。
- 单挑只做 2 人；多人桌、抽水、保险、记牌均未做。
- 打一局的记录写入新 `playHands` 存储，但「训练记录」页只展示题库作答，对局记录目前只能当场导出 JSON（未做历史对局列表）。
- 手机真机未验（只在浏览器里按 320 / 375 px 检查布局与横向滚动）。

## H1-FIX · 2026-12-06

施工依据：`Poker-Lab-handoff/H1-德州单挑/TASK-FIX.md`。只修改 `Poker-Lab/`，未发布公网、未修改 `site-publish/`，未修改 `engine.js`。以下修订覆盖上方 H1 回执中有关共享 PF02 假设、缓存键与旧模拟路径的描述。

### 逐项修改与回归

| 项目 | 文件与行为 | 回归证据 |
| --- | --- | --- |
| FIX-1 | `js/play-session.js`：尺寸过小提高到最小值、过大收紧到最大值；再校验，失败退化为跟注/过牌。返回理由与落盘理由统一，调整说明和实际执行金额同时显示。 | `run-h1.mjs` 固定 `review36`，正式会话 AI 开池 2.5 → 玩家加到 8 → AI 加到 **13.5**，核对返回/记录理由，继续打完整手。1000 手逐次校验 AI 尺寸与理由。 |
| FIX-2 | `js/questions.js`：删除共享 `pf2.assumption`，只给 PF02-b 加 TASK §2.1 原句。 | **两题均已核对，PF02-v 已恢复原文**（题池默认假设）；独立断言两题逐字内容，P1 题目哈希通过。其余题目不改。 |
| FIX-3 | `js/play-session.js` 增加 `createdAt = startedAt`；`js/storage.js` 从对象仓库直接 getAll，再以 createdAt / startedAt / finishedAt 排序，包含缺 createdAt 的旧记录。 | 会话回归核对时间字段；新增 `tests/h1-fix-browser.html` / `.js`，调用正式存储函数写入新旧两条记录、关闭连接、重新打开、校验条数/排序/全部字段。**真实浏览器测试未执行，见下方阻塞。** |
| FIX-4 | `js/app.js` 重入不 reset；`js/play-view.js` 页头新增「开始新的一场」，点击后明确提示；session getter 始终返回当前会话，清空输入状态。 | 正式 app 挂载函数、mountPlay、点击处理器运行于 DOM 适配器：重入保留对象/净胜负/21 手记录，导出 JSON 含全部 21 手，只有新场按钮重置；已保存记录保留。另有实际 app iframe 导航浏览器用例。 |
| FIX-5 | `js/ai.js` 缓存键纳入场次种子、手数、街、公共牌、底牌、对手范围内容身份及抽样次数；胜率 RNG 独立派生；`js/play-session.js` 每次决策按种子/手数/街/行动序号新建行动 RNG，玩家胜率估算也独立按街与公共牌派生。 | 同种子 12 手正式会话，冷缓存、热缓存、全新缓存三次的动作/金额/理由/胜率完全一致；更换各上下文项与范围不命中旧缓存。可选 equityCache 参数用于复用同一正式缓存做冷热回归。 |
| FIX-6 | `js/play-engine.js`：对手剩余为 0 时 bet/raise 均为 false。 | 公开 createHand/applyAction 构造 50/150 BB；短筹码全下后只能 call/fold，拒绝再加注，跟注后摊牌筹码总额 200。 |
| FIX-7 | `tests/run-h1.mjs`：1000 手通过 createSession().aiTurn()/heroAct()，删掉模拟专用 AI 与尺寸修正。 | 每次调用校验行动、无 fallback、尺寸区间、理由金额、行动数、筹码守恒与整次 AI 调用 ≤300ms；补 0.45/0.55/0.75/0.85 两侧及等号，河牌下注尺寸、无慢打、10% 诈唬边界与精确枚举不调用 RNG。 |
| FIX-8 | `js/play-view.js`：任何结束亮出 AI 底牌；AI 弃牌标注「对手弃牌，底牌仅复盘可见」，玩家弃牌则如实显示「你已弃牌，底牌仅复盘可见」。 | 正式视图事件测试覆盖双方弃牌后没有背面牌、对应说明出现。 |
| FIX-9 | `js/play-view.js`：禁用行动说明具体显示需跟注额、无需补筹码、对手已全下或没有更多筹码。 | 正式视图测试核对初始过牌禁用需补 0.5 BB 与无须跟注提示；浏览器测试入口同时检查真实 DOM 文案。 |

### 执行结果与复现

使用本机 Node **v24.22.2**（默认 PATH 的旧 Node 不支持 ES module；测试时将 `/Users/xiaoshicheng168/.local/share/fnm/node-versions/v24.22.2/installation/bin` 放在 PATH 首位）。在 `Poker-Lab/` 下执行：

- `node tests/run-engine.mjs`：49/49。
- `node tests/run-p1.mjs`：49/49。
- `node tests/run-p2.mjs`：17/17。
- `node tests/run-r1.mjs`：15/15。
- `node tests/run-h1.mjs`：29/29（含新增正式路径回归；最终详细结果见 `tests/evidence/h1-results.json`）。
- `python3 tests/check-files.py`：4/4。

浏览器复现入口：正常本地环境运行 `python3 server.py --port 8876`，访问 `http://127.0.0.1:8876/tests/h1-fix-browser.html`。页面输出三个用例的 JSON 结果，使用独立 `poker-lab-test-*` 数据库，不碰正式记录；还需业务方运行原 `tests/browser.html` 并做实际页面验收。

### 严格限定的基线更新

完整新旧哈希见 `tests/evidence/h1-fix-baseline-changes.json`。未批量重设：

1. `p1-baseline.json` 的 PF02-b：重算后保持原哈希（内容未变，仅从共享定义移到基础题）；PF02-v：更新为恢复默认 assumption 的哈希。
2. `p1-baseline.json` 的 `js/storage.js`：仅对应 FIX-3。
3. `p2-baseline.json` 的 `js/questions.js`、`js/storage.js`：仅对应 FIX-2/3。
4. `r1-baseline.json` 的 `js/questions.js`、`js/storage.js`，以及上述两份基线文件自身哈希：仅对应 FIX-2/3 及其基线依赖。

### 未执行项、阻塞与遗留风险

- **未达到「真实浏览器验证全部完成」状态。** 本环境启动本地服务被沙箱拒绝（`Operation not permitted`），独立 Chrome 启动退出 134；浏览器连接工具返回 `browser access host is unavailable`。未绕过限制，未把内存适配器当成真实 IndexedDB 验收。FIX-3 真实写入→重连→读取测试与浏览器导航测试已写好，但本轮未运行。
- 新增 DOM/下载适配器测试执行的是正式应用函数，不证明实际浏览器布局、下载交互或 IndexedDB 实现；320px、原浏览器测试与新入口仍需复核。上方旧 H1 的浏览器通过记录不能作为本轮通过证据。
- 保留原有 AI 固定范围、启发式策略与短筹码最小全下语义，不扩大至其他扑克规则改造。性能数字只代表本机 Node，不代表手机。
- 按任务书停在业务方复核阶段；不发布、不进入下一阶段。

## H1-FIX 业务方复核（2026-12-06，Game Theory Coach）

Codex 完工后由业务方逐项复验，不采信其自述。源码快照比对：改动仅 7 个产品文件 + `tests/run-h1.mjs`，未波及其他。

| 项 | 复验方式 | 结果 |
| --- | --- | --- |
| FIX-1 AI 非法尺寸 | 固定种子跑到 `minRaiseTo=13.5` 的局面 | AI 加注到 **13.5**，理由写明「受最小加注限制，改为 13.5 BB；实际加注到 13.5 BB」，不再出现 9 → 全下 100 |
| FIX-2 授权范围 | 对比 PF02-b / PF02-v / PF01-b 的 `assumption` | 只有 PF02-b 带新口径，变式已回到默认原文 |
| FIX-3 记录可读 | 打完一手后检查记录字段 | 有 `createdAt`（等于 `startedAt`），读取函数兼容无该字段的旧记录 |
| FIX-4 视图切换 | 打完一手 → 切练习室 → 回打一局 | 手数、净胜负、结算面板全部保留；「开始新的一场」按钮就位 |
| FIX-5 随机源 | 同 seed 重放两次 | 行动序列与理由完全一致；不同 seed 结果不同 |
| FIX-6 对手全下 | 50 / 150 BB 不等筹码 | 50 BB 全下后，另一方 `raise=false`、只能跟注 |
| FIX-8 弃牌亮牌 | 弃牌结算后看 AI 手牌 | 亮牌（牌背数量 0） |
| FIX-9 禁用原因 | 读禁用按钮文案 | 「过牌还需跟注 0.5 BB」，不再是“不可用” |

测试：引擎 49 / P1 49 / P2 17 / R1 15 / **H1 29** / 静态 4 / **浏览器 67 全绿**。浏览器套件里一处旧断言在 FIX-4 后失效（新一手可能立即因 AI 弃牌结束、没有“确认行动”按钮），已改为「出现行动面板或结算面板」并保留手数递增断言。

### 打包器缺陷（`tools/bundle_site.py`）

公网发布走单文件打包，第一次产物**整页卡在“正在准备练习室…”**，控制台才暴露 `padKickers is not defined`。根因：`export { pad as padKickers };` 这种别名导出，打包器把导出名当成了本地变量名。已修两处：

1. `export { … };` 语句不再留在产物里（之前只登记名字、不删语句，产物带裸 `export`，`node --check` 直接失败）。
2. 导出登记改成「导出名 → 本地名」映射，`__exports['padKickers'] = pad;`。

修复后产物 203 KB / 15 个模块，`node --check` 通过，本地用真浏览器验证：启动、诊断、打一局（AI 出牌带理由）、练习室 42 题与 5 个标签全部正常。

### 公网状态

- 站点 `https://42-static-website-interactive-web-9ayzx3mgfe.openbot.site` 已替换，7 个文件 / 413 KB，到期日重置到 **2027-01-04**。
- 公网实测：`/poker/` 启动成功、打一局 AI 正常行动并显示理由、练习室 21 个题点与 5 个判断依据标签正常；`/guandan/` 与入口页正常。
- 未做：公网没有 320px 真机验证；公网记录存于各自浏览器本地，与本地 8765 不互通（设计如此）。

## POKER-ITER-005 · H2 四人桌与复盘（2026-12-06，最新更正复测见本节末尾）

本轮直接修改 `Poker-Lab/`，没有发布公网，没有修改 `docs/`、42 题题库、`engine.js`、单挑会话/视图或任何 H1 测试断言。已按任务书 §1.5 在发现精确向量与实现结果冲突后暂停产品施工；以下代码是待复核工作稿，不能视为 H2 全绿交付。

### 已落地的工作稿

- 新增四人状态机 `multi-engine.js`：固定物理座位、按钮轮转、每手 100 BB、翻前/翻后顺序、弃牌死钱、全下跑完公共牌。`play-engine.js` 只增加四人状态下「任一未弃牌对手已全下」的判断，复用原 `legalFor` / `validatePlayAction`。
- BB 无加注时 `BB_VALUE_3BET` 加到 4 BB，其他手牌过牌；边池断言只由摊牌入口调用，只比较未弃牌玩家的累计投入，不比较已弃牌死钱。
- 新增多路范围 AI、等权联合范围抽样（手牌冲突时拒绝整个组合）、3000 / 河牌 6000 次抽样、对手集合缓存和独立行动随机源。翻后复用 H1 阈值函数。
- 新增自动价格标记、四人桌、历史最近 50 手及全部对局 JSON 导出；沿用 `playHands`，旧记录字段可缺省。保存失败有明确提示并保留本场导出。
- 界面和记录均说明：**eHu = e_all^(1/n) 假设对手之间独立，真实多路胜率会略高于该换算，因此 AI 在多人桌会偏保守一点。** 对手用开局范围等权抽样，不逐街收窄；BB 用 BB_DEFEND；河牌多路为近似。
- 尚待业务复核的实现细节：平分后不足一单位的奇数筹码，从按钮左侧起顺时针分配，保证筹码守恒且保持 0.5 BB 单位。

### 首次施工记录：第二组精确胜率向量不符（历史结果，最新复测见下）

完整枚举 1,370,754 个牌面，平局按 1/N 计入。手牌严格为 `As Ah / 7s 6s / Ad Kc`：

| 手牌 | 任务书 % | 实测 % | 差值（百分点） |
| --- | ---: | ---: | ---: |
| As Ah | 68.369 | 68.4438394246 | +0.0748394246 |
| 7s 6s | 24.167 | 24.0169765448 | -0.1500234552 |
| Ad Kc | 7.464 | 7.5391840306 | +0.0751840306 |

三项均超出 0.05 个百分点容差。没有修改任务书或这些期望值，也没有放宽断言。其余三组精确向量全通过。针对本组另外抽取 10,000 个完整牌面，三家共 30,000 次 `scoreBest` 与独立 `scoreBestNaive` 比较，无差异；这是独立求值器交叉核对，并非第二套全量精确枚举。

证据：`tests/evidence/h2-equity-diagnostic.json`；可复现完整测试：`node tests/run-h2-equity.mjs`。该测试失败时仍记录所有向量结果到 `tests/evidence/h2-equity.json`，退出非零。

抽样测试固定 seed 20261206、每组 3000 次，原定 1.5 个百分点断言保留。首组曾出现 2.18 个百分点偏差；省去单元素范围无必要的随机调用后仍出现 1.51244 个百分点偏差。另以 seed 1 做过诊断，没有将其替换为验收 seed。抽样误差不能保证所有 seed 均低于固定阈值，未通过挑选 seed 宣称全绿。

### 回归与边界

本机默认 `node` 过旧，执行时使用 Node v24.22.2：

```sh
export PATH=/Users/xiaoshicheng168/.local/share/fnm/node-versions/v24.22.2/installation/bin:$PATH
```

- `run-engine`：49/49，语法检查 32/32。
- `run-h1`：**29/29**。`tests/run-h1.mjs` 与施工前 Git HEAD 逐字相同；SHA-256 `b47ecc9d7e95524f9102fdbfff60f3c830f9e771847c9549af55de172274b27a`。
- `check-files.py`：4/4。
- `run-p1` / `run-p2` / `run-r1`：均被既有 `tests/browser.js` 哈希基线不符挡住，分别执行至 1/2、0/1、0/1，不能宣称 49/17/15 通过。本轮 `tests/browser.js` 与 Git HEAD 完全相同：实际 SHA-256 `f142d80fb8be62380f58fcab2d426022e401c7a65ca101328afe2955f9301571`，三套基线期待 `8a7c5680bbb4141c38c0c9d0988335d2e2b9b804b4ddb6d3ca566aabd17a1e4b`。没有重设基线。
- H2 离线规则、BB 范围、全下限制、摊牌断言/弃牌死钱、复盘边界、旧记录显示/导出、缓存/平分和确定性重放检查已通过；1000 手模拟结果见本节后续补记。
- 真实浏览器未验证：启动本地服务器遭沙箱 `Operation not permitted`；浏览器工具返回 `The browser access host is unavailable`。未绕过限制，未将静态网格样式视作 320px 无滚动或座位不重叠的通过证据。IndexedDB 实写、导航及至少三手人工体验仍待业务方验收。

需业务方核对第二组精确向量（特别是花色）后再继续验收修复；此外尚有旧回归基线、抽样验收及真实浏览器验证未完成。

### 收尾实测补记

- 1000 手正式 `createSession` 全部终止，共 **9,942 步**，单手最多 25 步；**零非法行动、零死循环、每步筹码守恒 400 BB**。模拟调用正式 AI，会话和实战共用决策，不另写 AI 逻辑。
- AI 决策 6,558 步：**p50 20.138 ms / p95 60.568 ms / max 993.907 ms**。玩家动作（含复盘胜率计算）3,384 步：p50 18.425 ms / p95 62.016 ms / max 1287.678 ms。**≤300 ms 性能断言失败**，不宣称模拟套件全绿。部分时段与其他回归/枚举并行运行；尚未隔离重测或优化，不能将并行负载当作通过理由。证据：`tests/evidence/h2-simulation.json`。
- 最终四组向量：精确 **3/4**；固定 seed 20261206 的 3000 次抽样 **2/4**。第一组 KK 抽样误差 +1.51244 个百分点；第三组 KK +1.84367 个百分点。精确第二组冲突仍是停止施工的原因。
- 测试记录器已改为失败也写出所有结果并以非零退出，便于下一轮复测；断言阈值未更改。未再次跑 1000 手，以上数据为本轮已完成运行的原始输出。


### H2-FIX 本次修复与复测（2026-12-06，未全绿，停下待业务复核）

执行器统一为 `/Applications/ChatGPT.app/Contents/Resources/node`（v24.22.3）。本次产品代码仅改 `js/multi-equity.js`；另修改两个 H2 测试、验收证据和本回执，没有修改单挑模块、H1 测试或旧回归哈希基线。以上“首次施工”“收尾实测补记”为历史记录，以下为本次最终结果。

**FIX-A：当前入口文件的 pop 原本已经位于循环末尾**，初次复跑即枚举完整的 1,370,754 个牌面；无法在当前版本重现任务书所述仅枚举 216 个牌面的旧问题。本次将递归抽出为 `forEachRunout`，明确逐层 push / walk / pop，并让精确枚举直接调用它。新增组合数及去重检查：C(6,3)=20、C(8,5)=56、C(5,0)=1、C(5,5)=1、C(4,5)=0、C(10,2)=45，全部通过。

最终精确枚举（百分比，平局仅获胜者按 1/N 分配）：

| 向量 | 完整牌面数 | 本次实测 % | 指定期望 % | ±0.05 |
| --- | ---: | --- | --- | --- |
| As Ah / Ks Kh / Qs Qh | 1,370,754 | 67.670251 / 17.231733 / 15.098017 | 67.670 / 17.232 / 15.098 | 通过 |
| As Ah / 7s 6s / Ad Kc | 1,370,754 | 68.443839 / 24.016977 / 7.539184 | **68.3689 / 24.1668 / 7.4643** | **失败** |
| As Ah / Ks Kh / Qs Qh / Js Jh | 1,086,008 | 54.986335 / 17.423444 / 14.674478 / 12.915743 | 54.986 / 17.423 / 14.674 / 12.916 | 通过 |
| 上述四手，翻牌 Kd 7c 2h | 820 | 9.390244 / 90.365854 / 0.121951 / 0.121951 | 9.390 / 90.366 / 0.122 / 0.122 | 通过 |

第二组冲突现已定位到平局分配口径，而非枚举数量。`run-h2-equity.mjs` 额外独立统计获胜者集合（不使用权益累加函数）：AA 单赢 934,119，76 单赢 328,217，AK 单赢 99,266，AA/AK 双赢家 6,162，三家并列 2,990；总计 1,370,754，平局 **9,152**，与业务方提供的平局数相同。如果把全部 9,152 个平局牌面都给三家各 1/3（包括在 6,162 个牌面落败的 76），得到 **68.3689171556 / 24.1668210829 / 7.4642617615**，恰好四舍五入为指定值。仅给获胜者分配则得到上表实测值。

最小复现：公共牌 `2s 2h 2d 2c 9h`，AA、AK 均为四条 2 带 A，76 为四条 2 带 9，权益应为 `[0.5, 0, 0.5]`；快速和朴素求值器对此结果一致，精确/抽样路径都已补断言通过。本次保留业务指定的精确期望值及原有容差，没有硬编码向量、向落败者分配权益或放宽断言。证据：`tests/evidence/h2-fix-ties.json`；运行 `run-h2-equity.mjs` 可重新生成。

**FIX-B：轻量缓存键已落地**，使用 seed、handNo、排序后的 hole、board、按输入顺序保留的 `[seat, position]` 列表，不序列化范围。正式会话传 seat；同一 seed/handNo 内位置和静态范围固定。抽样输入同时使用标准化 hole，保证缓存冷热一致。`multiEquity` 内没有 JSON 序列化或 structuredClone；复用每次决策的临时牌组、牌面、评分数组与 Set，减少每次抽样的分配。保留联合拒绝抽样、抽样次数、随机调用顺序和行动阈值。

验证：范围的 `toJSON` 设置为抛错仍可正常计算；缓存命中、冷缓存、容量清空后重算、手牌顺序交换均一致；同 seed 的完整行动重放一致。分配优化前后另核对 24 组抽样（seed 1/20261206 × 对手数 1/2/3 × 公共牌数 0/3/4/5），权益和样本数逐项完全一致。

1000 手正式会话最终模拟：**9,940 步**，单手最多 **25 步**；零非法行动、零死循环、每步筹码守恒 400 BB。未与本次其他计算型回归并行运行。

| 调用 | 次数 | p50 ms | p95 ms | p99 ms | max ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| AI 决策 | 6,556 | 18.466 | 46.150 | 92.230 | **558.536** |
| 玩家动作（含胜率） | 3,384 | 16.863 | 43.455 | 82.796 | 543.931 |

**max ≤300 ms 仍失败，FIX-B 的性能验收未完成。** 仅改轻量键的第一轮 max 为 1,018.202 ms；复用临时存储后的最终轮为 558.536 ms。不能据此认定原来的全部长尾由键序列化引起，也未将超时样本剔除或把 CPU 时间替换为原本的墙钟耗时。两轮完整分布见 `tests/evidence/h2-fix-performance.json`，最终断言结果见 `tests/evidence/h2-results.json`。

本次指定命令全部已执行：

| 命令 | 结果 |
| --- | --- |
| run-engine | **49/49**；语法 **32/32** |
| run-p1 | **1/2** 后停止；既有 `tests/browser.js` 保护哈希不符，未达到 49 项 |
| run-p2 | **0/1** 后停止；同一保护哈希不符，未达到 17 项 |
| run-r1 | **0/1** 后停止；同一保护哈希不符，未达到 15 项 |
| run-h1 | **29/29**；测试文件与 Git HEAD 逐字相同 |
| run-h2 | **11/12**；唯一失败为上述 AI max >300 ms |
| run-h2-equity | 精确 **3/4**；固定 seed 的抽样 **2/4**；合并逐向量 **1/4**。第一/第三组抽样 KK 超出原有 1.5 个百分点阈值，第二组精确值冲突 |
| check-files | **4/4** |

仍需业务复核第二组平局分配口径；性能上限及既有回归哈希/抽样验收也未通过。本次不宣称两处缺陷全部修复或 H2 验收完成，按任务要求停下等待复核。


### H2-FIX 更正复测（2026-12-06，本轮仅测试与回执）

本条为最新结果，上方施工及 FIX 记录保留为历史。依据 `Poker-Lab-handoff/H2-四人桌与复盘/TASK-FIX.md` 末尾「更正」，第二组正确期望为 **68.4438 / 24.0170 / 7.5392**。业务方原脚本把所有平局按三家平分，误将 6,162 个 AA/AK 两家平局中的权益分给落败的 76；应由 AA、AK 各分 1/2。三家平局为 2,990 个牌面，单赢为 934,119 / 328,217 / 99,266，总牌面 1,370,754。该冲突已澄清，无须改变运行时分池逻辑。

本轮修改 `tests/run-h2-equity.mjs` 的第二组期望，其余三组和精确容差 ±0.05 个百分点不变；抽样统一为 **20,000 次**，3 路容差 **±1.0**、4 路 **±1.2** 个百分点，seed 仍为 **20261206**。四组精确与抽样均通过：

| 向量 | 精确 % | 20,000 次抽样 % |
| --- | --- | --- |
| AA / KK / QQ | 67.670251 / 17.231733 / 15.098017 | 67.585000 / 17.210000 / 15.205000 |
| AA / 76 / AK（原指定花色） | 68.443839 / 24.016977 / 7.539184 | 68.824167 / 23.706667 / 7.469167 |
| AA / KK / QQ / JJ | 54.986335 / 17.423444 / 14.674478 / 12.915743 | 54.986250 / 17.226250 / 14.801250 / 12.986250 |
| 上述四手，翻牌 Kd 7c 2h | 9.390244 / 90.365854 / 0.121951 / 0.121951 | 9.390000 / 90.320000 / 0.135000 / 0.155000 |

性能测试使用 `/Applications/ChatGPT.app/Contents/Resources/node`（v24.22.3），未与本轮其他测试并行。1000 手模拟于北京时间 **11:38:11–11:41:31** 执行，正式会话 seed 为 `h2-simulation`，玩家行动随机 seed 为 `20261206`。共 9,940 步，单手最多 25 步；零非法行动、零死循环、每步筹码守恒 400 BB。

| 调用 | 次数 | p50 ms | p95 ms | p99 ms | max ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| AI 决策 | 6,556 | 18.941 | 38.764 | 61.656 | **255.781** |
| 玩家动作（含胜率计算） | 3,384 | 17.520 | 38.124 | 57.141 | 329.651 |

**AI max ≤300 ms 通过**，无 AI 超时样本。玩家动作单列如上，不属于该 AI 耗时断言。`run-h2.mjs` 现会在性能断言前保存完整分布，并记录每个超过 300 ms 的 AI 决策的 seed、handNo、street、seat、actionIndex 和 elapsedMs；本次 `slowDecisions` 为空。证据为 `tests/evidence/h2-simulation.json` 和 `h2-results.json`；旧 `h2-fix-performance.json` 保留为上轮历史数据。

本轮按顺序执行 `run-h2`、`run-h2-equity`、`run-engine`、`run-p1`、`run-p2`、`run-r1`、`run-h1`、`check-files.py`，所有 Node 命令均使用上述绝对路径。

| 验收 | 本次结果 |
| --- | --- |
| run-h2 | **12/12**，退出码 0 |
| run-h2-equity | 精确 **4/4**、抽样 **4/4**、合并 **4/4**，退出码 0 |
| run-engine | **49/49**，语法 **32/32**，退出码 0 |
| run-h1 | **29/29**，退出码 0 |
| check-files.py | **4/4**，退出码 0 |
| run-p1 | **1/2** 后停止，退出码 1；既有 browser.js 保护哈希不符 |
| run-p2 / run-r1 | 均 **0/1** 后停止，退出码 1；同一既有哈希问题 |

本轮仅两个 H2 测试脚本、测试证据与本回执发生变化；与操作前 SHA-256 快照逐文件核对，全部产品文件字节不变，运行时抽样仍为 3000 次、河牌 6000 次。未重设旧回归基线，未发布公网。此次更正范围内的权益及 AI 性能验收通过；旧回归基线冲突和此前未完成的真实浏览器验收仍保留，不宣称整个 H2 全绿。


### H2-FIX2 施工与串行验收（2026-12-06）

已完成代码修改；最终 1000 手性能红线未通过，不宣称全部验收通过。

## 修改

- 翻前在 equity 入口直接返回 null，AI 仍按范围表决策；行动记录显示「翻前按范围表」。
- hero 仅翻后 call/fold（含全下跟注）在行动前取得真实 e_all；check/bet/raise 记录 null。AI 翻后仍使用原多路决策公式；复盘阈值未修改。
- multiEquity 使用预分配 Uint8Array 标记死牌与已用牌，固定长度 holes/deck/runout/scores/cards 缓冲区；抽样循环无新数组、新 Set、回调闭包或解构交换。整组冲突拒绝策略、牌序及 RNG 调用顺序保留。
- 继续检查调用链，移除 score7 踢脚数组和排除数组，改为标量分数累加；由 H1 快慢评估器对照及权益精确向量验证。
- 新增胜率调用时机检查（含全下跟注确定性场景），性能断言同时覆盖 AI 和 hero，记录超过 300 ms 的堆用量及重叠 GC 事件。

## 最终串行 1000 手

Node：`/Applications/ChatGPT.app/Contents/Resources/node`，v24.22.3。本轮未并行启动其他测试或子 Agent。
UTC 2026-12-06T03:59:12.787Z 至 2026-12-06T04:00:21.166Z；seed `h2-simulation`，hero RNG seed `20261206`。
1000 手、9940 步、单手最多 25 步；合法、终止、每步 400 BB 守恒检查通过。

| 类型 | 次数 | p50 ms | p95 ms | p99 ms | max ms | >300 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| ai | 6556 | 0.053 | 26.262 | 58.209 | 710.799 | 1 |
| hero | 3384 | 0.149 | 20.599 | 40.285 | 371.837 | 1 |

所有超时点 seed 均为 `h2-simulation`；heapUsed 是动作返回时立即读取的 `process.memoryUsage().heapUsed`（字节），同时保留调用前值。

| handNo | street | seat | elapsed ms | heapUsedBefore | heapUsed | 重叠 GC |
| ---: | --- | --- | ---: | ---: | ---: | --- |
| 856 | river | ai2 | 710.799 | 18602936 | 19255280 | 未观察到 |
| 965 | river | hero | 371.837 | 26910000 | 27376792 | 未观察到 |

GC 通过 Node PerformanceObserver 的 gc 条目时间区间与动作区间求交。未观察到 GC 不能证明是调度暂停；本轮未确定这两个离群点的原因。未降低抽样次数、放宽 300 ms 限制或删除失败样本。

首轮 1000 手 AI max 283.731 ms、hero max 290.156 ms，均零超时，但当时新增测试缺少全下跟注覆盖而失败。补齐确定性场景后完整重跑，以上最终失败数据为正式验收结果，未选用首轮结果替代。

## 全部回归

| 测试 | 结果 |
| --- | --- |
| engine | 49/49；语法 32/32 |
| p1 | 49/49 |
| p2 | 17/17 |
| r1 | 15/15 |
| h1 | 29/29 |
| h2 | 12/13；仅 1000 手耗时红线失败 |
| h2-equity | 精确及抽样 4/4 |
| check-files | 4/4 |

除 H2 新增检查和更严格的 hero 性能断言外，既有测试、容差与基线本轮未改动；旧回执提到的 browser.js 哈希失败在本轮未复现。

证据：`tests/evidence/h2-simulation.json`、`h2-results.json`、`h2-equity.json`、`h2-fix2-regressions.json` 及各既有回归结果文件。

## H2 业务方复核（2026-12-06，Game Theory Coach）

### 复核发现并更正的业务方错误

1. **第二组胜率向量是我错的。** 我给的 68.3689 / 24.1668 / 7.4643 来自一个把「所有平局都按三家平分」的脚本。逐牌面分类后：1,370,754 个牌面中，**6,162 个牌面是 A♠A♥ 与 A♦K♣ 两家平分，应各拿 1/2**。标准结果是 **68.4438 / 24.0170 / 7.5392**，即 Codex 报的值。已把任务书与测试期望改为该值，并保留这段记录。
2. **抽样容差 ±1.5 定得太紧。** 实测 3000 次抽样在 6 个种子下的极差达 2.5 个百分点（均值无偏）。测试改为 20000 次、容差 3 路 ±1.0 / 4 路 ±1.2；运行时不提高抽样数。

### 性能：把无用计算去掉，而不是放宽红线

- 首版每次行动都算胜率，**翻前也算**（300 手内 1,307 次、平均 30.6 ms、最慢 1,179 ms）；hero 的过牌/下注也算，而标记只用得上跟注/弃牌。
- 改为：翻前不算（按范围表）；hero 仅在翻后 `call` / `fold` 时算。抽样循环改用预分配缓冲区。
- 河牌抽样由 6000 降为 3000（业务方决定，与其它街一致；多路河牌本就不做精确枚举）。抽样误差约 ±0.9 个百分点，界面已写明是近似。
- 结果（1000 手、串行、无其它任务）：AI p50 0.01 / p95 7.2 / p99 8.3 / **max 24 ms**；hero p99 8.1 / **max 17 ms**。低于 300 ms 红线一个量级。

### 浏览器亲手验收（4 人桌）

| 项 | 结果 |
| --- | --- |
| 启动与座位 | 4 座位渲染，你固定在下方，按钮位每手轮转（实测 BTN → SB） |
| 打牌 | 连打 3 手，跟注/过牌/加注可用，AI 按位置开池（UTG 2.5 / BTN 2.5 / SB 3） |
| 标记 | 一手翻牌跟注被标「跟注价格不足：胜率约 19%，需要 26%」 |
| 历史对局 | 3 手全部列出，展开可见逐街逐行动、AI 理由、e_all |
| 320px | 内宽 305px 时无横向滚动，4 座位不重叠 |
| 公网包 | 22 个模块打包 233 KB，`node --check` 通过；本地起服务实测多人桌可玩 |

### 测试

引擎 49 · P1 49 · P2 17 · R1 15 · H1 29 · **H2 13** · H2 胜率 4 · 静态 4，全部通过。
基线只重设了 `tests/browser.js` 一项（上一轮重设时点差导致的陈旧哈希），其余未动。
