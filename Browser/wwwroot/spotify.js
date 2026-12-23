// Controls whatever Spotify is playing on your account, on any of your devices.
// Glint plays no Spotify audio itself. The login stays in this browser.
const login = 'https://accounts.spotify.com/';
const api = 'https://api.spotify.com/v1/me/player';
const scope = 'user-read-playback-state user-modify-playback-state';
const keys = { app: 'glint-spotify-app', session: 'glint-spotify', pending: 'glint-spotify-login' };

const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const base64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const random = () => base64(crypto.getRandomValues(new Uint8Array(48)));

export class SpotifyError extends Error {
  constructor(code) { super(code); this.code = code; }
}

export class Spotify {
  // Must match the address registered in Spotify's dashboard, to the letter.
  address = location.origin + location.pathname.replace(/index\.html$/, '');
  blocked = 0;

  constructor(app) { this.preset = app; }

  get app() { return this.preset || read(keys.app) || ''; }
  get connected() { return Boolean(read(keys.session)); }
  disconnect() { localStorage.removeItem(keys.session); }

  async connect(app) {
    if (!this.preset) write(keys.app, app);
    const verifier = random(), state = random();
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    // A phone may finish the login in a new tab, so this can't live in sessionStorage.
    write(keys.pending, { verifier, state });
    location.assign(`${login}authorize?${new URLSearchParams({
      client_id: app, response_type: 'code', redirect_uri: this.address, scope, state,
      code_challenge_method: 'S256', code_challenge: base64(new Uint8Array(hash))
    })}`);
  }

  // Finishes the login when Spotify sends the browser back. Returns false on any other visit.
  async returned() {
    const query = new URLSearchParams(location.search);
    if (!query.has('state') || !(query.has('code') || query.has('error'))) return false;
    history.replaceState(null, '', location.pathname);
    const pending = read(keys.pending);
    localStorage.removeItem(keys.pending);
    if (pending?.state !== query.get('state')) throw new SpotifyError('login');
    if (query.has('error')) throw new SpotifyError(query.get('error') === 'access_denied' ? 'denied' : 'login');
    await this.token({
      grant_type: 'authorization_code', code: query.get('code'),
      redirect_uri: this.address, code_verifier: pending.verifier
    });
    return true;
  }

  async token(fields) {
    const response = await this.send(`${login}api/token`, {
      method: 'POST', body: new URLSearchParams({ client_id: this.app, ...fields })
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (body.error === 'invalid_grant') {
        this.disconnect();
        throw new SpotifyError('expired');
      }
      throw new SpotifyError(body.error === 'invalid_client' ? 'app' : 'offline');
    }
    write(keys.session, {
      access: body.access_token,
      refresh: body.refresh_token ?? fields.refresh_token,
      until: Date.now() + (body.expires_in - 60) * 1000
    });
  }

  // Refreshing replaces the old token, so two open tabs must take turns.
  access(stale) {
    return navigator.locks.request(keys.session, async () => {
      const session = read(keys.session);
      if (!session) throw new SpotifyError('expired');
      if (session.access !== stale && Date.now() < session.until) return session.access;
      await this.token({ grant_type: 'refresh_token', refresh_token: session.refresh });
      return read(keys.session).access;
    });
  }

  async send(url, options) {
    try { return await fetch(url, options); } catch { throw new SpotifyError('offline'); }
  }

  async call(method, path = '') {
    if (Date.now() < this.blocked) throw new SpotifyError('limit');
    let access = await this.access();
    const ask = () => this.send(api + path, { method, headers: { Authorization: `Bearer ${access}` } });
    let response = await ask();
    if (response.status === 401) {
      access = await this.access(access);
      response = await ask();
    }
    if (response.ok) return response;
    if (response.status === 429) {
      this.blocked = Date.now() + (Number(response.headers.get('Retry-After')) || 30) * 1000;
      throw new SpotifyError('limit');
    }
    if (response.status === 401) {
      this.disconnect();
      throw new SpotifyError('expired');
    }
    if (response.status === 403) throw new SpotifyError(method === 'GET' ? 'refused' : 'restricted');
    throw new SpotifyError(response.status === 404 ? 'device' : 'offline');
  }

  // What is playing now, or null when Spotify has been quiet for a while.
  async now() {
    const response = await this.call('GET', '?additional_types=track,episode');
    const state = response.status === 204 ? null : await response.json();
    if (!state?.item) return null;
    const { item } = state, block = state.actions?.disallows ?? {};
    return {
      title: item.name,
      artist: item.artists?.map(artist => artist.name).join(', ') || item.show?.name || '',
      link: item.external_urls?.spotify ?? 'https://open.spotify.com/',
      playing: state.is_playing,
      position: (state.progress_ms ?? 0) / 1000,
      duration: item.duration_ms / 1000,
      canSkip: !block.skipping_next,
      canBack: !block.skipping_prev
    };
  }

  play() { return this.call('PUT', '/play'); }
  pause() { return this.call('PUT', '/pause'); }
  next() { return this.call('POST', '/next'); }
  previous() { return this.call('POST', '/previous'); }
}
