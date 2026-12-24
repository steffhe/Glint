import { hour } from './clock.js';
import { tools } from './agents.js';

const minute = 60000;
const key = 'glint-told';
const before = 10;  // How many minutes before a meeting Glint speaks up.
const pack = 5;  // How many minutes before you have to leave.
const patience = 8000;

const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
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

// Reminders that are due wait for a tap, however long it takes. Several share one alert.
export function reminded(reminders, now) {
  const group = (list, late) => {
    if (!list.length) return [];
    const [first, ...more] = [...list].sort((a, b) => b.at - a.at);
    const old = new Date(first.at).toDateString() !== new Date(now).toDateString();
    return [{
      keys: list.map(({ id, at }) => `reminder ${id} ${at}`), kind: 'reminder',
      title: !late ? 'Reminder' : `${old ? `${weekday.format(first.at)} ` : ''}${hour.format(first.at)}`,
      text: more.length ? `${first.text} and ${more.length} more` : first.text, ...late && { late }
    }];
  };
  const fresh = ({ at }) => now - at < minute;
  return { fresh: group(reminders.filter(fresh), false), late: group(reminders.filter(each => !fresh(each)), true) };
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

// Sessions that wait for your answer. If you are at the computer, you may have answered within a few seconds.
export function asking(sessions, now) {
  const waiting = sessions.filter(({ state, began }) => state === 'waiting' && now - began >= patience);
  if (!waiting.length) return [];
  return [{
    keys: waiting.map(({ id, since }) => `agent ${id} ${since}`), kind: 'agent',
    title: waiting.length > 1 ? `${waiting.length} sessions need you` : `${tools[waiting[0].tool]} needs you`,
    text: [...new Set(waiting.map(({ project }) => project))].join(', ')
  }];
}

// Decides what Glint tells you by itself, one thing at a time and the most urgent first.
// It is told when you tap it, and that is remembered across reloads.
export class Alerts {
  current = null;
  noticed = new Set();  // What Glint has already reacted to.

  // Reads { events, going, reminders, builds, sessions, quiet }. While it is quiet, reminders, builds and sessions wait. Reminders are only those that are due. Builds and sessions are null until there is an answer.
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
  forget(now, { going, reminders, builds, sessions }) {
    const left = going ? going.at - going.walk * minute - now : 0, size = this.told.size;
    const over = name => {
      const [kind, ...rest] = name.split(' '), id = rest.join(' ');
      if (kind === 'event') return Number(id) < now - minute;
      if (kind === 'reminder') return !reminders.some(({ id: one, at }) => id === `${one} ${at}`);
      if (kind === 'build') return Boolean(builds) && !builds.some(({ url, state }) => url === id && state === 'failure');
      if (kind === 'agent') return Boolean(sessions) && !sessions.some(({ id: one, since, state }) => id === `${one} ${since}` && state === 'waiting');
      if (id !== going?.id) return true;
      // A long delay starts over. A small one doesn't repeat what you just heard.
      return kind === 'leave' ? left > 2 * minute : kind === 'soon' ? left > (pack + 2) * minute : !going.cancelled;
    };
    for (const names of [this.told, this.noticed])
      for (const name of names) if (over(name)) names.delete(name);
    return size !== this.told.size;
  }

  check(now = Date.now()) {
    const { events, going, reminders = [], builds, sessions, quiet } = this.read(now);
    let changed = this.forget(now, { going, reminders, builds, sessions });
    if (builds && !this.knowsBuilds) {
      this.knowsBuilds = changed = true;
      for (const { keys } of failures(builds)) keys.forEach(name => this.told.add(name));
    }
    if (changed) this.save();
    const fresh = quiet ? [] : builds?.filter(({ url }) => !this.told.has(`build ${url}`)) ?? [];
    const waiting = quiet ? [] : sessions?.filter(({ id, since }) => !this.told.has(`agent ${id} ${since}`)) ?? [];
    const due = reminded(quiet ? [] : reminders.filter(({ id, at }) => !this.told.has(`reminder ${id} ${at}`)), now), go = leaving(going, now);
    // For its first minute, a reminder covers all but a train you haven't heard about. Later it waits for its turn.
    const next = [...go.filter(({ keys }) => !keys.every(name => this.noticed.has(name))), ...due.fresh, ...go, ...meetings(events, now), ...asking(waiting, now), ...due.late, ...failures(fresh)]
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
