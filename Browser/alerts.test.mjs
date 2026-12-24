// Run with: npm test --prefix Server
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Alerts, meetings, leaving, failures } from './wwwroot/alerts.js';

const minute = 60000, now = new Date(2026, 11, 23, 12, 0).getTime();
const at = minutes => new Date(now + minutes * minute);
const event = (minutes, title, allDay = false) => ({ start: at(minutes), title, allDay });
const train = { id: 'L2', line: 'L2', to: 'Ski', at: now + 30 * minute, walk: 10, cancelled: false };
const failed = (url, repo = 'Glint') => ({ url, repo, state: 'failure' });

function setup(saved) {
  const data = { events: [], going: null, builds: null }, news = [], shown = [], kept = new Map(saved);
  const store = { getItem: name => kept.get(name) ?? null, setItem: (name, value) => kept.set(name, value) };
  const alerts = new Alerts({ read: () => data, onChange: alert => shown.push(alert?.title), onNew: ({ title }) => { news.push(title); }, store });
  return { data, news, shown, kept, alerts };
}

test('Speaks up ten minutes before a meeting, but not for whole days', () => {
  assert.deepEqual(meetings([event(10.1, 'Later'), event(-1, 'Begun'), event(0, 'Christmas', true)], now), []);
  const [alert] = meetings([event(10, 'Planning')], now);
  assert.deepEqual([alert.title, alert.text], ['In 10 min', 'Planning']);
  assert.equal(meetings([event(-.5, 'Planning')], now)[0].title, 'Now');
});

test('Joins what begins at the same time, once for each title', () => {
  const found = meetings([event(9, 'Lunch'), event(5, 'Planning'), event(5, 'Planning'), event(5, 'Standup')], now);
  assert.deepEqual(found.map(({ text }) => text), ['Planning and 1 more', 'Lunch']);
});

test('Says when to leave, and follows a delay', () => {
  assert.deepEqual(leaving(train, now), []);
  assert.equal(leaving(train, now + 15 * minute)[0].title, 'Leave in 5 min');
  const [alert] = leaving(train, now + 20 * minute);
  assert.equal(alert.title, 'Leave now');
  assert.match(alert.text, /^L2 to Ski, 12[:.]30$/);
  assert.deepEqual(leaving({ ...train, at: now + 45 * minute }, now + 20 * minute), []);
  assert.deepEqual(leaving(train, now + 30 * minute), []);
  assert.equal(leaving({ ...train, cancelled: true }, now)[0].title, 'Cancelled');
});

test('Reacts once to each stage, and again after a long delay', () => {
  const { data, news, alerts } = setup();
  data.going = { ...train };
  for (let minutes = 14; minutes < 22; minutes += .5) alerts.check(now + minutes * minute);
  assert.deepEqual(news, ['Leave in 5 min', 'Leave now']);
  data.going = { ...train, at: train.at + minute };
  alerts.check(now + 20.5 * minute);
  alerts.check(now + 21.5 * minute);
  assert.equal(news.length, 2);
  data.going = { ...train, at: train.at + 20 * minute };
  for (let minutes = 22; minutes < 42; minutes++) alerts.check(now + minutes * minute);
  assert.deepEqual(news.slice(2), ['Leave in 5 min', 'Leave now']);
});

test('Leaves old failures alone and tells about new ones, also after a reload', () => {
  const { data, news, kept, alerts } = setup();
  data.builds = [failed('a')];
  alerts.check(now);
  assert.deepEqual(news, []);
  data.builds = [failed('a'), failed('b', 'Capshots')];
  alerts.check(now);
  assert.deepEqual([news, alerts.current.text], [['Build failed'], 'Capshots']);
  alerts.dismiss();
  assert.equal(alerts.current, null);
  const later = setup(kept);
  later.data.builds = data.builds;
  later.alerts.check(now);
  assert.deepEqual(later.news, []);
  // The same run fails once more after a new try.
  later.data.builds = [{ ...failed('a'), state: 'running' }];
  later.alerts.check(now);
  later.data.builds = [failed('a')];
  later.alerts.check(now);
  assert.deepEqual(later.news, ['Build failed']);
});

test('Puts the train first and comes back to the rest without a new reaction', () => {
  const { data, news, alerts } = setup();
  data.events = [event(18, 'Planning')];
  alerts.check(now + 12 * minute);
  data.going = { ...train };
  alerts.check(now + 15 * minute);
  assert.equal(alerts.current.kind, 'soon');
  data.going = null;
  alerts.check(now + 15 * minute);
  assert.equal(alerts.current.kind, 'meeting');
  assert.deepEqual(news, ['In 6 min', 'Leave in 5 min']);
});

