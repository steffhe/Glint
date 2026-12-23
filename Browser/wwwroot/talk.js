// A spoken conversation with Gemini Live. The voice server in Server/ trades the
// passcode for a short-lived token, then audio streams straight to Google and back.
const live = 'wss://generativelanguage.googleapis.com/ws/' +
  'google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=';
const quietLimit = 180000;
const patience = 8000;

export class TalkError extends Error {
  constructor(code) { super(code); this.code = code; }
}

function volume(meter, samples) {
  meter.getFloatTimeDomainData(samples);
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}

function encode(buffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)));
}

function decode(text) {
  const bytes = Uint8Array.from(atob(text), c => c.charCodeAt(0));
  const pcm = new Int16Array(bytes.buffer, 0, bytes.length >> 1);
  return Float32Array.from(pcm, value => value / 32768);
}

export class Talk {
  #server; #passcode; #onCaption; #onFeeling; #onAction; #onEnd;
  #context; #stream; #input; #output; #socket; #handle;
  #samples = new Float32Array(2048);
  #sources = new Set();
  #playUntil = 0;
  #feelings = [];
  #calls = [];
  #pending = new Set();  // Actions that Gemini waits for.
  #owed = false;  // Gemini has an answer and hasn't spoken about it yet.
  #spoke = false;
  #caption = '';
  #fresh = true;
  #leaving = false;
  #failures = 0;
  #lastExchange = 0;
  #ended = false;
  ready = false;

  constructor(server, passcode, { onCaption, onFeeling, onAction, onEnd }) {
    this.#server = server;
    this.#passcode = passcode;
    this.#onCaption = onCaption;
    this.#onFeeling = onFeeling;
    this.#onAction = onAction;
    this.#onEnd = onEnd;
  }

