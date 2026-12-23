import { Pager } from './pager.js';
import { Events } from './events.js';
import { hour } from './clock.js';

const perPage = 4;
const longest = 12;
const ahead = 60;  // Days.
const problems = {
  passcode: 'That passcode didn’t work.',
  attempts: 'Too many tries. Wait a minute.',
  setup: 'The voice server needs its passcode.',
  calendar: 'A calendar link didn’t open. Check it in Cloudflare.',
  server: 'Couldn’t reach your calendars.'
};
const midnight = (date, days = 0) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

// A timer above the clock, a month below it, and your events below that. The numbers stay the same from month to month
// and glide to their new places.
export class Calendar {
  shown = false;
  wanted = false;  // Another page shows the next event.
  watched = false;  // Glint tells you before a meeting.
  last = 1;  // The page you came from.
  state = 'off';  // Then 'asking' and 'ready'.

  // Without a server there are no events, only the month.
  constructor(root, dialog, stage, { server, enabled, onNote, onChange }) {
    Object.assign(this, { root, dialog, server, onNote, onChange, levels: root.querySelector('.levels') });
    this.above = [root.querySelector('#timer'), root.querySelector('#time')];
    this.panel = root.querySelector('#calendar');
    this.title = this.panel.querySelector('h3');
    this.month = this.panel.querySelector('.month');
    this.mark = this.month.querySelector('b');
    this.events = new Events(server);
    const { locale, timeZone } = new Intl.DateTimeFormat().resolvedOptions();
    const region = new Intl.Locale(locale);
    // 1 is Monday and 7 is Sunday. Many Europeans use American English on their devices, but not its weeks.
    this.first = timeZone.startsWith('Europe/') ? 1 : (region.getWeekInfo?.() ?? region.weekInfo)?.firstDay ?? 1;
    const format = options => new Intl.DateTimeFormat(undefined, options);
    this.format = format({ month: 'long', year: 'numeric' });
    this.long = format({ weekday: 'long', day: 'numeric', month: 'long' });
    this.short = format({ day: 'numeric', month: 'short' });
    this.weekday = format({ weekday: 'short' });
    const letter = format({ weekday: 'narrow' });
    this.panel.querySelector('.week').append(...Array.from({ length: 7 }, (_, index) => {
      const day = document.createElement('span');
      day.textContent = letter.format(new Date(2024, 0, this.first + index));  // 1 January 2024 was a Monday.
      return day;
    }));
    this.days = Array.from({ length: 31 }, (_, index) => {
      const day = document.createElement('span');
      day.append(String(index + 1), ...['google', 'outlook'].map(name => {
        const dot = document.createElement('i');
        dot.className = name;
        return dot;
      }));
      day.style.setProperty('--day', index);
      if (server) day.onclick = () => {
        this.pick(new Date(this.start.getFullYear(), this.start.getMonth(), index + 1));
        this.pager.go(3);
      };
      return day;
    });
    this.month.append(...this.days);
    const [back, next] = this.panel.querySelectorAll('button');
    back.onclick = () => this.turn(-1);
    next.onclick = () => this.turn(1);
    dialog.querySelector('form').onsubmit = e => {
      if (e.submitter?.value !== 'cancel') this.ask(dialog.querySelector('[name=passcode]').value, true);
    };
    this.pager = new Pager(stage, {
      axis: 'y', size: () => root.clientHeight, enabled, pages: this.above, dots: this.above.map(() => document.createElement('i')),
      onPage: page => {
        if (page === 2 && this.last < 2) this.today();
        this.last = page;
        this.look();
      }
    });
    this.today();
    this.home();
    setInterval(() => this.look(), 1000);
  }

  // Back to the time, without a slide.
  home() {
    this.last = 1;
    this.pager.use(this.pager.pages, this.pager.dots, 1);
  }

  today() {
    const now = new Date();
    this.date = now.toDateString();
    this.show(now.getFullYear(), now.getMonth());
    this.pick(midnight(now));
  }

  turn(by) { this.show(this.start.getFullYear(), this.start.getMonth() + by); }

  show(year, month) {
    this.start = new Date(year, month, 1);
    const now = new Date();
    const lead = (this.start.getDay() - this.first + 7) % 7;
    const count = new Date(year, month + 1, 0).getDate();
    const current = now.getFullYear() === this.start.getFullYear() && now.getMonth() === this.start.getMonth();
    const place = (element, day, shown) => {
      element.style.setProperty('--column', (lead + day) % 7);
      element.style.setProperty('--row', Math.floor((lead + day) / 7));
      element.style.scale = shown ? '' : '0';
    };
    this.days.forEach((day, index) => {
      place(day, index, index < count);
      day.ariaHidden = index < count ? null : 'true';
      day.ariaCurrent = current && index + 1 === now.getDate() ? 'date' : null;
    });
    place(this.mark, now.getDate() - 1, current);
    this.month.style.setProperty('--rows', Math.ceil((lead + count) / 7));
    this.title.textContent = this.format.format(this.start);
    this.dot();
  }

