#!/usr/bin/env node
// Tells Glint how your AI coding sessions are doing: working, done or waiting for you.
//
//   node glint-helper.mjs           sets it up, and can be run again at any time
//   node glint-helper.mjs remove    takes everything away again
//
// Claude Code, Codex and Copilot run it through their hooks. It sends the tool's name, the folder's name
// and the state to your own Worker. What you and the tools write never leaves your computer.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const site = 'https://steffhe.github.io';
const server = process.env.GLINT_SERVER || 'https://glint-voice.steffenhelgeland.workers.dev/';
const home = process.env.GLINT_HOME || join(homedir(), '.glint');
const helper = join(home, 'helper.mjs'), config = join(home, 'config.json'), sessions = join(home, 'sessions');
const windows = platform() === 'win32', day = 86400e3;

const read = file => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };
// Written beside it first, so nobody reads half a file.
function write(file, text, mode) {
  mkdirSync(dirname(file), { recursive: true });
  // A settings file may be a link to where you really keep it.
  const place = existsSync(file) ? realpathSync(file) : file, fresh = `${place}.${process.pid}.tmp`;
  writeFileSync(fresh, text, { mode: mode ?? (existsSync(place) ? statSync(place).mode & 0o777 : 0o644) });
  renameSync(fresh, place);
}

// What an event says about its session: a new state, 'asks' for a question that may still answer itself, or null.
export function meaning(tool, event, input = {}) {
  const type = input.notification_type ?? input.notificationType;
  switch (event[0].toLowerCase() + event.slice(1)) {
    case 'userPromptSubmit': case 'userPromptSubmitted': return 'working';
    case 'postToolBatch': case 'postToolUse': case 'postToolUseFailure': return 'resumed';
    // Claude shows its questions and plans as tools. They wait as soon as they are used.
    case 'preToolUse': return 'waiting';
    // Codex only asks here when it needs you. The other two may still decide by themselves, and notify you if not.
    case 'permissionRequest': return tool === 'codex' ? 'waiting' : 'asks';
    case 'notification':
      if (['permission_prompt', 'elicitation_dialog', 'elicitation_url_dialog', 'agent_needs_input'].includes(type)) return 'waiting';
      return type === 'idle_prompt' ? 'done' : null;
    case 'elicitationResult': return 'resumed';
    // An error stopped it, such as a usage limit, and it won't go on by itself.
    case 'stopFailure': return 'waiting';
    case 'stop': case 'agentStop': case 'interrupt': return 'done';
    case 'sessionEnd': return 'ended';
  }
  return null;
}

// The session after an event, or null if nothing is new.
export function next(before, tool, event, input, now) {
  const said = meaning(tool, event, input), agent = input.agent_id ?? '';
  if (!said) return null;
  // A helper of the session that stops doesn't stop the session.
  if (agent && ['done', 'ended', 'working'].includes(said)) return null;
  if (said === 'asks') return before ? { ...before, asker: agent } : null;
  if (said === 'resumed') {
    // Others in the same session may be busy while one of them waits for you.
    if (!before || before.state !== 'waiting' || (before.asker ?? agent) !== agent) return null;
    return { state: 'working', at: now };
  }
  if (said === 'ended' && !before) return null;
  if (said === 'waiting') {
    if (before?.state === 'waiting') return null;
    return { state: said, at: now, asker: input.agent_id ?? before?.asker ?? (/^notification$/i.test(event) ? undefined : '') };
  }
  return before?.state === said ? null : { state: said, at: now };
}

// The name of the repository's folder, wherever in it you are.
export function project(cwd) {
  if (!cwd || cwd === homedir()) return 'Home';
  for (let folder = cwd; folder !== dirname(folder); folder = dirname(folder))
    if (existsSync(join(folder, '.git'))) return folder === homedir() ? basename(cwd) : basename(folder).slice(0, 60);
  return basename(cwd).slice(0, 60) || 'Home';
}

async function post(body) {
  const response = await fetch(new URL('agents', server), {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: site }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000)
  });
  return { status: response.status, ...await response.json().catch(() => ({})) };
}

