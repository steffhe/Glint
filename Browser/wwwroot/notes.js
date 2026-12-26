import { Pager } from './pager.js';
import { hour } from './clock.js';

const reminderKey = 'glint-reminders', noteKey = 'glint-notes';
const minute = 60000, perPage = 3;
export const most = 30;  // Of each kind.
const longest = { reminder: 120, note: 1000 };
const repeats = { daily: 'Daily', weekdays: 'Weekdays', weekly: 'Weekly' };
const make = (tag, className = '', text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
const two = value => String(value).padStart(2, '0');
const isoDay = date => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const short = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const long = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

// Accepts 16:00, 16.00, 1600 and 16.
export function clock(text) {
  const [, hours, minutes = 0] = /^\s*([01]?\d|2[0-3])(?:[:.]?([0-5]\d))?\s*$/.exec(text ?? '') ?? [];
  return hours === undefined ? null : { hours: Number(hours), minutes: Number(minutes) };
}

// A real day such as 2026-12-24, at a time of day.
function on(day, { hours, minutes }) {
  const [, year, month, date] = /^(\d{4})-(\d\d)-(\d\d)$/.exec(day)?.map(Number) ?? [];
  const found = new Date(year, month - 1, date, hours, minutes);
  return found.getMonth() === month - 1 && found.getDate() === date ? found.getTime() : null;
}

const works = at => ![0, 6].includes(new Date(at).getDay());

// The next time after this one. The hour stays the same when the clocks change.
export function following(at, repeat) {
  const date = new Date(at);
  do date.setDate(date.getDate() + (repeat === 'weekly' ? 7 : 1));
  while (repeat === 'weekdays' && !works(date));
  return date.getTime();
}

// When a reminder goes off, from what you asked for. Without a day, it is the next time the clock says so.
export function moment({ date, time, in_minutes, repeat }, now = Date.now()) {
  const wait = Number(in_minutes);
  if (wait > 0) return wait <= 366 * 1440 ? { at: Math.round(now + wait * minute) } : { problem: 'That is too far ahead.' };
  const at = clock(time);
  if (!at) return { problem: 'The time is missing. Ask when.' };
  let found = on(date || isoDay(new Date(now)), at);
  if (found === null) return { problem: 'There is no such day.' };
  if (found <= now) {
    if (date && !repeat) return { problem: `That time has passed. It is ${hour.format(now)} on ${long.format(now)}.` };
    while (found <= now) found = following(found, date ? repeat : 'daily');
  }
  return { at: repeat === 'weekdays' && !works(found) ? following(found, repeat) : found };
}

const read = (key, valid) => {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    return Array.isArray(saved) ? saved.filter(valid) : [];
  } catch { return []; }
};
const goesOff = ({ at, again }) => again ?? at;

// Reminders that go off at a time, with notes to keep below. Both are saved in this browser, and sync.js shares them.
export class Notes {
  constructor(root, stage, { reminderDialog, noteDialog, enabled, onNote, onSet, onDone }) {
    Object.assign(this, { root, reminderDialog, noteDialog, onNote, onSet, onDone, levels: root.querySelector('.levels') });
    this.load();
    reminderDialog.querySelector('[name=time]').oninput = e => e.target.setCustomValidity('');
    reminderDialog.querySelector('form').onsubmit = e => {
      const value = e.submitter?.value, { edited } = this;
      if (value === 'remove') this.remove(edited);
      else if (value !== 'cancel' && !this.submit()) e.preventDefault();
    };
    noteDialog.querySelector('form').onsubmit = e => {
      const value = e.submitter?.value, text = noteDialog.querySelector('textarea').value, { edited } = this;
      if (value === 'remove') this.erase(edited);
      else if (value !== 'cancel' && text.trim()) edited ? this.rewrite(edited, text) : this.warn(this.write(text));
    };
    this.pager = new Pager(stage, { axis: 'y', size: () => root.clientHeight, enabled, pages: [make('div')], dots: [make('i')] });
    this.draw();
    // Another tab may have changed them.
    addEventListener('storage', e => {
      if (e.key !== reminderKey && e.key !== noteKey) return;
      this.refresh();
    });
    setInterval(() => this.roll(), 1000);
  }

  warn({ problem }) { if (problem) this.onNote(problem); }

  // They were changed in another tab or on another device.
  refresh() {
    this.load();
    this.draw();
  }

  load() {
    // The ones that are still there stay the same objects, because you may be changing one right now.
    const keep = (old = [], saved) => saved.map(each => {
      const known = old.find(({ id }) => id === each.id);
      return known ? Object.assign(known, { again: undefined, repeat: undefined, done: undefined }, each) : each;
    });
    const fading = (this.reminders ?? []).filter(({ done }) => done), reminders = read(reminderKey, each => each?.id && typeof each.text === 'string' && Number.isFinite(each.at));
    this.reminders = [...keep(this.reminders, reminders), ...fading.filter(({ id }) => !reminders.some(each => each.id === id))];
    this.notes = keep(this.notes, read(noteKey, each => each?.id && typeof each.text === 'string'));
  }

