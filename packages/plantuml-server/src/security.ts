import { isIP } from 'node:net';

import type { MiddlewareHandler } from 'hono';

import { normalizeHostname } from './options.js';

/**
 * Request guards for a local, unauthenticated server.
 *
 * Threats: (1) DNS rebinding: a web page on evil.example re-points its name
 * at 127.0.0.1 and then talks to us "same-origin"; the Host header still says
 * evil.example. (2) Cross-site requests (CSRF) from any page the user visits.
 * (3) Other sites embedding our responses (frames, <img>, <script>).
 */

/** Names that always resolve to this machine (RFC 6761 `.localhost`). */
function isLoopbackName(hostname: string): boolean {
  return hostname === 'localhost' || hostname.endsWith('.localhost');
}

/**
 * Host header allowlist (DNS rebinding defence). IP literals are accepted:
 * a rebinding attack needs a DNS name the attacker controls, and the browser
 * sends that name, never an IP, in Host. So only *names* need allowing:
 * localhost names always, anything else via --allowed-host.
 */
export function hostGuard(allowedHosts: readonly string[]): MiddlewareHandler {
  const allowed = new Set(allowedHosts.map(normalizeHostname));
  return async (c, next) => {
    const header = c.req.header('host');
    const hostname = header ? normalizeHostname(header) : '';
    if (
      hostname &&
      (isIP(hostname) !== 0 ||
        isLoopbackName(hostname) ||
        allowed.has(hostname))
    ) {
      return next();
    }
    return c.text(
      header
        ? `Blocked request: host "${hostname}" is not allowed.\nTo allow it, restart with --allowed-host ${hostname}\n`
        : 'Blocked request: missing Host header.\n',
      403,
    );
  };
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * API guard (CSRF defence), for /api/*:
 * - Browsers mark cross-site requests with `Sec-Fetch-Site`; only
 *   same-origin (our UI) and none (typed into the address bar) pass.
 * - When an Origin header is present it must be our own origin.
 * - Writes must be `application/json`: HTML forms cannot send that, and a
 *   cross-origin fetch with it needs a CORS preflight, which we never grant.
 * Clients without these headers (curl, scripts) are local tools and pass.
 */
export function apiGuard(): MiddlewareHandler {
  return async (c, next) => {
    const site = c.req.header('sec-fetch-site');
    if (site && site !== 'same-origin' && site !== 'none') {
      return c.json({ error: 'Cross-site request blocked' }, 403);
    }
    const origin = c.req.header('origin');
    if (origin) {
      // Origin includes the scheme; this server only speaks http.
      const own = `http://${c.req.header('host') ?? ''}`.toLowerCase();
      if (origin.toLowerCase() !== own) {
        return c.json({ error: 'Cross-origin request blocked' }, 403);
      }
    }
    if (!SAFE_METHODS.has(c.req.method)) {
      const type = c.req.header('content-type') ?? '';
      const hasBody =
        c.req.header('content-length') !== undefined &&
        c.req.header('content-length') !== '0';
      if ((hasBody || type) && !/^application\/json\s*(;|$)/i.test(type)) {
        return c.json({ error: 'Content-Type must be application/json' }, 415);
      }
    }
    return next();
  };
}

/** Headers for every response. */
export function securityHeaders(): MiddlewareHandler {
  return async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    // No framing by other sites (clickjacking), no cross-site embedding of
    // our responses (<img>/<script> pointing at the API or files).
    c.header('X-Frame-Options', 'DENY');
    c.header('Content-Security-Policy', "frame-ancestors 'none'");
    c.header('Cross-Origin-Resource-Policy', 'same-origin');
  };
}
