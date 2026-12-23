// The star that keeps Glint company. There is only one, so it flies between the places
// where it is needed. It is a drop of liquid too: its outline is a ring of springs.
const { PI, sin, cos, hypot, exp, min, max } = Math;
const svg = 'http://www.w3.org/2000/svg';
const corners = 16, count = 4 * corners;

// The points stand closest at the tips, where the outline turns the most.
const angles = Array.from({ length: count }, (_, i) =>
  PI / 2 * Math.floor(i / corners) + PI / 4 * (1 - cos(PI * (i % corners) / corners)));

// The same star as the one Glint's face draws, as a distance from the middle at every angle.
const pointed = (() => {
  const quarter = Array.from({ length: 401 }, (_, i) => {
    const t = i / 400, u = 1 - t;
    const x = 3 * u * t * t * .21 + 3 * u * u * t * .13 + t ** 3 * .82, y = u ** 3 + 3 * u * u * t * .25 + 3 * u * t * t * .15;
    return { angle: Math.atan2(y, x), far: hypot(x, y) };
  });
  return angles.map(angle => {
    const turn = angle % PI, a = turn > PI / 2 ? PI - turn : turn;
    return quarter.reduce((best, each) => Math.abs(each.angle - a) < Math.abs(best.angle - a) ? each : best).far;
  });
})();
const drop = angles.map(() => .56);
const clover = angles.map(a => .56 + .16 * cos(3 * a));
const flower = angles.map(a => .58 + .11 * cos(5 * a));
const kneading = [drop, clover, pointed, flower];

const outline = radii => `M${radii.map((r, i) => `${(r * cos(angles[i])).toFixed(3)} ${(r * sin(angles[i])).toFixed(3)}`).join('L')}Z`;

function shape(parent, radii) {
  const element = document.createElementNS(svg, 'svg'), path = document.createElementNS(svg, 'path');
  element.setAttribute('viewBox', '-1 -1 2 2');
  path.setAttribute('d', outline(radii));
  element.append(path);
  parent.append(element);
  return element;
}

export class Star {
  x = 0; y = 0; speedX = 0; speedY = 0;
  size = 0; sizeSpeed = 0;
  angle = 0; angleSpeed = 0;
  turns = 0;      // Half turns it has taken on its way.
  time = 0;
  work = 0;       // How long it has been spinning.
  flying = false;
  radii = [...pointed];
  speeds = angles.map(() => 0);
  sparks = [];
  errand = null;  // Somewhere to go and burst before anything else.

  constructor(root) {
    this.element = shape(root, pointed);
    this.path = this.element.firstChild;
    this.pieces = Array.from({ length: 11 }, () => {
      const piece = shape(root, pointed);
      piece.style.display = 'none';
      return piece;
    });
  }

  put({ x, y, size }) {
    Object.assign(this, { x, y, size, speedX: 0, speedY: 0, sizeSpeed: 0, angleSpeed: 0 });
    this.draw();
  }

  get speed() { return hypot(this.speedX, this.speedY); }

  // Sends a wave around the outline.
  kick(amount) { this.speeds.forEach((_, i) => this.speeds[i] += amount * (cos(2 * angles[i]) + .5 * sin(3 * angles[i]))); }

  // Flies somewhere and bursts there. The place is a function, because things move meanwhile.
  celebrate(place) {
    if (place()) this.errand = { place, left: 1.1 };
  }

  burst() {
    const { x, y } = this;
    this.sparks = this.pieces.map((piece, i) => {
      const angle = 2 * PI * i / this.pieces.length + .35 * sin(5 * i), away = 210 + 95 * (i % 3);
      return { piece, x, y, speedX: away * cos(angle), speedY: away * sin(angle) - 90, size: [12, 7, 9][i % 3], turn: (i % 2 ? 1 : -1) * (3 + i % 4), angle, age: -.012 * i };
    });
    this.size = this.sizeSpeed = 0;
  }

