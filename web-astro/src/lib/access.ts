/* How people get the app today. The Android app ships through a Google Play
   closed test whose testers are this public Google Group: joining the group
   is what lets the Play opt-in link install the app. Swap these for the
   public store listing once the app is in production. */

/** Public Google Group ("Anyone can join") that the closed test admits. */
export const testersGroupUrl = "https://groups.google.com/g/reweave-testers";

/** Play's opt-in page for the closed test; works once the visitor has joined the group.
    It only renders in a browser: on Android the Play app intercepts the link and
    shows an empty sheet, so it is offered as a fallback, not the main install link. */
export const playTestingUrl = "https://play.google.com/apps/testing/app.tryreweave";

/** Store listing. The Play app opens it natively and lets group members install the test build. */
export const playStoreUrl = "https://play.google.com/store/apps/details?id=app.tryreweave";
