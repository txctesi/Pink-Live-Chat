import WebSocket from 'ws';
import { Connector } from './connector.mjs';
import { parseIrcLine, twitchMessage } from './parse.mjs';
import { twitchAlert } from './alerts-parse.mjs';

// Read-only, anonymous Twitch IRC over WebSocket ("justinfan" login, no token needed).
export class TwitchChat extends Connector {
  constructor(handle, opts) { super('twitch', handle, opts); this.ws = null; this.ping = null; this.alertState = { mystery: new Set() }; }

  run() {
    this.setState('connecting');
    const ws = this.ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443', { handshakeTimeout: 15000 });
    const send = line => { if (ws.readyState === WebSocket.OPEN) ws.send(line); };
    ws.on('open', () => {
      send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      send('PASS SCHMOOPIIE');
      send(`NICK justinfan${10000 + Math.floor(Math.random() * 80000)}`);
      send(`JOIN #${this.handle}`);
      clearInterval(this.ping);
      this.ping = setInterval(() => send('PING :pink'), 240000);
    });
    ws.on('message', raw => {
      if (ws !== this.ws) return;
      for (const line of raw.toString().split('\r\n')) {
        if (!line) continue;
        if (line.startsWith('PING')) { send(line.replace('PING', 'PONG')); continue; }
        const p = parseIrcLine(line);
        if (p.command === 'JOIN' || p.command === 'ROOMSTATE') { if (this.state !== 'connected') this.connected(); continue; }
        if (p.command === 'RECONNECT') { this.retry(1, 'connecting'); return; }
        if (p.command === 'NOTICE' && /suspended|banned|does not exist/i.test(p.trailing || '')) {
          this.retry(300, 'error', 'channel_unavailable'); return;
        }
        if (p.command === 'PRIVMSG') this.push(twitchMessage(line));
        if (p.command === 'PRIVMSG' || p.command === 'USERNOTICE') this.alert(twitchAlert(line, this.alertState));
      }
    });
    ws.on('close', () => { if (ws === this.ws) this.retry(null, 'error', 'disconnected'); });
    ws.on('error', () => { /* close follows */ });
  }

  close() {
    clearInterval(this.ping);
    this.ping = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) { ws.removeAllListeners('close'); ws.on('error', () => {}); ws.terminate(); }
  }
}
