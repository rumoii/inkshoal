import { expect, it } from 'vitest';
import { compileExpression, type ExpressionPoint } from '../src/core/expression';

const point: ExpressionPoint = { x: .25, y: .75, px: -1, py: .5, t: 2, cols: 8, rows: 4, seed: 7 };
const expression = (s: string) => compileExpression(s, { scale: 2 }, 'source.gen.lum');

it.each([
  ['1+2*3^2', 19], ['-2^2', -4], ['2^-2', .25], ['2^3^2', 512], ['(-2)^2', 4],
  ['0?7:1?3:4', 3], ['2 && -3 || 0', 1], ['!0 + !2', 1], ['1+1<3 == 4>=4', 1],
  ['2!=3 && 3>2 && 1<=1', 1], ['2.5e-1 + .5', .75], ['(-5%3)+mod(-5,3)', -1],
  ['x+y+px+py+t+cols+rows+scale', 16.5], ['PI+TAU+E', 3 * Math.PI + Math.E],
  ['sin(PI/2)+cos(0)+tan(0)+asin(0)+acos(1)+atan(0)+atan2(0,1)', 2],
  ['abs(-3)+sign(-2)+floor(2.8)+ceil(1.1)+round(1.5)+fract(-.25)', 8.75],
  ['min(1,3,-2)+max(1,2,4)+clamp(3,0,2)+mix(1,3,.5)+step(1,1)+smoothstep(0,2,1)', 7.5],
  ['length(3,4)+length(1,2,2)+sqrt(9)+pow(2,3)+log(exp(1))', 20],
  ['1/0', 0], ['0/0', 0], ['log(-1)', 0],
] as const)('evaluates %s', (source, expected) => {
  expect(expression(source)(point)).toBeCloseTo(expected, 10);
});

it('accepts expressions exactly at the character and AST depth limits', () => {
  expect(expression('1'.padEnd(2000))(point)).toBe(1);
  expect(expression('1+'.repeat(63) + '1')(point)).toBe(64);
  expect(expression('('.repeat(64) + '1' + ')'.repeat(64))(point)).toBe(1);
});

it('repeats seeded value noise, interpolates the third axis and keeps hash in range', () => {
  const two = expression('noise(px/3,py)'), three = expression('noise(px/3,py,t)'), hash = expression('hash(x)');
  const a = two(point), b = three(point);
  expect(expression('noise(px/3,py)')({ ...point })).toBe(a);
  expect(expression('noise(px/3,py,t)')({ ...point })).toBe(b);
  expect(three({ ...point, t: 0 })).toBe(a);
  expect(two({ ...point, seed: 8 })).not.toBe(a);
  expect(three({ ...point, t: 2.000001 })).toBeCloseTo(b, 8);
  expect(three({ ...point, t: 2.5 })).not.toBe(b);
  expect(hash(point)).toBe(hash({ ...point }));
  for (const value of [a, b, hash(point)]) {
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(1);
  }
});

it('lights the sphere from the upper left and rotates the light around Y', () => {
  const sphere = expression('sphere(px,py,.8,t)');
  const at = (px: number, py: number, t = 0) => sphere({ ...point, px, py, t });
  expect(at(0, 0)).toBeGreaterThan(0);
  expect(at(0, -.4)).toBeGreaterThan(at(0, .4));
  expect(at(-.4, 0)).toBeGreaterThan(at(.4, 0));
  expect(at(0, 0, Math.PI / 2)).not.toBe(at(0, 0));
  expect(at(.81, 0)).toBe(0);
});

it('marches the torus surface, leaving its face-on hole open and lighting the tilted center', () => {
  const torus = expression('torus(px,py,.6,.2,t,0)');
  const at = (px: number, py: number, t = 0) => torus({ ...point, px, py, t });
  expect(at(0, 0)).toBe(0);
  expect(at(0, 0, Math.PI / 2)).toBeGreaterThan(0);
  expect(at(.6, 0)).toBeGreaterThan(0);
  expect(at(0, -.7)).toBeGreaterThan(at(0, .7));
  expect(at(.81, 0)).toBe(0);
});
