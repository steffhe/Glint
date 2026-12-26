import { Pager } from './pager.js';
import { hour } from './clock.js';
import { grow } from './liquid.js';
import { findStops, departures, weather, summary } from './travel.js';

const todoKey = 'glint-todo', stopKey = 'glint-stop', stationKey = 'glint-station', goingKey = 'glint-going', walkKey = 'glint-walk';
const minute = 60000;
const home = 1;  // The overview, below the trains.
const perPage = 4;
const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const degree = value => `${value < 0 ? '−' : ''}${Math.abs(value)}°`;
const below = input => { const { x, y, height } = input.getBoundingClientRect(); return { x: x + 40, y: y + height }; };
const make = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });

// The weather, the next event and a to-do list. Departures from your stop are below, and trains from
// another station are above.
export class Today {
  shown = false;
  glanced = new Set();  // What the keypad shows: 'weather', 'calls' or 'trains'.
  hours = null;
  calls = null;
  trains = null;
  weatherAt = 0;  // When to ask again.
  callsAt = 0;
  trainsAt = 0;
  loading = {};
  busy = 0;  // How much is on its way that you haven't seen before.
  going = null;  // The departure Glint reminds you of.
  goingAt = 0;

  // next returns { event } from the calendar, or { connect } if there is none yet.
  constructor(root, stage, { stopDialog, todoDialog, goDialog, next, enabled, onNote, onGoing, onDone }) {
    Object.assign(this, { root, stopDialog, todoDialog, goDialog, next, onNote, onGoing, onDone, levels: root.querySelector('.levels') });
    this.panel = root.querySelector('#overview');
    this.sky = root.querySelector('.sky');
    this.upcoming = root.querySelector('.upcoming');
    this.list = root.querySelector('.todos');
    this.weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
    this.short = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
    const saved = key => {
      const stop = read(key);
      return /^NSR:StopPlace:\d+$/.test(stop?.id) ? stop : null;
    };
    this.restore();
    this.stop = saved(stopKey);
    this.station = saved(stationKey);
    this.sky.onclick = () => this.chooseStop();
    this.upcoming.onclick = () => this.next().connect?.();
    todoDialog.querySelector('form').onsubmit = e => {
      const text = todoDialog.querySelector('input').value.trim();
      if (e.submitter?.value !== 'cancel' && text) this.add(text);
    };
    goDialog.querySelector('form').onsubmit = e => {
      if (e.submitter?.value === 'remind') this.remind(this.asked, goDialog.querySelector('input').valueAsNumber);
      else if (e.submitter?.value === 'remove') this.go(null);
    };
    const going = read(goingKey);
    if (going?.at > Date.now() && /^NSR:StopPlace:\d+$/.test(going.stop?.id)) this.going = going;
    this.search();
    this.pager = new Pager(stage, {
      axis: 'y', size: () => root.clientHeight, enabled, pages: [this.panel], dots: [make('i')], onPage: () => {
        this.look();
        this.onNote();
      }
    });
    this.show();
    this.board();
    this.home();
    this.save();
    // Another tab may have changed the list.
    addEventListener('storage', e => { if (e.key === todoKey) this.refresh(); });
    setInterval(() => this.look(), 1000);
  }

  home() { this.pager.use(this.pager.pages, this.pager.dots, home); }

  // Finds stops while you type.
  search() {
    const input = this.stopDialog.querySelector('input'), results = this.stopDialog.querySelector('.results');
    let timer, latest = 0;
    this.stopDialog.querySelector('form').onsubmit = e => { if (e.submitter?.value !== 'cancel') e.preventDefault(); };
    input.oninput = () => {
      clearTimeout(timer);
      const text = input.value.trim(), turn = ++latest;
      if (text.length < 2) { results.replaceChildren(); return; }
      timer = setTimeout(async () => {
        let found;
        try {
          found = await findStops(text);
        } catch (error) {
          console.warn('Stops', error);
        }
        if (turn !== latest) return;
        results.replaceChildren(...found?.length ? found.map(stop => {
          const button = make('button', '', stop.label);
          button.type = 'button';
          button.onclick = () => { this.stopDialog.close(); this.use(stop); };
          return button;
        }) : [make('p', '', found ? 'No stops found.' : 'Couldn’t reach Entur.')]);
        grow(results.children, below(input));
      }, 350);
    };
  }

