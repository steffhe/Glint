// Trades a passcode for a short-lived Gemini Live token, so the API key never
// reaches the browser. Audio goes straight from the page to Google, not through here.
// The same passcode opens the calendars, whose private links stay here too.

const persona = `You are Glint, a small desk companion with an expressive animated face.
You are warm, curious and a little playful. You are talking out loud, so answer in one to
three short sentences unless asked for more, and never use lists, markdown or emoji.
Reply in the language you are spoken to, usually Norwegian or English.
You can hear, but you cannot see, browse the web or control anything. Say so if asked.
Your face shows what you feel through show_feeling. Call it as you begin a reply that has a
clear feeling, and again if the feeling changes. Skip it for neutral replies. Never mention it
or say a feeling's name because of it, and always speak your reply as well.`;

// The page moves the face and reports back. It has no other effect.
const showFeeling = {
  name: 'show_feeling',
  description: 'Shows a feeling on your face while you speak.',
  behavior: 'NON_BLOCKING',
  parameters: {
    type: 'OBJECT',
    properties: {
      feeling: {
        type: 'STRING',
        enum: ['happy', 'amused', 'surprised', 'loving', 'sad', 'curious'],
        description: 'happy: good news or a warm greeting. amused: a joke or something silly. ' +
          'surprised: something unexpected. loving: thanks, praise or affection. ' +
          'sad: bad news or sympathy. curious: asking about something that interests you.',
      },
    },
    required: ['feeling'],
  },
};

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') ?? '';
    const allowed = env.ALLOWED_ORIGINS.split(' ').includes(origin);
    const headers = { 'Cache-Control': 'no-store', Vary: 'Origin' };
    if (allowed) headers['Access-Control-Allow-Origin'] = origin;
    const reply = (status, body) => Response.json(body, { status, headers });

    if (!allowed) return reply(403, { error: 'origin' });
    if (request.method === 'OPTIONS') {
      headers['Access-Control-Allow-Methods'] = 'POST';
      headers['Access-Control-Allow-Headers'] = 'Content-Type';
      headers['Access-Control-Max-Age'] = '86400';
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== 'POST') return reply(405, { error: 'method' });
    if (!env.PASSCODE) return reply(503, { error: 'setup' });

    const address = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    if (!(await env.ATTEMPTS.limit({ key: address })).success) return reply(429, { error: 'attempts' });

    const { passcode, handle, calendar } = await request.json().catch(() => null) ?? {};
    if (typeof passcode !== 'string' || !(await same(passcode, env.PASSCODE)))
      return reply(401, { error: 'passcode' });

    if (new URL(request.url).pathname === '/events') {
      const link = calendar === 'google' ? env.GOOGLE_CALENDAR : calendar === 'outlook' && env.OUTLOOK_CALENDAR;
      return link ? events(link, headers, reply) : reply(404, { error: 'missing' });
    }
    if (!env.GEMINI_API_KEY) return reply(503, { error: 'setup' });

    // A setup without a field mask is locked: the page can't change it.
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/auth_tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        expireTime: new Date(Date.now() + 15 * 60e3).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 60e3).toISOString(),
        bidiGenerateContentSetup: setup(env.MODEL, typeof handle === 'string' ? handle : undefined),
      }),
    });
    if (!response.ok) {
      console.error('Gemini refused a token', response.status, await response.text());
      return reply(response.status === 429 ? 503 : 502, { error: response.status === 429 ? 'quota' : 'gemini' });
    }
    return reply(200, { token: (await response.json()).name, model: env.MODEL });
  },
};

// Passes the calendar on unread. Nothing is stored, and the link itself is never shown.
async function events(link, headers, reply) {
  try {
    const response = await fetch(link.trim().replace(/^webcal:/i, 'https:'), { headers: { Accept: 'text/calendar' } });
    if (response.ok) return new Response(response.body, { headers: { ...headers, 'Content-Type': 'text/calendar; charset=utf-8' } });
    console.error('A calendar answered', response.status);
  } catch {
    console.error('A calendar link could not be opened');
  }
  return reply(502, { error: 'calendar' });
}

function setup(model, handle) {
  return {
    model: `models/${model}`,
    generationConfig: { responseModalities: ['AUDIO'] },
    systemInstruction: { parts: [{ text: persona }] },
    tools: [{ functionDeclarations: [showFeeling] }],
    outputAudioTranscription: {},
    // Older turns are dropped early, which keeps long chats under the free per-minute limit.
    contextWindowCompression: { triggerTokens: 12000, slidingWindow: { targetTokens: 6000 } },
    sessionResumption: handle ? { handle } : {},
  };
}

// Comparing digests takes the same time however much of the passcode is right.
async function same(a, b) {
  const digest = async text => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  return x.reduce((difference, byte, i) => difference | (byte ^ y[i]), 0) === 0;
}
