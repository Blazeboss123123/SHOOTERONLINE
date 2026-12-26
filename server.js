// Game server: static files plus online rooms (rooms.js).  node server.js [port] [--plain] [--no-open]
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib'), os = require('os'), crypto = require('crypto');
const { exec, spawn } = require('child_process');
const root = __dirname;
const hosted = !!(process.env.RENDER || process.env.PORT);
let port = +(/^\d+$/.test(process.argv[2] || '') ? process.argv[2] : process.env.PORT || 8080);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };

// Windows gives browsers the power-saving graphics chip on laptops that have two, and a page cannot ask for the other one. A command line can,
// but only for a fresh browser process, so the game gets a window and a small browser profile of its own.
function openGame(url) {
  const plain = () => exec(process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`);
  if (process.platform !== 'win32' || process.argv.includes('--plain') || !process.env.LOCALAPPDATA) return plain();
  const E = process.env, exe = ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'].flatMap(p => [E['ProgramFiles(x86)'], E.ProgramFiles, E.LOCALAPPDATA].filter(Boolean).map(d => path.join(d, p))).find(f => fs.existsSync(f));
  if (!exe) return plain();
  const c = spawn(exe, ['--app=' + url + '?fast', '--user-data-dir=' + path.join(E.LOCALAPPDATA, 'BreakwaterGame'), '--force_high_performance_gpu', '--no-first-run', '--no-default-browser-check', '--disable-sync', '--start-maximized'], { detached: true, stdio: 'ignore' });
  c.on('error', plain); c.unref();
}

// Only the files the page needs are served, compressed once and then kept in memory.
const FILES = /^(index\.html|style\.css|[a-z_]+(\.bundle)?\.js|three\.LICENSE\.txt|README\.md)$/, PRIVATE = /^(server|rooms|bake)\.js$/, cache = new Map();
function load(name) {
  let f = cache.get(name); if (f && hosted) return f; const file = path.join(root, name), st = fs.statSync(file); if (f && f.at === st.mtimeMs) return f;
  const raw = fs.readFileSync(file); f = { at: st.mtimeMs, raw, gz: zlib.gzipSync(raw, { level: 9 }), tag: '"' + crypto.createHash('sha1').update(raw).digest('hex').slice(0, 20) + '"' }; cache.set(name, f); return f;
}
const srv = http.createServer((req, res) => {
  let name; try { name = decodeURIComponent(req.url.split('?')[0]).slice(1) || 'index.html'; } catch (e) { res.writeHead(400); return res.end(); }
  if (name === 'healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  let f; try { if (!FILES.test(name) || PRIVATE.test(name)) throw 0; f = load(name); } catch (e) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
  const h = { 'Content-Type': types[path.extname(name)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: f.tag, Vary: 'Accept-Encoding', 'X-Content-Type-Options': 'nosniff' };
  if ((req.headers['if-none-match'] || '').includes(f.tag.slice(1, -1))) { res.writeHead(304, h); return res.end(); }
  const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || ''); if (gz) h['Content-Encoding'] = 'gzip'; const body = gz ? f.gz : f.raw; h['Content-Length'] = body.length; res.writeHead(200, h); res.end(req.method === 'HEAD' ? undefined : body);
});
let online = false;
try { require('./rooms.js').attach(srv, require('ws').WebSocketServer).wss.on('error', () => {}); online = true; } catch (e) { if (hosted) throw e; console.log('Online play is off: run "npm install" in this folder once to switch it on.'); }
srv.on('error', e => { if (e.code === 'EADDRINUSE' && !hosted && port < 8100) { port++; srv.listen(port, '0.0.0.0'); } else throw e; });
srv.on('listening', () => {
  const url = `http://localhost:${port}/`; console.log(`BREAKWATER is running at ${url}  (Ctrl+C to stop)`); if (hosted) return;
  if (online) for (const l of Object.values(os.networkInterfaces())) for (const i of l) if (i.family === 'IPv4' && !i.internal) console.log(`Friends on the same Wi-Fi can open  http://${i.address}:${port}/`);
  if (!process.argv.includes('--no-open')) openGame(url);
});
srv.listen(port, '0.0.0.0');
