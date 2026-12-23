// Run with: npm test --prefix Server
process.env.TZ = 'Europe/Oslo';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Events } from './wwwroot/events.js';

const year = new Date().getFullYear();
const zone = name => `BEGIN:VTIMEZONE
TZID:${name}
BEGIN:STANDARD
DTSTART:16010101T030000
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:16010101T020000
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=3
END:DAYLIGHT
END:VTIMEZONE`;
const event = text => `BEGIN:VEVENT\n${text}\nEND:VEVENT`;
const file = (...parts) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...parts, 'END:VCALENDAR'].join('\n').replaceAll('\n', '\r\n');

async function load(files) {
  const asked = [], original = globalThis.fetch;
  globalThis.fetch = async (url, { body }) => {
    const { calendar } = JSON.parse(body);
    asked.push([String(url), body]);
    const answer = files[calendar];
    return typeof answer === 'string' ? new Response(answer) : Response.json({ error: answer?.error ?? 'missing' }, { status: 404 });
  };
  try {
    const events = new Events('https://voice.example/');
    return { events, asked, problem: await events.refresh('sparkle') };
  } finally {
    globalThis.fetch = original;
  }
}
const local = date => `${date.getMonth() + 1}-${date.getDate()} ${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
const list = (events, from, to) => events.between(new Date(year, ...from), new Date(year, ...to))
  .map(({ start, title }) => `${local(start)} ${title}`);

test('repeating events keep their local time, and changed days replace the original', async () => {
  // Outlook uses Windows names for time zones and describes them in the file.
  const { events } = await load({ outlook: file(zone('W. Europe Standard Time'),
    event(`UID:a\nSUMMARY:Standup\nDTSTART;TZID=W. Europe Standard Time:${year}0301T090000\nDURATION:PT30M
RRULE:FREQ=DAILY;UNTIL=${year}0404T070000Z\nEXDATE;TZID=W. Europe Standard Time:${year}0330T090000`),
    event(`UID:a\nSUMMARY:Late standup\nRECURRENCE-ID;TZID=W. Europe Standard Time:${year}0331T090000
DTSTART;TZID=W. Europe Standard Time:${year}0331T110000\nDURATION:PT30M`),
    event(`UID:a\nSUMMARY:Standup\nSTATUS:CANCELLED\nRECURRENCE-ID;TZID=W. Europe Standard Time:${year}0401T090000
DTSTART;TZID=W. Europe Standard Time:${year}0401T090000\nDURATION:PT30M`)) });
  assert.deepEqual(list(events, [2, 20], [2, 22]), ['3-20 9:00 Standup', '3-21 9:00 Standup']);
  assert.deepEqual(list(events, [2, 30], [3, 10]),
    ['3-31 11:00 Late standup', '4-2 9:00 Standup', '4-3 9:00 Standup', '4-4 9:00 Standup']);
});

test('whole days, UTC times and events that are under way', async () => {
  const { events } = await load({ google: file(
    event(`UID:b\nSUMMARY:Ferie\nDTSTART;VALUE=DATE:${year}0327\nDTEND;VALUE=DATE:${year}0330`),
    event(`UID:c\nDTSTART:${year}0710T100000Z\nDTEND:${year}0710T110000Z`),
    event('UID:d\nSUMMARY:Long ago\nDTSTART:20050101T100000Z\nDTEND:20050101T110000Z'),
    event('UID:e\nSUMMARY:Bursdag\nDTSTART;VALUE=DATE:19900711\nRRULE:FREQ=YEARLY')) });
  const [trip] = events.between(new Date(year, 2, 29), new Date(year, 2, 31));
  assert.equal(trip.title, 'Ferie');
  assert.equal(local(trip.end), '3-30 0:00');
  assert.ok(trip.allDay);
  assert.deepEqual(events.between(new Date(year, 2, 30), new Date(year, 2, 31)), []);
  assert.deepEqual(list(events, [6, 1], [7, 1]), ['7-10 12:00 Busy', '7-11 0:00 Bursdag']);
  assert.equal(events.between(new Date(2004, 0), new Date(2006, 0)).filter(({ title }) => title === 'Long ago').length, 0);
});

test('a calendar that fails is reported and leaves the other in place', async t => {
  t.mock.method(console, 'warn', () => {});
  const good = file(event(`UID:f\nSUMMARY:Lunsj\nDTSTART:${year}0601T120000\nDURATION:PT1H`));
  const { events, problem, asked } = await load({ google: good, outlook: '<html>Sign in</html>' });
  assert.equal(problem.code, 'calendar');
  assert.deepEqual(list(events, [5, 1], [5, 2]), ['6-1 12:00 Lunsj']);
  assert.deepEqual(asked[0], ['https://voice.example/events', '{"passcode":"sparkle","calendar":"google"}']);
  assert.equal((await load({ google: good })).problem, undefined);
});
