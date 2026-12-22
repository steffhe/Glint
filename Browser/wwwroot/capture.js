// Averages microphone audio down to the 16 kHz, 16-bit mono that Gemini Live expects.
class Capture extends AudioWorkletProcessor {
  step = sampleRate / 16000;
  chunk = new Int16Array(1024);
  length = 0;
  sum = 0;
  weight = 0;

  process([[input]]) {
    if (!input) return true;
    for (const sample of input) {
      // One input sample can straddle two output samples at rates such as 44.1 kHz.
      let left = 1;
      while (this.weight + left >= this.step - 1e-9) {
        const part = this.step - this.weight;
        this.push((this.sum + sample * part) / this.step);
        left -= part;
        this.sum = this.weight = 0;
      }
      this.sum += sample * left;
      this.weight += left;
    }
    return true;
  }

  push(value) {
    this.chunk[this.length++] = Math.max(-1, Math.min(1, value)) * 32767;
    if (this.length < this.chunk.length) return;
    this.port.postMessage(this.chunk.buffer, [this.chunk.buffer]);
    this.chunk = new Int16Array(1024);
    this.length = 0;
  }
}

registerProcessor('capture', Capture);
