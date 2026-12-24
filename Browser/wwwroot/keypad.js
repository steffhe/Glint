import { Pager } from './pager.js';
import { icons, solid, layouts, places, seats } from './keys.js';

const key = 'glint-keys', oldLinks = 'glint-shortcuts';
export const size = 9;
const starters = [
  { name: 'Spotify', url: 'https://open.spotify.com/' },
  { name: 'YouTube', url: 'https://www.youtube.com/' },
  { name: 'Calendar', url: 'https://calendar.google.com/' },
  { name: 'Weather', url: 'https://www.yr.no/' },
  { name: 'Maps', url: 'https://www.google.com/maps' }
];
const read = name => { try { return JSON.parse(localStorage.getItem(name)); } catch { return null; } };
const make = (tag, className = '', text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
const wave = '<svg viewBox="0 0 200 100" preserveAspectRatio="none"><path d="M0 6Q25 0 50 6T100 6T150 6T200 6V100H0Z"/></svg>';

// Accepts "vg.no" as well as a full address. Only web links are allowed.
export function address(text) {
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
}

// Android and the mouse's right button send contextmenu. iPhone needs the timer.
export function onHold(button, action) {
  let hold, from;
  const run = () => { clearTimeout(hold); action(); };
  button.oncontextmenu = e => { e.preventDefault(); run(); };
  button.onpointerdown = e => {
    from = [e.clientX, e.clientY];
    if (e.pointerType !== 'mouse') hold = setTimeout(run, 550);
  };
  button.onpointerup = button.onpointercancel = button.onpointerleave = () => clearTimeout(hold);
  button.onpointermove = e => {
    if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 8) clearTimeout(hold);
  };
}

// Your keys in each layout, saved on this device. A layout you haven't changed keeps following the one Glint comes
// with. The links you had before the keypad are a layout of their own.
export function restore(saved, links, kinds) {
  const valid = each => kinds[each?.does] && (each.does !== 'link' || typeof each.name === 'string' && each.name && address(String(each.url))) ? each : null;
  return Object.fromEntries(layouts.map(({ id, keys }) => {
    const own = Array.isArray(saved?.[id]) ? saved[id]
      : id === 'links' ? (Array.isArray(links) ? links : starters).map(link => ({ does: 'link', name: link?.name, url: link?.url })) : keys;
    return [id, Array.from({ length: size }, (_, index) => valid(own[index]))];
  }));
}

// Nine keys on every layout. They show what they stand for, and keep it up to date while you look.
export class Keypad {
  shown = false;

  constructor(root, dialog, stage, { kinds, enabled, builds, playlists, onNeeds }) {
    Object.assign(this, { root, dialog, kinds, builds, playlists, onNeeds, form: dialog.querySelector('form'), saved: read(key) ?? {} });
    this.keys = restore(this.saved, read(oldLinks), kinds);
    const pages = layouts.map(layout => this.page(layout)), dots = pages.map(() => make('i')), levels = root.querySelector('.levels');
    levels.before(...pages);
    levels.replaceChildren(...dots);
    this.setUp();
    this.pager = new Pager(stage, { axis: 'y', size: () => root.clientHeight, enabled, pages, dots, onPage: () => this.look() });
    this.show();
    setInterval(() => { if (!document.hidden && root.style.visibility !== 'hidden') this.show(); }, 250);
  }

  home() { this.pager.use(this.pager.pages, this.pager.dots, 0); }

  // Tells what the open layout needs, and nothing when you look at something else.
  look() {
    const needs = this.shown ? this.keys[layouts[this.pager.page].id].map(each => this.kinds[each?.does]?.needs) : [];
    this.onNeeds(new Set(needs.filter(Boolean)));
    this.show();
  }

  page({ id, name }) {
    const page = make('div', 'panel'), pad = make('div', 'pad');
    page.setAttribute('role', 'group');
    page.setAttribute('aria-label', `${name} keys`);
    pad.append(...this.keys[id].map((_, index) => {
      const button = make('button', 'key'), fill = make('i', 'fill');
      fill.innerHTML = wave;
      button.append(fill, make('span', 'face'), make('span', 'name'));
      button.dataset.layout = id;
      button.dataset.index = index;
      button.onclick = () => this.press(id, index);
      onHold(button, () => { if (!dialogOpen()) this.edit(id, index); });
      return button;
    }));
    page.append(make('h3', '', name), pad);
    return page;
  }

  press(id, index) {
    const each = this.keys[id][index];
    if (!each || this.kinds[each.does].press(each) === false) this.edit(id, index);
    this.show();
  }

  show() {
    for (const button of this.root.querySelectorAll('.key')) {
      const each = this.keys[button.dataset.layout][button.dataset.index];
      this.paint(button, each ? this.kinds[each.does].read(each) : { icon: 'plus', label: '', detail: 'Add a key', empty: true });
    }
  }