// A tool runs this at every turn, so it only looks at what is new. Sending happens on its own, and the tool never waits for it.
async function hook(tool, named) {
  let text = '';
  for await (const part of process.stdin) text += part;
  const input = JSON.parse(text), event = named ?? input.hook_event_name, session = input.session_id ?? input.sessionId;
  if (!event || !session) return;
  const id = createHash('sha256').update(`${tool} ${session}`).digest('hex').slice(0, 32), file = join(sessions, `${id}.json`);
  const before = read(file), after = next(before?.state === 'ended' ? null : before, tool, event, input, Date.now());
  if (!after) return;
  write(file, JSON.stringify({ ...after, tool, project: before?.project ?? project(input.cwd) }));
  if (after.state !== before?.state)
    spawn(process.execPath, [fileURLToPath(import.meta.url), 'send', id], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

// Sends the newest state, also if another one came in the meantime.
async function send(id) {
  const { key } = read(config) ?? {}, file = join(sessions, `${id}.json`);
  if (!key || !/^[0-9a-f]{32}$/.test(id)) return;
  for (const wait of [0, 3, 15, 60]) {
    await new Promise(done => setTimeout(done, wait * 1000));
    const { tool, project, state, at } = read(file) ?? {};
    if (!state) return;
    const { status } = await post({ key, report: { id, tool, project, state, at } }).catch(() => ({}));
    if (status === 200 && state === 'ended') rmSync(file, { force: true });
    if (status === 200 || status === 400 || status === 401) break;
  }
  for (const name of readdirSync(sessions)) {
    const old = join(sessions, name);
    if (Date.now() - (statSync(old, { throwIfNoEntry: false })?.mtimeMs ?? Infinity) > 2 * day) rmSync(old, { force: true });
  }
}

// The Node you started this with, by a name that survives an update of it.
function node() {
  const name = windows ? 'node.exe' : 'node', own = realpathSync(process.execPath);
  const stays = (process.env.PATH ?? '').split(delimiter).filter(folder => folder && !/multishell/.test(folder)).map(folder => join(folder, name))
    .find(file => { try { return realpathSync(file) === own; } catch { return false; } });
  return stays ?? process.execPath;
}

const ours = handler => JSON.stringify(handler).includes(JSON.stringify(helper).slice(1, -1));
// Takes Glint's hooks out of a file, and leaves everything else as it was.
export function without(settings, mine = ours) {
  const hooks = Object.fromEntries(Object.entries(settings.hooks ?? {}).map(([event, groups]) => [event, !Array.isArray(groups) ? groups
    : groups.map(group => Array.isArray(group?.hooks) && group.hooks.some(mine) ? { ...group, hooks: group.hooks.filter(each => !mine(each)) } : group)
      .filter(group => !Array.isArray(group?.hooks) || group.hooks.length)]).filter(([, groups]) => !Array.isArray(groups) || groups.length));
  const { hooks: _, ...rest } = settings;
  return Object.keys(hooks).length ? { ...rest, hooks } : rest;
}
export function withHooks(settings, events, handler, mine = ours) {
  const clean = without(settings, mine), hooks = { ...clean.hooks };
  for (const [event, matcher] of Object.entries(events)) hooks[event] = [...hooks[event] ?? [], { ...matcher && { matcher }, hooks: [handler] }];
  return { ...clean, hooks };
}

const claudeEvents = {
  UserPromptSubmit: '', PreToolUse: 'AskUserQuestion|ExitPlanMode', PermissionRequest: '', PostToolBatch: '', ElicitationResult: '',
  Notification: 'permission_prompt|elicitation_dialog|elicitation_url_dialog|agent_needs_input|idle_prompt', Stop: '', StopFailure: '', Interrupt: '', SessionEnd: ''
};
const codexEvents = { UserPromptSubmit: '', PermissionRequest: '', PostToolUse: '', Stop: '', Interrupt: '', SessionEnd: '' };
const copilotEvents = ['userPromptSubmitted', 'permissionRequest', 'notification', 'postToolUse', 'postToolUseFailure', 'agentStop', 'sessionEnd'];

const places = {
  claude: { name: 'Claude Code', folder: process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), file: 'settings.json' },
  codex: { name: 'Codex', folder: process.env.CODEX_HOME || join(homedir(), '.codex'), file: 'hooks.json' },
  copilot: { name: 'Copilot', folder: process.env.COPILOT_HOME || join(homedir(), '.copilot'), file: join('hooks', 'glint.json') }
};

function install(tool) {
  const { folder, file: name } = places[tool], file = join(folder, name), program = node();
  // Both cmd and PowerShell understand this one. The installer for Windows puts node on the path.
  const line = more => `"${program}" "${helper}" ${more}`, windowsLine = more => `node "${helper}" ${more}`;
  if (tool === 'copilot') return write(file, `${JSON.stringify({
    version: 1,
    hooks: Object.fromEntries(copilotEvents.map(event => [event, [{ type: 'command', bash: line(`copilot ${event}`), powershell: windowsLine(`copilot ${event}`), timeoutSec: 10 }]]))
  }, null, 2)}\n`);
  const handler = tool === 'claude' ? { type: 'command', command: program, args: [helper, 'claude'], timeout: 10 }
    : { type: 'command', command: line('codex'), commandWindows: windowsLine('codex'), timeout: 3 };
  change(file, settings => withHooks(settings, tool === 'claude' ? claudeEvents : codexEvents, handler));
}

function change(file, edit) {
  let settings = {};
  if (existsSync(file)) {
    try { settings = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '') || '{}'); } catch { throw new Error(`${file} is not valid JSON, so it was left alone.`); }
    const copy = `${file}.before-glint`;
    if (!existsSync(copy)) copyFileSync(file, copy);
  }
  write(file, `${JSON.stringify(edit(settings), null, 2)}\n`);
}

