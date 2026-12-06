// Sign in with Google + an email allowlist. Shared by the Vercel functions
// (api/) and the local dev server (server.js). No dependencies: Node's crypto
// verifies Google's ID token and signs our own session tokens.
//
// Environment:
//   GOOGLE_CLIENT_ID  OAuth 2.0 Web client ID from Google Cloud Console
//   SESSION_SECRET    long random string used to sign session tokens
//   ALLOWED_EMAILS    who may always sign in, each mapped to their roster name:
//                     "anand@gmail.com=Anand, bobby@gmail.com=Bobby R"
//                     (comma or newline separated; "=" or ":" between)
//   ADMIN_EMAILS      optional; who can approve access requests. Defaults to
//                     the first email in ALLOWED_EMAILS.
//
// Everyone else can ask to join from the sign-in screen. Requests and the
// people approved in the app live in an "access store" ({ read, write } over
// one JSON document: { pending: [...], approved: [...] }) — a private blob in
// production, data/access.json locally.
import crypto from 'crypto';

const GOOGLE_CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const SESSION_DAYS = 60;

export function authConfig() {
    const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    const secret = process.env.SESSION_SECRET || '';
    const missing = [];
    if (!clientId) missing.push('GOOGLE_CLIENT_ID');
    if (secret.length < 16) missing.push('SESSION_SECRET (16+ chars)');
    if (!(process.env.ALLOWED_EMAILS || '').trim()) missing.push('ALLOWED_EMAILS');
    return { clientId, secret, error: missing.length ? 'Not configured: ' + missing.join(', ') : null };
}

// email (lower-case) -> roster name, from ALLOWED_EMAILS.
export function envAllowlist() {
    const map = new Map();
    for (const part of (process.env.ALLOWED_EMAILS || '').split(/[,\n;]+/)) {
        const m = part.trim().match(/^([^\s=:]+@[^\s=:]+)\s*(?:[=:]\s*(.+))?$/);
        if (!m) continue;
        const email = m[1].toLowerCase();
        map.set(email, cleanName(m[2]) || email.split('@')[0]);
    }
    return map;
}

export function adminEmails() {
    const list = (process.env.ADMIN_EMAILS || '').split(/[,\s;]+/).map(e => e.trim().toLowerCase()).filter(Boolean);
    if (list.length) return new Set(list);
    const first = envAllowlist().keys().next().value;
    return new Set(first ? [first] : []);
}

function cleanName(v) {
    return Array.from(String(v || '')).filter(ch => ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) !== 127)
        .join('').trim().slice(0, 40);
}

// ---- access store ------------------------------------------------------------

const MAX_PENDING = 50;

async function readAccess(store) {
    let doc = null;
    try { doc = await store.read(); } catch (_) { /* treat as empty */ }
    return {
        pending: Array.isArray(doc && doc.pending) ? doc.pending : [],
        approved: Array.isArray(doc && doc.approved) ? doc.approved : []
    };
}

// Everyone who may sign in: ALLOWED_EMAILS plus those approved in the app.
// Read on every request, so removing someone locks them out straight away.
export async function allowedUsers(store) {
    const map = new Map();
    if (store) (await readAccess(store)).approved.forEach(a => map.set(a.email, a.name));
    envAllowlist().forEach((name, email) => map.set(email, name));   // env wins
    return map;
}

const b64url = buf => Buffer.from(buf).toString('base64url');
const fromB64url = s => Buffer.from(s, 'base64url');

// ---- Google ID token -------------------------------------------------------

let certCache = { keys: null, until: 0 };
async function googleKeys(force) {
    if (!force && certCache.keys && Date.now() < certCache.until) return certCache.keys;
    const res = await fetch(GOOGLE_CERTS);
    if (!res.ok) throw new Error('Could not reach Google to verify sign-in');
    const { keys } = await res.json();
    const m = /max-age=(\d+)/.exec(res.headers.get('cache-control') || '');
    certCache = { keys, until: Date.now() + (m ? Number(m[1]) * 1000 : 3600e3) };
    return keys;
}

// Returns the verified claims, or throws with a message safe to show the user.
export async function verifyGoogleCredential(credential, clientId) {
    const parts = String(credential || '').split('.');
    if (parts.length !== 3) throw new Error('Invalid Google sign-in response');
    let header, claims;
    try {
        header = JSON.parse(fromB64url(parts[0]).toString('utf8'));
        claims = JSON.parse(fromB64url(parts[1]).toString('utf8'));
    } catch (_) { throw new Error('Invalid Google sign-in response'); }
    if (header.alg !== 'RS256' || !header.kid) throw new Error('Invalid Google sign-in response');

    let jwk = (await googleKeys(false)).find(k => k.kid === header.kid);
    if (!jwk) jwk = (await googleKeys(true)).find(k => k.kid === header.kid);   // keys rotated
    if (!jwk) throw new Error('Google sign-in could not be verified');

    const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const ok = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, fromB64url(parts[2]));
    if (!ok) throw new Error('Google sign-in could not be verified');

    const now = Math.floor(Date.now() / 1000);
    if (!GOOGLE_ISSUERS.has(claims.iss)) throw new Error('Google sign-in could not be verified');
    if (claims.aud !== clientId) throw new Error('Google sign-in was for a different app');
    if (!claims.exp || claims.exp < now - 60) throw new Error('Google sign-in expired — try again');
    if (!claims.email || claims.email_verified !== true) throw new Error('Your Google email is not verified');
    return claims;
}