  // Call directly from a tap: Safari only starts audio created inside one.
  async start() {
    const context = this.#context = new AudioContext();
    context.resume();
    try {
      this.#stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      await context.audioWorklet.addModule('./capture.js');
      const source = context.createMediaStreamSource(this.#stream);
      this.#input = context.createAnalyser();
      this.#output = context.createAnalyser();
      this.#output.fftSize = 1024;
      this.#output.connect(context.destination);
      const capture = new AudioWorkletNode(context, 'capture', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
      capture.port.onmessage = e => this.#send({ realtimeInput: { audio: { mimeType: 'audio/pcm;rate=16000', data: encode(e.data) } } });
      source.connect(this.#input);
      source.connect(capture);
      this.#stream.getAudioTracks()[0].onended = () => this.stop('microphone');
      await this.#open();
      this.#lastExchange = performance.now();
      this.ready = true;
    } catch (error) {
      this.#close();
      throw error;
    }
  }

  // The loudness of both voices for this frame. A negative voice means Glint is silent.
  levels() {
    const speaking = this.#context.currentTime < this.#playUntil;
    if (speaking) this.#lastExchange = performance.now();
    else if (this.#leaving && !this.#pending.size && !this.#owed) this.#reopen();
    if (performance.now() - this.#lastExchange > quietLimit) this.stop('quiet');
    if (this.#ended) return [0, -1];
    while (this.#feelings[0]?.at <= this.#context.currentTime) this.#onFeeling(this.#feelings.shift().feeling);
    return [volume(this.#input, this.#samples), speaking ? volume(this.#output, new Float32Array(1024)) : -1];
  }

  stop(reason) {
    if (this.#ended) return;
    this.#close();
    this.#onEnd(reason);
  }

  #close() {
    this.#ended = true;
    this.ready = false;
    this.#drop();
    for (const track of this.#stream?.getTracks() ?? []) { track.onended = null; track.stop(); }
    if (this.#context.state !== 'closed') this.#context.close();
  }

  #drop() {
    const socket = this.#socket;
    this.#socket = null;
    this.#calls = [];
    this.#pending.clear();
    this.#owed = false;
    if (!socket) return;
    socket.onmessage = socket.onclose = null;
    socket.close(1000);
  }

  #send(message) {
    if (this.#socket?.ready) this.#socket.send(JSON.stringify(message));
  }

  async #open() {
    let response;
    try {
      response = await fetch(this.#server, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: this.#passcode, handle: this.#handle }),
      });
    } catch { throw new TalkError('server'); }
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) throw new TalkError(answer.error ?? 'server');
    if (this.#ended) throw new TalkError('stopped');

    const socket = this.#socket = new WebSocket(live + encodeURIComponent(answer.token));
    socket.binaryType = 'arraybuffer';
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new TalkError('connection')), 10000);
      socket.onopen = () => socket.send(JSON.stringify({ setup: { model: `models/${answer.model}` } }));
      socket.onmessage = event => {
        const message = JSON.parse(typeof event.data === 'string' ? event.data : new TextDecoder().decode(event.data));
        if (message.setupComplete) {
          clearTimeout(timer);
          socket.ready = true;
          resolve();
        } else this.#receive(message);
      };
      socket.onclose = event => {
        clearTimeout(timer);
        console.warn('Voice connection closed', event.code, event.reason);
        const limited = /quota|exhausted|rate/i.test(event.reason);
        if (!socket.ready) reject(new TalkError(limited ? 'quota' : 'connection'));
        else if (limited) this.stop('quota');
        else this.#reopen();
      };
    });
  }

  // Google ends each connection after about ten minutes. The handle keeps the memory.
  async #reopen() {
    this.#leaving = false;
    this.#drop();
    if (++this.#failures > 3) return this.stop('connection');
    try { await this.#open(); }
    catch (error) { this.stop(error.code ?? 'connection'); }
  }

  #receive({ serverContent, toolCall, toolCallCancellation, goAway, sessionResumptionUpdate }) {
    if (sessionResumptionUpdate?.resumable) this.#handle = sessionResumptionUpdate.newHandle;
    if (goAway) this.#leaving = true;
    const calls = toolCall?.functionCalls ?? [], actions = calls.filter(({ name }) => name !== 'show_feeling');
    if (actions.length) this.#act(actions);
    for (const call of calls) {
      if (actions.includes(call)) continue;
      this.#calls.push(call);
      // Speech arrives faster than it plays, so the face waits for the words it belongs to.
      if (call.args?.feeling)
        this.#feelings.push({ at: this.#playUntil, feeling: String(call.args.feeling) });
    }
    for (const id of toolCallCancellation?.ids ?? []) {
      this.#calls = this.#calls.filter(call => call.id !== id);
      this.#pending.delete(id);
    }
    if (!serverContent) return;
    if (serverContent.interrupted) {
      this.#owed = false;
      this.#hush();
    }
    for (const part of serverContent.modelTurn?.parts ?? [])
      if (part.inlineData?.data) {
        this.#spoke = true;
        this.#owed = false;
        this.#play(decode(part.inlineData.data));
      }
    if (serverContent.outputTranscription?.text) {
      if (this.#fresh) this.#caption = '';
      this.#fresh = false;
      this.#caption += serverContent.outputTranscription.text;
      this.#onCaption(this.#caption.trim());
    }
    if (serverContent.turnComplete || serverContent.interrupted) {
      this.#fresh = true;
      this.#failures = 0;
      // While an action's own answer brings the reply, a nudge here would bring a second one.
      if (!this.#pending.size && !this.#owed) this.#answerCalls();
    }
  }

  // Gemini waits silently for these, so each gets an answer, and all of them together.
  async #act(calls) {
    const socket = this.#socket;
    for (const { id } of calls) this.#pending.add(id);
    const answers = await Promise.all(calls.map(async ({ id, name, args }) => {
      let timer;
      const late = new Promise(resolve => timer = setTimeout(resolve, patience, { problem: 'It took too long.' }));
      const result = await Promise.race([late, Promise.resolve().then(() => this.#onAction(name, args)).catch(error => {
        console.warn(name, error);
        return { problem: 'Something went wrong.' };
      })]);
      clearTimeout(timer);
      return { id, name, response: { result } };
    }));
    if (socket !== this.#socket) return;
    // One that was cancelled meanwhile needs no answer.
    const functionResponses = answers.filter(({ id }) => this.#pending.delete(id));
    if (!functionResponses.length) return;
    this.#owed = true;
    this.#send({ toolResponse: { functionResponses } });
  }

  // Answering before the turn ends, or loudly after it, makes Gemini reply twice.
  // A turn without any speech still needs a nudge to get some.
  #answerCalls() {
    if (this.#calls.length) this.#send({ toolResponse: { functionResponses: this.#calls.map(({ id, name }) =>
      ({ id, name, response: { output: 'ok' }, scheduling: this.#spoke ? 'SILENT' : 'WHEN_IDLE' })) } });
    this.#calls = [];
    this.#spoke = false;
  }

  #play(samples) {
    if (!samples.length) return;
    const context = this.#context;
    const buffer = context.createBuffer(1, samples.length, 24000);
    buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.#output);
    // A short lead absorbs uneven delivery when a reply begins.
    const at = Math.max(this.#playUntil, context.currentTime + .08);
    source.start(at);
    this.#playUntil = at + buffer.duration;
    this.#sources.add(source);
    source.onended = () => this.#sources.delete(source);
  }

  #hush() {
    for (const source of this.#sources) source.stop();
    this.#sources.clear();
    this.#feelings = [];
    this.#playUntil = 0;
  }
}
