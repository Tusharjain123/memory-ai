/* vinext writes internal metadata keys such as
   `/use-cases/one-on-one-meetings:xm37r9:0` into the HTML (on
   `data-vinext-streamed-icon` and in the RSC payload). Googlebot picks these
   up as links and reports them as 404s, with a fresh batch after every deploy
   because the hash changes. Returns the real page path for such a key, or
   null when the path is a normal URL. */
const metadataKeyPattern = /^(\/[^:]*):[a-z0-9]+(?::\d+)?$/;

export function metadataKeyTarget(pathname: string): string | null {
  const match = metadataKeyPattern.exec(pathname);
  return match ? match[1] : null;
}
