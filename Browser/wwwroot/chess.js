// The rules of chess, and Glint's way of playing it. Nothing here touches the page, so it also
// runs in a worker (thinker.js) and in the tests.
//
// The board is 16 wide, and only the left half is real. A square outside it has a bit of 0x88 set.
// White's pieces are positive and black's are negative. a8 is 0 and h1 is 119.
export const pawn = 1, knight = 2, bishop = 3, rook = 4, queen = 5, king = 6;
const letters = ' pnbrqk';
const steps = {
  [knight]: [-33, -31, -18, -14, 14, 18, 31, 33], [bishop]: [-17, -15, 15, 17], [rook]: [-16, -1, 1, 16],
  [queen]: [-17, -16, -15, -1, 1, 15, 16, 17], [king]: [-17, -16, -15, -1, 1, 15, 16, 17]
};
const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const nameOf = square => 'abcdefgh'[square & 7] + (8 - (square >> 4));
export const squareOf = name => 'abcdefgh'.indexOf(name[0]) + 16 * (8 - name[1]);

// Which castling rights are left after something moves from or to a square.
const keeps = new Uint8Array(128).fill(15);
for (const [name, kept] of [['e1', 12], ['h1', 14], ['a1', 13], ['e8', 3], ['h8', 11], ['a8', 7]]) keeps[squareOf(name)] = kept;

// Random numbers give every position a key of two halves, so Glint recognises it.
let seed = 20261223;
const random = () => {
  seed = seed + 0x6d2b79f5 | 0;
  let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return t ^ t >>> 14;
};
const keys = Int32Array.from({ length: 2 * (13 * 128 + 16 + 128 + 1) }, random);
const castleKey = 13 * 128, passingKey = castleKey + 16, turnKey = passingKey + 128;

