import { Pager } from './pager.js';
import { onHold } from './shortcuts.js';

const key = 'glint-youtube', perPage = 4, limit = 40;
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

// Videos and playlists you saved. One opens as a plain rectangle, because nothing may cover YouTube's player.
export class YouTube {
  playing = false;

  constructor(root, dialog, tv, stage, { enabled, onPlay, onChange }) {
    Object.assign(this, { root, dialog, tv, onPlay, onChange, levels: root.querySelector('.levels') });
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

  draw() {
    const tiles = this.videos.map((video, index) => this.tile(video, index));
    if (tiles.length < limit) {
      const add = make('button', 'add', tiles.length ? '+ Add' : 'Add a video');
      add.onclick = () => this.edit(this.videos.length);
      tiles.push(add);
    }
    const pages = [];
    for (let i = 0; i < tiles.length; i += perPage) {
      const page = make('div', 'panel videos'), grid = make('div');
      page.setAttribute('role', 'group');
      page.setAttribute('aria-label', 'Videos');
      grid.append(...tiles.slice(i, i + perPage));
      if (!this.videos.length) page.append(make('h3', '', 'What do you want to watch?'));
      page.append(grid);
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
    onHold(button, () => { if (!this.dialog.open) this.edit(index); });
    return button;
  }

  edit(index) {
    const entry = this.videos[index], form = this.dialog.querySelector('form'), { name, url } = form.elements;
    this.editing = index;
    this.dialog.querySelector('h2').textContent = entry ? 'Change video' : 'Add a video';
    form.querySelector('[value=remove]').hidden = !entry;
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