  // One dot under a day for each calendar with something on it.
  dot() {
    const { start } = this, end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    const busy = this.days.map(() => new Set());
    for (const event of this.events.between(start, end)) {
      let day = midnight(event.start < start ? start : event.start);
      do {
        busy[day.getDate() - 1].add(event.calendar);
        day = midnight(day, 1);
      } while (day < event.end && day < end);
    }
    this.days.forEach((day, index) => day.dataset.busy = [...busy[index]].join(' '));
  }

  // Lists what comes from this day on.
  pick(day) {
    this.day = day;
    const pages = !this.server ? [] : this.state === 'ready' ? this.lists()
      : [this.state === 'asking' ? this.list('Finding your events…') : this.list('Your own events', this.connectKey())];
    this.root.querySelectorAll('.agenda').forEach(page => page.remove());
    this.levels.before(...pages);
    const all = [...this.above, this.panel, ...pages], dots = all.map(() => document.createElement('i'));
    this.levels.replaceChildren(...dots);
    this.pager.swap(all, dots);
  }

  // What the lists show.
  listed() {
    const now = new Date(), { day } = this;
    return this.events.between(day.getTime() === midnight(now).getTime() ? now : day, midnight(day, ahead)).slice(0, longest);
  }

  lists() {
    const today = midnight(new Date()), { day } = this;
    const isToday = day.getTime() === today.getTime();
    const events = this.listed();
    const title = isToday ? 'Coming up' : `From ${this.long.format(day)}`;
    if (!events.length) return [this.list(isToday ? 'Nothing coming up' : `Nothing from ${this.long.format(day)}`)];
    const pages = [];
    for (let i = 0; i < events.length; i += perPage)
      pages.push(this.list(title, ...events.slice(i, i + perPage).map(event => this.row(event, today))));
    return pages;
  }

  row(event, today) {
    const row = document.createElement('div'), dot = document.createElement('i');
    const when = document.createElement('span'), title = document.createElement('span');
    row.className = 'event';
    dot.className = event.calendar;
    // Something that started earlier is listed under the first day you see.
    const date = midnight(event.start < this.day ? this.day : event.start);
    const timed = !event.allDay && event.start >= this.day, isToday = date.getTime() === today.getTime();
    const near = date >= today && date < midnight(today, 7);
    when.textContent = isToday ? timed ? hour.format(event.start) : 'Today'
      : !near ? this.short.format(date)
      : timed ? `${this.weekday.format(date)} ${hour.format(event.start)}` : this.weekday.format(date);
    title.textContent = row.title = event.title;
    row.append(dot, when, title);
    return row;
  }

  connectKey() {
    const button = document.createElement('button');
    button.textContent = 'Connect calendars';
    button.onclick = () => this.connect();
    return button;
  }

  connect() {
    this.dialog.querySelector('[name=passcode]').value = localStorage.getItem('glint-passcode') ?? '';
    this.dialog.showModal();
  }

  // The next event for the Today page. Something at a set time today goes before a whole day.
  next() {
    if (!this.server || this.state === 'asking') return {};
    if (this.state === 'off') return { connect: () => this.connect() };
    const now = new Date(), events = this.events.between(now, midnight(now, ahead));
    return { event: events.find(({ allDay, start }) => !allDay && start < midnight(now, 1)) ?? events[0] };
  }

  list(title, ...rows) {
    const page = document.createElement('div'), heading = document.createElement('h3');
    page.className = 'panel agenda';
    page.setAttribute('role', 'group');
    page.setAttribute('aria-label', title);
    heading.textContent = title;
    page.append(heading, ...rows);
    return page;
  }

  // Fetch only while events can be seen or Glint watches them, and at most every ten minutes.
  look() {
    const seen = (this.wanted || this.shown && this.pager.page > 1) && !document.hidden;
    if (!this.server || !(seen || this.watched && !this.unlinked) || this.asking || !this.events.stale) return;
    const passcode = localStorage.getItem('glint-passcode');
    if (passcode) this.ask(passcode);
  }

  // Fetches what is old. Resolves to a problem in words, if any.
  async latest() {
    const passcode = localStorage.getItem('glint-passcode');
    if (this.server && this.events.stale && passcode) this.ask(passcode);
    const problem = await this.loading;
    return problem && (problems[problem.code] ?? problems.server);
  }

  ask(passcode, byHand) {
    if (!this.asking) this.loading = this.load(passcode, byHand);
    return this.loading;
  }

  async load(passcode, byHand) {
    this.asking = true;
    if (this.state === 'off') {
      this.state = 'asking';
      this.pick(this.day);
    }
    const problem = await this.events.refresh(passcode);
    this.asking = false;
    if (problem?.code === 'passcode') localStorage.removeItem('glint-passcode');
    const found = this.events.calendars.length;
    if (found) localStorage.setItem('glint-passcode', passcode);
    this.state = found ? 'ready' : 'off';
    this.unlinked = !found && !problem;
    this.dot();
    this.pick(this.day);
    this.onChange();
    // What Glint does out of sight doesn't disturb you.
    if (!byHand && !this.shown && !this.wanted) return problem;
    if (problem) this.onNote(problems[problem.code] ?? problems.server);
    else this.onNote(byHand && !found ? 'Cloudflare has no calendar links yet.' : undefined);
    return problem;
  }

  step(dt) {
    this.pager.step(dt);
    // A new day begins while you look.
    if (this.pager.page > 1 && new Date().toDateString() !== this.date) this.today();
  }
}