  chooseStop(trains = false) {
    this.choosing = trains;
    this.stopDialog.querySelector('h2').textContent = trains ? 'Your train station' : 'Your stop';
    this.stopDialog.querySelector('input').value = '';
    this.stopDialog.querySelector('.results').replaceChildren();
    this.stopDialog.showModal();
  }

  use(stop) {
    if (this.choosing) {
      this.station = stop;
      localStorage.setItem(stationKey, JSON.stringify(stop));
      this.trains = null;
      this.trainsAt = 0;
      this.board();
      this.look();
      return;
    }
    this.stop = stop;
    localStorage.setItem(stopKey, JSON.stringify(stop));
    this.hours = this.calls = null;
    this.weatherAt = this.callsAt = 0;
    this.show();
    this.board();
    this.look();
  }

  // Ask only while you look: departures twice a minute, and the weather when a new forecast is due.
  look() {
    const now = Date.now();
    if (this.going && now > this.going.at + minute) this.go(null);
    // A delay counts even if you look at something else.
    if (this.going && now > this.goingAt) this.follow();
    if (!this.shown && !this.glanced.size || document.hidden) return;
    const { page } = this.pager, seen = (what, here) => this.shown && here || this.glanced.has(what);
    if (this.stop && seen('weather', page === home) && now > this.weatherAt) this.fetch('weather');
    if (this.stop && seen('calls', page > home) && now > this.callsAt) this.fetch('calls');
    if (this.station && seen('trains', page < home) && now > this.trainsAt) this.fetch('trains');
    const step = Math.floor(now / 10000);
    if (step === this.step) return;
    this.step = step;
    this.show();
    if (this.calls || this.trains) this.board();
  }

  // Glint reminds you of one departure at a time.
  go(going) {
    this.going = going;
    if (going) localStorage.setItem(goingKey, JSON.stringify(going));
    else localStorage.removeItem(goingKey);
    this.board();
  }

  askWalk(call, stop, trains) {
    const { goDialog } = this, mine = this.going?.id === call.id, walks = read(walkKey);
    this.asked = { ...call, stop, trains };
    goDialog.querySelector('p').textContent = `${call.line} to ${call.to} leaves ${stop.name} at ${hour.format(call.at)}.`;
    goDialog.querySelector('input').value = mine ? this.going.walk : walks?.[stop.id] ?? 10;
    goDialog.querySelector('[value=remove]').hidden = !mine;
    goDialog.showModal();
  }

  remind({ id, at, line, to, cancelled, stop, trains }, walk) {
    localStorage.setItem(walkKey, JSON.stringify({ ...read(walkKey), [stop.id]: walk }));
    this.goingAt = Date.now() + minute;
    this.go({ id, at: at.getTime(), line, to, cancelled, stop, trains, walk });
    this.onGoing();
  }

  // Asks every minute when it is soon time to go. Before that, every ten minutes will do.
  async follow() {
    const { going } = this;
    this.goingAt = Date.now() + (going.at - going.walk * minute - Date.now() < 60 * minute ? 1 : 10) * minute;
    try {
      this.heed(going, await departures(going.stop, going.trains));
    } catch (error) {
      console.warn('Reminder', error);
    }
  }

  // Follows delays and cancellations.
  heed(going, calls) {
    const call = calls.find(({ id }) => id === going.id);
    if (!call || this.going?.id !== going.id) return;
    const at = call.at.getTime(), { cancelled } = call;
    if (at !== this.going.at || cancelled !== this.going.cancelled) this.go({ ...this.going, at, cancelled });
  }

  fetch(what) { return this.loading[what] = this.load(what); }

  // The newest weather, calls or trains, or nothing if there are none.
  async latest(what) {
    await (Date.now() > this[`${what}At`] ? this.fetch(what) : this.loading[what]);
    return what === 'weather' ? this.hours : this[what];
  }

