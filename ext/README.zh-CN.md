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
- `regions-data.js` —— 由 `bank/build_regions.js` 生成：进阶行政区 id（`rflag:<hash>` / `rshape:<hash>`）→ `en` / `zh` / `zt` 名称
- `popup.html` / `popup.js` —— 开关、延迟区间、统计

## 工作方式

站点当前协议（`c=4&pic=1`）的图片来自 `/regions/<flags|shapes>/<hash>.svg|png`，选项文字按语言本地化。扩展的识别方式：

- **国旗图**（`kind=flag`，`#qflag` = `/regions/flags/<hex>.svg`）：抓取 SVG 文本，读 `id="flag-icons-<cc>"` → cc → 用 `Intl.DisplayNames([document.documentElement.lang])` 得国名（与站点 `cname()` 同源）。
- **轮廓图**（`kind=shape`，`#qflag` = `/regions/shapes/<hex>.svg`）：图片与 `/shapes/<cc>.svg` 逐字节一致；抓取文本算 sha256，在 `shape-digests.js` 中查 cc → 国名。
- **行政区图**（进阶模式）：哈希不透明 → 按 id 与界面语言查 `regions-data.js`。行政区旗 SVG 若带 `flag-icons-<cc>` 也作为补充线索。
- **选旗题**（`#qtext` 是国名或行政区名，`#choices` 是国旗图）：逐个抓取选项国旗，用同样方式识别，点名字出现在题面里的那项（最长匹配优先）。
- **未知情况**（哈希不在表中、图片取不到、该语言没有行政区名）：**不点击**。站点揭示答案（`.right`）后把正确选项的文字 / 图片路径按语言记入 `chrome.storage.local.learned`，下次直接可用；站点以后新增哈希也能这样学到。
- 旧协议的 `/flags/<cc>.svg` / `/shapes/<cc>.svg` 地址仍兼容。
- 认出后等 450–1200 ms 随机延迟，把按钮坐标发给后台。

`background.js` 用 `chrome.debugger` 附着，通过 CDP `Input.dispatchMouseEvent` 依次发 4 次带 10–30 ms 间隔的 `mouseMoved`、`mousePressed`、保持 45–130 ms、`mouseReleased`。这样产生的是**可信事件**（`isTrusted === true`）。站点 `answer()` 会丢弃 `isTrusted === false` 的点击，并记录按下时长、鼠标移动次数、按钮内偏移、设备类型（作答消息里的 `f` 位与 `p` 向量；nonce `qn` 与 `cid` 由站点自己的处理器附上）。CDP 附着失败时（比如打开了 DevTools）退化为直接调用按钮 `onclick`，仍能作答但会被站点记上“无人工按下”标志位。

## 测试

- `test/harness.js`：模拟 DOM 跑 `content.js` 的解析逻辑，351 例全部通过：
  - 160 题国旗 / 选旗 + 60 题轮廓，覆盖 9 种语言（EN/ZH/ZT/JA/DE/RU/AR/TR/ES）
  - 100 题进阶行政区看图题（`rflag` / `rshape`），覆盖已采集名称的语言（EN/ZH/ZT）
  - 30 题行政区选旗题
  - 1 条揭示学习路径（未知哈希首次不点，揭示后记住，再次出现时点中）
- `test/negative.js`：非目标题型（通识文本、数学、首都、体育历史、未知行政区哈希、图与选项对不上、加载中）均 0 次点击；5 个对照用例（国旗图、轮廓图、选旗、已知行政区旗 / 轮廓）各 1 次点击。

真实站点实测（Edge、中文界面，各一局）：标准国旗 5/5、标准轮廓 5/5、进阶国旗 5/5（含 2 道行政区题）、进阶轮廓 5/5（含 2 道行政区题）。

## 免责/风险提示

站点首页 **How ratings and the ranking work → Fair play** 明确写着：

> Answers given by a script or with outside help do not count. A player caught cheating loses the rating gained that way, plays apart from other people for a day, and the players they beat get their points back.

即脚本作答违反站点规则，被判定会收回评分、隔离一天。另外用脚本**排名赛**刷分等于改国家榜数据。是否使用、用在哪里由你决定。

## 许可

[MIT](../LICENSE) © 2026 reisen7
