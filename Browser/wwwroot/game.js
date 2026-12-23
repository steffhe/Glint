import { spring } from './liquid.js';
import { Chess, becomes, from, levels, nameOf, text, to, won, worth } from './chess.js';

// The chess page: you against Glint, on a board where the pieces are drops of liquid.
const key = 'glint-chess', recordKey = 'glint-chess-record', othersKey = 'glint-chess-others', soundKey = 'glint-chess-sound', pause = 650;  // Even an easy move takes Glint a moment.
const names = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
const shapes = ['',
  '<circle cx="20" cy="13" r="6"/><path d="M16.5 20H23.5Q23 25 26.5 28Q29 30 29 33H11Q11 30 13.5 28Q17 25 16.5 20Z"/>',
  '<path d="M12 33C12 26 18 24 17 19C14.5 20 12.5 23 10 22C7.5 21 8.5 18 10 15.5C12 12 14 9 18 8L19.5 5L22.5 8C29 10 31 18 30 33Z"/><circle class="cut" cx="16.6" cy="13.6" r="1.5"/>',
  '<circle cx="20" cy="7" r="2.4"/><path d="M20 10.5C26.5 14.5 28 19.5 25 24Q25 27 28 28.5Q30 30 30 33H10Q10 30 12 28.5Q15 27 15 24C12 19.5 13.5 14.5 20 10.5Z"/><path class="cut" d="M20 15V21M17 18H23"/>',
  '<path d="M11 8H15.5V11.5H18V8H22V11.5H24.5V8H29V15L26 18.5L27 27Q30 29 30 33H10Q10 29 13 27L14 18.5L11 15Z"/>',
  '<path d="M9 13L15 21L15.8 10L20 20L24.2 10L25 21L31 13L28 27Q30 29 30 33H10Q10 29 12 27Z"/><circle cx="9" cy="11.5" r="2"/><circle cx="15.8" cy="8" r="2"/><circle cx="24.2" cy="8" r="2"/><circle cx="31" cy="11.5" r="2"/>',
  '<path class="line" d="M20 4V12M16.6 7H23.4"/><path d="M20 13C23.5 9 32.5 11 31 18.5C30.3 22 28 24.5 27.5 27Q30 29 30 33H10Q10 29 12.5 27C12 24.5 9.7 22 9 18.5C7.5 11 16.5 9 20 13Z"/><path class="cut" d="M16.5 18V21M23.5 18V21"/>'];
export const drawing = kind => `<svg viewBox="3 2.5 34 34" aria-hidden="true">${shapes[Math.abs(kind)]}</svg>`;
const make = (tag, className = '', content = '') => Object.assign(document.createElement(tag), { className, textContent: content });
const draws = { stalemate: 'No moves left', material: 'Too few pieces left', fifty: '50 quiet moves', repetition: 'Same position three times' };

// What Glint says when something happens. The rest of the time it only tells its move.
const lines = {
  start: ['Good luck!', 'You go first', 'Let’s play!'],
  hurt: ['Ouch, my {piece}!', 'Not my {piece}!', 'I liked that {piece}'],
  checked: ['Hey, that’s my king!', 'Yikes, my king!', 'Oh, sneaky!'],
  took: ['Thanks for the {piece}!', 'Your {piece} is mine!', 'Yum, a {piece}!'],
  checks: ['Watch your king!', 'Check! Got you?', 'Run, little king!'],
  crowned: ['Meet my new {piece}!'],
  worried: ['Hmm, I’m in trouble', 'You’re good at this', 'This looks bad for me'],
  proud: ['I like my chances', 'This is going well'],
  sure: ['I see something…', 'You won’t like this']
};
const after = { won: ['Well played!', 'I want a rematch!', 'How did you do that?'], lost: ['Good game!', 'That was fun!', 'Another one?'] };

export class Game {
  thinking = false;
  asked = 0;
  men = new Map();  // The piece on each square.
  squares = new Map();

