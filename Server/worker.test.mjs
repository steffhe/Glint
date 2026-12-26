// Run with: node --test Server/worker.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { Memory } from './worker.js';

const site = 'https://steffhe.github.io';
const env = {
  ALLOWED_ORIGINS: site, MODEL: 'gemini-4-live', GEMINI_API_KEY: 'secret-key', PASSCODE: 'sparkle',
  ATTEMPTS: { limit: async () => ({ success: true }) },
};

async function ask(body, { origin = site, method = 'POST', path = '', use = env, google = () => Response.json({ name: 'auth_tokens/abc' }) } = {}) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => { calls.push({ url, ...options }); return google(url); };
  try {
    const response = await worker.fetch(new Request(`https://voice.example/${path}`, {
      method, headers: { Origin: origin }, body: method === 'POST' ? JSON.stringify(body) : undefined,
    }), use);
    return { response, calls, text: await response.text() };
  } finally {
    globalThis.fetch = original;
  }
}

test('the right passcode gets a locked, short-lived token', async () => {
  const { response, calls, text } = await ask({ passcode: 'sparkle' });
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(text), { token: 'auth_tokens/abc', model: 'gemini-4-live' });
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), site);
  assert.equal(calls[0].headers['x-goog-api-key'], 'secret-key');
  const sent = JSON.parse(calls[0].body);
  assert.equal(sent.bidiGenerateContentSetup.model, 'models/gemini-4-live');
  assert.deepEqual(sent.bidiGenerateContentSetup.sessionResumption, {});
  assert.equal('fieldMask' in sent, false);
  const [tool] = sent.bidiGenerateContentSetup.tools[0].functionDeclarations;
  assert.equal(tool.name, 'show_feeling');
  assert.equal(tool.behavior, 'NON_BLOCKING');
  assert.ok(new Date(sent.newSessionExpireTime) - Date.now() <= 60e3);
});

test('a resumed session keeps its handle', async () => {
  const { calls } = await ask({ passcode: 'sparkle', handle: 'h1' });
  assert.deepEqual(JSON.parse(calls[0].body).bidiGenerateContentSetup.sessionResumption, { handle: 'h1' });
});

test('Gemini gets pictures sharp enough to read, also between sentences', async () => {
  const { generationConfig, realtimeInputConfig } = JSON.parse((await ask({ passcode: 'sparkle' })).calls[0].body).bidiGenerateContentSetup;
  assert.equal(generationConfig.mediaResolution, 'MEDIA_RESOLUTION_HIGH');
  assert.equal(realtimeInputConfig.turnCoverage, 'TURN_INCLUDES_AUDIO_ACTIVITY_AND_ALL_VIDEO');
});

test('a conversation gets shorter after the free limit was reached', async () => {
  const window = async body => JSON.parse((await ask({ passcode: 'sparkle', ...body })).calls[0].body).bidiGenerateContentSetup.contextWindowCompression;
  const usual = await window({}), careful = await window({ careful: true });
  assert.ok(careful.triggerTokens < usual.triggerTokens);
  assert.ok(careful.slidingWindow.targetTokens < careful.triggerTokens);
  assert.deepEqual(await window({ careful: 'yes' }), usual);
});

test('Gemini knows the day and answers in the language it hears', async () => {
  const { calls } = await ask({ passcode: 'sparkle' });
  const { text } = JSON.parse(calls[0].body).bidiGenerateContentSetup.systemInstruction.parts[0];
  assert.match(text, new RegExp(`${new Date().getUTCFullYear()}.* \\(UTC\\)`));
  assert.match(text, /English and Norwegian bokmål/);
});

test('nothing reaches Google without the passcode', async () => {
  for (const body of [{ passcode: 'Sparkle' }, { passcode: '' }, {}, null, { passcode: ['sparkle'] }]) {
    const { response, calls } = await ask(body);
    assert.equal(response.status, 401);
    assert.equal(calls.length, 0);
  }
});

