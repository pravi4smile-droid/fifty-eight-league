// /api/access — ask to join the league, and (organiser only) approve or deny.
// See handleAccess in lib/auth.js.
import { handleAccess } from '../lib/auth.js';
import { accessStore } from '../lib/access-blob.js';

export default async function handler(req, res) {
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
    try {
        const [status, out] = await handleAccess(req.method, body, req, accessStore);
        res.status(status).json(out);
    } catch (e) {
        res.status(500).json({ ok: false, error: e.message });
    }
}
