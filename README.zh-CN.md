<div align="center">

# inkshoal 墨群

**一句话生成点阵、半调和 ASCII 字符画的 agent skill。**

[![CI](https://github.com/rumoii/inkshoal/actions/workflows/ci.yml/badge.svg)](https://github.com/rumoii/inkshoal/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[English](README.md) · [组件文档](docs/component.md) · [配方格式](docs/recipe-v1.md) · [Skill 说明](skill/SKILL.md)

</div>

| ![半调圆点的修女肖像](docs/showcase/nun.png) | ![用 ASCII 字符转动的光照圆环](docs/showcase/torus.gif) | ![盲文点画的带环行星](docs/showcase/planet.png) |
| --- | --- | --- |
| 从一张照片做成：会呼吸、鼠标经过会打旋的肖像，交付单文件网页。 | “做一个会转的 ASCII 甜甜圈。”3D 光照圆环，转动时逐个字符算明暗。一条命令生成，交付网页组件。 | “用盲文点画一颗带环的行星。”内置预设里没有这个：agent 用光照球加倾斜圆环写成数学表达式。 |

把 inkshoal 装进 Claude Code、Codex 这类编码 agent，然后用平常的话说你要什么点阵图。agent 会挑来源和风格，自己看一眼结果，再交给你能直接用的东西：在前端项目里是零依赖的网页组件，不在前端项目里是单文件网页，你点名要的话也可以是 PNG、SVG 或终端文本。墨点像鱼群一样聚成形状，名字就是这么来的。

- **来源**：照片和图片、agent 画的 SVG、ASCII 标题字，以及程序化图案（波纹、螺旋、数字雨、球、圆环、加载动画，或者你自己写的数学表达式）。
- **风格**：半调圆点、抖动方点、ASCII、线条 ASCII、U+2800 盲文微点阵、文字填充。
- **动效和交互只在你要求时才加**：呼吸、从散点聚拢、程序化来源流动，以及鼠标经过时旋转、推开、散开、放大镜。

## 安装

### 作为 skill

从 [Releases](https://github.com/rumoii/inkshoal/releases) 下载 `inkshoal-skill-v<版本>.zip`，解压到 agent 的 skills 目录。压缩包里只有一个 `inkshoal/` 文件夹，skill 需要的东西（包括命令行工具）都在里面。

| Agent | 解压到 |
| --- | --- |
| Claude Code | `~/.claude/skills/` |
| Codex | `~/.codex/skills/` |

然后直接说，比如：*“给这个网站做一个点阵猫头鹰 logo”*、*“一个会转的 ASCII 球，做成网页”*、*“把这张照片做成半调圆点，PNG，512x512”*。用中文说，交付的网页按钮也是中文。

### 作为命令行工具

```sh
npm install -g inkshoal
```

需要 Node 22 以上。导入照片这类位图时还需要 `PATH` 里有 `ffmpeg` 和 `ffprobe`；SVG、标题字和程序化来源不需要。

## 不用 agent 试一下

不需要 ffmpeg：

```sh
inkshoal gen wave --motion-preset flow -o wave.json
inkshoal render wave.json --lang zh -o wave.html   # 用浏览器打开
inkshoal render wave.json -o wave.js               # 或者放进你自己的页面：
# <script src="wave.js"></script> <inkshoal-art name="wave"></inkshoal-art>
```

`inkshoal --help` 列出命令，`inkshoal options` 列出全部参数，`inkshoal gen <类型> --help` 列出各程序化来源的参数。

## 典型体积

| 内容 | 输出 | 体积（gzip 后） |
| --- | --- | --- |
| 程序化波纹，100 列 | `.js` 组件 | 54 KB（24 KB） |
| SVG 图标，40 列 | `.js` 组件 | 73 KB（25 KB） |
| 照片肖像，140 列 | `.js` 组件 / `.html` 网页 | 368 KB（113 KB）/ 372 KB（114 KB） |

其中组件运行时约 52 KB，其余是配方。照片要带上采样后的图像，列数越少文件越小。

## 原理

一切从配方出发。配方是一个 JSON 文件，存着图片采样后的亮度或一个程序化来源，以及风格、色板、动效和交互。`ingest`、`gen`、`text` 生成配方，`render` 按扩展名导出。要改效果就改参数重新导出，不手改导出的文件。配方格式有版本号，说明见 [docs/recipe-v1.md](docs/recipe-v1.md)。

## 路线图

- 视频输入：把一段短视频做成点阵动画。
- 更快的字符绘制，让宽屏动态字符背景能超过 80 列。
- `text` 命令支持中文标题，SVG 和 PNG 支持中文填充文字。

## 参与

欢迎提 issue 和 PR，见 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

```sh
pnpm install
pnpm verify    # 构建、类型检查、测试
```

## 许可

MIT，见 [LICENSE](LICENSE)。用于绘制字符的 JetBrains Mono 按 SIL Open Font License 1.1 随附（[assets/fonts/OFL.txt](assets/fonts/OFL.txt)）；构建后的 skill 在 `bin/THIRD_PARTY_NOTICES.txt` 里列出全部随附的第三方组件。
