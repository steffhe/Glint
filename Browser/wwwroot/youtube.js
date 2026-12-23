import { Pager } from './pager.js';
import { onHold } from './shortcuts.js';

const key = 'glint-youtube', perPage = 4, limit = 40;
const problems = {
  passcode: 'That passcode didn’t work.',
  attempts: 'Too many tries. Wait a minute.',
  setup: 'The voice server needs its passcode.',
  missing: 'Cloudflare has no YouTube key yet.',
  quota: 'No searches left today.',
  youtube: 'YouTube refused the search. Check the key.',
  server: 'Couldn’t reach YouTube.'
};
const make = (tag, className = '', text = '') => Object.assign(document.createElement(tag), { className, textContent: text });

// Finds the video or playlist in a YouTube link. Mixes and Watch Later belong to an account and can't be embedded.
export function parse(text) {
  let url;
  try { url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`); } catch { return null; }
  const host = url.hostname.replace(/^(www|m|music)\./, ''), path = url.pathname.split('/').filter(Boolean);
  let video;
  if (host === 'youtu.be') [video] = path;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com')
    video = ['shorts', 'live', 'embed'].includes(path[0]) ? path[1] : url.searchParams.get('v');
  else return null;
  let list = url.searchParams.get('list');
  if (!/^[\w-]{11}$/.test(video)) video = undefined;
  if (!/^(?!RD)[\w-]{12,64}$/.test(list)) list = undefined;
  if (!video && !list) return null;
  // Both t=90 and t=1h2m3s are common.
  const [, h, m, s] = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(url.searchParams.get('t') ?? url.searchParams.get('start') ?? '') ?? [];
  const start = (h ?? 0) * 3600 + (m ?? 0) * 60 + Number(s ?? 0);
  return { ...video && { video }, ...list && { list }, ...start && { start } };
}

export function links({ video, list, start }) {
  const embed = new URLSearchParams({ autoplay: 1, playsinline: 1, rel: 0, ...!video && { listType: 'playlist' }, ...list && { list }, ...start && { start } });
  const watch = new URLSearchParams({ ...video && { v: video }, ...list && { list }, ...start && { t: `${start}s` } });
  return {
    embed: `https://www.youtube.com/embed${video ? `/${video}` : ''}?${embed}`,
    watch: `https://www.youtube.com/${video ? 'watch' : 'playlist'}?${watch}`
  };
}

// YouTube's search answers in HTML, such as &amp; for an ampersand.
const plain = html => new DOMParser().parseFromString(html, 'text/html').body.textContent;

// Videos and playlists you saved, or the ones a search found. One opens in a plain screen,
// because nothing may cover YouTube's player.
export class YouTube {
  playing = false;
  found = null;  // What the search for `query` gave. Until then, your own videos show.

  constructor(root, { dialog, searchDialog, connectDialog, tv }, stage, { server, enabled, onPlay, onChange, onNote }) {
    Object.assign(this, { root, dialog, searchDialog, connectDialog, tv, server, onPlay, onChange, onNote, levels: root.querySelector('.levels') });
    try { this.videos = JSON.parse(localStorage.getItem(key)); } catch { /* Start over. */ }
    if (!Array.isArray(this.videos)) this.videos = [];
    const form = dialog.querySelector('form'), { name, url } = form.elements;
    url.oninput = () => url.setCustomValidity('');
    form.onsubmit = e => {
      const action = e.submitter?.value, old = this.videos[this.editing];
      if (action === 'cancel') return;
      if (action === 'remove') this.videos.splice(this.editing, 1);
      else {
        const found = parse(url.value.trim());
        if (!found) {
          e.preventDefault();
          url.setCustomValidity('Paste a link to a YouTube video or playlist');
          url.reportValidity();
          return;
        }
        const same = old && links(old).watch === links(found).watch;
        const entry = { ...same && { thumb: old.thumb }, ...found, name: name.value.trim() };
        this.videos[this.editing] = entry;
        if (!entry.name || !entry.video && !entry.thumb) this.describe(entry);
      }
      this.save();
      if (this.found) this.onNote('Saved to your videos');
    };
    searchDialog.querySelector('form').onsubmit = e => {
      if (e.submitter?.value !== 'cancel') this.search(searchDialog.querySelector('input').value.trim());
    };
    connectDialog.querySelector('form').onsubmit = e => {
      if (e.submitter?.value === 'cancel') return;
      localStorage.setItem('glint-passcode', connectDialog.querySelector('input').value);
      localStorage.setItem('glint-youtube-search', 'on');
      // This dialog has to close first.
      setTimeout(() => this.ask());
    };
    tv.querySelector('button').onclick = () => this.close();
    this.pager = new Pager(stage, {
      axis: 'y', size: () => root.clientHeight, enabled: () => enabled() && !this.playing, pages: [make('div')], dots: [make('i')]
    });
    this.draw();
  }

  home() { this.pager.use(this.pager.pages, this.pager.dots, 0); }

  save() {
    localStorage.setItem(key, JSON.stringify(this.videos));
    this.draw();
    this.onChange();
  }