test('other sites, guessing and missing secrets are refused', async () => {
  const cases = [
    [403, { origin: 'https://evil.example' }],
    [429, { use: { ...env, ATTEMPTS: { limit: async () => ({ success: false }) } } }],
    [503, { use: { ...env, PASSCODE: '' } }],
    [405, { method: 'GET' }],
  ];
  for (const [status, options] of cases) {
    const { response, calls } = await ask({ passcode: 'sparkle' }, options);
    assert.equal(response.status, status);
    assert.equal(calls.length, 0);
  }
});

test('Google errors never leak details', async t => {
  t.mock.method(console, 'error', () => {});
  const failed = await ask({ passcode: 'sparkle' }, { google: () => new Response('key secret-key is bad', { status: 400 }) });
  assert.equal(failed.response.status, 502);
  assert.equal(failed.text, '{"error":"gemini"}');
  const limited = await ask({ passcode: 'sparkle' }, { google: () => new Response('', { status: 429 }) });
  assert.equal(limited.text, '{"error":"quota"}');
});

test('a calendar needs the passcode, and its link stays secret', async t => {
  t.mock.method(console, 'error', () => {});
  const link = 'https://calendar.example/private-abc/basic.ics';
  const use = { ...env, GEMINI_API_KEY: '', GOOGLE_CALENDAR: ` ${link}\n`, OUTLOOK_CALENDAR: 'webcal://outlook.example/x.ics' };
  const google = () => new Response('BEGIN:VCALENDAR', { headers: { 'X-Private': link } });
  const get = (body, options) => ask(body, { path: 'events', use, google, ...options });

  const opened = await get({ passcode: 'sparkle', calendar: 'google' });
  assert.equal(opened.text, 'BEGIN:VCALENDAR');
  assert.equal(opened.calls[0].url, link);
  assert.equal(opened.response.headers.get('Cache-Control'), 'no-store');
  assert.equal(opened.response.headers.get('X-Private'), null);
  assert.equal((await get({ passcode: 'sparkle', calendar: 'outlook' })).calls[0].url, 'https://outlook.example/x.ics');

  const guessed = await get({ passcode: 'wrong', calendar: 'google' });
  assert.equal(guessed.response.status, 401);
  assert.equal(guessed.calls.length, 0);
  for (const calendar of ['constructor', 'https://evil.example', undefined]) {
    const { response, calls } = await get({ passcode: 'sparkle', calendar });
    assert.equal(response.status, 404);
    assert.equal(calls.length, 0);
  }
  for (const broken of [() => new Response(link, { status: 404 }), () => { throw new Error(link); }]) {
    const { response, text } = await get({ passcode: 'sparkle', calendar: 'google' }, { google: broken });
    assert.equal(response.status, 502);
    assert.equal(text, '{"error":"calendar"}');
  }
});

