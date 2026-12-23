// Stops and departures from Entur, and the weather there from MET Norway. Both are open and need no key.
const entur = 'https://api.entur.io/';
const headers = { 'ET-Client-Name': 'glint-companion' };

async function json(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
  return { data: await response.json(), expires: Date.parse(response.headers.get('Expires')) };
}

export async function findStops(text) {
  const { data } = await json(`${entur}geocoder/v3/autocomplete?${new URLSearchParams({ q: text, layers: 'stopPlace', limit: 5 })}`, { headers });
  return data.features.filter(({ properties }) => /^NSR:StopPlace:\d+$/.test(properties.id)).map(({ properties, geometry }) => ({
    id: properties.id, name: properties.names.default, label: properties.names.display,
    // Two decimals are about a kilometre: enough for the weather.
    lat: Number(geometry.coordinates[1].toFixed(2)), lon: Number(geometry.coordinates[0].toFixed(2))
  }));
}

export async function departures(stop, trains) {
  const query = `{ stopPlace(id: "${stop.id}") { estimatedCalls(numberOfDepartures: 12, timeRange: 86400, includeCancelledTrips: true${trains ? ', whiteListedModes: [rail]' : ''}) {
    aimedDepartureTime expectedDepartureTime realtime cancellation destinationDisplay { frontText }
    serviceJourney { id line { publicCode transportMode } } } } }`;
  const { data } = await json(`${entur}journey-planner/v3/graphql`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ query })
  });
  if (!data.data?.stopPlace) throw new Error(data.errors?.[0]?.message ?? 'Unknown stop');
  return data.data.stopPlace.estimatedCalls.map(call => ({
    // The same departure keeps this name when it is delayed.
    id: `${call.serviceJourney.id} ${call.aimedDepartureTime}`,
    at: new Date(call.expectedDepartureTime), live: call.realtime, cancelled: call.cancellation,
    to: call.destinationDisplay?.frontText ?? '', line: call.serviceJourney.line.publicCode ?? '',
    mode: call.serviceJourney.line.transportMode
  }));
}

// The hour you are in, and the highest and lowest temperature until midnight.
export async function weather({ lat, lon }) {
  const { data, expires } = await json(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`);
  const hours = data.properties.timeseries.map(({ time, data }) => ({
    at: new Date(time), temperature: data.instant.details.air_temperature,
    symbol: (data.next_1_hours ?? data.next_6_hours)?.summary.symbol_code
  }));
  return { hours, expires };
}

export function summary(hours, now = new Date()) {
  const current = hours.findLast(({ at }) => at <= now) ?? hours[0];
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const rest = hours.filter(hour => hour === current || hour.at > now && hour.at <= midnight).map(hour => hour.temperature);
  const symbol = current.symbol ?? 'cloudy', kind = symbol.split('_')[0];
  return {
    temperature: Math.round(current.temperature) || 0, high: Math.round(Math.max(...rest)) || 0, low: Math.round(Math.min(...rest)) || 0,
    // The parts of the picture. Several can show at once.
    parts: [
      /^(clearsky|fair|partlycloudy)|showers/.test(kind) && (symbol.endsWith('_night') ? 'moon' : 'sun'),
      kind !== 'clearsky' && 'cloud',
      /rain|sleet/.test(kind) && 'rain', /snow|sleet/.test(kind) && 'snow', /thunder/.test(kind) && 'thunder'
    ].filter(Boolean),
    text: ({ clearsky: 'Clear', fair: 'Fair', partlycloudy: 'Partly cloudy', cloudy: 'Cloudy', fog: 'Fog' })[kind]
      ?? (/thunder/.test(kind) ? 'Thunder' : /sleet/.test(kind) ? 'Sleet' : /snow/.test(kind) ? 'Snow' : 'Rain')
  };
}
