# 墨群配方 v1

v1 配方可以保存图片的亮度、遮罩和高光，也可以保存生成这些采样值的程序化来源。两种来源都能切换主题、定调和绘制风格。图片提高采样分辨率时需重读原图，程序化来源直接按新网格求值。

## 字段

| 字段 | 类型和含义 | `ingest` 的默认值 |
| --- | --- | --- |
| `inkshoal` | 整数版本号，v1 只接受 `1` | `1` |
| `seed` | 安全整数，随机流按无符号 32 位运算 | `7` |
| `grid.cols`、`grid.rows` | 正整数，横向和纵向的格数 | `140` 列，行数按图像宽高比四舍五入，至少 4 行 |
| `field.w`、`field.h` | 分别等于 `2 × cols`、`2 × rows` | 由网格决定 |
| `field.lum`、`field.mask`、`field.hl` | 依次为亮度、前景覆盖率、高光底值。各通道按行排列，每个采样点占一个字节。`0` 至 `255` 对应 `0` 至 `1`，使用标准带填充的 Base64 编码 | 从图像取样 |
| `field.region` | 可选 Base64 通道，恰好 `w × h` 字节。字节本身是区域编号，`0` 无、`1` 主体、`2` 轮廓，`3–255` 可自定义 | 省略，取样时有遮罩的像素记为 `1`，其余为 `0` |
| `tone` | `black`、`white` 在 `[0, 1]` 内，白场高于黑场。`gamma` 为正数。CLI 的 `--black`、`--white`、`--gamma` 写入这里 | `black=0.06, white=0.9, gamma=1.2` |
| `skin.kind`、`skin.thr` | 皮肤名和主体墨值门槛，门槛在 `[0, 1]` 内 | `dots`、`0.015` |
| `skin.dotScale`、`skin.alphaCurve` | 半径倍率和墨值转不透明度的指数，均为正数 | `1`、`0.7` |
| `skin.ramp` | ASCII 风格从浅到深的字符序列。至少一个可打印字符，按 Unicode 码点取字符 | ASCII 缺省为 ` .:-=+*#%@`，第一个字符是空格 |
| `palette.dark`、`palette.paper` | 每套色板含 `bg`、`ink`、`hl` 三个 `#RRGGBB` 颜色和布尔值 `invert`。`invert=true` 时原图暗处着墨 | 深色 `#17151c / #ece6f5 / #b49cff`，`invert=false`。纸色 `#ece8df / #1d1a24 / #6b45d6`，`invert=true` |
| 色板内的 `tone` | 可单独覆盖 `black`、`white`、`gamma`。合并后的范围和黑白场顺序与顶层 `tone` 相同 | 每项沿用顶层 `tone` |
| 色板内的 `dotScale`、`alphaCurve` | 当前主题的圆点半径倍率和不透明度指数，均为正数 | 各自沿用 `skin` 的同名字段 |
| 色板内的 `detail`、`edge` | 非负数，分别控制局部对比和轮廓加墨 | 均为 `0` |
| `palette.<theme>.regions` | 可选 `#RRGGBB` 字符串数组，按区域编号取色，缺色时使用该主题的 `ink` | 省略 |
| `theme` | `dark`、`paper` 或 `auto` | `dark` |
| `controls` | 可选布尔值，控制 HTML 页面的控件。省略时 `parseRecipe` 取 `true` | `true` |
| `hlAmt` | 高光强度，非负数 | `0.7` |
| `texture.on`、`texture.amt` | 主体门槛以下的隐纹开关和不透明度，浓度在 `[0, 1]` 内 | `true`、`0.12` |
| `source.name` | 素材名称，仅供显示 | 输入文件名 |
| `source.gen` | 程序化来源，和顶层 `field` 必须且只能提供一个 | 图片省略 |

`buildField(image, {cols})` 先检查原图四个角像素的 alpha，再将最长边缩到最多 512 像素，每边至少 8 像素。SVG、PNG 和 WebP 都保留输入的透明度。

- 四个角的 alpha 都小于 `0.05`（8 位值均为 0 至 12）时，前景遮罩 `MASK` 直接取 alpha。缩放时对预乘 RGB 和 alpha 做双线性插值，再反预乘，用前景颜色计算亮度和饱和度 `SAT`。每格亮度按 alpha 加权平均，完全透明的像素没有权重。整格透明时三个通道均为零。
- 任一角的 alpha 达到 `0.05` 时，先将像素合成到白底上，再取四个角区的平均色作为背景色。`MASK` 取决于像素与背景的颜色距离，每格亮度取算术平均。JPEG 和自带满幅不透明背景的 SVG 都走这条路径。

