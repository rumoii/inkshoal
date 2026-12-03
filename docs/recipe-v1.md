# 墨群配方 v1

一份配方保存素材的亮度、背景遮罩和高光。用同一份配方切换深色与纸色、调整黑白场或 gamma，都可以直接重绘。更改取样网格时再读取原图。

## 字段

| 字段 | 类型和含义 | `ingest` 的默认值 |
| --- | --- | --- |
| `inkshoal` | 整数版本号，v1 只接受 `1` | `1` |
| `seed` | 安全整数，随机流按无符号 32 位运算 | `7` |
| `grid.cols`、`grid.rows` | 正整数，横向和纵向的格数 | `140` 列，行数按图像宽高比四舍五入，至少 4 行 |
| `field.w`、`field.h` | 分别等于 `2 × cols`、`2 × rows` | 由网格决定 |
| `field.lum`、`field.mask`、`field.hl` | 依次为亮度、前景覆盖率、高光底值。各通道按行排列，每个采样点占一个字节。`0` 至 `255` 对应 `0` 至 `1`，使用标准带填充的 Base64 编码 | 从图像取样 |
| `tone` | `black`、`white` 在 `[0, 1]` 内，白场高于黑场。`gamma` 为正数。CLI 的 `--black`、`--white`、`--gamma` 写入这里 | `black=0.06, white=0.9, gamma=1.2` |
| `skin.kind`、`skin.thr` | 皮肤名和主体墨值门槛，门槛在 `[0, 1]` 内 | `dots`、`0.015` |
| `skin.dotScale`、`skin.alphaCurve` | 半径倍率和墨值转不透明度的指数，均为正数 | `1`、`0.7` |
| `palette.dark`、`palette.paper` | 每套色板含 `bg`、`ink`、`hl` 三个 `#RRGGBB` 颜色和布尔值 `invert`。`invert=true` 时原图暗处着墨 | 深色 `#17151c / #ece6f5 / #b49cff`，`invert=false`。纸色 `#ece8df / #1d1a24 / #6b45d6`，`invert=true` |
| `theme` | `dark`、`paper` 或 `auto` | `dark` |
| `hlAmt` | 高光强度，非负数 | `0.7` |
| `texture.on`、`texture.amt` | 主体门槛以下的隐纹开关和不透明度，浓度在 `[0, 1]` 内 | `true`、`0.12` |
| `source.name` | 素材名称，仅供显示 | 输入文件名 |

`buildField(image, {cols})` 将透明像素合成在白底上，将最长边缩到最多 512 像素，每边至少 8 像素。四角的平均色决定背景遮罩。源像素的高光底值为 `smooth(0.14, 0.38, SAT) × MASK`。亮度、遮罩、高光底值分别按网格取均值并量化。已有调用可继续传 `opts.tone`，存储的三个通道只取决于素材与列数。

`createScene(recipe, {theme})` 接受 `dark` 或 `paper`。省略选项时使用配方的默认主题，`auto` 在单场景 API 中取 `dark`。解码三个通道后，令 `span = max(0.02, white - black)`。普通色板用 `u = (lum - black) / span`，反相色板用 `u = (white - lum) / span`。场景墨值为 `clamp(u, 0, 1) ** gamma × mask`，Sobel 梯度也从这份墨场计算。高光底值在两个主题间共用。

## 动作

坐标 `u`、`v` 以左上角为原点，右下角为 `(1, 1)`。时长以秒计。新配方默认有进场组装和呼吸，头纱和泪滴由 `--motion` 文件中的 `sway`、`drip` 数组启用。该文件的根对象就是 `motion` 的内容。

| 字段 | 含义 | 默认值 |
| --- | --- | --- |
| `motion.breath` | `amp` 是非负幅度，`period` 是正周期。`cx`、`cy` 是缩放中心。抬升权重从 `liftV0` 到 `liftV1` 平滑增大 | `amp=1, period=10, cx=0.5, cy=0.42, liftV0=0.6, liftV1=0.97` |
| `motion.sway[]` | 相对 `cx` 的横向距离从 `r0` 到 `r1`、纵坐标从 `v0` 到 `v1` 时，摆动权重平滑升高。各项位移相加 | 默认 `[]`。单项默认 `amp=1, cx=0.5, r0=0.17, r1=0.33, v0=0.25, v1=0.8` |
| `motion.drip[]` | 每个发射器须给出 `u`、`v`。`len` 是正的下落距离，占图高的比例。`rate` 是每秒的平均滴数，`0` 关闭该发射器 | 默认 `[]`。单项默认 `len=0.19, rate=0.4` |
| `motion.assemble` | `dur` 是单格归位时长，`spread` 是各格起始时间的分散范围，两者均可为零 | `dur=1.6, spread=0.55` |

序号从零起算，第 `i` 个发射器使用 `seed + 99 + i` 的独立随机流。每滴泪由自己的序号定位随机数，发射时刻和初速度固定。下落距离为 `初速度 × τ + 0.005 × τ²`。每个经过的格子从泪滴离开该格的时刻起，按 `exp(−Δt / 1.3)` 衰减。任意跳转、倒序取帧和重建场景都能复现同一帧。

## 读取与导出

`parseRecipe` 接受 JSON 文本或已解析的对象。错误抛出 `RecipeError`，消息包含字段路径，例如 `motion.drip[0].u`，根路径为 `$`。缺少的 `tone` 参数、色板 `invert`、动作项、`texture`、`hlAmt` 和 `source` 使用默认值。读取没有来源名的 v1 文件时，`source.name` 取空字符串。各层未知字段参与往返保存。`serializeRecipe` 输出两空格缩进的 JSON。

`sample(scene, t)` 返回独立的 `Float32Array`。`V`、`H` 是当前帧的墨值与高光，`GX`、`GY` 是梯度。`x`、`y` 是以格为单位的中心，`a` 是组装进度。负时间按 `0` 处理。组装最晚在 `dur + spread` 完成，`stillTime(recipe)` 取此后 `1/60` 秒，供静态导出和减少动效使用。

`dots` 返回 `n` 个圆心、格子半径 `r`、最终不透明度 `a` 和高光标志 `hl`。`toSVG` 默认每格 6 像素、绘制背景，`background: false` 可导出透明底。像素半径至少为 0.35，圆弧坐标保留到十分之一像素。相同颜色和透明度档位的圆共用一条路径，每个主题最多 28 条。

`toSVG(recipe, t, opts?)` 使用配方默认主题或 `opts.theme`。指定 `auto` 时，两种主题分别在同一时刻采样，输出各自的背景和圆点。浏览器按 `prefers-color-scheme` 显示对应的一组，缺少媒体查询支持时显示深色。CLI 的 `--theme auto` 导出 PNG 时取深色静帧。

单主题预览已经持有场景和圆点时，`toSVG(scene, dotList, opts?)` 直接复用它们。此形式的 `opts.theme` 可省略，传入时须与 `scene.theme` 相同。网页可在界面主题改变时调用 `createScene`，在动画循环中复用该场景。

```ts
const scene = createScene(recipe, { theme: 'paper' });
const t = stillTime(recipe);
const paper = toSVG(scene, dots(scene, sample(scene, t)));
const adaptive = toSVG(recipe, t, { theme: 'auto' });
```
