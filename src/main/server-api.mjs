// Client for the Pink Live Bot overlay API (default https://pinkie.ro/bot/overlay/api).

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

export class ServerApi {
  constructor({ baseUrl, version, loadToken, saveToken }) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.version = version;
    this.loadToken = loadToken;
    this.saveToken = saveToken;
    this.token = loadToken();
    this.onReset = null; // called when the server forgot this install and a new one was created
  }

  async register() {
    const r = await this.raw('POST', '/install', null, false);
    this.token = r.token;
    this.saveToken(r.token);
    return r;
  }

  async ensureInstall() {
    if (!this.token) await this.register();
  }

  async raw(method, path, body, auth = true) {
    const headers = { Accept: 'application/json', 'X-Overlay-Version': this.version };
    if (body != null) headers['Content-Type'] = 'application/json';
    if (auth) headers['X-Overlay-Token'] = this.token || '';
    let r;
    try {
      r = await fetch(`${this.baseUrl}/overlay/api${path}`, {
        method, headers, body: body != null ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(30000),
      });
    } catch {
      throw new ApiError(0, 'network', 'Serverul nu răspunde. Verifică conexiunea la internet.');
    }
    let data = null;
    try { data = await r.json(); } catch { /* non-JSON (proxy error page) */ }
    if (!r.ok) throw new ApiError(r.status, data?.error || `http_${r.status}`, data?.message || `Eroare server (HTTP ${r.status})`);
    return data;
  }

  async call(method, path, body) {
    await this.ensureInstall();
    try {
      return await this.raw(method, path, body);
    } catch (e) {
      if (e.status !== 401) throw e;
      // Install unknown to the server (deleted after long inactivity): start over with a new one.
      await this.register();
      this.onReset?.();
      return await this.raw(method, path, body);
    }
  }

  accounts() { return this.call('GET', '/accounts'); }
  status() { return this.call('GET', '/status'); }
  removeAccount(id) { return this.call('DELETE', `/accounts/${encodeURIComponent(id)}`); }
  oauthLink(platform) { return this.call('POST', '/link', { platform }); }
  claim(platform, handle) { return this.call('POST', '/claim', { platform, handle }); }
  verifyClaim(id) { return this.call('POST', `/claim/${encodeURIComponent(id)}/verify`, {}); }
}