两种路径的像素高光底值都是 `smooth(0.14, 0.38, SAT) × MASK`。遮罩和高光按网格取算术平均，三个通道最后量化为字节。已有调用可继续传 `opts.tone`，存储的三个通道只取决于素材与列数。

`createScene(recipe, {theme})` 接受 `dark` 或 `paper`。省略选项时使用配方的默认主题，`auto` 在单场景 API 中取 `dark`。`scene.look` 保存当前主题实际使用的 `tone`、`dotScale`、`alphaCurve`、`detail`、`edge`。解码三个通道后，令 `span = max(0.02, white - black)`。普通色板用 `u = (lum - black) / span`，反相色板用 `u = (white - lum) / span`。场景墨值为 `clamp(u, 0, 1) ** gamma × mask`，Sobel 梯度也从这份墨场计算。高光底值在两个主题间共用。

## 程序化来源

`source.gen.type` 取 `wave` 或 `expr`。`params` 是可选的有限数值字典。`speed` 是来源的时间倍率，手写配方省略时为 `1`。`gen` 命令显式写入 `0`，让新作品从静止开始。`flow` 将倍率设为 `1`，负倍率可用 `--patch` 设置。呼吸、组装等格子动作使用原始秒数。

`wave` 通过同一个表达式求值器将正弦波和种子噪声叠加。`freq` 控制频率，缺省 `3`。`amp` 控制对比幅度，缺省 `0.85`。基础层始终生效，`layers` 达到 `2`、`3` 时分别加入第二、第三层，缺省 `3`。

`expr` 在 `2 × cols` 列、`2 × rows` 行的场像素中心求值。`lum` 必填，`mask` 缺省取 `lum > 0`，两者都限制在 `[0, 1]`。`region` 缺省 `1`，显式结果四舍五入并限制在 `[0, 255]`。区域通道独立于遮罩。程序化场沿用同一套定调和 Sobel 计算，高光底值为零。场景缓存最近一个来源时间，切换时间时更新场，取出的 `Frame` 和 `Marks` 各自持有结果。

| 表达式名称 | 含义 |
| --- | --- |
| `x`、`y` | 左上角为原点的归一化像素中心，向右、向下递增 |
| `px`、`py` | `py = 2*y - 1`，`px = (2*x - 1) * cols/rows`。两轴采用相同的空间尺度 |
| `t`、`cols`、`rows` | 秒数乘以 `speed`，以及配方的方格列数、行数 |
| `PI`、`TAU`、`E` | π、2π、自然对数的底 |
| `params` 的键 | 表达式里直接写键名，例如 `freq*x`。键由英文字母、数字及下划线组成，以字母或下划线开头，须与内置名称区分 |

支持十进制数字、小数、科学计数法和括号。运算优先级从高到低为幂 `^`、一元 `- !`、`* / %`、`+ -`、`< > <= >=`、`== !=`、`&&`、`||`、`条件 ? 是 : 否`。幂和三元运算向右结合，`-2^2` 得 `-4`。比较与逻辑返回 `0` 或 `1`，非零为真。逻辑和三元按需计算分支。

| 函数 | 参数和结果 |
| --- | --- |
| `sin cos tan asin acos atan`、`atan2(y,x)` | 三角函数，角度单位为弧度 |
| `abs sign floor ceil round fract sqrt exp log`、`pow(a,b)` | 单参数数学函数和幂。`log` 为自然对数，`fract(x) = x - floor(x)` |
| `min(...)`、`max(...)`、`mod(x,y)` | 极值至少一个参数。`mod` 取 `x-y*floor(x/y)`，`%` 为带被除数符号的余数 |
| `clamp(x,lo,hi)`、`mix(a,b,u)`、`step(edge,x)`、`smoothstep(lo,hi,x)` | 截断、线性插值、阶跃、平滑阶跃 |
| `length(x,y[,z])`、`hash(n)`、`noise(x,y[,z])` | 欧氏长度、确定性的 `[0,1)` 哈希、按 `recipe.seed` 固定的二维或三维值噪声 |
| `sphere(px,py,r,rotY)` | 正交投影的球。`r` 为半径，`rotY` 让光照绕 Y 轴旋转 |
| `torus(px,py,R,r,rotX,rotY)` | `R` 为环中心线半径，`r` 为管半径。零角时环在 XY 平面，依次绕 X、Y 轴旋转 |

