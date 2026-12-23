// Plays music files from this device. A web page has no access to other apps' playback.
const shapes = {
  play: 'M7 4L14 8.2L14 15.8L7 20ZM14 8.2L20 12L20 12L14 15.8Z',
  pause: 'M6 4L10 4L10 20L6 20ZM14 4L18 4L18 20L14 20Z'
};
const clock = seconds => Number.isFinite(seconds)
  ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}` : '0:00';

export class Player {
  audio = new Audio();
  tracks = [];
  index = 0;

  constructor(root) {
    const find = name => root.querySelector(`[data-player=${name}]`);
    this.root = root;
    Object.assign(this, { title: find('title'), seek: find('seek'), time: find('time'), toggle: find('toggle') });
    const files = find('files');
    find('choose').onclick = find('change').onclick = () => files.click();
    files.onchange = () => {
      if (files.files.length) this.load([...files.files]);
      files.value = '';
    };
    this.toggle.onclick = () => this.audio.paused ? this.play() : this.pause();
    find('next').onclick = () => this.skip(1);
    find('back').onclick = () => this.back();
    // Only the knob takes hold of the pointer, so a swipe can start on the line. A tap there jumps.
    this.seek.parentElement.onclick = e => {
      if (e.target === this.seek) return;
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
    this.audio.onerror = () => { if (this.tracks.length) this.title.textContent = 'This file can’t be played'; };
    // These also put the controls on the lock screen and on headphone buttons.
    const actions = { play: () => this.play(), pause: () => this.pause(), nexttrack: () => this.skip(1), previoustrack: () => this.back() };
    for (const [name, action] of Object.entries(actions)) navigator.mediaSession?.setActionHandler(name, action);
    this.show();
  }

  load(files) {
    this.tracks = files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    this.root.classList.add('loaded');
    this.open(0);
  }

  open(index) {
    this.index = index;
    if (this.url) URL.revokeObjectURL(this.url);
    this.audio.src = this.url = URL.createObjectURL(this.tracks[index]);
    const name = this.tracks[index].name.replace(/\.[^.]+$/, '');
    this.title.textContent = name;
    if (navigator.mediaSession) navigator.mediaSession.metadata = new MediaMetadata({ title: name, artist: 'Glint' });
    this.play();
  }

  // A rejected play leaves the button on play, or reports through onerror.
  play() { if (this.tracks.length) this.audio.play().catch(() => this.show()); }
  pause() { this.audio.pause(); }
  skip(by) {
    if (this.tracks.length) this.open((this.index + by + this.tracks.length) % this.tracks.length);
  }

  // Like most players, go to the start first and to the previous song on a second press.
  back() {
    if (this.audio.currentTime > 3) this.audio.currentTime = 0;
    else this.skip(-1);
  }

  show() {
    const playing = !this.audio.paused;
    this.toggle.querySelector('path').setAttribute('d', shapes[playing ? 'pause' : 'play']);
    this.toggle.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    this.progress();
  }

  progress() {
    const { currentTime, duration } = this.audio;
    const done = duration ? currentTime / duration : 0;
    this.seek.value = done;
    this.seek.style.setProperty('--done', done);
    this.seek.setAttribute('aria-valuetext', `${clock(currentTime)} of ${clock(duration)}`);
    this.time.textContent = `${clock(currentTime)} / ${clock(duration)}`;
  }
}
