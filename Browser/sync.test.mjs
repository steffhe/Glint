// Run with: npm test --prefix Server
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { Shared } from '../Server/worker.js';
import { Sync } from './wwwroot/sync.js';
import { livelier } from './wwwroot/chess.js';

const site = 'https://steffhe.github.io';

// The real voice server, with a stand-in for Cloudflare's storage.
function server() {
  const kept = new Map();
  const shared = new Shared({ storage: { get: async key => structuredClone(kept.get(key)), put: async (key, value) => void kept.set(key, structuredClone(value)) } });
  const env = { ALLOWED_ORIGINS: site, PASSCODE: 'sparkle', ATTEMPTS: { limit: async () => ({ success: true }) },
    SHARED: { idFromName: name => name, get: () => ({ fetch: (url, options) => shared.fetch(new Request(url, options)) }) } };
  const ask = (url, { body }) => worker.fetch(new Request(url, { method: 'POST', headers: { Origin: site }, body }), env);
  return { kept, env, ask, send: async body => (await ask('https://voice.example/shared', { body: JSON.stringify({ passcode: 'sparkle', ...body }) })).json() };
}

// A browser with its own storage and clock.
function device(cloud, saved = {}) {
  const kept = new Map(Object.entries({ 'glint-passcode': 'sparkle', ...saved }).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]));
  const store = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value), removeItem: key => void kept.delete(key) };
  let now = 0;
  const changed = [], self = {
    kept, changed, online: true, during: null,
    read: key => JSON.parse(kept.get(`glint-${key}`) ?? 'null'), write: (key, value) => kept.set(`glint-${key}`, JSON.stringify(value)),
    texts: key => (self.read(key) ?? []).map(({ text }) => text),
    // Lets two minutes pass, a second at a time.
    async pass(seconds = 120) { for (let i = 0; i < seconds; i++) { now += 1000; await sync.tick(); } }
  };
  const sync = self.sync = new Sync({
    server: 'https://voice.example/', prefer: livelier, store, now: () => now, hidden: () => false, onChange: kinds => changed.push(...kinds),
    ask: async (...how) => {
      if (!self.online) throw new TypeError('offline');
      const answer = await cloud.ask(...how);
      self.during?.();
      self.during = null;
      return answer;
    }
  });
  return self;
}

const todo = (id, text = id) => ({ id, text });

test('what each device had before is kept, and the same thing is not there twice', async () => {
  const cloud = server();
  const phone = device(cloud, { 'glint-todo': [todo('a', 'Milk'), todo('b', 'Bread')], 'glint-notes': [todo('n2', 'New'), todo('n1', 'Old')], 'glint-reminders': [{ id: 'r', text: 'Call', at: 5, repeat: 'daily' }] });
  const computer = device(cloud, { 'glint-todo': [todo('c', 'Milk'), todo('d', 'Lamp')], 'glint-notes': [todo('n3', 'Third')], 'glint-reminders': [{ id: 's', text: 'Call', at: 5, repeat: 'daily' }, { id: 't', text: 'Call', at: 6 }] });
  await phone.pass();
  await computer.pass();
  await phone.pass();
  assert.deepEqual(phone.texts('todo'), ['Milk', 'Bread', 'Lamp']);
  assert.deepEqual(phone.texts('notes'), ['Third', 'New', 'Old']);
  assert.deepEqual(phone.read('reminders').map(({ at }) => at).sort(), [5, 6]);
  for (const key of ['todo', 'notes', 'reminders']) assert.deepEqual(computer.read(key), phone.read(key));
  assert.ok(phone.sync.settled);
});

test('adding, changing and deleting reach the other device', async () => {
  const cloud = server(), phone = device(cloud, { 'glint-reminders': [{ id: 'r', text: 'Call', at: 5 }] }), computer = device(cloud);
  await phone.pass();
  await computer.pass();
  assert.deepEqual(computer.changed, ['reminder']);
  computer.write('reminders', [{ id: 'r', text: 'Call', at: 9, again: 10, repeat: 'weekly' }]);
  computer.write('todo', [todo('x')]);
  await computer.pass(3);
  await phone.pass(31);
  assert.deepEqual(phone.read('reminders'), [{ id: 'r', text: 'Call', at: 9, again: 10, repeat: 'weekly' }]);
  phone.write('reminders', []);
  phone.write('todo', []);
  await phone.pass(8);
  await computer.pass(31);
  assert.deepEqual([computer.read('reminders'), computer.read('todo')], [[], []]);
});

test('a device that has been asleep brings nothing back and undoes nothing', async () => {
  const cloud = server(), phone = device(cloud, { 'glint-reminders': [{ id: 'a', text: 'Bins', at: 1, repeat: 'weekly' }, { id: 'b', text: 'Water', at: 1, repeat: 'daily' }] }), computer = device(cloud);
  await phone.pass();
  await computer.pass();
  phone.write('reminders', [{ id: 'b', text: 'Water the roses', at: 1, repeat: 'daily' }]);
  await phone.pass();
  // Both roll on by themselves when it wakes.
  computer.write('reminders', computer.read('reminders').map(each => ({ ...each, at: 8 })));
  await computer.pass();
  assert.deepEqual(computer.read('reminders'), [{ id: 'b', text: 'Water the roses', at: 1, repeat: 'daily' }]);
});

