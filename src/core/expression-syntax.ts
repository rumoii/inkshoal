import { RecipeError } from './recipe-error';

export type Syntax = { depth: number } & (
  | { kind: 'number'; value: number }
  | { kind: 'name'; name: string }
  | { kind: 'call' | 'operator'; name: string; args: Syntax[] }
);

const precedence = new Map([
  ['||', 2], ['&&', 3], ['==', 4], ['!=', 4], ['<', 5], ['>', 5], ['<=', 5], ['>=', 5],
  ['+', 6], ['-', 6], ['*', 7], ['/', 7], ['%', 7], ['^', 9],
]);
const cache = new Map<string, Syntax>();
const MAX_DEPTH = 64, MAX_NODES = 2000, MAX_LENGTH = 2000;

export function parseExpression(source: string, path: string): Syntax {
  if (source.length > MAX_LENGTH) throw new RecipeError(path, 'expression exceeds 2000 characters');
  const cached = cache.get(source);
  if (cached) return cached;
  const tokens = /\s+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_]\w*|<=|>=|==|!=|&&|\|\||[+\-*/%^<>!?:(),]/gy;
  let token = '', offset = 0, count = 0;
  function next() {
    while (tokens.lastIndex < source.length) {
      offset = tokens.lastIndex;
      const match = tokens.exec(source);
      if (!match) throw new RecipeError(path, 'unexpected character at offset ' + offset);
      if (!/^\s/.test(match[0])) { token = match[0]; return; }
    }
    token = '';
    offset = source.length;
  }
  function take(value: string) {
    if (token !== value) return false;
    next();
    return true;
  }
  function requireToken(value: string) {
    if (!take(value)) throw new RecipeError(path, 'expected ' + value + ' at offset ' + offset);
  }
  function node<T extends Syntax>(value: T): T {
    if (++count > MAX_NODES) throw new RecipeError(path, 'expression exceeds 2000 nodes');
    if (value.depth > MAX_DEPTH) throw new RecipeError(path, 'expression exceeds depth 64');
    return value;
  }
  function branch(kind: 'call' | 'operator', name: string, args: Syntax[]): Syntax {
    return node({ kind, name, args, depth: 1 + args.reduce((max, child) => Math.max(max, child.depth), 0) });
  }
  function expression(min: number, nesting: number): Syntax {
    if (nesting > MAX_DEPTH) throw new RecipeError(path, 'expression exceeds nesting depth 64');
    let lhs: Syntax;
    const head = token;
    if (take('(')) {
      lhs = expression(0, nesting + 1);
      requireToken(')');
    } else if (take('-') || take('!')) {
      lhs = branch('operator', head === '-' ? 'negate' : '!', [expression(8, nesting + 1)]);
    } else if (/^[\d.]/.test(head)) {
      next();
      lhs = node({ kind: 'number', value: Number(head), depth: 1 });
    } else if (/^[A-Za-z_]/.test(head)) {
      next();
      if (take('(')) {
        const args: Syntax[] = [];
        if (!take(')')) {
          do { args.push(expression(0, nesting + 1)); } while (take(','));
          requireToken(')');
        }
        lhs = branch('call', head, args);
      } else {
        lhs = node({ kind: 'name', name: head, depth: 1 });
      }
    } else {
      throw new RecipeError(path, 'expected a number, variable or ( at offset ' + offset);
    }
    while (true) {
      const op = token, level = precedence.get(op);
      if (level === undefined || level < min) break;
      next();
      const rhs = expression(op === '^' ? level : level + 1, nesting + 1);
      lhs = branch('operator', op, [lhs, rhs]);
    }
    if (min <= 1 && take('?')) {
      const yes = expression(0, nesting + 1);
      requireToken(':');
      lhs = branch('operator', '?:', [lhs, yes, expression(1, nesting + 1)]);
    }
    return lhs;
  }
  next();
  const root = expression(0, 0);
  if (token) throw new RecipeError(path, 'unexpected token at offset ' + offset);
  // Limit the number of distinct recipes retained by a long-lived renderer.
  if (cache.size >= 128) cache.delete(cache.keys().next().value!);
  cache.set(source, root);
  return root;
}
