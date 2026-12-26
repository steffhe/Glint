// Swipes between pages along one axis. The visor is the screen: it stays in place and
// wobbles like jelly while its contents slide past.
const wrap = (value, count) => ((value % count) + count) % count;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export class Pager {
  position = 0;  // Fractional. In a loop it is unbounded, so the last page leads back to the first.
  target = 0;
  speed = 0;
  squash = 0;
  squashSpeed = 0;
  swiped = false;
  reduced = false;

  // In a loop, the pages go around, unless there is only one. The size is how far one page travels. onPlace moves a page
  // that doesn't follow the --x or --y property, and enabled can switch the swiping off. The
  // screen is the part that wobbles.
  constructor(stage, { axis = 'x', loop = false, size, pages, dots, onPlace, onPage, enabled = () => true, screen = stage.querySelector('#screen') }) {
    Object.assign(this, { stage, axis, looped: loop, size, onPlace, onPage, enabled, screen });
    stage.addEventListener('pointerdown', e => this.down(e));
    stage.addEventListener('pointermove', e => this.move(e));
    stage.addEventListener('pointerup', e => this.up(e));
    stage.addEventListener('pointercancel', e => this.up(e, true));
    // A swipe that ends on a button must not press it.
    stage.addEventListener('click', e => {
      if (this.swiped) { e.stopPropagation(); e.preventDefault(); }
    }, true);
    this.use(pages, dots, 0);
  }

  // The pages you can swipe to, in order. Without a choice, that is all of them.
  get order() { return this.chosen ?? this.pages.map((page, index) => index); }
  get count() { return this.chosen?.length ?? this.pages.length; }
  get loop() { return this.looped && this.count > 1; }
  get page() {
    const at = wrap(this.target, this.count);
    return this.chosen ? this.chosen[at] : at;
  }

  // Chooses the pages and their order. The open page has to be one of them, and stays where it is.
  arrange(order) {
    const moved = order.indexOf(this.page) - this.target;
    this.chosen = order;
    this.target += moved;
    this.position += moved;
    if (this.drag?.active) this.drag.from += moved;
    this.settle();
    this.draw();
  }

  use(pages, dots, index) {
    Object.assign(this, { pages, dots, target: index });
    this.settle();
    this.jump();
  }

  // Changes the pages without disturbing a swipe or a slide.
  swap(pages, dots) {
    Object.assign(this, { pages, dots, target: Math.min(this.target, pages.length - 1) });
    this.settle();
    this.draw();
  }

  offset(index, from) {
    const { count } = this;
    if (this.chosen) index = this.chosen.indexOf(index);
    if (index < 0) return count + 1;
    return this.loop ? wrap(index - from + count / 2, count) - count / 2 : index - from;
  }

  // A loop takes the shorter way around.
  go(index) { this.turn(this.target + this.offset(index, this.target)); }

  turn(target) {
    if (!this.loop) target = clamp(target, 0, this.count - 1);
    if (target === this.target) return;
    this.target = target;
    this.settle();
    this.onPage?.(this.page);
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
    // A finger can swipe from a search bar, unless you are typing there.
    const typing = e.pointerType === 'mouse' || e.target === document.activeElement;
    // A chess piece you can move goes with the finger instead.
    if (!this.enabled() || e.target.closest('.mine') || e.target.closest(typing ? 'input, #exit, #chat' : 'input:not([type=search]), #exit, #chat')) return;
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, speed: 0, target: e.target };
  }

  move(e) {
    const drag = this.drag;
    if (e.pointerId !== drag?.id) return;
    const at = this.axis === 'x' ? e.clientX : e.clientY;
    if (!drag.active) {
      const x = Math.abs(e.clientX - drag.x), y = Math.abs(e.clientY - drag.y);
      if (Math.hypot(x, y) < 10) return;
      if ((x < 1.2 * y ? 'y' : 'x') !== this.axis) { this.drag = null; return; }
      drag.active = this.swiped = true;
      drag.start = drag.last = at;
      drag.from = this.position;
      drag.time = e.timeStamp;
      // The face already holds its own pointer.
      if (!drag.target.closest('#touch')) this.stage.setPointerCapture(e.pointerId);
      return;
    }
    const size = this.size(), dt = Math.max(1, e.timeStamp - drag.time) / 1000;
    drag.speed += ((drag.last - at) / size / dt - drag.speed) * (1 - Math.exp(-dt / .03));
    drag.last = at;
    drag.time = e.timeStamp;
    this.position = drag.from + clamp((drag.start - at) / size, -1, 1);
    // Past the last page, the contents resist.
    if (!this.loop) this.position += .75 * (clamp(this.position, 0, this.count - 1) - this.position);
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
    this.speed = e.timeStamp - drag.time > 90 ? 0 : clamp(drag.speed, -9, 9);
    // A fifth of the visor turns the page, and so does a short flick. Flicking back cancels.
    const moved = this.position - drag.from, way = Math.sign(moved), flick = way * this.speed;
    if (!cancelled && flick > -.6 && (Math.abs(moved) > .2 || flick > .6)) this.turn(this.target + way);
    if (this.reduced) this.jump();
  }

  // The finger is doing something else, so the page glides back.
  release() {
    this.drag = null;
    this.swiped = false;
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
    this.pages.forEach((page, index) => {
      const offset = this.offset(index, this.position);
      if (!this.onPlace?.(index, offset)) {
        page.style.visibility = Math.abs(offset) < 1 ? '' : 'hidden';
        page.style.setProperty(`--${this.axis}`, offset.toFixed(4));
      }
      this.dots[index].style.setProperty('--near', Math.max(0, 1 - Math.abs(offset)).toFixed(3));
    });
    // Each axis has a property of its own, so both can wobble at once.
    const long = (1 + this.squash).toFixed(4), short = (1 / (1 + this.squash)).toFixed(4);
    if (this.axis === 'x') this.screen.style.transform = this.squash ? `scale(${long},${short})` : '';
    else this.screen.style.scale = this.squash ? `${short} ${long}` : '';
  }
}
