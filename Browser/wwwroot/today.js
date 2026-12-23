import { Pager } from './pager.js';
import { hour } from './clock.js';
import { findStops, departures, weather, summary } from './travel.js';

const todoKey = 'glint-todo', stopKey = 'glint-stop', stationKey = 'glint-station';
const home = 1;  // The overview, below the trains.
const perPage = 4;
const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const degree = value => `${value < 0 ? '−' : ''}${Math.abs(value)}°`;
const make = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });

// The weather, the next event and a to-do list. Departures from your stop are below, and trains from
// another station are above.
export class Today {
  shown = false;
  hours = null;
  calls = null;
  trains = null;
  weatherAt = 0;  // When to ask again.
  callsAt = 0;
  trainsAt = 0;
  loading = {};

  // next returns { event } from the calendar, or { connect } if there is none yet.
  constructor(root, stage, { stopDialog, todoDialog, next, enabled, onNote }) {
    Object.assign(this, { root, stopDialog, todoDialog, next, onNote, levels: root.querySelector('.levels') });
    this.panel = root.querySelector('#overview');
    this.sky = root.querySelector('.sky');
    this.upcoming = root.querySelector('.upcoming');
    this.list = root.querySelector('.todos');
    this.weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
    this.short = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
    const todos = read(todoKey), saved = key => {
      const stop = read(key);
      return /^NSR:StopPlace:\d+$/.test(stop?.id) ? stop : null;
    };
    this.todos = Array.isArray(todos) ? todos.map(text => ({ text: String(text) })) : [];
    this.stop = saved(stopKey);
    this.station = saved(stationKey);
    this.sky.onclick = () => this.chooseStop();
    this.upcoming.onclick = () => this.next().connect?.();
    todoDialog.querySelector('form').onsubmit = e => {
      const text = todoDialog.querySelector('input').value.trim();
      if (e.submitter?.value !== 'cancel' && text) this.add(text);
    };
    this.search();
    this.pager = new Pager(stage, {
      axis: 'y', size: () => root.clientHeight, enabled, pages: [this.panel], dots: [make('i')], onPage: () => this.look()
    });
    this.show();
    this.board();
    this.home();
    this.save();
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
    if (!this.shown || document.hidden) return;
    const now = Date.now();
    const { page } = this.pager;
    if (this.stop && page === home && now > this.weatherAt) this.fetch('weather');
    if (this.stop && page > home && now > this.callsAt) this.fetch('calls');
    if (this.station && page < home && now > this.trainsAt) this.fetch('trains');
    const minute = Math.floor(now / 10000);
    if (minute === this.minute) return;
    this.minute = minute;
    this.show();
    if (this.calls || this.trains) this.board();
  }

  fetch(what) { return this.loading[what] = this.load(what); }

  // The newest weather, calls or trains, or nothing if there are none.
  async latest(what) {
    await (Date.now() > this[`${what}At`] ? this.fetch(what) : this.loading[what]);
    return what === 'weather' ? this.hours : this[what];
  }

  async load(what) {
    const place = what === 'trains' ? 'station' : 'stop', stop = this[place];
    this[`${what}At`] = Date.now() + 60000;
    try {
      if (what === 'weather') {
        const { hours, expires } = await weather(stop);
        if (stop !== this.stop) return;
        this.hours = hours;
        this.weatherAt = Math.max(expires || 0, Date.now() + 600000);
        this.show();
      } else {
        const calls = await departures(stop, what === 'trains');
        if (stop !== this[place]) return;
        this[what] = calls;
        this[`${what}At`] = Date.now() + 30000;
        this.board();
      }
      this.onNote();
    } catch (error) {
      console.warn(what, error);
      this.onNote(what === 'weather' ? 'Couldn’t get the weather.' : 'Couldn’t get the departures.');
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

  when({ start, allDay }) {
    const now = new Date(), days = (new Date(start.getFullYear(), start.getMonth(), start.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000;
    if (start <= now) return allDay ? 'Today' : 'Now';
    const day = days < .5 ? '' : days < 6.5 ? this.weekday.format(start) : this.short.format(start);
    return allDay || days >= 6.5 ? day : `${day} ${hour.format(start)}`.trim();
  }

  get open() { return this.todos.filter(({ done }) => !done).map(({ text }) => text); }

  add(text) {
    this.todos.push({ text });
    this.save();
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
    localStorage.setItem(todoKey, JSON.stringify(this.open));
    const shown = this.todos.slice(0, perPage - 1), more = this.todos.length - shown.length;
    const add = make('button', 'add', more ? `+ Add · ${more} more` : '+ Add to-do');
    add.onclick = () => {
      this.todoDialog.querySelector('input').value = '';
      this.todoDialog.showModal();
    };
    this.list.replaceChildren(...shown.map(todo => {
      const button = todo.button = make('button'), text = make('span', '', todo.text);
      button.append(make('i'), text);
      button.title = todo.text;
      button.setAttribute('aria-pressed', String(Boolean(todo.done)));
      button.onclick = () => this.tick(todo);
      return button;
    }), add);
  }

  // A finished one stays a few seconds, in case you hit the wrong one.
  tick(todo) {
    todo.done = !todo.done;
    todo.button?.setAttribute('aria-pressed', String(todo.done));
    localStorage.setItem(todoKey, JSON.stringify(this.open));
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
    page.append(stop, ...calls.map(call => this.row(call, now)));
    if (place && !calls.length) page.append(make('p', '', !known ? 'Finding departures…' : trains ? 'No trains in the next day' : 'No departures today'));
    return page;
  }

  row({ at, live, cancelled, to, line, mode }, now) {
    const row = make('div', 'call'), minutes = Math.floor((at - now) / 60000);
    const badge = make('b', '', line);
    badge.dataset.mode = mode;
    const time = make('span', live ? 'live' : '', cancelled ? 'Cancelled' : minutes < 1 ? 'Now' : minutes < 15 ? `${minutes} min` : hour.format(at));
    row.classList.toggle('cancelled', cancelled);
    row.title = to;
    row.append(badge, make('span', '', to), time);
    return row;
  }
}
