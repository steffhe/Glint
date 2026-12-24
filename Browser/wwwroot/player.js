import { Spotify } from './spotify.js';
import { Pager } from './pager.js';
import { grow } from './liquid.js';

// One set of controls for two sources: Spotify, or music files from this device.
export const shapes = {
  play: 'M7 4L14 8.2L14 15.8L7 20ZM14 8.2L20 12L20 12L14 15.8Z',
  pause: 'M6 4L10 4L10 20L6 20ZM14 4L18 4L18 20L14 20Z'
};
const problems = {
  denied: 'Spotify wasn’t connected.',
  login: 'The Spotify login didn’t finish. Try again.',
  expired: 'Your Spotify login has expired. Connect it again.',
  app: 'Spotify doesn’t know that Client ID.',
  offline: 'Couldn’t reach Spotify.',
  limit: 'Spotify asks Glint to wait a little.',
  refused: 'Spotify refused. The app’s owner needs Premium, and other people must be added to the app.',
  restricted: 'Spotify doesn’t allow that right now. The controls need Premium.',
  device: 'Open Spotify on one of your devices and start a song first.'
};
const listAge = 600000;
const perPage = 4;
const longest = 20;
const repeats = ['off', 'context', 'track'];
const clock = seconds => Number.isFinite(seconds)
  ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}` : '0:00';

export class Player {
  audio = new Audio();
  tracks = [];
  index = 0;
  source = null;
  shown = false;
  glanced = false;  // A key shows whether it plays.
  nextPoll = 0;
  acting = 0;
  commands = 0;
  volumeSet = 0;
  playlists = null;
  found = null;  // The songs a search gave. They take the place of the playlists.
  listed = 0;
  files = { shuffle: false, repeat: 'off', order: [] };

  // onStart runs before any music, so nothing else makes a sound over it.
  constructor(root, dialog, stage, { app, server, onStart, onNote }) {
    const find = name => root.querySelector(`[data-player=${name}]`);
    Object.assign(this, {
      root, dialog, onStart, onNote, form: dialog.querySelector('form'), spotify: new Spotify(app, server),
      title: find('title'), link: find('link'), seek: find('seek'), time: find('time'),
      toggle: find('toggle'), nextKey: find('next'), backKey: find('back'),
      device: find('device'), volume: find('volume'), shuffleKey: find('shuffle'), repeatKey: find('repeat'),
      now: root.querySelector('#now'), sound: root.querySelector('#sound'), levels: root.querySelector('.levels'),
      shelf: root.querySelector('.shelf'), find: root.querySelector('.find')
    });
    const input = this.find.querySelector('input');
    this.find.onsubmit = e => {
      e.preventDefault();
      input.blur();  // Puts a phone's keyboard away.
      const text = input.value.trim();
      if (text) this.search(text);
      else this.clear();
    };
    input.onkeydown = e => { if (e.key === 'Escape') input.blur(); };
    this.find.querySelector('button').onclick = () => this.clear();
    const files = find('files');
    find('choose').onclick = () => files.click();
    find('connect').onclick = find('change').onclick = () => this.setup();
    files.onchange = () => {
      if (files.files.length) this.load([...files.files]);
      files.value = '';
    };
    this.toggle.onclick = () => this.playing ? this.pause() : this.play();
    this.nextKey.onclick = () => this.skip(1);
    this.backKey.onclick = () => this.back();
    this.shuffleKey.onclick = () => this.shuffle();
    this.repeatKey.onclick = () => this.repeat();
    this.volume.oninput = () => this.setVolume(Number(this.volume.value));
    // Only the knob takes hold of the pointer, so a swipe can start on a line. A tap there jumps.
    // Chrome now and then sends no click for a tap right after a swipe, so listen for the finger
    // lifting instead. A swipe belongs to the visor by then and never arrives here.
    for (const [line, knob] of [[this.seek, 30], [this.volume, 44]]) line.parentElement.onpointerup = e => {
      if (e.target === line || line.disabled || !e.isPrimary || e.button !== 0) return;
      const { left, right, width, top, bottom } = line.getBoundingClientRect();
      if (e.clientY < top || e.clientY > bottom || e.clientX < left || e.clientX > right) return;
      line.value = (e.clientX - left - knob / 2) / (width - knob);
      line.oninput();
    };
    this.seek.oninput = () => {
      if (this.audio.duration) this.audio.currentTime = this.seek.value * this.audio.duration;
      this.progress();
    };
    this.audio.ontimeupdate = this.audio.ondurationchange = () => this.progress();
    this.audio.onplay = this.audio.onpause = () => this.show();
    this.audio.onended = () => this.ended();
    this.audio.onerror = () => { if (this.source === 'files') this.title.textContent = 'This file can’t be played'; };
    // These also put the controls on the lock screen and on headphone buttons.
    const actions = { play: () => this.play(), pause: () => this.pause(), nexttrack: () => this.skip(1), previoustrack: () => this.back() };
    for (const [name, action] of Object.entries(actions)) navigator.mediaSession?.setActionHandler(name, action);
    this.form.onsubmit = e => this.choose(e, files);
    dialog.querySelector('[data-copy]').onclick = async e => {
      await navigator.clipboard?.writeText(this.spotify.address);
      e.target.textContent = 'Copied';
    };
    // Volume above the song, and playlists or files below it.
    this.pager = new Pager(stage, {
      axis: 'y', screen: this.shelf, size: () => this.shelf.clientHeight, pages: [this.now], dots: [document.createElement('i')],
      enabled: () => this.shown
    });
    if (this.spotify.connected) this.source = 'spotify';
    this.arrange();
    setInterval(() => this.tick(), 500);
    this.show();
  }

  get playing() { return this.source === 'spotify' ? Boolean(this.track?.playing) : !this.audio.paused; }

  // Spotify sends the browser back here after the login.
  async returned() {
    try {
      if (await this.spotify.returned()) this.use('spotify');
    } catch (error) {
      this.report(error);
    }
  }

  async setup() {
    const { connected, app, preset, address, canFetch } = this.spotify;
    const steps = this.dialog.querySelector('[data-setup]'), connect = this.form.querySelector('[value=connect]');
    steps.hidden = connected || Boolean(preset) || canFetch;
    this.dialog.querySelector('[data-address]').textContent = address;
    this.dialog.querySelector('[data-copy]').textContent = 'Copy';
    const id = this.form.elements.app;
    id.value = app;
    id.disabled = steps.hidden;
    connect.disabled = canFetch;
    connect.textContent = connected ? 'Use Spotify' : 'Connect Spotify';
    this.form.querySelector('[value=disconnect]').hidden = !connected;
    this.dialog.showModal();
    if (!canFetch) return;
    // Cloudflare may know the Client ID. Only if it doesn't do you need the steps.
    const asked = this.asked = {}, found = await this.spotify.fetchApp();
    if (asked !== this.asked) return;  // The dialog was opened again.
    if (found) id.value = found;
    steps.hidden = Boolean(found);
    id.disabled = steps.hidden;
    connect.disabled = false;
  }

  choose(e, files) {
    const action = e.submitter?.value;
    if (action === 'files') files.click();
    else if (action === 'disconnect') {
      this.spotify.disconnect();
      this.track = this.playlists = null;
      this.use(this.tracks.length ? 'files' : null);
    } else if (action === 'connect') {
      if (this.spotify.connected) this.use('spotify');
      else this.spotify.connect(this.form.elements.app.value.trim()).catch(error => this.report(error));
    }
  }

  use(source) {
    if (source !== 'files') this.audio.pause();
    this.source = source;
    this.found = this.turn = null;
    this.nextPoll = this.listed = 0;
    this.arrange();
    this.onNote();
    this.show();
    this.tick();
  }

  async load(files) {
    this.tracks = files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (this.source === 'spotify') await this.hush();
    this.deal();
    this.use('files');
    this.open(this.files.order[0]);
  }

  open(index) {
    this.index = index;
    if (this.url) URL.revokeObjectURL(this.url);
    this.audio.src = this.url = URL.createObjectURL(this.tracks[index]);
    const name = this.tracks[index].name.replace(/\.[^.]+$/, '');
    if (navigator.mediaSession) navigator.mediaSession.metadata = new MediaMetadata({ title: name, artist: 'Glint' });
    this.show();
    this.play();
  }

  play() {
    if (!this.source) return;
    this.onStart();
    if (this.source === 'spotify') this.command('play', { playing: true });
    // A rejected play leaves the button on play, or reports through onerror.
    else this.audio.play().catch(() => this.show());
  }

  pause() {
    if (this.source === 'spotify') this.command('pause', { playing: false });
    else this.audio.pause();
  }

  // Stops everything before Glint starts to talk. Spotify may be playing on another device.
  async hush() {
    this.audio.pause();
    if (!this.spotify.connected) return;
    try {
      if ((await this.spotify.now())?.playing) await this.spotify.pause();
    } catch (error) {
      console.warn('Spotify', error.code ?? error);
    }
    this.nextPoll = 0;
  }

  skip(by) {
    if (this.source === 'spotify') this.command(by > 0 ? 'next' : 'previous');
    else if (this.tracks.length) {
      const { order } = this.files;
      this.open(order[(order.indexOf(this.index) + by + order.length) % order.length]);
    }
  }

  // Like most players, go to the start first and to the previous song on a second press.
  back() {
    if (this.source !== 'spotify' && this.audio.currentTime > 3) this.audio.currentTime = 0;
    else this.skip(-1);
  }

  // The order in which the files play. A shuffle keeps the current one first.
  deal(first) {
    const order = this.tracks.map((_, index) => index);
    if (this.files.shuffle) {
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      if (first !== undefined) order.unshift(...order.splice(order.indexOf(first), 1));
    }
    this.files.order = order;
  }

  ended() {
    const { order, repeat } = this.files;
    if (repeat === 'track') this.play();
    else if (repeat === 'context' || order.indexOf(this.index) + 1 < order.length) this.skip(1);
  }

  shuffle() {
    if (this.source === 'spotify') {
      const on = !this.track.shuffle;
      this.command('shuffle', { shuffle: on }, on);
    } else {
      this.files.shuffle = !this.files.shuffle;
      this.deal(this.index);
      this.show();
    }
  }

  repeat() {
    const state = this.source === 'spotify' ? this.track : this.files;
    const mode = repeats[(repeats.indexOf(state.repeat) + 1) % repeats.length];
    if (this.source === 'spotify') this.command('repeat', { repeat: mode }, mode);
    else {
      state.repeat = mode;
      this.show();
    }
  }

  // Dragging makes many small changes. Send Spotify the newest one, a few times a second at most.
  setVolume(level) {
    if (this.source !== 'spotify') {
      this.audio.volume = level;
      this.show();
      return;
    }
    this.track = { ...this.track, volume: level };
    this.volumeSet = Date.now();
    this.show();
    this.volumeTimer ??= setTimeout(() => {
      this.volumeTimer = null;
      if (this.track) this.command('volume', {}, this.track.volume);
    }, 350);
  }

  // Lines up the pages above and below the song.
  arrange() {
    this.root.querySelectorAll('.list').forEach(list => list.remove());
    const lists = this.source === 'spotify' ? this.found ? this.foundPages() : this.playlistPages()
      : this.source === 'files' ? this.pagesOf(this.tracks.slice(0, longest).map((file, index) => ({
        name: file.name.replace(/\.[^.]+$/, ''), action: () => { this.open(index); this.home(true); }
      }))) : [];
    this.shelf.append(...lists);
    this.find.hidden = this.source !== 'spotify';
    this.find.querySelector('button').hidden = !this.found;
    this.sound.hidden = !this.source;
    const pages = this.source ? [this.sound, this.now, ...lists] : [this.now];
    const dots = pages.map(() => document.createElement('i'));
    this.levels.replaceChildren(...this.source ? dots : []);
    // A list can arrive while you are already looking at its page, or on the way there.
    if (this.source && this.pager.pages.length > 1) this.pager.swap(pages, dots);
    else this.pager.use(pages, dots, this.source ? 1 : 0);
  }

  playlistPages() {
    if (!this.spotify.canList) return [this.listPage('Your playlists', { name: 'Allow playlists', action: () =>
      this.spotify.connect(this.spotify.app).catch(error => this.report(error)) })];
    if (!this.playlists) return [this.listPage('Finding your playlists…')];
    if (!this.playlists.length) return [this.listPage('No playlists yet')];
    return this.pagesOf(this.playlists.map(list => ({ name: list.name, action: () => this.start(list) })));
  }

  foundPages() {
    if (this.turn) return [this.listPage('Searching…')];
    if (!this.found.length) return [this.listPage('Nothing found')];
    return this.pagesOf(this.found.map(song => ({ name: song.name, detail: song.artist, action: () => this.pick(song) })), 'Songs');
  }

  async search(text) {
    const turn = this.turn = {};
    this.found = [];
    this.query = text;
    this.arrange();
    this.pager.go(this.pager.pages.indexOf(this.now) + 1);
    try {
      const found = await this.spotify.search(text);
      if (turn !== this.turn) return;
      this.found = found;
      this.onNote();
    } catch (error) {
      if (turn !== this.turn) return;
      this.found = null;
      this.report(error);
    }
    this.turn = null;
    if (this.source !== 'spotify') return;
    this.arrange();
    grow(this.root.querySelectorAll('.list:not([inert]) div button'));
  }

  clear() {
    this.find.querySelector('input').value = '';
    this.turn = this.found = null;
    this.home(true);
    this.arrange();
  }

  pick(song) {
    this.onStart();
    this.home(true);
    this.command('song', null, song);
  }

  pagesOf(items, title = this.source === 'spotify' ? 'Shuffle a playlist' : 'Your files') {
    const pages = [];
    for (let i = 0; i < items.length; i += perPage)
      pages.push(this.listPage(title, ...items.slice(i, i + perPage)));
    return pages;
  }

  listPage(title, ...items) {
    const page = document.createElement('div'), heading = document.createElement('h3');
    page.className = 'panel list';
    page.setAttribute('role', 'group');
    page.setAttribute('aria-label', title);
    if (this.source === 'spotify') {
      const link = this.link.cloneNode(true);
      link.removeAttribute('data-player');
      link.href = this.found ? `https://open.spotify.com/search/${encodeURIComponent(this.query)}` : 'https://open.spotify.com/collection/playlists';
      heading.append(link);
    }
    heading.append(title);
    const buttons = items.map(({ name, detail, action }) => {
      const button = document.createElement('button'), label = document.createElement('span');
      label.textContent = button.title = name;
      button.append(label);
      if (detail) {
        const more = document.createElement('small');
        more.textContent = detail;
        button.title += ` · ${detail}`;
        button.append(more);
      }
      button.onclick = action;
      return button;
    });
    const grid = document.createElement('div');
    grid.append(...buttons);
    page.append(heading, ...buttons.length ? [grid] : []);
    if (items.length === 1) grid.className = 'single';
    return page;
  }

  // Back to the song, sliding there if you can see it happen.
  home(slide) {
    const index = this.pager.pages.indexOf(this.now);
    if (slide) this.pager.go(index);
    else this.pager.use(this.pager.pages, this.pager.dots, index);
  }

  start(list) {
    this.onStart();
    this.home(true);
    this.command('start', null, list);
  }

  // For choosing one. Null means that Spotify isn't connected, or doesn't let Glint see them.
  async lists() {
    if (!this.spotify.canList) return null;
    if (this.source !== 'spotify') return this.spotify.playlists().catch(() => []);
    if (!this.playlists) await this.findPlaylists();
    return this.playlists ?? [];
  }

  async findPlaylists() {
    this.listed = Date.now();
    try {
      const playlists = await this.spotify.playlists();
      if (this.source !== 'spotify' || JSON.stringify(playlists) === JSON.stringify(this.playlists)) return;
      this.playlists = playlists;
      this.arrange();
    } catch (error) {
      this.report(error);
      // Try again in a minute.
      this.listed += 60000 - listAge;
    }
  }

  // Show the expected result at once and let the next look at Spotify correct it.
  async command(name, expected, ...values) {
    const before = this.track;
    if (this.track && expected) this.track = { ...this.track, position: this.position, at: Date.now(), ...expected };
    this.acting++;
    this.commands++;
    this.show();
    try {
      await this.spotify[name](...values);
      this.onNote();
    } catch (error) {
      if (expected) this.track = before;
      this.report(error);
    }
    this.acting--;
    // Spotify needs a moment before it reports the change.
    this.nextPoll = Date.now() + 500;
  }

  get position() {
    const { position, duration, playing, at } = this.track;
    return Math.min(duration, position + (playing ? (Date.now() - at) / 1000 : 0));
  }

  // Look at Spotify only while the widget is in view, because the number of requests is limited.
  tick() {
    if (this.source !== 'spotify' || !(this.shown || this.glanced) || document.hidden) return;
    this.progress();
    if (this.shown && this.spotify.canList && Date.now() - this.listed > listAge) this.findPlaylists();
    if (Date.now() < this.nextPoll || this.polling || this.acting) return;
    this.poll();
  }

  async poll() {
    this.polling = true;
    const { commands } = this;
    try {
      const track = await this.spotify.now();
      // A button pressed meanwhile knows better than this answer.
      if (commands !== this.commands) return;
      // Devices report a new volume late, so don't let the knob jump back meanwhile.
      if (track && this.track && Date.now() - this.volumeSet < 3000) track.volume = this.track.volume;
      this.track = track && { ...track, at: Date.now() };
      if (this.failed) this.onNote();
      this.failed = false;
      const left = track?.playing ? (track.duration - track.position) * 1000 + 700 : Infinity;
      this.nextPoll = Date.now() + Math.max(1000, Math.min(track?.playing ? 5000 : 10000, left));
    } catch (error) {
      this.failed = true;
      this.report(error);
      this.nextPoll = Math.max(Date.now() + 15000, this.spotify.blocked);
    } finally {
      this.polling = false;
      this.show();
    }
  }

  report(error) {
    console.warn('Spotify', error.code ?? error);
    if (!this.spotify.connected && this.source === 'spotify') {
      this.track = this.playlists = this.found = this.turn = null;
      this.source = this.tracks.length ? 'files' : null;
      this.arrange();
    }
    this.onNote(problems[error.code] ?? problems.offline);
    this.show();
  }

  show() {
    const { source, track } = this, spotify = source === 'spotify';
    this.root.dataset.source = source ?? '';
    if (spotify) this.title.textContent = track?.title ?? 'Nothing playing';
    else if (this.tracks.length) this.title.textContent = this.tracks[this.index].name.replace(/\.[^.]+$/, '');
    this.title.title = this.title.textContent;
    this.link.href = track?.link ?? 'https://open.spotify.com/';
    this.nextKey.disabled = spotify && !track?.canSkip;
    this.backKey.disabled = spotify && !track?.canBack;
    const state = spotify ? track : this.files;
    this.device.textContent = !spotify ? 'This device' : !track ? 'Nothing playing'
      : track.canVolume ? track.device : `${track.device || 'This device'} sets its own volume`;
    this.volume.disabled = spotify && !track?.canVolume;
    this.volume.value = spotify ? track?.volume ?? 0 : this.audio.volume;
    this.volume.style.setProperty('--done', this.volume.value);
    this.shuffleKey.disabled = spotify && !track?.canShuffle;
    this.shuffleKey.setAttribute('aria-pressed', String(Boolean(state?.shuffle)));
    const repeat = state?.repeat ?? 'off';
    this.repeatKey.disabled = spotify && !track?.canRepeat;
    this.repeatKey.setAttribute('aria-pressed', String(repeat !== 'off'));
    this.repeatKey.setAttribute('aria-label', { off: 'Repeat', context: 'Repeat all', track: 'Repeat one' }[repeat]);
    this.repeatKey.querySelector('b').hidden = repeat !== 'track';
    // Spotify asks for a line that only shows progress.
    this.seek.disabled = spotify;
    this.toggle.querySelector('path').setAttribute('d', shapes[this.playing ? 'pause' : 'play']);
    this.toggle.setAttribute('aria-label', this.playing ? 'Pause' : 'Play');
    this.progress();
  }

  progress() {
    const spotify = this.source === 'spotify';
    const at = spotify ? this.track ? this.position : 0 : this.audio.currentTime;
    const duration = spotify ? this.track?.duration : this.audio.duration;
    const done = duration ? at / duration : 0;
    this.seek.value = done;
    this.seek.style.setProperty('--done', done);
    this.seek.setAttribute('aria-valuetext', `${clock(at)} of ${clock(duration)}`);
    const text = spotify ? this.track?.artist ?? 'Start a song in Spotify' : `${clock(at)} / ${clock(duration)}`;
    if (this.time.textContent !== text) this.time.textContent = text;
  }
}