function askSecret(question) {
  return new Promise(resolve => {
    const lines = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
    const print = lines._writeToOutput?.bind(lines);
    lines.question(question, answer => {
      lines.close();
      if (process.stdin.isTTY) console.log();
      resolve(answer.trim());
    });
    // What you type stays off the screen.
    if (process.stdin.isTTY && print) lines._writeToOutput = text => { if (text.includes(question)) print(question); };
  });
}

async function setup() {
  const found = Object.keys(places).filter(tool => existsSync(places[tool].folder));
  if (!found.length) throw new Error('Found neither Claude Code, Codex nor Copilot. Start one of them once, then run this again.');
  const passcode = await askSecret('Glint’s passcode (it stays hidden): ');
  const key = createHash('sha256').update(`glint-agents ${passcode}`).digest('hex');
  const { status } = await post({ key, hello: true }).catch(() => ({}));
  if (status !== 200) throw new Error({ 401: 'That passcode didn’t work.', 404: 'Your Worker is too old for this. Deploy it again.', 429: 'Too many tries. Wait a minute.' }[status] ?? 'Couldn’t reach Glint’s Worker.');

  // Run straight from the web, the program is in its own address.
  const { url } = import.meta, code = url.startsWith('data:') ? decodeURIComponent(url.slice(url.indexOf(',') + 1)) : readFileSync(fileURLToPath(url), 'utf8');
  write(helper, code);
  write(config, JSON.stringify({ key }), 0o600);
  if (!windows) chmodSync(config, 0o600);
  mkdirSync(sessions, { recursive: true });
  for (const tool of found) {
    try {
      install(tool);
      console.log(`✓ ${places[tool].name}`);
    } catch (error) {
      console.log(`✗ ${places[tool].name}: ${error.message}`);
      process.exitCode = 1;
    }
  }
  console.log('\nDone. Sessions show up in Glint from your next message in them. Restart the ones that are open.');
  if (found.includes('codex')) console.log('Codex asks about new hooks the next time you start it. Choose to trust them.');
  console.log(`To take it away again: node "${helper}" remove`);
}

function remove() {
  for (const tool of ['claude', 'codex']) {
    const file = join(places[tool].folder, places[tool].file);
    if (!existsSync(file) || !readFileSync(file, 'utf8').includes(JSON.stringify(helper).slice(1, -1))) continue;
    change(file, settings => without(settings));
  }
  rmSync(join(places.copilot.folder, places.copilot.file), { force: true });
  rmSync(home, { recursive: true, force: true });
  console.log('Glint no longer hears from this computer.');
}

const { url } = import.meta, [, started, what, more] = process.argv;
if (url.startsWith('data:') || started && existsSync(started) && url === pathToFileURL(realpathSync(started)).href) {
  if (Object.hasOwn(places, what ?? '')) await hook(what, more).catch(() => {});  // A tool must never notice that Glint has a problem.
  else if (what === 'send') await send(more).catch(() => {});
  else try {
    await (what === 'remove' ? remove : setup)();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
