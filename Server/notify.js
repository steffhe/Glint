// Watches what Glint would tell you about if it were open, and sends it to the devices that want to know:
// reminders, meetings, when to leave, failed builds and AI coding sessions that need you. It lives in the
// Shared Durable Object and sleeps until something is due. What it looks up elsewhere is only looked up
// for as long as a device wants it. Browser/wwwroot/push.js and sw.js are the other half.
import { Events } from '../Browser/wwwroot/events.js';
import { departures } from '../Browser/wwwroot/travel.js';
import { tools } from '../Browser/wwwroot/agents.js';
import { agents } from './agents.js';
import { linked, read } from './calendars.js';
import { github } from './github.js';
import { address, newKeys, rings, send } from './push.js';

const second = 1000, minute = 60 * second, hour = 60 * minute, day = 24 * hour;
const mostDevices = 10;
// The same as in Browser/wwwroot/alerts.js.
const before = 10 * minute, pack = 5 * minute, patience = 8 * second;
const looks = { calendars: 10 * minute, builds: 5 * minute };
const kinds = ['reminder', 'meeting', 'leave', 'build', 'agent'];

const brief = value => typeof value === 'string' ? value.slice(0, 200) : '';

// The departure you chose. The stop ends up in a question to Entur, so it has to look like one.
function departure(going) {
  const { id, at, walk, stop, trains, line, to, cancelled } = going ?? {};
  if (typeof id !== 'string' || id.length > 200 || !Number.isFinite(at) || !(walk >= 0 && walk <= 180) || !/^NSR:StopPlace:\d+$/.test(stop?.id)) return null;
  return { id, at, walk, stop: { id: stop.id }, trains: trains === true, line: brief(line), to: brief(to), cancelled: cancelled === true };
}

// What a notification says, with times as the clock shows them where the device is.
function words({ kind, text, at, leave }, timeZone) {
  const time = value => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone }).format(value);
  return {
    reminder: () => ({ title: text, body: `Reminder · ${time(at)}` }),
    meeting: () => ({ title: text, body: `Starts at ${time(at)}` }),
    soon: () => ({ title: `Leave at ${time(leave)}`, body: `${text}, ${time(at)}` }),
    leave: () => ({ title: 'Leave now', body: `${text}, ${time(at)}` }),
    cancelled: () => ({ title: 'Cancelled', body: `${text}, ${time(at)}` }),
    build: () => ({ title: 'Build failed', body: text }),
    agent: () => text
  }[kind]();
}

// The next thing to say about a departure, or null. Its time follows delays.
function stage(going, now) {
  const left = going.at - going.walk * minute - now;
  // A long delay starts over. A small one doesn't repeat what you just heard.
  going.told = going.told.filter(each => each === 'cancelled' ? going.cancelled : left <= (each === 'leave' ? 2 * minute : pack + 2 * minute));
  const next = going.cancelled ? 'cancelled' : left <= 0 ? 'leave' : left <= pack ? 'soon' : null;
  if (!next || going.told.includes(next)) return null;
  going.told.push(next);
  return next;
}

export class Notifier {
  #line = Promise.resolve();
  #sending = new Set();

  constructor(storage, env) { Object.assign(this, { storage, env }); }

