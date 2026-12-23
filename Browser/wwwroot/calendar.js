import { Pager } from './pager.js';

// A month below the clock. The numbers stay the same from month to month and glide to their new places.
export class Calendar {
  constructor(root, stage, { enabled }) {
    this.panel = root.querySelector('#calendar');
    this.title = this.panel.querySelector('h3');
    this.month = this.panel.querySelector('.month');
    this.mark = this.month.querySelector('b');
    const { locale, timeZone } = new Intl.DateTimeFormat().resolvedOptions();
    const region = new Intl.Locale(locale);
    // 1 is Monday and 7 is Sunday. Many Europeans use American English on their devices, but not its weeks.
    this.first = timeZone.startsWith('Europe/') ? 1 : (region.getWeekInfo?.() ?? region.weekInfo)?.firstDay ?? 1;
    this.format = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
    const letter = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' });
    this.panel.querySelector('.week').append(...Array.from({ length: 7 }, (_, index) => {
      const day = document.createElement('span');
      day.textContent = letter.format(new Date(2024, 0, this.first + index));  // 1 January 2024 was a Monday.
      return day;
    }));
    this.days = Array.from({ length: 31 }, (_, index) => {
      const day = document.createElement('span');
      day.textContent = index + 1;
      day.style.setProperty('--day', index);
      return day;
    });
    this.month.append(...this.days);
    const [back, next] = this.panel.querySelectorAll('button');
    back.onclick = () => this.turn(-1);
    next.onclick = () => this.turn(1);
    this.pager = new Pager(stage, {
      axis: 'y', size: () => root.clientHeight, enabled,
      pages: [root.querySelector('#time'), this.panel], dots: [...root.querySelectorAll('.levels i')],
      onPage: page => { if (page === 1) this.today(); }
    });
    this.today();
  }

  // Back to the time, without a slide.
  home() { this.pager.use(this.pager.pages, this.pager.dots, 0); }

  today() {
    const now = new Date();
    this.date = now.toDateString();
    this.show(now.getFullYear(), now.getMonth());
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
  }

  step(dt) {
    this.pager.step(dt);
    // A new day begins while you look.
    if (this.panel.style.visibility !== 'hidden' && new Date().toDateString() !== this.date) this.today();
  }
}
