import type { APIRoute } from 'astro';
import { serveMedia } from '../../lib/media';

// `/media/<key>`, e.g. /media/img/3/960.webp or /media/pdf/4/brosur-fronx.pdf. See src/lib/media.ts.
// Reference media is visible only to a logged-in admin (private, never cached by a shared cache).
export const GET: APIRoute = ({ params, locals }) => serveMedia(params.key ?? '', { admin: !!locals.admin });
