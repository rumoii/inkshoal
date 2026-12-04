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
| 色板内的 `tone` | 可单独覆盖 `black`、`white`、`gamma`。合并后的范围和黑白场顺序与顶层 `tone` 相同 | 每项沿用顶层 `tone` |
| 色板内的 `dotScale`、`alphaCurve` | 当前主题的圆点半径倍率和不透明度指数，均为正数 | 各自沿用 `skin` 的同名字段 |
| 色板内的 `detail`、`edge` | 非负数，分别控制局部对比和轮廓加墨 | 均为 `0` |
| `theme` | `dark`、`paper` 或 `auto` | `dark` |
| `controls` | 可选布尔值，控制 HTML 页面的控件。省略时 `parseRecipe` 取 `true` | `true` |
| `hlAmt` | 高光强度，非负数 | `0.7` |
| `texture.on`、`texture.amt` | 主体门槛以下的隐纹开关和不透明度，浓度在 `[0, 1]` 内 | `true`、`0.12` |
| `source.name` | 素材名称，仅供显示 | 输入文件名 |

`buildField(image, {cols})` 先检查原图四个角像素的 alpha，再将最长边缩到最多 512 像素，每边至少 8 像素。SVG、PNG 和 WebP 都保留输入的透明度。

- 四个角的 alpha 都小于 `0.05`（8 位值均为 0 至 12）时，前景遮罩 `MASK` 直接取 alpha。缩放时对预乘 RGB 和 alpha 做双线性插值，再反预乘，用前景颜色计算亮度和饱和度 `SAT`。每格亮度按 alpha 加权平均，完全透明的像素没有权重。整格透明时三个通道均为零。
- 任一角的 alpha 达到 `0.05` 时，先将像素合成到白底上，再取四个角区的平均色作为背景色。`MASK` 取决于像素与背景的颜色距离，每格亮度取算术平均。JPEG 和自带满幅不透明背景的 SVG 都走这条路径。

两种路径的像素高光底值都是 `smooth(0.14, 0.38, SAT) × MASK`。遮罩和高光按网格取算术平均，三个通道最后量化为字节。已有调用可继续传 `opts.tone`，存储的三个通道只取决于素材与列数。

`createScene(recipe, {theme})` 接受 `dark` 或 `paper`。省略选项时使用配方的默认主题，`auto` 在单场景 API 中取 `dark`。`scene.look` 保存当前主题实际使用的 `tone`、`dotScale`、`alphaCurve`、`detail`、`edge`。解码三个通道后，令 `span = max(0.02, white - black)`。普通色板用 `u = (lum - black) / span`，反相色板用 `u = (white - lum) / span`。场景墨值为 `clamp(u, 0, 1) ** gamma × mask`，Sobel 梯度也从这份墨场计算。高光底值在两个主题间共用。

## 动作

坐标 `u`、`v` 以左上角为原点，右下角为 `(1, 1)`。时长以秒计。`ingest` 从静止的深色配方开始，呼吸幅度、组装时长和分散范围均为零，摆动和泪滴数组均为空。`--motion` 文件的根对象对应 `motion`，可以只提供头纱摆动区域或泪滴位置。

| 字段 | 含义 | 读取旧配方时的缺省值 |
| --- | --- | --- |
| `motion.breath` | `amp` 是非负幅度，`period` 是正周期。`cx`、`cy` 是缩放中心。抬升权重从 `liftV0` 到 `liftV1` 平滑增大 | `amp=1, period=10, cx=0.5, cy=0.42, liftV0=0.6, liftV1=0.97` |
| `motion.sway[]` | 相对 `cx` 的横向距离从 `r0` 到 `r1`、纵坐标从 `v0` 到 `v1` 时，摆动权重平滑升高。各项位移相加 | 默认 `[]`。单项默认 `amp=1, cx=0.5, r0=0.17, r1=0.33, v0=0.25, v1=0.8` |
| `motion.drip[]` | 每个发射器须给出 `u`、`v`。`len` 是正的下落距离，占图高的比例。`rate` 是每秒的平均滴数，`0` 关闭该发射器 | 默认 `[]`。单项默认 `len=0.19, rate=0.4` |
| `motion.assemble` | `dur` 是单格归位时长，`spread` 是各格起始时间的分散范围，两者均可为零 | `dur=1.6, spread=0.55` |

序号从零起算，第 `i` 个发射器使用 `seed + 99 + i` 的独立随机流。每滴泪由自己的序号定位随机数，发射时刻和初速度固定。下落距离为 `初速度 × τ + 0.005 × τ²`。每个经过的格子从泪滴离开该格的时刻起，按 `exp(−Δt / 1.3)` 衰减。任意跳转、倒序取帧和重建场景都能复现同一帧。

## 指针交互

可选的 `interaction` 对象供交互式预览读取。新建配方使用 `mode=none, ripple=false, radius=14, strength=1, spring=6`。读取旧配方时，`parseRecipe` 按下表补全省略的字段。静态采样只依赖场景和时间。

