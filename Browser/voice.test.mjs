// Run with: npm test --prefix Server
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voice, date, forecast } from './wwwroot/voice.js';
import worker from '../Server/worker.js';

// Stands in for the widgets. Everything answers, unless a test takes something away.
function glint(more = {}) {
  const went = [], todos = ['Ringe Ola'], now = Date.now();
  const actions = voice({
    go: (...at) => went.push(at.filter(part => part != null).join(' ')),
    timer: {
      fresh: true, end: null, state: { timer: 'off', seconds_left: 0 },
      set(length) { this.length = length; Object.assign(this, { fresh: false, end: now + length, state: { timer: 'running', seconds_left: length / 1000 } }); },
      extend(by) { this.set(this.length + by); }, reset() { this.fresh = true; this.state = { timer: 'off', seconds_left: 0 }; },
    },
    calendar: {
      state: 'ready', pick(day) { this.day = day; }, latest: async () => undefined, events: { between: () => [] },
      listed() { return [{ title: 'Tannlege', start: new Date(2026, 11, 24, 10), end: new Date(2026, 11, 24, 11), calendar: 'google' }]; },
    },
    today: {
      open: todos, add: text => todos.push(text), finish: text => text === 'Ola', stop: null, station: { name: 'Oslo S' },
      latest: async () => [
        { at: new Date(now - 60000), line: 'L1', to: 'Gone', mode: 'rail', live: true, cancelled: false },
        { at: new Date(now + 400000), line: 'L2', to: 'Ski', mode: 'rail', live: true, cancelled: true }],
    },
    youtube: { found: [{ name: 'Lava' }], look: async () => undefined },
    memory: {
      talks: 2, load: async () => undefined, about: kind => [{ number: 7, kind, text: 'Liker kaffe', at: now }],
      remember: async text => text ? { number: 8 } : { problem: 'Empty.' }, forget: async numbers => ({ forgot: numbers.includes(7) ? 1 : 0 }),
    },
    github: { data: { builds: [{ repo: 'a', title: 'b', state: 'success', url: 'x' }], pulls: [] }, facts: { contributions_today: 1 }, latest: async () => undefined },
    ...more,
  });
  return { actions, went, todos };
}

test('every view and action that Gemini knows exists', async () => {
  let sent;
  const original = globalThis.fetch;
  globalThis.fetch = async (_, { body }) => { sent = JSON.parse(body); return Response.json({ name: 'token' }); };
  try {
    await worker.fetch(new Request('https://voice.example/', {
      method: 'POST', headers: { Origin: 'https://a.example' }, body: '{"passcode":"sparkle"}',
    }), { ALLOWED_ORIGINS: 'https://a.example', MODEL: 'm', GEMINI_API_KEY: 'k', PASSCODE: 'sparkle', ATTEMPTS: { limit: async () => ({ success: true }) } });
  } finally { globalThis.fetch = original; }
  const [feeling, ...known] = sent.bidiGenerateContentSetup.tools[0].functionDeclarations;
  assert.equal(feeling.name, 'show_feeling');
  const { actions, went } = glint();
  for (const { name, behavior, parameters } of known) {
    assert.equal(behavior, undefined, 'Gemini must wait for the answer');
    assert.notEqual((await actions(name, {})).problem, 'Glint can not do that.');
    for (const view of name === 'open_view' ? parameters.properties.view.enum : []) {
      const before = went.length;
      assert.notEqual((await actions(name, { view })).problem, 'There is no such view.', view);
      assert.ok(went.length > before, view);
    }
  }
});

test('unknown names from the model do nothing', async () => {
  const { actions, went } = glint();
  for (const [name, args] of [['constructor', {}], ['open_view', { view: 'toString' }], ['open_view', undefined], ['play_music', {}]])
    assert.ok((await actions(name, args)).problem);
  assert.deepEqual(went, []);
});

test('trains that left are skipped, and a missing stop is explained', async () => {
  const { actions, went } = glint();
  const { from, departures } = await actions('open_view', { view: 'trains' });
  assert.equal(from, 'Oslo S');
  assert.equal(departures.length, 1);
  assert.equal(departures[0].in_minutes, 6);
  assert.equal(departures[0].cancelled, true);
  assert.match((await actions('open_view', { view: 'departures' })).problem, /No stop/);
  assert.deepEqual(went, ['today 0', 'today 2']);
});

