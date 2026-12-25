// Lets reminders reach this device when Glint is closed. The voice server sends them, Server/push.js
// knows how, and sw.js shows them. Glint asks once when it is opened as an app, and when you turn the bell on.
const stateKey = 'glint-push', passcodeKey = 'glint-passcode';
const app = matchMedia('(display-mode: standalone), (display-mode: fullscreen)');
const bytes = text => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), letter => letter.charCodeAt(0));
const alike = (buffer, key) => Boolean(buffer) && new Uint8Array(buffer).join() === key.join();

export class Push {
  on = false;  // Whether notifications reach this device now.
  #wanted = false;
  #work = Promise.resolve();

  constructor(dialog, { server, onNote, onReady }) {
    Object.assign(this, { dialog, server, onNote, onReady });
    this.possible = Boolean(server) && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    dialog.querySelector('form').onsubmit = e => {
      if (e.submitter?.value !== 'cancel') this.allow(localStorage.getItem(passcodeKey) ?? dialog.querySelector('input').value);
    };
    // Whatever way it closes, it doesn't come back by itself.
    dialog.onclose = () => {
      dialog.querySelector('input').value = '';
      if (!this.chosen) localStorage.setItem(stateKey, 'later');
    };
  }

  // Whether you allowed it here: 'on', 'later', or nothing yet.
  get chosen() { return localStorage.getItem(stateKey); }

  start() {
    if (!this.possible) return;
    // Glint tells you itself from here.
    const clear = async () => {
      if (document.hidden) return;
      const registration = await navigator.serviceWorker.getRegistration();
      for (const each of await registration?.getNotifications() ?? []) each.close();
    };
    clear();
    document.addEventListener('visibilitychange', clear);
    if (app.matches && this.#wanted && !this.chosen) this.offer();
  }

  // The bell turns it on and off with everything else.
  want(wanted) {
    if (wanted === this.#wanted) return;
    this.#wanted = wanted;
    if (this.possible && this.chosen === 'on') this.#follow();
  }

  offer() {
    if (!this.possible || this.chosen === 'on' || this.dialog.open) return;
    if (Notification.permission === 'denied') {
      if (app.matches) this.onNote('Notifications are blocked. Allow them for Glint in your phone’s settings.');
      return;
    }
    const field = this.dialog.querySelector('label'), known = Boolean(localStorage.getItem(passcodeKey));
    field.hidden = known;
    field.querySelector('input').required = !known;
    this.dialog.showModal();
  }

  async allow(passcode) {
    // Browsers only ask right after a tap, so this comes before anything else.
    if (await Notification.requestPermission() !== 'granted') return this.onNote('Without notifications, reminders only come while Glint is open.');
    localStorage.setItem(stateKey, 'on');
    const problem = await this.#follow(passcode);
    if (!problem) return this.onReady('Reminders now reach this device when Glint is closed');
    localStorage.removeItem(stateKey);
    this.onNote(problem);
  }

  // Makes it so, one change at a time. Returns what went wrong.
  #follow(passcode = localStorage.getItem(passcodeKey)) {
    return this.#work = this.#work.then(() => this.#wanted ? this.#join(passcode) : this.#leave(passcode)).catch(error => {
      console.warn('Notifications', error);
      return 'Notifications could not be turned on. Try again later.';
    });
  }

  async #ask(passcode, more) {
    const response = await fetch(new URL('push', this.server), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passcode, ...more }), signal: AbortSignal.timeout(10000)
    });
    const answer = await response.json();
    // An older voice server answers something else.
    if (response.status !== 401 && !answer.key) throw new Error(answer.error ?? 'No key');
    return { key: answer.key, wrong: response.status === 401 };
  }

  async #join(passcode) {
    if (!passcode || Notification.permission !== 'granted') return 'Notifications are not allowed here.';
    const { key, wrong } = await this.#ask(passcode);
    if (wrong) return 'That passcode didn’t work.';
    localStorage.setItem(passcodeKey, passcode);
    await navigator.serviceWorker.register('./sw.js');
    const { pushManager } = await navigator.serviceWorker.ready, applicationServerKey = bytes(key);
    let subscription = await pushManager.getSubscription();
    // The server's storage started over, so it signs with another key.
    if (subscription && !alike(subscription.options.applicationServerKey, applicationServerKey)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
    await this.#ask(passcode, { subscription, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    this.on = true;
  }

  async #leave(passcode) {
    this.on = false;
    const registration = await navigator.serviceWorker.getRegistration(), subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return;
    await subscription.unsubscribe();
    if (passcode) await this.#ask(passcode, { remove: subscription.endpoint });
  }
}
