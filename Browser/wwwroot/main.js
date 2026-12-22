const $ = id => document.getElementById(id);
const choices = [...document.querySelectorAll('[data-mood]')];
const touch = $('touch');
const exit = $('exit');
const loading = $('loading');
const preference = matchMedia('(prefers-reduced-motion: reduce)');
let reduced = preference.matches, bare = false, api, frame, exitTimer;

function options() {
  api.Options(reduced, bare);
  $('motion').setAttribute('aria-pressed', String(!reduced));
  $('motion').querySelector('span').textContent = reduced ? 'off' : 'on';
  $('chase').disabled = reduced;
}

// The microphone feeds a volume meter in this tab. Audio is never recorded or sent.
let mic;
const samples = new Float32Array(2048);
const hint = $('hint').textContent;

function showMic(on, problem) {
  $('mic').setAttribute('aria-pressed', String(on));
  $('mic').querySelector('span').textContent = on ? 'Mic on' : 'Mic off';
  $('hint').textContent = problem || (on ? 'Say something · Audio stays on this device' : hint);
  $('hint').classList.toggle('problem', Boolean(problem));
}

function micOff(problem) {
  if (mic) {
    for (const track of mic.stream.getTracks()) track.stop();
    mic.context.close();
    mic = null;
    api.Hear(-1);
  }
  showMic(false, problem);
}

async function micOn() {
  if (!navigator.mediaDevices?.getUserMedia)
    return showMic(false, 'This browser can’t share a microphone.');
  $('mic').disabled = true;
  // Safari only starts audio that is created directly inside the tap.
  const context = new AudioContext();
  try {
    context.resume();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false }
    });
    const meter = context.createAnalyser();
    meter.fftSize = samples.length;
    const source = context.createMediaStreamSource(stream);
    source.connect(meter);
    mic = { context, stream, source, meter };
    stream.getAudioTracks()[0].onended = () => micOff('The microphone was disconnected.');
    if (document.hidden) micOff();
    else showMic(true);
  } catch (error) {
    context.close();
    showMic(false, error.name === 'NotAllowedError' ? 'Microphone blocked. Allow it in your browser’s site settings.'
      : error.name === 'NotFoundError' ? 'No microphone found.' : 'The microphone couldn’t start.');
  } finally {
    $('mic').disabled = false;
  }
}

function hear() {
  if (!mic) return;
  mic.meter.getFloatTimeDomainData(samples);
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  api.Hear(Math.sqrt(sum / samples.length));
}

function update() {
  hear();
  const state = api.Tick();
  if (!state) return;
  const playing = state.startsWith('demo:');
  const mood = state.split(':').pop();
  $('status').textContent = mood;
  for (const button of choices)
    button.setAttribute('aria-pressed', String(button.dataset.mood === mood));
  $('demo').querySelector('span').textContent = playing ? 'Stop demo' : 'Play demo';
  $('demo').querySelector('use').setAttribute('href', playing ? '#stop' : '#play');
}

function animate(time) {
  // Limit work on high-refresh displays and static, reduced-motion poses.
  const interval = reduced ? 90 : $('status').textContent === 'Sleeping' ? 45 : 15;
  if (frame == null || time - frame >= interval) {
    frame = time;
    update();
  }
  requestAnimationFrame(animate);
}

function act(command) {
  api.Select(command);
  update();
}

function revealExit() {
  if (!bare) return;
  exit.hidden = false;
  clearTimeout(exitTimer);
  exitTimer = setTimeout(() => {
    if (document.activeElement !== exit) exit.hidden = true;
  }, 2800);
}

function faceOnly(enabled) {
  bare = enabled;
  document.body.classList.toggle('bare', bare);
  exit.hidden = !bare;
  if (bare) {
    revealExit();
    // An embedded browser may allow only the in-page version.
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    clearTimeout(exitTimer);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  options();
  update();
}

function connect() {
  for (const button of document.querySelectorAll('button')) button.disabled = false;
  for (const button of choices) button.onclick = () => act(button.dataset.mood);
  $('demo').onclick = () => act('demo');
  $('chase').onclick = () => act('chase');
  $('motion').onclick = () => { reduced = !reduced; options(); update(); };
  $('mic').onclick = () => mic ? micOff() : micOn();
  // Glint can't react in a hidden tab, so don't keep the microphone open there.
  document.addEventListener('visibilitychange', () => { if (document.hidden && mic) micOff(); });
  $('full').onclick = () => faceOnly(true);
  exit.onclick = () => faceOnly(false);
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && bare) faceOnly(false);
  });

  let down, dragged = false, lastTap = -1000;
  touch.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    touch.setPointerCapture(e.pointerId);
    down = { x: e.clientX, y: e.clientY };
    dragged = false;
    revealExit();
  };
  touch.onpointermove = e => {
    if (!e.isPrimary) return;
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) dragged = true;
    const r = touch.getBoundingClientRect();
    api.Look(2 * (e.clientX - r.left) / r.width - 1, 2 * (e.clientY - r.top) / r.height - 1);
    if (e.pointerType === 'mouse') revealExit();
  };
  touch.onpointerleave = () => api.Select('release');
  touch.onpointercancel = () => { down = null; dragged = false; api.Select('release'); };
  touch.onpointerup = e => {
    if (!e.isPrimary) return;
    down = null;
    if (e.pointerType !== 'mouse') api.Select('release');
  };
  touch.onclick = e => {
    if (dragged && e.detail !== 0) return;
    const now = performance.now();
    if (bare && now - lastTap < 350) faceOnly(false);
    else act('tap');
    lastTap = now;
  };
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const key = e.key.toLowerCase();
    if (/^[1-6]$/.test(key)) choices[Number(key) - 1].click();
    else if (key === 'd') $('demo').click();
    else if (key === 'c') $('chase').click();
    else if (key === 'm') $('motion').click();
    else if (key === 'v') $('mic').click();
    else if (key === 'f') faceOnly(!bare);
    else if (key === 'escape') bare ? faceOnly(false) : act('Classic');
    else return;
    e.preventDefault();
  });
  options();
  update();
  loading.hidden = true;
  requestAnimationFrame(animate);
}

$('retry').onclick = () => location.reload();
try {
  const { dotnet } = await import('./_framework/dotnet.js');
  const runtime = await dotnet.create();
  const { mainAssemblyName } = runtime.getConfig();
  await runtime.runMain(mainAssemblyName, []);
  const exports = await runtime.getAssemblyExports(mainAssemblyName);
  api = exports.Glint.WebApp;
  connect();
} catch (error) {
  console.error(error);
  loading.querySelector('span').textContent = 'Glint couldn’t start.';
  $('retry').hidden = false;
}
