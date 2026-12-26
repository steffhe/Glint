// Run with: npm test --prefix Server
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Notes, moment, following, clock } from './wwwroot/notes.js';

const now = new Date(2026, 11, 23, 14, 15).getTime();  // A Wednesday.
const at = (...parts) => new Date(2026, ...parts).getTime();

test('a time means the next one, and a day is respected', () => {
  assert.equal(moment({ time: '16:00' }, now).at, at(11, 23, 16));
  assert.equal(moment({ time: '08:30' }, now).at, at(11, 24, 8, 30));
  assert.equal(moment({ time: '16:00', date: '2026-12-28' }, now).at, at(11, 28, 16));
  assert.equal(moment({ in_minutes: 20 }, now).at, now + 20 * 60000);
});

test('what makes no sense is explained', () => {
  for (const [ask, problem] of [[{}, /missing/], [{ time: '25:00' }, /missing/], [{ time: '16:00', date: '2026-02-31' }, /no such day/],
    [{ time: '08:00', date: '2026-12-23' }, /has passed. It is 14[:.]15 on Wednesday/], [{ in_minutes: 1e9 }, /too far/]])
    assert.match(moment(ask, now).problem, problem);
});

test('repeating keeps the hour when the clocks change, and skips weekends', () => {
  assert.equal(following(at(2, 28, 8), 'daily'), at(2, 29, 8));
  assert.equal(following(at(11, 25, 8), 'weekdays'), at(11, 28, 8));
  assert.equal(following(at(11, 23, 8), 'weekly'), at(11, 30, 8));
  assert.equal(moment({ time: '08:00', date: '2026-12-21', repeat: 'weekly' }, now).at, at(11, 28, 8));
  assert.equal(moment({ time: '08:00', date: '2026-12-26', repeat: 'weekdays' }, now).at, at(11, 28, 8));
});

test('times can be written in several ways', () => {
  for (const text of ['16:00', '16.00', '1600', ' 16 ']) assert.deepEqual(clock(text), { hours: 16, minutes: 0 });
  assert.deepEqual(clock('930'), { hours: 9, minutes: 30 });
  for (const text of ['', '24:00', '16:60', 'four', undefined]) assert.equal(clock(text), null);
});

test('a day has its own reminders, and those that repeat', () => {
  const open = [
    { text: 'late', at: at(11, 24, 18) }, { text: 'daily', at: at(11, 23, 8), repeat: 'daily' }, { text: 'weekly', at: at(11, 23, 9), repeat: 'weekly' },
    { text: 'put off', at: at(11, 23, 7), again: at(11, 23, 22), repeat: 'daily' }, { text: 'today', at: at(11, 23, 20) }, { text: 'after', at: at(11, 25, 0) }];
  const day = Notes.prototype.between.call({ open, tell: ({ text, at }) => [text, new Date(at).getHours()] }, at(11, 24), at(11, 25));
  assert.deepEqual(day, [['put off', 7], ['daily', 8], ['late', 18]]);
});