// What a piece is worth, and how much better or worse each square makes it. Seen from white's side,
// from Tomasz Michniewski's Simplified Evaluation Function.
export const worth = [0, 100, 320, 330, 500, 900, 0];
const tables = [null,
  [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
  // The king again, for when few pieces are left.
  [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50]
];
const phases = [0, 0, 1, 1, 2, 4, 0];
const passed = [0, 5, 10, 20, 35, 60, 100, 0];  // By how many rows a free pawn has walked.

// A move is one number: from, to, what the pawn becomes, and whether it is special.
const passing = 1, double = 2, castling = 3;
const move = (from, to, becomes = 0, kind = 0) => from | to << 7 | becomes << 14 | kind << 17;
export const from = m => m & 127, to = m => m >> 7 & 127, becomes = m => m >> 14 & 7;
export const text = m => nameOf(from(m)) + nameOf(to(m)) + (becomes(m) ? letters[becomes(m)] : '');

export class Chess {
  constructor(fen = start) {
    const [rows, turn, rights, passing, quiet = 0] = fen.split(' ');
    this.board = new Int8Array(128);
    let square = 0;
    for (const letter of rows) {
      if (letter === '/') square += 8;
      else if (letter > '0' && letter < '9') square += Number(letter);
      else {
        const kind = letters.indexOf(letter.toLowerCase());
        this.board[square++] = letter < 'a' ? kind : -kind;
      }
    }
    this.turn = turn === 'b' ? -1 : 1;
    this.rights = [...'KQkq'].reduce((sum, letter, bit) => sum | rights.includes(letter) << bit, 0);
    this.passing = passing && passing !== '-' ? squareOf(passing) : 0;
    this.quiet = Number(quiet);  // Moves by either side since a pawn moved or something was taken.
    this.kings = [this.board.indexOf(-king), 0, this.board.indexOf(king)];
    this.low = this.high = 0;
    this.board.forEach((piece, at) => { if (piece) this.mix((piece + 6) * 128 + at); });
    this.mix(castleKey + this.rights);
    if (this.passing) this.mix(passingKey + this.passing);
    if (this.turn < 0) this.mix(turnKey);
    this.past = [];
  }

  mix(key) {
    this.low ^= keys[2 * key];
    this.high ^= keys[2 * key + 1];
  }

  attacked(square, by) {
    const { board } = this;
    if (board[square + by * 15] === by * pawn && !(square + by * 15 & 0x88) || board[square + by * 17] === by * pawn && !(square + by * 17 & 0x88)) return true;
    for (const step of steps[knight]) if (!(square + step & 0x88) && board[square + step] === by * knight) return true;
    for (let i = 0; i < 8; i++) {
      const step = steps[queen][i], slides = step & 1 && step !== 1 && step !== -1 ? bishop : rook;
      for (let at = square + step, near = true; !(at & 0x88); at += step, near = false) {
        const piece = board[at] * by;
        if (!piece) continue;
        if (piece === queen || piece === slides || near && piece === king) return true;
        break;
      }
    }
    return false;
  }

  get check() { return this.attacked(this.kings[this.turn + 1], -this.turn); }

  // Every move the pieces can make, also those that leave the king in danger.
  loose(captures = false) {
    const { board, turn } = this, moves = [];
    for (let at = 0; at < 120; at++) {
      if (at & 0x88) { at += 7; continue; }
      const piece = board[at] * turn;
      if (piece <= 0) continue;
      if (piece === pawn) {
        const ahead = at - 16 * turn, last = (ahead >> 4) === (turn > 0 ? 0 : 7);
        const go = (target, kind) => {
          if (last) for (let what = queen; what >= knight; what--) moves.push(move(at, target, what));
          else moves.push(move(at, target, 0, kind));
        };
        if (!board[ahead] && (!captures || last)) {
          go(ahead);
          if ((at >> 4) === (turn > 0 ? 6 : 1) && !board[ahead - 16 * turn]) moves.push(move(at, ahead - 16 * turn, 0, double));
        }
        for (const target of [ahead - 1, ahead + 1]) {
          if (target & 0x88) continue;
          if (board[target] * turn < 0) go(target);
          else if (target === this.passing && target) go(target, passing);
        }
        continue;
      }
      for (const step of steps[piece]) {
        for (let target = at + step; !(target & 0x88); target += step) {
          const there = board[target] * turn;
          if (there > 0) break;
          if (there < 0 || !captures) moves.push(move(at, target));
          if (there < 0 || piece === knight || piece === king) break;
        }
      }
      if (piece === king && !captures) {
        const [short, long] = turn > 0 ? [1, 2] : [4, 8];
        const free = (...squares) => squares.every(square => !board[square]), safe = (...squares) => squares.every(square => !this.attacked(square, -turn));
        if (this.rights & short && free(at + 1, at + 2) && safe(at, at + 1)) moves.push(move(at, at + 2, 0, castling));
        if (this.rights & long && free(at - 1, at - 2, at - 3) && safe(at, at - 1)) moves.push(move(at, at - 2, 0, castling));
      }
    }
    return moves;
  }

  // Returns false, and changes nothing, if the move leaves the king in danger.
  play(m) {
    const { board, turn } = this, a = from(m), b = to(m), kind = m >> 17, piece = board[a];
    const taken = kind === passing ? b + 16 * turn : b;
    this.past.push(m, taken, board[taken], this.rights, this.passing, this.quiet, this.low, this.high);
    this.quiet = piece === turn * pawn || board[taken] ? 0 : this.quiet + 1;
    if (board[taken]) {
      this.mix((board[taken] + 6) * 128 + taken);
      board[taken] = 0;
    }
    this.mix((piece + 6) * 128 + a);
    board[a] = 0;
    board[b] = becomes(m) ? turn * becomes(m) : piece;
    this.mix((board[b] + 6) * 128 + b);
    if (piece === turn * king) this.kings[turn + 1] = b;
    if (kind === castling) {
      const [corner, beside] = b > a ? [b + 1, b - 1] : [b - 2, b + 1];
      this.mix((board[corner] + 6) * 128 + corner);
      this.mix((board[corner] + 6) * 128 + beside);
      board[beside] = board[corner];
      board[corner] = 0;
    }
    this.mix(castleKey + this.rights);
    this.rights &= keeps[a] & keeps[b];
    this.mix(castleKey + this.rights);
    if (this.passing) this.mix(passingKey + this.passing);
    // It only counts when a pawn stands ready, or the same position would look like two.
    const between = (a + b) / 2;
    this.passing = kind === double && [b - 1, b + 1].some(beside => !(beside & 0x88) && board[beside] === -turn * pawn) ? between : 0;
    if (this.passing) this.mix(passingKey + this.passing);
    this.mix(turnKey);
    this.turn = -turn;
    if (!this.attacked(this.kings[turn + 1], -turn)) return true;
    this.back();
    return false;
  }

  back() {
    const { board, past } = this;
    this.high = past.pop();
    this.low = past.pop();
    this.quiet = past.pop();
    this.passing = past.pop();
    this.rights = past.pop();
    const lost = past.pop(), taken = past.pop(), m = past.pop(), a = from(m), b = to(m);
    const turn = this.turn = -this.turn;
    board[a] = becomes(m) ? turn * pawn : board[b];
    board[b] = 0;
    board[taken] = lost;
    if (board[a] === turn * king) this.kings[turn + 1] = a;
    if (m >> 17 === castling) {
      const [corner, beside] = b > a ? [b + 1, b - 1] : [b - 2, b + 1];
      board[corner] = board[beside];
      board[beside] = 0;
    }
  }

  get moves() {
    return this.loose().filter(m => this.play(m) && (this.back(), true));
  }

  // How many times this position has been on the board before, since the last move that can't be undone.
  seen() {
    const { past } = this, oldest = Math.max(0, past.length - 8 * this.quiet);
    let count = 0;
    for (let i = past.length - 16; i >= oldest; i -= 16) if (past[i + 6] === this.low && past[i + 7] === this.high) count++;
    return count;
  }

  // Too few pieces left for anyone to win.
  get bare() {
    let light = 0, colours = 0;
    for (let at = 0; at < 120; at++) {
      if (at & 0x88) continue;
      const piece = Math.abs(this.board[at]);
      if (piece === pawn || piece === rook || piece === queen) return false;
      if (piece === knight) { light++; colours = 3; }
      if (piece === bishop) { light++; colours |= 1 << (at + (at >> 4) & 1); }
    }
    return light < 2 || colours < 3;
  }

  // Why the game is over, or nothing.
  get over() {
    if (!this.moves.length) return this.check ? 'checkmate' : 'stalemate';
    return this.bare ? 'material' : this.quiet >= 100 ? 'fifty' : this.seen() >= 2 ? 'repetition' : null;
  }
}

// How good the position looks for the side to move, in hundredths of a pawn.
const blackFirst = new Int8Array(10), whiteLast = new Int8Array(10);  // The rows of the pawns furthest back, column by column.
export function judge(game) {
  const { board } = game;
  let score = 0, phase = 0, whiteBishops = 0, blackBishops = 0, material = 0;
  blackFirst.fill(8);
  whiteLast.fill(-1);
  for (let at = 8; at < 112; at++) {
    if (board[at] === pawn) whiteLast[1 + (at & 7)] = at >> 4;
    else if (board[at] === -pawn) blackFirst[1 + (at & 7)] = Math.min(blackFirst[1 + (at & 7)], at >> 4);
  }
  for (let at = 0; at < 120; at++) {
    if (at & 0x88) { at += 7; continue; }
    const piece = board[at], kind = piece < 0 ? -piece : piece;
    if (!kind || kind === king) continue;
    const row = at >> 4, column = at & 7;
    phase += phases[kind];
    if (piece > 0) {
      material += worth[kind];
      score += worth[kind] + tables[kind][8 * row + column];
      if (kind === bishop) whiteBishops++;
      if (kind === pawn && Math.min(blackFirst[column], blackFirst[column + 1], blackFirst[column + 2]) >= row) score += passed[6 - row];
    } else {
      material -= worth[kind];
      score -= worth[kind] + tables[kind][8 * (7 - row) + column];
      if (kind === bishop) blackBishops++;
      if (kind === pawn && Math.max(whiteLast[column], whiteLast[column + 1], whiteLast[column + 2]) <= row) score -= passed[row - 1];
    }
  }
  if (whiteBishops > 1) score += 30;
  if (blackBishops > 1) score -= 30;
  const black = game.kings[0], white = game.kings[2], middle = Math.min(24, phase) / 24;
  const w = 8 * (white >> 4) + (white & 7), b = 8 * (7 - (black >> 4)) + (black & 7);
  score += middle * (tables[6][w] - tables[6][b]) + (1 - middle) * (tables[7][w] - tables[7][b]);
  // Far ahead near the end, drive the lonely king to the edge and come closer.
  if (middle < .4 && Math.abs(material) > 300) {
    const loser = material > 0 ? black : white, row = loser >> 4, column = loser & 7;
    const edge = Math.max(3 - row, row - 4) + Math.max(3 - column, column - 4);
    const apart = Math.abs((white >> 4) - (black >> 4)) + Math.abs((white & 7) - (black & 7));
    score += Math.sign(material) * (10 * edge + 4 * (14 - apart));
  }
  return Math.round(score * game.turn);
}

export const won = 30000;  // The score for a checkmate, less the number of moves until then.
const late = Symbol('out of time');
const size = 1 << 18;

// Looks ahead, one move deeper at a time, until it is deep enough or the time is up.
class Search {
  low = new Int32Array(size); high = new Int32Array(size); best = new Int32Array(size);
  scores = new Int16Array(size); depths = new Int8Array(size); bounds = new Int8Array(size);

  begin(game, time) {
    this.game = game;
    this.until = performance.now() + time;
    this.nodes = 0;
    this.killers = new Int32Array(256);
    this.history = new Int32Array(1 << 14);
  }

  // The most promising first: that is what makes the search fast.
  order(moves, first, ply) {
    const { board } = this.game, { history, killers } = this;
    const value = m => {
      if (m === first) return 1e9;
      const taken = Math.abs(board[to(m)]) || (m >> 17 === passing ? pawn : 0);
      if (taken || becomes(m)) return 1e7 + 100 * worth[taken] + 100 * worth[becomes(m)] - Math.abs(board[from(m)]);
      return m === killers[2 * ply] ? 9e6 : m === killers[2 * ply + 1] ? 8e6 : history[m & 0x3fff];
    };
    const ranked = moves.map(m => ({ m, value: value(m) }));
    return ranked.sort((a, b) => b.value - a.value).map(({ m }) => m);
  }

  // Only trades, until it is calm. Otherwise it would stop thinking in the middle of one.
  calm(low, high, ply) {
    if (!(++this.nodes & 1023) && performance.now() > this.until) throw late;
    const { game } = this, still = judge(game);
    if (still >= high || ply > 60) return still;
    low = Math.max(low, still);
    for (const m of this.order(game.loose(true), 0, ply)) {
      if (!becomes(m) && still + worth[Math.abs(game.board[to(m)]) || pawn] + 200 < low) continue;
      if (!game.play(m)) continue;
      const score = -this.calm(-high, -low, ply + 1);
      game.back();
      if (score >= high) return score;
      low = Math.max(low, score);
    }
    return low;
  }

  look(depth, low, high, ply, skip = true) {
    const { game } = this, { check } = game;
    if (check) depth++;
    if (depth <= 0 || ply > 60) return this.calm(low, high, ply);
    if (!(++this.nodes & 1023) && performance.now() > this.until) throw late;
    if (game.quiet >= 100 || game.seen() || game.bare) return 0;
    const slot = game.low & size - 1, known = this.depths[slot] && this.low[slot] === game.low && this.high[slot] === game.high;
    if (known && this.depths[slot] >= depth) {
      const bound = this.bounds[slot], stored = this.scores[slot];
      // A mate is counted from here, not from where the search began.
      const score = stored > won - 200 ? stored - ply : stored < 200 - won ? stored + ply : stored;
      if (!bound || (bound > 0 ? score >= high : score <= low)) return score;
    }
    // If even passing is too good, the other side won't let it come to this.
    if (skip && !check && depth > 2 && high < won - 200 && judge(game) >= high && this.pieces()) {
      const { passing } = game;
      if (passing) game.mix(passingKey + passing);
      game.mix(turnKey);
      game.passing = 0;
      game.turn = -game.turn;
      let score;
      try { score = -this.look(depth - 3, -high, 1 - high, ply + 1, false); }
      finally {
        game.turn = -game.turn;
        game.passing = passing;
        game.mix(turnKey);
        if (passing) game.mix(passingKey + passing);
      }
      if (score >= high) return high;
    }
    const before = low;
    let best = -won, chosen = 0, tried = 0;
    for (const m of this.order(game.loose(), known ? this.best[slot] : 0, ply)) {
      const quiet = !game.board[to(m)] && !becomes(m);
      if (!game.play(m)) continue;
      tried++;
      let score;
      if (tried === 1) score = -this.look(depth - 1, -high, -low, ply + 1);
      else {
        // The rest only has to be shown to be worse. Late ones get a shorter look.
        const less = quiet && tried > 4 && depth > 2 && !check ? 1 + (tried > 12) : 0;
        score = -this.look(depth - 1 - less, -low - 1, -low, ply + 1);
        if (score > low && less) score = -this.look(depth - 1, -low - 1, -low, ply + 1);
        if (score > low && score < high) score = -this.look(depth - 1, -high, -low, ply + 1);
      }
      game.back();
      if (score > best) {
        best = score;
        chosen = m;
      }
      low = Math.max(low, score);
      if (low >= high) {
        if (quiet) {
          if (this.killers[2 * ply] !== m) {
            this.killers[2 * ply + 1] = this.killers[2 * ply];
            this.killers[2 * ply] = m;
          }
          this.history[m & 0x3fff] += depth * depth;
        }
        break;
      }
    }
    if (!tried) return check ? ply - won : 0;
    this.low[slot] = game.low;
    this.high[slot] = game.high;
    this.best[slot] = chosen;
    this.scores[slot] = best > won - 200 ? best + ply : best < 200 - won ? best - ply : best;
    this.depths[slot] = Math.min(depth, 100);
    this.bounds[slot] = best >= high ? 1 : best <= before ? -1 : 0;
    return best;
  }

  // Passing only works while there is something else to move than pawns.
  pieces() {
    const { board, turn } = this.game;
    for (let at = 0; at < 120; at++) if (!(at & 0x88) && board[at] * turn > pawn && board[at] * turn < king) return true;
    return false;
  }
}

// From a child's first opponent to all it has. The slip is how far a chosen move may be from the best one.
export const levels = [
  { name: 'Beginner', depth: 1, slip: 260 }, { name: 'Easy', depth: 2, slip: 120 }, { name: 'Medium', depth: 3, slip: 45 },
  { name: 'Hard', depth: 5, slip: 0, time: 700 }, { name: 'Hardest', depth: 40, slip: 0, time: 1800 }
];

// Glint's first moves, so that its games don't all begin the same way.
const openings = ['e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6', 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3',
  'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6', 'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6', 'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6',
  'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4', 'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7', 'd2d4 d7d5 g1f3 g8f6 c1f4', 'c2c4 e7e5 b1c3 g8f6', 'g1f3 d7d5 g2g3 g8f6 f1g2'];

const mind = new Search();

// Picks a move, on one of the levels or with limits of its own. The score is how good Glint thinks its own position is after it.
export function choose(game, level, random = Math.random, played = null) {
  const { depth, slip, time = 4000 } = levels[level] ?? level, moves = game.moves;
  if (played) {
    const line = played.join(' '), next = openings.filter(each => each.startsWith(line) && each.length > line.length)
      .map(each => each.slice(line.length).trim().split(' ')[0]);
    const known = moves.find(m => text(m) === next[Math.floor(random() * next.length)]);
    if (known) return { move: known, score: 0 };
  }
  mind.begin(game, time);
  let ranked = moves.map(m => ({ m, score: 0 })), found = { move: moves[0], score: 0 };
  const plies = game.past.length;
  try {
    for (let deep = 1; deep <= depth; deep++) {
      let low = -won;
      for (const each of ranked) {
        game.play(each.m);
        // To slip on purpose, it must know how good every move is.
        each.score = game.seen() > 1 ? 0 : -mind.look(deep - 1, -won, slip ? won : -low, 1);
        game.back();
        if (each.score > low) {
          low = each.score;
          found = { move: each.m, score: low };
        } else if (!slip) each.score = -won;
      }
      ranked.sort((a, b) => b.score - a.score);
      if (Math.abs(low) > won - 200 || moves.length === 1) break;
    }
  } catch (error) {
    if (error !== late) throw error;
    while (game.past.length > plies) game.back();
  }
  if (!slip) return found;
  const tempted = ranked.map(each => ({ ...each, tempting: each.score + slip * random() }));
  const { m, score } = tempted.reduce((best, each) => each.tempting > best.tempting ? each : best);
  return { move: m, score };
}

// Finds the move that cost the loser the most, and what would have been better. In a draw, it can be anyone's.
export function turning(played, loser, time = 5000) {
  const game = new Chess(), quick = { depth: 4, slip: 0, time: Math.min(90, time / (played.length + 1)) }, views = [];
  // Beyond this, a game is decided anyway.
  const plain = score => Math.max(-900, Math.min(900, score));
  for (const each of [...played, null]) {
    views.push(game.moves.length ? choose(game, quick) : { score: game.check ? -won : 0 });
    if (each) game.play(game.moves.find(m => text(m) === each));
  }
  let worst = { cost: 100 };
  played.forEach((each, index) => {
    if (loser && loser !== (index % 2 ? -1 : 1) || text(views[index].move) === each) return;
    const cost = plain(views[index].score) + plain(views[index + 1].score);
    if (cost > worst.cost) worst = { cost, index, better: text(views[index].move) };
  });
  return worst.better ? worst : null;
}

// Whether one saved game is more worth keeping than another: one that is under way, and then the longer one.
export function livelier(a, b) {
  const going = ({ played }) => {
    const game = new Chess();
    for (const each of played) {
      const m = game.moves.find(one => text(one) === each);
      if (!m) break;
      game.play(m);
    }
    return played.length > 0 && !game.over;
  };
  return going(a) === going(b) ? a.played.length > b.played.length : going(a);
}