  // Changes only what is new, so the shapes can flow from one to the next.
  paint(button, look) {
    const before = button.look, told = JSON.stringify(look);
    if (before?.told === told) return;
    button.look = { ...look, told };
    const { icon, value, letter, label, detail, state = '', on, off, empty, level = 0 } = look;
    const [fill, face, name] = button.children;
    if (icon && before?.icon) this.draw(face.firstElementChild, icon);
    else if (icon) {
      face.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path/><use/></svg>';
      this.draw(face.firstElementChild, icon);
    } else {
      const text = value ?? letter;
      if (!before || before.icon || Boolean(before.letter) !== Boolean(letter)) face.replaceChildren(make('b', letter ? 'letter' : ''));
      face.firstElementChild.textContent = text;
      face.style.setProperty('--chars', text.length);
    }
    name.textContent = label;
    button.title = [label, detail].filter(Boolean).join(', ');
    button.setAttribute('aria-label', [label, value, detail].filter(Boolean).join(', '));
    button.dataset.state = state;
    button.classList.toggle('off', Boolean(off));
    button.classList.toggle('empty', Boolean(empty));
    if (on === undefined) button.removeAttribute('aria-pressed');
    else button.setAttribute('aria-pressed', String(on));
    fill.style.setProperty('--level', level.toFixed(3));
    button.classList.toggle('wet', level > 0);
    // A build that finishes gives its key a shake, and so does a session that needs you.
    if (before?.state && state && before.state !== state && before.label === label && !document.body.classList.contains('still'))
      face.animate([{ scale: 1 }, { scale: '1.35 .7' }, { scale: '.85 1.2' }, { scale: 1 }], { duration: 600, easing: 'ease-out' });
  }

  draw(svg, icon) {
    const [path, use] = svg.children, logo = icon === 'spotify';
    svg.classList.toggle('solid', solid.has(icon));
    if (logo) use.setAttribute('href', '#spotify');
    else use.removeAttribute('href');
    path.setAttribute('d', logo ? '' : icons[icon]);
  }

  setUp() {
    const { kind, url } = this.form.elements, groups = new Map();
    for (const [does, { group, name }] of Object.entries(this.kinds)) {
      if (!groups.has(group)) groups.set(group, Object.assign(make('optgroup'), { label: group }));
      groups.get(group).append(new Option(name, does));
    }
    kind.append(...groups.values());
    this.form.elements.seat.append(...seats.map(seat => new Option(seat)));
    kind.onchange = () => this.fields();
    url.oninput = () => url.setCustomValidity('');
    this.form.onsubmit = e => {
      const action = e.submitter?.value;
      if (action !== 'save' && action !== 'remove') return;
      const next = action === 'save' ? this.entered() : null;
      if (action === 'save' && !next) return e.preventDefault();
      const [id, index] = this.editing;
      this.keys[id][index] = next;
      this.saved = { ...this.saved, [id]: this.keys[id] };
      localStorage.setItem(key, JSON.stringify(this.saved));
      this.look();
    };
  }

  // What you filled in, or null if the address is wrong.
  entered() {
    const { kind, name, url, minutes, which, seat, list } = this.form.elements, does = kind.value;
    if (does === 'focus') return { does, minutes: minutes.valueAsNumber };
    if (does === 'build') return { does, which: which.value };
    if (does === 'agent') return { does, place: seat.selectedIndex + 1 };
    if (does === 'playlist') {
      const chosen = this.lists?.[list.selectedIndex];
      return { does, ...chosen && { list: chosen } };
    }
    if (does !== 'link') return { does };
    const href = address(url.value.trim());
    if (href) return { does, name: name.value.trim(), url: href };
    url.setCustomValidity('Enter a web address, such as vg.no');
    url.reportValidity();
    return null;
  }

  // Each kind of key asks only for what it needs.
  fields() {
    const does = this.form.elements.kind.value;
    for (const label of this.form.querySelectorAll('[data-for]')) {
      label.hidden = label.dataset.for !== does;
      label.querySelector('input,select').disabled = label.hidden;
    }
    if (does === 'playlist') this.fillLists();
  }

  async fillLists() {
    const { list } = this.form.elements, turn = this.turn = {}, old = this.current?.list;
    const offer = (lists, none) => {
      this.lists = lists;
      list.replaceChildren(...lists.length ? lists.map(({ name }) => new Option(name)) : [new Option(none)]);
      list.disabled = !lists.length;
      list.selectedIndex = Math.max(0, lists.findIndex(({ uri }) => uri === old?.uri));
    };
    offer(old ? [old] : [], 'Finding your playlists…');
    const found = await this.playlists();
    if (turn !== this.turn) return;
    // A playlist you chose stays, also when it isn't among the first ones.
    const all = found ?? [];
    offer(old && !all.some(({ uri }) => uri === old.uri) ? [old, ...all] : all, found ? 'No playlists yet' : 'Connect Spotify under Music first');
  }

  edit(id, index) {
    const each = this.current = this.keys[id][index], { kind, name, url, minutes, which, seat } = this.form.elements;
    this.editing = [id, index];
    this.dialog.querySelector('h2').textContent = each ? 'Change key' : 'Add key';
    this.form.querySelector('[value=remove]').hidden = !each;
    kind.value = each?.does ?? 'link';
    name.value = each?.name ?? '';
    url.value = each?.url ?? '';
    url.setCustomValidity('');
    minutes.value = each?.minutes ?? 25;
    const repos = new Set(this.builds().map(({ repo }) => repo));
    if (each?.which && !each.which.startsWith('#')) repos.add(each.which);
    which.replaceChildren(...places.map((place, at) => new Option(place, `#${at + 1}`)), ...[...repos].map(repo => new Option(`Always ${repo}`, repo)));
    which.value = each?.which ?? '#1';
    seat.selectedIndex = (each?.place ?? 1) - 1;
    this.fields();
    this.dialog.showModal();
  }
}

const dialogOpen = () => Boolean(document.querySelector('dialog[open]'));
