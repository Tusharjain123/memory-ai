/**
 * This app's URL scheme (app.json "scheme"). Browser flows that hand control back
 * to the app (checkout, Pro, Google Calendar) end on these links; the backend
 * returns the same reweave:// links.
 */
export const APP_SCHEME = "reweave";

/** e.g. appLink("wallet") → "reweave://wallet". */
export function appLink(path: string): string {
  return `${APP_SCHEME}://${path}`;
}
