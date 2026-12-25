// Reminders that reach your devices when Glint is closed. Each message is encrypted so that only the
// device can read it, not the push service that carries it (RFC 8291), and signed with a key that
// Shared makes the first time (RFC 8292). Browser/wwwroot/push.js and sw.js are the other half.
const minute = 60e3, day = 24 * 60 * minute, week = 7 * day;
const late = 60 * minute;  // One that couldn't be sent for this long is dropped. Glint shows it when you open it.
export const mostDevices = 10;

const utf8 = text => new TextEncoder().encode(text);
const join = (...parts) => new Uint8Array(parts.flatMap(part => [...part]));
const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const decode = text => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), letter => letter.charCodeAt(0));

// What a browser gives when you allow notifications. Anything else is refused.
export function device({ subscription, timeZone }) {
  try {
    const { endpoint, keys: { p256dh, auth } } = subscription;
    new Intl.DateTimeFormat('en', { timeZone });
    if (typeof timeZone !== 'string' || endpoint.length > 1000 || new URL(endpoint).protocol !== 'https:') return null;
    return decode(p256dh).length === 65 && decode(auth).length === 16 ? { endpoint, p256dh, auth, timeZone } : null;
  } catch { return null; }
}

const clocks = new Map();
// The time on the wall there, written as if it were UTC.
function wall(at, timeZone) {
  if (!clocks.has(timeZone)) clocks.set(timeZone, new Intl.DateTimeFormat('en', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  const part = Object.fromEntries(clocks.get(timeZone).formatToParts(at).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second) + ((at % 1000) + 1000) % 1000;
}

// So many days later at the same hour, also when the clocks change.
function later(at, days, timeZone) {
  const wanted = wall(at, timeZone) + days * day, usual = at + days * day;
  const moved = usual + wanted - wall(usual, timeZone);
  return wall(moved, timeZone) === wanted ? moved : usual;
}

// The next time after this one, the same as in Browser/wwwroot/notes.js.
export function following(at, repeat, timeZone) {
  if (repeat === 'weekly') return later(at, 7, timeZone);
  do at = later(at, 1, timeZone);
  while (repeat === 'weekdays' && [0, 6].includes(new Date(wall(at, timeZone)).getUTCDay()));
  return at;
}

// When it goes off after a time: due is the latest that has come, and next is the first to come.
export function rings({ at, again, repeat }, after, now, timeZone) {
  const first = again ?? at, found = {};
  // Returns whether there is no need to look further.
  const look = time => {
    if (time > now) found.next = time;
    else if (time > after && time > now - late) found.due = time;
    return time > now;
  };
  if (!repeat) {
    look(first);
    return found;
  }
  // "Again in ten minutes" gives way when the next one comes.
  if (first < following(at, repeat, timeZone) && look(first)) return found;
  const weeks = Math.floor((now - at) / week) - 1;
  let time = weeks > 0 ? later(at, 7 * weeks, timeZone) : at;
  do time = following(time, repeat, timeZone);
  while (!look(time));
  return found;
}

const curve = { name: 'ECDSA', namedCurve: 'P-256' };

export async function newKeys() {
  const { publicKey, privateKey } = await crypto.subtle.generateKey(curve, true, ['sign', 'verify']);
  return { open: encode(await crypto.subtle.exportKey('raw', publicKey)), secret: await crypto.subtle.exportKey('jwk', privateKey) };
}

async function signature({ open, secret }, endpoint, contact) {
  const part = value => encode(utf8(JSON.stringify(value)));
  const text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor((Date.now() + day / 2) / 1000), sub: contact })}`;
  const key = await crypto.subtle.importKey('jwk', secret, curve, false, ['sign']);
  return `vapid t=${text}.${encode(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(text)))}, k=${open}`;
}

async function sealed(text, { p256dh, auth }) {
  const exchange = { name: 'ECDH', namedCurve: 'P-256' }, theirs = decode(p256dh);
  const pair = await crypto.subtle.generateKey(exchange, true, ['deriveBits']);
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const common = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, exchange, false, []) }, pair.privateKey, 256);
  const derive = async (from, salt, info, bytes) => new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', from, 'HKDF', false, ['deriveBits']), bytes * 8));
  const secret = await derive(common, decode(auth), join(utf8('WebPush: info\0'), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await derive(secret, salt, utf8('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await derive(secret, salt, utf8('Content-Encoding: nonce\0'), 12);
  // The 2 marks the last and only piece. Pieces are at most 4096 bytes.
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(utf8(text), [2]));
  return join(salt, [0, 0, 16, 0, ours.length], ours, new Uint8Array(body));
}

// Answers 'sent', 'gone' when the device no longer wants any, 'refused', or 'later' when it is worth another try.
export async function send(to, message, keys, contact) {
  try {
    const response = await fetch(to.endpoint, {
      method: 'POST', body: await sealed(JSON.stringify(message), to), signal: AbortSignal.timeout(10e3),
      headers: {
        Authorization: await signature(keys, to.endpoint, contact), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
        TTL: String(day / 1000), Urgency: 'high'  // Also while the phone sleeps.
      }
    });
    await response.body?.cancel();
    if (response.ok) return 'sent';
    // Never logs the address, because anyone with it could reach the device.
    console.error('A push service answered', response.status);
    if (response.status === 404 || response.status === 410) return 'gone';
    return response.status === 429 || response.status >= 500 ? 'later' : 'refused';
  } catch (error) {
    console.error('A notification could not be sent', error.name);
    return 'later';
  }
}