  async load(what) {
    const place = what === 'trains' ? 'station' : 'stop', stop = this[place];
    this[`${what}At`] = Date.now() + minute;
    const first = !(what === 'weather' ? this.hours : this[what]);
    if (first) this.busy++;
    try {
      if (what === 'weather') {
        const { hours, expires } = await weather(stop);
        if (stop !== this.stop) return;
        this.hours = hours;
        this.weatherAt = Math.max(expires || 0, Date.now() + 10 * minute);
        this.show();
      } else {
        const calls = await departures(stop, what === 'trains');
        if (stop !== this[place]) return;
        this[what] = calls;
        if (this.going) this.heed(this.going, calls);
        this[`${what}At`] = Date.now() + 30000;
        this.board();
        if (first) grow(this.root.querySelectorAll('.board:not([inert]) .call'));
      }
      this.onNote();
    } catch (error) {
      console.warn(what, error);
      this.onNote(what === 'weather' ? 'Couldn’t get the weather.' : 'Couldn’t get the departures.');
    } finally {
      if (first) this.busy--;
    }
  }

  show() {
    const [degrees, words] = this.sky.querySelectorAll('span');
    if (!this.stop) {
      this.sky.dataset.parts = 'sun cloud';
      degrees.textContent = '';
      words.textContent = 'Choose your stop for weather and departures';
    } else if (!this.hours) {
      this.sky.dataset.parts = 'cloud';
      degrees.textContent = '–°';
      words.textContent = this.stop.name;
    } else {
      const { temperature, high, low, parts, text } = summary(this.hours);
      this.sky.dataset.parts = parts.join(' ');
      degrees.textContent = degree(temperature);
      words.textContent = `${text}, ${degree(low)} to ${degree(high)}\nMET Norway`;
    }
    const { event, connect } = this.next(), [when, title] = this.upcoming.querySelectorAll('span');
    this.upcoming.disabled = !connect;
    this.upcoming.querySelector('i').className = event?.calendar ?? '';
    when.textContent = event ? this.when(event) : '';
    title.textContent = event?.title ?? (connect ? 'Connect calendars' : 'Nothing coming up');
  }

  // The weather right now, in short.
  get sum() {
    if (!this.hours) return null;
    const { temperature, text } = summary(this.hours);
    return { degrees: degree(temperature), text };
  }