  // One at a time, so that nothing is written over. Never waits for anything outside.
  #turn(work) {
    const done = this.#line.then(work);
    this.#line = done.catch(() => {});
    return done;
  }

  // The devices, and the messages that haven't been delivered yet.
  async #state() { return await this.storage.get('push') ?? { devices: [], outbox: [] }; }

  #update(change) {
    return this.#turn(async () => {
      const state = await this.#state();
      const answer = change(state);
      await this.storage.put('push', state);
      return answer;
    });
  }

  async #reminders() { return ((await this.storage.get('shared'))?.items ?? []).filter(({ kind }) => kind === 'reminder'); }

  // Made once and kept, because each device only accepts messages signed with the key it was given.
  #keys() {
    const make = () => this.#turn(async () => {
      let keys = await this.storage.get('push-keys');
      if (!keys) await this.storage.put('push-keys', keys = await newKeys());
      return keys;
    });
    return this.making ??= make().catch(error => {
      this.making = null;
      throw error;
    });
  }

  // Adds a device, changes what it wants, or removes it. Every answer has the key a device needs first.
  async device({ subscription, timeZone, kinds: wanted = kinds, going, remove }) {
    const { open } = await this.#keys(), added = subscription && address({ subscription, timeZone });
    if (subscription && !added) return { problem: 'subscription' };
    if (!added && !remove) return { key: open };
    await this.#update(state => {
      const endpoint = added ? added.endpoint : remove, chosen = departure(going);
      // What it has been told is kept. Reminders from before it asked are old news.
      const known = state.devices.find(each => each.endpoint === endpoint) ?? { since: Date.now(), told: {} };
      state.devices = state.devices.filter(each => each !== known);
      if (!added) return state.outbox = state.outbox.filter(each => each.endpoint !== endpoint);
      const same = chosen && known.going?.id === chosen.id && known.going.walk === chosen.walk;
      state.devices.push({
        ...known, ...added, kinds: kinds.filter(kind => Array.isArray(wanted) && wanted.includes(kind)),
        going: chosen && { ...chosen, look: same ? known.going.look : 0, told: same ? known.going.told : [] }
      });
      state.devices = state.devices.slice(-mostDevices);
    });
    await this.plan();
    return { key: open };
  }

  // A session needs you. If you are at the computer, you may answer within a few seconds.
  async waiting() {
    await this.#look(Date.now() + patience);
    await this.plan();
  }

  #look(at) {
    return this.#turn(async () => this.storage.put('asks', Math.min(await this.storage.get('asks') ?? Infinity, at)));
  }

  // Wakes up when there is something to send or to look up.
  plan(pause = 0) {
    return this.#turn(async () => {
      const { devices, outbox } = await this.#state(), now = Date.now(), times = [];
      if (!devices.length) return;
      const wanted = kind => devices.some(each => each.kinds.includes(kind));
      times.push(...outbox.map(({ next }) => next));
      if (wanted('reminder')) {
        const reminders = await this.#reminders();
        for (const each of devices) if (each.kinds.includes('reminder')) for (const { id, value } of reminders) {
          const { due, next } = rings(value, each.told[id] ?? each.since, now, each.timeZone);
          times.push(due ? now : next ?? Infinity);
        }
      }
      if (wanted('meeting') && (this.env.GOOGLE_CALENDAR || this.env.OUTLOOK_CALENDAR)) {
        const { at, meetings, told } = await this.storage.get('calendars') ?? { at: now, meetings: [], told: [] };
        times.push(at, ...meetings.filter(({ start }) => !told.includes(start)).map(({ start }) => start - before));
      }
      if (wanted('build') && this.env.GITHUB_TOKEN) times.push((await this.storage.get('builds'))?.at ?? now);
      // Builds that fail while nobody wants to know are old news later.
      else if (await this.storage.get('builds')) await this.storage.put('builds', null);
      if (wanted('agent')) times.push(await this.storage.get('asks') ?? Infinity);
      for (const { going, kinds } of devices) if (going && kinds.includes('leave')) {
        const leave = going.at - going.walk * minute;
        times.push(going.look, going.at, ...[leave - pack, leave].filter(time => time > now));
      }
      const first = Math.min(...times);
      // pause keeps a mistake from turning into a loop that never sleeps.
      if (first < Infinity) await this.storage.setAlarm(Math.ceil(Math.max(first, now + pause)));
      else await this.storage.deleteAlarm();
    });
  }

  async alarm() {
    const { devices } = await this.#state(), now = Date.now();
    const wanted = kind => devices.some(each => each.kinds.includes(kind)) && (kind !== 'build' || this.env.GITHUB_TOKEN);
    // Side by side, so that a reminder never waits for a slow calendar.
    const work = {
      outbox: () => {}, reminder: () => this.#remind(now), leave: () => this.#leave(now),
      meeting: () => this.#meet(now), build: () => this.#build(now), agent: () => this.#ask(now)
    };
    await Promise.all(Object.entries(work).map(async ([kind, look]) => {
      try {
        if (kind === 'outbox' || wanted(kind)) await look();
      } catch (error) {
        console.error('Could not look for', kind, error.message);
      }
      await this.#deliver();
    }));
    await this.plan(second);
  }

  // Leaves a message for one device. It is worth sending until a certain time.
  #post(state, { endpoint, timeZone }, note, until) {
    const { id, kind, at } = note, { title, body } = words(note, timeZone);
    state.outbox.push({
      name: crypto.randomUUID(), endpoint, until, next: 0, tries: 0,
      message: { id, kind: ['soon', 'cancelled'].includes(kind) ? 'leave' : kind, title: title.slice(0, 200), body: body.slice(0, 200), at }
    });
  }

  // The same for every device that wants this kind.
  #tell(state, notes) {
    for (const each of state.devices) for (const { until, ...note } of notes) if (each.kinds.includes(note.kind)) this.#post(state, each, note, until);
  }

  async #deliver() {
    const now = Date.now(), { devices, outbox } = await this.#state(), results = new Map();
    const ready = outbox.filter(({ name, next }) => next <= now && !this.#sending.has(name));
    if (!ready.length) return;
    for (const { name } of ready) this.#sending.add(name);
    try {
      const keys = await this.#keys(), [contact] = this.env.ALLOWED_ORIGINS.split(' ');
      await Promise.all(ready.map(async ({ name, endpoint, until, message }) => {
        const to = devices.find(each => each.endpoint === endpoint);
        if (to && until > now) results.set(name, await send(to, message, Math.ceil((until - now) / second), keys, contact));
        else results.set(name, 'late');
      }));
      await this.#update(state => {
        const gone = new Set(ready.filter(({ name }) => results.get(name) === 'gone').map(({ endpoint }) => endpoint));
        state.devices = state.devices.filter(({ endpoint }) => !gone.has(endpoint));
        // One that didn't get through is tried again every minute for an hour.
        for (const each of state.outbox) if (results.get(each.name) === 'later') Object.assign(each, { next: now + minute, tries: each.tries + 1 });
        state.outbox = state.outbox.filter(({ name, endpoint, tries }) => !gone.has(endpoint) && tries < 60 && (!results.has(name) || results.get(name) === 'later'));
      });
    } finally {
      for (const { name } of ready) this.#sending.delete(name);
    }
  }

  #remind(now) {
    return this.#turn(async () => {
      const state = await this.#state(), reminders = await this.#reminders(), left = new Set(reminders.map(({ id }) => id));
      for (const each of state.devices) {
        for (const id of Object.keys(each.told)) if (!left.has(id)) delete each.told[id];
        if (each.kinds.includes('reminder')) for (const { id, value } of reminders) {
          const { due } = rings(value, each.told[id] ?? each.since, now, each.timeZone);
          if (!due) continue;
          each.told[id] = due;
          this.#post(state, each, { id, kind: 'reminder', text: value.text, at: due }, now + day);
        }
      }
      await this.storage.put('push', state);
    });
  }

  // Each device can follow a departure of its own.
  async #leave(now) {
    const { devices } = await this.#state(), heard = new Map();
    await Promise.all(devices.map(async ({ endpoint, kinds, going }) => {
      if (!going || !kinds.includes('leave') || now < going.look || now >= going.at) return;
      try {
        heard.set(endpoint, (await departures(going.stop, going.trains)).find(({ id }) => id === going.id));
      } catch (error) {
        console.error('Entur failed', error.message);
        heard.set(endpoint, null);
      }
    }));
    await this.#update(state => {
      for (const each of state.devices) {
        const { going } = each, was = devices.find(({ endpoint }) => endpoint === each.endpoint)?.going;
        if (!going || !each.kinds.includes('leave')) continue;
        // You may have chosen another one in the meantime.
        if (heard.has(each.endpoint) && was.id === going.id) {
          const call = heard.get(each.endpoint);
          if (call) Object.assign(going, { at: call.at.getTime(), cancelled: call.cancelled });
          going.look = now + (going.at - going.walk * minute - now < hour ? 1 : 10) * minute;
        }
        if (now >= going.at) {
          each.going = null;
          continue;
        }
        const kind = stage(going, now), text = `${going.line} to ${going.to}`.trim();
        if (kind) this.#post(state, each, { id: 'leave', kind, text, at: going.at, leave: going.at - going.walk * minute }, going.at);
      }
    });
  }

  async #meet(now) {
    const calendars = await this.storage.get('calendars') ?? { at: 0, meetings: [], told: [] };
    if (now >= calendars.at) {
      // Written down first. A calendar that is too big to read must not stop everything else.
      calendars.at = now + looks.calendars;
      await this.storage.put('calendars', calendars);
      const events = new Events('', async name => {
        const link = linked(this.env, name);
        if (!link) return null;
        const response = await read(link);
        if (!response.ok) throw new Error(`A calendar answered ${response.status}`);
        return response.text();
      });
      const problem = await events.refresh(), starts = new Map();
      // Far enough ahead to manage for a while without the calendar.
      const ahead = events.between(new Date(now), new Date(now + 3 * hour)).filter(({ start, allDay }) => !allDay && start >= now);
      const found = ahead.map(({ start, title }) => ({ start: start.getTime(), titles: [title] }));
      if (problem) console.error('A calendar could not be read');
      // Events that begin at the same time share one. The same event is often in both calendars.
      for (const { start, titles } of [...found, ...problem ? calendars.meetings : []]) starts.set(start, new Set([...starts.get(start) ?? [], ...titles.map(brief)]));
      calendars.meetings = [...starts].map(([start, titles]) => ({ start, titles: [...titles] }));
    }
    calendars.meetings = calendars.meetings.filter(({ start }) => start > now);
    calendars.told = calendars.told.filter(start => start > now);
    const due = calendars.meetings.filter(({ start }) => start - before <= now && !calendars.told.includes(start));
    calendars.told.push(...due.map(({ start }) => start));
    await this.storage.put('calendars', calendars);
    if (due.length) await this.#update(state => this.#tell(state, due.map(({ start, titles: [first, ...more] }) => ({
      kind: 'meeting', id: `meeting ${start}`, text: more.length ? `${first} and ${more.length} more` : first, at: start, until: start
    }))));
  }

  async #build(now) {
    const last = await this.storage.get('builds');
    if (last && now < last.at) return;
    await this.storage.put('builds', { ...last, at: now + looks.builds });
    const { builds } = await github(this.env.GITHUB_TOKEN.trim()), failed = builds.filter(({ state }) => state === 'failure');
    // One that is run again and fails again is news. Those that had failed before the first look are not.
    const told = (last?.told ?? failed.map(({ url }) => url)).filter(url => !builds.some(each => each.url === url && each.state !== 'failure'));
    const fresh = failed.filter(({ url }) => !told.includes(url));
    await this.storage.put('builds', { at: now + looks.builds, told: [...told, ...fresh.map(({ url }) => url)].slice(-50) });
    if (fresh.length) await this.#update(state => this.#tell(state, fresh.map(({ repo, title, url }) => ({
      kind: 'build', id: url, text: `${repo} · ${title}`, at: now, until: now + 12 * hour
    }))));
  }

  async #ask(now) {
    const at = await this.storage.get('asks');
    if (at == null || now < at) return;
    await this.#turn(() => this.storage.put('asks', null));
    const { sessions } = await agents(this.env, {}), waiting = sessions.filter(({ state }) => state === 'waiting');
    const name = ({ id, since }) => `${id} ${since}`, told = (await this.storage.get('asked') ?? []).filter(each => waiting.some(one => name(one) === each));
    const fresh = waiting.filter(each => !told.includes(name(each))), due = fresh.filter(({ since }) => now - since >= patience);
    await this.storage.put('asked', [...told, ...due.map(name)]);
    for (const { since } of fresh) if (now - since < patience) await this.#look(since + patience);
    if (due.length) await this.#update(state => this.#tell(state, due.map(({ id, tool, project, since }) => ({
      kind: 'agent', id: `agent ${id}`, text: { title: `${tools[tool]} needs you`, body: project }, at: since, until: now + hour
    }))));
  }
}
