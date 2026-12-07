---
name: inkshoal
description: 用一句话或一张图生成点阵、半调、ASCII 字符画、U+2800 微点阵和代码填充风格的图形，静止或会动，可交成网页组件、单文件网页、PNG、SVG 或终端文本。用户说“点阵图”“半调图”“ASCII 字符画”“字符动画”“盲文点阵”“dot art”“点阵 logo 或图标”“点阵加载动画”“流动的字符背景”“旋转的 ASCII 球”“用代码拼出形状”时使用。不要用来手写字符画，不用于普通图片格式转换，也不用于画图表。
---

# inkshoal 墨群

用户说一句话，你用 inkshoal 交出一个能直接用的 demo；交付后主动提议还能加什么。**只做用户要的**：没提的动效、交互、格式和装饰都不加。

一切从配方文件（`*.recipe.json`）出发：`ingest`、`gen`、`text` 生成配方，`render` 按扩展名导出。要改就改参数重新导出，不手改导出的文件。

## 运行

```
node <本 skill 目录>/bin/inkshoal.mjs <命令>
```

需要 Node 20 以上。`ingest` 照片这类位图时还需要 ffmpeg 和 ffprobe（在 PATH 里，或用环境变量 `INKSHOAL_FFMPEG` 指向它们所在的目录）；SVG、`gen` 和 `text` 不需要。缺了 CLI 会报一行错，原样转告用户，不要自己去装。下文的 `inkshoal` 都指上面这条命令。`inkshoal options` 列出全部参数和可选词。

## 流程

1. **判断交什么。**
   - 用户点名了格式（PNG、SVG、网页、终端、README 用），照做。README 用就交 `--theme auto` 的 SVG。
   - 没点名、当前目录是前端项目（有 `package.json` 且用 React、Vue、Svelte、Next、Vite 等，或是一个 HTML 站点）：交**网页组件**，见“交付组件”。
   - 没点名、也不在前端项目里：交**单文件网页** `x.html`，告诉用户双击打开。
2. **选来源和风格**，查下面的对照表。表里没有的东西也能做：物件和角色走“画 SVG”，纹理、背景、几何动画、3D 小物体走 `gen expr`。
3. **生成配方**，把用户说的外观、动效、交互参数一起带上（见“说法 → 参数”）。新配方默认静止、无交互、深色。
4. **自检**（最多三轮）：用同样的风格和主题渲染一张 PNG（`render x.json -o check.png`），**打开亲眼看**。认不出主体、关键部位丢了、太暗太密，就改源图或参数重来。不能读图时渲染 `check.txt` 读字符画，并在交付时说明只做了文本自检。`text` 风格填的是中文等非 ASCII 文字时，PNG 会报错，改用 `check.txt` 自检，交付的网页或组件照常导出，不要改掉用户给的文字。三轮还不满意，交出最好的一版并说明不足。
5. **导出**用户要的那一种格式。
6. **交付后提议** 2–3 个和用途相关的下一步，比如：让它动起来、鼠标经过散开、换成项目的主题色、换一种风格、做成组件或透明底 PNG。只提议，用户选了才做。

## 来源和缺省风格

| 用户要的 | 命令 | 缺省风格 |
| --- | --- | --- |
| 照片、用户给的图 | `ingest <图片> -o x.json` | `dots` |
| 图标、logo、物件、生物、吉祥物 | 先画 SVG（读 `references/svg.md`），再 `ingest x.svg -o x.json` | `dots`；锁、盾这类图标用 `squares`；ASCII 吉祥物用 `--outline --style ascii-outline`，但小于 60 列（小卡片、角落里的小图）时改用 `--style ascii`，边缘线条字符在小尺寸下会显得杂 |
| 标题字、字标 | `text "INKSHOAL" -o x.json`（只支持 ASCII） | `dots` |
| 流动的字符、波纹背景 | `gen wave -o x.json` | `ascii` |
| DNA、螺旋 | `gen helix` | `microdot` |
| 数字雨、代码瀑布 | `gen rain` | `text` |
| 球、星球 | `gen sphere` | `ascii` |
| 甜甜圈、圆环 | `gen torus` | `ascii-outline` |
| 加载动画、按钮里的 loading | `gen loader` | `microdot` |
| 其他纹理、背景、几何动画、3D 小物体 | `gen expr --lum "<表达式>"`（先读 `references/expressions.md`） | `ascii` |

