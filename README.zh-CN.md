# Smartest Country — 国旗 / 轮廓题库 + 自动答题扩展

[English](README.md) | **简体中文**

针对 `https://smartestcountry.com/` 的国旗（flags）与轮廓（shapes）问答所做的一组工具，并覆盖 **Advanced（进阶）模式** 的子行政区题（州 / 省 / 地区 / 州级行政区 / 都道府县等）。

## 目录

```
bank/   国家题库（257 国旗 + 176 轮廓）、进阶行政区题库（221 个地区）与生成脚本
ext/    Chrome/Edge 扩展（MV3）：自动识别国旗、轮廓、行政区题并作答
test/   离线测试（模拟 DOM）：解析正确性 + 其他题型不受影响
```

## 站点协议（又变了）

本期站点再次更新（当前 `version.txt` `a4ceb4687a753b7d`，WS 参数 `c=4&pic=1`）。作答相关的要点：

- **图片改为内联下发**（让按 URL 抓图失效）：
  - 国旗题：`#qflag.src` 是 `data:image/svg+xml;base64,…`（`m.picData`），`#qflag[data-pic]` 仍保留 `/regions/flags/<hex>.svg` 路径；
  - 轮廓题（国家或行政区）：在 `#qsvg` 里以内联 SVG 路径渲染（`m.shapeSvg = { vb, d: [...] }`，`#qflag` 隐藏）；
  - 选旗题选项国旗：每个选项是 `<img src="data:image/svg+xml;base64,…">`（`c.picData`）。
- `/regions/...` 资源及哈希与上一版一致（国旗 `flag:<10 hex>` / 轮廓 `shape:<10 hex>` 看图题 id；行政区 `rflag:` / `rshape:` id），老房间仍可能下发普通 URL。
- 作答必须带当题 nonce `qn` 与 `cid`；`a` 消息还带行为向量（`p`）与标志位。扩展**不伪造消息**，只用可信事件点击站点自己的按钮，由站点 `answer()` 自己填这些字段。
- 排位赛额外需要 Cloudflare Turnstile 通行证（站点自己的验证面板；不计分的休闲对局不需要），属于玩家与站点之间的事，与本扩展无关。

## bank/ —— 题库

| 文件 | 说明 |
|---|---|
| `flags.json` | 257 条：`id`（`flag:<cc>`）、`cc`、`kind`（flag / flagpick）、图片地址、答案、27 种语言国名 |
| `shapes.json` | 176 条：`id`（`shape:<cc>`）、`cc`、图片地址、答案、27 种语言国名 |
| `regions.json` | 221 条进阶行政区：`id`（`rflag:<hash>` / `rshape:<hash>`）、`hash`、`sub`、`of`、图片路径、各语言 `names`（`en` / `zh` / `zt`） |
| `index.json` | 精简索引与元数据 |
| `cc_flags.txt` / `cc_shapes.txt` | 国家题库对应的国家码列表 |
| `build_bank.js` | 重新生成 `flags.json` / `shapes.json` / `index.json`：`node bank/build_bank.js` |
| `build_regions.js` | 由 `regions.json` 生成 `ext/regions-data.js`；合并采集数据（`import`、`names <lang> <file...>`） |
| `build_digests.js` | 生成 `ext/shape-digests.js`：`/shapes/<cc>.svg` 字节的 sha256 → cc |
| `build_assets.js` | 生成 `ext/shape-sigs.js`（302 条轮廓几何签名 → cc / 行政区 id）与 `ext/region-digests.js`（221 条行政区图片字节摘要 → 行政区 id） |

题库的事实依据（已实测）：

- 国家 cc 集合就是站内静态资源 `/flags/<cc>.svg`（257 个）与 `/shapes/<cc>.svg`（176 个），用 `play.seen` 枚举证明无遗漏。
- 行政区哈希不透明，因此「哈希 → 本地化名称」表是通过 Advanced 好友房分别以 `lang=en`、`lang=zh`、`lang=zt` 采集（各 221/221；国旗题 95 个 + 轮廓题 126 个 id）；`regions.json` 之外的哈希运行时会跳过，并从揭示中学习。

## ext/ —— 浏览器扩展

`chrome://extensions`（或 `edge://extensions`）→ 开发者模式 → **加载已解压的扩展程序** → 选 `ext/` 目录。

- `content.js` —— 只处理国旗 / 轮廓 / 行政区题，其他题型一律不动：
  - 国旗图：解码内联 SVG data URI，解析 `id="flag-icons-<cc>"` → cc → 用 `Intl.DisplayNames` 得本地化国名（老房间 URL 则回退抓 URL）
  - 轮廓图：对 `#qsvg` 几何计算签名（`<viewBox>|<path d>...` 的 sha256）→ `ext/shape-sigs.js` → cc（或行政区 id）
  - 行政区图：`#qflag[data-pic]` 中的不透明哈希 → `ext/regions-data.js`（`en`/`zh`/`zt` 名称）；或解码图片字节的 sha256 → `ext/region-digests.js` → 行政区 id；行政区旗 SVG 还带 `flag-icons-<cc>`
  - 选旗题：用同样方式逐个识别选项图（内联 data URI / 字节摘要 / 老 URL），取名称出现在题面里的选项
  - 未知图片：**不点击**；站点揭示答案（`.right`）后把正确选项按语言存入 `chrome.storage.local.learned`，下次直接可用
- `background.js` —— 通过 `chrome.debugger` 发 CDP 输入事件（带间隔的移动、`mousePressed`、保持 45–130 ms、`mouseReleased`），保证点击 `isTrusted === true`；附着失败退化为 `btn.onclick()`。
- `shape-digests.js`、`shape-sigs.js`、`region-digests.js`、`regions-data.js` —— 生成的数据文件，在 `content.js` 之前加载。
- `popup.html` / `popup.js` —— 开关、作答延迟区间（默认 450–1200 ms）、已答/答对/正确率统计。

验证情况：下方离线测试全部通过；另在 Edge 中对真实页面的当前 DOM 结构（内联 data URI 与内联 `#qsvg`）做了集成检查，7/7 场景均由可信点击命中正确按钮（国旗、选旗、轮廓、按哈希识别的行政区旗、行政区轮廓、行政区选旗、揭示学习）。由于站点新加的 Turnstile 通行证验证在本机无法自动完成，未能自动重放完整的排位赛；此前（Turnstile 之前）四种模式的排位赛均为 5/5。

## test/ —— 离线测试

```bash
node test/harness.js    # 331 例：内联 data URI 国旗/选旗/轮廓（9 种语言）+ 老 URL、行政区 rflag/rshape/rflagpick（en/zh/zt）、揭示学习路径
node test/negative.js   # 12 个非目标 / 未知 / 对不上场景：0 次点击；5 个对照用例：各 1 次点击
```

## 注意

站点 **Fair play** 条款写明：脚本作答不计分，被判定作弊会收回评分并隔离一天。本仓库仅作技术实现参考，使用后果自负。

## 许可

[MIT](LICENSE) © 2026 reisen7
