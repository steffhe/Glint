import { hour } from './clock.js';
import { shapes } from './player.js';
import { tools } from './agents.js';

const minute = 60000;
const words = { running: 'running', success: 'passed', failure: 'failed', cancelled: 'cancelled' };

// Each picture of a build has three strokes, so one can flow into the next.
const marks = {
  running: 'M5 12L5 12M12 12L12 12M19 12L19 12',
  success: 'M10 17.5L5 12.5M10 17.5L10 17.5M10 17.5L19 7',
  failure: 'M18 18L6 6M12 12L12 12M6 18L18 6',
  cancelled: 'M5 12L5 12M5 12L19 12M19 12L19 12'
};
// How a session is doing: the same dots and tick, and an exclamation mark.
const doing = { working: marks.running, waiting: 'M12 4.5L12 4.5M12 4.5L12 13.5M12 19L12 19', done: marks.success };
const said = { working: 'working', waiting: 'needs you', done: 'done' };

export const icons = {
  ...marks, ...doing,
  session: 'M7 7l5 5-5 5M13 17h5',
  computer: 'M5 5h14a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 16H5a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 5 5zM9 20h6M12 16v4',
  play: shapes.play, pause: shapes.pause,
  plus: 'M12 6v12M6 12h12',
  timer: 'M12 6a7.5 7.5 0 1 0 0 15a7.5 7.5 0 0 0 0-15M12 10v4M10 2.5h4M18 6l1.5 1.5',
  focus: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8M12 12h.01',
  night: 'M20 14.5A8.5 8.5 0 1 1 9.5 4A7 7 0 0 0 20 14.5Z',
  bell: 'M6 17h12c-1.5-1.8-1.5-3.6-1.5-6.5a4.5 4.5 0 0 0-9 0C7.5 13.4 7.5 15.2 6 17zM10.5 20.5h3',
  silent: 'M6 17h12c-1.5-1.8-1.5-3.6-1.5-6.5a4.5 4.5 0 0 0-9 0C7.5 13.4 7.5 15.2 6 17zM10.5 20.5h3M4 4l16 16',
  talk: 'M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 10h.01M12 10h.01M16 10h.01',
  todo: 'M4 7l2 2 3-4M4 16l2 2 3-4M13 7h7M13 16h7',
  reminder: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 7v5l3.5 2',
  weather: 'M7 19a4 4 0 0 1-.5-8A6 6 0 0 1 18 10.5A4.3 4.3 0 0 1 17.5 19Z',
  train: 'M8 3h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM5 10.5h14M9 14h.01M15 14h.01M8.5 17L6 21M15.5 17L18 21',
  event: 'M6 5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 10h16M8 3v4M16 3v4',
  next: 'M5 5v14l11-7zM19 5v14',
  back: 'M19 5v14L8 12zM5 5v14',
  playlist: 'M4 6h12M4 11h12M4 16h6M17 19a2 2 0 1 1-4 0a2 2 0 0 1 4 0zM17 19v-7l4 1',
  review: 'M2.5 12Q7 5.5 12 5.5T21.5 12Q17 18.5 12 18.5T2.5 12zM12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5',
  pulls: 'M6 8.5v7M6 3.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5M6 15.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5M18 15.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5M18 15.5V9a3 3 0 0 0-3-3h-3M14.5 3.5L12 6l2.5 2.5',
  contributions: 'M4 20h16M7 16v-4M12 16V5M17 16V9'
};
export const solid = new Set(['play', 'pause', 'next', 'back', 'night']);

// The layouts, in the order you swipe through them. A new one only needs a line here, and its keys in the list below.
export const layouts = [
  { id: 'everyday', name: 'Everyday', keys: ['timer', 'focus', 'night', 'train', 'weather', 'event', 'play', 'next', 'playlist'].map(does => ({ does })) },
  {
    id: 'developer', name: 'Developer', keys: [
      { does: 'build', which: '#1' }, { does: 'build', which: '#2' }, { does: 'build', which: '#3' },
      { does: 'review' }, { does: 'pulls' }, { does: 'contributions' },
      { does: 'focus' }, { does: 'alerts' }, { does: 'link', name: 'GitHub', url: 'https://github.com/' }
    ]
  },
  { id: 'coding', name: 'AI coding', keys: [...Array.from({ length: 8 }, (_, index) => ({ does: 'agent', place: index + 1 })), { does: 'agents' }] },
  { id: 'links', name: 'Links', keys: [] }
];

export const places = ['Newest build', 'Second newest', 'Third newest', 'Fourth newest', 'Fifth newest', 'Sixth newest'];
export const seats = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth'].map(place => `${place} session`);

