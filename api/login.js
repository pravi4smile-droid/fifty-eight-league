// /api/login — Sign in with Google.
//   GET            -> { ok, clientId }   (the client ID the sign-in button needs)
//   POST { credential } -> { ok, token, name, email }
// Only allowed emails get a session; others can request access. See lib/auth.js.
import { handleLogin } from '../lib/auth.js';
import { accessStore } from '../lib/access-blob.js';

export default async function handler(req, res) {
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
    try {
        const [status, out] = await handleLogin(req.method, body, accessStore);
        res.status(status).json(out);
    } catch (e) {
        res.status(500).json({ ok: false, error: e.message });
    }
}
