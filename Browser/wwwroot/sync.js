// Keeps reminders, notes, to-dos and chess the same on all your devices, through the voice server.
// The views only read and write this browser's storage. This compares that with what the devices last
// agreed on, sends the difference and brings in what is new. Server/shared.js is the other half.
const keys = { todo: 'glint-todo', reminder: 'glint-reminders', note: 'glint-notes', chess: 'glint-chess', record: 'glint-chess-record' };
const othersKey = 'glint-chess-others', baseKey = 'glint-shared', deviceKey = 'glint-device';
const lists = ['todo', 'reminder', 'note'];
const second = 1000, minute = 60 * second;

// The same value always gives the same text, whatever order its parts are in.
const plain = value => value && JSON.stringify(Object.entries(value).filter(([, part]) => part !== undefined && part !== null).sort(([a], [b]) => a < b ? -1 : 1));

// What changed here since the devices last agreed.
export function changes(base, local) {
  const changed = [];
  for (const [id, { kind, value }] of local) if (plain(value) !== base.items[id]?.text) changed.push({ id, kind, value, rev: base.items[id]?.rev ?? 0 });
  for (const [id, { kind, rev }] of Object.entries(base.items)) if (!local.has(id)) changed.push({ id, kind, value: null, rev });
  return changed;
}

// Brings an answer in. sent is what was here when we asked, and local is what is here now.
// prefer tells whether a game here should win over the shared one, the first time they meet.
export function merge(base, sent, local, answer, prefer = () => false) {
  const items = new Map(local), next = {}, arrived = [];
  // Whether you left it alone while the answer was on its way.
  const still = id => {
    const now = plain(local.get(id)?.value);
    return now === plain(sent.get(id)?.value) || Boolean(base?.items[id]) && now === base.items[id].text;
  };
  for (const { id, kind, value, rev } of answer.items) {
    const was = base?.items[id], now = local.get(id), text = plain(value), mine = plain(now?.value);
    next[id] = { kind, rev, text };
    if (was?.rev === rev || !still(id)) continue;
    if (!was && kind === 'chess' && now && prefer(now.value, value)) continue;
    // Two devices changed the same note. Keep both texts.
    if (was && kind === 'note' && now && mine !== was.text && mine !== text) items.set(crypto.randomUUID(), now);
    if (!now) arrived.push({ kind, text });
    items.set(id, { kind, value });
  }
  const known = new Set(answer.items.map(({ id }) => id));
  for (const [id, { kind, value }] of local) {
    if (known.has(id)) continue;
    // Deleted on another device, or the same thing was already there from another device.
    const twin = arrived.findIndex(each => lists.includes(kind) && each.kind === kind && each.text === plain(value));
    if (base?.items[id] ? still(id) : twin >= 0) items.delete(id);
    if (!base?.items[id] && twin >= 0) arrived.splice(twin, 1);
  }
  return { items, base: { store: answer.store, version: answer.version, items: next } };
}

export class Sync {
  settled = false;  // Whether this browser has caught up, so that Glint doesn't tell you old news.
  #at = 0;
  #blocked = 0;
  #last = -Infinity;
  #busy = false;
  #seen;
  #looked = 0;

  // onChange gets the kinds that changed on another device.
  constructor({ server, onChange, prefer, store = localStorage, ask = (...how) => fetch(...how), now = () => performance.now(), hidden = () => document.hidden }) {
    Object.assign(this, { server, onChange, prefer, store, ask, now, hidden });
  }

  start() {
    this.tick();
    setInterval(() => this.tick(), second);
    document.addEventListener('visibilitychange', () => document.hidden ? this.leave() : this.wake());
    addEventListener('online', () => this.wake());
  }

  #read(key) { try { return JSON.parse(this.store.getItem(key)); } catch { return null; } }
  #write(key, value) { this.store.setItem(key, JSON.stringify(value)); }
  #raw() { return Object.values(keys).map(key => this.store.getItem(key)).join('\n'); }

  get device() {
    let device = this.store.getItem(deviceKey);
    if (!device) this.store.setItem(deviceKey, device = crypto.randomUUID());
    return device;
  }

