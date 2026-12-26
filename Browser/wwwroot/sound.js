// The sounds of the chessboard, and the one that says Glint heard its name: drops of water, made on the spot instead of loaded.
let context;

// A tone that glides from one pitch to another while it dies out.
function drop(from, to, length, { delay = 0, loud = .3, type = 'sine' } = {}) {
  const at = context.currentTime + .02 + delay, tone = context.createOscillator(), volume = context.createGain();
  tone.type = type;
  tone.frequency.setValueAtTime(from, at);
  tone.frequency.exponentialRampToValueAtTime(to, at + length * .6);
  volume.gain.setValueAtTime(0, at);
  volume.gain.linearRampToValueAtTime(loud, at + .008);
  volume.gain.exponentialRampToValueAtTime(.001, at + length);
  tone.connect(volume).connect(context.destination);
  tone.start(at);
  tone.stop(at + length + .02);
}

const landing = .16;  // The piece has to get there first.
const tune = (notes, gap) => notes.forEach((note, i) => drop(note * .97, note, .5, { delay: landing + .1 + gap * i, loud: .22 }));
const sounds = {
  heard: () => {
    drop(560, 590, .22, { loud: .16 });
    drop(840, 880, .32, { delay: .1, loud: .16 });
  },
  move: () => drop(230, 520, .13, { delay: landing }),
  take: () => {
    drop(340, 110, .2, { delay: landing, loud: .4 });
    drop(260, 640, .14, { delay: landing + .1 });
  },
  check: () => {
    drop(340, 110, .2, { delay: landing, loud: .4 });
    for (const [delay, note] of [[.08, 622], [.2, 932]]) drop(note * .94, note, .45, { delay: landing + delay, loud: .2, type: 'triangle' });
  },
  won: () => {
    drop(300, 60, .5, { delay: landing, loud: .55 });
    tune([523, 659, 784, 1047, 1319], .11);
  },
  lost: () => {
    drop(300, 60, .5, { delay: landing, loud: .55 });
    tune([659, 587, 494, 392], .17);
  },
  draw: () => tune([523, 494, 523], .16)
};

export function sound(name) {
  // The first one comes from a tap, or the browser keeps it silent.
  context ??= new AudioContext();
  context.resume();
  sounds[name]();
}
