import { Pager } from './pager.js';
import { grow } from './liquid.js';

const perPage = 3, longest = 12000;
const problems = {
  passcode: 'That passcode didn’t work.',
  attempts: 'Too many tries. Wait a minute.',
  setup: 'The voice server needs its passcode.',
  missing: 'The voice server has no memory yet.',
  full: 'Glint’s memory is full.',
  server: 'Couldn’t reach Glint’s memory.'
};
const make = (tag, className = '', text = '') => Object.assign(document.createElement(tag), { className, textContent: text });

// What Glint knows about you, with your earlier conversations below. The voice server keeps the
// notes and writes them. This page only collects a conversation until it ends, then hands it over.
export class Memory {
  shown = false;
  notes = null;
  #lines = [];
  #chapter = crypto.randomUUID();  // One note per conversation, even if you go from writing to talking.
  #wiped = 0;
  #askAt = 0;
  #turn = 0;

  constructor(root, dialog, stage, { server, enabled, onNote, onForget }) {
    Object.assign(this, { root, dialog, server, onNote, onForget, levels: root.querySelector('.levels') });
    dialog.querySelector('form').onsubmit = e => {
      if (e.submitter?.value !== 'cancel') this.load(dialog.querySelector('[name=passcode]').value);
    };
    this.pager = new Pager(stage, { axis: 'y', size: () => root.clientHeight, enabled, pages: [make('div')], dots: [make('i')] });
    this.draw();
  }

  home() { this.pager.use(this.pager.pages, this.pager.dots, 0); }

  about(kind) { return (this.notes ?? []).filter(note => note.kind === kind).sort((a, b) => b.at - a.at); }

  // The page where the conversations begin.
  get talks() { return this.notes ? Math.max(1, Math.ceil(this.about('fact').length / perPage)) : 0; }

