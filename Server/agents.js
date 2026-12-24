// How your AI coding sessions are doing. The helper on your computer (Browser/wwwroot/glint-helper.mjs)
// reports, and every device with the passcode can look. Only the state is kept, never what was said.
const hour = 3600e3, most = 40;
const tools = ['claude', 'codex', 'copilot'];
// A terminal that is closed the hard way never says goodbye, so what has been silent for long is forgotten.
const longest = { working: 3 * hour, waiting: 12 * hour, done: 12 * hour };

// The helper keeps this instead of the passcode. It can report, but not read anything.
export const reportKey = async passcode => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`glint-agents ${passcode}`)))]
  .map(byte => byte.toString(16).padStart(2, '0')).join('');

const valid = ({ id, tool, project, state, at }) => typeof id === 'string' && /^[\w-]{1,60}$/.test(id) && tools.includes(tool)
  && typeof project === 'string' && Boolean(project.trim()) && project.length <= 60 && (Object.hasOwn(longest, state) || state === 'ended') && Number.isFinite(at);

// A Durable Object: one small store that handles one change at a time.
export class Agents {
  constructor({ storage }) { this.storage = storage; }

  async fetch(request) {
    const { hello, report, clear } = await request.json(), now = Date.now();
    const agents = await this.storage.get('agents') ?? { linked: false, sessions: [] };
    const before = JSON.stringify(agents);
    agents.sessions = agents.sessions.filter(({ state, heard }) => now - heard < longest[state]);
    if (hello || report) agents.linked = true;
    if (report) this.change(agents, report, now);
    // One that went back to work while you put it away stays.
    if (typeof clear === 'string') agents.sessions = agents.sessions.filter(({ id, state }) => id !== clear || state !== 'done');
    if (JSON.stringify(agents) !== before) await this.storage.put('agents', agents);
    return Response.json({
      linked: agents.linked, now,
      sessions: agents.sessions.map(({ id, tool, project, state, since }) => ({ id, tool, project, state, since }))
    });
  }

  // Reports can overtake each other, so each carries the computer's own time.
  change(agents, { id, tool, project, state, at }, now) {
    const { sessions } = agents, session = sessions.find(each => each.id === id);
    if (session && at < session.at) return;
    if (state === 'ended') agents.sessions = sessions.filter(each => each !== session);
    else if (session) Object.assign(session, { project, at, heard: now }, session.state !== state && { state, since: now });
    else {
      sessions.push({ id, tool, project, state, at, since: now, heard: now });
      if (sessions.length > most) sessions.splice(sessions.indexOf(sessions.reduce((a, b) => b.heard < a.heard ? b : a)), 1);
    }
  }
}

// Null if the report makes no sense.
export async function agents(env, { hello, report, clear }) {
  if (report !== undefined && (report === null || typeof report !== 'object' || !valid(report))) return null;
  const response = await env.AGENTS.get(env.AGENTS.idFromName('glint')).fetch('https://agents/', { method: 'POST', body: JSON.stringify({ hello: hello === true, report, clear }) });
  if (!response.ok) throw new Error(`The storage for sessions answered ${response.status}`);
  return response.json();
}
