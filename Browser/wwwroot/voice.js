import { hour } from './clock.js';
import { summary } from './travel.js';
import { moment } from './notes.js';

// What Glint can do with its views during a conversation. The names and parameters are described
// to Gemini in Server/worker.js. An answer holds only what the opened view shows, and goes to Gemini.
const missing = {
  stop: 'No stop is chosen yet. It is chosen by tapping the weather on the Today view.',
  station: 'No train station is chosen yet. It is chosen by tapping the title of the view that is open now.',
  calendar: 'No calendar is connected yet. The view has a button for it.',
  todo: 'No to-do matches.',
  note: 'No note has that number.',
  one: 'None matches, or several do. Ask which one, or use more of its words.'
};
const longest = 180;  // Minutes, like the timer's own buttons.
const patience = 5000;  // Shorter than the conversation's own, so one slow service doesn't hold back the rest.

// Weekdays help more than bare dates, and the model translates them.
const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const midnight = (date, days = 0) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const event = ({ title, start, end, allDay }) => allDay ? { title, day: day.format(start), all_day: true, ...end - start > 90000000 && { last_day: day.format(end - 1) } }
  : { title, day: day.format(start), from: hour.format(start), to: hour.format(end) };

// Accepts only a real date such as 2026-12-24.
export function date(text) {
  const [, year, month, number] = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text ?? '')?.map(Number) ?? [];
  const found = new Date(year, month - 1, number);
  return found.getMonth() === month - 1 ? found : null;
}

export function forecast(hours, now = new Date()) {
  const { temperature, low, high, text } = summary(hours, now);
  return { now: { text, temperature }, rest_of_today: { low, high }, tomorrow: whole(hours, midnight(now, 1)) };
}

// A whole day, with the weather at noon.
function whole(hours, day) {
  const { low, high } = summary(hours, day);
  return { text: summary(hours, new Date(day.getTime() + 12 * 3600000)).text, low, high };
}

// The day you wake up to. After midnight, that one has already begun.
export const nextDay = (now = new Date()) => midnight(now, now.getHours() < 4 ? 0 : 1);

// Resolves to nothing if it takes too long.
async function soon(answer) {
  let timer;
  const late = new Promise(resolve => timer = setTimeout(resolve, patience));
  try { return await Promise.race([answer, late]); }
  finally { clearTimeout(timer); }
}