  look() {
    if (!this.server || !this.shown || this.loading || Date.now() < this.#askAt) return;
    const passcode = localStorage.getItem('glint-passcode');
    if (passcode) this.load(passcode);
  }

  // Resolves to a problem in words, if any.
  load(passcode = localStorage.getItem('glint-passcode')) {
    const fresh = !this.notes;
    this.loading ??= this.#ask({}, passcode).then(({ problem }) => {
      this.loading = null;
      if (!problem) localStorage.setItem('glint-passcode', passcode);
      this.draw();
      if (fresh && this.notes) grow(this.root.querySelectorAll('.panel:not([inert]) .note'));
      this.onNote(problem);
      return problem;
    });
    if (fresh) this.draw();
    return this.loading;
  }

  async remember(text) { return this.#change({ remember: text }); }

  async forget(numbers) {
    // Otherwise the conversation under way could bring it back.
    this.#wiped++;
    this.#lines = [];
    this.#chapter = crypto.randomUUID();
    this.onForget();
    return this.#change({ forget: numbers });
  }

  async #change(change) {
    const answer = await this.#ask(change);
    if (!answer.problem) this.draw();
    return answer;
  }

  async #ask(body, passcode = localStorage.getItem('glint-passcode')) {
    let problem;
    const turn = ++this.#turn;
    this.#askAt = Date.now() + 20000;
    try {
      const response = await fetch(new URL('memory', this.server), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passcode, ...body }),
        keepalive: true  // Arrives even if you close the page.
      });
      const answer = await response.json();
      if (response.ok && Array.isArray(answer.notes)) {
        // A slow answer must not bring back what a later one removed.
        if (turn === this.#turn || !this.notes) this.notes = answer.notes;
        else {
          this.#askAt = 0;
          this.look();
        }
        return answer;
      }
      problem = answer.error;
    } catch (error) {
      console.warn('Memory', error);
      problem = 'server';
    }
    if (problem === 'passcode') {
      localStorage.removeItem('glint-passcode');
      this.notes = null;
    }
    return { problem: problems[problem] ?? problems.server };
  }

  // A new conversation, unless it continues the last one.
  begin() {
    this.save();
    this.#chapter = crypto.randomUUID();
  }

  hear(who, text) {
    const last = this.#lines.at(-1);
    if (last?.who === who) last.text += text;
    else this.#lines.push({ who, text });
    let size = this.#lines.reduce((sum, line) => sum + line.text.length, 0);
    while (size > longest && this.#lines.length > 1) size -= this.#lines.shift().text.length;
  }

  // Hands the conversation over to be remembered. If that fails, it goes along with the next one.
  async save() {
    const lines = this.#lines, wiped = this.#wiped;
    const said = lines.filter(({ who }) => who === 'you').map(({ text }) => text).join(' ').trim();
    if (!this.server || !/\s/.test(said) || !localStorage.getItem('glint-passcode')) return;
    this.#lines = [];
    const { problem } = await this.#ask({ conversation: lines, chapter: this.#chapter });
    if (!problem) this.draw();
    else if (wiped === this.#wiped) this.#lines = [...lines, ...this.#lines];
  }

  draw() {
    const pages = this.notes ? [...this.list('fact', 'What I know about you', 'Nothing yet. Tell me your name!'),
      ...this.list('talk', 'What we’ve talked about', 'No conversations yet'), ...this.notes.length ? [this.end()] : []] : [this.start()];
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
    if (!this.server) return this.panel('Memory needs the voice server');
    if (this.loading) return this.panel('Trying to remember…');
    const button = make('button', 'primary', 'Open my memory');
    button.onclick = () => {
      this.dialog.querySelector('[name=passcode]').value = localStorage.getItem('glint-passcode') ?? '';
      this.dialog.showModal();
    };
    return this.panel('What I remember about you', button);
  }

  list(kind, title, none) {
    const notes = this.about(kind), pages = [];
    for (let i = 0; i === 0 || i < notes.length; i += perPage)
      pages.push(this.panel(title, ...notes.length ? notes.slice(i, i + perPage).map(note => this.row(note)) : [make('p', '', none)]));
    return pages;
  }

  row({ number, kind, text, at }) {
    const row = make('div', 'note'), words = make('span', '', text);
    // A long note shows all of itself when you tap it.
    words.onclick = () => row.classList.toggle('whole');
    if (kind === 'talk') row.append(make('small', '', new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(at)));
    row.append(words, this.eraser('Forget', `Forget: ${text}`, async () => {
      const { problem } = await this.forget([number]);
      this.onNote(problem);
    }, row));
    return row;
  }

  end() {
    const page = this.panel('Start over?');
    page.append(make('p', '', 'This deletes every note for good.'), this.eraser('Forget everything', 'Forget everything', async () => {
      const { problem } = await this.forget('all');
      this.onNote(problem);
      if (!problem) this.home();
    }));
    return page;
  }

  // The first tap asks, and the second one deletes.
  eraser(label, name, run, row) {
    const button = make('button', '', row ? '' : label);
    button.setAttribute('aria-label', name);
    if (row) button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
    let timer;
    const calm = () => {
      clearTimeout(timer);
      button.classList.remove('sure');
      if (row) button.replaceChildren(icon);
      else button.textContent = label;
      button.setAttribute('aria-label', name);
    };
    const icon = button.firstChild;
    button.onclick = async () => {
      if (!button.classList.contains('sure')) {
        button.classList.add('sure');
        button.textContent = row ? 'Forget?' : 'Tap again to forget';
        button.setAttribute('aria-label', `${name}? Press again to confirm.`);
        timer = setTimeout(calm, 4000);
        return;
      }
      clearTimeout(timer);
      button.disabled = true;
      if (row && !this.pager.reduced)
        await row.animate([{ scale: '1' }, { scale: '1.04 .8', offset: .35 }, { scale: '0' }], { duration: 320, easing: 'ease-in', fill: 'forwards' }).finished;
      await run();
      // It is still there if it could not be deleted.
      if (!button.isConnected) return;
      row?.getAnimations().forEach(animation => animation.cancel());
      button.disabled = false;
      calm();
    };
    return button;
  }
}
