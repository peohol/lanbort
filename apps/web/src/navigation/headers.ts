import { friendScanHref } from "./routes";

/**
 * The only page that may use the camera: scanning another person's friend
 * code (PS-USR-014). Every other page's headers forbid it.
 */
export const usesCamera = (pathname: string) => pathname === friendScanHref;

/**
 * In the browser: the path the page's document was loaded with, not
 * navigated to since. Its security headers are that path's.
 */
export function loadedPath(): string {
  const entry = performance.getEntriesByType("navigation")[0];
  return entry ? new URL(entry.name).pathname : location.pathname;
}
