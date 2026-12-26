// Run with: npm test --prefix Server
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { restore } from './wwwroot/pages.js';

const names = ['clock', 'today', 'music'];

test('without a choice, every page shows in its usual order', () => {
  for (const text of [null, '', 'nonsense', '{}', '{"order":4,"hidden":"clock"}'])
    assert.deepEqual(restore(text, names), { order: names, hidden: [] });
});

test('a choice is kept, a new page comes last and a removed one is forgotten', () => {
  const saved = JSON.stringify({ order: ['music', 'radio', 'clock', 'music'], hidden: ['clock', 'radio'] });
  assert.deepEqual(restore(saved, names), { order: ['music', 'clock', 'today'], hidden: ['clock'] });
});