| 字段 | 含义 | 读取旧配方时的缺省值 |
| --- | --- | --- |
| `mode` | 指针模式，取 `none`、`repel`、`vortex`、`scatter` 或 `lens` | `vortex` |
| `ripple` | 点击是否产生涟漪，布尔值 | `true` |
| `radius` | 作用半径，以格为单位，正数 | `16` |
| `strength` | 作用强度，非负数 | `1` |
| `spring` | 弹簧回弹参数，正数 | `4` |

## 命名预设和开关

`inkshoal options` 按动效、交互、外观、导出四组列出参数、可选词和中文说明。`inkshoal options --json` 输出同一份目录，每个参数有 `description`，枚举参数还有以可选词为键的 `values`。

`ingest` 和 `render` 都接受下列配方选项。动效只改表中列出的字段，保留动作中心、局部动作和扩展字段等其他设置。

| `--motion-preset` | 写入的动作 |
| --- | --- |
| `still` | `breath.amp=0`，`assemble.dur=0, spread=0`，清空 `sway` 和 `drip` |
| `breathe` | `breath.amp=1, period=10` |
| `breathe-slow` | `breath.amp=1, period=16` |
| `breathe-subtle` | `breath.amp=0.5, period=10` |
| `assemble` | `assemble.dur=1.6, spread=0.55` |

用逗号组合呼吸和进场，例如 `--motion-preset breathe-slow,assemble`。三种呼吸只选一种，`still` 单独使用。

| `--interact` | 指针效果 | `radius / strength / spring` |
| --- | --- | --- |
| `none` | 静止 | `14 / 1 / 6` |
| `vortex` | 涡流 | `16 / 1 / 4` |
| `repel` | 排开 | `14 / 1 / 6` |
| `scatter` | 散开 | `18 / 1 / 2.5` |
| `lens` | 透镜 | `16 / 1 / 6` |

`--interact-strength gentle|normal|strong` 分别将强度设为 `0.5 / 1 / 1.6`，可覆盖模式的标准强度。指针模式和点击涟漪独立。单给 `--interact` 会保留原有涟漪设置，单给 `--ripple` 或 `--no-ripple` 会保留原有模式。两个涟漪开关只能选一个。

| 外观参数 | 行为 |
| --- | --- |
| `--theme dark\|paper\|auto` | 设置配方主题 |
| `--ink`、`--bg`、`--hl` | 用 `#RRGGBB` 设置墨色、背景色或高光色。目标色板取显式 `--theme`，省略时取配方主题。遇到 `auto`，请指定 `--theme dark`、`--theme paper`，或用 `--patch` 点名色板 |
| `--dot-size small\|normal\|large` | 全局 `skin.dotScale` 取 `0.75 / 1 / 1.3`。已单设倍率的主题取 `原主题倍率 / 原全局倍率 × 新全局倍率`。重复应用同一档位结果相同 |
| `--texture on\|off` | 设置 `texture.on`，控制隐纹 |
| `--controls on\|off` | 将 `controls` 显式写为 `true` 或 `false`。CLI 保存配方和嵌入 HTML 时，隐含的开启状态可以省略，显式布尔值会随配方保存 |

## 读取与导出

`parseRecipe` 接受 JSON 文本或已解析的对象。错误抛出 `RecipeError`，消息包含字段路径，例如 `motion.drip[0].u`，根路径为 `$`。缺少的 `tone` 参数、色板 `invert`、动作项、`texture`、`hlAmt` 和 `source` 使用默认值。读取没有来源名的 v1 文件时，`source.name` 取空字符串。各层未知字段参与往返保存。`serializeRecipe` 输出两空格缩进的 JSON。

配方按固定顺序合并，与参数在命令行上的位置无关。

1. `ingest` 从静止、无交互、控件开启的深色配方开始。`render` 从输入配方开始。
2. `ingest --motion <file.json>` 合入动作文件。
3. 应用命名动效和指针模式，再设置强度、涟漪、颜色、墨点尺寸等显式开关。
4. `--patch <file.json>` 将 JSON 对象合入最终配方。嵌套对象按键合并，数组整体替换。例如 `{"motion":{"drip":[]}}` 会清空全部泪滴发射器。

合并结果通过 `parseRecipe` 校验后才写入输出文件。`render` 的设置只用于本次导出。重建修女配方时，动作文件提供头纱摆动，预设补上呼吸和进场，补丁恢复纸色定调、涡流与涟漪。

```sh
inkshoal ingest fixtures/nun-d01-512.jpg -o out/nun.recipe.json --motion fixtures/nun.motion.json --motion-preset breathe,assemble --patch fixtures/nun.patch.json
```