球和圆环的相机位于正 Z 轴，入射光从画面左上方照来。两者都返回含环境光的 Lambert 亮度，物体外为零。圆环先与包围球求交，再沿视线用有符号距离步进，最多 64 步。正面圆环的孔中心透空，侧转时环体可覆盖画面中心。

每个通道的表达式最多 2000 个字符、2000 个语法树节点、64 层深度。解析器按原文缓存语法树，按当前参数编译为数值闭包。标识符限于表内名称和配方参数，逗号只分隔函数实参。属性访问、方括号、字符串、赋值和函数定义均报 `RecipeError`，其 `path` 指向 `source.gen.lum`、`mask` 或 `region` 的完整路径。求值结果为 NaN 或无穷时，该通道取零。

### 从命令行生成

```sh
inkshoal gen wave --cols 100 --param freq=4 --param layers=2 -o wave.json
inkshoal gen expr --size 800x400 --lum "sphere(px,py,.8,t)" --motion-preset flow -o sphere.json
inkshoal render sphere.json --style ascii --t 1 -o sphere.txt
```

`--cols` 和 `--rows` 可单给或一起给，缺省为 100 列和 `round(cols/2)` 行。`--size WIDTHxHEIGHT` 单独指定像素尺寸，每轴除以 8 并四舍五入，至少一格。它与 `--cols`、`--rows` 任一项互斥。`--param k=v` 可重复，同名取最后一次。只有 `gen expr` 接受 `--lum`、`--mask`、`--region`，并且必须给 `--lum`。

`gen` 缺省风格为 `ascii`、种子为 `7`。`--seed`、定调、颜色、纹理、交互、命名动效及 `--patch` 沿用下文的合并顺序。`gen --style` 选择配方风格，`render --style` 覆盖本次导出的风格。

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

`ingest`、`gen` 和 `render` 都接受下列命名预设。动效只改表中列出的字段，保留动作中心、局部动作和扩展字段等其他设置。

| `--motion-preset` | 写入的动作 |
| --- | --- |
| `still` | `breath.amp=0`，`assemble.dur=0, spread=0`，清空 `sway` 和 `drip`。程序化配方另设 `source.gen.speed=0` |
| `flow` | `source.gen.speed=1`。图片配方使用此词会报错 |
| `breathe` | `breath.amp=1, period=10` |
| `breathe-slow` | `breath.amp=1, period=16` |
| `breathe-subtle` | `breath.amp=0.5, period=10` |
| `assemble` | `assemble.dur=1.6, spread=0.55` |

用逗号组合来源流动、呼吸和进场，例如 `--motion-preset flow,breathe-slow,assemble`。三种呼吸只选一种，`still` 单独使用。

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

1. `ingest` 和 `gen` 从静止、无交互、控件开启的深色配方开始。`render` 从输入配方开始。
2. `ingest --motion <file.json>` 合入动作文件。
3. 应用命名动效和指针模式，再设置强度、涟漪、颜色、墨点尺寸等显式开关。
4. `--patch <file.json>` 将 JSON 对象合入最终配方。嵌套对象按键合并，数组整体替换。例如 `{"motion":{"drip":[]}}` 会清空全部泪滴发射器。

合并结果通过 `parseRecipe` 校验后才写入输出文件。`render` 的设置只用于本次导出。重建修女配方时，动作文件提供头纱摆动，预设补上呼吸和进场，补丁恢复纸色定调、涡流与涟漪。

```sh
inkshoal ingest fixtures/nun-d01-512.jpg -o out/nun.recipe.json --motion fixtures/nun.motion.json --motion-preset breathe,assemble --patch fixtures/nun.patch.json
```

`sample(scene, t)` 返回一帧独立的数组。`Float32Array` 的 `V`、`H` 是当前帧的墨值与高光，`GX`、`GY` 是梯度。`x`、`y` 是以格为单位的中心，`a` 是组装进度。`R: Uint8Array` 保存每格最近场像素的区域编号。负时间按 `0` 处理。组装最晚在 `dur + spread` 完成，`stillTime(recipe)` 取此后 `1/60` 秒，供静态导出和减少动效使用。

`sampleSub(scene, t, gridCols, gridRows, sx, sy)` 将整幅场按子格中心采样，四个尺寸参数均为正整数。返回 `{ cols: gridCols*sx, rows: gridRows*sy, V: Float32Array, R: Uint8Array }`。数组按行优先排列，墨量按双线性插值、区域按最近邻取样。例如每个字符的六分区用 `sx=2, sy=3`，盲文用 `sx=2, sy=4`。