  home() { this.pager.use(this.pager.pages, this.pager.dots, 0); }

  // The page where the notes begin.
  get below() { return Math.max(1, Math.ceil(this.reminders.length / perPage)); }

  get open() { return this.reminders.filter(({ done }) => !done).sort((a, b) => goesOff(a) - goesOff(b)); }

  due(now = Date.now()) {
    return this.open.filter(each => goesOff(each) <= now).map(each => ({ id: each.id, text: each.text, at: goesOff(each) }));
  }

  // What is left of today, and what you haven't ticked off from before. In words a model understands.
  today(now = Date.now()) {
    const date = new Date(now), end = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
    return this.open.filter(each => goesOff(each) < end).map(each => this.tell(each, now));
  }

  // What goes off between two times, also when a reminder that repeats goes off before that.
  between(from, to) {
    return this.open.flatMap(each => {
      let at = goesOff(each);
      if (at < from && each.repeat) for (at = each.at; at < from;) at = following(at, each.repeat);
      return at >= from && at < to ? [{ ...each, at, again: undefined }] : [];
    }).sort((a, b) => a.at - b.at).map(each => this.tell(each));
  }

  tell(each, now = Date.now()) {
    const at = goesOff(each);
    return { text: each.text, day: long.format(at), time: hour.format(at), ...each.repeat && { repeat: each.repeat }, ...at <= now && { overdue: true } };
  }

  // Finds the one with this text, or the only one that contains it.
  find(list, text) {
    const plain = String(text ?? '').trim().toLowerCase();
    if (!plain) return null;
    const near = list.filter(each => each.text.toLowerCase().includes(plain));
    return list.find(each => each.text.toLowerCase() === plain) ?? (near.length === 1 ? near[0] : null);
  }