`sample(scene, t)` 返回独立的 `Float32Array`。`V`、`H` 是当前帧的墨值与高光，`GX`、`GY` 是梯度。`x`、`y` 是以格为单位的中心，`a` 是组装进度。负时间按 `0` 处理。组装最晚在 `dur + spread` 完成，`stillTime(recipe)` 取此后 `1/60` 秒，供静态导出和减少动效使用。

当 `detail` 或 `edge` 大于零时，先对当前帧的 `V` 横向、纵向各取一次半径为 2 的均值，得到 5 × 5 模糊值 `blur`。边界按实际覆盖的格数取平均。对每个 `V > 0.003` 的格子，令 `g = min(1, hypot(GX, GY) × 0.5)`，将墨值更新为 `clamp(V + detail × (V − blur) + edge × g², 0, 1)`。两项均为零时直接返回原墨值。

`dots` 返回 `n` 个圆心、格子半径 `r`、最终不透明度 `a` 和高光标志 `hl`。`toSVG` 默认每格 6 像素、绘制背景，`background: false` 可导出透明底。像素半径至少为 0.35，圆弧坐标保留到十分之一像素。相同颜色和透明度档位的圆共用一条路径，每个主题最多 28 条。

`render --transparent` 同时去掉背景和隐纹点，只导出主体墨点。SVG 和 PNG 支持此选项。HTML 和 TXT 接受配方中的外观开关，传入 `--transparent`、`--size` 或 `--fit` 会报错。

`render --size 512x512` 指定 SVG、PNG 画布的宽和高，两者都是正整数像素。`--fit contain` 是默认值，每格取 `min(宽/列数, 高/行数)` 像素，图案居中留边。`--fit cover` 每格取两项的最大值，图案居中，超出画布的部分裁掉。背景色覆盖整个画布。`--fit` 需搭配 `--size`，`--size` 与 `--cell-px` 互斥。两种 `toSVG` 调用形式均支持 `{ size: { width, height }, fit }`，自适应 SVG 的深色和纸色图层共享同一画布。

`toSVG(recipe, t, opts?)` 使用配方默认主题或 `opts.theme`。指定 `auto` 时，两种主题分别在同一时刻采样，输出各自的背景和圆点。浏览器按 `prefers-color-scheme` 显示对应的一组，缺少媒体查询支持时显示深色。CLI 的 `--theme auto` 导出 PNG 时取深色静帧。

单主题预览已经持有场景和圆点时，`toSVG(scene, dotList, opts?)` 直接复用它们。此形式的 `opts.theme` 可省略，传入时须与 `scene.theme` 相同。网页可在界面主题改变时调用 `createScene`，在动画循环中复用该场景。

```ts
const scene = createScene(recipe, { theme: 'paper' });
const t = stillTime(recipe);
const paper = toSVG(scene, dots(scene, sample(scene, t)));
const adaptive = toSVG(recipe, t, { theme: 'auto' });
```

### 导出列数

`resampleRecipe(recipe, cols)` 从已有配方生成指定列数的配方，按像素覆盖面积分别平均 `lum`、`mask` 和 `hl`，最后舍入为字节。新行数是原行数乘以新旧列数之比，四舍五入且至少为 1。其余配方字段随结果保留。列数须为正整数，和原配方相同时可直接复用，超过原列数会报错。

`inkshoal render` 的 `--cols N` 对 SVG、PNG、HTML 和 TXT 都生效。例如 `--cols 72 --theme auto` 可生成适合嵌入 README 的双主题 SVG。重新对原图执行 `ingest` 可以获得更高的取样分辨率。

### 终端文本

`toText(scene, frame, {mode})` 返回固定宽度的多行字符串，每行均为 `scene.cols` 个字符，以 `\n` 分隔，保留末列空白。`render -o image.txt` 默认选择 `braille`。每个 U+2800–U+28FF 字符覆盖已定调墨场 `Tf` 的 2 × 4 个采样点。此模式在静态墨场的采样网格上应用同一增强公式，再用 4 × 4 Bayer 有序抖动，输出 `ceil(fh / 4)` 行。底部不足四行的点保持空白。

`--text ascii` 从当前采样帧的 `V` 取墨值，用亮度坡上的一个 ASCII 字符表示一格。纵向每两格取均值，剩余的单行单独取样，输出 `ceil(rows / 2)` 行，以补偿终端字符约 1∶2 的宽高比。两种模式都按所选场景定调，`--theme paper` 默认取暗部着墨。TXT 的 `auto` 使用深色场景。

### 独立 HTML

`render -o image.html` 将配方嵌入可离线打开的单文件网页。`--title` 指定页标题，默认取 `source.name`，空标题回退到 `inkshoal`。标题按 HTML 转义，配方作为 `id="inkshoal-recipe"` 的 JSON 数据嵌入，`<` 编码为 `\u003c`。`--theme` 可设置嵌入配方的默认主题。

网页源文件齐备后，`pnpm build` 会将程序内联到 `dist/web-template.html`。CLI 从自身旁边读取该文件。缺少模板时，HTML 导出会提示先运行 `pnpm build`。
