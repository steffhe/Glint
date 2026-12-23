import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, links } from './wwwroot/youtube.js';

const video = 'dQw4w9WgXcQ', list = 'PLabcdefghijklmnop';

test('finds videos and playlists in the links people copy', () => {
  for (const link of [`https://www.youtube.com/watch?v=${video}`, `youtu.be/${video}?si=abc`, `https://m.youtube.com/shorts/${video}`,
    `https://youtube.com/live/${video}?feature=share`, `https://music.youtube.com/watch?v=${video}&list=RDAMVM${video}`, `https://www.youtube.com/watch?v=${video}&list=WL`])
    assert.deepEqual(parse(link), { video }, link);
  assert.deepEqual(parse(`https://www.youtube.com/playlist?list=${list}`), { list });
  assert.deepEqual(parse(`https://www.youtube.com/watch?v=${video}&list=${list}&t=1h2m3s`), { video, list, start: 3723 });
  assert.deepEqual(parse(`https://youtu.be/${video}?t=90`), { video, start: 90 });
});

test('refuses everything else', () => {
  for (const link of ['', 'vg.no', 'https://www.youtube.com/', 'https://www.youtube.com/@someone', 'https://www.youtube.com/playlist?list=WL',
    `https://youtube.com.evil.example/watch?v=${video}`, `javascript:alert(1)//youtu.be/${video}`, 'https://youtu.be/"><script>'])
    assert.equal(parse(link), null, link);
});

test('a link survives the way back', () => {
  for (const entry of [{ video }, { list }, { video, list, start: 90 }]) assert.deepEqual(parse(links(entry).watch), entry);
  assert.match(links({ video }).embed, /^https:\/\/www\.youtube\.com\/embed\/dQw4w9WgXcQ\?autoplay=1/);
  assert.match(links({ list }).embed, /^https:\/\/www\.youtube\.com\/embed\?.*listType=playlist&list=PL/);
});
