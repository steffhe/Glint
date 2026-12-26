import { Talk } from './talk.js';
import { Camera } from './camera.js';
import { Ear } from './ear.js';
import { Pager } from './pager.js';
import { Clock, hour } from './clock.js';
import { Calendar } from './calendar.js';
import { Timer } from './timer.js';
import { Today } from './today.js';
import { Player } from './player.js';
import { Keypad } from './keypad.js';
import { kinds, layouts } from './keys.js';
import { Pages } from './pages.js';
import { Focus } from './focus.js';
import { GitHub } from './github.js';
import { YouTube } from './youtube.js';
import { Memory } from './memory.js';
import { Notes } from './notes.js';
import { Game } from './game.js';
import { sound } from './sound.js';
import { voice } from './voice.js';
import { Alerts } from './alerts.js';
import { Agents, tools } from './agents.js';
import { Star } from './star.js';
import { Sync } from './sync.js';
import { Push } from './push.js';
import { livelier } from './chess.js';
import { flow, grow, spring } from './liquid.js';

const $ = id => document.getElementById(id);
const choices = [...document.querySelectorAll('[data-mood]')];
const touch = $('touch');
const exit = $('exit');
const loading = $('loading');
const preference = matchMedia('(prefers-reduced-motion: reduce)');
let reduced = preference.matches, bare = false, api, frame, last, exitTimer, pager, clock, nightClock, calendar, timer, today, player, github, youtube, memory, notes, game, keypad, focus, actions, alerts, star, sync, agents, push, camera, ear;

function options() {
  api.Options(reduced);
  for (const each of [pager, calendar.pager, today.pager, player.pager, youtube.pager, github.pager, memory.pager, notes.pager, keypad.pager]) {
    each.reduced = reduced;
    if (reduced) each.jump();
  }
  $('motion').setAttribute('aria-pressed', String(!reduced));
  $('motion').querySelector('span').textContent = reduced ? 'Motion off' : 'Motion on';
  document.body.classList.toggle('still', reduced);
  $('chase').disabled = reduced || Boolean(talk?.voice);
}

// The microphone feeds a volume meter in this tab. Audio is never recorded or sent.
let mic;
const samples = new Float32Array(2048);
const welcome = $('hint').textContent;

// The views that have more above or below.
const inside = page => ({ [clockPage]: calendar, [todayPage]: today, [music]: player, [video]: youtube, [code]: github, [mind]: memory, [pad]: notes, [keys]: keypad })[page]?.pager;

// What you can do right here, also when you have swiped up or down.
function hint() {
  const at = inside(pager.page)?.page, last = at === inside(pager.page)?.pages.length - 1;
  switch (pager.page) {
    case clockPage: return ['Swipe up for the clock', 'Swipe up for the calendar · Down for a timer',
      voiceServer ? 'Tap a day to see what’s on · Swipe up for your events' : 'Swipe down for the clock'][at] ?? 'Swipe down for the calendar';
    case todayPage: return today.choosable ? 'Tap a departure to hear when to leave' : at < 1 ? 'Swipe up for your day' : at > 1 ? 'Swipe down for your day' : 'Swipe up for departures · Down for trains';
    case pad: return at < notes.below ? 'Swipe up for your notes · Tap one to change it' : 'Swipe down for your reminders · Tap one to change it';
    case music: return !player.source ? 'Swipe for more' : at < 1 ? 'Swipe up for the song' : at > 1 ? 'Swipe down for the song' : 'Swipe up for a list · Down for volume';
    case video: return youtube.found?.length ? 'Hold a video to save it' : youtube.videos.length ? 'Hold a video to change it' : 'Swipe for more';
    case keys: return last ? 'Swipe down for more keys · Hold one to change it' : 'Swipe up for more keys · Hold one to change it';
    case code: return !github.data ? 'Swipe for more' : at < 1 ? 'Swipe up for builds and pull requests' : 'Tap one to open it on GitHub';
    case mind: return !memory.notes ? 'Swipe for more' : at < memory.talks ? 'Swipe up for what we’ve talked about' : 'Swipe down for what I know about you';
    case table: return 'Tap or drag a piece to move it · Tap Glint for a hint';
    default: return notice.hidden || folding ? pager.order.length > 1 ? welcome : 'Tap the star for faces and pages' : 'Tap the alert to open it · Swipe it up to put it away';
  }
}

// The line at the bottom belongs to the open page until something more urgent needs it.
function say(message, problem) {
  $('hint').textContent = message || hint();
  $('hint').classList.toggle('resting', !message);
  $('hint').classList.toggle('problem', Boolean(problem));
}