test('GitHub needs the passcode, and shows builds and pull requests', async t => {
  t.mock.method(console, 'error', () => {});
  const use = { ...env, GEMINI_API_KEY: '', GITHUB_TOKEN: ' hidden-token\n' };
  const run = (workflow_id, head_sha, status, conclusion) => ({
    workflow_id, head_sha, status, conclusion, display_title: 'Fix it', html_url: `https://github.com/me/a/${workflow_id}`, created_at: '2026-12-23T07:00:00Z',
  });
  const runs = {
    a: [run(1, 'new', 'completed', 'success'), run(2, 'new', 'completed', 'failure'), run(3, 'old', 'in_progress', null)],
    b: [run(1, 'new', 'completed', 'success'), run(1, 'new', 'completed', 'failure'), run(2, 'new', 'queued', null)],
    c: [],
  };
  const pull = (title, more) => ({ title, url: 'https://github.com/me/a/pull/1', isDraft: false, reviewDecision: null, repository: { name: 'a' }, ...more });
  const data = {
    viewer: {
      login: 'me', repositories: { nodes: ['me/a', 'me/b', 'me/c', 'me/refused'].map(nameWithOwner => ({ nameWithOwner })) },
      contributionsCollection: { contributionCalendar: { weeks: [{ contributionDays: [{ date: '2026-12-23', contributionCount: 5, contributionLevel: 'FOURTH_QUARTILE' }] }] } },
    },
    reviews: { nodes: [pull('Theirs'), {}, null] }, mine: { nodes: [pull('Ours', { reviewDecision: 'APPROVED' }), pull('Later', { isDraft: true })] },
  };
  const google = url => {
    if (url.endsWith('/graphql')) return Response.json({ data });
    const found = runs[/me\/(\w+)\//.exec(url)[1]];
    return found ? Response.json({ workflow_runs: found }) : new Response('', { status: 403 });
  };
  const { response, text, calls } = await ask({ passcode: 'sparkle' }, { path: 'github', use, google });
  assert.equal(response.status, 200);
  assert.equal(calls[0].headers.Authorization, 'Bearer hidden-token');
  assert.ok(calls.every(({ url }) => url.startsWith('https://api.github.com/')));
  assert.doesNotMatch(text, /hidden-token/);
  const answer = JSON.parse(text);
  assert.deepEqual(answer.days, [{ date: '2026-12-23', count: 5, level: 4 }]);
  assert.deepEqual(answer.builds.map(({ repo, state }) => [repo, state]), [['a', 'failure'], ['b', 'running']]);
  assert.equal(answer.builds[0].url, 'https://github.com/me/a/2');
  assert.deepEqual(answer.pulls.map(({ title, state }) => [title, state]), [['Theirs', 'review'], ['Ours', 'approved'], ['Later', 'draft']]);

  const guessed = await ask({ passcode: 'wrong' }, { path: 'github', use, google });
  assert.equal(guessed.response.status, 401);
  assert.equal(guessed.calls.length, 0);
  assert.equal((await ask({ passcode: 'sparkle' }, { path: 'github', google })).text, '{"error":"missing"}');
  const refused = await ask({ passcode: 'sparkle' }, { path: 'github', use, google: () => new Response('hidden-token', { status: 401 }) });
  assert.equal(refused.text, '{"error":"github"}');
});

test('searching YouTube needs the passcode, and keeps the key secret', async t => {
  t.mock.method(console, 'error', () => {});
  const use = { ...env, GEMINI_API_KEY: '', YOUTUBE_API_KEY: ' hidden-key\n' };
  const items = [{ id: { videoId: 'dQw4w9WgXcQ' }, snippet: { title: 'Drops &amp; dots' } }, { id: { channelId: 'x' }, snippet: { title: 'A channel' } }];
  const find = (search, options) => ask({ passcode: 'sparkle', search }, { path: 'videos', use, google: () => Response.json({ items }), ...options });

  const { response, text, calls } = await find(' drops & key=x ');
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(text), { videos: [{ video: 'dQw4w9WgXcQ', name: 'Drops &amp; dots' }] });
  const url = new URL(calls[0].url);
  assert.equal(url.host, 'youtube.googleapis.com');
  assert.equal(url.searchParams.get('q'), 'drops & key=x');
  assert.equal(url.searchParams.get('videoEmbeddable'), 'true');
  assert.equal(url.searchParams.has('key'), false);
  assert.equal(calls[0].headers['x-goog-api-key'], 'hidden-key');

  const guessed = await ask({ passcode: 'wrong', search: 'x' }, { path: 'videos', use });
  assert.equal(guessed.response.status, 401);
  assert.equal(guessed.calls.length, 0);
  for (const search of ['  ', undefined, ['x']]) {
    const empty = await find(search);
    assert.equal(empty.response.status, 400);
    assert.equal(empty.calls.length, 0);
  }
  assert.equal((await find('x', { use: env })).text, '{"error":"missing"}');
  const refuse = (status, reason) => () => Response.json({ error: { message: 'hidden-key', errors: [{ reason }] } }, { status });
  assert.equal((await find('x', { google: refuse(403, 'quotaExceeded') })).text, '{"error":"quota"}');
  assert.equal((await find('x', { google: refuse(400, 'badRequest') })).text, '{"error":"youtube"}');
  assert.equal((await find('x', { google: () => new Response('hidden-key', { status: 500 }) })).text, '{"error":"youtube"}');
});

