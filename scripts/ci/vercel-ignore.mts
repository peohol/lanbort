/**
 * Vercel's «Ignored Build Step» (`ignoreCommand` in apps/web/vercel.json):
 * a production build is skipped when everything since the last successful
 * deployment is documentation (the `docs` scope of
 * packages/contracts/src/ci-scope.ts), since it does not change the app.
 * Exit 0 skips the build, anything else builds, so whatever cannot be
 * told builds. Runs with Node alone, before any install.
 */
import { execFileSync } from "node:child_process";
import {
  classifyChange,
  gitPaths,
} from "../../packages/contracts/src/ci-scope.ts";

const env = process.env;
const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8" }).trim();

function build(why: string): never {
  console.log(`Bygger: ${why}.`);
  process.exit(1);
}

const previous = env.VERCEL_GIT_PREVIOUS_SHA;
if (env.VERCEL_ENV !== "production") build("ikke en produksjonsutrulling");
if (!previous) build("ingen tidligere vellykket utrulling å sammenligne med");

try {
  // The clone is shallow: fetch the deployed commit itself if it is not
  // there. A diff needs only the two commits.
  try {
    git("cat-file", "-e", `${previous}^{commit}`);
  } catch {
    git(
      "fetch",
      "--depth=1",
      `https://github.com/${env.VERCEL_GIT_REPO_OWNER}/${env.VERCEL_GIT_REPO_SLUG}.git`,
      previous,
    );
  }
  const paths = gitPaths(
    git("diff", "--name-only", "--no-renames", "-z", previous, "HEAD"),
  );
  const { scope } = classifyChange(paths);

  if (paths.length === 0 || scope !== "docs") {
    build(
      `${paths.length} filer endret siden ${previous.slice(0, 7)}, omfang ${scope}`,
    );
  }
  console.log(
    `Hopper over bygget: bare dokumentasjon er endret siden ${previous.slice(0, 7)} (${paths.length} filer).`,
  );
  process.exit(0);
} catch (error) {
  build(`kunne ikke sammenligne med forrige utrulling (${String(error)})`);
}
