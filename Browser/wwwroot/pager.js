// Swipes between Glint's face and the widgets. The visor is the screen: it stays in
// place and wobbles like jelly while its contents slide past.
const wrap = (value, count) => ((value % count) + count) % count;

export class Pager {
  position = 0;  // Fractional and unbounded, so the last page leads back to the first.
  target = 0;
  speed = 0;
  squash = 0;
  squashSpeed = 0;
  swiped = false;
  reduced = false;

  constructor(stage, pages, dots, { onSlide, onPage }) {
    Object.assign(this, { stage, pages, dots, onSlide, onPage });
    this.screen = stage.querySelector('#screen');
    dots.forEach((dot, index) => dot.onclick = () => this.go(index));
    stage.addEventListener('pointerdown', e => this.down(e));
    stage.addEventListener('pointermove', e => this.move(e));
    stage.addEventListener('pointerup', e => this.up(e));
    stage.addEventListener('pointercancel', e => this.up(e, true));
    // A swipe that ends on a button must not press it.
    stage.addEventListener('click', e => {
      if (this.swiped) { e.stopPropagation(); e.preventDefault(); }
    }, true);
    this.settle();
    this.draw();
  }

  get page() { return wrap(this.target, this.pages.length); }

  // Take the shorter way around.
  go(index) {
    const count = this.pages.length;
    this.turn(this.target + wrap(index - this.target + count / 2, count) - count / 2);
  }

  turn(target) {
    if (target === this.target) return;
    this.target = target;
    this.settle();
    this.onPage(this.page);
    if (this.reduced) this.jump();
  }

  jump() {
    this.position = this.target;
    this.speed = this.squash = this.squashSpeed = 0;
    this.draw();
  }

  settle() {
    this.pages.forEach((page, index) => page.inert = index !== this.page);
    this.dots.forEach((dot, index) => dot.setAttribute('aria-current', String(index === this.page)));
  }

  down(e) {
    if (!e.isPrimary || e.button !== 0) return;
    this.swiped = false;
    if (e.target.closest('input, #exit')) return;
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, last: e.clientX, time: e.timeStamp, speed: 0, target: e.target };
  }

  move(e) {
    const drag = this.drag;
    if (e.pointerId !== drag?.id) return;
    const x = e.clientX - drag.x, y = e.clientY - drag.y;
    if (!drag.active) {
      if (Math.hypot(x, y) < 10) return;
      if (Math.abs(x) < 1.2 * Math.abs(y)) { this.drag = null; return; }
      drag.active = this.swiped = true;
      drag.x = e.clientX;
      drag.last = e.clientX;
      drag.from = this.position;
      drag.time = e.timeStamp;
      // The face already holds its own pointer.
      if (!drag.target.closest('#touch')) this.stage.setPointerCapture(e.pointerId);
      return;
    }
    const width = this.screen.clientWidth, dt = Math.max(1, e.timeStamp - drag.time) / 1000;
    const speed = (drag.last - e.clientX) / width / dt;
    drag.speed += (speed - drag.speed) * (1 - Math.exp(-dt / .03));
    drag.last = e.clientX;
    drag.time = e.timeStamp;
    this.position = drag.from + Math.max(-1, Math.min(1, (drag.x - e.clientX) / width));
    this.speed = drag.speed;
    this.draw();
  }

  up(e, cancelled) {
    const drag = this.drag;
    if (e.pointerId !== drag?.id) return;
    this.drag = null;
    if (!drag.active) return;
    // The click arrives right after this event, or not at all.
    setTimeout(() => this.swiped = false, 30);
    // A finger that rested before lifting is no longer flicking.
    this.speed = e.timeStamp - drag.time > 90 ? 0 : Math.max(-9, Math.min(9, drag.speed));
    // A fifth of the visor turns the page, and so does a short flick. Flicking back cancels.
    const moved = this.position - drag.from, way = Math.sign(moved), flick = way * this.speed;
    if (!cancelled && flick > -.6 && (Math.abs(moved) > .2 || flick > .6)) this.turn(this.target + way);
    if (this.reduced) this.jump();
  }

  step(dt) {
    if (this.reduced) return;
    const dragging = this.drag?.active;
    if (!dragging && this.position === this.target && !this.squash && !this.squashSpeed) return;
    // A finger that stops sends no events, so let its speed fade.
    if (dragging) this.speed *= Math.exp(-dt / .12);
    for (let left = Math.min(dt, .05); left > 0; left -= .004) {
      const h = Math.min(left, .004);
      if (!dragging) {
        this.speed += (170 * (this.target - this.position) - 19 * this.speed) * h;
        this.position += this.speed * h;
      }
      const pull = Math.min(.05, Math.abs(this.speed) * .012);
      this.squashSpeed += (420 * (pull - this.squash) - 13 * this.squashSpeed) * h;
      this.squash += this.squashSpeed * h;
    }
    if (!dragging && Math.abs(this.target - this.position) < .0004 && Math.abs(this.speed) < .004
        && Math.abs(this.squash) < .0004 && Math.abs(this.squashSpeed) < .004) this.jump();
    else this.draw();
  }

  draw() {
    const count = this.pages.length;
    this.pages.forEach((page, index) => {
      const offset = wrap(index - this.position + count / 2, count) - count / 2;
      // The face is drawn on a canvas, which slides its own contents.
      if (index === 0) this.onSlide(offset);
      else {
        page.style.visibility = Math.abs(offset) < 1 ? 'visible' : 'hidden';
        page.style.setProperty('--offset', offset.toFixed(4));
      }
      this.dots[index].style.setProperty('--near', Math.max(0, 1 - Math.abs(offset)).toFixed(3));
    });
    const wide = 1 + this.squash;
    this.screen.style.transform = this.squash ? `scale(${wide.toFixed(4)},${(1 / wide).toFixed(4)})` : '';
  }
}
