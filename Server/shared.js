// Reminders, notes, to-dos and chess, shared by every device with the passcode. Each device keeps a copy
// of its own, works without this, and sends only what changed. Browser/wwwroot/sync.js is the other half.
// It also sends reminders to the devices that want notifications, when they are due.
import { device, mostDevices, newKeys, rings, send } from './push.js';

const most = 500;
const text = longest => value => typeof value === 'string' && value.trim() && value.length <= longest;
const time = value => Number.isFinite(value) && Math.abs(value) < 8e15;  // As far as a date goes.
const maybe = check => value => value === undefined || check(value);
const sum = value => Array.isArray(value) && value.length === 3 && value.every(count => Number.isInteger(count) && Math.abs(count) < 1e6);

// What each kind holds. Anything else is refused.
const kinds = {
  todo: { text: text(500) },
  reminder: { text: text(120), at: time, again: maybe(time), repeat: maybe(value => ['daily', 'weekdays', 'weekly'].includes(value)) },
  note: { text: text(1000) },
  chess: {
    level: value => [0, 1, 2, 3, 4].includes(value), side: value => value === 1 || value === -1,
    played: value => Array.isArray(value) && value.length <= 2000 && value.every(move => /^[a-h][1-8][a-h][1-8][nbrq]?$/.test(move))
  },
  record: Object.fromEntries([0, 1, 2, 3, 4].map(level => [level, maybe(sum)]))
};
const valid = (kind, value) => {
  const shape = Object.hasOwn(kinds, kind) && kinds[kind];
  return Boolean(shape) && value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(name => Object.hasOwn(shape, name)) && Object.entries(shape).every(([name, check]) => check(value[name]));
};

// A Durable Object: one small store that handles one change at a time.
export class Shared {
  constructor({ storage }, env) { Object.assign(this, { storage, env }); }

  async fetch(request) {
    const ask = await request.json();
    if (ask.push) return this.devices(ask.push);
    let shared = await this.storage.get('shared');
    const fresh = !shared;
    // The name tells a device that the storage started over. An empty one must not empty the devices.
    shared ??= { store: crypto.randomUUID(), version: 0, items: [] };
    const { store, version } = shared;
    if (ask.store === store && Array.isArray(ask.changes)) for (const change of ask.changes) this.change(shared, change ?? {});
    if (fresh || shared.version !== version) await this.storage.put('shared', shared);
    if (shared.version !== version) await this.plan();
    const known = ask.store === store && ask.version === shared.version;
    return Response.json({ store, version: shared.version, ...!known && { items: shared.items } });
  }

  // A change counts only if the device had seen the latest version. Otherwise it gets that one instead,
  // so a device that has been asleep can't undo what you did since, or bring back what you deleted.
  change(shared, { id, kind, value, rev }) {
    if (typeof id !== 'string' || !/^[\w-]{1,60}$/.test(id)) return;
    const { items } = shared, index = items.findIndex(item => item.id === id), item = items[index];
    if (rev !== (item?.rev ?? 0)) return;
    if (value === null) {
      if (!item) return;
      items.splice(index, 1);
      shared.version++;
      return;
    }
    if (!valid(kind, value) || (item ? item.kind !== kind : items.length >= most)) return;
    // Numbers only go up, so a version is never mistaken for another.
    const next = { id, kind, value, rev: ++shared.version };
    if (item) items[index] = next;
    else items.push(next);
  }

  // Made once and kept, because each device only accepts messages signed with the key it was given.
  async keys() {
    const make = async () => {
      let keys = await this.storage.get('push-keys');
      if (!keys) await this.storage.put('push-keys', keys = await newKeys());
      return keys;
    };
    return this.making ??= make().catch(error => {
      this.making = null;
      throw error;
    });
  }

  // Adds a device that wants notifications, or removes one. Every answer has the key a device needs first.
  async devices({ subscription, timeZone, remove }) {
    const { open } = await this.keys();
    const added = subscription && device({ subscription, timeZone });
    if (subscription && !added) return Response.json({ problem: 'subscription' });
    if (added || remove) {
      const devices = await this.storage.get('devices') ?? [], endpoint = added ? added.endpoint : remove;
      // What it has been told is kept. Reminders from before it asked are old news.
      const known = devices.find(each => each.endpoint === endpoint) ?? { since: Date.now(), told: {} };
      const others = devices.filter(each => each.endpoint !== endpoint);
      await this.storage.put('devices', added ? [...others, { ...known, ...added }].slice(-mostDevices) : others);
      await this.plan();
    }
    return Response.json({ key: open });
  }

  // Wakes up when the next reminder is due on any of the devices.
  async plan(pause = 0) {
    const devices = await this.storage.get('devices');
    if (!devices) return;
    const now = Date.now(), { items } = await this.storage.get('shared') ?? { items: [] };
    const times = devices.flatMap(each => items.filter(({ kind }) => kind === 'reminder').map(({ id, value }) => {
      const { due, next } = rings(value, each.told[id] ?? each.since, now, each.timeZone);
      return due ? now + pause : next ?? Infinity;
    }));
    const first = Math.min(...times);
    if (first < Infinity) await this.storage.setAlarm(Math.ceil(first));
    else await this.storage.deleteAlarm();
  }

  async alarm() {
    const now = Date.now(), { items } = await this.storage.get('shared') ?? { items: [] };
    const reminders = items.filter(({ kind }) => kind === 'reminder'), keys = await this.keys();
    const [contact] = this.env.ALLOWED_ORIGINS.split(' ');
    const sent = await Promise.all((await this.storage.get('devices') ?? []).flatMap(each => reminders.map(async ({ id, value }) => {
      const { due } = rings(value, each.told[id] ?? each.since, now, each.timeZone);
      return due && { endpoint: each.endpoint, id, due, result: await send(each, { id, text: value.text, at: due }, keys, contact) };
    })));
    // You may have changed something in the meantime, so look again.
    const results = sent.filter(Boolean), devices = await this.storage.get('devices') ?? [], left = new Set(reminders.map(({ id }) => id));
    const gone = new Set(results.filter(({ result }) => result === 'gone').map(({ endpoint }) => endpoint));
    for (const each of devices) {
      for (const { endpoint, id, due, result } of results) if (endpoint === each.endpoint && result !== 'later') each.told[id] = due;
      for (const id of Object.keys(each.told)) if (!left.has(id)) delete each.told[id];
    }
    await this.storage.put('devices', devices.filter(({ endpoint }) => !gone.has(endpoint)));
    // One that didn't get through is tried again in a minute.
    await this.plan(results.some(({ result }) => result === 'later') ? 60e3 : 0);
  }
}

export async function share(env, { store, version, changes, push }) {
  const response = await env.SHARED.get(env.SHARED.idFromName('glint')).fetch('https://shared/', { method: 'POST', body: JSON.stringify({ store, version, changes, push }) });
  if (!response.ok) throw new Error(`The shared storage answered ${response.status}`);
  return response.json();
}
