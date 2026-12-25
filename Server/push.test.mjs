// Run with: npm test --prefix Server
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, hkdfSync, randomBytes, webcrypto } from 'node:crypto';
import worker, { Shared } from './worker.js';
import { following, rings } from './push.js';
import * as page from '../Browser/wwwroot/notes.js';

const site = 'https://steffhe.github.io', minute = 60e3, oslo = 'Europe/Oslo';
const at = text => new Date(text).getTime();  // The tests run in Oslo's time zone.

// A phone that can read what is sent to it.
function phone(name = 'phone') {
  const pair = createECDH('prime256v1'), auth = randomBytes(16);
  pair.generateKeys();
  const endpoint = `https://push.example/${name}`;
  return {
    endpoint, subscription: { endpoint, keys: { p256dh: pair.getPublicKey('base64url'), auth: auth.toString('base64url') } },
    read(body) {
      const bytes = Buffer.from(body), salt = bytes.subarray(0, 16), theirs = bytes.subarray(21, 86), rest = bytes.subarray(86);
      assert.deepEqual([bytes.readUInt32BE(16), bytes[20]], [4096, 65]);
      const secret = hkdfSync('sha256', pair.computeSecret(theirs), auth, Buffer.concat([Buffer.from('WebPush: info\0'), pair.getPublicKey(), theirs]), 32);
      const derive = (info, length) => Buffer.from(hkdfSync('sha256', Buffer.from(secret), salt, info, length));
      const open = createDecipheriv('aes-128-gcm', derive('Content-Encoding: aes128gcm\0', 16), derive('Content-Encoding: nonce\0', 12));
      open.setAuthTag(rest.subarray(-16));
      const text = Buffer.concat([open.update(rest.subarray(0, -16)), open.final()]);
      assert.equal(text.at(-1), 2);
      return JSON.parse(text.subarray(0, -1));
    }
  };
}

// The real voice server, with a clock, an alarm and a push service that the test controls.
async function server(t, start) {
  t.mock.timers.enable({ apis: ['Date'], now: at(start) });
  const kept = new Map(), sent = [], cloud = { sent, alarm: null, answer: () => 201 };
  const env = { ALLOWED_ORIGINS: site, PASSCODE: 'sparkle', ATTEMPTS: { limit: async () => ({ success: true }) } };
  const shared = new Shared({ storage: {
    get: async key => structuredClone(kept.get(key)), put: async (key, value) => void kept.set(key, structuredClone(value)),
    setAlarm: async time => void (cloud.alarm = time), deleteAlarm: async () => void (cloud.alarm = null)
  } }, env);
  env.SHARED = { idFromName: name => name, get: () => ({ fetch: (url, options) => shared.fetch(new Request(url, options)) }) };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    sent.push({ url, ...options });
    return new Response(null, { status: await cloud.answer(url) });
  });
  t.mock.method(console, 'error', () => {});
  const ask = async (path, body) => {
    const response = await worker.fetch(new Request(`https://voice.example/${path}`, { method: 'POST', headers: { Origin: site }, body: JSON.stringify({ passcode: 'sparkle', ...body }) }), env);
    return { status: response.status, ...await response.json() };
  };
  let { store } = await ask('shared', {}), revs = {};
  return Object.assign(cloud, {
    ask,
    join: ({ subscription }, timeZone = oslo) => ask('push', { subscription, timeZone }),
    async set(id, value) {
      const { items } = await ask('shared', { store, changes: [{ id, kind: 'reminder', value: value && { text: id, ...value }, rev: revs[id] ?? 0 }] });
      revs = Object.fromEntries(items.map(({ id, rev }) => [id, rev]));
    },
    // Lets time pass, and wakes the server when it asked for it.
    async until(text) {
      while (cloud.alarm !== null && cloud.alarm <= at(text)) {
        t.mock.timers.setTime(Math.max(Date.now(), cloud.alarm));
        cloud.alarm = null;
        await shared.alarm();
      }
      t.mock.timers.setTime(at(text));
    }
  });
}

test('a reminder reaches the phone once, when it is due, and only the phone can read it', async t => {
  const cloud = await server(t, '2026-12-25T12:00'), mine = phone();
  await cloud.set('old', { at: at('2026-12-25T11:59') });
  const { key } = await cloud.join(mine);
  await cloud.set('call', { text: 'Ringe mamma på Ås', at: at('2026-12-25T16:00') });
  await cloud.until('2026-12-25T15:59');
  assert.equal(cloud.sent.length, 0);
  await cloud.until('2026-12-26T16:00');
  assert.equal(cloud.sent.length, 1);
  const [{ url, body, headers }] = cloud.sent;
  assert.equal(url, mine.endpoint);
  assert.deepEqual(mine.read(body), { id: 'call', text: 'Ringe mamma på Ås', at: at('2026-12-25T16:00') });
  const [, head, claims, signature, known] = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(headers.Authorization);
  assert.equal(known, key);
  const { aud, exp, sub } = JSON.parse(Buffer.from(claims, 'base64url'));
  assert.deepEqual([aud, sub, exp - at('2026-12-25T16:00') / 1000], ['https://push.example', site, 12 * 3600]);
  const open = await webcrypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, open, Buffer.from(signature, 'base64url'), Buffer.from(`${head}.${claims}`)));
});

