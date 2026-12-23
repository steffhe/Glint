// Every digit is one rounded line, so each can bend into the next.
const strokes = [
  'M30 6C48 6 54 26 54 50S48 94 30 94S6 74 6 50S12 6 30 6',
  'M14 22C24 18 31 13 35 6L35 94',
  'M8 28C8 14 17 6 30 6S52 14 52 28C52 48 14 68 8 94L54 94',
  'M9 18C14 10 21 6 30 6C43 6 51 14 51 26S42 47 26 47C44 47 54 56 54 70S44 94 29 94C18 94 10 89 6 80',
  'M56 70L6 70L40 6L40 94',
  'M50 6L14 6L10 46C15 40 22 37 30 37C45 37 54 48 54 65S44 94 29 94C18 94 10 89 6 80',
  'M46 8C22 16 6 40 6 66C6 84 16 94 30 94S54 83 54 66S44 40 30 40S7 50 6 66',
  'M6 6L54 6C38 32 27 60 24 94',
  'M30 47C17 47 9 39 9 27S17 6 30 6S51 15 51 27S43 47 30 47C15 47 6 56 6 70S15 94 30 94S54 84 54 70S45 47 30 47',
  'M53 34C52 50 44 60 30 60S6 50 6 33S16 6 30 6S54 16 54 34C54 60 38 84 14 92'
];
const points = 48;
const svg = 'http://www.w3.org/2000/svg';

export class Clock {
  constructor(root) {
    this.root = root;
    const path = document.createElementNS(svg, 'path');
    this.shapes = strokes.map(stroke => {
      path.setAttribute('d', stroke);
      const length = path.getTotalLength();
      return Array.from({ length: points }, (_, i) => {
        const { x, y } = path.getPointAtLength(length * i / (points - 1));
        return [x, y];
      }).flat();
    });
    this.digits = [0, 78, 186, 264].map(x => {
      const line = document.createElementNS(svg, 'path');
      line.setAttribute('transform', `translate(${x + 10} 10)`);
      root.querySelector('svg').append(line);
      return { line, at: null, speed: new Float64Array(points * 2) };
    });
    this.dots = root.querySelectorAll('circle');
    this.date = root.querySelector('p');
    this.format = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
    this.day = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    this.twelve = this.format.resolvedOptions().hour12;
  }

  step(dt, reduced) {
    const now = new Date();
    const minute = Math.floor(now / 60000);
    if (minute !== this.minute) {
      this.minute = minute;
      const hour = this.twelve ? now.getHours() % 12 || 12 : now.getHours();
      const text = String(hour).padStart(2, '0') + String(now.getMinutes()).padStart(2, '0');
      this.digits.forEach((digit, index) => {
        digit.to = this.shapes[text[index]];
        digit.moving = true;
      });
      this.date.textContent = this.day.format(now);
      this.root.setAttribute('aria-label', `${this.format.format(now)}, ${this.date.textContent}`);
    }
    for (const digit of this.digits) if (digit.moving) this.bend(digit, dt, reduced);
    const beat = reduced ? 0 : Math.sin(now.getMilliseconds() / 1000 * 2 * Math.PI);
    if (beat === this.beat) return;
    this.beat = beat;
    this.dots.forEach((dot, index) => {
      dot.setAttribute('r', (8 + 1.1 * (index ? -beat : beat)).toFixed(2));
    });
  }

  // The end of the line follows its start, like a ribbon.
  bend(digit, dt, reduced) {
    const { to, speed } = digit;
    if (!digit.at || reduced) {
      digit.at = Float64Array.from(to);
      speed.fill(0);
      digit.moving = false;
    } else {
      let rest = 0;
      for (let left = Math.min(dt, .05); left > 0; left -= .008) {
        const h = Math.min(left, .008);
        for (let i = 0; i < to.length; i++) {
          const stiff = 130 - 70 * i / to.length;
          speed[i] += (stiff * (to[i] - digit.at[i]) - 1.25 * Math.sqrt(stiff) * speed[i]) * h;
          digit.at[i] += speed[i] * h;
        }
      }
      for (let i = 0; i < to.length; i++) rest = Math.max(rest, Math.abs(to[i] - digit.at[i]), Math.abs(speed[i]));
      if (rest < .05) digit.moving = false;
    }
    let path = '';
    for (let i = 0; i < to.length; i += 2) path += `${i ? 'L' : 'M'}${digit.at[i].toFixed(1)} ${digit.at[i + 1].toFixed(1)}`;
    digit.line.setAttribute('d', path);
  }
}
