import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_PATH =
  /(^|\/)(login|signin|sign-in|auth|oauth|checkout|payment|payments|billing|password|verify|verification|wallet|bank|account)(\/|$)/i;

const MAX_URL_LENGTH = 2048;
const DNS_CACHE_MS = 5000;
const publicDnsCache = new Map();

function ipv4ToNumber(ip) {
  return ip.split('.').reduce((n, oct) => (n << 8) + Number(oct), 0) >>> 0;
}

function inRange(ip, start, end) {
  const n = ipv4ToNumber(ip);
  return n >= ipv4ToNumber(start) && n <= ipv4ToNumber(end);
}

function normalizeIpLiteral(ip) {
  const value = String(ip || '').toLowerCase().split('%')[0];
  if (!value.startsWith('::ffff:')) return value;

  const tail = value.slice(7);
  if (net.isIP(tail) === 4) return tail;

  const groups = tail.split(':');
  if (groups.length === 2) {
    const high = Number.parseInt(groups[0], 16);
    const low = Number.parseInt(groups[1], 16);
    if (Number.isFinite(high) && Number.isFinite(low)) {
      return [
        (high >> 8) & 255,
        high & 255,
        (low >> 8) & 255,
        low & 255,
      ].join('.');
    }
  }
  return value;
}

export function isPrivateIp(ip) {
  const value = normalizeIpLiteral(ip);
  const kind = net.isIP(value);

  if (kind === 4) {
    return (
      inRange(value, '0.0.0.0', '0.255.255.255') ||
      inRange(value, '10.0.0.0', '10.255.255.255') ||
      inRange(value, '100.64.0.0', '100.127.255.255') ||
      inRange(value, '127.0.0.0', '127.255.255.255') ||
      inRange(value, '169.254.0.0', '169.254.255.255') ||
      inRange(value, '172.16.0.0', '172.31.255.255') ||
      inRange(value, '192.0.0.0', '192.0.0.255') ||
      inRange(value, '192.0.2.0', '192.0.2.255') ||
      inRange(value, '192.88.99.0', '192.88.99.255') ||
      inRange(value, '192.168.0.0', '192.168.255.255') ||
      inRange(value, '198.18.0.0', '198.19.255.255') ||
      inRange(value, '198.51.100.0', '198.51.100.255') ||
      inRange(value, '203.0.113.0', '203.0.113.255') ||
      inRange(value, '224.0.0.0', '239.255.255.255') ||
      inRange(value, '240.0.0.0', '255.255.255.255')
    );
  }

  if (kind === 6) {
    // Only global-unicast 2000::/3 addresses are considered routable here.
    // IPv4-mapped IPv6 is normalized above and checked using the IPv4 ranges.
    return (
      value === '::' ||
      value === '::1' ||
      !/^[23]/.test(value) ||
      value.startsWith('2001:db8:') ||
      value.startsWith('2002:') ||
      value.startsWith('64:ff9b:') ||
      value.startsWith('100:')
    );
  }

  return true;
}

function parsedHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl.length > MAX_URL_LENGTH) {
    const error = new Error('URL inválida ou muito longa.');
    error.statusCode = 400;
    throw error;
  }

  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    const error = new Error('URL inválida.');
    error.statusCode = 400;
    throw error;
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    const error = new Error('Apenas URLs HTTP/HTTPS são aceitas.');
    error.statusCode = 400;
    throw error;
  }
  if (url.username || url.password) {
    const error = new Error('URLs com usuário ou senha não são aceitas.');
    error.statusCode = 400;
    throw error;
  }

  return url;
}

function hostnameOf(url) {
  return url.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
}

export function isObviouslyPrivateUrl(rawUrl) {
  try {
    const url = parsedHttpUrl(rawUrl);
    const host = hostnameOf(url);
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.home.arpa') ||
      host === 'metadata.google.internal'
    ) {
      return true;
    }
    return net.isIP(host) ? isPrivateIp(host) : false;
  } catch {
    return true;
  }
}

export async function assertPublicNetworkUrl(rawUrl) {
  const url = parsedHttpUrl(rawUrl);
  const host = hostnameOf(url);

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host === 'metadata.google.internal'
  ) {
    const error = new Error('Endereços locais/privados não são permitidos.');
    error.statusCode = 400;
    throw error;
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      const error = new Error('Endereços IP locais, reservados ou privados não são permitidos.');
      error.statusCode = 400;
      throw error;
    }
    return url;
  }

  const cached = publicDnsCache.get(host);
  if (cached && cached.expiresAt > Date.now()) {
    if (!cached.isPublic) {
      const error = new Error('O domínio resolve para uma rede local/privada.');
      error.statusCode = 400;
      throw error;
    }
    return url;
  }

  let records;
  try {
    records = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    const error = new Error('Não foi possível resolver o domínio.');
    error.statusCode = 400;
    throw error;
  }

  const isPublic = records.length > 0 && records.every(record => !isPrivateIp(record.address));
  publicDnsCache.set(host, { isPublic, expiresAt: Date.now() + DNS_CACHE_MS });

  if (!isPublic) {
    const error = new Error('O domínio resolve para uma rede local/privada ou endereço reservado.');
    error.statusCode = 400;
    throw error;
  }

  return url;
}

export async function assertPublicProductUrl(rawUrl) {
  const url = await assertPublicNetworkUrl(rawUrl);

  if (BLOCKED_PATH.test(url.pathname)) {
    const error = new Error('Login, conta, checkout e pagamento não são clonados.');
    error.statusCode = 400;
    throw error;
  }

  return url;
}

export async function assertNoSensitivePage(page) {
  const sensitive = await page.evaluate(() => {
    const password = document.querySelector('input[type="password"]');
    const payment = document.querySelector(
      'input[autocomplete^="cc-"],input[name*="card" i],input[id*="card" i],input[name*="cvv" i],input[name*="cvc" i]'
    );
    return Boolean(password || payment);
  });

  if (sensitive) {
    const error = new Error('A página parece conter autenticação ou pagamento.');
    error.statusCode = 400;
    throw error;
  }
}
