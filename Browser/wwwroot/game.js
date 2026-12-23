import { Chess, becomes, from, levels, nameOf, text, to, won, worth } from './chess.js';

// The chess page: you against Glint, on a board where the pieces are drops of liquid.
const key = 'glint-chess', pause = 650;  // Even an easy move takes Glint a moment.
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
const draws = { stalemate: 'no moves left', material: 'too few pieces left', fifty: '50 quiet moves', repetition: 'the same position three times' };

export class Game {
  thinking = false;
  asked = 0;
  men = new Map();  // The piece on each square.
  squares = new Map();

  // onFeel tells how Glint takes it, and onLook where it looks.
  constructor(root, { newDialog, crownDialog, onFeel, onLook, shown }) {
    const find = name => root.querySelector(name);
    Object.assign(this, { root, newDialog, crownDialog, onFeel, onLook, shown, seat: find('.seat'), board: find('.squares'), line: find('p'), more: find('small'), undo: find('.undo') });
    for (let row = 0; row < 8; row++) for (let column = 0; column < 8; column++) {
      const at = 16 * row + column, button = make('button', (row + column) % 2 ? 'dark' : '');
      button.onclick = () => this.tap(at);
      button.at = at;
      button.append(make('i'));
      this.squares.set(at, button);
      this.board.append(button);
    }
    this.follow();
    this.undo.onclick = () => this.takeBack();
    find('.new').onclick = () => this.ask();
    newDialog.querySelector('[name=level]').append(...levels.map(({ name }, value) => Object.assign(make('option', '', name), { value })));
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
      if (e.key !== key) return;
      this.stop();
      this.load();
      this.lay();
      this.look();
    });
  }

  load() {
    this.selected = this.last = null;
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
    this.over = this.game.over;
  }

  save() { localStorage.setItem(key, JSON.stringify({ level: this.level, side: this.side, played: this.played })); }

  get mine() { return this.game.turn === this.side && !this.over; }
  get going() { return this.played.length > 0 && !this.over; }

  // Whether it is Glint's turn while you look at the board.
  look() { if (this.shown() && !this.mine && !this.over && !this.thinking) this.think(); }

  ask() {
    const { level, side } = this.newDialog.querySelector('form').elements;
    level.value = this.level;
    side.value = this.side;
    this.newDialog.showModal();
  }

  begin(level, side) {
    Object.assign(this, { level, side, game: new Chess(), played: [], over: null, last: null, selected: null });
    this.stop();
    this.save();
    this.lay();
    this.onFeel('ready');
    this.look();
  }

  // Back to your last turn.
  takeBack() {
    this.stop();
    do {
      this.game.back();
      this.played.pop();
    } while (this.played.length && this.game.turn !== this.side);
    this.over = this.last = this.selected = null;
    this.save();
    this.lay();
    this.onFeel('ready');
  }

  stop() {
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
    const { game } = this, mine = game.turn === this.side, taken = Math.abs(game.board[to(m)]);
    game.play(m);
    this.played.push(text(m));
    this.selected = null;
    this.last = mine ? null : m;
    this.over = game.over;
    this.save();
    this.move(m);
    if (!mine) this.onLook(this.squares.get(to(m)));
    if (this.over) return this.end();
    if (!mine) return;
    // Losing a big piece takes a moment to get over.
    if (worth[taken] > 300) this.onFeel('shocked');
    this.think(worth[taken] > 300 ? 900 : 150);
  }

  end() {
    const mate = this.over === 'checkmate', yours = mate && this.game.turn !== this.side;
    this.onFeel(!mate ? 'draw' : yours ? 'lost' : 'won', this.squares.get(this.game.kings[(yours ? this.side : -this.side) + 1]));
  }

  think(wait = 0) {
    const id = ++this.asked;
    this.ready = performance.now() + wait + pause;
    this.thinking = true;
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
        this.line.textContent = 'Glint lost its train of thought. Take back your move.';
      };
    }
    this.worker.postMessage({ id, played: this.played, level: this.level });
  }

  answer({ move, score }) {
    this.thinking = false;
    const m = this.game.moves.find(each => text(each) === move), took = this.game.board[to(m)];
    this.go(m);
    if (!this.over) this.onFeel(score < -250 ? 'worried' : took || this.game.check || score > won - 200 ? 'pleased' : 'ready');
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
    const { game, selected, last, side } = this, mine = this.mine, check = game.check;
    const moves = mine ? game.moves : [], targets = new Set(moves.filter(m => from(m) === selected).map(to)), movable = new Set(moves.map(from));
    for (const [at, button] of this.squares) {
      const piece = game.board[at], [column, row] = this.spot(at), { classList } = button;
      button.style.gridArea = `${row + 1}/${column + 1}`;
      classList.toggle('mine', movable.has(at));
      classList.toggle('chosen', at === selected);
      classList.toggle('target', targets.has(at));
      classList.toggle('prey', targets.has(at) && Boolean(piece));
      classList.toggle('left', Boolean(last) && at === from(last));
      classList.toggle('danger', check && at === game.kings[game.turn + 1]);
      button.firstChild.textContent = row === 7 ? nameOf(at)[0] : '';
      button.dataset.rank = column === 0 ? nameOf(at)[1] : '';
      button.setAttribute('aria-label', nameOf(at) + (piece ? `, ${piece > 0 ? 'white' : 'black'} ${names[Math.abs(piece)]}` : '') + (targets.has(at) ? ', can move here' : ''));
      button.setAttribute('aria-pressed', String(at === selected));
      button.tabIndex = -1;
    }
    const focus = [...this.squares.values()].find(button => button === document.activeElement) ?? this.squares.get(selected ?? 100);
    focus.tabIndex = 0;
    for (const [at, man] of this.men) man.classList.toggle('up', at === selected);
    const { over } = this, yours = game.turn !== side;
    this.root.classList.toggle('over', Boolean(over));
    this.undo.disabled = this.played.length < (side > 0 ? 1 : 2);
    this.line.textContent = over === 'checkmate' ? yours ? 'Checkmate. You won!' : 'Checkmate. Glint won' : over ? `Draw: ${draws[over]}`
      : this.thinking || !mine ? 'Glint is thinking…' : check ? 'You are in check' : last ? `Glint: ${names[Math.abs(game.board[to(last)])]} to ${nameOf(to(last))}` : 'Your turn';
    const lead = [...game.board].reduce((sum, piece) => sum + Math.sign(piece) * side * [0, 1, 3, 3, 5, 9, 0][Math.abs(piece)], 0);
    this.more.textContent = levels[this.level].name + (lead ? ` · ${lead > 0 ? 'You lead' : 'Glint leads'} by ${Math.abs(lead)}` : '');
  }

  // Where the star sits: at the corner of the square that Glint moved to.
  get star() {
    if (!this.last || this.thinking) return null;
    const box = this.squares.get(to(this.last)).getBoundingClientRect();
    return { x: box.right - .14 * box.width, y: box.y + .14 * box.height, size: Math.max(6, .19 * box.width) };
  }

  // What Glint can tell about the game in a conversation.
  tell() {
    const { over, side } = this;
    return {
      level: levels[this.level].name, person_plays: side > 0 ? 'white' : 'black', moves_so_far: this.played.join(' ') || 'none',
      ...over ? { result: over !== 'checkmate' ? `draw, ${draws[over]}` : this.game.turn === side ? 'you won' : 'the person won' } : { turn: this.mine ? 'the person' : 'you' }
    };
  }
}
