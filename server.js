// Local development server - mimics the Vercel API using file storage
// Run: node server.js  (production uses api/ serverless functions + Vercel Blob)
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { AUDIT_MAX, diffData } from './lib/audit.js';
import { authConfig, envAllowlist, handleAccess, handleLogin, sessionUser } from './lib/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'thuruppu-data.json');
const AUDIT_FILE = path.join(DATA_DIR, 'audit.json');
const ACCESS_FILE = path.join(DATA_DIR, 'access.json');

// Access requests + people approved in the app (a private blob in production).
const accessStore = {
    async read() { try { return JSON.parse(fs.readFileSync(ACCESS_FILE, 'utf8')); } catch (e) { return null; } },
    async write(doc) { fs.writeFileSync(ACCESS_FILE, JSON.stringify(doc, null, 2)); }
};

// Load a local .env file (git-ignored) for dev credentials — no secrets in code.
const ENV_FILE = path.join(__dirname, '.env');
if (fs.existsSync(ENV_FILE)) {
    for (const line of fs.readFileSync(ENV_FILE, 'utf8').split('\n')) {
        const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/);
        if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
}

if (authConfig().error) {
    console.error(authConfig().error + '. Copy .env.example to .env and set them.');
    process.exit(1);
}

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

function readData() {
    try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); }
    catch (e) { return { season: [], roster: [] }; }
}

function readAudit() {
    try { return JSON.parse(fs.readFileSync(AUDIT_FILE, 'utf8')).entries || []; }
    catch (e) { return []; }
}

// Append what changed between `before` and `after`. Mirrors the audit log the
// Blob API keeps in production, so a change looks the same in both places.
function appendAudit(before, after, actor) {
    try {
        const entries = diffData(before, after);
        if (!entries.length) return;
        const at = new Date().toISOString();
        let log = readAudit().concat(entries.map(e => ({ at, actor, action: e.action, lines: e.lines })));
        if (log.length > AUDIT_MAX) log = log.slice(log.length - AUDIT_MAX);
        fs.writeFileSync(AUDIT_FILE, JSON.stringify({ entries: log }, null, 2));
    } catch (e) { /* the log never fails a save */ }
}

function readBody(req) {
    return new Promise(resolve => {
        let body = '';
        req.on('data', c => { body += c; if (body.length > 10e6) req.destroy(); });
        req.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { resolve(null); } });
    });
}

function json(res, code, obj) {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(obj));
}

const MIME = {
    '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json'
};

const server = http.createServer(async (req, res) => {
    const url = req.url.split('?')[0];

    if (url === '/api/login') {
        const body = req.method === 'POST' ? await readBody(req) : null;
        const [status, out] = await handleLogin(req.method, body, accessStore);
        return json(res, status, out);
    }

    if (url === '/api/access') {
        const body = req.method === 'POST' ? await readBody(req) : null;
        const [status, out] = await handleAccess(req.method, body, req, accessStore);
        return json(res, status, out);
    }

    if (url === '/api/data') {
        const user = await sessionUser(req, accessStore);
        if (!user) return json(res, 401, { ok: false, error: 'unauthorized' });
        if (req.method === 'GET') {
            if (/[?&]audit=1(&|$)/.test(req.url)) return json(res, 200, { entries: readAudit() });
            return json(res, 200, readData());
        }
        if (req.method === 'POST') {
            const data = await readBody(req);
            if (!data) return json(res, 400, { ok: false, error: 'invalid body' });
            const before = readData();
            fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
            appendAudit(before, data, user.name);
            return json(res, 200, { ok: true, savedAt: new Date().toISOString() });
        }
        return json(res, 405, { ok: false });
    }

    // static
    let filePath = path.join(__dirname, url === '/' ? 'index.html' : path.normalize(url).replace(/^(\.\.[\/\\])+/, ''));
    if (!filePath.startsWith(__dirname)) { res.writeHead(403); return res.end(); }
    fs.readFile(filePath, (err, content) => {
        if (err) { res.writeHead(404); return res.end('Not found'); }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
        res.end(content);
    });
});

server.listen(PORT, () => {
    console.log('Thuruppu Tracker (local dev) at http://localhost:' + PORT);
    console.log('Sign in with Google — ' + envAllowlist().size + ' emails in ALLOWED_EMAILS');
});
