// A conversation with Gemini Live. The voice server in Server/ trades the passcode for a
// short-lived token, then audio streams straight to Google and back. A written conversation
// uses no microphone: Gemini still speaks, its transcript is shown, and the sound is optional.
const live = 'wss://generativelanguage.googleapis.com/ws/' +
  'google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=';
const quietLimit = 180000;
const patience = 8000;
// The free limit counts tokens per minute, and every answer counts the whole conversation again.
// It therefore clears by itself, and a shorter conversation stays under it afterwards.
const pauses = [20000, 20000, 25000], careful = 600000;
let carefulUntil = 0;
// Now and then Gemini ends its turn without a word, or goes quiet after a view has answered.
const nudge = '(A note from the page, not from the person: they have not heard an answer yet. ' +
  'Answer their last message now, in the language they used, without mentioning this note.)';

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
  #server; #passcode; #onWords; #onHeard; #onFeeling; #onAction; #onPause; #onEnd;
  #context; #stream; #input; #output; #socket; #handle;
  #samples = new Float32Array(2048);
  #sources = new Set();
  #playUntil = 0;
  #cues = [];  // What happens when the voice gets there.
  #waiting = [];  // Written before the connection was ready.
  #written;
  #acted = false;  // Asking again could do the same thing twice.
  #busy = false;  // A written message has no answer yet.
  #calls = [];
  #pending = new Set();  // Actions that Gemini waits for.
  #owed = false;  // Gemini has something to answer and hasn't said anything yet.
  #overdue;
  #nudges = 0;
  #spoke = false;
  #fresh = true;
  #leaving = false;
  #failures = 0;
  #lastExchange = 0;
  #ended = false;
  #before;  // Gives what you said before this conversation could listen.
  #held;  // The same, and more, until the connection is ready.
  #farewell;  // When to hang up, once you have said goodbye.
  #last = {};  // How the last words go.
  #aloud = false;
  ready = false;
  paused = false;

  constructor(server, passcode, { voice = true, handle, before, onWords, onHeard, onFeeling, onAction, onPause, onEnd }) {
    this.voice = voice;
    this.#handle = handle;
    this.#before = before;
    this.#held = before && [];
    this.#server = server;
    this.#passcode = passcode;
    this.#onWords = onWords;
    this.#onHeard = onHeard;
    this.#onFeeling = onFeeling;
    this.#onAction = onAction;
    this.#onPause = onPause;
    this.#onEnd = onEnd;
  }

  // Lets a later conversation remember this one.
  get handle() { return this.#handle; }

  // Reads written answers aloud. Call it from a tap the first time, for Safari.
  set aloud(on) {
    this.#aloud = on;
    if (!on) this.quiet();
    else if (!this.#ended && !this.#context) this.#listen(new AudioContext());
  }

  // Skips the rest of the sound, but none of the words.
  quiet() {
    for (const { run } of this.#cues.splice(0)) run();
    this.#hush();
  }

  // Glint's voice passes a meter on its way out.
  #listen(context) {
    this.#context = context;
    context.resume();
    this.#output = context.createAnalyser();
    this.#output.fftSize = 1024;
    this.#output.connect(context.destination);
  }

  write(text) {
    this.#lastExchange = performance.now();
    this.#busy = this.#owed = true;
    this.#nudges = 0;
    this.#written = text;
    this.#acted = false;
    if (this.#socket?.ready) this.#send({ realtimeInput: { text } });
    else this.#waiting.push(text);
  }

  // A picture from the camera, as base64. Gemini looks at it together with what is said around it.
  see(data) { this.#send({ realtimeInput: { video: { mimeType: 'image/jpeg', data } } }); }

  // Call directly from a tap: Safari only starts audio created inside one.
  async start() {
    if (!this.voice) {
      try { await this.#connect(); }
      catch (error) {
        this.#close();
        throw error;
      }
      this.#lastExchange = performance.now();
      this.ready = true;
      return;
    }
    const context = new AudioContext();
    this.#listen(context);
    try {
      this.#stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      await context.audioWorklet.addModule('./capture.js');
      const source = context.createMediaStreamSource(this.#stream);
      this.#input = context.createAnalyser();
      const capture = new AudioWorkletNode(context, 'capture', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
      capture.port.onmessage = e => this.#hear(e.data);
      source.connect(this.#input);
      source.connect(capture);
      this.#stream.getAudioTracks()[0].onended = () => this.stop('microphone');
      await this.#connect();
      this.#lastExchange = performance.now();
      this.ready = true;
    } catch (error) {
      this.#close();
      throw error;
    }
  }

  // Call on every frame. Gives the loudness of both voices. A negative voice means Glint is silent.
  levels() {
    const speaking = this.#context?.currentTime < this.#playUntil;
    if (speaking || this.#busy && !this.voice) this.#lastExchange = performance.now();
    else if (this.#leaving && !this.#pending.size && !this.#owed && !this.#farewell) this.#reopen();
    if (performance.now() - this.#lastExchange > quietLimit) this.stop('quiet');
    if (this.#ended || !this.#context) return [0, -1];
    while (this.#cues[0]?.at <= this.#context.currentTime) this.#cues.shift().run();
    if (!speaking && performance.now() > this.#farewell) {
      this.stop(this.#last.reason);
      return [0, -1];
    }
    return [this.voice ? volume(this.#input, this.#samples) : 0, speaking ? volume(this.#output, new Float32Array(1024)) : -1];
  }

  // You said goodbye, so hang up as soon as Glint has said it too. After a good night, the reason is
  // night. If the last words can wait, talking over them goes on with the conversation.
  finish({ night = false, canWait = false } = {}) {
    this.#farewell = performance.now() + patience;
    this.#last = { reason: night ? 'night' : 'goodbye', canWait };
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
    if (this.#context && this.#context.state !== 'closed') this.#context.close();
  }

  #drop() {
    const socket = this.#socket;
    this.#socket = null;
    this.#calls = [];
    this.#pending.clear();
    clearTimeout(this.#overdue);
    this.#owed = false;
    if (!socket) return;
    socket.onmessage = socket.onclose = null;
    socket.close(1000);
  }

  #hear(sound) {
    const pieces = this.#before?.() ?? [sound];
    this.#before = null;
    if (this.#held) {
      // Longer than that only happens at the free limit.
      if (this.#held.length < 300) this.#held.push(...pieces);
      if (!this.#socket?.ready) return;
    }
    for (const piece of this.#held ?? pieces) this.#send({ realtimeInput: { audio: { mimeType: 'audio/pcm;rate=16000', data: encode(piece) } } });
    this.#held = null;
  }

  #send(message) {
    if (this.#socket?.ready) this.#socket.send(JSON.stringify(message));
  }

  // Waits when the free limit is reached, for about a minute at most.
  async #connect(limited = false) {
    let tries = 0;
    for (;;) {
      if (limited) {
        carefulUntil = Date.now() + careful;
        this.#drop();
        if (tries === pauses.length) throw new TalkError('quota');
        this.paused = true;
        if (!tries) this.#onPause(true);
        await new Promise(resolve => setTimeout(resolve, pauses[tries++]));
        if (this.#ended) throw new TalkError('stopped');
      }
      try {
        await this.#open();
        break;
      } catch (error) {
        if (error.code !== 'quota') throw error;
        limited = true;
      }
    }
    this.paused = false;
    this.#lastExchange = performance.now();
    if (tries) this.#onPause(false, this.#busy);
  }

  async #open() {
    let response;
    try {
      response = await fetch(this.#server, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: this.#passcode, handle: this.#handle, careful: Date.now() < carefulUntil }),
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
          for (const text of this.#waiting.splice(0)) this.#send({ realtimeInput: { text } });
          resolve();
        } else this.#receive(message);
      };
      socket.onclose = event => {
        clearTimeout(timer);
        console.warn('Voice connection closed', event.code, event.reason);
        const limited = /quota|exhausted|rate.?limit/i.test(event.reason);
        if (!socket.ready) reject(new TalkError(limited ? 'quota' : 'connection'));
        else if (limited) this.#reopen(true);
        else this.#reopen();
      };
    });
  }

  // Google ends each connection after about ten minutes. The handle keeps the memory.
  async #reopen(limited = false) {
    this.#leaving = false;
    this.#drop();
    if (this.#farewell) return this.stop(this.#last.reason);
    if (++this.#failures > 3) return this.stop('connection');
    try {
      // What the limit refused was never answered, and may not be in Gemini's memory.
      const again = limited && this.#busy && !this.#acted && !this.#waiting.length;
      if (again) this.#waiting.push(this.#written);
      await this.#connect(limited);
      if (!this.#busy || again) return;
      // The connection was lost before the answer came.
      this.#owed = true;
      this.#expect(2500);
    } catch (error) { this.stop(error.code ?? 'connection'); }
  }

  #receive({ serverContent, toolCall, toolCallCancellation, goAway, sessionResumptionUpdate }) {
    if (sessionResumptionUpdate?.resumable) this.#handle = sessionResumptionUpdate.newHandle;
    if (goAway) this.#leaving = true;
    const calls = toolCall?.functionCalls ?? [], actions = calls.filter(({ name }) => name !== 'show_feeling');
    for (const call of calls) {
      if (actions.includes(call)) continue;
      this.#calls.push(call);
      // Speech arrives faster than it plays, so the face waits for the words it belongs to.
      if (call.args?.feeling) this.#cue(() => this.#onFeeling(String(call.args.feeling)));
    }
    if (actions.length) this.#act(actions);
    for (const id of toolCallCancellation?.ids ?? []) {
      this.#calls = this.#calls.filter(call => call.id !== id);
      this.#pending.delete(id);
    }
    if (!serverContent) return;
    if (serverContent.inputTranscription?.text) this.#onHeard(serverContent.inputTranscription.text);
    if (serverContent.interrupted) {
      if (this.#farewell && !this.#last.canWait) return this.stop(this.#last.reason);
      this.#farewell = undefined;
      // What you just wrote still needs its answer.
      if (this.voice) this.#answered();
      this.#hush();
    }
    for (const part of serverContent.modelTurn?.parts ?? [])
      if (part.inlineData?.data) {
        this.#spoke = true;
        // The last words can be many, and arrive in pieces.
        if (this.#farewell) this.#farewell = performance.now() + patience;
        this.#answered();
        if (this.voice || this.#aloud) this.#play(decode(part.inlineData.data));
      }
    if (serverContent.outputTranscription?.text) {
      const { text } = serverContent.outputTranscription, fresh = this.#fresh;
      this.#fresh = false;
      this.#answered();
      // Subtitles keep the voice's pace. Whoever writes wants to read right away.
      if (this.voice) this.#cue(() => this.#onWords(text, fresh));
      else this.#onWords(text, fresh);
    }
    if (serverContent.turnComplete || serverContent.interrupted) {
      this.#fresh = true;
      this.#failures = 0;
      // While an action is under way, its own answer brings the reply.
      if (this.#pending.size) return;
      if (this.#farewell) {
        // Its goodbye can come in a turn of its own.
        this.#farewell = performance.now() + (this.#owed ? 2500 : 0);
        return;
      }
      if (!this.#owed) this.#busy = false;
      this.#answerCalls();
      if (this.#owed) this.#expect(2500);
    }
  }

  #answered() {
    this.#owed = false;
    clearTimeout(this.#overdue);
  }

  // Asks again if nothing is said in time. A normal reply starts within two seconds.
  #expect(wait) {
    clearTimeout(this.#overdue);
    this.#overdue = setTimeout(() => {
      if (!this.#owed || this.#pending.size || !this.#socket?.ready) return;
      if (++this.#nudges > 2) {
        this.#owed = this.#busy = false;
        return;
      }
      console.warn('Gemini gave no answer, asking again');
      this.#send({ realtimeInput: { text: nudge } });
      this.#expect(6000);
    }, wait);
  }

  // Gemini waits silently for these, so each gets an answer, and all of them together.
  async #act(calls) {
    const socket = this.#socket;
    this.#acted = true;
    clearTimeout(this.#overdue);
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
    // Gemini can wait for its feelings too, so they go along. The view's answer brings the reply.
    functionResponses.push(...this.#calls.splice(0).map(({ id, name }) => ({ id, name, response: { output: 'ok' }, scheduling: 'SILENT' })));
    this.#spoke = false;
    this.#owed = true;
    this.#nudges = 0;
    this.#send({ toolResponse: { functionResponses } });
    if (!this.#pending.size) this.#expect(6000);
  }

  // Answering before the turn ends, or loudly after it, makes Gemini reply twice.
  // A turn without any speech still needs a nudge to get some.
  #answerCalls() {
    if (this.#calls.length) this.#send({ toolResponse: { functionResponses: this.#calls.map(({ id, name }) =>
      ({ id, name, response: { output: 'ok' }, scheduling: this.#spoke ? 'SILENT' : 'WHEN_IDLE' })) } });
    this.#calls = [];
    this.#spoke = false;
  }

  #cue(run) {
    if (this.voice || this.#aloud) this.#cues.push({ at: this.#playUntil, run });
    else run();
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
    this.#cues = [];
    this.#playUntil = 0;
  }
}