  add(text, at, repeat) {
    text = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, longest.reminder);
    if (!text) return { problem: 'What to be reminded of is missing.' };
    if (this.open.length >= most) return { problem: `There is only room for ${most} reminders.` };
    const reminder = { id: crypto.randomUUID(), text, at, ...Object.hasOwn(repeats, repeat ?? '') && { repeat } };
    this.reminders.push(reminder);
    this.save();
    this.onSet(reminder);
    return { reminder };
  }

  // Later once. A repeating one keeps its usual time.
  postpone(reminder, at) {
    if (reminder.repeat) reminder.again = at;
    else reminder.at = at;
    this.save();
    this.onSet(reminder);
  }

  change(reminder, { text = reminder.text, at, repeat }) {
    Object.assign(reminder, { text, at, repeat: repeat || undefined, again: undefined });
    // It may have been deleted on another device in the meantime.
    if (!this.reminders.includes(reminder)) this.reminders.push(reminder);
    this.save();
    this.onSet(reminder);
  }

  remove(reminder) {
    this.reminders = this.reminders.filter(each => each !== reminder);
    this.save();
  }

  // One that repeats comes back next time. Others stay a few seconds, in case you hit the wrong one.
  tick(reminder) {
    if (reminder.repeat) {
      this.onDone(reminder);
      const now = Date.now();
      do reminder.at = following(reminder.at, reminder.repeat); while (reminder.at <= now);
      delete reminder.again;
      this.save();
      return;
    }
    reminder.done = !reminder.done;
    if (reminder.done) this.onDone(reminder);
    reminder.button?.setAttribute('aria-pressed', String(reminder.done));
    this.store();
    clearTimeout(this.clearing);
    this.clearing = setTimeout(() => {
      this.reminders = this.open;
      this.save();
    }, 3000);
  }

  // A repeating one that nobody ticked off gives way to the next.
  roll(now = Date.now()) {
    let changed = false;
    for (const each of this.reminders) {
      if (!each.repeat) continue;
      for (let next = following(each.at, each.repeat); next <= now; next = following(next, each.repeat)) {
        each.at = next;
        delete each.again;
        changed = true;
      }
    }
    if (changed) this.store();
    // Times such as "Today" change by themselves.
    const looks = this.reminders.map(each => this.when(each, now)).join();
    if (changed || looks !== this.looks) this.draw();
  }

  write(text) {
    text = String(text ?? '').trim().slice(0, longest.note);
    if (!text) return { problem: 'The note is empty.' };
    if (this.notes.length >= most) return { problem: `There is only room for ${most} notes.` };
    this.notes.unshift({ id: crypto.randomUUID(), text });
    this.save();
    return {};
  }

  rewrite(note, text) {
    note.text = text.trim().slice(0, longest.note);
    if (!this.notes.includes(note)) this.notes.unshift(note);
    this.save();
  }

  erase(note) {
    this.notes = this.notes.filter(each => each !== note);
    this.save();
  }

  store() {
    localStorage.setItem(reminderKey, JSON.stringify(this.open.map(({ id, text, at, again, repeat }) => ({ id, text, at, again, repeat }))));
    localStorage.setItem(noteKey, JSON.stringify(this.notes));
  }

  save() {
    this.store();
    this.draw();
  }

  // Empty when it is time.
  when(each, now = Date.now()) {
    const at = goesOff(each), midnight = new Date(now).setHours(0, 0, 0, 0);
    if (at <= now) return '';
    const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - midnight) / 86400000);
    const day = each.repeat && !each.again ? each.repeat === 'weekly' ? `${repeats.weekly} ${weekday.format(at)}` : repeats[each.repeat]
      : days < 1 ? '' : days < 7 ? weekday.format(at) : short.format(at);
    return `${day} ${hour.format(at)}`.trim();
  }

  draw() {
    this.looks = this.reminders.map(each => this.when(each)).join();
    // One you just ticked off keeps its place until it goes.
    const reminders = [...this.reminders].sort((a, b) => goesOff(a) - goesOff(b));
    const pages = [
      ...this.list('Reminders', reminders.map(each => this.row(each)), 'Try “Remind me to call mum at four”', () => this.ask()),
      ...this.list('Notes', this.notes.map(each => this.slip(each)), 'Try “Note that the key is under the mat”', () => this.pen())];
    this.root.querySelectorAll('.panel').forEach(page => page.remove());
    this.levels.before(...pages);
    const dots = pages.map(() => make('i'));
    this.levels.replaceChildren(...dots);
    this.pager.swap(pages, dots);
  }

  list(title, rows, none, add) {
    const pages = [];
    for (let i = 0; i === 0 || i < rows.length; i += perPage) {
      const page = make('div', 'panel code'), head = make('div', 'head'), button = make('button');
      page.setAttribute('role', 'group');
      page.setAttribute('aria-label', title);
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
      button.setAttribute('aria-label', title === 'Notes' ? 'Add note' : 'Add reminder');
      button.onclick = add;
      head.append(make('h3', '', title), button);
      page.append(head, ...rows.length ? rows.slice(i, i + perPage) : [make('p', '', none)]);
      pages.push(page);
    }
    return pages;
  }

  row(reminder) {
    const row = make('div', 'note'), tick = reminder.button = make('button', 'tick'), text = make('button', 'text');
    const when = this.when(reminder), late = !when && !reminder.done;
    tick.append(make('i'));
    tick.setAttribute('aria-label', `Done: ${reminder.text}`);
    tick.setAttribute('aria-pressed', String(Boolean(reminder.done)));
    tick.onclick = () => this.tick(reminder);
    text.append(make('span', '', reminder.text));
    text.title = reminder.text;
    text.onclick = () => this.ask(reminder);
    row.classList.toggle('due', late);
    row.append(tick, text);
    if (late) {
      const later = make('button', 'later', '+10 min');
      later.setAttribute('aria-label', `Again in ten minutes: ${reminder.text}`);
      later.onclick = () => this.postpone(reminder, Date.now() + 10 * minute);
      row.append(later);
    } else row.append(make('small', '', when));
    return row;
  }

  slip(note) {
    const button = make('button', 'note slip');
    button.append(make('span', '', note.text));
    button.onclick = () => this.pen(note);
    return button;
  }

  // Adds a reminder, or changes one.
  ask(reminder) {
    const { reminderDialog } = this, field = name => reminderDialog.querySelector(`[name=${name}]`);
    const at = new Date(reminder && goesOff(reminder) > Date.now() ? goesOff(reminder) : Math.ceil((Date.now() + 30 * minute) / (30 * minute)) * 30 * minute);
    this.edited = reminder;
    reminderDialog.querySelector('h2').textContent = reminder ? 'Change reminder' : 'Add reminder';
    field('text').value = reminder?.text ?? '';
    field('date').value = isoDay(at);
    field('date').min = isoDay(new Date());
    field('time').value = `${two(at.getHours())}:${two(at.getMinutes())}`;
    field('time').setCustomValidity('');
    field('repeat').value = reminder?.repeat ?? '';
    reminderDialog.querySelector('[value=remove]').hidden = !reminder;
    reminderDialog.showModal();
  }

  submit() {
    const field = name => this.reminderDialog.querySelector(`[name=${name}]`), repeat = field('repeat').value;
    const text = field('text').value.trim(), { at } = moment({ date: field('date').value, time: field('time').value, repeat });
    if (!at) {
      field('time').setCustomValidity(clock(field('time').value) ? 'That time has passed.' : 'Write the time like 16:00.');
      field('time').reportValidity();
      return false;
    }
    if (this.edited) this.change(this.edited, { text, at, repeat });
    else this.warn(this.add(text, at, repeat));
    return true;
  }

  pen(note) {
    const { noteDialog } = this;
    this.edited = note;
    noteDialog.querySelector('h2').textContent = note ? 'Your note' : 'Add note';
    noteDialog.querySelector('textarea').value = note?.text ?? '';
    noteDialog.querySelector('[value=remove]').hidden = !note;
    noteDialog.showModal();
  }
}
