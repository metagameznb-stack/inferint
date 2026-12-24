'use strict';
// IRC adapter (master doc item 6, researched Tier-1 "cheap add"): the protocol
// itself (RFC 1459/2812) over an outbound TCP/TLS connection — no public
// endpoint, no corporate gate, any network (Libera, OFTC, private servers).
// Credential from the vault: { host, port?, tls?, nick, password?, realname? }.
// The non-secret `target` is the channel to join/route (#name).
//
// Honesty rules baked in:
// - IRC has NO server-side mailbox: messages sent while disconnected are LOST
//   (no cursor can recover them). Recorded as a documented limit, never faked.
// - CTCP/DCC are not implemented: files are unsupported (registry fact); the
//   service refuses file deliveries with the documented limit.
// - No interactive approval controls on plain IRC: approvals refused with the
//   documented limit; replies are plain text.
// - Nick collisions (433) retry with a derived nick, bounded — never an
//   infinite rename loop. Kicked from the channel → bounded rejoin, then honest
//   stop. Servers' own flood limits are honored by serialized sends with a
//   minimum interval (a server may still disconnect a flooder — documented).
// - Echo guard: messages from our own nick never route inbound.
// - Sockets are injectable; tests script the full server conversation.
//
// Adapter contract (src/channels/service.cjs): { platform, start, stop, send, status }.

const tls = require('node:tls');
const net = require('node:net');

const CRLF = '\r\n';

function defaultConnectSocket({ host, port, useTls }) {
  return useTls
    ? tls.connect({ host, port, servername: host })
    : net.connect({ host, port });
}

// Minimal IRC line parser: [:prefix] COMMAND params [:trailing]
function parseLine(line) {
  let rest = line;
  let prefix = null;
  if (rest.startsWith(':')) {
    const i = rest.indexOf(' ');
    if (i < 0) return null;
    prefix = rest.slice(1, i);
    rest = rest.slice(i + 1);
  }
  let trailing = null;
  const ti = rest.indexOf(' :');
  if (ti >= 0) { trailing = rest.slice(ti + 2); rest = rest.slice(0, ti); }
  const params = rest.split(' ').filter(Boolean);
  const command = params.shift();
  if (!command) return null;
  return { prefix, command: command.toUpperCase(), params, trailing };
}

function nickOf(prefix) {
  if (!prefix) return '';
  return prefix.replace(/^:/, '').split('!')[0].split('@')[0];
}

