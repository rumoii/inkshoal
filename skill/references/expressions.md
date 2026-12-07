# Textures and small 3D objects from expressions

When no built-in source fits, write one with `gen expr --lum "<expression>"`. `lum` is evaluated once per field pixel and yields 0–1; larger means more ink.

```
inkshoal gen expr --cols 120 --rows 60 --lum "0.5+0.5*sin(8*x+2*t)" --motion-preset flow -o stripes.json
inkshoal gen expr --cols 80 --rows 80 --lum "sphere(px,py,0.8,t)" --motion-preset flow -o planet.json
```

Optional: `--mask "<expression>"` (when omitted, the subject is where `lum > 0`), `--region "<expression>"` (a region number, colored through `palette.<theme>.regions`), and `--param name=value` (use `name` directly in expressions).

## What you can use

| Name | Meaning |
| --- | --- |
| `x`, `y` | 0–1, origin at the top left |
| `px`, `py` | Origin at the center; `py` spans −1..1 and `px` is scaled by the aspect ratio so both axes share one scale. Use them for circles |
| `t` | Seconds; always 0 without `flow`, so the image is still |
| `cols`, `rows`, `PI`, `TAU`, `E` | Grid size and constants |
| `+ - * / % ^`, comparisons, `&& \|\| !`, `?:` | Operators; comparisons yield 0 or 1 |
| `sin cos tan asin acos atan atan2 abs sign floor ceil round fract mod min max clamp mix step smoothstep sqrt pow exp log` | Math functions |
| `length(x,y[,z])`, `hash(n)`, `noise(x,y[,z])` | Length, a deterministic 0–1 hash, and value noise fixed by the recipe seed |
| `sphere(px,py,r,rotY)` | A lit sphere; `rotY` turns the light around the Y axis; 0 outside the sphere. A uniform sphere looks the same at every angle, so to show spin, multiply in bands that move with `t` (as `gen sphere` does) |
| `torus(px,py,R,r,rotX,rotY)` | A lit torus; `R` is the ring radius and `r` the tube radius |

Property access, brackets, strings, assignment and user-defined functions are not allowed, and names outside this list are rejected. Each expression is at most 2000 characters.

## Tips

- Stripes and ripples: layer a few `sin` terms, then multiply in a little `noise` to break the regularity.
- Art only inside a shape: use `--mask`, such as `--mask "length(px,py)<0.9"`.
- Grids and checks: forms like `step(0.9, fract(x*cols/4))`.
- Build small 3D objects from `sphere` and `torus`, taking the union with `max`; let `t` do the turning.
- After writing one, `render x.json -o check.png` and look before delivering.
