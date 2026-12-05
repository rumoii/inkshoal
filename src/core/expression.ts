import { parseExpression, type Syntax } from './expression-syntax';
import { sphere, torus } from './lighting';
import { RecipeError } from './recipe-error';
import { clamp, smooth, TAU, vnoise } from './rng';

export type ExpressionPoint = {
  x: number; y: number; px: number; py: number; t: number; cols: number; rows: number; seed: number;
};
export type Expression = (p: ExpressionPoint) => number;
type Numeric = (...values: number[]) => number;

const constants: Record<string, number> = { PI: Math.PI, TAU, E: Math.E };
const variables: Record<string, Expression> = {
  x: p => p.x, y: p => p.y, px: p => p.px, py: p => p.py, t: p => p.t, cols: p => p.cols, rows: p => p.rows,
};
const math: Record<string, Numeric> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2,
  abs: Math.abs, sign: Math.sign, floor: Math.floor, ceil: Math.ceil, round: Math.round, fract: x => x - Math.floor(x),
  mod: (x, y) => x - y * Math.floor(x / y), min: Math.min, max: Math.max, clamp, mix: (a, b, t) => a + (b - a) * t,
  step: (edge, x) => Number(x >= edge), smoothstep: smooth, sqrt: Math.sqrt, pow: Math.pow, exp: Math.exp,
  log: Math.log, length: Math.hypot, hash: n => {
    const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  }, sphere, torus,
};

export function validParamName(name: string): boolean {
  return /^[A-Za-z_]\w*$/.test(name) && !Object.hasOwn(variables, name) && !Object.hasOwn(constants, name)
    && !Object.hasOwn(math, name) && name !== 'noise';
}

function noise3(x: number, y: number, z: number, seed: number): number {
  const z0 = Math.floor(z), f = z - z0, s = f * f * (3 - 2 * f);
  const a = vnoise(x, y, seed + Math.imul(z0, 1013));
  const b = vnoise(x, y, seed + Math.imul(z0 + 1, 1013));
  return a + (b - a) * s;
}

// Fixed-arity calls avoid allocating an argument array at every field pixel.
function call(fn: Numeric, args: Expression[]): Expression {
  const [a, b, c, d, e, f] = args;
  switch (args.length) {
    case 1: return p => fn(a(p));
    case 2: return p => fn(a(p), b(p));
    case 3: return p => fn(a(p), b(p), c(p));
    case 4: return p => fn(a(p), b(p), c(p), d(p));
    case 6: return p => fn(a(p), b(p), c(p), d(p), e(p), f(p));
    default: return p => fn(...args.map(arg => arg(p)));
  }
}

export function compileExpression(source: string, params: Readonly<Record<string, number>>, path: string): Expression {
  function bind(node: Syntax): Expression {
    if (node.kind === 'number') {
      const value = node.value;
      return () => value;
    }
    const { name } = node;
    if (node.kind === 'name') {
      if (Object.hasOwn(variables, name)) return variables[name];
      if (Object.hasOwn(constants, name)) return () => constants[name];
      if (!Object.hasOwn(params, name)) throw new RecipeError(path, 'unknown identifier ' + name);
      const value = params[name];
      return () => value;
    }
    const args = node.args.map(bind), [a, b, c] = args;
    if (node.kind === 'operator') {
      switch (name) {
        case '+': return p => a(p) + b(p);
        case '-': return p => a(p) - b(p);
        case '*': return p => a(p) * b(p);
        case '/': return p => a(p) / b(p);
        case '%': return p => a(p) % b(p);
        case '^': return p => a(p) ** b(p);
        case '<': return p => Number(a(p) < b(p));
        case '>': return p => Number(a(p) > b(p));
        case '<=': return p => Number(a(p) <= b(p));
        case '>=': return p => Number(a(p) >= b(p));
        case '==': return p => Number(a(p) === b(p));
        case '!=': return p => Number(a(p) !== b(p));
        case 'negate': return p => -a(p);
        case '!': return p => Number(!a(p));
        case '&&': return p => Number(!!a(p) && !!b(p));
        case '||': return p => Number(!!a(p) || !!b(p));
        case '?:': return p => a(p) ? b(p) : c(p);
      }
    }
    if (name === 'noise') {
      if (args.length === 2) return p => vnoise(a(p), b(p), p.seed);
      if (args.length === 3) return p => noise3(a(p), b(p), c(p), p.seed);
      throw new RecipeError(path, 'noise expects 2 or 3 arguments');
    }
    if (!Object.hasOwn(math, name)) throw new RecipeError(path, 'unknown function ' + name);
    const fn = math[name];
    if (name === 'length') {
      if (args.length !== 2 && args.length !== 3) throw new RecipeError(path, 'length expects 2 or 3 arguments');
    } else if (name === 'min' || name === 'max') {
      if (args.length === 0) throw new RecipeError(path, name + ' expects at least 1 argument');
    } else if (args.length !== fn.length) {
      throw new RecipeError(path, name + ' expects ' + fn.length + ' arguments');
    }
    return call(fn, args);
  }
  const run = bind(parseExpression(source, path));
  return p => {
    const result = run(p);
    return Number.isFinite(result) ? result : 0;
  };
}
