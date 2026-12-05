# 用表达式写纹理和 3D 小物体

内置来源对不上时，用 `gen expr --lum "<表达式>"` 现写一个。每个场像素算一次 `lum`，结果 0–1，越大墨越多。

```
inkshoal gen expr --cols 120 --rows 60 --lum "0.5+0.5*sin(8*x+2*t)" --motion-preset flow -o stripes.json
inkshoal gen expr --cols 80 --rows 80 --lum "sphere(px,py,0.8,t)" --motion-preset flow -o planet.json
```

可选：`--mask "<表达式>"`（不给时 `lum > 0` 的地方算主体），`--region "<表达式>"`（区域编号，配合 `palette.<主题>.regions` 分色），`--param name=value`（表达式里直接用 `name`）。

## 能用的东西

| 名字 | 含义 |
| --- | --- |
| `x`、`y` | 0–1，左上角是原点 |
| `px`、`py` | 以中心为原点；`py` 在 −1..1，`px` 按宽高比缩放，两轴尺度相同，画圆用它们 |
| `t` | 秒；不加 `flow` 时恒为 0，图是静止的 |
| `cols`、`rows`、`PI`、`TAU`、`E` | 网格尺寸和常量 |
| `+ - * / % ^`、比较、`&& \|\| !`、`?:` | 运算；比较结果为 0 或 1 |
| `sin cos tan asin acos atan atan2 abs sign floor ceil round fract mod min max clamp mix step smoothstep sqrt pow exp log` | 数学函数 |
| `length(x,y[,z])`、`hash(n)`、`noise(x,y[,z])` | 长度、0–1 的确定性哈希、按配方 seed 固定的值噪声 |
| `sphere(px,py,r,rotY)` | 有光照的球，`rotY` 让光绕 Y 轴转；球外为 0 |
| `torus(px,py,R,r,rotX,rotY)` | 有光照的圆环，`R` 是环半径，`r` 是管半径 |

不能用属性访问、方括号、字符串、赋值或自定义函数，白名单外的名字会报错。每个表达式最多 2000 字符。

## 写法提示

- 条纹、波纹：`sin` 叠几层，再乘一点 `noise` 打破规律。
- 只要某个形状里有图：用 `--mask`，比如 `--mask "length(px,py)<0.9"`。
- 网格、格子：`step(0.9, fract(x*cols/4))` 这类写法。
- 3D 小物体用 `sphere`、`torus` 组合，`max` 取并集；转动交给 `t`。
- 写完先 `render x.json -o check.png` 看一眼再交。
