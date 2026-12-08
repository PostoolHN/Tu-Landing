const { createPublicKey, verify } = require('node:crypto');

function adminAccessConfig(env) {
  const origin = env.TULANDING_ADMIN_ORIGIN?.trim();
  const issuer = env.TULANDING_ACCESS_ISSUER?.trim();
  const audience = env.TULANDING_ACCESS_AUDIENCE?.trim();
  const email = env.TULANDING_ADMIN_EMAIL?.trim().toLowerCase();
  if (![origin, issuer, audience, email].some(Boolean)) return null;
  if (!/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(origin || '') ||
      !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer || '') ||
      !/^[a-f0-9]{64}$/i.test(audience || '') || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '')) {
    throw new Error('Completa el origen HTTPS, emisor, AUD y correo autorizado de Cloudflare Access.');
  }
  return { origin, host: new URL(origin).host, issuer, audience, email };
}

function protectedAdminRoute(route) {
  const pathname = route.toLowerCase();
  return ['/admin.html', '/admin.js', '/flujo-local.html', '/seguimiento-local'].includes(pathname) ||
    pathname.startsWith('/api/admin/');
}

function adminAccessVerifier(config, transport = fetch) {
  let keys = new Map();
  let loadedAt = 0;
  let inFlight;
  async function refreshKeys(now) {
    if (!inFlight) {
      loadedAt = now;
      inFlight = (async () => {
        const response = await transport(config.issuer + '/cdn-cgi/access/certs', {
          redirect: 'error', signal: AbortSignal.timeout(3500),
        });
        if (!response.ok) throw new Error('Cloudflare Access no devolvió sus claves.');
        const body = await response.json();
        keys = new Map(body.keys.filter(key => key.kty === 'RSA' && typeof key.kid === 'string')
          .map(key => [key.kid, createPublicKey({ key, format: 'jwk' })]));
      })().catch(() => { keys = new Map(); }).finally(() => { inFlight = undefined; });
    }
    await inFlight;
  }
  return async function verifyAccess(request) {
    const token = request.headers['cf-access-jwt-assertion'];
    if (request.headers.host !== config.host || typeof token !== 'string' || token.length > 8192 ||
        !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return false;
    try {
      const [head, body, signature] = token.split('.');
      const header = JSON.parse(Buffer.from(head, 'base64url'));
      const claims = JSON.parse(Buffer.from(body, 'base64url'));
      const now = Date.now();
      const seconds = Math.floor(now / 1000);
      if (header.alg !== 'RS256' || typeof header.kid !== 'string' || claims.type !== 'app' ||
          claims.iss !== config.issuer || !Array.isArray(claims.aud) || !claims.aud.includes(config.audience) ||
          typeof claims.email !== 'string' || claims.email.toLowerCase() !== config.email ||
          typeof claims.sub !== 'string' || !claims.sub || !Number.isSafeInteger(claims.exp) || claims.exp <= seconds ||
          (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > seconds))) return false;
      if (inFlight || now - loadedAt > 10 * 60 * 1000 || (!keys.has(header.kid) && now - loadedAt > 30 * 1000)) {
        await refreshKeys(now);
      }
      const key = keys.get(header.kid);
      return Boolean(key && verify('RSA-SHA256', Buffer.from(head + '.' + body), key, Buffer.from(signature, 'base64url')));
    } catch {
      return false;
    }
  };
}

module.exports = { adminAccessConfig, adminAccessVerifier, protectedAdminRoute };