  // onFeel tells how Glint takes it, onLook where it looks, and onSound what there is to hear.
  constructor(root, { newDialog, crownDialog, onFeel, onLook, onSound, shown }) {
    const find = name => root.querySelector(name);
    Object.assign(this, { root, newDialog, crownDialog, onFeel, onLook, onSound, shown, seat: find('.seat'), board: find('.squares'), line: find('p'), more: find('small'), undo: find('.undo') });
    for (let row = 0; row < 8; row++) for (let column = 0; column < 8; column++) {
      const at = 16 * row + column, button = make('button', (row + column) % 2 ? 'dark' : '');
      button.onclick = () => this.tap(at);
      button.at = at;
      button.append(make('i'));
      this.squares.set(at, button);
      this.board.append(button);
    }
    // Rings spread under the pieces, and a word can stand on top of them.
    this.rings = make('div', 'rings');
    this.shout = make('div', 'shout');
    this.shout.append(make('b'), make('span'));
    this.board.append(this.rings, this.shout);
    this.follow();
    this.undo.onclick = () => this.takeBack();
    this.seat.onclick = () => this.poke();
    find('.new').onclick = () => this.ask();
    newDialog.querySelector('[name=level]').append(...levels.map(({ name }, value) => Object.assign(make('option', '', name), { value })));
    newDialog.querySelector('[name=level]').onchange = () => this.tellRecord();
    newDialog.querySelector('[name=sound]').onchange = e => localStorage.setItem(soundKey, e.target.checked ? 'on' : 'off');
    newDialog.querySelector('form').onsubmit = e => {
      if (e.submitter?.value === 'cancel') return;
      const { level, side } = e.target.elements;
      this.begin(Number(level.value), Number(side.value));
    };
    crownDialog.querySelector('form').onsubmit = e => {
      const move = this.crowns?.find(m => becomes(m) === Number(e.submitter?.value));
      if (move) this.go(move);
    };
    crownDialog.onclose = () => { if (this.selected !== null) this.select(null); };
    this.load();
    this.lay();
    // Another tab may have played on.
    addEventListener('storage', e => {
      if (e.key === key) this.refresh();
    });
  }

  // The game went on in another tab or on another device.
  refresh() {
    this.stop();
    this.crowns = null;
    if (this.crownDialog.open) this.crownDialog.close();
    this.load();
    this.lay();
    this.onFeel('ready');
    this.look();
  }

