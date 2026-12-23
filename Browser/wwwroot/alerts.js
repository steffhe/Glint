import { hour } from './clock.js';

const minute = 60000;
const key = 'glint-told';
const before = 10;  // How many minutes before a meeting Glint speaks up.
const pack = 5;  // How many minutes before you have to leave.

const word = minutes => minutes < 1 ? 'Now' : `In ${minutes} min`;

// Events that begin at the same time share one alert. The same event is often in both calendars.
export function meetings(events, now) {
  const starts = new Map();
  for (const { start, title, allDay } of events) {
    const left = start - now;
    if (allDay || left > before * minute || left <= -minute) continue;
    if (!starts.has(+start)) starts.set(+start, new Set());
    starts.get(+start).add(title);
  }
  return [...starts].sort(([a], [b]) => a - b).map(([start, titles]) => {
    const [first, ...more] = titles;
    return {
      keys: [`event ${start}`], kind: 'meeting', title: word(Math.ceil((start - now) / minute)),
      text: more.length ? `${first} and ${more.length} more` : first
    };
  });
}

// The departure you chose. Its time follows delays, and so does the time to leave.
export function leaving(going, now) {
  if (!going || now >= going.at) return [];
  const left = going.at - going.walk * minute - now;
  const text = `${going.line} to ${going.to}, ${hour.format(going.at)}`.trim();
  const alert = (stage, title) => [{ keys: [`${stage} ${going.id}`], kind: stage, title, text }];
  if (going.cancelled) return alert('cancelled', 'Cancelled');
  if (left <= 0) return alert('leave', 'Leave now');
  return left <= pack * minute ? alert('soon', `Leave in ${Math.ceil(left / minute)} min`) : [];
}

export function failures(builds) {
  const failed = builds.filter(({ state }) => state === 'failure');
  if (!failed.length) return [];
  return [{
    keys: failed.map(({ url }) => `build ${url}`), kind: 'build',
    title: failed.length > 1 ? `${failed.length} builds failed` : 'Build failed',
    text: [...new Set(failed.map(({ repo }) => repo))].join(', ')
  }];
}

// Decides what Glint tells you by itself, one thing at a time and the most urgent first.
// It is told when you tap it, and that is remembered across reloads.
export class Alerts {
  current = null;
  noticed = new Set();  // What Glint has already reacted to.

  // Reads { events, going, builds }. Builds are null until GitHub has answered.
  constructor({ read, onChange, onNew, store = localStorage }) {
    Object.assign(this, { read, onChange, onNew, store });
    let saved;
    try { saved = JSON.parse(store.getItem(key)); } catch { /* Start over. */ }
    this.told = new Set(Array.isArray(saved?.keys) ? saved.keys : []);
    // Builds that failed before Glint first looked are old news.
    this.knowsBuilds = Boolean(saved?.builds);
  }

  save() { this.store.setItem(key, JSON.stringify({ keys: [...this.told], builds: this.knowsBuilds })); }

  // Forgets what can't come back, and what may be said again.
  forget(now, { going, builds }) {
    const left = going ? going.at - going.walk * minute - now : 0, size = this.told.size;
    const over = name => {
      const [kind, ...rest] = name.split(' '), id = rest.join(' ');
      if (kind === 'event') return Number(id) < now - minute;
      if (kind === 'build') return Boolean(builds) && !builds.some(({ url, state }) => url === id && state === 'failure');
      if (id !== going?.id) return true;
      // A long delay starts over. A small one doesn't repeat what you just heard.
      return kind === 'leave' ? left > 2 * minute : kind === 'soon' ? left > (pack + 2) * minute : !going.cancelled;
    };
    for (const names of [this.told, this.noticed])
      for (const name of names) if (over(name)) names.delete(name);
    return size !== this.told.size;
  }

  check(now = Date.now()) {
    const { events, going, builds } = this.read(now);
    let changed = this.forget(now, { going, builds });
    if (builds && !this.knowsBuilds) {
      this.knowsBuilds = changed = true;
      for (const { keys } of failures(builds)) keys.forEach(name => this.told.add(name));
    }
    if (changed) this.save();
    const fresh = builds?.filter(({ url }) => !this.told.has(`build ${url}`)) ?? [];
    const next = [...leaving(going, now), ...meetings(events, now), ...failures(fresh)]
      .find(({ keys }) => !keys.every(name => this.told.has(name))) ?? null;
    const same = JSON.stringify(next) === JSON.stringify(this.current);
    this.current = next;
    if (!same) this.onChange(next);
    if (next && !next.keys.every(name => this.noticed.has(name)) && this.onNew(next) !== false)
      next.keys.forEach(name => this.noticed.add(name));
  }

  dismiss() {
    const { current } = this;
    if (!current) return;
    current.keys.forEach(name => this.told.add(name));
    this.save();
    this.check();
  }
}