test('your devices get the Spotify Client ID with the passcode', async t => {
  t.mock.method(console, 'error', () => {});
  const app = '0123456789abcdef0123456789ABCDEF';
  const find = (id, passcode = 'sparkle') => ask({ passcode }, { path: 'spotify', use: { ...env, GEMINI_API_KEY: '', SPOTIFY_CLIENT_ID: id } });
  const { response, text, calls } = await find(` ${app}\n`);
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(text), { app });
  assert.equal(calls.length, 0);
  const guessed = await find(app, 'wrong');
  assert.equal(guessed.response.status, 401);
  assert.doesNotMatch(guessed.text, /0123/);
  for (const id of [undefined, ' ']) assert.equal((await find(id)).text, '{"error":"missing"}');
  assert.equal((await find('pasted wrong')).text, '{"error":"spotify"}');
});

// Stands in for Cloudflare's storage.
function remembering() {
  const kept = new Map();
  const store = new Memory({ storage: { get: async key => structuredClone(kept.get(key)), put: async (key, value) => void kept.set(key, structuredClone(value)) } });
  return { ...env, NOTES_MODELS: 'small spare', MEMORY: { idFromName: name => name, get: () => ({ fetch: (url, options) => store.fetch(new Request(url, options)) }) } };
}
const noted = answer => () => Response.json({ candidates: [{ content: { parts: [{ text: 'Hm.', thought: true }, { text: JSON.stringify(answer) }] } }] });

test('Glint remembers, and forgets for good', async t => {
  t.mock.method(console, 'error', () => {});
  const use = remembering();
  const memory = async (body, options) => {
    const { text, response, calls } = await ask({ passcode: 'sparkle', ...body }, { path: 'memory', use, ...options });
    return { ...JSON.parse(text), status: response.status, calls };
  };
  const texts = ({ notes }) => notes.map(({ text }) => text);
  assert.deepEqual((await memory({})).notes, []);
  assert.equal((await memory({ remember: ' Heter\n Steffen ' })).number, 1);
  assert.deepEqual(texts(await memory({ remember: 'heter steffen' })), ['Heter Steffen']);
  assert.equal((await memory({ remember: ' ' })).status, 400);

  // A conversation gives facts and one line, and a changed fact replaces the old one.
  const conversation = [{ who: 'you', text: 'Jeg heter Stefan og liker kaffe' }, { who: 'glint', text: 'Hei!' }, { who: 'system', text: 'x' }, null];
  const learned = await memory({ conversation, chapter: 'a' }, { google: noted({ learned: [{ text: 'Heter Stefan', replaces: 1 }, { text: 'Liker kaffe', replaces: 99 }], talk: 'Snakket om kaffe.' }) });
  assert.deepEqual(texts(learned), ['Heter Stefan', 'Liker kaffe', 'Snakket om kaffe.']);
  assert.equal(learned.notes.some(note => 'chapter' in note), false);
  assert.match(learned.calls[0].url, /models\/small:generateContent$/);
  const sent = JSON.parse(JSON.parse(learned.calls[0].body).contents[0].parts[0].text);
  assert.deepEqual(sent.conversation, ['Person: Jeg heter Stefan og liker kaffe', 'Glint: Hei!']);
  assert.deepEqual(sent.notes, [{ number: 1, text: 'Heter Steffen' }]);
  // A model without any free requests left hands over to the next, but a broken request does not.
  const spare = status => url => url.includes('/small:') ? new Response('', { status }) : noted({ learned: [], talk: '' })();
  assert.deepEqual((await memory({ conversation }, { google: spare(429) })).calls.map(({ url }) => /models\/(\w+)/.exec(url)[1]), ['small', 'spare']);
  assert.equal((await memory({ conversation }, { google: spare(400) })).calls.length, 1);
  // The same conversation, going on.
  const more = await memory({ conversation, chapter: 'a' }, { google: noted({ learned: [], talk: 'Snakket om kaffe og te.' }) });
  assert.equal(JSON.parse(JSON.parse(more.calls[0].body).contents[0].parts[0].text).summary_so_far, 'Snakket om kaffe.');
  assert.deepEqual(texts(more), ['Heter Stefan', 'Liker kaffe', 'Snakket om kaffe og te.']);

  // Every conversation starts with the notes.
  const { calls } = await ask({ passcode: 'sparkle' }, { use });
  const setup = JSON.parse(calls[0].body).bidiGenerateContentSetup;
  assert.match(setup.systemInstruction.parts[0].text, /\[1\] Heter Stefan\n\[2\] Liker kaffe\n[^]*\[3\] .*: Snakket om kaffe og te\./);
  assert.deepEqual(setup.inputAudioTranscription, {});

  // What you delete while a summary is under way stays deleted.
  let forgetting;
  const late = await memory({ conversation, chapter: 'b' }, { google: async () => {
    forgetting = await (await use.MEMORY.get().fetch('https://memory/', { method: 'POST', body: '{"forget":[2]}' })).json();
    return noted({ learned: [{ text: 'Liker kaffe' }], talk: 'Kaffe igjen.' })();
  } });
  assert.equal(forgetting.forgot, 1);
  assert.deepEqual(texts(late), ['Heter Stefan', 'Snakket om kaffe og te.']);
  assert.equal((await memory({ forget: [99] })).forgot, 0);
  assert.deepEqual((await memory({ forget: 'all' })).notes, []);
  assert.equal((await memory({ remember: 'Ny' })).number, 4, 'Numbers are never used again');
});

