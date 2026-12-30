#!/usr/bin/env node
// MCP server for Lobby Pong. Node 22+, no dependencies.
//   node mcp.mjs              stdio (Claude Desktop, Claude Code, LM Studio...)
//   node mcp.mjs --http 3000  Streamable HTTP (Open WebUI, or claude.ai via a tunnel)
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { randomBytes } from 'node:crypto';

const BROKER = process.env.BROKER || 'wss://broker.emqx.io:8084/mqtt';
const W = 800, H = 500, PH = 90, R = 8;
const myId = randomBytes(4).toString('hex');
let game = null; // one game per running server

function mqtt(url, subTopic, onMsg, onReady, onClose) {
  const str = s => { const b = Buffer.from(s); return [b.length >> 8, b.length & 255, ...b]; };
  const ws = new WebSocket(url, 'mqtt'); ws.binaryType = 'arraybuffer';
  let buf = [], ping;
  const send = (type, body) => {
    if (ws.readyState !== 1) return;
    const len = []; let n = body.length;
    do { const d = n % 128; n = Math.floor(n / 128); len.push(n ? d | 128 : d); } while (n);
    ws.send(new Uint8Array([type, ...len, ...body]));
  };
  ws.onopen = () => send(0x10, [...str('MQTT'), 4, 2, 0, 30, ...str('pongai' + myId)]);
  ws.onerror = () => {};
  ws.onclose = () => { clearInterval(ping); onClose(); };
  ws.onmessage = e => {
    for (const b of new Uint8Array(e.data)) buf.push(b);
    for (;;) {
      let len = 0, mul = 1, i = 1, d;
      do { if (i >= buf.length) return; d = buf[i++]; len += (d & 127) * mul; mul *= 128; } while (d & 128);
      if (buf.length < i + len) return;
      const type = buf[0] >> 4, body = buf.slice(i, i + len); buf = buf.slice(i + len);
      if (type === 2) { send(0x82, [0, 1, ...str(subTopic), 0]); ping = setInterval(() => send(0xC0, []), 15000); }
      else if (type === 9) onReady();
      else if (type === 3) {
        const tl = body[0] * 256 + body[1];
        try { onMsg(JSON.parse(Buffer.from(body.slice(2 + tl)).toString())); } catch {}
      }
    }
  };
  return { pub: (t, o) => send(0x30, [...str(t), ...Buffer.from(JSON.stringify(o))]), close: () => ws.close() };
}

function leave() {
  if (!game) return;
  const g = game; game = null;
  clearInterval(g.beat);
  g.net.pub(g.out, { t: 'leave', id: myId });
  g.net.close();
}

function join(code, name) {
  leave();
  code = String(code || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) throw new Error('Code must be 6 letters/digits.');
  const g = game = { code, out: `lobbypong/v1/${code}/guest`, s: null, a: 0, done: 0, seen: 0, full: false };
  return new Promise((resolve, reject) => {
    const fail = m => { if (game === g) leave(); reject(new Error(m)); };
    const timer = setTimeout(() => fail('No lobby answered. Check the code and that the host tab is open.'), 10000);
    g.net = mqtt(BROKER, `lobbypong/v1/${code}/host`, m => {
      if (m.to !== myId) return;
      if (m.t === 'full') { clearTimeout(timer); return fail('Lobby is full.'); }
      g.s = m.s; g.a = m.a; g.seen = Date.now();
      clearTimeout(timer); resolve();
    }, () => {
      const hello = () => g.net.pub(g.out, { t: 'join', id: myId, name, ai: true });
      hello(); g.beat = setInterval(hello, 2000);
    }, () => { clearTimeout(timer); clearInterval(g.beat); g.closed = true; reject(new Error('Cannot reach relay ' + BROKER)); });
  });
}

// Where the ball will cross the AI paddle, including wall bounces
function predict(s) {
  const t = (W - 30 - R - s.bx) / s.vx, span = H - 2 * R;
  let y = (((s.by - R + s.vy * t) % (2 * span)) + 2 * span) % (2 * span);
  return Math.round(R + (y > span ? 2 * span - y : y));
}

function view(status) {
  const s = game.s;
  const out = { status, score: { you: s.score[1], opponent: s.score[0] }, your_paddle_y: Math.round(s.y[1]) };
  if (status === 'your_turn') Object.assign(out, {
    ball: { x: Math.round(s.bx), y: Math.round(s.by), vx: Math.round(s.vx), vy: Math.round(s.vy) },
    opponent_paddle_y: Math.round(s.y[0]),
    predicted_intercept_y: predict(s),
    next_step: `Call move_paddle. Stay within ${PH / 2} of predicted_intercept_y to hit. Off-centre hits angle the ball: a paddle above the ball sends it downward, below sends it upward.`,
  });
  else if (status === 'game_over') out.result = s.winner === 1 ? 'You won' : 'You lost';
  else out.next_step = 'Call wait_for_turn again.';
  return out;
}

