// A drop that drains as the time runs out.
const key = 'glint-timer';
const minute = 60000;
const longest = 180;

export class Timer {
  length = 5 * minute;
  left = 5 * minute;
  end = null;    // When it rings, or null while it stands still.
  level = 1;
  slosh = 0;
  sloshSpeed = 0;
  time = 0;

  constructor(panel, { onDone }) {
    this.panel = panel;
    this.onDone = onDone;
    this.drop = panel.querySelector('.drop');
    this.note = panel.querySelector('p');
    this.text = this.drop.querySelector('span');
    [this.outline, this.clip] = this.drop.querySelectorAll('.outline');
    this.liquid = this.drop.querySelector('.liquid');
    [this.less, , this.more] = panel.querySelectorAll('button');
    this.less.onclick = () => this.fresh ? this.change(-1) : this.reset();
    this.more.onclick = () => this.fresh ? this.change(1) : this.extend();
    this.drop.onclick = () => this.end ? this.pause() : this.start();
    try {
      // A phone may drop the page while the timer runs.
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved?.end > Date.now()) {
        Object.assign(this, { end: saved.end, length: saved.length });
        this.left = this.end - Date.now();
      }
    } catch { /* Start over. */ }
    this.show();
    this.draw();
    // Hidden tabs draw nothing, but the timer still has to ring.
    setInterval(() => this.check(), 500);
  }

  get fresh() { return !this.end && this.left === this.length; }

  change(by) {
    const minutes = Math.round(this.length / minute);
    const size = by > 0 ? minutes < 10 ? 1 : 5 : minutes <= 10 ? 1 : 5;
    this.length = this.left = Math.max(1, Math.min(longest, minutes + by * size)) * minute;
    this.sloshSpeed += by * 20;
    this.show();
  }

  // For a conversation: how it stands, in words a model understands.
  get state() {
    return { timer: this.end ? 'running' : this.fresh ? 'off' : 'paused', seconds_left: this.fresh ? 0 : Math.ceil((this.end ? this.end - Date.now() : this.left) / 1000) };
  }

  set(length) {
    this.end = null;
    this.length = this.left = Math.max(1000, length);
    this.start();
  }

  // Phones allow a sound later only if it is prepared inside a tap.
  prepare() {
    this.sound ??= new AudioContext();
    this.sound.resume();
  }

  start() {
    this.prepare();
    this.end = Date.now() + this.left;
    this.sloshSpeed += 45;
    this.show();
  }

  pause() {
    this.left = Math.max(1, this.end - Date.now());
    this.end = null;
    this.sloshSpeed -= 30;
    this.show();
  }

  extend(by = minute) {
    if (this.end) this.end += by;
    this.left += by;
    this.length = Math.max(this.length, this.left);
    this.sloshSpeed += 30;
    this.show();
  }

  reset(length = this.length) {
    this.end = null;
    this.length = this.left = length;
    this.show();
  }

  check() {
    if (!this.end) return;
    this.left = Math.max(0, this.end - Date.now());
    if (!this.left) {
      this.reset();
      this.ring();
      this.onDone();
    } else this.count();
  }

  // Soft bells, each a pair of notes.
  ring(bells = 3) {
    // After a reload, the browser may keep it silent until you touch the page.
    this.sound ??= new AudioContext();
    this.sound.resume();
    for (let i = 0; i < 2 * bells; i++) {
      const at = this.sound.currentTime + .05 + Math.floor(i / 2) * .8 + i % 2 * .16;
      const tone = this.sound.createOscillator(), volume = this.sound.createGain();
      tone.frequency.value = i % 2 ? 1174.7 : 880;
      volume.gain.setValueAtTime(0, at);
      volume.gain.linearRampToValueAtTime(.25, at + .015);
      volume.gain.exponentialRampToValueAtTime(.001, at + .7);
      tone.connect(volume).connect(this.sound.destination);
      tone.start(at);
      tone.stop(at + .75);
    }
  }

  count() {
    const seconds = Math.ceil(this.left / 1000), hours = Math.floor(seconds / 3600);
    const two = value => String(value).padStart(2, '0');
    const text = hours ? `${hours}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}` : `${Math.floor(seconds / 60)}:${two(seconds % 60)}`;
    if (this.text.textContent !== text) this.text.textContent = text;
  }

  show() {
    const { fresh, end } = this;
    this.count();
    this.note.textContent = end ? 'Tap to pause' : fresh ? 'Tap to start' : 'Paused';
    this.drop.setAttribute('aria-label', end ? 'Pause timer' : 'Start timer');
    this.less.querySelector('path').setAttribute('d', fresh ? 'M5 12h14' : 'M6 6l12 12M18 6L6 18');
    this.less.setAttribute('aria-label', fresh ? 'Shorter' : 'Stop timer');
    this.more.setAttribute('aria-label', fresh ? 'Longer' : 'One more minute');
    if (end) localStorage.setItem(key, JSON.stringify({ end, length: this.length }));
    else localStorage.removeItem(key);
  }

  step(dt, reduced) {
    this.check();
    if (this.panel.style.visibility === 'hidden') return;
    if (reduced) {
      this.level = this.left / this.length;
      this.slosh = this.sloshSpeed = 0;
    } else {
      this.time += dt;
      this.level += (this.left / this.length - this.level) * (1 - Math.exp(-6 * dt));
      for (let left = Math.min(dt, .05); left > 0; left -= .008) {
        const h = Math.min(left, .008);
        this.sloshSpeed += (-90 * this.slosh - 2.4 * this.sloshSpeed) * h;
        this.slosh += this.sloshSpeed * h;
      }
    }
    this.draw();
  }

  draw() {
    const { time, slosh } = this;
    let outline = '', surface = '';
    for (let i = 0; i < 48; i++) {
      const a = 2 * Math.PI * i / 48;
      const r = 46 + 1.1 * Math.sin(2 * a + 1.3 * time) + .8 * Math.sin(3 * a - 1.7 * time) + .35 * slosh * Math.cos(2 * a);
      outline += `${i ? 'L' : 'M'}${(50 + r * Math.cos(a)).toFixed(2)} ${(50 + r * Math.sin(a)).toFixed(2)}`;
    }
    const top = 97 - 94 * this.level, waves = this.end ? 1.6 : .8;
    for (let x = 0; x <= 100; x += 5)
      surface += `L${x} ${(top + waves * Math.sin(x / 13 + 2.6 * time) + slosh * (x - 50) / 50).toFixed(2)}`;
    this.outline.setAttribute('d', outline + 'Z');
    this.clip.setAttribute('d', outline + 'Z');
    this.liquid.setAttribute('d', `M0 101${surface}L100 101Z`);
  }
}
