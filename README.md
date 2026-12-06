# Game Lab · 决策训练室

用虚拟筹码练习决策的两个本地训练室，配套刻意练习用的讲解、题库、对局与复盘。
**全部为模拟训练，没有真实资金、不涉及真实盈亏。**

## 目录

| 路径 | 内容 |
| --- | --- |
| `Poker-Lab/` | 德州扑克：规则入门（5 节）、练习室（42 道情境题）、单挑对局、**四人桌（你 + 3 个 AI）**、自动标记与历史对局、错题回顾、记录导出 |
| `Guandan-Lab/` | 掼蛋：规则入门（6 节）、从 2 打到过 A 的完整场次（升级/进贡/抗贡）、会解释理由的 AI、复盘与导出 |
| `Poker-Lab-handoff/` | 德州各轮任务书与评审说明（TASK.md / TASK-FIX.md / REVIEW-BRIEF.md） |
| `Guandan-Lab-handoff/` | 掼蛋各轮任务书 |
| `docs/` | 公网静态包（单文件打包产物，入口 `index.html`；GitHub Pages 从该目录发布） |
| `tools/bundle_site.py` | 把 ES 模块打包成单文件静态站点 |

## 本地运行

```bash
cd Poker-Lab && python3 -B server.py     # http://127.0.0.1:8765
cd Guandan-Lab && python3 -B server.py   # http://127.0.0.1:8766
```

两个服务都只绑本机回环地址。不要直接双击 HTML：ES 模块与 IndexedDB 需要 HTTP 环境。

## 测试

```bash
cd Poker-Lab
node tests/run-engine.mjs    # 引擎回归
node tests/run-p1.mjs        # 规则与牌型
node tests/run-p2.mjs        # 诊断/归因/导出闭环
node tests/run-r1.mjs        # 规则入门视图
node tests/run-h1.mjs        # 单挑对局、胜率向量、AI 阈值
python3 tests/check-files.py # 静态检查
```

浏览器端到端：启动本地服务后打开 `http://127.0.0.1:8765/tests/browser.html`。
掼蛋侧见 `Guandan-Lab/` 内各自的 `tests/`。

## 边界

- AI 是「范围表 + 实时胜率」的启发式对手，**不是 GTO**；胜率抽样为蒙特卡洛，河牌为精确枚举。
- 记录存放在浏览器本地 IndexedDB，换端口、清缓存、换设备都会看不到旧记录。
- 策略参考是人工教学口径，不把合法的不同策略判为错误。
- 本项目未声明开源许可证，如需对外复用请先与作者确认。

## 公网版本

- GitHub Pages：<https://xiaoshicheng168.github.io/game-lab/>（源头 `docs/`，更新后约 1 分钟生效）
- OpenBot 托管（备用）：<https://42-static-website-interactive-web-9ayzx3mgfe.openbot.site>

更新公网包：

```bash
cd "$(git rev-parse --show-toplevel)"
python3 tools/bundle_site.py /tmp/pub poker   # 产物在 /tmp/pub/poker/app.bundle.js
cp /tmp/pub/poker/app.bundle.js docs/poker/app.bundle.js
git add docs && git commit -m "update site bundle" && git -c http.proxy=http://127.0.0.1:10090 push
```
