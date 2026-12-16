import { searchAll, resolveStream } from './lib/router.js';

const ALLOWED_PROXY_HOSTS = [
  'arcod.xyz',
  'pencarimovie.com',
  'archive.org',
  'saavncdn.com',
  'jiosaavn.com',
  'monochrome.st',
  'audius.co',
  'qobuz.com',
  'tidal.com',
];

function isAllowedProxyHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return ALLOWED_PROXY_HOSTS.some((d) => h === d || h.endsWith(`.${d}`));
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Range, Content-Type',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
};

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
    try {
      const url = new URL(request.url);
      if (url.pathname === '/manifest.json' || url.pathname === '/') {
        return json(200, {
          id: 'bitchord-hires-cloud',
          name: 'Hi-Res Lossless (Cloudflare)',
          version: '2.2.0',
          description: '24/7 Edge-hosted Arcod + PencariMusic + Tidal + Internet Archive FLAC + JioSaavn 320k with CORS-enabled FLAC stream proxy.',
          resources: ['search', 'stream'],
          bitchordAuth: false,
          checkValidLossless: 1,
          allowDownloads: 1,
          settings: [
            {
              key: 'quality',
              type: 'select',
              default: 'lossless',
              options: [
                { label: 'Lossless (FLAC, up to 24/192)', value: 'lossless' },
                { label: 'High (FLAC, up to 24/96)', value: 'high' },
                { label: 'Low (data saver)', value: 'low' },
              ],
            },
            {
              key: 'atmos',
              type: 'select',
              default: 'auto',
              options: [
                { label: 'Stereo only', value: 'stereo' },
                { label: 'Dolby Atmos when available', value: 'auto' },
              ],
            },
          ],
        });
      }

      if (url.pathname === '/health') {
        return json(200, { ok: true, edge: true });
      }

      if (url.pathname === '/proxy') {
        const target = url.searchParams.get('u');
        if (!target || !/^https:\/\//i.test(target)) return json(400, { error: 'Invalid URL' });
        let targetUrl;
        try {
          targetUrl = new URL(target);
        } catch {
          return json(400, { error: 'Invalid URL' });
        }
        if (!isAllowedProxyHost(targetUrl.hostname)) return json(403, { error: 'Host not allowlisted' });
        const headers = new Headers();
        const range = request.headers.get('Range');
        if (range) headers.set('Range', range);
        headers.set('User-Agent', 'bitchord-hires-addon/1.0');
        const upstream = await fetch(target, { method: request.method, headers, redirect: 'follow' });
        const outHeaders = new Headers(CORS_HEADERS);
        for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
          const v = upstream.headers.get(h);
          if (v) outHeaders.set(h, v);
        }
        return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
      }

      if (url.pathname === '/search') {
        const q = url.searchParams.get('q') || `${url.searchParams.get('title') ?? ''} ${url.searchParams.get('artist') ?? ''}`.trim();
        const quality = url.searchParams.get('quality') ?? 'LOSSLESS';
        const result = await searchAll(q, quality);
        return json(200, result);
      }

      if (url.pathname.startsWith('/stream/')) {
        const id = decodeURIComponent(url.pathname.slice('/stream/'.length));
        const quality = url.searchParams.get('quality') ?? 'LOSSLESS';
        const atmos = url.searchParams.get('atmos') ?? 'auto';
        const resolved = await resolveStream(id, quality, atmos);
        if (!resolved) return json(404, { error: 'Not found' });
        const proxiedUrl = `${url.origin}/proxy?u=${encodeURIComponent(resolved.url)}`;
        return json(200, { ...resolved, url: proxiedUrl });
      }

      return json(404, { error: 'Not found' });
    } catch (err) {
      return json(500, { error: err instanceof Error ? err.message : String(err) });
    }
  },
};
