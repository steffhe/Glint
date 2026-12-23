// Up to six links, saved on this device.
const key = 'glint-shortcuts';
const limit = 6;
const starters = [
  { name: 'Spotify', url: 'https://open.spotify.com/' },
  { name: 'YouTube', url: 'https://www.youtube.com/' },
  { name: 'Calendar', url: 'https://calendar.google.com/' },
  { name: 'Weather', url: 'https://www.yr.no/' },
  { name: 'Maps', url: 'https://www.google.com/maps' }
];

// Accepts "vg.no" as well as a full address. Only web links are allowed.
function address(text) {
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

export class Shortcuts {
  constructor(root, dialog) {
    this.root = root;
    this.dialog = dialog;
    this.form = dialog.querySelector('form');
    try { this.links = JSON.parse(localStorage.getItem(key)); } catch { /* Start over. */ }
    if (!Array.isArray(this.links)) this.links = starters;
    const { url } = this.form.elements;
    url.oninput = () => url.setCustomValidity('');
    this.form.onsubmit = e => {
      const action = e.submitter?.value;
      if (action === 'cancel') return;
      const links = [...this.links];
      if (action === 'remove') links.splice(this.editing, 1);
      else {
        const href = address(url.value.trim());
        if (!href) {
          e.preventDefault();
          url.setCustomValidity('Enter a web address, such as vg.no');
          url.reportValidity();
          return;
        }
        links[this.editing] = { name: this.form.elements.name.value.trim(), url: href };
      }
      this.links = links;
      localStorage.setItem(key, JSON.stringify(links));
      this.draw();
    };
    this.draw();
  }

  draw() {
    this.root.replaceChildren(...this.links.map((link, index) => {
      const button = this.tile([...link.name][0].toUpperCase(), link.name, () => window.open(link.url, '_blank', 'noopener'));
      onHold(button, () => { if (!this.dialog.open) this.edit(index); });
      return button;
    }));
    if (this.links.length < limit) this.root.append(this.tile('+', 'Add', () => this.edit(this.links.length)));
  }

  tile(letter, name, action) {
    const button = document.createElement('button');
    const icon = document.createElement('b'), label = document.createElement('span');
    icon.textContent = letter;
    icon.setAttribute('aria-hidden', 'true');
    label.textContent = button.title = name;
    button.append(icon, label);
    button.onclick = action;
    return button;
  }

  edit(index) {
    const link = this.links[index], { name, url } = this.form.elements;
    this.editing = index;
    this.dialog.querySelector('h2').textContent = link ? 'Change shortcut' : 'Add shortcut';
    this.form.querySelector('[value=remove]').hidden = !link;
    name.value = link?.name ?? '';
    url.value = link?.url ?? '';
    url.setCustomValidity('');
    this.dialog.showModal();
  }
}
