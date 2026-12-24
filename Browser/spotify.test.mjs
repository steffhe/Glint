// Run with: npm test --prefix Server
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Spotify } from './wwwroot/spotify.js';

test('Spotify gets the registered address however the site was opened', () => {
  const at = (origin, pathname) => {
    globalThis.location = { origin, pathname };
    return new Spotify('', '').address;
  };
  for (const path of ['/glint/', '/Glint/', '/glint', '/glint/index.html'])
    assert.equal(at('https://steffhe.github.io', path), 'https://steffhe.github.io/glint/');
  assert.equal(at('http://127.0.0.1:8028', '/'), 'http://127.0.0.1:8028/');
});
