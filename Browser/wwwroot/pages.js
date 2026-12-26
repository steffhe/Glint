// Which pages you swipe through, and in what order. Every device keeps its own choice.
import { grow, spring } from './liquid.js';

const key = 'glint-pages';

// What was saved, fitted to the pages there are now. A new page comes last until you move it.
export function restore(text, names) {
  let saved;
  try { saved = JSON.parse(text); } catch { }
  const known = list => Array.isArray(list) ? names.filter(name => list.includes(name)) : [];
  const order = known(saved?.order).sort((a, b) => saved.order.indexOf(a) - saved.order.indexOf(b));
  return { order: [...order, ...names.filter(name => !order.includes(name))], hidden: known(saved?.hidden) };
}

export class Pages {
  #drag;

  // names are the pages you can move, as { name: label }. onChange runs after each change.
  constructor(dialog, names, { onChange, store = localStorage }) {
    Object.assign(this, { dialog, names, onChange, store });
    this.list = dialog.querySelector('ul');
    Object.assign(this, restore(store.getItem(key), Object.keys(names)));
    dialog.querySelector('[value=reset]').onclick = e => {
      e.preventDefault();
      Object.assign(this, restore(null, Object.keys(names)));
      this.fill();
      grow(this.list.children);
      this.save();
    };
    dialog.addEventListener('close', () => this.#drag = null);
  }

  get shown() { return this.order.filter(name => !this.hidden.includes(name)); }

  ask() {
    this.fill();
    this.dialog.showModal();
  }

  save() {
    this.store.setItem(key, JSON.stringify({ order: this.order, hidden: this.hidden }));
    this.onChange();
  }

  fill() {
    this.list.replaceChildren(...this.order.map(name => {
      const row = document.createElement('li'), label = document.createElement('label'), box = document.createElement('input'), grip = document.createElement('button');
      row.dataset.page = name;
      label.className = 'switch';
      box.type = 'checkbox';
      box.checked = !this.hidden.includes(name);
      box.onchange = () => {
        this.hidden = this.hidden.filter(each => each !== name).concat(box.checked ? [] : name);
        this.save();
      };
      label.append(box, ` ${this.names[name]}`);
      grip.type = 'button';
      grip.title = 'Drag to move';
      grip.setAttribute('aria-label', `Move ${this.names[name]} with the up and down arrows`);
      grip.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9h14M5 15h14"/></svg>';
      grip.onkeydown = e => {
        const way = { ArrowUp: -1, ArrowDown: 1 }[e.key];
        if (!way) return;
        e.preventDefault();
        if (!this.move(row, way)) return;
        row.scrollIntoView({ block: 'nearest' });
        this.save();
      };
      grip.onpointerdown = e => {
        if (!e.isPrimary || e.button !== 0) return;
        grip.setPointerCapture(e.pointerId);
        this.#drag = { row, y: e.clientY, grab: e.clientY - row.getBoundingClientRect().top };
        row.classList.add('held');
        this.follow(this.#drag);
      };
      grip.onpointermove = e => { if (this.#drag?.row === row) this.#drag.y = e.clientY; };
      grip.onlostpointercapture = () => {
        if (this.#drag?.row !== row) return;
        this.place(this.#drag);
        this.#drag = null;
        row.classList.remove('held');
        const from = row.style.translate;
        row.style.translate = '';
        this.glide(row, from);
        this.save();
      };
      row.append(label, grip);
      return row;
    }));
  }

  // Swaps a row with its neighbour, which glides out of the way.
  move(row, way) {
    const other = way < 0 ? row.previousElementSibling : row.nextElementSibling;
    if (!other) return false;
    const before = other.offsetTop, was = row.offsetTop;
    // The neighbour moves in the document, because a row that moves loses the finger.
    if (way < 0) row.after(other);
    else row.before(other);
    this.glide(other, `0 ${before - other.offsetTop}px`);
    if (!this.#drag) this.glide(row, `0 ${was - row.offsetTop}px`);
    this.order = [...this.list.children].map(each => each.dataset.page);
    return true;
  }

  glide(row, from) {
    if (from && !document.body.classList.contains('still')) row.animate([{ translate: from }, { translate: '0 0' }], { duration: 450, easing: spring() });
  }

  // Puts the held row under the finger, and trades places when it is halfway past another.
  place({ row, y, grab }) {
    const gap = () => y - grab - (this.list.getBoundingClientRect().top + row.offsetTop - this.list.offsetTop);
    while (Math.abs(gap()) > row.offsetHeight / 2 && this.move(row, Math.sign(gap())));
    row.style.translate = `0 ${gap()}px`;
  }

  follow(drag) {
    if (this.#drag !== drag) return;
    const { top, bottom } = this.dialog.getBoundingClientRect();
    if (drag.y < top + 50) this.dialog.scrollTop -= 6;
    else if (drag.y > bottom - 50) this.dialog.scrollTop += 6;
    this.place(drag);
    requestAnimationFrame(() => this.follow(drag));
  }
}