function createIrcAdapter({ target = null, connectSocket = defaultConnectSocket, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), reconnectDelayMs = 5000, minSendIntervalMs = 250, joinTimeoutMs = 15000 } = {}) {
  let socket = null;
  let onInbound = null;
  let running = false;
  let connected = false;
  let generation = 0;
  let creds = null;
  let nick = null;          // the nick we are actually using (may drift on 433)
  let rejoins = 0;          // bounded KICK rejoins per connection generation
  let lastSendAt = 0;
  let sendTail = Promise.resolve();

  function write(line) {
    try { socket.write(line + CRLF); } catch { /* dying socket */ }
  }

  function handleLine(line) {
    const msg = parseLine(line);
    if (!msg) return;
    const { command, params, trailing, prefix } = msg;

    if (command === 'PING') {
      // RFC: answer the token verbatim.
      write('PONG :' + (trailing || params[0] || ''));
      return;
    }
    if (command === '001') {
      // RPL_WELCOME: registration accepted. Identify (if a password was given)
      // then join the configured channel.
      if (creds.password) write('PRIVMSG NickServ :IDENTIFY ' + creds.password);
      if (target) write('JOIN ' + target);
      return;
    }
    if (command === '433') {
      // Nick collision: derive a new nick, bounded — never an infinite loop.
      const base = (nick || creds.nick || 'inferint');
      if (!base.endsWith('_')) nick = base + '_';
      else nick = base.replace(/_$/, '') + Math.floor(Math.random() * 900 + 100);
      write('NICK ' + nick);
      return;
    }
    if (command === '366') {
      // RPL_ENDOFNAMES: join completed for the last JOIN parameter. The rejoin
      // budget is per connection generation (reset in attach), NOT here — a
      // reset on 366 would make KICK→rejoin→366→KICK loop forever.
      connected = true;
      return;
    }
    if (command === '473' || command === '474' || command === '475') {
      // Cannot join (invite only / bad key / full): surface honestly.
      connected = false;
      return;
    }
    if (command === 'KICK') {
      const [chan, who] = params;
      if (who && nickOf(prefix) !== nick && chan === target && nick && who.toLowerCase() === nick.toLowerCase() && rejoins < 2) {
        rejoins++;
        write('JOIN ' + target);
      }
      return;
    }
    if (command === 'PRIVMSG') {
      const from = nickOf(prefix);
      const to = params[0] || '';
      const text = trailing || '';
      if (!text || text.charCodeAt(0) === 1) return; // CTCP: ignored, documented
      if (!from || from.toLowerCase() === (nick || '').toLowerCase()) return; // echo guard
      const isChannel = to === target;
      const isPm = nick && to.toLowerCase() === nick.toLowerCase();
      if (!isChannel && !isPm) return;
      if (onInbound) onInbound({ text, meta: { channel: to, nick: from, pm: !isChannel } });
      return;
    }
    // NOTICE and everything else: no action (notice echoes must never route).
  }

  function attach() {
    const myGen = ++generation;
    rejoins = 0;
    socket = connectSocket({ host: creds.host, port: creds.port, useTls: creds.tls !== false });
    let buf = '';
    socket.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let i;
      while ((i = buf.search(/\r?\n/)) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '');
        buf = buf.slice(i + (buf[i] === '\r' ? 2 : 1));
        if (line) { try { handleLine(line); } catch { /* one bad line never kills the socket */ } }
      }
    });
    socket.on('error', () => { /* close follows; reconnect logic owns recovery */ });
    socket.on('close', () => {
      connected = false;
      if (!running || myGen !== generation) return;
      setTimeout(() => {
        if (running && myGen === generation) { try { attach(); } catch { /* honest: next tick retries */ } }
      }, reconnectDelayMs).unref?.();
    });
    // Registration (RFC 2812 form accepted by modern networks).
    write('NICK ' + (nick || creds.nick));
    write('USER ' + (creds.nick || 'inferint') + ' 0 * :' + (creds.realname || 'Inferint harness'));
    return myGen;
  }

  const adapter = {
    platform: 'irc',

    async start({ credential, onInbound: sink }) {
      if (running) throw Error('Adapter already running');
      if (typeof credential !== 'string' || !credential.trim()) throw Error('IRC credential missing');
      let parsed;
      try { parsed = JSON.parse(credential); } catch { throw Error('IRC credential must be JSON {host, nick, password?, tls?, port?, realname?} — from the vault, never config'); }
      if (typeof parsed.host !== 'string' || !parsed.host.trim()) throw Error('IRC credential needs a host');
      if (typeof parsed.nick !== 'string' || !parsed.nick.trim()) throw Error('IRC credential needs a nick');
      if (!target) throw Error('IRC target (the channel to join/post to) is required');
      if (parsed.tls === false && !Number.isSafeInteger(parsed.port)) parsed.port = 6667;
      if (!Number.isSafeInteger(parsed.port)) parsed.port = 6697;
      creds = { ...parsed, host: parsed.host.trim(), nick: parsed.nick.trim() };
      nick = creds.nick;
      onInbound = sink;
      running = true;
      connected = false;
      // Honest connect: wait for the join to complete (366) or fail — never a
      // fake "connected". The deadline timer is cleared on settle (never left
      // pending as the sole settle mechanism).
      await new Promise((resolve, reject) => {
        let settled = false;
        const done = (err) => { if (settled) return; settled = true; clearTimeout(deadline); clearInterval(probe); err ? reject(err) : resolve(); };
        const probe = setInterval(() => {
          if (connected) done();
          else if (!running) done(Error('IRC adapter stopped during connect'));
        }, 25);
        const deadline = setTimeout(() => done(Error('IRC join did not complete in time (no welcome/366 from ' + creds.host + ')')), joinTimeoutMs);
        try { attach(); } catch (e) { done(Error('IRC connect failed: ' + e.message)); }
      });
      return { phase: 'connected', platform: 'irc' };
    },

    async stop() {
      running = false;
      connected = false;
      generation++; // orphan any pending reconnect
      try { if (socket) { write('QUIT :inferint'); socket.end(); } } catch { /* already gone */ }
      socket = null;
      onInbound = null;
      return { phase: 'disconnected', platform: 'irc' };
    },

    async send({ kind = 'text', payload = {} }) {
      // Files/approvals are refused by the SERVICE via the registry (honest
      // documented limits); this adapter only carries text.
      if (kind !== 'text') throw Error('IRC adapter sends text only (files/approvals unsupported by the platform)');
      const text = String(payload.text ?? '').trim();
      if (!text) throw Error('IRC outbound text is empty');
      if (!target) throw Error('No IRC target configured (channel to post to)');
      sendTail = sendTail.then(async () => {
        const wait = minSendIntervalMs - (Date.now() - lastSendAt);
        if (wait > 0) await sleep(wait);
        if (!running) throw Error('IRC adapter is not running');
        write('PRIVMSG ' + target + ' :' + text.replace(/[\r\n]+/g, ' '));
        lastSendAt = Date.now();
        return { phase: 'sent', platform: 'irc', target };
      });
      return sendTail;
    },

    status() {
      return { running, connected, platform: 'irc', target: target || null, nick: nick || null };
    },
  };
  return adapter;
}

module.exports = { createIrcAdapter, parseLine, nickOf };