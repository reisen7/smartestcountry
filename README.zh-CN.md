# Smartest Country — 国旗 / 轮廓题库 + 自动答题扩展

[English](README.md) | **简体中文**

针对 `https://smartestcountry.com/` 的国旗（flags）与轮廓（shapes）问答所做的一组工具，并覆盖 **Advanced（进阶）模式** 的子行政区题（州 / 省 / 地区 / 州级行政区 / 都道府县等）。

## 目录

```
bank/   国家题库（257 国旗 + 176 轮廓）、进阶行政区题库（221 个地区）与生成脚本
ext/    Chrome/Edge 扩展（MV3）：自动识别国旗、轮廓、行政区题并作答
test/   离线测试（模拟 DOM）：解析正确性 + 其他题型不受影响
```

## 站点协议（已发生的变化）

本项目进行期间站点做了更新（当前 `version.txt` `1a4ebccb4031053a`，WS 参数 `c=4&pic=1`）。作答相关的要点：

- 图片地址改为**带哈希**并放在 `/regions/` 下：
  - 国旗图：`/regions/flags/<10 位 hex>.svg`（SVG 内含 `id="flag-icons-<cc>"`）
  - 国境轮廓：`/regions/shapes/<10 位 hex>.svg`（内容与 `/shapes/<cc>.svg` 逐字节一致）
  - 行政区旗 / 轮廓（进阶）：`/regions/<flags|shapes>/<8 位 hex>.png|svg`
- 看图题的 `id` 也改为哈希（`flag:<10 hex>`、`shape:<10 hex>`）；`flagpick` 仍是 `flag:<cc>`。
- 作答必须携带当题的 nonce `qn` 与选项 id `cid`；`a` 消息还带行为向量（`p`：按钮内偏移、按下时长、鼠标移动次数、设备类型）与标志位。扩展**不伪造消息**，只用可信事件点击站点自己的按钮，由站点 `answer()` 自己填这些字段。
- 国家名由站点前端按页面语言现算（`Intl.DisplayNames`）；行政区名则**由服务端按会话语言**（`lang`）下发，所以各界面语言下文字不同。

## bank/ —— 题库

| 文件 | 说明 |
|---|---|
| `flags.json` | 257 条：`id`（`flag:<cc>`）、`cc`、`kind`（flag / flagpick）、图片地址、答案、27 种语言国名 |
| `shapes.json` | 176 条：`id`（`shape:<cc>`）、`cc`、图片地址、答案、27 种语言国名 |
| `regions.json` | 221 条进阶行政区：`id`（`rflag:<hash>` / `rshape:<hash>`）、`hash`、`sub`（state / province / region / canton / prefecture / ukc）、`of`、图片路径、各语言 `names`（`en` / `zh` / `zt`） |
| `index.json` | 精简索引与元数据 |
| `cc_flags.txt` / `cc_shapes.txt` | 国家题库对应的国家码列表 |
| `build_bank.js` | 由 cc 列表重新生成 `flags.json` / `shapes.json` / `index.json`：`node bank/build_bank.js` |
| `build_digests.js` | 下载 `/shapes/<cc>.svg` 并生成 `ext/shape-digests.js`（sha256 → cc） |
| `build_regions.js` | 由 `regions.json` 生成 `ext/regions-data.js`；另有 `import` 与 `names <lang> <file...>` 用于合并新采集的数据 |

题库的事实依据（均已实测）：

- 国家 cc 集合就是站内静态资源 `/flags/<cc>.svg`（257 个）与 `/shapes/<cc>.svg`（176 个）：把全部 id 放进 `play.seen` 后服务端只返回该集合，只留 7 个时只返回这 7 个，证明无遗漏。
- 行政区哈希是不透明的类 sha 值，因此「哈希 → 本地化名称」表是通过 Advanced 好友房（非排名，`priv:true`）配合 `seen` 列表，读揭示后的正确选项采集的，分别采了 `lang=en`、`lang=zh`、`lang=zt` 各 221/221。
- 已采集 95 个国旗题型 id + 126 个轮廓题型 id；服务端行政区总池未知，`regions.json` 之外的哈希运行时会跳过（并从揭示中学习，见下）。
- 采集期间站点上线了上述哈希图片协议，已确认当前题库仍包含这 221 个 id。

## ext/ —— 浏览器扩展

`chrome://extensions`（或 `edge://extensions`）→ 开发者模式 → **加载已解压的扩展程序** → 选 `ext/` 目录。

- `content.js` —— 只处理国旗 / 轮廓 / 行政区题，其他题型（通识文本、数学、首都、体育、历史、加载中）一律不动：
  - 国旗图：抓取图片文本，解析 `id="flag-icons-<cc>"` → cc → 用 `Intl.DisplayNames` 得到本地化国名
  - 轮廓图：抓取图片文本，算 sha256 → `ext/shape-digests.js` → cc → 本地化国名
  - 行政区图：不透明哈希 → `ext/regions-data.js`（`en` / `zh` / `zt` 名称）；行政区旗 SVG 若带 `flag-icons-<cc>` 也作为补充线索
  - `flagpick`：抓取每个选项国旗图，用同样方式识别，取名称（或行政区名）出现在题面里的选项
  - 未知哈希：**不点击**；站点揭示答案（`.right`）后把正确选项的文字 / 图片路径按语言存入 `chrome.storage.local.learned`，下次遇到同一题直接可用（覆盖未采集行政区名的语言以及站点以后新加的哈希）
- `background.js` —— 通过 `chrome.debugger` 发 CDP 输入事件（多次带小间隔的 `mouseMoved` → `mousePressed` → 保持 45–130 ms → `mouseReleased`），保证点击 `isTrusted === true`。站点 `answer()` 会丢弃不可信点击，并考察按下时长 / 鼠标移动（`f` 标志位与 `p` 向量），CDP 路径都能通过。附着失败时退化为直接 `btn.onclick()`（仍能作答，但会被标为非人工）。
- `shape-digests.js` / `regions-data.js` —— 生成的数据文件，在 `content.js` 之前加载。
- `popup.html` / `popup.js` —— 开关、作答延迟区间（默认 450–1200 ms）、已答/答对/正确率统计。

真实站点实测（Edge、中文界面，各一局）：标准国旗 5/5、标准轮廓 5/5、**进阶国旗 5/5**（含 2 道行政区题）、**进阶轮廓 5/5**（含 2 道行政区题）。

## test/ —— 离线测试

```bash
node test/harness.js    # 351 例：国旗 / 选旗 / 轮廓（9 种语言）+ 行政区 rflag/rshape/rflagpick（en/zh/zt）+ 揭示学习路径
node test/negative.js   # 非目标题型、未知行政区哈希、图与选项对不上：0 次点击；5 个对照用例各 1 次点击
```

## 注意

站点 **Fair play** 条款写明：脚本作答不计分，被判定作弊会收回评分并隔离一天。本仓库仅作技术实现参考，使用后果自负。

## 许可

[MIT](LICENSE) © 2026 reisen7
