import { Chess, choose, text } from './chess.js';

// Glint thinks about its next chess move here, so the page keeps moving meanwhile.
onmessage = ({ data: { id, played, level } }) => {
  const game = new Chess();
  for (const each of played) game.play(game.moves.find(m => text(m) === each));
  const { move, score } = choose(game, level, Math.random, played);
  postMessage({ id, move: text(move), score });
};
