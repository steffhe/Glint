const second = 1000, minute = 60000;
export const tools = { claude: 'Claude', codex: 'Codex', copilot: 'Copilot' };
const problems = {
  passcode: 'That passcode didn’t work.',
  attempts: 'Too many tries. Wait a minute.',
  setup: 'The voice server needs its passcode.'
};

// Two sessions in the same place get a number each.
export function named(sessions) {
  const count = new Map();
  return sessions.map(session => {
    const place = `${session.tool} ${session.project}`, number = (count.get(place) ?? 0) + 1;
    count.set(place, number);
    return { ...session, name: number > 1 ? `${session.project} ${number}` : session.project };
  });
}

// How your AI coding sessions are doing. The helper on your computer tells the voice server, and Glint asks it.
export class Agents {
  glanced = false;  // You can see the keys.
  watched = false;  // Glint tells you when one needs you.
  linked = false;  // A computer has reported.
  sessions = null;
  #at = 0;
  #busy = false;

  constructor(dialog, { server, onChange, onNote, store = localStorage, ask = (...how) => fetch(...how), hidden = () => document.hidden }) {
    Object.assign(this, { dialog, server, onChange, onNote, store, ask, hidden });
  }

  start() {
    const { dialog } = this, command = dialog.querySelector('code'), copy = dialog.querySelector('[data-copy]');
    // The program is part of this page, and runs without being saved first.
    command.textContent = `node -e "fetch('${new URL('glint-helper.mjs', document.baseURI)}').then(r=>r.text()).then(t=>import('data:text/javascript,'+encodeURIComponent(t)))"`;
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(command.textContent);
        copy.textContent = 'Copied';
      } catch {
        getSelection().selectAllChildren(command);
      }
    };
    dialog.onclose = () => { copy.textContent = 'Copy'; };
    dialog.querySelector('form').onsubmit = async e => {
      if (e.submitter?.value !== 'show') return;
      const passcode = dialog.querySelector('[name=passcode]').value, problem = await this.load(passcode);
      if (!problem) this.store.setItem('glint-passcode', passcode);
      this.onNote(problem ? problems[problem] ?? 'Couldn’t reach the voice server.' : this.linked ? '' : 'Nothing from your computer yet');
    };
    setInterval(() => this.look(), second);
    document.addEventListener('visibilitychange', () => {
      if (!this.hidden()) this.#at = 0;
      this.look();
    });
  }

  connect() {
    this.dialog.querySelector('[name=passcode]').value = this.store.getItem('glint-passcode') ?? '';
    this.dialog.showModal();
  }

  // Asks once by itself, and goes on only if a computer has reported or you are looking.
  look(now = Date.now()) {
    if (!this.server || this.#busy || this.hidden() || now < this.#at) return;
    if (this.sessions && !this.glanced && !(this.linked && this.watched)) return;
    const passcode = this.store.getItem('glint-passcode');
    if (passcode) return this.load(passcode);
  }

  async load(passcode, more) {
    this.#busy = true;
    let problem;
    try {
      const response = await this.ask(new URL('agents', this.server), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passcode, ...more }), signal: AbortSignal.timeout(10 * second)
      });
      const answer = await response.json();
      if (!response.ok) problem = answer.error;
      // An older voice server answers something else.
      else if (!Array.isArray(answer.sessions)) problem = 'missing';
      else {
        const before = this.sessions, ahead = Date.now() - answer.now;
        this.linked = answer.linked;
        // The server's clock may differ from this one.
        this.sessions = named(answer.sessions).map(session => ({ ...session, began: session.since + ahead }));
        this.onChange(before, this.sessions);
      }
    } catch (error) {
      console.warn('AI coding', error);
      problem = 'server';
    }
    this.#busy = false;
    if (problem === 'passcode' && this.store.getItem('glint-passcode') === passcode) this.store.removeItem('glint-passcode');
    this.#at = Date.now() + (problem === 'missing' ? 10 * minute : problem ? minute : this.glanced ? 5 * second : 10 * second);
    return problem;
  }

  // Puts a finished session away, on every device.
  async clear({ id }) {
    this.sessions = this.sessions.filter(each => each.id !== id);
    const passcode = this.store.getItem('glint-passcode');
    if (passcode) await this.load(passcode, { clear: id });
  }
}
