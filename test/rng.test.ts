import { expect, it } from 'vitest';
import { rng, hash2, vnoise } from '../src/core/rng';

// Evaluated directly from nun.src.html lines 133–137.
it('reproduces the prototype random streams', () => {
  const r = rng(7);
  expect([r(), r(), r()]).toEqual([0.011704753153026104, 0.06195825757458806, 0.97690763277933]);
  const negative = rng(-1);
  expect([negative(), negative()]).toEqual([0.8964226141106337, 0.189478256739676]);
});

it('reproduces integer hashes and interpolated noise exactly', () => {
  expect([hash2(0, 0, 7), hash2(-3, 5, 11), hash2(17, 9, 4294967295)])
    .toEqual([0.7896341315936297, 0.1311333009507507, 0.6742667099460959]);
  expect([vnoise(0, 0, 7), vnoise(-2.75, 3.5, 11), vnoise(4.2, 9.125, 3)])
    .toEqual([0.7896341315936297, 0.2666434245329583, 0.32542764168535365]);
});
