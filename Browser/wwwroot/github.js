import { Pager } from './pager.js';
import { grow } from './liquid.js';

const weeks = 20, perPage = 4;
const problems = {
  passcode: 'That passcode didn’t work.',
  attempts: 'Too many tries. Wait a minute.',
  setup: 'The voice server needs its passcode.',
  missing: 'Cloudflare has no GitHub token yet.',
  github: 'GitHub refused the token. It may have expired.',
  server: 'Couldn’t reach GitHub.'
};
const words = {
  running: 'Running', success: 'Passed', failure: 'Failed', cancelled: 'Cancelled',
  review: 'Review', draft: 'Draft', open: 'Open', approved: 'Approved', changes: 'Changes'
};
const make = (tag, className = '', text = '') => Object.assign(document.createElement(tag), { className, textContent: text });

// Your contributions, with the latest builds and open pull requests below. The voice server
// asks GitHub, because it keeps the token.
export class GitHub {
  shown = false;
  glanced = false;  // A key shows some of it.
  watched = false;  // Glint tells you when a build fails.
  data = null;
  askAt = 0;

  constructor(root, dialog, stage, { server, enabled, onNote }) {
    Object.assign(this, { root, dialog, server, onNote, levels: root.querySelector('.levels') });
    this.number = new Intl.NumberFormat();
    dialog.querySelector('form').onsubmit = e => {
      if (e.submitter?.value !== 'cancel') this.ask(dialog.querySelector('[name=passcode]').value);
    };
    this.pager = new Pager(stage, {
      axis: 'y', size: () => root.clientHeight, enabled, pages: [make('div')], dots: [make('i')]
    });
    this.draw();
    setInterval(() => this.look(), 1000);
  }

  get linked() { return Boolean(localStorage.getItem('glint-github') && localStorage.getItem('glint-passcode')); }

  // The page where the pull requests begin.
  get below() { return 1 + Math.max(1, Math.ceil((this.data?.builds.length ?? 0) / perPage)); }

  home() { this.pager.use(this.pager.pages, this.pager.dots, 0); }

  // Ask only while you look or Glint watches the builds: every two minutes, or every minute while something builds.
  look() {
    if (!this.server || !(this.shown || this.glanced || this.watched) || document.hidden || this.asking || Date.now() < this.askAt) return;
    // The passcode may be there for Talk alone, so the first time is up to you.
    const passcode = localStorage.getItem('glint-github') && localStorage.getItem('glint-passcode');
    if (passcode) this.ask(passcode);
  }

  // Asks if the answer is old. Resolves to a problem in words, if any.
  async latest() {
    if (!this.data || Date.now() >= this.askAt) this.ask(localStorage.getItem('glint-passcode'));
    const problem = await this.loading;
    return problem && (problems[problem] ?? problems.server);
  }

  ask(passcode) {
    if (!this.asking) this.loading = this.load(passcode);
    return this.loading;
  }

  async load(passcode) {
    this.asking = true;
    const fresh = !this.data;
    if (fresh) this.draw();
    let problem;
    try {
      const response = await fetch(new URL('github', this.server), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passcode })
      });
      const answer = await response.json();
      if (response.ok) this.data = answer;
      else problem = answer.error;
    } catch (error) {
      console.warn('GitHub', error);
      problem = 'server';
    }
    this.asking = false;
    this.askAt = Date.now() + (this.data?.builds.some(({ state }) => state === 'running') ? 60000 : 120000);
    if (!problem) {
      localStorage.setItem('glint-passcode', passcode);
      localStorage.setItem('glint-github', 'on');
    } else if (problem === 'passcode') localStorage.removeItem('glint-passcode');
    if (problem === 'passcode' || problem === 'missing') {
      localStorage.removeItem('glint-github');
      this.data = null;
    }
    this.draw();
    if (fresh && this.data) grow(this.root.querySelectorAll('.panel:not([inert]) > *'));
    // What Glint does out of sight doesn't disturb you.
    if (this.shown || this.glanced) this.onNote(problem && (problems[problem] ?? problems.server));
    return problem;
  }

  connect() {
    this.dialog.querySelector('[name=passcode]').value = localStorage.getItem('glint-passcode') ?? '';
    this.dialog.showModal();
  }

  draw() {
    const pages = this.data ? [this.overview(), ...this.list('Builds', 'No builds yet', this.data.builds),
      ...this.list('Pull requests', 'No open pull requests', this.data.pulls)] : [this.start()];
    this.root.querySelectorAll('.panel').forEach(page => page.remove());
    this.levels.before(...pages);
    const dots = pages.map(() => make('i'));
    this.levels.replaceChildren(...dots);
    this.pager.swap(pages, dots);
  }

  panel(title, ...rows) {
    const page = make('div', 'panel code');
    page.setAttribute('role', 'group');
    page.setAttribute('aria-label', title);
    page.append(make('h3', '', title), ...rows);
    return page;
  }

  start() {
    if (!this.server) return this.panel('GitHub needs the voice server');
    if (this.asking || this.linked)
      return this.panel('Asking GitHub…');
    const button = make('button', 'primary', 'Connect GitHub');
    button.onclick = () => this.connect();
    return this.panel('Your work on GitHub', button);
  }

  get facts() {
    const { days } = this.data, today = days.length - 1;
    // A day without contributions yet doesn't end the streak.
    let from = today, streak = 0;
    if (!days[from]?.count) from--;
    while (days[from - streak]?.count) streak++;
    return { contributions_today: days[today]?.count ?? 0, days_in_a_row: streak, contributions_in_a_year: days.reduce((sum, { count }) => sum + count, 0) };
  }

  overview() {
    const { login, days } = this.data, today = days.length - 1;
    const grid = make('div', 'grid');
    grid.setAttribute('aria-hidden', 'true');
    // GitHub's weeks begin on Sunday, and the last one ends today.
    const last = today < 0 ? 0 : new Date(`${days[today].date}T00:00Z`).getUTCDay();
    grid.append(...days.slice(-(7 * (weeks - 1) + last + 1)).map(({ level }) => {
      const day = make('i');
      day.dataset.level = level;
      return day;
    }));
    const { contributions_today, days_in_a_row, contributions_in_a_year } = this.facts;
    const facts = make('div', 'facts');
    facts.append(...[
      [contributions_today, 'today'], [days_in_a_row, 'days in a row'], [contributions_in_a_year, 'in a year']
    ].map(([value, label]) => {
      const fact = make('span');
      fact.append(make('b', '', this.number.format(value)), ` ${label}`);
      return fact;
    }));
    return this.panel(login, grid, facts);
  }

  list(title, none, items) {
    const pages = [];
    for (let i = 0; i === 0 || i < items.length; i += perPage)
      pages.push(this.panel(title, ...items.length ? items.slice(i, i + perPage).map(item => this.row(item)) : [make('p', '', none)]));
    return pages;
  }

  row({ repo, title, state, url }) {
    const row = make('a', 'job');
    if (url.startsWith('https://github.com/')) row.href = url;
    row.target = '_blank';
    row.rel = 'noopener';
    row.draggable = false;
    row.title = `${repo}: ${title}`;
    row.dataset.state = state;
    row.append(make('i'), make('b', '', repo), make('span', '', title), make('span', '', words[state] ?? state));
    return row;
  }
}