  // A place is { x, y, size, angle, tied }. Tied means that it moves with the page's dots, exactly.
  step(dt, place, busy, reduced) {
    dt = min(dt, .05);
    this.time += dt;
    if (reduced) {
      this.errand = null;
      this.flying = false;
      this.work = 0;
      this.angle = (place.angle ?? 0) + this.turns * PI;
      this.radii = [...pointed];
      this.speeds.fill(0);
      this.shatter(9);
      if (this.still !== true) this.path.setAttribute('d', outline(pointed));
      this.still = true;
      return this.put(place);
    }
    const { errand } = this;
    let goal = place;
    if (errand) {
      goal = errand.place() ?? place;
      errand.left -= dt;
      this.flying = true;
      if (hypot(goal.x - this.x, goal.y - this.y) < 16 || errand.left < 0) {
        this.errand = null;
        this.burst();
        // It comes back to life at home, out of nothing.
        Object.assign(this, { x: place.x, y: place.y, speedX: 0, speedY: 0, flying: false });
        goal = place;
      }
    }
    const far = hypot(goal.x - this.x, goal.y - this.y);
    if (!this.flying && far > (goal.tied ? 90 : 30)) {
      // Half turns, because the star looks the same upside down.
      this.flying = true;
      this.turns += goal.x < this.x ? -1 : 1;
    }
    if (this.flying && !errand && far < 8 && this.speed < 150) {
      this.flying = false;
      this.kick(2.6);
    }

    // It keeps turning until the shape it is on comes around.
    if (busy) {
      if (!this.work) this.kick(3);
      this.work += dt;
      this.turns += 1.15 * dt;
    } else if (this.work) {
      this.work = 0;
      this.turns = Math.ceil(this.turns);
    }
    const target = this.work ? kneading[Math.floor(this.work / .42) % kneading.length] : pointed;

    const angle = (goal.angle ?? 0) + this.turns * PI;
    // The two directions pull differently, so it flies in a curve.
    const [across, down, damping] = goal.chase ? [17, 17, .8] : this.flying ? [8.5, 11.5, .74] : [42, 42, .85];
    for (let left = dt; left > 0; left -= .004) {
      const h = min(left, .004);
      this.speedX += ((goal.x - this.x) * across * across - 2 * damping * across * this.speedX) * h;
      this.speedY += ((goal.y - this.y) * down * down - 2 * damping * down * this.speedY) * h;
      this.x += this.speedX * h;
      this.y += this.speedY * h;
      this.sizeSpeed += ((goal.size - this.size) * 190 - 15 * this.sizeSpeed) * h;
      this.size = max(0, this.size + this.sizeSpeed * h);
      this.angleSpeed += ((angle - this.angle) * 130 - 14 * this.angleSpeed) * h;
      this.angle += this.angleSpeed * h;
    }
    this.knead(target, dt);
    this.shatter(dt);
    this.draw();
  }

  knead(target, dt) {
    let moving = 0;
    for (let i = 0; i < count; i++) {
      for (let left = dt; left > 0; left -= .008) {
        const h = min(left, .008);
        this.speeds[i] += ((target[i] - this.radii[i]) * 260 - 13 * this.speeds[i]) * h;
        this.radii[i] = max(.05, this.radii[i] + this.speeds[i] * h);
      }
      moving = max(moving, Math.abs(this.speeds[i]) * .05, Math.abs(target[i] - this.radii[i]));
    }
    // A star at rest needs no new outline.
    if (moving < .002 && this.still) return;
    this.still = moving < .002;
    this.path.setAttribute('d', outline(this.still ? target : this.radii));
  }

  shatter(dt) {
    if (!this.sparks.length) return;
    for (const spark of this.sparks) {
      spark.age += dt;
      const t = spark.age / .95, slow = exp(-3.2 * dt);
      spark.speedX *= slow;
      spark.speedY = spark.speedY * slow + 420 * dt;
      spark.x += spark.speedX * dt;
      spark.y += spark.speedY * dt;
      const size = t <= 0 || t >= 1 ? 0 : spark.size * min(1, 6 * t) * (1 - t * t);
      spark.piece.style.display = size ? '' : 'none';
      spark.piece.style.transform = `translate(${spark.x.toFixed(1)}px,${spark.y.toFixed(1)}px) rotate(${(spark.angle + spark.turn * spark.age).toFixed(3)}rad) scale(${size.toFixed(2)})`;
    }
    this.sparks = this.sparks.filter(({ age }) => age < .95);
  }

  draw() {
    // It stretches along its way and gets thinner, like the eyes do.
    const pull = 1 + (this.flying ? min(.55, this.speed / 2600) : min(.25, this.speed / 5000)), way = Math.atan2(this.speedY, this.speedX);
    this.element.style.display = this.size > .3 ? '' : 'none';
    this.element.style.transform = `translate(${this.x.toFixed(2)}px,${this.y.toFixed(2)}px) rotate(${way.toFixed(3)}rad) `
      + `scale(${pull.toFixed(3)},${(1 / pull).toFixed(3)}) rotate(${(this.angle - way).toFixed(3)}rad) scale(${this.size.toFixed(2)})`;
  }
}
