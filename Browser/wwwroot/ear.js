// Waits for "Hey Glint". The listening happens on this device, in ear-worker.js. What you say from
// there on is kept until the conversation has begun, so you don't have to wait for Glint.
const second = 16000 / 1024;  // The microphone's sound comes in pieces of this many samples.
const before = Math.ceil(3 * second), after = Math.ceil(15 * second);
const late = .5;  // Seconds from the last word until it is recognised.
const problems = {
  NotAllowedError: 'Microphone blocked. Allow it in your browser’s site settings.',
  NotFoundError: 'No microphone found.'
};

export class Ear {
  #worker; #ready; #context; #stream; #onHeard; #onReady; #onProblem; #onAsleep;
  #pieces = [];
  #turn = 0;
  on = false;
  caught = false;  // You said it, and what follows is being kept.

  // onAsleep: the browser wants a tap before it lets the page listen.
  constructor({ onHeard, onReady, onProblem, onAsleep }) {
    this.#onHeard = onHeard;
    this.#onReady = onReady;
    this.#onProblem = onProblem;
    this.#onAsleep = onAsleep;
  }

  // The first time, this fetches the model.
  #load() {
    return this.#ready ??= new Promise((resolve, reject) => {
      const worker = this.#worker = new Worker(new URL('./ear-worker.js', import.meta.url), { type: 'module' });
      worker.onerror = () => reject(new Error('The worker did not start.'));
      worker.onmessage = ({ data }) => {
        if (data.ready) resolve();
        else if (data.problem) reject(new Error(data.problem));
        else if (this.on && !this.caught) {
          this.caught = true;
          this.#pieces = this.#pieces.slice(-Math.ceil((data.length + late) * second));
          this.#onHeard();
        }
      };
    });
  }

  async start() {
    this.stop();
    this.on = true;
    const turn = this.#turn;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotFoundError');
      // Cancelling echo would make a phone play music as if it were a call.
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true }
      });
      if (turn !== this.#turn) return stream.getTracks().forEach(track => track.stop());
      this.#stream = stream;
      await this.#load();
      if (turn !== this.#turn) return;
      const context = this.#context = new AudioContext();
      await context.audioWorklet.addModule('./capture.js');
      if (turn !== this.#turn) return;
      const capture = new AudioWorkletNode(context, 'capture', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
      this.#worker.postMessage('afresh');
      capture.port.onmessage = ({ data }) => {
        if (turn !== this.#turn) return;
        if (this.caught) {
          if (this.#pieces.length < after) this.#pieces.push(data);
          return;
        }
        this.#pieces.push(data);
        if (this.#pieces.length > before) this.#pieces.shift();
        this.#worker.postMessage(data);
      };
      context.createMediaStreamSource(stream).connect(capture);
      stream.getAudioTracks()[0].onended = () => {
        this.stop();
        this.#onProblem('The microphone was disconnected.');
      };
      context.resume();
      await new Promise(resolve => setTimeout(resolve, 300));
      if (turn !== this.#turn) return;
      if (context.state === 'suspended') this.#onAsleep();
      else this.#onReady();
    } catch (error) {
      if (turn !== this.#turn) return;
      console.warn(error);
      this.close();
      this.#onProblem(problems[error.name] ?? 'Glint couldn’t start listening for its name. Try again.');
    }
  }

  // Call from a tap.
  wake() { this.#context?.resume(); }

  // What you said, from "Hey Glint" on. The conversation listens from here.
  take() {
    const pieces = this.#pieces;
    this.stop();
    return pieces;
  }

  stop() {
    this.#turn++;
    this.on = this.caught = false;
    this.#pieces = [];
    for (const track of this.#stream?.getTracks() ?? []) { track.onended = null; track.stop(); }
    this.#stream = null;
    if (this.#context) this.#context.close();
    this.#context = null;
  }

  // Also gives back the memory that the model needs.
  close() {
    this.stop();
    this.#worker?.terminate();
    this.#worker = this.#ready = null;
  }
}