  // The title comes from YouTube, if it lets the browser ask.
  async describe(entry) {
    try {
      const response = await fetch(`https://www.youtube.com/oembed?${new URLSearchParams({ format: 'json', url: links(entry).watch })}`);
      if (!response.ok) return;
      const { title, thumbnail_url: thumb } = await response.json();
      if (!this.videos.includes(entry)) return;
      if (title) entry.name ||= String(title).slice(0, 100);
      if (/^https:\/\/i\.ytimg\.com\//.test(thumb)) entry.thumb = thumb;
      this.save();
    } catch (error) {
      console.info('YouTube gave no title', error);
    }
  }

  // Searching needs the voice server, which keeps the key and wants the passcode.
  ask() {
    if (!localStorage.getItem('glint-youtube-search') || !localStorage.getItem('glint-passcode')) {
      this.connectDialog.querySelector('input').value = localStorage.getItem('glint-passcode') ?? '';
      this.connectDialog.showModal();
      return;
    }
    const input = this.searchDialog.querySelector('input');
    input.value = this.found ? this.query : '';
    this.searchDialog.showModal();
    input.select();
  }

  async search(query) {
    const turn = this.turn = {};
    this.query = query;
    this.show([]);
    let problem;
    try {
      const response = await fetch(new URL('videos', this.server), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: localStorage.getItem('glint-passcode'), search: query })
      });
      const answer = await response.json();
      if (turn !== this.turn) return;
      if (response.ok) {
        this.turn = null;
        this.show(answer.videos.map(({ video, name }) => ({ video, name: plain(name).slice(0, 100) })));
        this.onNote();
        return;
      }
      problem = answer.error;
    } catch (error) {
      if (turn !== this.turn) return;
      console.warn('YouTube search', error);
      problem = 'server';
    }
    if (problem === 'passcode') localStorage.removeItem('glint-passcode');
    if (problem === 'passcode' || problem === 'missing') localStorage.removeItem('glint-youtube-search');
    this.show(null);
    this.onNote(problems[problem] ?? problems.server);
  }

  show(found) {
    if (!found) this.turn = null;
    this.found = found;
    this.draw();
    this.home();
    this.onChange();
  }

  // The same line starts a search, shows what you searched for and leads back to your videos.
  line() {
    const line = make('div', 'find'), button = make('button');
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/></svg>';
    button.append(make('span', '', this.found ? this.query : 'Search YouTube'));
    button.onclick = () => this.ask();
    line.append(button);
    if (this.found) {
      const back = make('button', 'back', 'Saved');
      back.setAttribute('aria-label', 'Back to your saved videos');
      back.onclick = () => this.show(null);
      line.append(back);
    }
    return line;
  }

  draw() {
    const tiles = (this.found ?? this.videos).map((video, index) => this.tile(video, index));
    if (!this.found && tiles.length < limit) {
      const add = make('button', 'add', tiles.length ? '+ Add' : 'Paste a link');
      add.onclick = () => this.edit(this.videos.length);
      tiles.push(add);
    }
    const pages = [];
    for (let i = 0; i === 0 || i < tiles.length; i += perPage) {
      const page = make('div', 'panel videos'), grid = make('div', 'tiles');
      page.setAttribute('role', 'group');
      page.setAttribute('aria-label', 'Videos');
      grid.append(...tiles.slice(i, i + perPage));
      if (!this.found && !this.videos.length) page.append(make('h3', '', 'What do you want to watch?'));
      if (this.server) page.append(this.line());
      page.append(tiles.length ? grid : make('p', '', this.turn ? 'Searching…' : 'Nothing found'));
      pages.push(page);
    }
    this.root.querySelectorAll('.panel').forEach(page => page.remove());
    this.levels.before(...pages);
    const dots = pages.map(() => make('i'));
    this.levels.replaceChildren(...dots);
    this.pager.swap(pages, dots);
  }

  tile(entry, index) {
    const name = entry.name || (entry.video ? 'YouTube video' : 'Playlist');
    const button = make('button'), picture = make('span'), thumb = entry.video ? `https://i.ytimg.com/vi/${entry.video}/mqdefault.jpg` : entry.thumb;
    if (thumb) {
      const image = make('img');
      Object.assign(image, { src: thumb, alt: '', draggable: false });
      image.onerror = () => image.remove();
      picture.append(image);
    }
    button.title = name;
    button.append(picture, make('span', '', name));
    button.onclick = () => this.play(entry, name);
    onHold(button, () => { if (this.dialog.open) return;
      if (!this.found) this.edit(index);
      else if (this.videos.length < limit) this.edit(this.videos.length, entry);
      else this.onNote('Your list is full');
    });
    return button;
  }

  // A video that isn't saved yet can come from a search.
  edit(index, found) {
    const saved = this.videos[index], entry = saved ?? found, form = this.dialog.querySelector('form'), { name, url } = form.elements;
    this.editing = index;
    this.dialog.querySelector('h2').textContent = saved ? 'Change video' : found ? 'Save this video' : 'Add a video';
    form.querySelector('[value=remove]').hidden = !saved;
    name.value = entry?.name ?? '';
    url.value = entry ? links(entry).watch : '';
    url.setCustomValidity('');
    this.dialog.showModal();
  }

  play(entry, name) {
    this.playing = true;
    this.onPlay();
    const { embed, watch } = links(entry), screen = this.tv.querySelector('.tube');
    this.tv.querySelector('a').href = watch;
    document.body.classList.add('watching');
    this.tv.hidden = false;
    // YouTube wants the player in place before it starts.
    const start = () => {
      if (!this.playing || screen.firstChild) return;
      const frame = make('iframe');
      Object.assign(frame, {
        title: name, allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture', referrerPolicy: 'strict-origin-when-cross-origin', src: embed
      });
      screen.append(frame);
    };
    const growing = screen.getAnimations();
    if (growing.length) Promise.allSettled(growing.map(({ finished }) => finished)).then(start);
    else start();
    this.tv.querySelector('button').focus({ preventScroll: true });
  }

  close() {
    if (!this.playing) return;
    this.playing = false;
    this.tv.querySelector('.tube').replaceChildren();
    this.tv.hidden = true;
    document.body.classList.remove('watching');
  }
}