test('the morning brief has the weather, events, trains and to-dos', async () => {
  const { actions, went } = glint();
  const brief = await actions('morning_brief', {});
  assert.match(brief.weather.problem, /No stop/);
  assert.deepEqual(brief.events_today, []);
  assert.equal(brief.next_departures.from, 'Oslo S');
  assert.equal(brief.next_departures.departures[0].line, 'L2');
  assert.deepEqual(brief.todos, ['Ringe Ola']);
  assert.deepEqual(went, ['today 1']);
});

test('without a train station, the brief uses the stop', async () => {
  const asked = [], now = Date.now();
  const { actions } = glint({ today: {
    open: [], stop: { name: 'Jernbanetorget' }, station: null,
    latest: async what => {
      asked.push(what);
      return what === 'calls' ? [{ at: new Date(now + 400000), line: '17', to: 'Grefsen', mode: 'tram', live: true, cancelled: false }] : null;
    },
  } });
  const brief = await actions('morning_brief', {});
  assert.equal(brief.next_departures.departures[0].line, '17');
  assert.match(brief.weather.problem, /did not answer/);
  assert.deepEqual(asked.sort(), ['calls', 'weather']);
});

test('one slow service does not hold back the brief', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { actions } = glint({ calendar: { state: 'asking', latest: () => new Promise(() => {}) } });
  const asked = actions('morning_brief', {});
  t.mock.timers.tick(5000);
  const brief = await asked;
  assert.match(brief.events_today.problem, /did not answer/);
  assert.equal(brief.next_departures.departures.length, 1);
});

test('events are listed from the day asked for', async () => {
  const { actions } = glint();
  const answer = await actions('open_view', { view: 'events', date: '2026-12-24' });
  assert.match(answer.from, /24 December/);
  assert.equal(answer.events[0].from, '10:00');
  assert.equal('calendar' in answer.events[0], false);
  assert.equal(date('2026-02-31'), null);
  assert.equal(date('tomorrow'), null);
});

test('timers need a sensible length', async () => {
  const { actions } = glint();
  assert.ok((await actions('set_timer', { action: 'start' })).problem);
  assert.ok((await actions('set_timer', { action: 'start', minutes: 500 })).problem);
  assert.ok((await actions('set_timer', { action: 'pause' })).problem);
  assert.equal((await actions('set_timer', { action: 'start', minutes: 1, seconds: 30 })).seconds_left, 90);
  assert.equal((await actions('set_timer', { action: 'add', minutes: 1 })).seconds_left, 150);
  assert.equal((await actions('set_timer', { action: 'stop' })).timer, 'off');
});

test('to-dos are added, and one that is not found gives the list', async () => {
  const { actions } = glint();
  assert.deepEqual((await actions('change_todo', { action: 'add', text: ' Melk ' })).todos, ['Ringe Ola', 'Melk']);
  assert.equal((await actions('change_todo', { action: 'finish', text: 'Ola' })).problem, undefined);
  assert.deepEqual((await actions('change_todo', { action: 'finish', text: 'x' })).todos, ['Ringe Ola', 'Melk']);
  assert.ok((await actions('change_todo', { action: 'add', text: '' })).problem);
});

test('Glint says it remembers or forgets only when that is so', async () => {
  const { actions, went } = glint();
  assert.deepEqual(await actions('remember', { text: 'Heter Kari' }), { saved: true, number: 8 });
  assert.ok((await actions('remember', {})).problem);
  assert.deepEqual(await actions('forget', { numbers: [7] }), { forgotten: 1 });
  for (const numbers of [[9], [], ['all'], undefined]) assert.ok((await actions('forget', { numbers })).problem);
  assert.equal((await actions('open_view', { view: 'conversations' })).notes[0].number, 7);
  assert.deepEqual(went, ['memory 2']);
});

test('nothing about the music goes to Gemini', async () => {
  assert.deepEqual(await glint().actions('open_view', { view: 'music' }), { note: 'The music is controlled by touch only.' });
});

test('the forecast covers today and tomorrow', () => {
  const now = new Date(2026, 11, 23, 9, 30);
  const hours = Array.from({ length: 60 }, (_, i) => ({ at: new Date(2026, 11, 23, 9 + i), temperature: i < 15 ? 5 : -i / 10, symbol: i < 15 ? 'rain' : 'snow' }));
  assert.deepEqual(forecast(hours, now), {
    now: { text: 'Rain', temperature: 5 }, rest_of_today: { low: -1, high: 5 }, tomorrow: { text: 'Snow', low: -4, high: -1 },
  });
});
