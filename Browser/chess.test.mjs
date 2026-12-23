import assert from 'node:assert/strict';
import test from 'node:test';
import { Chess, choose, judge, levels, text, turning, won } from './wwwroot/chess.js';

const play = (game, ...moves) => {
  for (const each of moves) assert.ok(game.play(game.moves.find(m => text(m) === each)), each);
  return game;
};
const count = (game, depth) => {
  let sum = 0;
  for (const m of game.loose()) {
    if (!game.play(m)) continue;
    sum += depth > 1 ? count(game, depth - 1) : 1;
    game.back();
  }
  return sum;
};

// Well-known positions, and how many ways the game can go from there. Any mistake in a rule changes the number.
for (const [name, fen, depth, ways] of [
  ['the start', undefined, 4, 197281],
  ['castling', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
  ['taking in passing', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 4, 43238],
  ['new queens', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 3, 9467],
  ['checks', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379]
]) test(`knows every move: ${name}`, () => {
  const game = new Chess(fen), { low, high } = game, board = [...game.board];
  assert.equal(count(game, depth), ways);
  assert.deepEqual([game.low, game.high, [...game.board]], [low, high, board]);
});

test('knows when a game is over', () => {
  assert.equal(new Chess().over, null);
  assert.equal(play(new Chess(), 'f2f3', 'e7e5', 'g2g4', 'd8h4').over, 'checkmate');
  assert.equal(new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').over, 'stalemate');
  assert.equal(new Chess('7k/8/6K1/8/8/8/8/6N1 b - - 0 1').over, 'material');
  assert.equal(new Chess('7k/8/6K1/8/8/8/8/6R1 b - - 100 90').over, 'fifty');
  const round = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  assert.equal(play(new Chess(), ...round).over, null);
  assert.equal(play(new Chess(), ...round, ...round).over, 'repetition');
});

test('a position has the same key however it came about', () => {
  const a = play(new Chess(), 'g1f3', 'g8f6', 'b1c3'), b = play(new Chess(), 'b1c3', 'g8f6', 'g1f3');
  assert.deepEqual([a.low, a.high], [b.low, b.high]);
  const read = new Chess('rnbqkb1r/pppppppp/5n2/8/8/2N2N2/PPPPPPPP/R1BQKB1R b KQkq - 3 2');
  assert.deepEqual([a.low, a.high], [read.low, read.high]);
});

test('judges both sides alike', () => {
  assert.equal(judge(new Chess()), 0);
  assert.equal(judge(new Chess('4k3/8/8/3P4/8/8/8/4K3 w - - 0 1')), judge(new Chess('4k3/8/8/8/3p4/8/8/4K3 b - - 0 1')));
});

test('finds checkmates and hanging pieces on the highest level, and with more time', () => {
  for (const level of [levels.length - 1, { depth: 40, slip: 0, time: 1800 }]) {
    const mate = choose(new Chess('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1'), level);
    assert.equal(text(mate.move), 'd1d8');
    assert.ok(mate.score > won - 200);
    assert.equal(text(choose(new Chess('k7/8/8/3q4/4P3/8/8/K7 w - - 0 1'), level).move), 'e4d5');
    // Two moves: the queen gives herself up first.
    assert.equal(text(choose(new Chess('r1b2k1r/ppp1bppp/8/1B1Q4/5q2/2P5/PPP2PPP/R3R1K1 w - - 1 0'), level).move), 'd5d8');
  }
});

test('answers with a legal move on every level, and leaves the game as it was', () => {
  for (const level of levels.keys()) {
    const game = play(new Chess(), 'e2e4', 'a7a5', 'd2d4'), { low } = game;
    assert.ok(game.moves.includes(choose(game, level).move));
    assert.equal(game.low, low);
  }
});

test('begins in more than one way', () => {
  const first = new Set(Array.from({ length: 12 }, (_, i) => text(choose(new Chess(), 4, () => i / 12, []).move)));
  assert.ok(first.size > 2, [...first]);
});

test('finds the move that decided a game', () => {
  const lost = turning(['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7'], -1);
  assert.equal(lost.index, 5);
  assert.notEqual(lost.better, 'g8f6');
  assert.equal(turning(['f2f3', 'e7e5', 'g2g4', 'd8h4'], 1).index, 2);
  assert.equal(turning(['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8'], 0), null);
});
