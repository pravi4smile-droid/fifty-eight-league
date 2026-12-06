// The access store (requests + people approved in the app) as one private
// blob. Read with useCache: false so an approval takes effect immediately.
import { get, put } from '@vercel/blob';

const KEY = 'access.json';

export const accessStore = {
    async read() {
        const r = await get(KEY, { access: 'private', useCache: false });
        if (!r || !r.stream) return null;
        const text = await new Response(r.stream).text();
        return text ? JSON.parse(text) : null;
    },
    async write(doc) {
        await put(KEY, JSON.stringify(doc, null, 2), {
            access: 'private', addRandomSuffix: false, allowOverwrite: true,
            contentType: 'application/json', cacheControlMaxAge: 60
        });
    }
};
