# H2-FIX2 施工与串行验收（2026-12-06）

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
