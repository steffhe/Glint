// Listens for "Hey Glint", apart from the page so that nothing stutters. It gets sound and answers only
// with where the words were. Everything in ear/ is part of this site, and no sound leaves the device.
import { createKeywordSpotter, initKWSModule } from './ear/core.js';

// How the model spells what it hears when people say "Hey Glint" and "Hei Glint".
const ways = ['HE Y', 'HE I', 'HA Y', 'HI', 'HIGH'].map(hey => `▁${hey} ▁G LI N T`).concat('▁HE Y ▁G LE N T');
const parts = { encoder: 'encoder.onnx', decoder: 'decoder.onnx', joiner: 'joiner.onnx', tokens: 'tokens.txt' };
const afresh = 9400;  // Ten minutes of sound. Its memory of what it heard would otherwise only grow.
let spotter, count = 0;

async function begin() {
  const [module, ...files] = await Promise.all([initKWSModule(), ...Object.values(parts).map(async name => {
    const response = await fetch(new URL(`./ear/${name}`, import.meta.url));
    if (!response.ok) throw new Error(`${name}: ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  })]);
  Object.keys(parts).forEach((part, index) => module.FS.writeFile(`/${part}`, files[index]));
  spotter = createKeywordSpotter(module, {
    model: Object.fromEntries(Object.keys(parts).map(part => [part, `/${part}`])),
    keywords: [{ label: 'Hey Glint', score: 3, threshold: .05, matches: ways.map(way => ({ tokens: way.split(' ') })) }]
  });
  postMessage({ ready: true });
}

onmessage = ({ data }) => {
  if (!spotter) return;
  if (data === 'afresh' || ++count > afresh) {
    spotter.reset();
    count = 0;
  }
  if (data === 'afresh') return;
  const [found] = spotter.processAudio(Float32Array.from(new Int16Array(data), value => value / 32768), 16000);
  if (found) postMessage({ length: found.timestamps.at(-1) - found.timestamps[0] });
};

begin().catch(error => postMessage({ problem: String(error) }));
