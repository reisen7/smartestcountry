# Smartest Country — 国旗 / 轮廓题库 + 自动答题扩展

[English](README.md) | **简体中文**

针对 `https://smartestcountry.com/` 的国旗（flags）与轮廓（shapes）问答所做的一组工具。

## 目录

```
bank/   国旗 257 国 + 轮廓 176 国的完整题库（JSON）与生成脚本
ext/    Chrome/Edge 扩展（MV3）：自动识别国旗、轮廓题并作答
test/   离线测试（模拟 DOM）：解析正确性 + 其他题型不受影响
```

## bank/ —— 题库

| 文件 | 说明 |
|---|---|
| `flags.json` | 257 条：`id`（`flag:<cc>`）、`cc`、`kind`（flag / flagpick 两方向）、图片地址、正确答案、27 种语言国名 |
| `shapes.json` | 176 条：`id`（`shape:<cc>`）、`cc`、图片地址、正确答案、27 种语言国名 |
| `index.json` | 精简索引与元数据 |
| `cc_flags.txt` / `cc_shapes.txt` | 题库对应的国家码列表（各一行一个小写 cc） |
| `build_bank.js` | 由 cc 列表 + `Intl.DisplayNames` 重新生成上述 JSON：`node bank/build_bank.js` |

题库的事实依据（已实测）：

- 题目 `id` 是确定性的 `flag:<cc>` / `shape:<cc>`，正反两个方向共用同一个 id（`kind=flag` 看图选国名，`kind=flagpick` 给国名选旗）；
- 正确选项永远是 cc 与 `id` 中一致的那个；
- cc 集合就是站内静态资源 `/flags/<cc>.svg`（257 个）与 `/shapes/<cc>.svg`（176 个）；把全部 id 放进 `play.seen` 后服务端返回的 id 不超出该集合，只留 7 个时只返回这 7 个，证明题库无遗漏；
- 图片为站内公开 SVG：`https://smartestcountry.com/flags/<cc>.svg`、`https://smartestcountry.com/shapes/<cc>.svg`；
- 进阶模式里的子行政区题（`/regions/flags|shapes/<hash>.svg`）不在其中，需要另建。

## ext/ —— 浏览器扩展

`chrome://extensions`（或 `edge://extensions`）→ 开发者模式 → **加载已解压的扩展程序** → 选 `ext/` 目录。

- `content.js`：只处理国旗 / 轮廓题。看图题从 `#qflag` 的 `/flags|shapes/<cc>.svg` 取 cc；选旗题从题面匹配国家名（按页面语言用 `Intl.DisplayNames` 现算，与站点同源）。其他题型（通识文本、数学、首都、体育、历史、进阶子行政区题）一律不动。
- `background.js`：通过 `chrome.debugger` 发 CDP 输入事件（若干 `mouseMoved` + `mousePressed`/`mouseReleased`），产生 `isTrusted === true` 的点击 —— 站点的 `answer()` 会丢弃不可信点击并统计可信鼠标移动与按下时间。
- `popup.html` / `popup.js`：开关、作答延迟区间（默认 450–1200 ms）、已答/答对/正确率。
- 详见 `ext/README.zh-CN.md`。

真实站点实测（此前验证结果）：国旗模式一局 5/5 正确（728 分），轮廓模式一局 5/5 正确（721 分）。

## test/ —— 离线测试

```bash
node test/harness.js    # 220 例 × 8 种语言：国旗双方向 + 轮廓，全部应命中正确选项
node test/negative.js   # 通识/数学/首都/体育历史/进阶子行政区/加载中：一律 0 次点击
```

## 注意

站点 **Fair play** 条款写明：脚本作答不计分，被判定作弊会收回评分并隔离一天。本仓库仅作技术实现参考，使用后果自负。

## 许可

[MIT](LICENSE) © 2026 reisen7
