// Run with: npm test --prefix Server
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Focus } from './wwwroot/focus.js';
import { kinds } from './wwwroot/keys.js';
import { address, restore } from './wwwroot/keypad.js';

const minute = 60000;
function clock(length = 5 * minute) {
  return {
    length, left: length, end: null, text: { textContent: '' },
    get fresh() { return !this.end && this.left === this.length; },
    set(length) { this.length = this.left = length; this.end = Date.now() + length; },
    reset(length = this.length) { this.end = null; this.length = this.left = length; }
  };
}
function store() {
  const kept = new Map();
  return { getItem: name => kept.get(name) ?? null, setItem: (name, value) => kept.set(name, value), removeItem: name => kept.delete(name) };
}

test('Focus borrows the timer and gives your own time back', () => {
  const timer = clock(), kept = store(), focus = new Focus(timer, kept);
  focus.start(25);
  assert.deepEqual([focus.on, timer.length], [true, 25 * minute]);
  // A reload in the middle of it.
  const again = new Focus(timer, kept);
  assert.equal(again.on, true);
  timer.reset();
  again.check();
  assert.deepEqual([again.on, timer.length, timer.end], [false, 5 * minute, null]);
  assert.equal(new Focus(clock(), kept).on, false);
});

const all = kinds({});

test('Only web links are allowed', () => {
  assert.equal(address('vg.no'), 'https://vg.no/');
  for (const wrong of ['javascript:alert(1)', 'nothing', '']) assert.equal(address(wrong), null);
});

test('The links from before the keypad are kept, and what is broken becomes an empty key', () => {
  const old = [{ name: 'VG', url: 'https://vg.no/' }, { name: 'Bad', url: 'javascript:alert(1)' }, null];
  const { everyday, developer, coding, links } = restore({ developer: [{ does: 'timer' }, { does: 'unknown' }] }, old, all);
  assert.deepEqual(links.slice(0, 3), [{ does: 'link', ...old[0] }, null, null]);
  assert.deepEqual([everyday, developer, coding, links].map(({ length }) => length), [9, 9, 9, 9]);
  assert.ok(everyday.every(Boolean) && coding.every(Boolean));
  assert.deepEqual(developer.slice(0, 2), [{ does: 'timer' }, null]);
  assert.equal(restore(null, null, all).links[0].name, 'Spotify');
});

test('A train key skips what is cancelled or gone', () => {
  const now = Date.now(), call = (minutes, line, cancelled = false) => ({ at: new Date(now + minutes * minute + 5000), line, to: 'Ski', cancelled, live: true });
  const today = { station: {}, trains: [call(-2, 'L1'), call(3, 'L2', true), call(12, 'L3')] };
  const { train } = kinds({ today });
  assert.deepEqual([train.read({}).value, train.read({}).label], ['12 min', 'L3 Ski']);
  today.trains = [];
  assert.equal(train.read({}).label, 'None soon');
});

test('GitHub keys count reviews apart from your own, and a build key can follow one repository', () => {
  const visited = [], opened = [], url = 'https://github.com/steffhe/Glint/pull/1';
  const github = { below: 2, data: { builds: [{ repo: 'A', title: 'One', state: 'success', url }, { repo: 'B', title: 'Two', state: 'running', url }], pulls: [{ state: 'review', url }, { state: 'open', url }, { state: 'draft', url }] } };
  const { review, pulls, build } = kinds({ github, visit: url => visited.push(url), open: (...where) => opened.push(where) });
  assert.deepEqual([review.read({}).value, pulls.read({}).value], ['1', '2']);
  assert.deepEqual([build.read({ which: '#1' }).label, build.read({ which: 'B' }).state, build.read({ which: '#3' }).label], ['A', 'running', 'No build']);
  review.press({});
  pulls.press({});
  build.press({ which: '#3' });
  assert.deepEqual([visited, opened], [[url], [['github', 2], ['github', 1]]]);
});

test('A session key shows its state, tells how long, and puts away what is done', () => {
  const told = [], cleared = [], began = Date.now() - 3 * minute - 1000, session = { tool: 'claude', name: 'Glint', began };
  const agents = { linked: false, sessions: [], connect: () => told.push('connect'), clear: ({ state }) => cleared.push(state) };
  const { agent, agents: all } = kinds({ agents, tell: text => told.push(text) });
  assert.deepEqual([1, 2, 3, 4].map(place => agent.read({ place }).label), ['Claude', 'Codex', 'Copilot', '']);
  agent.press({ place: 1 });
  Object.assign(agents, { linked: true, sessions: [{ ...session, state: 'waiting' }, { ...session, state: 'done' }] });
  assert.deepEqual([agent.read({ place: 1 }).label, agent.read({ place: 1 }).state, agent.read({ place: 3 }).off, all.read().value], ['Claude · Glint', 'waiting', true, '1']);
  // A free key isn't something to change by accident.
  assert.notEqual(agent.press({ place: 3 }), false);
  for (const place of [1, 2]) agent.press({ place });
  assert.deepEqual([told, cleared], [['connect', 'Claude has needed you in Glint for 3 min'], ['done']]);
});
