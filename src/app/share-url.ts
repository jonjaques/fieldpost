/**
 * A short, readable form of a shared link for the "Link copied" plate, so the
 * sender can see which view they sent without the full address taking over
 * the corner. Drops the scheme and a leading `www.`, then, when it is still
 * long, cuts from the middle: the host says where the link goes and the end
 * of the query says how far in it is zoomed.
 */
export function shortShareUrl(url: string, maxLength = 40): string {
  let short: string;
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === '/' && !parsed.search ? '' : parsed.pathname;
    short = `${parsed.host.replace(/^www\./, '')}${path}${parsed.search}`;
  } catch {
    short = url.replace(/^[a-z]+:\/\//i, '');
  }
  if (short.length <= maxLength) return short;
  const keep = maxLength - 1;
  const head = Math.ceil(keep / 2);
  return `${short.slice(0, head)}…${short.slice(short.length - (keep - head))}`;
}
