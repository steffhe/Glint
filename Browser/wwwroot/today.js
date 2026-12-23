import { Pager } from './pager.js';
import { findStops, departures, weather, summary } from './travel.js';

const todoKey = 'glint-todo', stopKey = 'glint-stop';
const perPage = 4;
const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const degree = value => `${value < 0 ? '−' : ''}${Math.abs(value)}°`;
const make = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });

// The weather, the next event and a to-do list. Departures from your stop are below.
export class Today {
  shown = false;
  hours = null;
  calls = null;
  weatherAt = 0;  // When to ask again.
  callsAt = 0;

  // next returns { event } from the calendar, or { connect } if there is none yet.
  constructor(root, stage, { stopDialog, todoDialog, next, enabled, onNote }) {
    Object.assign(this, { root, stopDialog, todoDialog, next, onNote, levels: root.querySelector('.levels') });
    this.panel = root.querySelector('#overview');
    this.sky = root.querySelector('.sky');
    this.upcoming = root.querySelector('.upcoming');
    this.list = root.querySelector('.todos');
    this.hour = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
    this.weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
    this.short = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
    const todos = read(todoKey), stop = read(stopKey);
    this.todos = Array.isArray(todos) ? todos.map(text => ({ text: String(text) })) : [];
    this.stop = /^NSR:StopPlace:\d+$/.test(stop?.id) ? stop : null;
    this.sky.onclick = () => this.chooseStop();
    this.upcoming.onclick = () => this.next().connect?.();
    todoDialog.querySelector('form').onsubmit = e => {
      const text = todoDialog.querySelector('input').value.trim();
      if (e.submitter?.value !== 'cancel' && text) {
        this.todos.push({ text });
        this.save();
      }
    };
    this.search();
    this.pager = new Pager(stage, {
      axis: 'y', size: () => root.clientHeight, enabled, pages: [this.panel], dots: [make('i')], onPage: () => this.look()
    });
    this.show();
    this.board();
    this.save();
    setInterval(() => this.look(), 1000);
  }

  home() { this.pager.use(this.pager.pages, this.pager.dots, 0); }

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

  chooseStop() {
    this.stopDialog.querySelector('input').value = '';
    this.stopDialog.querySelector('.results').replaceChildren();
    this.stopDialog.showModal();
  }

  use(stop) {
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
    if (this.stop && !this.pager.page && now > this.weatherAt) this.fetch('weather');
    if (this.stop && this.pager.page && now > this.callsAt) this.fetch('calls');
    const minute = Math.floor(now / 10000);
    if (minute === this.minute) return;
    this.minute = minute;
    this.show();
    if (this.calls) this.board();
  }

  async fetch(what) {
    const { stop } = this;
    this[`${what}At`] = Date.now() + 60000;
    try {
      if (what === 'weather') {
        const { hours, expires } = await weather(stop);
        if (stop !== this.stop) return;
        this.hours = hours;
        this.weatherAt = Math.max(expires || 0, Date.now() + 600000);
        this.show();
      } else {
        const calls = await departures(stop);
        if (stop !== this.stop) return;
        this.calls = calls;
        this.callsAt = Date.now() + 30000;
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
    return allDay || days >= 6.5 ? day : `${day} ${this.hour.format(start)}`.trim();
  }

  save() {
    localStorage.setItem(todoKey, JSON.stringify(this.todos.filter(({ done }) => !done).map(({ text }) => text)));
    const shown = this.todos.slice(0, perPage - 1), more = this.todos.length - shown.length;
    const add = make('button', 'add', more ? `+ Add · ${more} more` : '+ Add to-do');
    add.onclick = () => {
      this.todoDialog.querySelector('input').value = '';
      this.todoDialog.showModal();
    };
    this.list.replaceChildren(...shown.map(todo => {
      const button = make('button'), text = make('span', '', todo.text);
      button.append(make('i'), text);
      button.title = todo.text;
      button.setAttribute('aria-pressed', String(Boolean(todo.done)));
      button.onclick = () => this.tick(todo, button);
      return button;
    }), add);
  }

  // A finished one stays a few seconds, in case you hit the wrong one.
  tick(todo, button) {
    todo.done = !todo.done;
    button.setAttribute('aria-pressed', String(todo.done));
    localStorage.setItem(todoKey, JSON.stringify(this.todos.filter(({ done }) => !done).map(({ text }) => text)));
    clearTimeout(this.clearing);
    this.clearing = setTimeout(() => {
      this.todos = this.todos.filter(({ done }) => !done);
      this.save();
    }, 3000);
  }

  // The pages with departures.
  board() {
    const now = Date.now(), calls = (this.calls ?? []).filter(({ at }) => at > now - 30000).slice(0, 2 * perPage);
    const pages = [];
    for (let i = 0; i < Math.max(1, calls.length); i += perPage) {
      const page = make('div', 'panel board'), stop = make('button', 'stop', this.stop?.name ?? 'Choose your stop');
      page.setAttribute('role', 'group');
      page.setAttribute('aria-label', 'Departures');
      stop.onclick = () => this.chooseStop();
      page.append(stop, ...calls.slice(i, i + perPage).map(call => this.row(call, now)));
      if (this.stop && !calls.length) page.append(make('p', '', this.calls ? 'No departures today' : 'Finding departures…'));
      pages.push(page);
    }
    this.root.querySelectorAll('.board').forEach(page => page.remove());
    this.levels.before(...pages);
    const all = [this.panel, ...pages], dots = all.map(() => make('i'));
    this.levels.replaceChildren(...dots);
    this.pager.swap(all, dots);
  }

  row({ at, live, cancelled, to, line, mode }, now) {
    const row = make('div', 'call'), minutes = Math.floor((at - now) / 60000);
    const badge = make('b', '', line);
    badge.dataset.mode = mode;
    const time = make('span', live ? 'live' : '', cancelled ? 'Cancelled' : minutes < 1 ? 'Now' : minutes < 15 ? `${minutes} min` : this.hour.format(at));
    row.classList.toggle('cancelled', cancelled);
    row.title = to;
    row.append(badge, make('span', '', to), time);
    return row;
  }
}
