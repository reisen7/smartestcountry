# Smartest Country 自动答题（国旗 / 轮廓 / 行政区）浏览器扩展

[English](README.md) | **简体中文**

## 安装

1. 打开 `chrome://extensions`（或 Edge 的 `edge://extensions`）
2. 打开右上角 **开发者模式**
3. 点 **加载已解压的扩展程序**，选择本目录 `ext/`
4. 打开 `https://smartestcountry.com/flag-quiz` 或 `/country-shapes`，开始对局即可（进阶模式同样支持）

## 文件

- `content.js` —— 内容脚本，只匹配 `https://smartestcountry.com/*`
- `background.js` —— service worker（可信点击 + 统计）
- `shape-digests.js` —— 由 `bank/build_digests.js` 生成：`/shapes/<cc>.svg` 的 sha256 → cc
- `shape-sigs.js` —— 由 `bank/build_assets.js` 生成：`<viewBox>|<path d>...` 的 sha256 → cc 或行政区 id
- `region-digests.js` —— 由 `bank/build_assets.js` 生成：行政区图片字节的 sha256 → 行政区 id
- `regions-data.js` —— 由 `bank/build_regions.js` 生成：行政区 id → `en` / `zh` / `zt` 名称
- `popup.html` / `popup.js` —— 开关、延迟区间、统计

## 工作方式

站点当前版本（`a4ceb468…`，协议 `c=4&pic=1`）把图片**内联**下发，选项文字按语言本地化。扩展的识别方式：

- **国旗图**（`kind=flag`）：`#qflag.src` 是 `data:image/svg+xml;base64,…`；解码后读 `id="flag-icons-<cc>"` → cc → 用 `Intl.DisplayNames([document.documentElement.lang])` 得国名（与站点 `cname()` 同源）。`#qflag[data-pic]` 仍保留 `/regions/flags/<hex>.svg` 路径；老房间若发普通 URL 则回退抓 URL。
- **轮廓图**（`kind=shape`）：站点在 `#qsvg` 里渲染内联 SVG 路径（`m.shapeSvg`）；扩展对 `<viewBox>|<path d>|<path d>…` 算 sha256，在 `shape-sigs.js` 中查 cc（国家）或 `rshape:<hash>`（行政区）。
- **行政区图**（进阶模式）：`#qflag[data-pic]` 的哈希 → 按界面语言查 `regions-data.js`；或解码图片字节算 sha256 → `region-digests.js` → 行政区 id。行政区旗 SVG 若带 `flag-icons-<cc>` 也作补充线索。
- **选旗题**（`#qtext` 是国名或行政区名，`#choices` 是国旗图）：每个选项 `<img>` 是内联 data URI（或老 URL），用同样方式识别，点名字出现在题面里的那项（最长匹配优先）。
- **未知情况**（没有任何线索、哈希不在表中、该语言没有行政区名）：**不点击**。站点揭示答案（`.right`）后把正确选项按语言记入 `chrome.storage.local.learned`，下次直接可用。
- 认出后等 450–1200 ms 随机延迟，把按钮坐标发给后台。

`background.js` 用 `chrome.debugger` 附着，通过 CDP `Input.dispatchMouseEvent` 依次发 4 次带 10–30 ms 间隔的 `mouseMoved`、`mousePressed`、保持 45–130 ms、`mouseReleased`。这样产生的是**可信事件**（`isTrusted === true`）。站点 `answer()` 会丢弃 `isTrusted === false` 的点击，并记录按下时长、鼠标移动次数、按钮内偏移、设备类型（作答消息里的 `f` 位与 `p` 向量；nonce `qn` 与 `cid` 由站点自己的处理器附上）。CDP 附着失败时（比如打开了 DevTools）退化为直接调用按钮 `onclick`，仍能作答但会被站点记上“无人工按下”标志位。

## 测试

- `test/harness.js`：模拟 DOM 跑 `content.js` 的解析逻辑，331 例全部通过：
  - 160 题国旗 / 选旗 + 60 题轮廓，覆盖 9 种语言（EN/ZH/ZT/JA/DE/RU/AR/TR/ES）；其中 1/5 为老 URL 形式，其余为内联 data URI / 内联 `#qsvg`
  - 40 题行政区旗（`rflag`）+ 40 题行政区轮廓（`rshape`），覆盖 EN/ZH/ZT
  - 30 题行政区选旗（内联 PNG 字节摘要或老 URL）
  - 1 条揭示学习路径（未知内联图片首次不点，揭示后记住，再次出现时点中）
- `test/negative.js`：12 个非目标 / 未知 / 对不上场景均 0 次点击（通识文本、数学、首都、体育历史、未知行政区哈希 / 几何、图与选项对不上、加载中）；5 个对照各 1 次点击（内联国旗、内联轮廓、内联选旗、已知行政区旗、已知行政区轮廓）。
- 真实浏览器集成检查（Edge 打开真实页面，用内联图片复刻当前 DOM 结构，7 个场景）：7/7 均为可信点击并命中正确按钮，包含揭示学习路径。
- 站点加入 Turnstile 通行证要求之前的排位赛四种模式均为 5/5；目前排位赛需要 Cloudflare Turnstile 通行证，本测试机无法自动完成验证。

## 免责/风险提示

站点首页 **How ratings and the ranking work → Fair play** 明确写着：

> Answers given by a script or with outside help do not count. A player caught cheating loses the rating gained that way, plays apart from other people for a day, and the players they beat get their points back.

即脚本作答违反站点规则，被判定会收回评分、隔离一天。另外用脚本**排名赛**刷分等于改国家榜数据。是否使用、用在哪里由你决定。

## 许可

[MIT](../LICENSE) © 2026 reisen7
