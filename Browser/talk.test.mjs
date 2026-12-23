// Run with: npm test --prefix Server
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Talk } from './wwwroot/talk.js';

const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

// A written conversation with stand-ins for the voice server and Gemini.
function begin(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1e12 });
  t.mock.method(console, 'warn', () => {});
  const all = { asked: [], sent: [], events: [], refuse: 0 };
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    all.asked.push(JSON.parse(body));
    return all.refuse-- > 0 ? Response.json({ error: 'quota' }, { status: 503 }) : Response.json({ token: 't', model: 'm' });
  });
  const original = globalThis.WebSocket;
  t.after(() => { globalThis.WebSocket = original; });
  globalThis.WebSocket = class {
    constructor() { all.socket = this; queueMicrotask(() => this.onopen()); }
    send(text) {
      const message = JSON.parse(text);
      if (message.setup) this.say({ setupComplete: {}, sessionResumptionUpdate: { resumable: true, newHandle: 'h' } });
      else all.sent.push(message.realtimeInput?.text ?? 'answer');
    }
    say(message) { this.onmessage?.({ data: JSON.stringify(message) }); }
    close() {}
  };
  all.talk = new Talk('https://voice.test/', 'sparkle', {
    voice: false, onWords() {}, onHeard() {}, onFeeling() {}, onAction: async () => ({ done: true }),
    onPause: (...how) => all.events.push(how), onEnd: reason => all.events.push(reason),
  });
  all.limit = () => all.socket.onclose({ code: 1011, reason: 'You exceeded your current quota' });
  // Real time passes for fetch's answers, which take more than one turn of the event loop.
  all.wait = async ms => { t.mock.timers.tick(ms); for (let i = 0; i < 5; i++) { await new Promise(setImmediate); await settle(); } };
  return all;
}

test('the free limit gives a break, and what was written is asked again', async t => {
  const all = begin(t);
  await all.talk.start();
  assert.equal(all.asked[0].careful, false);
  all.socket.say({ sessionResumptionUpdate: { resumable: true, newHandle: 'h' } });
  all.talk.write('Hei');
  all.refuse = 1;
  all.limit();
  assert.deepEqual(all.events, [[true]]);
  await all.wait(20000);
  assert.deepEqual(all.events, [[true]], 'Still refused');
  await all.wait(20000);
  assert.deepEqual(all.events, [[true], [false, true]]);
  assert.deepEqual(all.sent, ['Hei', 'Hei']);
  assert.deepEqual(all.asked.at(-1), { passcode: 'sparkle', handle: 'h', careful: true });
  all.talk.stop();
});

test('an action is not carried out twice after a break', async t => {
  const all = begin(t);
  await all.talk.start();
  all.talk.write('Add milk');
  all.socket.say({ toolCall: { functionCalls: [{ id: '1', name: 'change_todo', args: {} }] } });
  await all.wait(0);
  all.limit();
  await all.wait(20000);
  await all.wait(2500);
  assert.deepEqual(all.sent.slice(0, 2), ['Add milk', 'answer']);
  assert.match(all.sent[2], /^\(A note from the page/);
  all.talk.stop();
});

test('a limit that stays ends the conversation', async t => {
  const all = begin(t);
  await all.talk.start();
  all.refuse = 9;
  all.limit();
  for (const wait of [20000, 20000, 25000]) await all.wait(wait);
  assert.deepEqual(all.events, [[true], 'quota']);
  assert.equal(all.asked.length, 4);
});

test('ending the conversation during a break asks for nothing more', async t => {
  const all = begin(t);
  await all.talk.start();
  all.limit();
  all.talk.stop();
  await all.wait(65000);
  assert.deepEqual(all.events, [[true], undefined]);
  assert.equal(all.asked.length, 1);
});

test('a limit already at the start is waited out too', async t => {
  const all = begin(t);
  all.refuse = 1;
  all.talk.write('Hei');
  const started = all.talk.start();
  await all.wait(0);
  assert.deepEqual(all.events, [[true]]);
  await all.wait(20000);
  await started;
  assert.deepEqual(all.sent, ['Hei']);
  all.talk.stop();
});
