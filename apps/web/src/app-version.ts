/**
 * The version of the app this build is: the deployment's commit, shortened,
 * or `lokal`. Set once by `next.config.ts` and built into both the server
 * and the browser's code, so an open tab can tell when the server it talks
 * to has moved on (`AppUpdated`). The pilot records it with each result.
 */
export const appVersion: string = process.env.LANBORT_APP_VERSION || "lokal";
