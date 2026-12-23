// Things grow out of what you tapped, and settle like jelly.
const middle = box => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
let tap = { x: 0, y: 0 };  // Where you last pressed something.

// app.css holds the spring. An older browser gets one bounce instead.
export function spring() {
  const css = getComputedStyle(document.documentElement).getPropertyValue('--heavy').trim();
  return css && CSS.supports('transition-timing-function', css) ? css : 'cubic-bezier(.3,1.3,.5,1)';
}

// Rows leave the place you tapped one after another.
export function grow(rows, from = tap) {
  if (document.body.classList.contains('still')) return;
  const easing = spring();
  [...rows].forEach((row, index) => {
    const box = row.getBoundingClientRect();
    if (!box.width) return;
    const { x, y } = middle(box);
    row.animate([{ transform: `translate(${from.x - x}px,${from.y - y}px) scale(.1)` }, { transform: 'none' }],
      { duration: 700, delay: 30 * index, easing, fill: 'backwards' });
  });
}

// Lets something that stands in the middle of a box scale out from the tap.
export function anchor(element, box = { x: 0, y: 0, width: innerWidth, height: innerHeight }) {
  const x = tap.x - box.x - (box.width - element.offsetWidth) / 2, y = tap.y - box.y - (box.height - element.offsetHeight) / 2;
  element.style.transformOrigin = `${x}px ${y}px`;
}

// Chrome now and then sends no click for a tap right after a swipe. Then the button gets one from here.
function catchTaps() {
  let down, pending, late;
  addEventListener('pointerdown', e => {
    late = null;
    down = e.isPrimary && e.pointerType === 'touch'
      ? { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, button: e.target.closest?.('button:not(#touch)') } : null;
  }, true);
  addEventListener('pointercancel', () => down = null, true);
  addEventListener('pointerup', e => {
    const tapped = down;
    if (e.pointerId !== tapped?.id) return;
    down = null;
    const { button, x, y, time } = tapped;
    if (!button?.contains(e.target) || Math.hypot(e.clientX - x, e.clientY - y) >= 10 || e.timeStamp - time > 500) return;
    clearTimeout(pending);
    pending = setTimeout(() => {
      if (!button.isConnected) return;
      button.click();
      late = { button, until: performance.now() + 500 };
    }, 120);
  }, true);
  addEventListener('click', e => {
    if (!e.isTrusted) return;
    clearTimeout(pending);
    // The real click came after all, so don't press the button twice.
    if (late?.button.contains(e.target) && performance.now() < late.until) { e.stopImmediatePropagation(); e.preventDefault(); }
    late = null;
  }, true);
}

// Starts to follow your taps, and lets every dialog open from there.
export function flow() {
  tap = { x: innerWidth / 2, y: innerHeight / 2 };
  catchTaps();
  addEventListener('pointerdown', e => tap = { x: e.clientX, y: e.clientY }, true);
  // Enter on a button counts as a tap in its middle.
  addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') tap = middle(e.target.getBoundingClientRect());
  }, true);
  for (const dialog of document.querySelectorAll('dialog')) {
    const show = dialog.showModal;
    dialog.showModal = function () {
      show.call(this);
      anchor(this);
    };
  }
}
