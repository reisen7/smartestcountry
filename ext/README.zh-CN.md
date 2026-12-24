# Smartest Country 自动答题（国旗 / 轮廓）浏览器扩展

[English](README.md) | **简体中文**

## 安装

1. 打开 `chrome://extensions`（或 Edge 的 `edge://extensions`）
2. 打开右上角 **开发者模式**
3. 点 **加载已解压的扩展程序**，选择本目录 `ext/`
4. 打开 `https://smartestcountry.com/flag-quiz` 或 `/country-shapes`，点开始即可

## 工作方式

- `content.js`（内容脚本，只匹配 `https://smartestcountry.com/*`）
  - 监控 `#qbox` 与 `#choices` 的变化，从题目识别答案：
    - `kind=flag` / `kind=shape`：`#qflag` 的图片地址 `/flags/<cc>.svg` 或 `/shapes/<cc>.svg` 直接给出国家码；
    - `kind=flagpick`：题面里含目标国家名，遍历四个选项图片的 `/flags/<cc>.svg`，取名字出现在题面里的那个（最长匹配优先）；
    - 子行政区题（`/regions/.../<hash>.svg`、进阶模式）不认识，自动跳过。
  - 国家名用 `Intl.DisplayNames([document.documentElement.lang], {type:'region'})` 现算，与站点 `cname()` 同源，因此 27 种语言都对得上，不用内置名称表。
  - 认出后等 450–1200 ms 随机延迟，把按钮的屏幕坐标发给后台。
- `background.js`（service worker）
  - 用 `chrome.debugger` 附着到标签页，通过 CDP `Input.dispatchMouseEvent` 依次发 4 次 `mouseMoved` 再 `mousePressed` / `mouseReleased`。
  - 这样产生的是**可信事件**（`isTrusted === true`）。站内 `answer()` 会丢弃 `isTrusted === false` 的点击，并统计出题后可信鼠标移动次数、最近一次可信按下时刻（`f` 位标志位），CDP 路径下这些检查都是正常的。
  - CDP 附着失败时（比如你打开了 DevTools）退化为直接调用按钮的 `onclick`，能答但对局会被站点记上“无人工按下”的标志位。
- `popup.html` / `popup.js`：开关、作答延迟区间、已答/答对/正确率统计（存 `chrome.storage.local`）。

## 测试

- `test/harness.js`：模拟 DOM 跑 `content.js` 的解析逻辑，220 例 × 8 种语言（EN/ZH/JA/DE/RU/AR/TR/ES）全部通过。
- `test/negative.js`：非国旗/轮廓题型（通识文本、数学、首都、体育历史、进阶子行政区、加载中）均 0 次点击；对照国旗题 1 次点击。

真实站点曾实测（排名赛各一局）：国旗模式 5/5 正确（728 分），轮廓模式 5/5 正确（721 分）。测试用的临时脚本已清理。

## 免责/风险提示

站点首页 **How ratings and the ranking work → Fair play** 明确写着：

> Answers given by a script or with outside help do not count. A player caught cheating loses the rating gained that way, plays apart from other people for a day, and the players they beat get their points back.

即脚本作答违反站点规则，被判定会收回评分、隔离一天。另外用脚本**排名赛**刷分等于改国家榜数据。是否使用、用在哪里由你决定。

## 许可

[MIT](../LICENSE) © 2026 reisen7
