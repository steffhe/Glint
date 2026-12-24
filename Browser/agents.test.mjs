// Run with: npm test --prefix Server
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Agents, named } from './wwwroot/agents.js';
import { next, project, withHooks, without } from './wwwroot/glint-helper.mjs';
import worker, { Agents as Store } from '../Server/worker.js';

const site = 'https://steffhe.github.io';
function server() {
  const kept = new Map(), store = new Store({ storage: { get: async key => structuredClone(kept.get(key)), put: async (key, value) => { kept.set(key, structuredClone(value)); } } });
  const env = {
    ALLOWED_ORIGINS: site, PASSCODE: 'sparkle', ATTEMPTS: { limit: async () => ({ success: true }) },
    AGENTS: { idFromName: name => name, get: () => ({ fetch: (url, options) => store.fetch(new Request(url, options)) }) }
  };
  return body => worker.fetch(new Request('https://voice.example/agents', { method: 'POST', headers: { Origin: site }, body: JSON.stringify(body) }), env);
}
const run = (tool, events) => events.reduce(([session, states], [event, input = {}], index) => {
  const after = next(session, tool, event, input, index);
  return after ? [after, after.state === session?.state ? states : [...states, after.state]] : [session, states];
}, [null, []])[1].join(' ');

test('A session works, waits for you and gets done', () => {
  assert.equal(run('claude', [
    ['UserPromptSubmit'], ['PostToolBatch'], ['PermissionRequest'], ['Notification', { notification_type: 'permission_prompt' }], ['PostToolBatch'],
    ['PreToolUse', { tool_name: 'AskUserQuestion' }], ['PostToolBatch'], ['Notification', { notification_type: 'auth_success' }], ['Stop'],
    ['Notification', { notification_type: 'idle_prompt' }], ['SessionEnd']
  ]), 'working waiting working waiting working done ended');
  assert.equal(run('codex', [['UserPromptSubmit'], ['PermissionRequest'], ['PostToolUse'], ['Interrupt'], ['SessionEnd']]), 'working waiting working done ended');
  assert.equal(run('copilot', [['userPromptSubmitted'], ['permissionRequest'], ['postToolUse'], ['notification', { notification_type: 'permission_prompt' }], ['postToolUse'], ['agentStop']]),
    'working waiting working done');
  // One you never wrote in is no news, and neither is a helper of its own that finishes.
  assert.equal(run('claude', [['SessionEnd']]), '');
  assert.equal(run('claude', [['UserPromptSubmit'], ['Stop', { agent_id: 'x' }]]), 'working');
});

test('Busy helpers in a session don’t hide that it needs you', () => {
  const asked = [['UserPromptSubmit'], ['PermissionRequest', { agent_id: 'x' }], ['Notification', { notification_type: 'permission_prompt' }]];
  assert.equal(run('claude', [...asked, ['PostToolBatch', { agent_id: 'y' }], ['PostToolBatch']]), 'working waiting');
  assert.equal(run('claude', [...asked, ['PostToolBatch', { agent_id: 'x' }]]), 'working waiting working');
});

test('Your own hooks and settings survive, also when it is set up twice', () => {
  const own = { hooks: [{ type: 'command', command: 'say done' }] }, settings = { model: 'opus', hooks: { Stop: [own] } };
  const glint = { type: 'command', command: 'glint' }, mine = ({ command }) => command === 'glint';
  const once = withHooks(settings, { Stop: '', PreToolUse: 'A|B' }, glint, mine);
  assert.deepEqual(once.hooks, { Stop: [own, { hooks: [glint] }], PreToolUse: [{ matcher: 'A|B', hooks: [glint] }] });
  assert.deepEqual(withHooks(once, { Stop: '', PreToolUse: 'A|B' }, glint, mine), once);
  assert.deepEqual(without(once, mine), settings);
  assert.deepEqual(without(withHooks({}, { Stop: '' }, glint, mine), mine), {});
});

test('The helper can only report, and the passcode shows the sessions', async () => {
  const ask = server(), { reportKey } = await import('../Server/agents.js'), key = await reportKey('sparkle');
  const look = async more => (await ask({ passcode: 'sparkle', ...more })).json();
  assert.equal((await look()).linked, false);
  const report = { id: 'one', tool: 'claude', project: 'Glint', state: 'working', at: 5 };
  assert.deepEqual(await (await ask({ key, report })).json(), { ok: true });
  assert.equal((await ask({ key: 'wrong', report })).status, 401);
  for (const wrong of [{ tool: 'other' }, { state: 'toString' }, { project: '' }, { project: 'x'.repeat(61) }, { at: 'now' }])
    assert.equal((await ask({ key, report: { ...report, ...wrong } })).status, 400);
  // One that was held up on the way doesn't count.
  await ask({ key, report: { ...report, state: 'waiting', at: 3 } });
  const { linked, sessions } = await look();
  assert.deepEqual([linked, sessions.length, sessions[0].state], [true, 1, 'working']);
  assert.equal((await look({ clear: 'one' })).sessions.length, 1);
  await ask({ key, report: { ...report, state: 'done', at: 6 } });
  assert.equal((await look({ clear: 'one' })).sessions.length, 0);
  await ask({ key, report: { ...report, at: 7 } });
  await ask({ key, report: { ...report, state: 'ended', at: 8 } });
  assert.equal((await look()).sessions.length, 0);
});