test('Tries again when Glint could not react yet', () => {
  const { data, alerts } = setup();
  let tries = 0;
  alerts.onNew = () => ++tries > 1;
  data.events = [event(5, 'Planning')];
  for (let i = 0; i < 4; i++) alerts.check(now);
  assert.equal(tries, 2);
});

test('Counts several failures', () => assert.equal(failures([failed('a'), failed('b')])[0].title, '2 builds failed'));

test('A reminder waits for a tap, but not in front of a meeting', () => {
  const { data, news, kept, alerts } = setup();
  const reminder = { id: 'a', text: 'Ringe mamma', at: now };
  data.reminders = [reminder];
  data.events = [event(5, 'Planning')];
  alerts.check(now);
  assert.deepEqual([alerts.current.title, alerts.current.text], ['Reminder', 'Ringe mamma']);
  alerts.check(now + 2 * minute);
  assert.equal(alerts.current.kind, 'meeting');
  data.reminders.push({ id: 'b', text: 'Vanne', at: now + 7 * minute });
  alerts.check(now + 7 * minute);
  assert.equal(alerts.current.text, 'Vanne');
  alerts.check(now + 60 * minute);
  assert.match(alerts.current.title, /^12[:.]07$/);
  assert.equal(alerts.current.text, 'Vanne and 1 more');
  assert.deepEqual(news, ['Reminder', 'In 3 min', 'Reminder']);
  alerts.dismiss();
  assert.equal(alerts.current, null);
  const later = setup(kept);
  later.data.reminders = [reminder, { id: 'a', text: 'Ringe mamma', at: now + 90 * minute }];
  later.alerts.check(now + 90 * minute);
  assert.deepEqual(later.news, ['Reminder']);
  assert.equal(later.alerts.current.text, 'Ringe mamma');
});

test('A train you have not heard about comes before a reminder', () => {
  const { data, news, alerts } = setup();
  data.going = { ...train };
  data.reminders = [{ id: 'a', text: 'Ringe mamma', at: now + 15 * minute }];
  for (let seconds = 0; seconds < 90; seconds++) alerts.check(now + 15 * minute + seconds * 1000);
  assert.deepEqual(news, ['Leave in 5 min', 'Reminder']);
  assert.equal(alerts.current.kind, 'soon');
});

test('While you focus, reminders and builds wait, but a train does not', () => {
  const { data, news, alerts } = setup();
  Object.assign(data, { quiet: true, builds: [] });
  alerts.check(now);
  Object.assign(data, { builds: [failed('one')], reminders: [{ id: 'a', text: 'Vanne', at: now }] });
  alerts.check(now);
  assert.equal(alerts.current, null);
  data.going = { ...train, at: now + 12 * minute };
  alerts.check(now);
  assert.equal(alerts.current.kind, 'soon');
  alerts.dismiss();
  data.quiet = false;
  alerts.check(now);
  assert.equal(alerts.current.kind, 'reminder');
  alerts.dismiss();
  assert.equal(alerts.current.kind, 'build');
  assert.equal(news.length, 3);
});

test('A session that needs you is news once, after a few seconds, and again the next time', () => {
  const { data, news, alerts } = setup();
  const waiting = since => ({ id: 'a', tool: 'claude', project: 'Glint', state: 'waiting', since, began: since });
  data.sessions = [waiting(now)];
  alerts.check(now + 5000);
  assert.equal(alerts.current, null);
  alerts.check(now + 9000);
  assert.deepEqual([alerts.current.title, alerts.current.text], ['Claude needs you', 'Glint']);
  // Being without an answer for a while doesn't make it news again.
  alerts.dismiss();
  data.sessions = null;
  alerts.check(now + 20000);
  data.sessions = [waiting(now), { ...waiting(now + 1000), id: 'b', tool: 'codex', project: 'Capshots' }];
  alerts.check(now + 30000);
  assert.equal(alerts.current.title, 'Codex needs you');
  data.sessions = [{ ...waiting(now + 25000), state: 'working' }];
  alerts.check(now + 31000);
  assert.equal(alerts.current, null);
  data.sessions = [waiting(now + 32000)];
  alerts.check(now + 41000);
  assert.deepEqual(news, ['Claude needs you', 'Codex needs you', 'Claude needs you']);
  data.quiet = true;
  alerts.check(now + 42000);
  assert.equal(alerts.current, null);
});
