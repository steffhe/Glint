import { Spotify } from './spotify.js';

// One set of controls for two sources: Spotify, or music files from this device.
const shapes = {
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
const clock = seconds => Number.isFinite(seconds)
  ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}` : '0:00';

export class Player {
  audio = new Audio();
  tracks = [];
  index = 0;
  source = null;
  shown = false;
  nextPoll = 0;
  acting = 0;
  commands = 0;

  // onStart runs before any music, so nothing else makes a sound over it.
  constructor(root, dialog, { app, onStart, onNote }) {
    const find = name => root.querySelector(`[data-player=${name}]`);
    Object.assign(this, {
      root, dialog, onStart, onNote, form: dialog.querySelector('form'), spotify: new Spotify(app),
      title: find('title'), link: find('link'), seek: find('seek'), time: find('time'),
      toggle: find('toggle'), nextKey: find('next'), backKey: find('back')
    });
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
    // Only the knob takes hold of the pointer, so a swipe can start on the line. A tap there jumps.
    this.seek.parentElement.onclick = e => {
      if (e.target === this.seek || this.seek.disabled) return;
      const { left, width, top, bottom } = this.seek.getBoundingClientRect();
      if (e.clientY < top || e.clientY > bottom) return;
      this.seek.value = (e.clientX - left - 15) / (width - 30);
      this.seek.oninput();
    };
    this.seek.oninput = () => {
      if (this.audio.duration) this.audio.currentTime = this.seek.value * this.audio.duration;
      this.progress();
    };
    this.audio.ontimeupdate = this.audio.ondurationchange = () => this.progress();
    this.audio.onplay = this.audio.onpause = () => this.show();
    this.audio.onended = () => { if (this.index + 1 < this.tracks.length) this.skip(1); };
    this.audio.onerror = () => { if (this.source === 'files') this.title.textContent = 'This file can’t be played'; };
    // These also put the controls on the lock screen and on headphone buttons.
    const actions = { play: () => this.play(), pause: () => this.pause(), nexttrack: () => this.skip(1), previoustrack: () => this.back() };
    for (const [name, action] of Object.entries(actions)) navigator.mediaSession?.setActionHandler(name, action);
    this.form.onsubmit = e => this.choose(e, files);
    dialog.querySelector('[data-copy]').onclick = async e => {
      await navigator.clipboard?.writeText(this.spotify.address);
      e.target.textContent = 'Copied';
    };
    if (this.spotify.connected) this.source = 'spotify';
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

  setup() {
    const { connected, app, preset, address } = this.spotify;
    this.dialog.querySelector('[data-setup]').hidden = connected || Boolean(preset);
    this.dialog.querySelector('[data-address]').textContent = address;
    this.dialog.querySelector('[data-copy]').textContent = 'Copy';
    const id = this.form.elements.app;
    id.value = app;
    id.disabled = connected || Boolean(preset);
    this.form.querySelector('[value=connect]').textContent = connected ? 'Use Spotify' : 'Connect Spotify';
    this.form.querySelector('[value=disconnect]').hidden = !connected;
    this.dialog.showModal();
  }

  choose(e, files) {
    const action = e.submitter?.value;
    if (action === 'files') files.click();
    else if (action === 'disconnect') {
      this.spotify.disconnect();
      this.track = null;
      this.use(this.tracks.length ? 'files' : null);
    } else if (action === 'connect') {
      if (this.spotify.connected) this.use('spotify');
      else this.spotify.connect(this.form.elements.app.value.trim()).catch(error => this.report(error));
    }
  }

  use(source) {
    if (source !== 'files') this.audio.pause();
    this.source = source;
    this.nextPoll = 0;
    this.show();
    this.tick();
  }

  async load(files) {
    this.tracks = files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (this.source === 'spotify') await this.hush();
    this.use('files');
    this.open(0);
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
    else if (this.tracks.length) this.open((this.index + by + this.tracks.length) % this.tracks.length);
  }

  // Like most players, go to the start first and to the previous song on a second press.
  back() {
    if (this.source !== 'spotify' && this.audio.currentTime > 3) this.audio.currentTime = 0;
    else this.skip(-1);
  }

  // Show the expected result at once and let the next look at Spotify correct it.
  async command(name, expected) {
    const before = this.track;
    if (this.track && expected) this.track = { ...this.track, position: this.position, at: Date.now(), ...expected };
    this.acting++;
    this.commands++;
    this.show();
    try {
      await this.spotify[name]();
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
    if (this.source !== 'spotify' || !this.shown || document.hidden) return;
    this.progress();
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
      this.track = null;
      this.source = this.tracks.length ? 'files' : null;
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
