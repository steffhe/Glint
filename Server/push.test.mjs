// Run with: npm test --prefix Server
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, hkdfSync, randomBytes, webcrypto } from 'node:crypto';
import worker, { Agents, Shared } from './worker.js';
import { following, rings } from './push.js';
import { reportKey } from './agents.js';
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
  const kept = new Map(), sent = [], cloud = { sent, alarm: null, answer: () => 201, world: url => { throw new Error(`Nobody should ask ${url}`); } };
  const env = cloud.env = { ALLOWED_ORIGINS: site, PASSCODE: 'sparkle', ATTEMPTS: { limit: async () => ({ success: true }) } };
  const desk = new Map(), sessions = new Agents({ storage: { get: async key => structuredClone(desk.get(key)), put: async (key, value) => void desk.set(key, structuredClone(value)) } });
  env.AGENTS = { idFromName: name => name, get: () => ({ fetch: (url, options) => sessions.fetch(new Request(url, options)) }) };
  const shared = new Shared({ storage: {
    get: async key => structuredClone(kept.get(key)), put: async (key, value) => void kept.set(key, structuredClone(value)),
    setAlarm: async time => void (cloud.alarm = time), deleteAlarm: async () => void (cloud.alarm = null)
  } }, env);
  env.SHARED = { idFromName: name => name, get: () => ({ fetch: (url, options) => shared.fetch(new Request(url, options)) }) };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    // Calendars, GitHub and Entur.
    const other = !String(url).startsWith('https://push.example/');
    if (other) return cloud.world(String(url), options);
    sent.push({ url, at: new Date().toTimeString().slice(0, 5), ...options });
    return new Response(null, { status: await cloud.answer(url) });
  });
  t.mock.method(console, 'error', () => {});
  const ask = async (path, body) => {
    const waits = [];
    const response = await worker.fetch(new Request(`https://voice.example/${path}`, { method: 'POST', headers: { Origin: site }, body: JSON.stringify({ passcode: 'sparkle', ...body }) }), env, { waitUntil: work => waits.push(work) });
    await Promise.all(waits);
    return { status: response.status, ...await response.json() };
  };
  let { store } = await ask('shared', {}), revs = {};
  return Object.assign(cloud, {
    ask,
    join: ({ subscription }, more) => ask('push', { subscription, timeZone: oslo, ...more }),
    // What each notification said, and when.
    told: device => sent.map(({ body, at }) => { const { title, body: text } = device.read(body); return `${at} ${title} | ${text}`; }),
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
  assert.deepEqual(mine.read(body), { id: 'call', kind: 'reminder', title: 'Ringe mamma på Ås', body: 'Reminder · 16:00', at: at('2026-12-25T16:00') });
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
  // Both devices are told at the same time, so either can be first.
  const told = cloud.sent.map(({ url }) => url.split('/').at(-1));
  assert.deepEqual([...told.slice(0, 2).sort(), ...told.slice(2)], ['old', 'phone', 'phone', 'phone']);
  // After an hour, there is no point.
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

test('a meeting is told ten minutes before, also one that is added later', async t => {
  const cloud = await server(t, '2026-12-25T08:00'), mine = phone();
  const event = (id, start, title) => `BEGIN:VEVENT\r\nUID:${id}\r\nDTSTART:${start}\r\nDURATION:PT1H\r\nSUMMARY:${title}\r\nEND:VEVENT\r\n`;
  const all = [event(1, '20261225T090000Z', 'Standup'), event(2, '20261225T090000Z', 'Planning'), event(3, '20261201T113000Z\r\nRRULE:FREQ=DAILY', 'Lunch'), event(4, ';VALUE=DATE:20261225'.slice(1), 'Christmas')];
  let down = false;
  cloud.env.GOOGLE_CALENDAR = 'webcal://calendar.example/secret';
  cloud.world = url => {
    assert.equal(url, 'https://calendar.example/secret');
    return down ? new Response('', { status: 500 }) : new Response(`BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${all.join('')}END:VCALENDAR\r\n`);
  };
  await cloud.join(mine);
  await cloud.until('2026-12-25T09:55');
  assert.deepEqual(cloud.told(mine), ['09:50 Standup and 1 more | Starts at 10:00']);
  all.push(event(5, '20261225T101500Z', 'Call'));
  await cloud.until('2026-12-25T10:30');
  // It is remembered while the calendar doesn't answer.
  down = true;
  await cloud.until('2026-12-25T14:00');
  assert.deepEqual(cloud.told(mine).slice(1), ['11:05 Call | Starts at 11:15', '12:20 Lunch | Starts at 12:30']);
});

test('when to leave follows delays, and a cancelled departure is told', async t => {
  const cloud = await server(t, '2026-12-25T12:00'), mine = phone();
  const aimed = '2026-12-25T14:00:00+01:00', call = { aimedDepartureTime: aimed, expectedDepartureTime: aimed, realtime: true, cancellation: false, destinationDisplay: { frontText: 'Ski' }, serviceJourney: { id: 'L2', line: { publicCode: 'L2', transportMode: 'rail' } } };
  cloud.world = url => {
    assert.equal(url, 'https://api.entur.io/journey-planner/v3/graphql');
    return Response.json({ data: { stopPlace: { estimatedCalls: [call] } } });
  };
  const going = { id: `L2 ${aimed}`, at: at('2026-12-25T14:00'), walk: 20, stop: { id: 'NSR:StopPlace:59872' }, trains: true, line: 'L2', to: 'Ski' };
  await cloud.join(mine, { going: { ...going, stop: { id: '") { secret }' } } });
  assert.equal(cloud.alarm, null);
  await cloud.join(mine, { going });
  await cloud.until('2026-12-25T13:36');
  assert.deepEqual(cloud.told(mine), ['13:35 Leave at 13:40 | L2 to Ski, 14:00']);
  call.expectedDepartureTime = '2026-12-25T14:30:00+01:00';
  await cloud.until('2026-12-25T14:15');
  assert.deepEqual(cloud.told(mine).slice(1), ['14:05 Leave at 14:10 | L2 to Ski, 14:30', '14:10 Leave now | L2 to Ski, 14:30']);
  call.cancellation = true;
  await cloud.until('2026-12-25T15:00');
  assert.deepEqual(cloud.told(mine).slice(3), ['14:16 Cancelled | L2 to Ski, 14:30']);
  assert.equal(cloud.alarm, null);
});

test('a build that fails is told once, but not the ones from before', async t => {
  const cloud = await server(t, '2026-12-25T12:00'), mine = phone();
  let runs = [{ workflow_id: 1, head_sha: 'a', status: 'completed', conclusion: 'failure', html_url: 'https://github.com/a', display_title: 'Old', created_at: '' }];
  cloud.env.GITHUB_TOKEN = 'token';
  cloud.world = url => url.endsWith('/graphql') ? Response.json({ data: { viewer: { login: 's', repositories: { nodes: [{ nameWithOwner: 's/Glint' }] } } } }) : Response.json({ workflow_runs: runs });
  await cloud.join(mine);
  await cloud.until('2026-12-25T12:12');
  assert.equal(cloud.sent.length, 0);
  const run = { ...runs[0], head_sha: 'b', html_url: 'https://github.com/b', display_title: 'New face' };
  runs = [{ ...run, status: 'in_progress', conclusion: null }];
  await cloud.until('2026-12-25T12:17');
  runs = [run];
  await cloud.until('2026-12-25T13:00');
  assert.deepEqual(cloud.told(mine), ['12:20 Build failed | Glint · New face']);
});

test('a coding session that still needs you after a few seconds is told', async t => {
  const cloud = await server(t, '2026-12-25T12:00'), mine = phone();
  await cloud.join(mine);
  const key = await reportKey('sparkle');
  const report = (id, state) => cloud.ask('agents', { passcode: undefined, key, report: { id, tool: 'claude', project: 'Glint', state, at: Date.now() } });
  await report('quick', 'waiting');
  await report('quick', 'working');
  await cloud.until('2026-12-25T12:01');
  assert.equal(cloud.sent.length, 0);
  await report('slow', 'waiting');
  await cloud.until('2026-12-25T12:02');
  await report('slow', 'waiting');
  await cloud.until('2026-12-25T13:00');
  assert.deepEqual(cloud.told(mine), ['12:01 Claude needs you | Glint']);
  assert.equal(cloud.alarm, null);
});

test('only what a device asked for is sent, and nothing else is looked up', async t => {
  const cloud = await server(t, '2026-12-25T12:00'), mine = phone();
  Object.assign(cloud.env, { GITHUB_TOKEN: 'token', GOOGLE_CALENDAR: 'https://calendar.example' });
  await cloud.join(mine, { kinds: ['leave', 'nonsense'] });
  await cloud.set('call', { at: at('2026-12-25T13:00') });
  assert.equal(cloud.alarm, null);
  await cloud.join(mine, { kinds: ['reminder'] });
  await cloud.until('2026-12-25T14:00');
  assert.deepEqual(cloud.told(mine), ['13:00 call | Reminder · 13:00']);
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