  load() {
    this.selected = this.last = this.hint = this.quip = this.back = null;
    let saved;
    try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* A new game, then. */ }
    this.level = levels[saved?.level] ? saved.level : 1;
    this.side = saved?.side === -1 ? -1 : 1;
    this.game = new Chess();
    this.played = [];
    for (const each of Array.isArray(saved?.played) ? saved.played : []) {
      const move = this.game.moves.find(m => text(m) === each);
      if (!move) break;
      this.game.play(move);
      this.played.push(each);
    }
    this.finish();
  }

  // Whether the game is over, and who lost it.
  finish() {
    this.over = this.game.over;
    this.loser = this.over === 'checkmate' ? this.game.turn : 0;
  }

  // It says when Glint has yet to answer, because only this device should do that.
  save() { localStorage.setItem(key, JSON.stringify({ level: this.level, side: this.side, played: this.played, ...!this.mine && !this.over && { wait: true } })); }

  get mine() { return this.game.turn === this.side && !this.over; }
  get going() { return this.played.length > 0 && !this.over; }

  // Whether it is Glint's turn while you look at the board.
  look() { if (this.shown() && !this.mine && !this.over && !this.thinking) this.think(); }

  ask() {
    const { level, side } = this.newDialog.querySelector('form').elements;
    level.value = this.level;
    side.value = this.side;
    this.newDialog.querySelector('[name=sound]').checked = localStorage.getItem(soundKey) !== 'off';
    this.tellRecord();
    this.newDialog.showModal();
  }

  get record() {
    try { return JSON.parse(localStorage.getItem(recordKey)) ?? {}; } catch { return {}; }
  }

  // Your games on every device. One can have less than none, if you took back a game that ended on another.
  total(level) {
    let others;
    try { others = JSON.parse(localStorage.getItem(othersKey)); } catch { /* Only this device, then. */ }
    return [this.record, ...Object.values(others ?? {})].reduce((sum, record) => sum.map((count, i) => count + (record[level]?.[i] ?? 0)), [0, 0, 0]).map(count => Math.max(0, count));
  }

  // Adds the game that just ended to this device's record, or takes it out again.
  count(by) {
    const { record, level } = this, sum = record[level] ??= [0, 0, 0], kind = !this.loser ? 2 : this.loser === this.side ? 1 : 0;
    sum[kind] += by;
    localStorage.setItem(recordKey, JSON.stringify(record));
  }

  tellRecord() {
    const [won, lost, drawn] = this.total(this.newDialog.querySelector('[name=level]').value);
    this.newDialog.querySelector('.record').textContent = won + lost + drawn
      ? `You have won ${won} and lost ${lost}${drawn ? `, with ${drawn} ${drawn > 1 ? 'draws' : 'draw'}` : ''}` : 'No finished games on this level yet';
  }

  // Something Glint says, now and then in other words.
  speak(kind, piece) {
    const choices = lines[kind].filter(each => each !== this.spoken);
    this.spoken = (choices.length ? choices : lines[kind])[Math.floor(Math.random() * Math.max(1, choices.length))];
    this.quip = this.spoken.replace('{piece}', names[Math.abs(piece ?? 0)]);
  }

  // Tapping Glint gives you a hint. After the game, it looks back at where the game turned.
  poke() {
    if (this.thinking) return;
    if (this.back) return this.forward();
    if (this.over ? !this.played.length : !this.mine) return;
    if (this.hint) this.hint = null;
    this.quip = null;
    this.wonder(this.over ? 'turning' : 'hint');
  }

  begin(level, side) {
    Object.assign(this, { level, side, game: new Chess(), played: [], over: null, loser: 0, last: null, selected: null, hint: null, back: null, quip: null });
    if (side > 0) this.speak('start');
    this.stop();
    this.save();
    this.lay();
    this.onFeel('ready');
    this.look();
  }

  // Back to your last turn.
  takeBack() {
    this.stop();
    if (this.back) this.forward();
    if (this.over) this.count(-1);
    do {
      this.game.back();
      this.played.pop();
    } while (this.played.length && this.game.turn !== this.side);
    this.over = this.last = this.selected = this.hint = this.quip = null;
    this.loser = 0;
    this.save();
    this.lay();
    this.onFeel('ready');
  }

  stop() {
    this.outlook = '';
    this.asked++;
    this.thinking = false;
    clearTimeout(this.musing);
    clearTimeout(this.waiting);
    // It can't hear that you changed your mind while it thinks.
    this.worker?.terminate();
    this.worker = null;
  }

  // Tap a piece and then its square.
  tap(at) {
    if (!this.mine) return;
    const moves = this.selected === null ? [] : this.game.moves.filter(m => from(m) === this.selected && to(m) === at);
    if (moves.length) this.choose(moves);
    else this.select(this.game.board[at] * this.side > 0 && at !== this.selected ? at : null);
  }

  choose(moves) {
    if (moves.length === 1) return this.go(moves[0]);
    this.crowns = moves;
    for (const button of this.crownDialog.querySelectorAll('[data-kind]')) button.innerHTML = drawing(button.dataset.kind);
    this.crownDialog.dataset.side = this.side > 0 ? 'white' : 'black';
    this.crownDialog.returnValue = '';
    this.crownDialog.showModal();
  }

  select(at) {
    this.selected = at;
    this.mark();
    if (at !== null) this.onLook(this.squares.get(at));
  }

  // Drag a piece, or tap. Swipes that begin anywhere else still belong to the pages.
  follow() {
    const { board } = this;
    let held;
    const end = (e, dropped) => {
      if (e.pointerId !== held?.id) return;
      const { at, man, moving } = held;
      held = null;
      if (!moving) return;
      man.classList.remove('held');
      const under = dropped && document.elementFromPoint(e.clientX, e.clientY)?.closest('button')?.at;
      const moves = this.mine ? this.game.moves.filter(m => from(m) === at && to(m) === under) : [];
      if (moves.length === 1) return this.go(moves[0]);
      this.place(man, at);
      if (moves.length) this.choose(moves);
      else this.select(null);
    };
    board.addEventListener('pointerdown', e => {
      const at = e.target.closest('.mine')?.at;
      if (at === undefined || !e.isPrimary || e.button !== 0) return;
      held = { id: e.pointerId, at, man: this.men.get(at), x: e.clientX, y: e.clientY };
    });
    board.addEventListener('pointermove', e => {
      if (e.pointerId !== held?.id) return;
      if (!held.moving) {
        if (Math.hypot(e.clientX - held.x, e.clientY - held.y) < 10) return;
        held.moving = true;
        board.setPointerCapture(e.pointerId);
        this.select(held.at);
        held.man.classList.add('held');
      }
      const box = board.getBoundingClientRect(), size = box.width / 8;
      held.man.style.translate = `${e.clientX - box.x - size / 2}px ${e.clientY - box.y - size / 2}px`;
    });
    board.addEventListener('pointerup', e => end(e, true));
    board.addEventListener('pointercancel', e => end(e, false));
    // The arrow keys walk over the board while a square has the focus.
    board.addEventListener('keydown', e => {
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -16, ArrowDown: 16 }[e.key], { at } = e.target;
      if (!step || at === undefined || !e.target.matches(':focus-visible')) return;
      e.preventDefault();
      e.stopPropagation();
      const next = this.squares.get(at + step * this.side);
      if (!next) return;
      e.target.tabIndex = -1;
      next.tabIndex = 0;
      next.focus();
    });
  }

  go(m) {
    const { game } = this, mine = game.turn === this.side;
    game.play(m);
    const taken = Math.abs(game.past.at(-6)), { check } = game, big = worth[taken] > 300;
    this.played.push(text(m));
    this.selected = this.hint = this.quip = null;
    this.last = mine ? null : m;
    this.finish();
    this.save();
    if (!this.over) {
      if (mine) {
        if (big) this.speak('hurt', taken);
        else if (check) this.speak('checked');
      } else if (becomes(m)) this.speak('crowned', becomes(m));
      else if (check) this.speak('checks');
      else if (big) this.speak('took', taken);
    }
    this.move(m);
    if (!mine) this.onLook(this.squares.get(to(m)));
    if (this.over) return this.end();
    this.play(check ? 'check' : taken ? 'take' : 'move');
    if (check) this.strike();
    if (!mine) return;
    // Losing a big piece takes a moment to get over, and so does a check.
    if (big || check) this.onFeel('shocked');
    this.think(big || check ? 900 : 150);
  }

  play(name) { if (localStorage.getItem(soundKey) !== 'off') this.onSound(name); }

  end() {
    const { game, side, loser } = this, yours = loser === -side, result = !loser ? 'draw' : yours ? 'won' : 'lost';
    this.count(1);
    this.play(result);
    if (loser) this.strike(yours ? 'You won!' : 'Glint won');
    // The star strikes the king that lost, and then honours the one that won.
    this.onFeel(!loser ? 'draw' : yours ? 'lost' : 'won', ...[game.turn, -game.turn].map(each => this.squares.get(game.kings[each + 1])));
  }

  // Check hits the board where the king stands. Checkmate goes through all of it, and the king falls over.
  strike(result = '') {
    const { game, squares, men, rings, shout } = this, at = game.kings[game.turn + 1], [column, row] = this.spot(at), landing = 230;
    navigator.vibrate?.(result ? [60, 70, 60, 70, 160] : 45);
    if (this.still) return;
    for (const [square, button] of squares) {
      const [x, y] = this.spot(square), far = Math.hypot(x - column, y - row), delay = landing + 55 * far;
      if (!result && far > 2.3) continue;
      const deep = result ? .7 : .6 + .12 * far;
      button.animate([{ scale: '1' }, { scale: deep, offset: .3 }, { scale: 1.1, offset: .6 }, { scale: '1' }], { duration: 520, delay, easing: 'ease-in-out' });
      if (result && square !== at) men.get(square)?.firstChild.animate(
        [{ transform: 'none' }, { transform: 'translateY(8%) scale(1.15,.8)', offset: .2 }, { transform: 'translateY(-34%) scale(.9,1.14)', offset: .5 }, { transform: 'translateY(4%) scale(1.12,.86)', offset: .8 }, { transform: 'none' }],
        { duration: 620, delay, easing: 'ease-in-out' });
    }
    if (!result) men.get(at).firstChild.animate([0, -16, 14, -10, 7, -3, 0].map((angle, i) => ({ transform: `rotate(${angle}deg) scale(${[1, 1.25, 1.2, 1.15, 1.1, 1.05, 1][i]})` })), { duration: 720, delay: landing });
    for (let i = 0; i < (result ? 4 : 2); i++) {
      const ring = make('i');
      ring.style.cssText = `left:${12.5 * column + 6.25}%;top:${12.5 * row + 6.25}%`;
      ring.classList.toggle('gold', Boolean(result) && i % 2 > 0);
      rings.append(ring);
      // It gets thinner as it grows, like a ring in water.
      ring.animate([{ width: '0', height: '0', borderWidth: '0' }, { borderWidth: result ? '16px' : '11px', offset: .25 }, { width: result ? '230%' : '62%', height: result ? '230%' : '62%', borderWidth: '0' }],
        { duration: result ? 1300 : 750, delay: landing + (result ? 230 : 150) * i, easing: 'cubic-bezier(.2,.6,.4,1)', fill: 'backwards' }).onfinish = () => ring.remove();
    }
    // The word grows out of the king, on the side of the board where it hides the least.
    shout.classList.toggle('mate', Boolean(result));
    shout.firstChild.textContent = result ? 'Checkmate!' : 'Check!';
    shout.lastChild.textContent = result;
    const height = row < 4 ? 64 : 36, from = `translate(${12.5 * column + 6.25 - 50}cqw,${12.5 * row + 6.25 - height}cqw) scale(0)`;
    shout.style.top = `${height}%`;
    const time = result ? 2900 : 1150, easing = spring(), grown = result ? .28 : .5;
    this.shouting?.cancel();
    this.shouting = shout.animate([
      { transform: from, visibility: 'visible', easing }, { transform: 'none', offset: grown }, { transform: 'none', offset: 1 - 230 / time, easing: 'ease-in' },
      { transform: `translate(0,${100 - height}cqw) scale(0)`, visibility: 'visible' }
    ], { duration: time, delay: landing + (result ? 350 : 60) });
  }

  // A new message swells into place.
  say(message, more) {
    this.more.textContent = more;
    if (this.line.textContent === message) return;
    this.line.textContent = message;
    if (!this.still) this.line.animate([{ transform: 'scale(.7,.5)' }, { transform: 'none' }], { duration: 600, easing: spring() });
  }

  think(wait = 0) {
    this.wonder('move', wait);
  }

  // Asks the worker for Glint's move, a hint, or the move that decided the game.
  wonder(what, wait = 0) {
    const id = ++this.asked;
    clearTimeout(this.musing);
    clearTimeout(this.waiting);
    this.ready = performance.now() + wait + pause;
    this.thinking = what;
    this.mark();
    this.musing = setTimeout(() => this.onFeel('thinking'), wait);
    if (!this.worker) {
      this.worker = new Worker(new URL('./thinker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => {
        if (data.id !== this.asked) return;
        this.waiting = setTimeout(() => this.answer(data), Math.max(0, this.ready - performance.now()));
      };
      this.worker.onerror = () => {
        this.stop();
        this.say('Glint lost its thread', 'Take back your move');
      };
    }
    // A hint comes from a better player than most of its levels.
    this.worker.postMessage({ id, what, played: this.played, level: what === 'hint' ? Math.max(3, this.level) : this.level, loser: this.loser });
  }

  answer({ what, move, score, found }) {
    this.thinking = false;
    if (what === 'turning') {
      this.onFeel('ready');
      return this.rewind(found);
    }
    const m = this.game.moves.find(each => text(each) === move);
    if (what === 'hint') {
      this.hint = { m, since: performance.now() };
      this.onFeel('ready');
      this.select(from(m));
      return this.onLook(this.squares.get(to(m)));
    }
    const took = this.game.board[to(m)];
    this.go(m);
    if (this.over) return;
    // It tells once when the game tips over, unless there was something else to say.
    const outlook = score > won - 200 ? 'sure' : score < -250 ? 'worried' : score > 350 ? 'proud' : '';
    if (outlook !== this.outlook && outlook && !this.quip) {
      this.speak(outlook);
      this.mark();
    }
    this.outlook = outlook;
    this.onFeel(outlook === 'worried' ? 'worried' : took || this.game.check || outlook === 'sure' ? 'pleased' : 'ready');
  }

  // Shows the board as it was when the game turned.
  rewind(found) {
    if (!found) {
      this.back = { };
      return this.mark();
    }
    const game = new Chess(), find = each => game.moves.find(m => text(m) === each);
    for (const each of this.played.slice(0, found.index)) game.play(find(each));
    const better = find(found.better), played = find(this.played[found.index]), name = m => `${names[Math.abs(game.board[from(m)])]} to ${nameOf(to(m))}`;
    this.back = { game: this.game, last: this.last, told: `${game.turn === this.side ? 'You' : 'Glint'}: ${name(played)}`, better: `Better: ${name(better)}` };
    game.play(played);
    Object.assign(this, { game, last: played });
    this.lay();
    this.onLook(this.squares.get(to(played)));
  }

  // Back to how the game ended.
  forward() {
    const { game = this.game, last = this.last } = this.back;
    Object.assign(this, { game, last, back: null });
    this.lay();
  }

  // Where a square is, seen from your side.
  spot(at) {
    const row = at >> 4, column = at & 7;
    return this.side > 0 ? [column, row] : [7 - column, 7 - row];
  }

  place(man, at) {
    const [column, row] = this.spot(at);
    man.style.translate = `${100 * column}% ${100 * row}%`;
  }

  // The piece slides, and what it takes gives way.
  move(m) {
    const man = this.men.get(from(m)), kind = this.game.board[to(m)], taken = this.men.get(to(m));
    if (taken) this.remove(taken, to(m), 130);
    this.men.delete(from(m));
    this.men.set(to(m), man);
    if (man.kind !== kind) this.shape(man, kind);
    this.lay();
    if (!this.still) man.animate([{ scale: '1' }, { scale: '.86 1.12', offset: .25 }, { scale: '1.16 .84', offset: .5 }, { scale: '.96 1.05', offset: .75 }, { scale: '1' }], 480);
  }

  get still() { return document.body.classList.contains('still'); }

  shape(man, kind) {
    man.kind = kind;
    man.className = `man ${kind > 0 ? 'white' : 'black'}`;
    man.innerHTML = drawing(kind);
  }

  remove(man, at, delay = 0) {
    if (this.men.get(at) === man) this.men.delete(at);
    if (this.still) return man.remove();
    man.animate([{ scale: '1' }, { scale: '1.25 .7', offset: .35 }, { scale: '0' }], { duration: 260, delay, easing: 'ease-in', fill: 'forwards' }).onfinish = () => man.remove();
  }

  // Brings every piece to where it belongs. One that is out of place goes to the nearest square that misses one like it.
  lay() {
    const { men, game } = this, missing = [];
    for (const at of this.squares.keys()) if (game.board[at] && men.get(at)?.kind !== game.board[at]) missing.push(at);
    const astray = [...men].filter(([at, man]) => man.kind !== game.board[at]);
    for (const [at] of astray) men.delete(at);
    const far = (a, b) => Math.hypot((a >> 4) - (b >> 4), (a & 7) - (b & 7));
    for (const at of missing) {
      const [near] = astray.filter(([, man]) => man.kind === game.board[at]).sort(([a], [b]) => far(a, at) - far(b, at));
      if (near) {
        astray.splice(astray.indexOf(near), 1);
        men.set(at, near[1]);
        continue;
      }
      const man = make('div');
      this.shape(man, game.board[at]);
      this.board.append(man);
      men.set(at, man);
      if (!this.still) man.animate([{ scale: '0' }, { scale: '1.15', offset: .6 }, { scale: '1' }], { duration: 420, delay: 12 * (at & 7) + 20 * (at >> 4), fill: 'backwards' });
    }
    for (const [at, man] of astray) this.remove(man, at);
    for (const [at, man] of men) this.place(man, at);
    this.mark();
  }

  // Shows where the chosen piece can go, the last move, and a king in danger.
  mark() {
    const { game, selected, last, side, over } = this, yours = this.loser === -side, mine = this.mine, check = game.check;
    const moves = mine ? game.moves : [], targets = new Set(moves.filter(m => from(m) === selected).map(to)), movable = new Set(moves.map(from));
    for (const [at, button] of this.squares) {
      const piece = game.board[at], [column, row] = this.spot(at), { classList } = button;
      button.style.gridArea = `${row + 1}/${column + 1}`;
      classList.toggle('mine', movable.has(at));
      classList.toggle('chosen', at === selected);
      classList.toggle('target', targets.has(at));
      classList.toggle('prey', targets.has(at) && Boolean(piece));
      classList.toggle('left', Boolean(last) && at === from(last));
      classList.toggle('advised', at === (this.hint && to(this.hint.m)));
      classList.toggle('danger', check && at === game.kings[game.turn + 1]);
      button.firstChild.textContent = row === 7 ? nameOf(at)[0] : '';
      button.dataset.rank = column === 0 ? nameOf(at)[1] : '';
      button.setAttribute('aria-label', nameOf(at) + (piece ? `, ${piece > 0 ? 'white' : 'black'} ${names[Math.abs(piece)]}` : '') + (targets.has(at) ? ', can move here' : ''));
      button.setAttribute('aria-pressed', String(at === selected));
      button.tabIndex = -1;
    }
    const focus = [...this.squares.values()].find(button => button === document.activeElement) ?? this.squares.get(selected ?? 100);
    focus.tabIndex = 0;
    for (const [at, man] of this.men) {
      man.classList.toggle('up', at === selected);
      man.classList.toggle('fallen', Boolean(this.loser) && !this.back?.game && at === game.kings[game.turn + 1]);
    }
    this.root.classList.toggle('over', Boolean(over));
    this.undo.disabled = this.played.length < (side > 0 ? 1 : 2);
    const lead = [...game.board].reduce((sum, piece) => sum + Math.sign(piece) * side * [0, 1, 3, 3, 5, 9, 0][Math.abs(piece)], 0);
    const { thinking, hint, quip, back } = this, name = m => `${names[Math.abs(game.board[to(m)])]} to ${nameOf(to(m))}`, big = each => each[0].toUpperCase() + each.slice(1);
    const standing = levels[this.level].name + (lead ? ` · ${lead > 0 ? 'You lead' : 'Glint leads'} by ${Math.abs(lead)}` : '');
    this.seat.setAttribute('aria-label', over ? back ? 'Back to the end of the game' : 'See where the game turned' : 'Ask Glint for a hint');
    if (thinking === 'turning') this.say('Glint is thinking back…', standing);
    else if (back) this.say(back.game ? back.told : 'Nobody slipped', back.better ?? 'It was even until the end');
    else if (over) this.say(over !== 'checkmate' ? 'It’s a draw' : yours ? 'Checkmate. You won!' : 'Checkmate. Glint won', draws[over] ? `${draws[over]} · Tap Glint to look back` : `${after[yours ? 'won' : 'lost'][this.played.length % 3]} Tap me to look back`);
    else if (hint) this.say(`Try ${names[Math.abs(game.board[from(hint.m)])]} to ${nameOf(to(hint.m))}`, standing);
    else if (thinking || !mine) this.say(quip ?? 'Glint is thinking…', standing);
    else if (last) this.say(quip ?? (check ? 'You are in check' : `Glint: ${name(last)}`), quip ? `${check ? 'Check · ' : ''}${big(name(last))}` : standing);
    else this.say(quip ?? (check ? 'You are in check' : 'Your turn'), standing);
  }

  // Where the star sits: at the corner of the square that Glint moved to.
  get star() {
    const { hint, last } = this;
    if (this.thinking || !hint && !last) return null;
    // For a hint, it hops between the piece and where to put it.
    const at = !hint ? to(last) : Math.floor((performance.now() - hint.since) / 1100) % 2 ? to(hint.m) : from(hint.m), box = this.squares.get(at).getBoundingClientRect();
    if (hint) return { x: box.x + box.width / 2, y: box.y + box.height / 2, size: .3 * box.width };
    return { x: box.right - .14 * box.width, y: box.y + .14 * box.height, size: Math.max(6, .19 * box.width) };
  }

  // What Glint can tell about the game in a conversation.
  tell() {
    const { over, side } = this;
    return {
      level: levels[this.level].name, person_plays: side > 0 ? 'white' : 'black', moves_so_far: this.played.join(' ') || 'none',
      ...over ? { result: over !== 'checkmate' ? `draw, ${draws[over].toLowerCase()}` : this.loser === side ? 'you won' : 'the person won' } : { turn: this.mine ? 'the person' : 'you' }
    };
  }
}
