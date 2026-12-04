# inkshoal 墨群

一个 agent skill。装进 Claude Code、Codex 这类编码 agent 后，用一句话或一段视频，就能生成好看的点阵图、代码填充图和 ASCII 字符画。墨点像鱼群一样聚成形状。

目前在开发中：圆点风格的 skill 已经可用，按用户的话决定格式、动效、交互、颜色和尺寸（`inkshoal options` 列出全部参数）；其余三种风格、视频输入和发布打包还没做。远程仓库是 `rumoii/inkshoal`（私有，首发当天转公开）。

```
pnpm install
pnpm build          # 生成 dist/ 和自成一体的 skill/bin/
```

`skill/` 整个目录拷贝或软链到 `~/.claude/skills/inkshoal/` 即可使用，用法见 `skill/SKILL.md`。运行时需要 Node 20 以上和 ffmpeg。

- 接手请先读：`D:\Workspace\Rumo-Misc\archive\dot-ascii-art-skill\HANDOFF.md`
- 现状一页纸：`D:\Workspace\Rumo-Misc\archive\dot-ascii-art-skill\STATUS.md`