// The place in each list is the page inside the view, counted from the top.
export function voice({ go, timer, calendar, today, youtube, github, memory, notes, game, camera, leave }) {
  const leaving = async (what, place, most) => {
    if (!today[place]) return { problem: missing[place] };
    const calls = await soon(today.latest(what));
    if (!calls) return { problem: 'Entur did not answer.' };
    const now = Date.now();
    return {
      from: today[place].name,
      departures: calls.filter(({ at }) => at > now - 30000).slice(0, most).map(({ at, live, cancelled, line, mode, to }) => ({
        line, mode, to, time: hour.format(at), in_minutes: Math.max(0, Math.floor((at - now) / 60000)), live, ...cancelled && { cancelled }
      }))
    };
  };
  const board = (what, place, page) => {
    go('today', page);
    return leaving(what, place, 8);
  };
  // The weather by the hour, and what went wrong with the calendar.
  const ask = () => {
    go('today', 1);
    return Promise.all([
      today.stop && soon(today.latest('weather')),
      soon(calendar.latest().then(problem => problem ?? '')).then(problem => problem ?? 'The calendar did not answer.')
    ]);
  };
  const dry = () => ({ problem: today.stop ? 'MET Norway did not answer.' : missing.stop });
  const overview = async () => {
    const [hours, problem] = await ask();
    const now = new Date(), ready = calendar.state === 'ready';
    return {
      weather: hours ? { place: today.stop.name, ...forecast(hours, now) } : dry(),
      events_today: ready ? calendar.events.between(now, midnight(now, 1)).map(event) : { problem: problem || missing.calendar },
      ...ready && problem && { events_problem: problem },
      reminders_today: notes.today(), todos: today.open
    };
  };
  const code = async (page, pick) => {
    const { data } = github;
    go('github', page());
    const problem = await github.latest();
    if (!github.data) return { problem };
    // The first answer adds the pages below.
    if (!data) go('github', page());
    return pick(github);
  };
  const recall = async (kind, page) => {
    const problem = await memory.load();
    go('memory', page());
    if (problem) return { problem };
    return { notes: memory.about(kind).map(({ number, text, at }) => ({ number, text, ...kind === 'talk' && { day: day.format(at) } })) };
  };
  const views = {
    face: () => go('face'),
    clock: () => {
      go('clock', 1);
      const now = new Date();
      return { time: hour.format(now), day: day.format(now) };
    },
    timer: () => {
      go('clock', 0);
      return timer.state;
    },
    month: () => go('clock', 2),
    events: async ({ date: text }) => {
      const from = date(text) ?? midnight(new Date());
      calendar.pick(from);
      go('clock', 3);
      const problem = await calendar.latest();
      if (calendar.state !== 'ready') return { problem: problem ?? missing.calendar };
      return { from: day.format(from), events: calendar.listed().map(event), ...problem && { problem } };
    },
    today: overview,
    departures: () => board('calls', 'stop', 2),
    trains: () => board('trains', 'station', 0),
    // Spotify doesn't allow voice control or its data in an AI model, so nothing about the music is told.
    music: () => {
      go('music');
      return { note: 'The music is controlled by touch only.' };
    },
    youtube: () => go('youtube'),
    shortcuts: () => go('shortcuts'),
    github: () => code(() => 0, ({ facts }) => facts),
    builds: () => code(() => 1, ({ data }) => ({ builds: data.builds.map(({ repo, title, state }) => ({ repo, title, state })) })),
    pull_requests: () => code(() => github.below, ({ data }) => ({ pull_requests: data.pulls.map(({ repo, title, state }) => ({ repo, title, state })) })),
    memory: () => recall('fact', () => 0),
    reminders: () => {
      go('notes', 0);
      return { reminders: notes.open.map(each => notes.tell(each)) };
    },
    notes: () => {
      go('notes', notes.below);
      return { notes: notes.notes.map(({ text }) => text) };
    },
    chess: () => {
      go('chess');
      return game.tell();
    },
    conversations: () => recall('talk', () => memory.talks)
  };

  const actions = {
    // Trains if a station is chosen, or else whatever leaves from the stop.
    morning_brief: async () => {
      const [now, next] = await Promise.all([overview(), today.station ? leaving('trains', 'station', 5) : leaving('calls', 'stop', 5)]);
      return { ...now, next_departures: next };
    },
    evening_brief: async ({ good_night }) => {
      const [hours, problem] = await ask(), from = nextDay(), to = midnight(from, 1), ready = calendar.state === 'ready';
      const night = good_night === true && leave({ night: true, canWait: true });
      return {
        day: day.format(from),
        weather: hours ? { place: today.stop.name, ...whole(hours, from) } : dry(),
        events: ready ? calendar.events.between(from, to).map(event) : { problem: problem || missing.calendar },
        ...ready && problem && { events_problem: problem },
        reminders: notes.between(from.getTime(), to.getTime()),
        ...night && { night_mode: 'It starts by itself once you have spoken, and the conversation ends. Give the whole brief, end with good night and ask nothing.' }
      };
    },
    open_view: args => Object.hasOwn(views, args.view) ? views[args.view](args) : { problem: 'There is no such view.' },
    set_timer: ({ action, minutes = 0, seconds = 0 }) => {
      const length = Number(minutes) + Number(seconds) / 60;
      if (action === 'start' || action === 'add') {
        if (!(length > 0)) return { problem: 'How long is missing.' };
        if (length + (action === 'add' ? timer.state.seconds_left / 60 : 0) > longest) return { problem: `The timer can't be longer than ${longest} minutes.` };
      }
      go('clock', 0);
      if (action === 'start') timer.set(length * 60000);
      else if (timer.fresh) return { problem: 'No timer is running.' };
      else if (action === 'add') timer.extend(length * 60000);
      else if (action === 'pause') { if (timer.end) timer.pause(); }
      else if (action === 'resume') { if (!timer.end) timer.start(); }
      else if (action === 'stop') timer.reset();
      else return { problem: 'There is no such action.' };
      return timer.state;
    },
    change_todo: ({ action, text }) => {
      text = String(text ?? '').trim().slice(0, 200);
      go('today', 1);
      if (action === 'add' && text) today.add(text);
      else if (action !== 'finish' || !today.finish(text)) return { problem: missing.todo, todos: today.open };
      return { todos: today.open };
    },
    change_reminder: ({ action, text, ...when }) => {
      go('notes', 0);
      const known = () => ({ reminders: notes.open.map(each => notes.tell(each)) });
      if (action === 'add') {
        const { at, problem } = moment(when);
        if (problem) return { problem };
        const added = notes.add(text, at, when.repeat);
        return added.problem ? added : { saved: notes.tell(added.reminder) };
      }
      const found = notes.find(notes.open, text);
      if (!found) return { problem: missing.one, ...known() };
      if (action === 'finish') notes.tick(found);
      else if (action === 'delete') notes.remove(found);
      else if (action === 'move') {
        const repeat = when.repeat ?? found.repeat, { at, problem } = moment({ ...when, repeat });
        if (problem) return { problem };
        // "In ten minutes" is only for this once.
        if (when.in_minutes > 0) notes.postpone(found, at);
        else notes.change(found, { at, repeat });
        return { saved: notes.tell(found) };
      } else return { problem: 'There is no such action.' };
      return known();
    },
    change_note: ({ action, text }) => {
      go('notes', notes.below);
      if (action === 'add') {
        const { problem } = notes.write(text);
        return problem ? { problem } : { saved: true };
      }
      const found = action === 'delete' && notes.find(notes.notes, text);
      if (!found) return { problem: missing.one, notes: notes.notes.map(({ text }) => text) };
      notes.erase(found);
      return { deleted: found.text };
    },
    use_camera: async ({ action }) => {
      if (action !== 'open' && action !== 'close') return { problem: 'There is no such action.' };
      const problem = await soon(camera(action === 'open'));
      if (problem == null) return { problem: 'The browser is probably asking the person to allow the camera. They can ask again afterwards.' };
      if (problem) return { problem };
      return action === 'close' ? { closed: true } : { opened: true, note: 'You just got a picture. The person may still be aiming.' };
    },
    end_conversation: ({ good_night }) => leave({ night: good_night === true }) ? { ending: true, note: 'It ends once you have spoken. Say goodbye in a few words, unless you just did, and ask nothing.' }
      : { problem: 'They are writing to you, which they end by closing the conversation. Just say goodbye.' },
    find_videos: async ({ search }) => {
      go('youtube');
      const text = String(search ?? '').trim().slice(0, 100);
      if (!text) return { problem: 'What to search for is missing.' };
      const problem = await youtube.look(text);
      return problem ? { problem } : { videos: youtube.found.slice(0, 4).map(({ name }) => name), note: 'A tap on a video plays it, and Glint stops listening then.' };
    },
    remember: async ({ text }) => {
      const { problem, number } = await memory.remember(String(text ?? ''));
      return problem ? { problem } : { saved: true, number };
    },
    forget: async ({ numbers }) => {
      numbers = [numbers ?? []].flat().map(Number).filter(Number.isInteger);
      if (!numbers.length) return { problem: missing.note };
      const { problem, forgot } = await memory.forget(numbers);
      return problem ? { problem } : forgot ? { forgotten: forgot } : { problem: missing.note };
    }
  };
  return async (name, args) => {
    if (!Object.hasOwn(actions, name)) return { problem: 'Glint can not do that.' };
    return await actions[name](args ?? {}) ?? { opened: true };
  };
}