`gen` 的参数用 `--param name=value` 调，`inkshoal gen <类型> --help` 列出该类型的参数名和缺省值；尺寸用 `--cols`、`--rows` 或 `--size 宽x高`。每个命令都有 `--help`。

## 说法 → 参数

`ingest`、`gen`、`text` 和 `render` 都接受这些参数。改已有作品时在 `render` 上加参数即可。

| 用户说 | 参数 |
| --- | --- |
| 点阵 / 方块像素 / ASCII / 线条感的 ASCII / 盲文或细点阵 / 用代码或文字填 | `--style dots` / `squares` / `ascii` / `ascii-outline` / `microdot` / `text` |
| 用这段文字或这首诗填 | `--style text --fill-text "..."`，或 `--fill-file <文件>` |
| 动起来、流动、旋转（gen 来源） | `--motion-preset flow` |
| 会呼吸 / 慢慢呼吸 / 轻轻起伏 | `--motion-preset breathe` / `breathe-slow` / `breathe-subtle` |
| 从散点聚拢出来 | 加 `assemble`，如 `--motion-preset breathe-slow,assemble` |
| 鼠标经过时旋转 / 推开 / 散开 / 像放大镜 | `--interact vortex` / `repel` / `scatter` / `lens` |
| 点一下有波纹 | `--ripple` |
| 交互弱一点 / 强一点 | `--interact-strength gentle` / `strong` |
| 浅色、纸色 / 跟随系统 | `--theme paper` / `--theme auto` |
| 换墨色、背景色、高光色 | `--theme dark\|paper --ink '#RRGGBB'`，`--bg`、`--hl` 同理 |
| 纸色下黑眼睛、深色部位也要有墨（照片式；SVG 默认是和深色主题一样的“越亮墨越多”） | `ingest --paper-ink invert` |
| 轮廓和身体两种颜色 | `ingest --outline`，再用 `--patch` 写 `{"palette":{"dark":{"regions":["#000000","<身体色>","<轮廓色>"]}}}` |
| 点大一点 / 小一点 | `--dot-size large` / `small` |
| 背景干净 | `--texture off` |
| 透明背景 | `--transparent`（只用于 PNG、SVG） |
| 指定尺寸 | `--size 512x512`，铺满裁切加 `--fit cover` |
| 网页里不要按钮（用户说了才加；组件本来就没有按钮） | `--controls off` |
| 头发飘动、流泪这类局部动作 | `ingest --motion <文件>`，写法见 `references/svg.md` |

表里没有的，先查 `inkshoal options`；仍然没有，用 `--patch` 改配方字段。做不到的如实告诉用户，不拿别的效果顶替。

## 交付组件

1. `inkshoal render x.json -o <项目的静态目录>/<名字>.js`。文件名就是组件名（小写字母、数字、连字符），或用 `--name` 指定。
2. 在页面引入一次：`<script src="/<名字>.js"></script>`。React、Vue 项目放进 `public/` 后，在 `index.html` 或根布局里引入。
3. 在要放的位置写 `<inkshoal-art name="<名字>"></inkshoal-art>`。React 加 TypeScript 时，给 `inkshoal-art` 补一条 JSX 内置元素的类型声明。
4. 组件跟着容器缩放，没给高度时按图形比例撑开；字符类风格的列数按容器宽度自动选（每格约 7px），圆点和方点保持配方的列数；要固定疏密就写 `cols="N"`。其他属性：`theme="dark|paper|auto"`、`paused`、`interactive="false"`；CSS 变量 `--inkshoal-bg` 设背景。
5. 改完跑一次项目自己的构建或开发服务器，确认页面能打开。

## 限制

- 中文只能用在 `text` 风格的填充文字里，而且只能导出组件、网页和 `.txt`；`text` 命令的标题字只支持 ASCII。
- 一次交付只做一个主体。
- 还不支持视频输入。用户要把视频做成点阵动画时如实说明，不要只取一帧冒充。

## 不要做的事

- 不加用户没要的动效、交互、格式或装饰，也不替用户关掉网页按钮；提议归提议，用户选了才做。
- 不手写字符画，不手改导出的 SVG、网页或组件文件。
- 不拿来源不明的素材当源图，比如别家产品的图、商标、许可证不清楚的字体。用户自己提供的素材由用户负责。