test('a note changed on two devices is kept in both versions', async () => {
  const cloud = server(), phone = device(cloud, { 'glint-notes': [todo('n', 'Key')] }), computer = device(cloud);
  await phone.pass();
  await computer.pass();
  computer.online = false;
  phone.write('notes', [todo('n', 'Key under the mat')]);
  computer.write('notes', [todo('n', 'Key in the shed')]);
  await phone.pass();
  await computer.pass();
  computer.online = true;
  await computer.pass();
  await phone.pass();
  assert.deepEqual(phone.texts('notes').sort(), ['Key in the shed', 'Key under the mat']);
  assert.deepEqual(computer.read('notes'), phone.read('notes'));
});

test('what you do while an answer is on its way is not lost', async () => {
  const cloud = server(), phone = device(cloud, { 'glint-todo': [todo('a'), todo('b')] });
  await phone.pass();
  phone.write('todo', [todo('a'), todo('b'), todo('c')]);
  phone.during = () => phone.write('todo', [todo('b'), todo('d')]);
  await phone.pass();
  const computer = device(cloud);
  await computer.pass();
  assert.deepEqual(phone.texts('todo'), ['b', 'd']);
  assert.deepEqual(computer.texts('todo'), ['b', 'd']);
});

test('a storage that starts over does not empty the devices', async () => {
  const cloud = server(), phone = device(cloud, { 'glint-todo': [todo('a')] });
  await phone.pass();
  cloud.kept.clear();
  await phone.pass();
  assert.deepEqual(phone.texts('todo'), ['a']);
  assert.equal(cloud.kept.get('shared').items.length, 1);
});

test('a game goes on elsewhere once Glint has answered, and the record adds up', async () => {
  const cloud = server(), game = (played, more) => ({ level: 1, side: 1, played: played.split(' '), ...more });
  const phone = device(cloud, { 'glint-chess': game('e2e4 e7e5'), 'glint-chess-record': { 1: [2, 1, 0] } });
  // A finished game gives way to one that is under way, however long it was.
  const computer = device(cloud, { 'glint-chess': { ...game('f2f3 e7e5 g2g4 d8h4'), side: -1 }, 'glint-chess-record': { 1: [1, 0, 0], 2: [0, 0, 1] } });
  await computer.pass();
  await phone.pass();
  await computer.pass();
  assert.deepEqual(computer.read('chess').played, ['e2e4', 'e7e5']);
  assert.deepEqual(Object.values(computer.read('chess-others')), [{ 1: [2, 1, 0] }]);
  assert.deepEqual(Object.values(phone.read('chess-others')), [{ 1: [1, 0, 0], 2: [0, 0, 1] }]);
  assert.deepEqual(phone.read('chess-record'), { 1: [2, 1, 0] });

  computer.changed.length = 0;
  phone.write('chess', game('e2e4 e7e5 g1f3', { wait: true }));
  await phone.pass();
  await computer.pass();
  assert.deepEqual(computer.changed, []);
  assert.equal(phone.read('chess').played.length, 3);
  phone.write('chess', game('e2e4 e7e5 g1f3 b8c6'));
  await phone.pass();
  await computer.pass();
  assert.equal(computer.read('chess').played.length, 4);
  assert.deepEqual(computer.changed, ['chess']);
});

test('without the passcode everything stays here', async t => {
  t.mock.method(console, 'warn', () => {});
  const cloud = server(), phone = device(cloud, { 'glint-passcode': 'wrong', 'glint-todo': [todo('a')] });
  await phone.pass();
  assert.equal(phone.kept.has('glint-passcode'), false);
  assert.deepEqual([phone.texts('todo'), cloud.kept.size, phone.sync.settled], [['a'], 0, true]);
});

test('it asks now and then, and rests when an older voice server answers', async () => {
  let asked = 0;
  const cloud = server(), ask = cloud.ask;
  cloud.ask = (...how) => { asked++; return ask(...how); };
  const phone = device(cloud, { 'glint-todo': [todo('a')] });
  await phone.pass(300);
  assert.ok(asked >= 9 && asked <= 13, asked);
  asked = 0;
  cloud.ask = async () => { asked++; return Response.json({ token: 'auth_tokens/abc' }); };
  await phone.pass(300);
  assert.equal(asked, 1);
  assert.deepEqual(phone.texts('todo'), ['a']);
});

test('the server refuses what it does not know', async () => {
  const cloud = server(), { store } = await cloud.send({});
  const good = { id: 'a', kind: 'todo', value: { text: 'Milk' }, rev: 0 };
  const bad = [null, { ...good, id: '../x' }, { ...good, kind: 'constructor' }, { ...good, value: { text: 'x'.repeat(501) } }, { ...good, value: { text: 'x', html: 1 } },
    { ...good, value: [] }, { ...good, rev: 3 }, { id: 'c', kind: 'chess', value: { level: 9, side: 1, played: [] }, rev: 0 }, { id: 'r', kind: 'reminder', value: { text: 'x', at: '5' }, rev: 0 }];
  assert.deepEqual((await cloud.send({ store, changes: bad })).items, []);
  assert.equal((await cloud.send({ store: 'another', changes: [good] })).items.length, 0);
  const { version, items } = await cloud.send({ store, changes: [good, good] });
  assert.deepEqual(items, [{ ...good, rev: 1 }]);
  assert.equal('items' in await cloud.send({ store, version }), false);
  const { env } = cloud;
  const elsewhere = await worker.fetch(new Request('https://voice.example/shared', { method: 'POST', headers: { Origin: 'https://evil.example' }, body: '{"passcode":"sparkle"}' }), env);
  assert.equal(elsewhere.status, 403);
  const guessed = await worker.fetch(new Request('https://voice.example/shared', { method: 'POST', headers: { Origin: site }, body: '{"passcode":"guess"}' }), env);
  assert.equal(guessed.status, 401);
});