// ---- our session token -------------------------------------------------------
// "<payload>.<hmac>" where payload is base64url JSON { e: email, x: expiry }.

function sign(data, secret) {
    return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}

export function createSession(email, secret) {
    const payload = b64url(JSON.stringify({ e: email, x: Date.now() + SESSION_DAYS * 864e5 }));
    return payload + '.' + sign(payload, secret);
}

// The signed-in user { email, name, admin }, or null. Checks the allowlist
// every time, and takes the name from it, so the History can't be spoofed.
export async function sessionUser(req, store) {
    const { secret, error } = authConfig();
    if (error) return null;
    const raw = req.headers['x-auth-token'];
    const token = String(Array.isArray(raw) ? raw[0] : (raw || ''));
    const dot = token.indexOf('.');
    if (dot < 1) return null;
    const payload = token.slice(0, dot);
    const expected = Buffer.from(sign(payload, secret));
    const given = Buffer.from(token.slice(dot + 1));
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
    let body;
    try { body = JSON.parse(fromB64url(payload).toString('utf8')); } catch (_) { return null; }
    if (!body || typeof body.e !== 'string' || !(body.x > Date.now())) return null;
    const name = (await allowedUsers(store)).get(body.e);
    return name ? { email: body.e, name, admin: adminEmails().has(body.e) } : null;
}

// Shared /api/login logic. GET -> { clientId } for the sign-in button.
// POST { credential } -> { ok, token, name, email, picture, admin }.
// Someone not on the list gets 403 with canRequest, so the page can offer
// "Request access". Returns [status, body].
export async function handleLogin(method, body, store) {
    const { clientId, secret, error } = authConfig();
    if (error) return [500, { ok: false, error }];
    if (method === 'GET') return [200, { ok: true, clientId }];
    if (method !== 'POST') return [405, { ok: false }];

    let claims;
    try { claims = await verifyGoogleCredential(body && body.credential, clientId); }
    catch (e) { return [401, { ok: false, error: e.message }]; }

    const email = String(claims.email).toLowerCase();
    const name = (await allowedUsers(store)).get(email);
    if (!name) {
        const pending = (await readAccess(store)).pending.find(p => p.email === email);
        return [403, {
            ok: false, canRequest: true, requested: !!pending, email,
            googleName: cleanName(claims.name),
            error: pending ? 'Your request is waiting for the organiser to approve it.'
                : email + ' is not on the league list yet.'
        }];
    }
    return [200, {
        ok: true, token: createSession(email, secret), name, email,
        picture: /^https:\/\/[\w.-]+\.googleusercontent\.com\//.test(claims.picture || '') ? claims.picture : '',
        admin: adminEmails().has(email)
    }];
}

// Shared /api/access logic. Returns [status, body].
//   POST { action: 'request', credential, name }       anyone with a Google account
//   GET                                                admin: the access lists
//   POST { action: 'approve', email, name }            admin
//   POST { action: 'deny' | 'remove', email }          admin
export async function handleAccess(method, body, req, store) {
    const { clientId, error } = authConfig();
    if (error) return [500, { ok: false, error }];
    body = body || {};

    if (method === 'POST' && body.action === 'request') {
        let claims;
        try { claims = await verifyGoogleCredential(body.credential, clientId); }
        catch (e) { return [401, { ok: false, error: e.message }]; }
        const email = String(claims.email).toLowerCase();
        if ((await allowedUsers(store)).has(email)) return [200, { ok: true, already: true }];
        const doc = await readAccess(store);
        const entry = {
            email, name: cleanName(body.name) || cleanName(claims.name) || email.split('@')[0],
            googleName: cleanName(claims.name), at: new Date().toISOString()
        };
        doc.pending = doc.pending.filter(p => p.email !== email);
        if (doc.pending.length >= MAX_PENDING) return [429, { ok: false, error: 'Too many pending requests — ask the organiser.' }];
        doc.pending.push(entry);
        await store.write(doc);
        return [200, { ok: true, requested: true }];
    }

    const user = await sessionUser(req, store);
    if (!user) return [401, { ok: false, error: 'unauthorized' }];
    if (!user.admin) return [403, { ok: false, error: 'Only the organiser can manage access.' }];

    const doc = await readAccess(store);
    const view = () => ({
        ok: true,
        pending: doc.pending,
        approved: doc.approved,
        fixed: [...envAllowlist()].map(([email, name]) => ({ email, name, admin: adminEmails().has(email) }))
    });
    if (method === 'GET') return [200, view()];
    if (method !== 'POST') return [405, { ok: false }];

    const email = String(body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) return [400, { ok: false, error: 'Missing email' }];
    const at = new Date().toISOString();
    if (body.action === 'approve') {
        const name = cleanName(body.name);
        if (!name) return [400, { ok: false, error: 'Pick the roster name for this person' }];
        doc.pending = doc.pending.filter(p => p.email !== email);
        doc.approved = doc.approved.filter(a => a.email !== email);
        doc.approved.push({ email, name, by: user.name, at });
    } else if (body.action === 'deny') {
        doc.pending = doc.pending.filter(p => p.email !== email);
    } else if (body.action === 'remove') {
        if (envAllowlist().has(email)) return [400, { ok: false, error: 'That person is set in ALLOWED_EMAILS on Vercel — remove them there.' }];
        doc.approved = doc.approved.filter(a => a.email !== email);
    } else {
        return [400, { ok: false, error: 'Unknown action' }];
    }
    await store.write(doc);
    return [200, view()];
}