  when({ start, allDay }) {
    const now = new Date(), days = (new Date(start.getFullYear(), start.getMonth(), start.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000;
    if (start <= now) return allDay ? 'Today' : 'Now';
    const day = days < .5 ? '' : days < 6.5 ? this.weekday.format(start) : this.short.format(start);
    return allDay || days >= 6.5 ? day : `${day} ${hour.format(start)}`.trim();
  }

  // Whether the open page lists departures.
  get choosable() { return this.pager.page !== home && Boolean(this.pager.page < home ? this.trains?.length : this.calls?.length); }

  get open() { return this.todos.filter(({ done }) => !done).map(({ text }) => text); }

  restore() {
    const saved = read(todoKey), old = this.todos ?? [];
    // The list used to be saved as texts only.
    this.todos = (Array.isArray(saved) ? saved : []).map(todo => typeof todo === 'string' ? { id: crypto.randomUUID(), text: todo } : todo)
      .filter(todo => todo?.id && typeof todo.text === 'string');
    // One you just ticked off keeps its place until it goes.
    old.forEach((todo, index) => { if (todo.done && !this.todos.some(({ id }) => id === todo.id)) this.todos.splice(index, 0, todo); });
  }

  // The list was changed in another tab or on another device.
  refresh() {
    this.restore();
    this.draw();
  }

  store() { localStorage.setItem(todoKey, JSON.stringify(this.todos.filter(({ done }) => !done).map(({ id, text }) => ({ id, text })))); }

  add(text) {
    this.todos.push({ id: crypto.randomUUID(), text });
    this.save();
  }

  askTodo() {
    this.todoDialog.querySelector('input').value = '';
    this.fill();
    this.todoDialog.showModal();
  }

  // Ticks off the to-do with this text, or the only one that contains it.
  finish(text) {
    const open = this.todos.filter(({ done }) => !done), plain = text.toLowerCase();
    const near = plain ? open.filter(todo => todo.text.toLowerCase().includes(plain)) : [];
    const todo = open.find(todo => todo.text.toLowerCase() === plain) ?? (near.length === 1 ? near[0] : null);
    if (todo) this.tick(todo);
    return Boolean(todo);
  }

  save() {
    this.store();
    this.draw();
  }

  draw() {
    const shown = this.todos.slice(0, perPage - 1), more = this.todos.length - shown.length;
    const add = make('button', 'add', more ? `+ Add · See ${more} more` : '+ Add to-do');
    add.onclick = () => this.askTodo();
    this.list.replaceChildren(...shown.map(todo => todo.button = this.item(todo)), add);
    this.fill();
  }

  // The dialog has room for all of them.
  fill() {
    const { todoDialog, todos } = this;
    todoDialog.querySelector('h2').textContent = todos.length ? 'To-dos' : 'Add to-do';
    todoDialog.querySelector('[value=cancel]').textContent = todos.length ? 'Close' : 'Cancel';
    todoDialog.querySelector('.todos').replaceChildren(...todos.map(todo => todo.twin = this.item(todo)));
  }

  item(todo) {
    const button = make('button');
    button.type = 'button';
    button.append(make('i'), make('span', '', todo.text));
    button.title = todo.text;
    button.setAttribute('aria-pressed', String(Boolean(todo.done)));
    button.onclick = () => this.tick(todo);
    return button;
  }

  // A finished one stays a few seconds, in case you hit the wrong one.
  tick(todo) {
    todo.done = !todo.done;
    if (todo.done) this.onDone(todo);
    for (const button of [todo.button, todo.twin]) button?.setAttribute('aria-pressed', String(todo.done));
    this.store();
    clearTimeout(this.clearing);
    this.clearing = setTimeout(() => {
      this.todos = this.todos.filter(({ done }) => !done);
      this.save();
    }, 3000);
  }

  // The pages with departures: one with trains, and one or two from your stop.
  board() {
    const now = Date.now(), coming = calls => (calls ?? []).filter(({ at }) => at > now - 30000);
    const calls = coming(this.calls).slice(0, 2 * perPage), pages = [];
    for (let i = 0; i < Math.max(1, calls.length); i += perPage)
      pages.push(this.departures(this.stop, this.calls, calls.slice(i, i + perPage), false, now));
    const trains = this.departures(this.station, this.trains, coming(this.trains).slice(0, perPage), true, now);
    this.root.querySelectorAll('.board').forEach(page => page.remove());
    this.panel.before(trains);
    this.levels.before(...pages);
    const all = [trains, this.panel, ...pages], dots = all.map(() => make('i'));
    this.levels.replaceChildren(...dots);
    this.pager.swap(all, dots);
  }

  departures(place, known, calls, trains, now) {
    const kind = trains ? 'Trains' : 'Departures', page = make('div', 'panel board');
    const stop = make('button', 'stop', place ? `${kind} · ${place.name}` : trains ? 'Choose your train station' : 'Choose your stop');
    stop.title = place?.name ?? '';
    page.setAttribute('role', 'group');
    page.setAttribute('aria-label', kind);
    stop.onclick = () => this.chooseStop(trains);
    page.append(stop, ...calls.map(call => this.row(call, now, place, trains)));
    if (place && !calls.length) page.append(make('p', '', !known ? 'Finding departures…' : trains ? 'No trains in the next day' : 'No departures today'));
    return page;
  }

  row(call, now, place, trains) {
    const { id, at, live, cancelled, to, line, mode } = call, mine = this.going?.id === id;
    const row = make(cancelled && !mine ? 'div' : 'button', 'call'), minutes = Math.floor((at - now) / minute);
    const badge = make('b', '', line);
    badge.dataset.mode = mode;
    const time = make('span', live ? 'live' : '', cancelled ? 'Cancelled' : minutes < 1 ? 'Now' : minutes < 15 ? `${minutes} min` : hour.format(at));
    row.classList.toggle('cancelled', cancelled);
    row.title = to;
    if (row.matches('button')) {
      row.setAttribute('aria-pressed', String(mine));
      row.onclick = () => this.askWalk(call, place, trains);
    }
    row.append(badge, make('span', '', to), time);
    return row;
  }
}