  // Everything that is shared, as it is in this browser.
  #items(base) {
    const items = new Map(), list = kind => { const saved = this.#read(keys[kind]); return Array.isArray(saved) ? saved.filter(each => each?.id) : []; };
    for (const kind of lists)
      // The newest note is first, but the oldest is sent first, so every device gets the same order.
      for (const { id, ...value } of kind === 'note' ? list(kind).reverse() : list(kind)) items.set(id, { kind, value });
    const game = this.#read(keys.chess);
    if (game) {
      // Only one device should answer your move, so a game is shared when it is your turn again.
      const { wait, ...value } = game, agreed = base?.items.chess;
      if (!wait) items.set('chess', { kind: 'chess', value });
      else if (agreed) items.set('chess', { kind: 'chess', value: Object.fromEntries(JSON.parse(agreed.text)) });
    }
    // Each device counts its own games, and the page adds them up. That way nothing is counted twice.
    const record = this.#read(keys.record);
    if (record) items.set(`record-${this.device}`, { kind: 'record', value: record });
    for (const [id, value] of Object.entries(this.#read(othersKey) ?? {})) items.set(id, { kind: 'record', value });
    return items;
  }

  #save(before, items, order) {
    const changed = [], place = new Map(order.map(({ id }, index) => [id, index]));
    const of = (list, kind) => [...list].filter(([, item]) => item.kind === kind);
    for (const kind of lists) {
      const sorted = of(items, kind).sort(([a], [b]) => (place.get(a) ?? Infinity) - (place.get(b) ?? Infinity) || 0);
      if (kind === 'note') sorted.reverse();
      const old = of(before, kind).map(([id, { value }]) => id + plain(value)), fresh = sorted.map(([id, { value }]) => id + plain(value));
      if (kind === 'note') old.reverse();
      if (old.join('\n') === fresh.join('\n')) continue;
      this.#write(keys[kind], sorted.map(([id, { value }]) => ({ id, ...value })));
      changed.push(kind);
    }
    const game = items.get('chess')?.value;
    if (game && plain(game) !== plain(before.get('chess')?.value)) {
      this.#write(keys.chess, game);
      changed.push('chess');
    }
    const own = `record-${this.device}`;
    this.#write(othersKey, Object.fromEntries(of(items, 'record').filter(([id]) => id !== own).map(([id, { value }]) => [id, value])));
    return changed;
  }

  tick() {
    if (!this.server) return this.settled = true;
    const now = this.now(), raw = this.#raw();
    // The computer was asleep.
    if (Date.now() - this.#looked > 90 * second && this.#looked) this.wake();
    this.#looked = Date.now();
    if (!this.store.getItem('glint-passcode')) {
      this.#at = 0;
      return this.settled = true;
    }
    if (!this.settled) {
      this.waiting ??= now;
      if (now - this.waiting > 4 * second) this.settled = true;
    }
    if (raw !== this.#seen) {
      this.#seen = raw;
      this.#at = Math.min(this.#at, Math.max(now + second, this.#last + 5 * second));
    }
    if (now >= this.#at) return this.run();
  }

  // Back from sleep or another tab: catch up before Glint speaks.
  wake() {
    if (this.now() - this.#last > minute) {
      this.settled = false;
      this.waiting = undefined;
    }
    this.#at = 0;
  }

  // The page may be closed from here, so send what is new.
  leave() {
    const base = this.#read(baseKey);
    if (this.server && this.store.getItem('glint-passcode') && base && changes(base, this.#items(base)).length) this.run();
  }

  async run() {
    if (this.#busy || this.now() < this.#blocked) return;
    this.#busy = true;
    this.#last = this.now();
    this.#at = this.#last + (this.hidden() ? 2 * minute : 30 * second);
    try {
      await this.#exchange();
    } catch (error) {
      console.warn('Sync', error);
      this.#blocked = this.now() + minute;
    }
    this.#busy = false;
    this.settled = true;
  }

  async #exchange() {
    const base = this.#read(baseKey), sent = this.#items(base), passcode = this.store.getItem('glint-passcode');
    // The first time, look before sending, so that nothing ends up there twice.
    const body = JSON.stringify({ passcode, ...base && { store: base.store, version: base.version, changes: changes(base, sent) } });
    const response = await this.ask(new URL('shared', this.server), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(10 * second),
      keepalive: body.length < 20000  // Arrives even if you close the page. Browsers refuse long ones.
    });
    const answer = await response.json();
    if (response.status === 401) return this.store.removeItem('glint-passcode');
    if (!response.ok || !answer.store) {
      // An older voice server doesn't know this yet.
      if (response.ok || response.status === 404) this.#blocked = this.now() + 10 * minute;
      else throw new Error(answer.error);
      return;
    }
    if (!answer.items) return;
    // From here to the end nothing can come in between.
    const agreed = this.#read(baseKey), same = agreed?.store === answer.store ? agreed : null;
    // Another tab has heard something newer.
    if (same && same.version > answer.version) return void (this.#at = this.now() + second);
    const local = this.#items(agreed), merged = merge(same, sent, local, answer, this.prefer);
    const changed = this.#save(local, merged.items, answer.items);
    this.#write(baseKey, merged.base);
    this.#seen = this.#raw();
    if (!same) this.#at = 0;
    if (changed.length) this.onChange(changed);
  }
}
