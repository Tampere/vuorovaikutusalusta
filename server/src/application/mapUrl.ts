/**
 * Parses an entry of ALLOWED_IFRAME_DOMAINS, e.g. `https://kartat.tampere.fi`, `kartat.tampere.fi`
 * or `https://*.tampere.fi`. Scheme defaults to HTTPS.
 */
function parseAllowedSource(source: string) {
  const [, scheme = 'https:', wildcard, host] =
    source.match(/^(https?:)?(?:\/\/)?(\*\.)?([^*]+)$/i) ?? [];
  const url = host && URL.parse(`${scheme}//${host}`);
  return url ? { url, isWildcard: Boolean(wildcard) } : null;
}

/**
 * Parses the URL of a map publication, if the server is allowed to make requests to it.
 *
 * Maps are displayed inside an iframe, so all usable map servers are already listed in
 * ALLOWED_IFRAME_DOMAINS (space separated CSP sources). Unsupported entries (e.g. `*` or `https:`)
 * don't allow anything.
 * @param mapUrl Map publication URL
 * @returns Parsed URL, or null if the URL is invalid or its server is not allowed
 */
export function parseAllowedMapUrl(mapUrl: string): URL | null {
  const url = URL.parse(mapUrl);
  if (!url) {
    return null;
  }

  const isAllowed = (process.env.ALLOWED_IFRAME_DOMAINS ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map(parseAllowedSource)
    .some(
      (allowed) =>
        allowed &&
        // Same as in CSP, a HTTP source also allows HTTPS
        ['https:', allowed.url.protocol].includes(url.protocol) &&
        url.port === allowed.url.port &&
        (allowed.isWildcard
          ? url.hostname.endsWith(`.${allowed.url.hostname}`)
          : url.hostname === allowed.url.hostname),
    );

  return isAllowed ? url : null;
}