const ago = since => {
  const minutes = Math.floor((Date.now() - since) / minute);
  return minutes < 1 ? 'since just now' : minutes < 60 ? `for ${minutes} min` : `for ${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

// Everything a key can do. read() says how it looks right now, and press() is your tap. needs
// names what has to be kept up to date while you see the key.
export function kinds({ timer, focus, today, calendar, player, github, agents, open, night, alerts, talk, remind, visit, tell }) {
  const board = (what, place, page, icon, label) => ({
    needs: what,
    read: () => {
      if (!today[place]) return { icon, label, detail: 'choose where from', off: true };
      const now = Date.now(), call = today[what]?.find(({ at, cancelled }) => !cancelled && at > now - minute / 2);
      if (!call) return { icon, label: today[what] ? 'None soon' : label, off: true };
      const left = Math.floor((call.at - now) / minute);
      return { value: left < 1 ? 'Now' : left < 60 ? `${left} min` : hour.format(call.at), label: `${call.line} ${call.to}`.trim(), detail: `at ${hour.format(call.at)}`, state: call.live ? 'live' : '' };
    },
    press: () => today[place] ? open('today', page) : today.chooseStop(what === 'trains')
  });
  // Until GitHub has answered, its keys only show what they are for.
  const code = (icon, label, page, look, press) => ({
    needs: 'github',
    read: key => github.data ? look(key) : { icon, label, detail: github.linked ? 'asking GitHub' : 'connect GitHub', off: true },
    press: key => {
      if (!github.data && !github.linked && github.server) github.connect();
      else if (!github.data || !press?.(key)) open('github', github.data ? page() : 0);
    }
  });
  const go = url => {
    if (url?.startsWith('https://github.com/')) visit(url);
    return Boolean(url);
  };
  const find = ({ which }) => which?.startsWith('#') ? github.data.builds[Number(which.slice(1)) - 1] : github.data.builds.find(({ repo }) => repo === which);
  const reviews = () => github.data.pulls.filter(({ state }) => state === 'review');
  const mine = () => github.data.pulls.filter(({ state }) => state !== 'review');
  const only = list => list.length === 1 && go(list[0].url);
  // Spotify allows touch, but no voice control, so these are only on keys.
  const music = (icon, label, action) => ({
    needs: 'music',
    read: () => ({ icon, label, off: !player.source }),
    press: () => player.source ? action() : open('music')
  });

  return {
    timer: {
      group: 'Everyday', name: 'Timer',
      // While you focus, the timer is taken.
      read: () => focus.on ? { icon: 'timer', label: 'Timer', detail: 'used by Focus', off: true } : ({ value: timer.text.textContent, label: timer.end || timer.fresh ? 'Timer' : 'Paused', on: Boolean(timer.end), level: timer.fresh ? 0 : timer.left / timer.length }),
      press: () => focus.on ? open('clock', 0) : timer.end ? timer.pause() : timer.start()
    },
    focus: {
      group: 'Everyday', name: 'Focus',
      read: ({ minutes = 25 }) => focus.on ? { value: timer.text.textContent, label: 'Focus', on: true, level: timer.left / timer.length }
        : { icon: 'focus', label: `Focus ${minutes} min` },
      press: ({ minutes = 25 }) => {
        if (focus.on) return focus.stop();
        focus.start(minutes);
        night();
      }
    },
    night: { group: 'Everyday', name: 'Night mode', read: () => ({ icon: 'night', label: 'Night mode' }), press: night },
    alerts: {
      group: 'Everyday', name: 'Alerts on or off',
      read: () => alerts.on() ? { icon: 'bell', label: 'Alerts on', on: true } : { icon: 'silent', label: 'Alerts off' },
      press: () => alerts.toggle()
    },
    ...talk && { talk: { group: 'Everyday', name: 'Talk with Glint', read: () => ({ icon: 'talk', label: 'Talk' }), press: talk } },
    todo: {
      group: 'Everyday', name: 'Add a to-do',
      read: () => ({ icon: 'todo', label: 'Add to-do' }), press: () => today.askTodo()
    },
    reminder: { group: 'Everyday', name: 'Add a reminder', read: () => ({ icon: 'reminder', label: 'Add reminder' }), press: remind },
    train: { group: 'On your way', name: 'Next train', ...board('trains', 'station', 0, 'train', 'Next train') },
    departure: { group: 'On your way', name: 'Next departure from your stop', ...board('calls', 'stop', 2, 'train', 'Next departure') },
    weather: {
      group: 'On your way', name: 'Weather', needs: 'weather',
      read: () => {
        const now = today.sum;
        return now ? { value: now.degrees, label: now.text, detail: 'MET Norway' } : { icon: 'weather', label: 'Weather', detail: today.stop ? '' : 'choose your stop', off: true };
      },
      press: () => today.stop ? open('today', 1) : today.chooseStop()
    },
    event: {
      group: 'On your way', name: 'Next event', needs: 'events',
      read: () => {
        const { event, connect } = calendar.next();
        return event ? { value: today.when(event), label: event.title }
          : { icon: 'event', label: connect || calendar.state !== 'ready' ? 'Next event' : 'Nothing soon', detail: connect ? 'connect calendars' : '', off: true };
      },
      press: () => {
        const { connect } = calendar.next();
        if (connect) return connect();
        calendar.today();
        open('clock', 3);
      }
    },
    play: {
      group: 'Music', name: 'Play or pause', ...music('play', 'Play', () => player.playing ? player.pause() : player.play()),
      read: () => player.playing ? { icon: 'pause', label: 'Pause', on: true } : { icon: 'play', label: 'Play', off: !player.source }
    },
    next: { group: 'Music', name: 'Next song', ...music('next', 'Next song', () => player.skip(1)) },
    back: { group: 'Music', name: 'Previous song', ...music('back', 'Previous song', () => player.back()) },
    playlist: {
      group: 'Music', name: 'Shuffle a playlist',
      read: ({ list }) => ({ icon: list ? 'spotify' : 'playlist', label: list?.name ?? 'Choose playlist', off: !list }),
      // Without a playlist, the tap is for choosing one.
      press: ({ list }) => {
        if (!player.spotify.connected) return open('music');
        if (!list) return false;
        if (player.source !== 'spotify') player.use('spotify');
        player.start(list);
      }
    },
    build: {
      group: 'GitHub', name: 'Build',
      ...code('cancelled', 'Build', () => 1, key => {
        const build = find(key);
        if (!build) return { icon: 'cancelled', label: key.which?.startsWith('#') ? 'No build' : key.which, detail: 'no build lately', off: true };
        const { repo, title, state } = build;
        return { icon: marks[state] ? state : 'cancelled', label: repo, detail: `${words[state] ?? state}, ${title}`, state, ...state === 'running' && { level: .45 } };
      }, key => go(find(key)?.url))
    },
    review: {
      group: 'GitHub', name: 'Waiting for your review',
      ...code('review', 'To review', () => github.below, () => {
        const { length } = reviews();
        return { value: String(length), label: 'To review', state: length ? 'review' : '' };
      }, () => only(reviews()))
    },
    pulls: {
      group: 'GitHub', name: 'Your pull requests',
      ...code('pulls', 'Pull requests', () => github.below, () => {
        const { length } = mine();
        return { value: String(length), label: 'Pull requests' };
      }, () => only(mine()))
    },
    contributions: {
      group: 'GitHub', name: 'Contributions today',
      ...code('contributions', 'Contributions', () => 0, () => ({ value: String(github.facts.contributions_today), label: 'Contributions', detail: 'today' }))
    },
    agent: {
      group: 'AI coding', name: 'AI session', needs: 'agents',
      read: ({ place = 1 }) => {
        const session = agents.sessions?.[place - 1];
        // Until a computer has reported, the first keys show what they are for.
        if (!session) return { icon: 'session', label: agents.linked ? '' : Object.values(tools)[place - 1] ?? '', detail: agents.linked ? 'No session' : 'connect your computer', off: true };
        const { tool, name, state } = session;
        return { icon: state, label: `${tools[tool]} · ${name}`, detail: said[state], state, ...state === 'working' && { level: .45 } };
      },
      press: ({ place = 1 }) => {
        const session = agents.sessions?.[place - 1];
        if (!session) return agents.linked ? undefined : agents.connect();
        const { tool, name, state, began } = session;
        if (state === 'done') agents.clear(session);
        else tell(`${tools[tool]} ${state === 'waiting' ? 'has needed you' : 'has been working'} in ${name} ${ago(began)}`);
      }
    },
    agents: {
      group: 'AI coding', name: 'Sessions that need you', needs: 'agents',
      read: () => {
        if (!agents.linked) return { icon: 'computer', label: 'Connect computer', off: true };
        const count = state => (agents.sessions ?? []).filter(each => each.state === state).length, waiting = count('waiting');
        return { value: String(waiting), label: waiting === 1 ? 'Needs you' : 'Need you', detail: `${count('working')} working`, off: !waiting };
      },
      press: () => agents.connect()
    },
    link: {
      group: 'Links', name: 'Open a website',
      read: ({ name }) => ({ letter: [...name][0].toUpperCase(), label: name }), press: ({ url }) => visit(url)
    }
  };
}