test('the memory needs the passcode, has a limit and survives a bad answer', async t => {
  const errors = t.mock.method(console, 'error', () => {});
  const use = remembering();
  const guessed = await ask({ passcode: 'wrong', forget: 'all' }, { path: 'memory', use });
  assert.equal(guessed.response.status, 401);
  assert.equal((await ask({ passcode: 'sparkle' }, { path: 'memory' })).text, '{"error":"missing"}');
  const conversation = [{ who: 'you', text: 'En hemmelighet' }];
  for (const google of [() => new Response('secret-key', { status: 429 }), () => Response.json({}), noted('nonsense'),
    () => Response.json({ candidates: [{ content: { parts: [{ text: 'En hemmelighet' }] } }] })]) {
    const { text } = await ask({ passcode: 'sparkle', conversation }, { path: 'memory', use, google });
    assert.ok(text === '{"error":"memory"}' || text === '{"notes":[]}', text);
  }
  assert.doesNotMatch(JSON.stringify(errors.mock.calls.map(call => call.arguments)), /hemmelighet|secret-key/);
  for (let i = 0; i < 45; i++) await ask({ passcode: 'sparkle', remember: `Fact ${i}` }, { path: 'memory', use });
  assert.equal((await ask({ passcode: 'sparkle', remember: 'One more' }, { path: 'memory', use })).text, '{"error":"full"}');
  for (let i = 0; i < 14; i++) await ask({ passcode: 'sparkle', conversation, chapter: `c${i}` }, { path: 'memory', use, google: noted({ learned: [], talk: `Talk ${i}` }) });
  const { notes } = JSON.parse((await ask({ passcode: 'sparkle' }, { path: 'memory', use })).text);
  assert.deepEqual(notes.filter(({ kind }) => kind === 'talk').map(({ text }) => text), Array.from({ length: 12 }, (_, i) => `Talk ${i + 2}`));
  // Glint still talks when its memory is broken.
  const broken = await ask({ passcode: 'sparkle' }, { use: { ...use, MEMORY: { idFromName: () => 1, get: () => ({ fetch: async () => { throw new Error('down'); } }) } } });
  assert.equal(broken.response.status, 200);
});

test('browsers may ask first', async () => {
  const { response } = await ask(null, { method: 'OPTIONS' });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('Access-Control-Allow-Headers'), 'Content-Type');
});