function showMic(on, problem) {
  $('mic').setAttribute('aria-pressed', String(on));
  $('mic').querySelector('span').textContent = on ? 'Mic on' : 'Mic off';
  say(problem || (on && 'Say something · Audio stays on this device'), problem);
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

// Conversations go through the voice server, which holds the API key and checks a passcode.
let talk;
const voiceServer = document.querySelector('meta[name=glint-voice]').content;
const problems = {
  passcode: 'That passcode didn’t work.',
  attempts: 'Too many tries. Wait a minute.',
  setup: 'The voice server needs its API key and passcode.',
  quota: 'Gemini’s free limit is used up. Try again in a while.',
  server: 'Couldn’t reach the voice server.',
  microphone: 'The microphone was disconnected.',
  quiet: 'It got quiet, so Glint stopped listening.',
  NotAllowedError: 'Microphone blocked. Allow it in your browser’s site settings.',
  NotFoundError: 'No microphone found.'
};

function showTalk(state, message, problem) {
  $('talk').querySelector('span').textContent = { off: 'Talk', wait: 'Connecting…', on: 'End talk' }[state];
  $('talk').setAttribute('aria-pressed', String(state === 'on'));
  $('talk').disabled = $('look').disabled = state === 'wait';
  for (const button of [...choices, $('demo'), $('mic')]) button.disabled = state !== 'off';
  $('chase').disabled = reduced || state !== 'off';
  say(message, problem);
  $('hint').classList.toggle('caption', state === 'on');
  document.body.classList.toggle('talking', state === 'on');
}

// A new conversation remembers one that just ended, so you can go from writing to talking.
const remember = 600000;
let past, forgot = false;

function talkOff(ended, reason) {
  if (talk !== ended) return;
  talk = null;
  wanted = false;
  see(false);
  memory.save();
  // What you made Glint forget must not come back with the last conversation.
  past = reason === 'connection' || forgot ? null : { handle: ended.handle, at: Date.now() };
  const problem = reason && reason !== 'goodbye' && reason !== 'night' && (problems[reason] ?? 'The conversation was cut off.');
  // What you said after “Hey Glint” is of no use to the next conversation.
  if (ended.voice && ear.caught) ear.stop();
  attend();
  if (ended.voice) {
    api.Hear(-1);
    showTalk('off', problem, problem);
  } else if (problem && reason !== 'quiet') {
    unsend();
    rest();
    say(problem, problem);
  }
  if (reason === 'night') nightOn();
}

// The conversation in words: subtitles under the face, or everything while you write.
const words = $('words'), tip = 'Ask about your day, your trains or anything else.';
function line(who, text, fresh) {
  let last = words.lastElementChild;
  if (fresh || !last?.classList.contains(who)) {
    words.querySelector('.tip')?.remove();
    last = document.createElement('p');
    last.className = who;
    words.append(last);
    text = text.trimStart();
    while (words.childElementCount > 60) words.firstElementChild.remove();
  }
  last.textContent += text;
  words.scrollTop = words.scrollHeight;
}

function showSubtitles(on) {
  localStorage.setItem('glint-subtitles', on ? 'on' : 'off');
  document.body.classList.toggle('subtitled', on);
  $('subtitles').setAttribute('aria-pressed', String(on));
  $('subtitles').querySelector('span').textContent = on ? 'Subtitles on' : 'Subtitles off';
}

// Writing uses the same conversation. Without Talk, it needs no microphone and stays silent.
let unsent = [], felt, resting;
const writing = () => document.body.classList.contains('writing');
let leaving, mouth = false;

// The face glides between the middle of the stage and its place beside the conversation or the camera.
const heavy = { duration: 650, easing: 'cubic-bezier(.3,1.35,.5,1)' };
const outside = () => ({ transform: innerWidth > innerHeight ? 'translateX(100%)' : 'translateY(100%)' });
function glide(from) {
  const to = $('screen').getBoundingClientRect(), middle = box => [box.x + box.width / 2, box.y + box.height / 2];
  const [x, y] = middle(from).map((at, axis) => at - middle(to)[axis]);
  const size = Math.min(from.width / to.width, from.height / to.height);
  $('screen').animate([{ transform: `translate(${x}px,${y}px) scale(${size})` }, { transform: 'none' }], heavy);
}

function write(open, typing = true) {
  if (open === writing() || open && (!voiceServer || night || youtube.playing)) return;
  const chat = $('chat'), from = $('screen').getBoundingClientRect();
  if (open) see(false, false);
  leaving?.cancel();
  document.body.classList.remove('leaving');
  document.body.classList.toggle('writing', open);
  if (!reduced) {
    glide(from);
    const away = outside();
    if (open) chat.animate([away, { transform: 'none' }], heavy);
    else if (!document.body.classList.contains('talking')) {
      document.body.classList.add('leaving');
      leaving = chat.animate([{ transform: 'none' }, away], { duration: 300, easing: 'ease-in' });
      leaving.onfinish = () => document.body.classList.remove('leaving');
    }
  }
  if (open) {
    if (!words.childElementCount) line('tip', tip);
    words.scrollTop = words.scrollHeight;
    // After a swipe, a phone's keyboard would hide the conversation.
    if (typing) $('write').querySelector('input').focus({ preventScroll: true });
    if (!talk) say('Google Gemini reads what you write');
  } else {
    $('write').querySelector('input').blur();
    if (talk && !talk.voice) talk.stop();
    rest();
    if (!talk) say();
  }
}

// What the camera sees takes the place of the written conversation. It lasts as long as you talk.
let wanted = false, vanishing, glancing;  // wanted: the camera opens as soon as Talk is ready.
const seeing = () => document.body.classList.contains('seeing');
function see(open, moving = true) {
  if (!open) camera.stop();
  if (open === seeing()) return;
  const sight = $('sight'), from = $('screen').getBoundingClientRect(), box = sight.getBoundingClientRect();
  vanishing?.cancel();
  vanishing = null;
  document.body.classList.toggle('seeing', open);
  $('look').setAttribute('aria-pressed', String(open));
  sight.hidden = !open;
  if (reduced || !moving) return;
  glide(from);
  if (open) return sight.animate([outside(), { transform: 'none' }], heavy);
  // It slides out from where it was, although the layout no longer has room for it.
  sight.hidden = false;
  const stage = $('stage').getBoundingClientRect();
  const place = { left: `${box.x - stage.x}px`, top: `${box.y - stage.y}px`, right: 'auto', bottom: 'auto', width: `${box.width}px`, height: `${box.height}px` };
  vanishing = sight.animate([{ ...place, transform: 'none' }, { ...place, ...outside() }], { duration: 300, easing: 'ease-in' });
  vanishing.onfinish = () => { sight.hidden = true; };
}

// Resolves to what went wrong, or to nothing at all. With first, Glint gets a picture right away.
async function look(open, first) {
  if (!open) {
    see(false);
    if (talk?.voice) say('Glint no longer sees through the camera');
    return '';
  }
  if (night) return 'Glint is asleep.';
  if (seeing()) {
    if (first) await camera.take();
    return '';
  }
  write(false);
  if (!talk?.voice) {
    // Glint only looks while you talk, so begin with that.
    wanted = true;
    toggleTalk();
    return '';
  }
  const during = talk;
  $('look').disabled = true;
  const problem = await camera.start();
  $('look').disabled = false;
  if (talk !== during) {
    if (!seeing()) camera.stop();
    return 'The conversation ended.';
  }
  if (problem) {
    say(problem, problem);
    return problem;
  }
  write(false);
  see(true);
  say('Point at something and ask · Google Gemini sees it');
  if (first) {
    // The camera needs a moment to get used to the light.
    await new Promise(resolve => setTimeout(resolve, 600));
    await camera.take();
  }
  return '';
}

// Glint glances at what you show, and the frame around it gives a nudge.
function pictured(data) {
  talk?.see(data);
  const beside = innerWidth > innerHeight;
  api.Look(beside ? .8 : 0, beside ? .1 : .8, false);
  clearTimeout(glancing);
  glancing = setTimeout(() => api.Select('release'), 900);
  if (!reduced) $('sight').animate([{ scale: 1 }, { scale: .97 }, { scale: 1 }], { duration: 420, easing: 'ease-in-out' });
}

const readsAloud = () => $('aloud').getAttribute('aria-pressed') === 'true';
function readAloud(on) {
  localStorage.setItem('glint-aloud', on ? 'on' : 'off');
  $('aloud').setAttribute('aria-pressed', String(on));
  $('aloud').title = on ? 'Answers are read aloud' : 'Answers are only written';
  if (talk && !talk.voice) talk.aloud = on;
}

// Music, a video and Glint's voice must not play at the same time.
function silence() {
  if (talk?.voice) talk.stop();
  else talk?.quiet();
}

function send(text) {
  line('you', text, true);
  if (talk) {
    if (!talk.voice) talk.paused ? pause(true) : think();
    memory.hear('you', `\n${text}`);
    return talk.write(text);
  }
  unsent.push(text);
  const saved = localStorage.getItem('glint-passcode');
  if (saved) talkOn(saved, false);
  else ask(false);
}

function think() {
  if (readsAloud()) player.hush();
  api.Select('Thinking');
  felt = null;
  clearTimeout(resting);
  resting = setTimeout(() => {
    rest();
    // Beside the conversation, because the line at the bottom is hidden in Face only.
    line('tip', 'Glint didn’t answer. Try again.', true);
  }, 25000);
}

// Puts a message that never left back where you wrote it.
function unsend() {
  if (!unsent.length) return;
  const input = $('write').querySelector('input');
  input.value = [...unsent, input.value].join(' ').trim();
  for (const sent of [...words.querySelectorAll('.you')].slice(-unsent.length)) sent.remove();
  unsent = [];
}

// Without sound, the face still speaks for a moment, then relaxes.
function rest() {
  if (resting && !talk?.voice && !mouth) api.Select('Classic');
  clearTimeout(resting);
  resting = felt = null;
}

function heard(text, fresh) {
  line('glint', text, fresh);
  memory.hear('glint', text);
  if (talk?.voice) return;
  clearTimeout(resting);
  // With sound, the mouth follows the voice instead.
  if (readsAloud()) {
    resting = setTimeout(rest, 5000);
    return;
  }
  if (fresh) {
    api.Select('Speaking');
    if (felt) api.Feel(felt);
  }
  resting = setTimeout(rest, 2200);
}

// The free limit is per minute, so Glint waits and goes on by itself.
function pause(on, busy) {
  if (talk.voice) return showTalk('on', on ? 'Catching my breath. I’ll be back within a minute' : 'I’m back! Say that again?');
  if (on) {
    rest();
    line('tip', 'Glint needs a short break for the free limit. The answer comes by itself.', true);
  } else {
    words.querySelector('.tip')?.remove();
    if (busy) think();
  }
}

function feel(feeling) {
  felt = feeling;
  api.Feel(feeling);
}

async function talkOn(passcode, voice = true) {
  if (voice) {
    micOff();
    // Glint would hear the music and answer it.
    player.hush();
    timer.prepare();
    pager.go(0);
    showTalk('wait', 'Waking Glint’s voice…');
  } else think();
  const handle = past && Date.now() - past.at < remember ? past.handle : undefined;
  if (!handle) memory.begin();
  forgot = false;
  const next = talk = new Talk(voiceServer, passcode, {
    voice, handle, before: voice && ear.caught ? () => ear.take() : null, onWords: heard, onHeard: text => memory.hear('you', text), onFeeling: feel, onAction: actions,
    onPause: (...how) => { if (talk === next) pause(...how); }, onEnd: reason => talkOff(next, reason)
  });
  attend();
  if (!voice) next.aloud = readsAloud();
  for (const text of unsent) next.write(text);
  try {
    await next.start();
    if (talk !== next) return;
    for (const text of unsent) memory.hear('you', `\n${text}`);
    unsent = [];
    localStorage.setItem('glint-passcode', passcode);
    if (!voice) return;
    if (document.hidden) next.stop();
    else {
      showTalk('on', 'Say hello or ask for a view · Google Gemini hears you');
      if (wanted) look(true);
      wanted = false;
    }
  } catch (error) {
    console.warn(error);
    const reason = error.code && typeof error.code === 'string' ? error.code : error.name;
    if (reason === 'passcode') localStorage.removeItem('glint-passcode');
    talkOff(next, reason);
  }
}

function toggleTalk() {
  if (talk?.voice) return talk.stop();
  talk?.stop();
  rest();
  const saved = localStorage.getItem('glint-passcode');
  if (saved) talkOn(saved);
  else ask(true);
}

// "Hey Glint" starts a conversation. The microphone is on all the time then, but the sound stays on this device
// until you say it. Glint only listens while you can see it and nothing else needs the microphone.
let eager = false;
function attend() {
  const on = eager && !document.hidden && !talk?.voice && !youtube.playing;
  if (on === ear.on || ear.caught && !document.hidden) return;
  if (on) ear.start();
  else ear.stop();
}

function called() {
  // You are in the middle of something that needs an answer first.
  if (document.querySelector('dialog[open]')) return ear.stop();
  nightOff();
  sound('heard');
  toggleTalk();
  // It may have to ask for the passcode instead.
  if (!talk?.voice) ear.stop();
}

function showHey(on) {
  eager = on;
  localStorage.setItem('glint-hey', on ? 'on' : 'off');
  $('hey').setAttribute('aria-pressed', String(on));
  if (on) stayAwake();
  else {
    ear.close();
    if (!night) sleepAgain();
  }
  attend();
}

let spoken;
function ask(voice) {
  spoken = voice;
  $('ask').querySelector('h2').textContent = voice ? 'Talk with Glint' : 'Write to Glint';
  $('ask').querySelector('p span').textContent = wanted ? 'Your voice and what the camera sees are sent to Google Gemini while you talk.' : voice ? 'Your voice is sent to Google Gemini while you talk.' : 'What you write is sent to Google Gemini.';
  $('ask').querySelector('.primary').textContent = voice ? 'Talk' : 'Send';
  $('passcode').value = '';
  $('ask').returnValue = '';
  $('ask').showModal();
}

function hear() {
  if (talk?.ready) {
    // Reading the levels can also end a conversation that went quiet.
    const { voice } = talk, levels = talk.levels();
    if (talk && voice) api.Converse(...levels);
    if (voice) return;
    // Reading a written answer aloud moves the mouth just for as long as it lasts.
    if (levels[1] >= 0) {
      api.Converse(...levels);
      if (!mouth && felt) api.Feel(felt);
      mouth = true;
      return;
    }
  }
  if (mouth) {
    mouth = false;
    clearTimeout(resting);
    resting = null;
    api.Hear(-1);
  }
  if (!mic) return;
  mic.meter.getFloatTimeDomainData(samples);
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  api.Hear(Math.sqrt(sum / samples.length));
}

// How far the eyes may go. A smaller face has no real edge to press against, and beside something else it stays where it is.
function room() {
  if (pager.page !== 0 || night || writing() || seeing()) return 0;
  const { classList } = document.body;
  return choosing() || classList.contains('talking') && classList.contains('subtitled') ? .55 : 1;
}

function update() {
  api.Roam(room());
  hear();
  const state = api.Tick();
  camera.step($('status').textContent === 'Listening');
  if (!state) return;
  const playing = state.startsWith('demo:');
  const mood = state.split(':').pop();
  if ($('status').textContent !== mood) $('status').textContent = mood;
  for (const button of choices)
    button.setAttribute('aria-pressed', String(button.dataset.mood === mood));
  $('demo').querySelector('span').textContent = playing ? 'Stop demo' : 'Play demo';
  $('demo').querySelector('use').setAttribute('href', playing ? '#stop' : '#play');
}

// Beside the chessboard, the face sits smaller. It glides there from its own page, and slides in with the board from the other side.
function placeFace(offset) {
  const visor = $('visor'), beside = pager ? pager.offset(table, pager.position) : 1, near = Math.abs(beside) < 1;
  visor.style.transition = near ? 'none' : '';
  if (!near) {
    visor.style.transform = '';
    return api.Slide(offset);
  }
  const { seat } = game, { clientWidth: width, clientHeight: height } = $('screen');
  const away = Math.abs(offset) < 1 ? Math.abs(beside) : 0, across = Math.abs(offset) < 1 ? 0 : beside * width;
  const small = Math.min(seat.offsetWidth / 1200, seat.offsetHeight / 700) / Math.min(width / 1500, height / 900);
  const x = (seat.offsetLeft + seat.offsetWidth / 2 - width / 2) * (1 - away), y = (seat.offsetTop + seat.offsetHeight / 2 - height / 2) * (1 - away);
  visor.style.transform = `translate(${x + across}px,${y}px) scale(${small + (1 - small) * away})`;
  api.Slide(0);
}

// How Glint takes what happens on the chessboard. During a conversation, the conversation has the face.
function play(feeling, ...kings) {
  kings.forEach((square, index) => setTimeout(() => {
    if (feeling !== 'draw' && game.over) celebrate(() => pager.page === table ? { ...centre(square.getBoundingClientRect()), size: 20 } : null);
  }, 1100 * index));
  if (talk || resting || night) return;
  if (pager.page !== table) {
    // You left while it was thinking.
    if (feeling !== 'thinking' && $('status').textContent === 'Thinking') api.Select('Classic');
    return;
  }
  const [mood, felt] = {
    ready: ['Classic'], thinking: ['Thinking'], shocked: ['Classic', 'Surprised'], pleased: ['Classic', 'Happy'],
    worried: ['Classic', 'Sad'], draw: ['Classic', 'Curious'], won: ['Happy'], lost: ['Classic', 'Sad']
  }[feeling];
  api.Select(mood);
  if (felt) api.Feel(felt);
}

// The star has one job at a time. Otherwise it marks the open page, and it opens the menu.
const dots = [...$('pages').children], menu = $('menu');
const centre = box => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

// A point in the face's own coordinates, on the screen.
function onFace(x, y) {
  const box = $('visor').getBoundingClientRect(), middle = centre(box), scale = Math.min(box.width / 1500, box.height / 900);
  return { x: middle.x + x * scale, y: middle.y + y * scale, scale };
}

// It hops from dot to dot, as far as you have swiped. Between the last and the first is one long jump.
function home() {
  const { position, order } = pager, page = Math.floor(position), part = position - page;
  const [from, to] = [page, page + 1].map(at => dots[order[(at % order.length + order.length) % order.length]].getBoundingClientRect());
  const seen = from.width && getComputedStyle($('pages')).visibility === 'visible';
  const a = seen ? centre(from) : { x: innerWidth / 2, y: innerHeight }, b = seen ? centre(to) : a;
  const jump = Math.min(56, .32 * Math.abs(b.x - a.x));
  return {
    x: a.x + (b.x - a.x) * part, y: a.y - jump * Math.sin(Math.PI * part), size: seen ? 14 : 0,
    angle: Math.PI * position + (choosing() ? Math.PI / 4 : 0), tied: true
  };
}

let chased = 0, down = null;  // down is where a finger holds the face.
function starPlace(now) {
  if (night) {
    // Every few seconds it blinks, slowly.
    const blink = Math.max(0, Math.sin(now / 1000)) ** 12, sway = Math.sin(now / 1700);
    const { x, y, scale } = onFace(24 * sway, -370);
    return { x, y, size: Math.max(12, 45 * scale) * (1 - .65 * blink), angle: .16 * sway };
  }
  if (pager.page === 0 && api.Star(2) > 0) {
    chased = now;
    const at = onFace(api.Star(0), api.Star(1));
    return { ...at, size: Math.max(17, 48 * at.scale), chase: true };
  }
  // Its place in the alert, also before the alert has unfolded.
  const icon = notice.querySelector('i'), { x, y } = $('notice').getBoundingClientRect();
  if (icon.offsetWidth && !folding)
    return { x: x + icon.offsetLeft + icon.offsetWidth / 2, y: y + icon.offsetTop + icon.offsetHeight / 2, size: 12 };
  // On the square Glint just moved to.
  return pager.page === table && !choosing() && game.star || home();
}

// Whether you are waiting for something that isn't on the screen yet.
function working() {
  if ($('talk').disabled || $('status').textContent === 'Thinking' && (talk || resting)) return true;
  switch (pager.page) {
    case clockPage: return calendar.state === 'asking' && calendar.pager.page > 2;
    case todayPage: return today.busy > 0;
    case music: return Boolean(player.turn);
    case video: return Boolean(youtube.turn);
    case keys: return today.busy > 0 || Boolean(github.glanced && github.asking && !github.data);
    case code: return Boolean(github.asking && !github.data);
    case mind: return Boolean(memory.loading && !memory.notes);
    case table: return Boolean(game.thinking);
  }
  return false;
}

function moveStar(dt, now) {
  star.step(dt, starPlace(now), working(), reduced);
  const { kind } = notice.dataset, told = !notice.hidden && !folding;
  $('companion').classList.toggle('bad', told && (kind === 'build' || kind === 'cancelled'));
  $('pages').classList.toggle('away', star.flying || told || pager.page === table && Boolean(game.star) || pager.page === 0 && now - chased < 100);
  // Glint can't help looking, unless you guide the eyes yourself.
  if (star.flying && star.speed > 150 && !down && now - chased > 500 && [0, table].some(page => Math.abs(pager.offset(page, pager.position)) < 1)) {
    const box = $('visor').getBoundingClientRect();
    api.Look(2 * (star.x - box.x) / box.width - 1, 2 * (star.y - box.y) / box.height - 1, false);
  }
}

// Nothing may cover a video, not even a small star.
function celebrate(place) {
  if (!youtube.playing && !night) star.celebrate(() => place?.() ?? home());
}

// The faces and the switches grow out of the star. Glint moves up to make room.
let closing;
const choosing = () => !menu.hidden && !closing;
function choose(open) {
  if (open === choosing()) return;
  closing?.cancel();
  closing = null;
  menu.hidden = false;
  document.body.classList.toggle('choosing', open);
  const at = home(), box = menu.getBoundingClientRect(), high = menu.offsetHeight, stage = $('stage').clientHeight;
  document.body.style.setProperty('--menu', `${high}px`);
  document.body.style.setProperty('--fit', Math.min(1, (stage - high) / (900 * Math.min($('stage').clientWidth / 1500, stage / 900))).toFixed(3));
  menu.style.transformOrigin = `${at.x - box.x}px ${high + 20}px`;
  const small = { transform: 'scale(.06)' };
  if (open) {
    if (!reduced) menu.animate([small, { transform: 'none' }], { duration: 600, easing: 'cubic-bezier(.3,1.12,.5,1)' });
    grow(menu.querySelectorAll('button'), at);
    star.kick(3);
  } else if (reduced) menu.hidden = true;
  else {
    closing = menu.animate([{ transform: 'none' }, small], { duration: 190, easing: 'ease-in' });
    closing.onfinish = () => {
      menu.hidden = true;
      closing = null;
    };
  }
  markStar();
}

// The dot under the star is the button for the menu.
function markStar() {
  dots.forEach((dot, index) => {
    const here = index === pager.page;
    dot.title = here ? 'Faces and motion' : dot.getAttribute('aria-label');
    if (here) dot.setAttribute('aria-expanded', String(choosing()));
    else dot.removeAttribute('aria-expanded');
  });
}

let place;  // The open page, and the page inside it.
function animate(time) {
  const dt = (time - (last ?? time)) / 1000;
  last = time;
  pager.step(dt);
  tidy();
  player.pager.step(dt);
  calendar.step(dt);
  today.pager.step(dt);
  youtube.pager.step(dt);
  github.pager.step(dt);
  memory.pager.step(dt);
  notes.pager.step(dt);
  keypad.pager.step(dt);
  timer.step(dt, reduced);
  const here = `${pager.page} ${inside(pager.page)?.page}`;
  if (here !== place && $('hint').classList.contains('resting')) say();
  place = here;
  if (night) nightClock.step(dt, true);
  if (pager.pages[clockPage].style.visibility !== 'hidden') clock.step(dt, reduced);
  // Follow the display's refresh rate. Static, reduced-motion poses need less work.
  if (frame == null || !reduced || time - frame >= 90) {
    frame = time;
    update();
  }
  moveStar(dt, time);
  requestAnimationFrame(animate);
}

function act(command) {
  pager.go(0);
  api.Select(command);
  update();
}

// A face that is a feeling. It stays until something else happens.
function show(feeling) {
  pager.go(0);
  api.Show(feeling);
  update();
}

function revealExit() {
  if (!bare || night) return;
  exit.hidden = false;
  clearTimeout(exitTimer);
  exitTimer = setTimeout(() => {
    if (choosing()) revealExit();
    else if (document.activeElement !== exit) exit.hidden = true;
  }, 2800);
}

const canFill = document.fullscreenEnabled;

// Either the whole screen or only this window.
function faceOnly(enabled, full = true) {
  if (!enabled && night) return nightOff();
  bare = enabled;
  document.body.classList.toggle('bare', bare);
  exit.hidden = !bare;
  if (bare) {
    revealExit();
    // An embedded browser may allow only the in-page version.
    if (full) document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    clearTimeout(exitTimer);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  options();
  update();
}

// Glint sleeps beside a dim clock until you tap the screen.
let night = false, awake;
function sleepAgain() {
  awake?.release();
  awake = null;
}

function nightOn() {
  if (night) return;
  choose(false);
  write(false);
  talk?.stop();
  if (mic) micOff();
  act('Sleeping');
  faceOnly(true);
  night = true;
  document.body.classList.add('night');
  $('night').hidden = false;
  $('exit').hidden = true;
  stayAwake();
}

// Keeps the screen on, where the browser allows it.
async function stayAwake() {
  try {
    const lock = await navigator.wakeLock?.request('screen');
    if (night || eager) {
      awake?.release();
      awake = lock;
    } else lock?.release();
  } catch { /* It may refuse, for example to save power. */ }
}

function nightOff() {
  if (!night) return;
  night = false;
  if (!eager) sleepAgain();
  document.body.classList.remove('night');
  $('night').hidden = true;
  faceOnly(false);
  act('tap');
}

function timeUp() {
  const focused = focus.on;
  focus.stop();
  nightOff();
  if (!talk?.voice) {
    act('Surprised');
    setTimeout(() => { if ($('status').textContent === 'Surprised') act('tap'); }, 3500);
  }
  say(focused ? 'Well done! Time for a break' : 'Time’s up!');
  noted = true;
  celebrate(pager.page === 0 ? () => ({ ...onFace(0, -330), size: 18 }) : null);
}

const clockPage = 1, todayPage = 2, pad = 3, music = 4, video = 5, keys = 6, code = 7, mind = 8, table = 9;

// What a conversation and the list of pages call them.
const views = { face: 0, clock: clockPage, today: todayPage, notes: pad, music, youtube: video, shortcuts: keys, github: code, memory: mind, chess: table };
let pages;

// The pages you chose, and the open one even if you have hidden it.
function arrange() {
  const chosen = pages.order.map(name => views[name]), shown = pages.shown.map(name => views[name]);
  showOrder([0, ...chosen.filter(page => shown.includes(page) || page === pager.page)]);
}

function showOrder(order) {
  $('pages').replaceChildren(...order.map(page => dots[page]));
  pager.arrange(order);
  if (pager.page === 0 && $('hint').classList.contains('resting')) say();
}

// Goes to a page. A hidden one comes in beside the open page, and leaves again when you do.
function visit(page) {
  const { order } = pager;
  if (!order.includes(page)) showOrder(order.toSpliced(order.indexOf(pager.page) + 1, 0, page));
  pager.go(page);
}

function tidy() {
  if (pager.position !== pager.target || pager.drag || pager.order.length === pages.shown.length + 1) return;
  if (pager.order.some(page => page !== 0 && page !== pager.page && !pages.shown.some(name => views[name] === page))) arrange();
}

// A widget's problem stays until it is solved or you leave the page.
let noted = false;
function note(problem) {
  if (talk?.voice || (!problem && !noted && !$('hint').classList.contains('resting'))) return;
  noted = Boolean(problem);
  say(problem, problem);
}

// Opens a view for the conversation, and a page inside it.
function open(name, level) {
  const view = views[name];
  const inner = inside(view);
  const away = pager.pages[view].style.visibility === 'hidden';
  visit(view);
  if (level == null) return;
  inner.turn(level);
  // Out of sight, there is nothing to slide past.
  if (away) inner.jump();
}

// What Glint tells you by itself. It stays until you tap it or it is over.
const notice = $('notice').querySelector('button');
const around = 20000;  // How long it covers a view that isn't the face.
let noticed = 0, touched = -Infinity, reaction, reactUntil = 0;

let folding;  // The alert closing around the star again, before it flies home.
function showNotice(alert) {
  const shown = !notice.hidden && !folding;
  const show = Boolean(alert) && !(night && alert.kind === 'build') && (pager.page === 0 || performance.now() <= noticed + around);
  if (show) {
    notice.dataset.kind = alert.kind;
    notice.querySelector('b').textContent = alert.title;
    notice.querySelector('span').textContent = alert.text;
  }
  if (show === shown) return;
  folding?.cancel();
  folding = null;
  notice.hidden = false;
  const drop = 'inset(0 calc(100% - 44px) 0 0 round 22px)', whole = 'inset(0 0 0 0 round 22px)';
  if (show) {
    // The star lands first. Then the alert stretches out of it.
    if (!reduced) notice.animate([
      { clipPath: drop, transform: 'scale(0)', easing: 'ease-out' },
      { clipPath: drop, transform: 'scale(1)', offset: .2, easing: spring() },
      { clipPath: whole, transform: 'none' }
    ], { duration: 950, delay: 330, fill: 'backwards' });
  } else if (reduced) notice.hidden = true;
  else {
    folding = notice.animate([
      { clipPath: whole, transform: 'none', easing: 'ease-in' }, { clipPath: drop, transform: 'none', offset: .7 }, { clipPath: drop, transform: 'scale(0)' }
    ], { duration: 320, fill: 'forwards' });
    folding.onfinish = () => {
      notice.hidden = true;
      folding.cancel();
      folding = null;
    };
  }
  if (pager.page === 0 && $('hint').classList.contains('resting')) say();
}

// Whether you are in the middle of something Glint shouldn't pull you away from.
const occupied = () => Boolean(talk || resting || youtube.playing || performance.now() - touched < (pager.page === table && game.going ? 600000 : 8000)
  || document.querySelector('dialog[open]') || document.activeElement.matches('input:not([type=range])'));

// A build that passes is worth a small party, but not an alert.
let builds;
function checkBuilds() {
  const before = builds;
  builds = github.data?.builds;
  if (!before || !builds || builds === before) return;
  const passed = builds.find(({ repo, url, state }) => state === 'success'
    && before.some(old => old.repo === repo && (old.url !== url || old.state !== 'success')));
  if (!passed || night || focus.on || document.hidden || youtube.playing) return;
  if (pager.page === 0 && !occupied()) api.Select('tap');
  if (!talk?.voice) {
    say(`Build passed · ${passed.repo}`);
    noted = true;
  }
  celebrate();
}

// So is a session that finishes something that took a while.
function checkSessions(before, now) {
  const done = before && now.find(({ id, state }) => state === 'done' && before.some(old => old.id === id && old.state === 'working' && Date.now() - old.began > 60000));
  if (!done || !alertsOn() || night || focus.on || document.hidden || youtube.playing) return;
  if (!talk?.voice) {
    say(`${tools[done.tool]} is done · ${done.name}`);
    noted = true;
  }
  celebrate();
}

// A new alert. Returns false when Glint has to try again later.
let rung;
function alertUp(alert) {
  const { kind } = alert, name = alert.keys.join();
  const sad = kind === 'build' || kind === 'cancelled';
  // This device shows a notification instead.
  if (document.hidden && push.tells(kind)) return false;
  // A failed build can wait until morning, and it makes no sound.
  if (kind === 'build' && night) return false;
  if (kind !== 'build' && rung !== name) {
    rung = name;
    // Glint would hear itself.
    if (!talk?.voice && !mic) timer.ring(kind === 'reminder' ? 2 : 1);
  }
  if (document.hidden) return false;
  noticed = performance.now();
  if (youtube.playing) say(`${alert.title} · ${alert.text}`);
  // Don't pull you away from what you are doing. The notice is enough then.
  const free = !occupied();
  if (free) {
    nightOff();
    reaction = sad ? 'Classic' : 'Surprised';
    reactUntil = performance.now() + (sad ? 14000 : 5000);
    act(reaction);
    if (sad) api.Feel('Sad');
  }
  showNotice(alert);
  // The eyes look up at it.
  if (free && pager.page === 0 && !notice.hidden) {
    const box = $('notice').getBoundingClientRect(), middle = onFace(0, 0);
    api.Peek((box.x + box.width / 2 - middle.x) / middle.scale, (box.y + 44 - middle.y) / middle.scale);
  }
}

function checkAlerts() {
  attend();
  focus.check();
  push.follow(today.going);
  checkBuilds();
  // You may have ticked it off on another device already.
  if (alertsOn() && sync.settled) alerts.check();
  const { current } = alerts;
  showNotice(current);
  // Awake for as long as there is something to be on time for.
  if (current && current.kind !== 'build' && !current.late && !night) api.Stir();
  if (!reaction) return;
  if ($('status').textContent !== reaction || talk) reaction = null;
  else if (performance.now() > reactUntil) {
    if (reaction === 'Surprised') api.Select('Classic');
    reaction = null;
  } else if (reaction === 'Classic') api.Feel('Sad');
}

// Repeating events take a while to go through, so not on every check.
let soon = [], soonUntil = 0;
function upcoming(now) {
  if (now > soonUntil) {
    // A meeting that just began still counts.
    soon = calendar.events.between(new Date(now - 60000), new Date(now + 15 * 60000));
    soonUntil = now + 30000;
  }
  return soon;
}

const alertsOn = () => $('bell').getAttribute('aria-pressed') === 'true';
function showAlerts(on) {
  localStorage.setItem('glint-alerts', on ? 'on' : 'off');
  $('bell').setAttribute('aria-pressed', String(on));
  $('bell').title = `${on ? 'Glint speaks up by itself' : 'Glint stays quiet'} (B)`;
  calendar.watched = github.watched = agents.watched = on;
  if (!on) alerts.current = null;
  push.want(on);
  checkAlerts();
}

// Opens what the alert is about.
function openNotice() {
  const { kind } = alerts.current;
  alerts.dismiss();
  openAbout(kind);
}

function openAbout(kind) {
  const trains = today.going?.trains;
  if (kind === 'meeting') {
    calendar.today();
    open('clock', 3);
  } else if (kind === 'build') open('github', 1);
  else if (kind === 'agent') open('shortcuts', layouts.findIndex(({ id }) => id === 'coding'));
  else if (kind === 'reminder') open('notes', 0);
  else {
    open('today', trains ? 0 : 2);
    if (['leave', 'cancelled'].includes(kind)) today.go(null);
  }
}

function connect() {
  flow();
  clock = new Clock($('time'));
  nightClock = new Clock($('night'));
  timer = new Timer($('timer'), { onDone: timeUp });
  calendar = new Calendar($('clock'), $('events'), $('stage'), {
    server: voiceServer, enabled: () => pager?.page === clockPage, onNote: note,
    onChange: () => {
      soonUntil = 0;
      today?.show();
    }
  });
  today = new Today($('today'), $('stage'), {
    stopDialog: $('stops'), todoDialog: $('todo'), goDialog: $('go'), next: () => calendar.next(), onNote: note,
    onGoing: () => {
      const { at, walk } = today.going;
      timer.prepare();
      showAlerts(true);
      say(`Glint tells you to leave at ${hour.format(at - walk * 60000)}`);
      noted = true;
    },
    enabled: () => pager?.page === todayPage,
    // It flies to the tick, if you can see it.
    onDone: todo => celebrate(() => {
      const box = pager.page === todayPage && !today.panel.inert && todo.button?.querySelector('i').getBoundingClientRect();
      return box?.width ? { ...centre(box), size: 15 } : null;
    })
  });
  youtube = new YouTube($('youtube'), {
    dialog: $('video'), connectDialog: $('connect-youtube'), tv: $('tv')
  }, $('stage'), {
    server: voiceServer, onNote: note, enabled: () => pager?.page === video,
    onChange: () => { if (pager.page === video && $('hint').classList.contains('resting')) say(); },
    onPlay: () => {
      player.hush();
      // Glint would hear the video and answer it.
      silence();
      if (mic) micOff();
    }
  });
  github = new GitHub($('github'), $('connect-github'), $('stage'), {
    server: voiceServer, enabled: () => pager?.page === code, onNote: note
  });
  memory = new Memory($('memory'), $('open-memory'), $('stage'), {
    server: voiceServer, enabled: () => pager?.page === mind, onNote: note,
    onForget: () => {
      forgot = Boolean(talk);
      past = null;
    }
  });
  notes = new Notes($('notes'), $('stage'), {
    reminderDialog: $('reminder'), noteDialog: $('note'), enabled: () => pager?.page === pad, onNote: note,
    onSet: reminder => {
      // The bell must be able to ring, and phones only allow that from a tap.
      timer.prepare();
      showAlerts(true);
      if (talk?.voice) return;
      say(`Glint reminds you: ${notes.when(reminder)}`);
      noted = true;
    },
    onDone: reminder => celebrate(() => {
      const box = pager.page === pad && reminder.button?.isConnected && reminder.button.querySelector('i').getBoundingClientRect();
      return box?.width ? { ...centre(box), size: 15 } : null;
    })
  });
  camera = new Camera($('sight'), {
    onPicture: pictured,
    onEnd: problem => {
      see(false);
      say(problem, problem);
    }
  });
  ear = new Ear({
    onHeard: called,
    onReady: () => {
      if (!$('hint').textContent.startsWith('Getting ready')) return;
      say('Say “Hey Glint” · Heard only on this device until you say it');
      noted = true;
    },
    onProblem: problem => {
      showHey(false);
      say(problem, problem);
      noted = true;
    },
    onAsleep: () => {
      say('Tap Glint once, and it listens for “Hey Glint” again');
      noted = true;
    }
  });
  focus = new Focus(timer);
  agents = new Agents($('connect-agents'), { server: voiceServer, onNote: note, onChange: checkSessions });
  let glance;
  game = new Game($('chess'), {
    newDialog: $('new-game'), crownDialog: $('crown'), shown: () => pager?.page === table, onFeel: play,
    // Glint would hear it and wonder what it was.
    onSound: name => { if (!talk?.voice && !mic) sound(name); },
    // It keeps an eye on the piece you take and on its own.
    onLook: square => {
      if (pager.page !== table) return;
      const at = centre(square.getBoundingClientRect()), { x, y } = centre(game.seat.getBoundingClientRect());
      api.Look(Math.max(-1, Math.min(1, (at.x - x) / 200)), Math.max(-1, Math.min(1, (at.y - y) / 200)), false);
      clearTimeout(glance);
      glance = setTimeout(() => api.Select('release'), 1200);
    }
  });
  new ResizeObserver(() => pager.draw()).observe(game.seat);
  dots.forEach((dot, index) => dot.onclick = () => index === pager.page ? choose(!choosing()) : pager.go(index));
  // A tap anywhere else puts the menu away.
  document.addEventListener('pointerdown', e => {
    if (choosing() && !e.target.closest('#menu, #pages [aria-current=true], dialog')) choose(false);
  }, true);
  pager = new Pager($('stage'), {
    loop: true, enabled: () => !night && !youtube.playing, size: () => $('screen').clientWidth,
    pages: [touch, $('clock'), $('today'), $('notes'), $('player'), $('youtube'), $('keypad'), $('github'), $('memory'), $('chess')], dots,
    // The face is drawn on a canvas, which slides its own contents.
    onPlace: (index, offset) => index === 0 && (placeFace(offset), true),
    onPage: page => {
      player.shown = page === music;
      calendar.shown = page === clockPage;
      today.shown = page === todayPage;
      // Come back to the song, unless it is still sliding away.
      if (player.shown && $('player').style.visibility === 'hidden') player.home();
      if (page === clockPage && $('clock').style.visibility === 'hidden') calendar.home();
      if (page === todayPage && $('today').style.visibility === 'hidden') today.home();
      youtube.close();
      if (page === video && $('youtube').style.visibility === 'hidden') youtube.home();
      github.shown = page === code;
      if (github.shown && $('github').style.visibility === 'hidden') github.home();
      memory.shown = page === mind;
      if (memory.shown && $('memory').style.visibility === 'hidden') memory.home();
      if (page === pad && $('notes').style.visibility === 'hidden') notes.home();
      keypad.shown = page === keys;
      if (keypad.shown && $('keypad').style.visibility === 'hidden') keypad.home();
      keypad.look();
      game.look();
      memory.look();
      today.look();
      github.look();
      player.tick();
      if ($('hint').classList.contains('resting') || noted) say();
      noted = false;
      if (alerts) showNotice(alerts.current);
      markStar();
    }
  });
  pages = new Pages($('arrange'), Object.fromEntries(Object.entries(views).slice(1).map(([name, page]) => [name, dots[page].getAttribute('aria-label')])), { onChange: arrange });
  arrange();
  $('sort').onclick = () => pages.ask();
  player = new Player($('player'), $('music'), $('stage'), {
    app: document.querySelector('meta[name=glint-spotify]').content, server: voiceServer,
    // Music and Glint's voice must not play at the same time.
    onStart: silence,
    onNote: note
  });
  keypad = new Keypad($('keypad'), $('key'), $('stage'), {
    enabled: () => pager?.page === keys,
    builds: () => github.data?.builds ?? [], playlists: () => player.lists(),
    // Only what you can see is kept up to date.
    onNeeds: needs => {
      today.glanced = needs;
      github.glanced = needs.has('github');
      agents.glanced = needs.has('agents');
      calendar.wanted = needs.has('events') || pager.page === todayPage;
      player.glanced = needs.has('music');
      today.look();
      github.look();
      agents.look();
      player.tick();
    },
    kinds: kinds({
      timer, focus, today, calendar, github, agents, open, player, night: nightOn, talk: voiceServer && toggleTalk, remind: () => notes.ask(),
      alerts: { on: alertsOn, toggle: () => $('bell').click() }, visit: url => window.open(url, '_blank', 'noopener'),
      tell: message => { say(message); noted = true; }
    })
  });
  alerts = new Alerts({
    onChange: showNotice, onNew: alertUp,
    read: now => ({
      events: upcoming(now), going: today.going, reminders: notes.due(now), builds: github.data?.builds ?? null,
      // Sessions can wait until morning too.
      sessions: night ? null : agents.sessions, quiet: focus.on
    })
  });
  // A tap opens what it is about. A swipe up only puts it away, and turns no pages.
  let from, flicked = false;
  notice.onpointerdown = e => {
    e.stopPropagation();
    flicked = false;
    from = e.clientY;
    notice.setPointerCapture(e.pointerId);
  };
  notice.onpointermove = e => {
    if (from == null) return;
    const up = Math.min(0, e.clientY - from);
    if (up < -6) flicked = true;
    notice.style.translate = `0 ${up}px`;
  };
  notice.onpointerup = notice.onpointercancel = e => {
    const away = e.type === 'pointerup' && e.clientY - from < -20;
    from = null;
    notice.style.translate = '';
    if (away) alerts.dismiss();
    // The click comes right after, or not at all.
    setTimeout(() => flicked = false, 30);
  };
  notice.onclick = () => { if (!flicked) openNotice(); };
  $('bell').onclick = () => {
    showAlerts(!alertsOn());
    if (alertsOn()) timer.prepare();
    say(alertsOn() ? 'Glint tells you about reminders, meetings, builds, AI sessions and when to leave' : 'Glint stays quiet');
    noted = true;
    if (alertsOn()) push.offer();
  };
  push = new Push($('push'), { server: voiceServer, onNote: note, onReady: message => { say(message); noted = true; } });
  for (const kind of ['pointerdown', 'keydown']) document.addEventListener(kind, () => touched = performance.now(), true);
  sync = new Sync({
    server: voiceServer, prefer: livelier,
    onChange: kinds => {
      if (kinds.includes('todo')) today.refresh();
      if (kinds.includes('reminder') || kinds.includes('note')) notes.refresh();
      if (kinds.includes('chess')) game.refresh();
    }
  });
  sync.start();
  agents.start();
  showAlerts(localStorage.getItem('glint-alerts') !== 'off');
  push.start();
  // You tapped a notification, which either opened this page or found it open.
  const about = new URLSearchParams(location.search).get('about');
  if (about) {
    history.replaceState(null, '', location.pathname);
    openAbout(about);
  }
  navigator.serviceWorker?.addEventListener('message', ({ data }) => {
    if (!data?.about) return;
    if (bare) faceOnly(false);
    nightOff();
    openAbout(data.about);
  });
  setInterval(checkAlerts, 1000);
  actions = voice({ go: open, timer, calendar, today, youtube, github, memory, notes, game,
    leave: how => {
      if (talk?.voice) talk.finish(how);
      return Boolean(talk?.voice);
    },
    camera: async open => open && !talk?.voice ? 'The camera only works while they talk with you out loud.' : look(open, true) });
  if (new URLSearchParams(location.search).has('state')) visit(music);
  player.returned();
  $('stage').addEventListener('pointerdown', revealExit);
  // The dots of hidden pages are not on the page.
  for (const button of [...document.querySelectorAll('button'), ...dots]) button.disabled = false;
  game.mark();
  for (const button of choices) button.onclick = () => 'feeling' in button.dataset ? show(button.dataset.mood) : act(button.dataset.mood);
  // These two are for watching.
  $('demo').onclick = () => { choose(false); act('demo'); };
  $('chase').onclick = () => { choose(false); act('chase'); };
  $('motion').onclick = () => { reduced = !reduced; options(); update(); };
  $('mic').onclick = () => mic ? micOff() : micOn();
  // Glint can't react in a hidden tab, so don't keep the microphone open there.
  document.addEventListener('visibilitychange', () => { if (document.hidden && mic) micOff(); });
  $('talk').hidden = !voiceServer;
  $('talk').onclick = toggleTalk;
  // Start inside the tap itself, so Safari allows the sound.
  $('ask').querySelector('form').onsubmit = e => {
    if (e.submitter?.value !== 'cancel') talkOn($('passcode').value, spoken);
  };
  $('ask').onclose = () => {
    if (talk) return;
    wanted = false;
    unsend();
    rest();
  };
  $('look').hidden = $('pen').hidden = $('subtitles').hidden = !voiceServer;
  $('look').onclick = () => look(!seeing());
  $('sight').querySelector('.shut').onclick = () => look(false);
  $('sight').querySelector('.turn').onclick = async e => {
    const button = e.currentTarget;
    button.disabled = true;
    const problem = await camera.turn();
    button.disabled = false;
    // You may have closed it meanwhile.
    if (!seeing()) camera.stop();
    else if (problem) {
      see(false);
      say(problem, problem);
    }
  };
  $('pen').onclick = () => write(true);
  $('hey').hidden = !voiceServer;
  $('hey').onclick = () => {
    showHey(!eager);
    say(eager ? 'Getting ready to listen for “Hey Glint”…' : 'Glint no longer listens for its name');
    noted = true;
  };
  if (voiceServer && localStorage.getItem('glint-hey') === 'on') showHey(true);
  $('subtitles').onclick = () => showSubtitles(!document.body.classList.contains('subtitled'));
  showSubtitles(localStorage.getItem('glint-subtitles') !== 'off');
  const pen = $('write').querySelector('input');
  $('write').onsubmit = e => {
    e.preventDefault();
    const text = pen.value.trim();
    if (!text) return;
    pen.value = '';
    send(text);
  };
  $('leave').onclick = () => write(false);
  $('aloud').onclick = () => readAloud(!readsAloud());
  readAloud(localStorage.getItem('glint-aloud') === 'on');
  pen.onkeydown = e => { if (e.key === 'Escape') write(false); };
  document.addEventListener('visibilitychange', () => { if (document.hidden && talk?.ready && talk.voice) talk.stop(); });
  // A written conversation goes on in a hidden tab, but the page may be closed from there.
  document.addEventListener('visibilitychange', () => { if (document.hidden) memory.save(); });
  // The browser lets the screen sleep again when you leave the tab.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && (night || eager)) stayAwake(); });
  document.addEventListener('visibilitychange', attend);
  document.addEventListener('pointerup', () => ear.wake());
  $('full').hidden = !canFill;
  $('full').onclick = () => faceOnly(true);
  $('window').onclick = () => faceOnly(true, false);
  $('dim').onclick = nightOn;
  exit.onclick = () => faceOnly(false);
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && bare) faceOnly(false);
  });

  let dragged = false, woken = false, petted = false, lastTap = -1000;
  // Stroking the face, or resting a finger on it. In night mode Glint sleeps on.
  const press = (part, e) => petted = !night && api.Press(part, e.clientX, e.clientY);
  touch.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    touch.setPointerCapture(e.pointerId);
    down = { x: e.clientX, y: e.clientY, at: e.timeStamp };
    dragged = woken = false;
    press('down', e);
  };
  touch.onpointermove = e => {
    if (!e.isPrimary) return;
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) dragged = true;
    if (down && press('move', e)) pager.release();
    const r = touch.getBoundingClientRect();
    api.Look(2 * (e.clientX - r.left) / r.width - 1, 2 * (e.clientY - r.top) / r.height - 1, true);
    if (e.pointerType === 'mouse') revealExit();
  };
  touch.onpointerleave = () => api.Select('release');
  touch.onpointercancel = e => { press('up', e); down = null; dragged = false; api.Select('release'); };
  touch.onpointerup = e => {
    if (!e.isPrimary) return;
    press('up', e);
    // Chrome now and then sends no click after a swipe, and waking up must always work.
    if (night && down && !dragged) {
      nightOff();
      woken = true;
    }
    // A quick swipe up or down. A slower drag only guides the eyes.
    if (!night && down && !petted && e.timeStamp - down.at < 600) {
      const x = Math.abs(e.clientX - down.x), y = Math.abs(e.clientY - down.y);
      if (y > 50 && y > 1.4 * x) write(!writing(), false);
    }
    down = null;
    if (e.pointerType !== 'mouse') api.Select('release');
  };
  touch.onclick = e => {
    if ((dragged || woken || petted) && e.detail !== 0) return;
    const now = performance.now();
    if (night) nightOff();
    else if (bare && now - lastTap < 350) faceOnly(false);
    else act('tap');
    lastTap = now;
  };
  document.addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.matches('[type=search], [type=text]')) return;
    const key = e.key.toLowerCase();
    if (night) {
      nightOff();
      e.preventDefault();
      return;
    }
    const inner = inside(pager.page);
    if (/^\d$/.test(key)) choices[(Number(key) + 9) % 10].click();
    else if (key === 'arrowleft' || key === 'arrowright') {
      if (e.target.matches('input')) return;
      pager.turn(pager.target + (key === 'arrowleft' ? -1 : 1));
    }
    else if ((key === 'arrowup' || key === 'arrowdown') && inner && !youtube.playing) {
      if (e.target.matches('input')) return;
      inner.turn(inner.target + (key === 'arrowup' ? -1 : 1));
    }
    else if ((key === 'arrowup' || key === 'arrowdown') && pager.page === 0) write(!writing());
    else if (key === 'd') $('demo').click();
    else if (key === 'c') $('chase').click();
    else if (key === 'm') $('motion').click();
    else if (key === 'p') $('sort').click();
    else if (key === 't') $('talk').click();
    else if (key === 'v') $('mic').click();
    else if (key === 'h') $('hey').click();
    else if (key === 's') $('subtitles').click();
    else if (key === 'l') $('look').click();
    else if (key === '/' && voiceServer) write(true);
    // From the window, F goes on to the whole screen.
    else if (key === 'f') faceOnly(!bare || canFill && !document.fullscreenElement);
    else if (key === 'w') faceOnly(!bare, false);
    else if (key === 'n') nightOn();
    else if (key === 'b') $('bell').click();
    else if (key === 'escape') choosing() ? choose(false) : !notice.hidden && !folding ? alerts.dismiss() : seeing() ? look(false) : youtube.playing ? youtube.close() : writing() ? write(false) : bare ? faceOnly(false) : act('Classic');
    else return;
    e.preventDefault();
  });
  options();
  update();
  markStar();
  // The star you waited with jumps down and goes to work.
  star = new Star($('companion'));
  star.put({ ...centre(loading.querySelector('svg').getBoundingClientRect()), size: 20 });
  loading.hidden = true;
  requestAnimationFrame(animate);
}

if (window.wake) wake.began = true;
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
  // The browser may still show an older page without this.
  if (window.wake) wake.failed();
  else {
    loading.querySelector('span').textContent = 'Glint couldn’t start.';
    $('retry').hidden = false;
    $('retry').onclick = () => location.reload();
  }
}
