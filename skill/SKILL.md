---
name: inkshoal
description: 把一张图片，或一句话描述的生物、物件，做成会呼吸的点阵图：墨点像鱼群一样聚成形状。产出单文件全屏网页、README 用的 SVG（深浅色自适应）、PNG 静图和终端文本。用户要“点阵图”“半调图”“ASCII 字符画”“盲文点阵”“dot art”“会动的点阵头像或 logo”时使用。不要用来手写字符画。
---

# inkshoal 墨群

一切从配方文件（`*.recipe.json`）出发：先用 `ingest` 把图片或 SVG 变成配方，再用 `render` 从配方导出各种格式。配方就是作品本身，改参数时重新导出，不要去手改导出的文件。

## 运行

```
node <本 skill 目录>/bin/inkshoal.mjs <命令>
```

- 需要 Node 20 以上，以及 ffmpeg 和 ffprobe。它们要在 PATH 里，或者用环境变量 `INKSHOAL_FFMPEG` 指向所在目录。缺 ffmpeg 时 CLI 会报一行错，原样转告用户就行，不要自己去装。
- 下文的 `inkshoal` 都指上面这条命令。

## 流程

1. **准备源图**
   - 用户给了图片：直接用。
   - 用户只给了一句话：先画一张 SVG，规则见下一节。**不要**直接手写字符或点阵当成品，LLM 手写的格子一定歪。
2. **生成配方**
   ```
   inkshoal ingest <图片或 .svg> -o work/x.recipe.json [--cols 140] [--seed 7] [--motion motion.json] [--patch patch.json] [--black 0.06 --white 0.9 --gamma 1.2]
   ```
   - 头像、细节多的图用 120–140 列，logo 和简单剪影用 72–100 列。
3. **出静图自检**（最多三轮）
   ```
   inkshoal render work/x.recipe.json -o work/check-dark.png --theme dark
   inkshoal render work/x.recipe.json -o work/check-paper.png --theme paper
   ```
   - **一定要打开 PNG 亲眼看。** 认不出主体，或者主要特征（眼睛、轮廓、标志性的部位）丢了，就改源图或参数，重新 ingest，再看。
   - 三轮还不满意：把当前最好的一版交出去，同时说明哪里不够好。
4. **按用户要的格式导出**
   - 全屏网页：`render x.recipe.json -o x.html [--title 名字]`。单文件，离线可用，会呼吸、有进场动画；鼠标划过时墨点打旋，点击荡出涟漪。打开时用配方的 `theme`（ingest 默认 `dark`），设成 `auto` 才跟随系统深浅色；页面里按 T 切换。
   - README 用的图：`render x.recipe.json -o x.svg --theme auto --cols 72`。列数越少体积越小，72 列约 400KB。
   - 静图：`render ... -o x.png --theme dark|paper`。
   - 终端文本：`render ... -o x.txt --cols 80`，默认是 U+2800 点阵；`--text ascii` 输出纯 ASCII。
   - `--t <秒>` 指定导出动画里哪一刻的画面，默认取进场完成后的静帧。

## 画 SVG 的规则（一句话 → 源图）

点阵的疏密来自源图的**明暗**。深色主题下，越亮的地方墨点越大越密；纸色主题会反过来。所以：

- **不画背景，留透明。** 程序用透明度把主体抠出来，所以主体里的黑色部位（眼睛、鼻头）也能保住。不要铺满幅的 `<rect>`：铺了背景，和背景同色的部位就会被当成背景丢掉。
- **主体用灰阶，靠渐变表现体积。** 比如背光面 `#5a5a5a`、受光面 `#f2f2f2`。不要整块纯白平涂，那样只会得到一块均匀的点。最亮的颜色留给最想突出的部位。
- **轮廓要清楚**：主体占画面的 60–80%，四周留边。小于画面 1/40 的细节，在 120 列下会丢掉。
- 眼睛这类关键点，用一个深色的点加一个白色的高光点。
- 不要在 SVG 里写字，也不要描细线框。只有面积和明暗会变成点。
- 画完先按第 3 步出图看效果，再决定要不要改。**深色和纸色两张都要看**：README 里的 SVG 会在浅色模式下显示纸色版。

## 动作（可选）

默认有进场组装和呼吸。要加局部动作，写一个 motion 文件，在 ingest 时用 `--motion` 合并进去。坐标都是 0–1 的比例，以左上角为原点。

```json
{
  "sway": [{ "amp": 1, "cx": 0.5, "r0": 0.17, "r1": 0.33, "v0": 0.25, "v1": 0.8 }],
  "drip": [{ "u": 0.39, "v": 0.47, "len": 0.19, "rate": 0.4 }]
}
```

- `sway`：左右摆动的带状区域，适合头纱、头发、鳍。`|u - cx|` 落在 `r0`–`r1` 之间、`v` 落在 `v0`–`v1` 之间的部分会摆动。
- `drip`：从 `(u, v)` 往下滴落的高光，适合眼泪、水滴，`len` 是下落距离。
- 各字段的完整说明见仓库里的 `docs/recipe-v1.md`。

## 交互和主题微调（可选）

ingest 时用 `--patch` 把一个 JSON 对象逐层合并进配方，只写要改的字段：

```json
{
  "theme": "dark",
  "palette": { "paper": { "tone": { "gamma": 0.9 }, "dotScale": 1.2, "alphaCurve": 0.45, "detail": 1.8, "edge": 0.8 } },
  "interaction": { "mode": "vortex", "ripple": true, "radius": 16, "strength": 1, "spring": 4 }
}
```

- `theme`：网页打开时的主题，`dark`、`paper` 或 `auto`。
- `palette.dark` / `palette.paper`：只对该主题生效的定调，`tone`、`dotScale`、`alphaCurve` 覆盖全局值。纸色下五官发淡时，调高 `detail`（拉开局部明暗）和 `edge`（在轮廓上加墨）。
- `interaction`：网页的鼠标交互，默认开启涡流加点击涟漪。`mode` 可选 `vortex`、`repel`、`scatter`、`lens`、`none`；`ripple` 控制点击涟漪。`mode` 为 `none` 且 `ripple` 为 `false` 时没有交互。系统设置了减少动效时也不交互。

## 不要做的事

- 不要手写字符画，也不要手改导出的 SVG 或文本。要改就改源图或配方参数，再重新导出。
- 不要拿来源不明的素材当源图，比如别家产品的图集、商标、许可证不清楚的字体。用户自己提供的素材，由用户自己负责。
- 不要在一次交付里堆好几种风格。一只主体、一种墨色、一个高光色，就是这个工具要的观感。
