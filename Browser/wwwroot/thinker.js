import { Chess, choose, text, turning } from './chess.js';

// Glint thinks about chess here, so the page keeps moving meanwhile: its next move, a hint for you, or a game that is over.
onmessage = ({ data: { id, what, played, level, loser } }) => {
  if (what === 'turning') return postMessage({ id, what, found: turning(played, loser) });
  const game = new Chess();
  for (const each of played) game.play(game.moves.find(m => text(m) === each));
  const { move, score } = choose(game, level, Math.random, what === 'move' ? played : null);
  postMessage({ id, what, move: text(move), score });
};
