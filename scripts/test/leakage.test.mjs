import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenJaccard } from '../check-leakage.mjs';

test('Token Jaccard ignores order, duplicate tokens, Unicode composition and punctuation', () => {
  let state = 0x620d14a3;
  for (let i = 0; i < 32; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const words = Array.from({ length: 6 }, (_, j) => `audit${state}term${j}`);
    const left = words.join(' ');
    const right = [...words].reverse().join(', ') + ' ' + words[0];
    assert.equal(tokenJaccard(left, right).score, 1);
    assert.equal(tokenJaccard(left, 'unrelated document vocabulary').score, 0);
    assert.equal(tokenJaccard(left, words.slice(0, 3).join(' ')).score, 0.5);
  }
  assert.equal(tokenJaccard('café sécurité résultat', 'cafe\u0301 se\u0301curite\u0301 re\u0301sultat').score, 1);
});
