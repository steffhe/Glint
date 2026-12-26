// Run with: npm test --prefix Server
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voice, date, forecast, nextDay } from './wwwroot/voice.js';
import worker from '../Server/worker.js';

// Stands in for the widgets. Everything answers, unless a test takes something away.
function glint(more = {}) {
  const changed = [], reminder = { text: 'Ringe mamma', at: 1 };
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
    github: { below: 2, data: { builds: [{ repo: 'a', title: 'b', state: 'success', url: 'x' }], pulls: [] }, facts: { contributions_today: 1 }, latest: async () => undefined },
    notes: {
      below: 1, open: [reminder], notes: [{ text: 'Nøkkelen ligger under matta' }], tell: ({ text, at }) => ({ text, at }), between: () => [{ text: 'Vanne plantene', time: '08:00' }], today: () => [{ text: 'Ringe mamma', time: '16:00' }],
      find: (list, text) => list.find(each => text && each.text.includes(text)) ?? null, add: (text, at) => ({ reminder: { text, at } }),
      write: text => text ? {} : { problem: 'Empty.' }, erase: note => changed.push(['erase', note.text]),
      ...Object.fromEntries(['tick', 'remove', 'postpone', 'change'].map(name => [name, (...args) => changed.push([name, ...args.slice(1)])])),
    },
    leave: () => true, game: { tell: () => ({ level: 'Easy', turn: 'the person' }) },
    camera: async open => { changed.push(['camera', open]); return ''; },
    ...more,
  });
  return { actions, went, todos, changed };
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
  assert.equal(brief.reminders_today[0].time, '16:00');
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

test('a good night gives the next day, and then night', async () => {
  const left = [], asked = [], hours = Array.from({ length: 60 }, (_, hour) => ({ at: new Date(Date.now() + (hour - 1) * 3600000), temperature: 5, symbol: 'rain' }));
  const { actions, went } = glint({
    leave: how => left.push(how) > 0,
    calendar: { state: 'ready', latest: async () => undefined, events: { between: (from, to) => {
      asked.push(from, to);
      return [{ title: 'Tannlege', start: new Date(from.getTime() + 36000000), end: new Date(from.getTime() + 39600000) }];
    } } },
    today: { stop: { name: 'Oslo S' }, latest: async () => hours },
  });
  const brief = await actions('evening_brief', { good_night: true });
  assert.deepEqual(asked, [nextDay(), new Date(nextDay().getFullYear(), nextDay().getMonth(), nextDay().getDate() + 1)]);
  assert.equal(brief.events[0].title, 'Tannlege');
  assert.deepEqual(brief.weather, { place: 'Oslo S', text: 'Rain', low: 5, high: 5 });
  assert.equal(brief.reminders[0].time, '08:00');
  assert.match(brief.night_mode, /by itself/);
  assert.deepEqual(left, [{ night: true, canWait: true }]);
  assert.deepEqual(went, ['today 1']);
  // Asking about tomorrow is no good night.
  assert.equal('night_mode' in await actions('evening_brief', { good_night: false }), false);
  assert.equal(left.length, 1);
  await actions('end_conversation', { good_night: true });
  await actions('end_conversation', {});
  assert.deepEqual(left.slice(1), [{ night: true }, { night: false }]);
});

test('after midnight, the next day has already begun', () => {
  assert.deepEqual(nextDay(new Date(2026, 11, 26, 23, 30)), new Date(2026, 11, 27));
  assert.deepEqual(nextDay(new Date(2026, 11, 27, 0, 30)), new Date(2026, 11, 27));
  assert.deepEqual(nextDay(new Date(2026, 11, 31, 22)), new Date(2027, 0, 1));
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

test('reminders need a time, and are found by their words', async () => {
  const { actions, went, changed } = glint();
  const { saved } = await actions('change_reminder', { action: 'add', text: 'Ta ut søpla', in_minutes: 20 });
  assert.ok(Math.abs(saved.at - Date.now() - 20 * 60000) < 1000);
  assert.match((await actions('change_reminder', { action: 'add', text: 'Ta ut søpla' })).problem, /time is missing/);
  assert.equal((await actions('change_reminder', { action: 'finish', text: 'pappa' })).reminders.length, 1);
  assert.deepEqual(changed, []);
  await actions('change_reminder', { action: 'move', text: 'mamma', in_minutes: 10 });
  await actions('change_reminder', { action: 'move', text: 'mamma', time: '17:30' });
  await actions('change_reminder', { action: 'finish', text: 'mamma' });
  await actions('change_reminder', { action: 'delete', text: 'mamma' });
  assert.deepEqual(changed.map(([name]) => name), ['postpone', 'change', 'tick', 'remove']);
  assert.ok((await actions('change_reminder', { action: 'explode', text: 'mamma' })).problem);
  assert.deepEqual([...new Set(went)], ['notes 0']);
});

test('notes are written down, and only the one meant is deleted', async () => {
  const { actions, changed } = glint();
  assert.deepEqual(await actions('change_note', { action: 'add', text: 'Kode' }), { saved: true });
  assert.ok((await actions('change_note', { action: 'add' })).problem);
  assert.ok((await actions('change_note', { action: 'delete', text: 'x' })).notes);
  assert.deepEqual(await actions('change_note', { action: 'delete', text: 'matta' }), { deleted: 'Nøkkelen ligger under matta' });
  assert.equal(changed.length, 1);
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

test('the camera opens and closes, and says why when it can not', async () => {
  const { actions, changed } = glint();
  assert.equal((await actions('use_camera', { action: 'open' })).opened, true);
  assert.deepEqual(await actions('use_camera', { action: 'close' }), { closed: true });
  assert.deepEqual(changed, [['camera', true], ['camera', false]]);
  const blocked = glint({ camera: async () => 'Camera blocked.' });
  assert.deepEqual(await blocked.actions('use_camera', { action: 'open' }), { problem: 'Camera blocked.' });
  assert.ok((await actions('use_camera', {})).problem);
});