test('moving, ticking off and "again in ten minutes" are followed', async t => {
  const cloud = await server(t, '2026-12-25T12:00'), mine = phone();
  await cloud.join(mine);
  await cloud.set('moved', { at: at('2026-12-25T13:00') });
  await cloud.set('done', { at: at('2026-12-25T13:00') });
  await cloud.set('moved', { at: at('2026-12-25T14:00') });
  await cloud.set('done', null);
  await cloud.until('2026-12-25T13:30');
  assert.equal(cloud.sent.length, 0);
  await cloud.until('2026-12-25T14:01');
  await cloud.set('moved', { at: at('2026-12-25T14:11') });
  await cloud.until('2026-12-25T15:00');
  assert.deepEqual(cloud.sent.map(({ body }) => mine.read(body).at), [at('2026-12-25T14:00'), at('2026-12-25T14:11')]);
  assert.equal(cloud.alarm, null);
});

test('one that repeats keeps coming, also when nobody opens Glint', async t => {
  const cloud = await server(t, '2026-12-24T12:00'), mine = phone();  // A Thursday.
  await cloud.join(mine);
  await cloud.set('bins', { at: at('2026-12-24T16:00'), repeat: 'weekdays' });
  await cloud.until('2026-12-29T17:00');
  assert.deepEqual(cloud.sent.map(({ body }) => mine.read(body).at), ['24', '25', '28', '29'].map(day => at(`2026-12-${day}T16:00`)));
});

test('it tries again when a push service is down, and forgets a device that is gone', async t => {
  const cloud = await server(t, '2026-12-25T12:00'), mine = phone(), old = phone('old');
  await cloud.join(mine);
  await cloud.join(old);
  await cloud.set('call', { at: at('2026-12-25T13:00') });
  cloud.answer = url => url === old.endpoint ? 410 : cloud.sent.length < 4 ? 503 : 201;
  await cloud.until('2026-12-25T14:30');
  assert.deepEqual(cloud.sent.map(({ url }) => url.split('/').at(-1)), ['phone', 'old', 'phone', 'phone']);
  // An hour later, there is no point.
  cloud.answer = () => 503;
  await cloud.set('later', { at: at('2026-12-25T15:00') });
  await cloud.until('2026-12-25T20:00');
  assert.ok(cloud.sent.length >= 60 && cloud.sent.length <= 65, cloud.sent.length);
  assert.equal(cloud.alarm, null);
});

test('a reminder that changes while others are being sent is not lost', async t => {
  const cloud = await server(t, '2026-12-25T12:00'), mine = phone();
  await cloud.join(mine);
  await cloud.set('a', { at: at('2026-12-25T13:00') });
  cloud.answer = async () => {
    cloud.answer = () => 201;
    await cloud.set('b', { at: at('2026-12-25T13:05') });
    return 201;
  };
  await cloud.until('2026-12-25T14:00');
  assert.deepEqual(cloud.sent.map(({ body }) => mine.read(body).id), ['a', 'b']);
});

test('a device can leave, and nonsense is refused', async t => {
  const cloud = await server(t, '2026-12-25T12:00'), mine = phone(), { subscription } = mine;
  await cloud.join(mine);
  await cloud.set('call', { at: at('2026-12-25T13:00') });
  assert.equal((await cloud.ask('push', { remove: mine.endpoint })).status, 200);
  await cloud.until('2026-12-25T14:00');
  assert.equal(cloud.sent.length, 0);
  for (const bad of [{ subscription: 'x' }, { subscription, timeZone: 'Mars/Base' }, { subscription }, { subscription: { ...subscription, endpoint: 'http://push.example' }, timeZone: oslo },
    { subscription: { ...subscription, keys: { p256dh: 'AAAA', auth: 'AAAA' } }, timeZone: oslo }]) assert.equal((await cloud.ask('push', bad)).status, 400);
  assert.equal((await cloud.ask('push', { passcode: 'guess' })).status, 401);
});

test('repeats come at the same time as on the page, also when the clocks change', () => {
  for (const repeat of ['daily', 'weekdays', 'weekly'])
    for (const start of ['2026-03-26T02:30', '2026-03-28T08:00', '2026-10-23T02:30', '2026-10-24T16:00', '2026-12-31T23:59'])
      assert.equal(following(at(start), repeat, oslo), page.following(at(start), repeat), `${repeat} from ${start}`);
  assert.equal(following(Date.UTC(2026, 9, 31, 12), 'daily', 'America/New_York'), Date.UTC(2026, 10, 1, 13));
});

test('the next one is found however long ago it began', () => {
  const now = at('2026-12-25T16:20'), daily = { at: at('2019-06-01T16:00'), repeat: 'daily' };
  assert.deepEqual(rings(daily, 0, now, oslo), { due: at('2026-12-25T16:00'), next: at('2026-12-26T16:00') });
  assert.deepEqual(rings(daily, at('2026-12-25T16:00'), now, oslo), { next: at('2026-12-26T16:00') });
  assert.deepEqual(rings({ at: at('2026-12-25T16:00'), again: now + 10 * minute, repeat: 'daily' }, 0, now, oslo), { next: now + 10 * minute });
  assert.deepEqual(rings({ at: at('2026-12-25T12:00') }, 0, now, oslo), {});
});