test('What has been silent for long is forgotten', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  const ask = server(), key = await (await import('../Server/agents.js')).reportKey('sparkle');
  for (const state of ['working', 'done']) await ask({ key, report: { id: state, tool: 'codex', project: 'Glint', state, at: 1 } });
  t.mock.timers.tick(4 * 3600e3);
  assert.deepEqual((await (await ask({ passcode: 'sparkle' })).json()).sessions.map(({ id }) => id), ['done']);
});

test('Glint asks once by itself, and goes on when a computer has reported', async () => {
  let asked = 0, linked = false;
  const agents = new Agents(null, {
    server: 'https://voice.example/', store: { getItem: () => 'sparkle', removeItem() {} }, onChange() {}, hidden: () => false,
    ask: async () => (asked++, Response.json({ linked, now: Date.now(), sessions: [] }))
  });
  agents.watched = true;
  const later = async () => agents.look(Date.now() + 3600e3);
  await later();
  await later();
  assert.equal(asked, 1);
  agents.glanced = linked = true;
  await later();
  agents.glanced = false;
  await later();
  assert.equal(asked, 3);
  agents.watched = false;
  await later();
  assert.equal(asked, 3);
});

test('Sessions in the same place get a number', () => {
  const session = (tool, project) => ({ tool, project });
  assert.deepEqual(named([session('claude', 'A'), session('codex', 'A'), session('claude', 'A')]).map(({ name }) => name), ['A', 'A', 'A 2']);
});

test('The helper sets itself up, reports and removes itself', async t => {
  const home = mkdtempSync(join(tmpdir(), 'glint-')), at = (...parts) => join(home, ...parts), ask = server();
  const listener = createServer(async (request, response) => {
    let body = '';
    for await (const part of request) body += part;
    const answer = await ask(JSON.parse(body));
    assert.equal(request.headers.origin, site);
    response.writeHead(answer.status).end(await answer.text());
  });
  await new Promise(done => listener.listen(0, '127.0.0.1', done));
  t.after(() => {
    listener.close();
    rmSync(home, { recursive: true, force: true });
  });
  const start = (args, input) => new Promise(done => {
    const child = spawn(process.execPath, args, {
      env: {
        PATH: process.env.PATH, HOME: home, USERPROFILE: home, GLINT_SERVER: `http://127.0.0.1:${listener.address().port}/`
      }
    });
    let out = '';
    child.stdout.on('data', part => out += part);
    child.stderr.on('data', part => out += part);
    child.on('close', code => done({ code, out }));
    child.stdin.end(input);
  });
  const source = fileURLToPath(new URL('./wwwroot/glint-helper.mjs', import.meta.url)), saved = file => JSON.parse(readFileSync(at(file), 'utf8'));
  assert.equal((await start([source], 'sparkle\n')).code, 1);  // None of the three is here.
  for (const folder of ['.claude', '.codex', '.copilot', 'work/Capshots/.git', 'work/Capshots/Assets']) mkdirSync(at(folder), { recursive: true });
  writeFileSync(at('.claude/settings.json'), '{"model":"opus"}');
  assert.match((await start([source], 'wrong\n')).out, /didn’t work/);
  assert.equal(existsSync(at('.glint')), false);
  // The way the page tells you to start it.
  const code = `import('data:text/javascript,'+encodeURIComponent(require('fs').readFileSync(${JSON.stringify(source)},'utf8')))`;
  const { code: ended, out } = await start(['-e', code], 'sparkle\n');
  assert.equal(ended, 0, out);
  assert.equal(readFileSync(at('.glint/helper.mjs'), 'utf8'), readFileSync(source, 'utf8'));
  assert.ok(!readFileSync(at('.glint/config.json'), 'utf8').includes('sparkle'));
  const { command, args } = saved('.claude/settings.json').hooks.Stop[0].hooks[0];
  assert.ok(existsSync(command));
  assert.ok(saved('.codex/hooks.json').hooks.PermissionRequest && saved('.copilot/hooks/glint.json').hooks.agentStop);

  const answer = await start(args, JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's', cwd: at('work/Capshots/Assets'), prompt: 'secret' }));
  // Anything printed here would end up in the conversation.
  assert.deepEqual(answer, { code: 0, out: '' });
  assert.deepEqual(await start(args, 'nonsense'), { code: 0, out: '' });
  let sessions = [];
  for (let tries = 0; tries < 50 && !sessions.length; tries++) {
    await new Promise(done => setTimeout(done, 100));
    ({ sessions } = await (await ask({ passcode: 'sparkle' })).json());
  }
  assert.deepEqual([sessions[0]?.tool, sessions[0]?.project, sessions[0]?.state], ['claude', 'Capshots', 'working']);
  assert.equal(project(at('work/Capshots/Assets')), 'Capshots');

  await start([at('.glint/helper.mjs'), 'remove']);
  assert.deepEqual(saved('.claude/settings.json'), { model: 'opus' });
  assert.ok(!existsSync(at('.glint')) && !existsSync(at('.copilot/hooks/glint.json')));
});
