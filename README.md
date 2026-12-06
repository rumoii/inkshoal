# inkshoal 墨群

一个 agent skill。装进 Claude Code、Codex 这类编码 agent 后，用一句话或一张图，就能生成好看的点阵图、代码填充图和 ASCII 字符画。墨点像鱼群一样聚成形状。

目前在开发中。已经能用：图片、agent 画的 SVG、标题字和程序化图形（波纹、螺旋、数字雨、球、圆环、加载动画，以及安全的数学表达式）作为来源；圆点、抖动方点、ASCII、边缘线条 ASCII、U+2800 微点阵、文本填充六种风格；导出零依赖网页组件 `<inkshoal-art>`、单文件网页、PNG、SVG 和终端文本（`inkshoal options` 列出全部参数）。视频输入和发布打包还没做。远程仓库是 `rumoii/inkshoal`（私有，首发当天转公开）。

```
pnpm install
pnpm build          # 生成 dist/ 和自成一体的 skill/bin/
```

`skill/` 整个目录拷贝或软链到 `~/.claude/skills/inkshoal/` 即可使用，用法见 `skill/SKILL.md`。运行时需要 Node 20 以上；导入照片这类位图时还需要 ffmpeg 和 ffprobe，SVG、程序化图形和标题字不需要。`assets/fonts/` 里的 JetBrains Mono 按 SIL OFL 1.1 随附（见 `assets/fonts/OFL.txt`）。

## 许可

MIT，见 [LICENSE](LICENSE)。构建后 `skill/bin/THIRD_PARTY_NOTICES.txt` 列出随附第三方组件的许可。
