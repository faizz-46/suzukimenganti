import type { APIRoute } from 'astro';
import { serveMedia } from '../../lib/media';

// `/media/<key>`, e.g. /media/img/3/960.webp or /media/pdf/4/file.pdf. See src/lib/media.ts.
export const GET: APIRoute = ({ params }) => serveMedia(params.key ?? '');