### 统一绘制结果

`marks(scene, t): Marks` 按 `skin.kind` 返回带判别字段的结果。各数组按索引配对，`a` 是 `[0,1]` 不透明度，`region` 对应当前色板的 `palette.regions?.[id] ?? palette.ink`。终端文本只输出字符。

| `Marks.kind` | 字段与单位 |
| --- | --- |
| `dots` | 方格数 `cols, rows`，绘制数 `n`。`x, y, r, a: Float32Array`，`hl, region: Uint8Array`。`x, y` 以方格为单位，`r` 为半径，`hl` 为高光标记 |
| `squares` | 方格数 `cols, rows`，绘制数 `n`。`x, y, size, a: Float32Array`，`region: Uint8Array`。`x, y` 为方格单位的中心，`size` 为边长 |
| `glyphs` | 字符格数 `cols, rows`，`cellAspect: number` 固定为 `0.5`，`font: 'mono'`。`chars: string[]`、`a: Float32Array`、`region, bold: Uint8Array` 均有 `cols*rows` 项，行优先。空格留白，`bold` 非零表示粗体 |

| `skin.kind` | 状态与结果 |
| --- | --- |
| `dots` | 返回 `dots`。原有 `dots(scene, frame): DotList` 继续提供相同的坐标、半径、高光与不透明度 |
| `ascii` | 返回 `glyphs`。列数等于配方列数，行数为 `round(grid.rows/2)`。取上下两格的平均墨量，最后剩一行时单独取样。低于 `skin.thr` 填空格，其余取 `floor(墨量 × 阶梯长度)` 对应的字符，最大取末项。区域取墨量较大的一格，相同取上格 |
| `squares`、`ascii-outline`、`microdot`、`text` | 配方可解析和往返保存，渲染时报告 `style X is not implemented yet`。`microdot` 的输出契约为 `glyphs`，`chars` 保存 U+2800 起的盲文字符 |

图片来源的 `dots` 可导出 SVG、PNG、HTML、TXT。程序化来源与 `ascii` 风格当前可导出 TXT。其他扩展名会报错，例如 `style ascii: .png export comes in a later version; use .txt`。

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

`resampleRecipe(recipe, cols)` 的列数须为正整数。新行数是原行数乘以新旧列数之比，四舍五入且至少为 1。图片按像素覆盖面积分别平均 `lum`、`mask` 和 `hl`，最后舍入为字节，`region` 按最近邻保留原编号。图片列数超过原尺寸时报错。程序化配方只更新 `grid`，可放大或缩小。其余字段随结果保留，列数相同时可直接复用原配方。

`inkshoal render` 的 `--cols N` 对 SVG、PNG、HTML 和 TXT 都生效。例如 `--cols 72 --theme auto` 可生成适合嵌入 README 的双主题 SVG。重新对原图执行 `ingest` 可以获得更高的取样分辨率。

### 终端文本

`toText(scene, frame, {mode})` 返回多行字符串，每行均为 `scene.cols` 个字符，以 `\n` 分隔，保留末列空白。`ascii` 风格按行直接输出 `glyphs.chars`。`dots` 风格才由 `--text braille|ascii` 选择转换方式，缺省 `braille`。每个 U+2800–U+28FF 字符覆盖该帧已定调墨场 `Tf` 的 2 × 4 个采样点。此模式在场的采样网格上应用同一增强公式，再用 4 × 4 Bayer 有序抖动，输出 `ceil(fh / 4)` 行。底部不足四行的点保持空白。

`--text ascii` 从当前采样帧的 `V` 取墨值，用亮度坡上的一个 ASCII 字符表示一格。纵向每两格取均值，剩余的单行单独取样，输出 `ceil(rows / 2)` 行，以补偿终端字符约 1∶2 的宽高比。两种模式都按所选场景定调，`--theme paper` 默认取暗部着墨。TXT 的 `auto` 使用深色场景。

### 独立 HTML

`render -o image.html` 将配方嵌入可离线打开的单文件网页。`--title` 指定页标题，默认取 `source.name`，空标题回退到 `inkshoal`。标题按 HTML 转义，配方作为 `id="inkshoal-recipe"` 的 JSON 数据嵌入，`<` 编码为 `\u003c`。`--theme` 可设置嵌入配方的默认主题。

网页源文件齐备后，`pnpm build` 会将程序内联到 `dist/web-template.html`。CLI 从自身旁边读取该文件。缺少模板时，HTML 导出会提示先运行 `pnpm build`。
