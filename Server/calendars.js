// The private links to your calendars. They are never shown, and never logged.
export const linked = (env, name) => name === 'google' ? env.GOOGLE_CALENDAR : name === 'outlook' ? env.OUTLOOK_CALENDAR : undefined;
export const read = link => fetch(link.trim().replace(/^webcal:/i, 'https:'), { headers: { Accept: 'text/calendar' } });
