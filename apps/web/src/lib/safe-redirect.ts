/**
 * Returns `target` only if it is a path on this site; otherwise `fallback`.
 * The `next` query parameter is attacker-controllable (it can be put in a link), so sending
 * a freshly signed-in user to whatever it says would be an open redirect.
 */
export function safeRedirectPath(target: string | null | undefined, fallback: string): string {
  if (!target) return fallback;
  // Must be an absolute path. "//host" and "/\host" are treated by browsers as other sites.
  if (!target.startsWith("/") || target.startsWith("//") || target.startsWith("/\\")) return fallback;
  // Control characters (tabs, newlines) are stripped by browsers and can disguise the above.
  if (/[\u0000-\u001f\u007f]/.test(target)) return fallback;

  try {
    const base = "http://commercehub.invalid";
    const url = new URL(target, base);
    if (url.origin !== base) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