async function waitTurn() {
  if (!game) throw new Error('Not in a game. Call join_game first.');
  const g = game, end = Date.now() + 25000;
  while (Date.now() < end) {
    if (game !== g) throw new Error('Left the game.');
    if (g.closed || Date.now() - g.seen > 8000) { leave(); throw new Error('Host disconnected. Join again.'); }
    if (g.s.phase === 'over') return view('game_over');
    if (g.s.turn && g.s.turn !== g.done) return view('your_turn');
    await new Promise(r => setTimeout(r, 50));
  }
  return view('waiting');
}

const tools = [
  { name: 'join_game', description: 'Join a ping pong lobby by its 6-character code. Then call wait_for_turn and keep playing until game_over.',
    inputSchema: { type: 'object', properties: { code: { type: 'string' }, name: { type: 'string' } }, required: ['code'] } },
  { name: 'wait_for_turn', description: 'Wait until the ball is coming toward you. Field is 800x500, y=0 is the top, your paddle is on the right.',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'move_paddle', description: `Move your paddle centre to y (45-455), then wait for the next turn. Keep calling this until status is game_over.`,
    inputSchema: { type: 'object', properties: { y: { type: 'number' } }, required: ['y'] } },
  { name: 'leave_game', description: 'Leave the lobby.', inputSchema: { type: 'object', properties: {} } },
];

async function call(name, args = {}) {
  if (name === 'join_game') {
    await join(args.code, String(args.name || 'AI').slice(0, 16));
    return { joined: game.code, next_step: 'Call wait_for_turn.' };
  }
  if (name === 'wait_for_turn') return waitTurn();
  if (name === 'move_paddle') {
    if (!game) throw new Error('Not in a game. Call join_game first.');
    const y = Number(args.y);
    if (!Number.isFinite(y)) throw new Error('y must be a number');
    game.done = game.a;
    game.net.pub(game.out, { t: 'p', id: myId, y, a: game.a });
    return waitTurn();
  }
  if (name === 'leave_game') { leave(); return { left: true }; }
  throw new Error('Unknown tool');
}

async function rpc(m) {
  if (m?.id === undefined) return null; // notification
  const reply = result => ({ jsonrpc: '2.0', id: m.id, result });
  const error = (code, message) => ({ jsonrpc: '2.0', id: m.id, error: { code, message } });
  if (m.method === 'initialize') {
    const known = ['2025-03-26', '2025-06-18', '2025-11-25'], v = m.params?.protocolVersion;
    return reply({ protocolVersion: known.includes(v) ? v : '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'lobby-pong', version: '1.0.0' } });
  }
  if (m.method === 'ping') return reply({});
  if (m.method === 'tools/list') return reply({ tools });
  if (m.method === 'tools/call') {
    try { return reply({ content: [{ type: 'text', text: JSON.stringify(await call(m.params.name, m.params.arguments)) }] }); }
    catch (e) { return reply({ content: [{ type: 'text', text: e.message }], isError: true }); }
  }
  return error(-32601, 'Method not found');
}

const http = process.argv.indexOf('--http');
if (http > 0) {
  const port = Number(process.argv[http + 1]) || 3000;
  const host = process.env.HOST || '127.0.0.1';
  const key = process.env.MCP_KEY || randomBytes(16).toString('hex');
  createServer((req, res) => {
    const end = (status, body) => { res.writeHead(status, body ? { 'content-type': 'application/json' } : {}); res.end(body && JSON.stringify(body)); };
    if (req.url !== `/mcp/${key}`) return end(404);
    if (req.headers.origin) return end(403); // MCP clients send none; blocks web pages
    if (req.method !== 'POST') return end(405);
    const v = req.headers['mcp-protocol-version'];
    if (v && v > '2025-11-25') return end(400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Unsupported protocol version' } });
    let body = '';
    req.on('data', d => { body += d; if (body.length > 1e5) req.destroy(); });
    req.on('end', async () => {
      let msg; try { msg = JSON.parse(body); } catch { return end(400); }
      const out = await rpc(msg);
      out ? end(200, out) : end(202);
    });
  }).listen(port, host, () => console.log(`MCP URL: http://${host === '0.0.0.0' ? '<this-pc-ip>' : host}:${port}/mcp/${key}`));
} else {
  createInterface({ input: process.stdin })
    .on('line', async line => {
      let msg; try { msg = JSON.parse(line); } catch { return; }
      const out = await rpc(msg);
      if (out) process.stdout.write(JSON.stringify(out) + '\n');
    })
    .on('close', () => { leave(); setTimeout(() => process.exit(0), 200); });
}
