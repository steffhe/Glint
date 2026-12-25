// Reminders, notes, to-dos and chess, shared by every device with the passcode. Each device keeps a copy
// of its own, works without this, and sends only what changed. Browser/wwwroot/sync.js is the other half.
// Notifications live here too, because most of them are about the reminders.
import { Notifier } from './notify.js';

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
  constructor({ storage }, env) { Object.assign(this, { storage, notifier: new Notifier(storage, env) }); }

  async fetch(request) {
    const ask = await request.json();
    if (ask.push) return Response.json(await this.notifier.device(ask.push));
    if (ask.waiting) return Response.json({ store: '', ...await this.notifier.waiting() });
    let shared = await this.storage.get('shared');
    const fresh = !shared;
    // The name tells a device that the storage started over. An empty one must not empty the devices.
    shared ??= { store: crypto.randomUUID(), version: 0, items: [] };
    const { store, version } = shared;
    if (ask.store === store && Array.isArray(ask.changes)) for (const change of ask.changes) this.change(shared, change ?? {});
    if (fresh || shared.version !== version) await this.storage.put('shared', shared);
    if (shared.version !== version) await this.notifier.plan();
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

  alarm() { return this.notifier.alarm(); }
}

export async function share(env, { store, version, changes, push, waiting }) {
  const response = await env.SHARED.get(env.SHARED.idFromName('glint')).fetch('https://shared/', { method: 'POST', body: JSON.stringify({ store, version, changes, push, waiting }) });
  if (!response.ok) throw new Error(`The shared storage answered ${response.status}`);
  return response.json();
}
