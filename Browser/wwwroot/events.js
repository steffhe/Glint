// Reads the calendars whose private links the voice server keeps. The voice server also uses this itself,
// for notifications, and opens the links directly.
const names = ['google', 'outlook'];
const fresh = 600000;

export class EventsError extends Error {
  constructor(code) { super(code); this.code = code; }
}

export class Events {
  calendars = [];  // One for each link: { name, single, repeating }.
  asked = 0;

  // open resolves to a calendar's text, or null if there is no such calendar.
  constructor(server, open = (name, passcode) => this.#open(name, passcode)) { Object.assign(this, { server, open }); }

  get stale() { return Date.now() - this.asked > fresh; }

  // Resolves to the first problem, if any. A calendar that can't be reached keeps its earlier events.
  async refresh(passcode) {
    this.asked = Date.now();
    this.ICAL ??= (await import('./ical.min.js')).default;
    const results = await Promise.allSettled(names.map(name => this.#ask(name, passcode)));
    this.calendars = results.map((result, index) => result.status === 'fulfilled' ? result.value
      : this.calendars.find(calendar => calendar.name === names[index])).filter(Boolean);
    return results.find(result => result.status === 'rejected')?.reason;
  }

  // A calendar without a link is null.
  async #ask(name, passcode) {
    const text = await this.open(name, passcode);
    if (text === null) return null;
    try {
      return { name, ...this.#read(text) };
    } catch (error) {
      console.warn('Calendar', name, error);
      throw new EventsError('calendar');
    }
  }

  async #open(name, passcode) {
    let response;
    try {
      response = await fetch(new URL('events', this.server), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode, calendar: name })
      });
    } catch { throw new EventsError('server'); }
    if (!response.ok) {
      const { error } = await response.json().catch(() => ({}));
      if (error === 'missing') return null;
      throw new EventsError(error ?? 'server');
    }
    return response.text();
  }

  #read(text) {
    if (!/^\s*BEGIN:VCALENDAR/.test(text)) throw new Error('Not a calendar');
    // Calendars can hold decades. Skip what ended long ago before the slow part.
    const early = `${new Date().getFullYear() - 1}0101`;
    text = text.replace(/^BEGIN:VEVENT[^]*?^END:VEVENT\r?\n?/gm, event =>
      /^(RRULE|RDATE|RECURRENCE-ID)/m.test(event) || (/^DTSTART[^\n]*?:(\d{8})/m.exec(event)?.[1] ?? early) >= early ? event : '');
    const { ICAL } = this;
    const single = [], repeating = [], moved = new Map();
    for (const component of new ICAL.Component(ICAL.parse(text)).getAllSubcomponents('vevent')) {
      try {
        const event = new ICAL.Event(component, { exceptions: [] });
        const cancelled = component.getFirstPropertyValue('status') === 'CANCELLED';
        if (event.isRecurring()) repeating.push(event);
        else {
          // One changed day of a repeating event replaces the original.
          if (event.recurrenceId) {
            if (!moved.has(event.uid)) moved.set(event.uid, new Set());
            moved.get(event.uid).add(event.recurrenceId.toJSDate().getTime());
          }
          if (!cancelled) single.push(this.#entry(event, event.startDate));
        }
      } catch (error) {
        console.warn('Skipped an event', error);
      }
    }
    return { single, repeating: repeating.map(event => ({ event, moved: moved.get(event.uid) })) };
  }

  #entry(event, start) {
    const from = start.toJSDate();
    const allDay = start.isDate;
    const length = event.duration.toSeconds();
    // Whole days are counted, because a day can have 23 or 25 hours.
    const to = allDay ? new Date(from.getFullYear(), from.getMonth(), from.getDate() + Math.max(1, Math.round(length / 86400)))
      : new Date(from.getTime() + length * 1000);
    return { start: from, end: to, allDay, title: event.summary?.trim() || 'Busy' };
  }

  // Everything that touches the time between two dates, in order.
  between(from, to) {
    const found = [];
    for (const { name, single, repeating } of this.calendars) {
      const add = entry => {
        if (entry.start < to && (entry.end > from || entry.start >= from)) found.push({ ...entry, calendar: name });
      };
      single.forEach(add);
      for (const { event, moved } of repeating) {
        const dates = event.iterator();
        for (let count = 0, date; count < 20000 && (date = dates.next()); count++) {
          const start = date.toJSDate();
          if (start >= to) break;
          if (!moved?.has(start.getTime())) add(this.#entry(event, date));
        }
      }
    }
    return found.sort((a, b) => a.start - b.start || b.allDay - a.allDay);
  }
}
