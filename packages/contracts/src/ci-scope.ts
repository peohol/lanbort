/**
 * The risk-based CI model (local-development.md «CI-kontroller»): which of
 * the CI workflow's jobs a change needs, decided from every file the
 * change touches, and the one check that passes only when each of those
 * jobs ran and passed. The workflow runs this file with Node directly, so
 * it has no imports and only types that Node can strip.
 */

/** From narrowest to broadest; a change gets the broadest of its files. */
export const ciScopes = ["docs", "visual", "full"] as const;
export type CiScope = (typeof ciScopes)[number];

/** The jobs of the CI workflow (.github/workflows/ci.yml) that test. */
export const ciJobs = ["quality", "database", "e2e", "security"] as const;
export type CiJob = (typeof ciJobs)[number];

/** The workflow's job that decides the scope. */
export const ciScopeJob = "classify";

/**
 * The one check main requires: it passes only when every job the change
 * needs ran to the end and passed. The jobs it does not need are skipped,
 * and GitHub counts a skipped check as passed, so none of them may be
 * required on its own.
 */
export const ciVerdictJob = "required";

/** What each scope is, in words. */
export const ciScopeNames: Record<CiScope, string> = {
  docs: "dokumentasjon og designprototyper",
  visual: "avgrensede visuelle endringer",
  full: "kode og oppsett (full kontroll)",
};

/**
 * The jobs each scope needs, and what each of them runs then. A job not
 * listed is not relevant for the scope and is skipped.
 */
export const ciScopeJobs: Record<CiScope, Partial<Record<CiJob, string>>> = {
  docs: {
    quality:
      "enhetstester, blant dem dokumentene som kontrolleres mot koden, og formatering",
    security: "avhengigheter og hemmeligheter",
  },
  visual: {
    quality: "lint, typer, enhetstester, formatering og produksjonsbygg",
    e2e: "visuelt utvalg av nettlesertestene",
    security: "avhengigheter og hemmeligheter",
  },
  full: {
    quality: "lint, typer, enhetstester, formatering og produksjonsbygg",
    database: "migrasjoner, pgTAP, databasetyper og integrasjonstester",
    e2e: "alle nettlesertestene",
    security: "avhengigheter og hemmeligheter",
  },
};

/** Only a full run runs this job, so a run where it passed ran everything. */
export const ciFullRunJob: CiJob = "database";

/**
 * The browser tests of a visual change, as Playwright's file filters:
 * every page on phone and desktop with axe, layout, keyboard and both
 * colour schemes, the theme setting, and the smoke test.
 */
export const ciVisualSpecs = ["accessibility", "appearance", "smoke"] as const;

interface ScopeRule {
  readonly scope: CiScope;
  readonly why: string;
  readonly pattern: RegExp;
}

/**
 * The first rule a path matches decides its scope; a path no rule matches
 * is code and gets full control. Only what cannot change how the app runs
 * is narrower: documentation and design prototypes, and the styles of a
 * single page. Shared components, global styles, dependencies, the
 * database, CI, private chat and all other code get full control.
 */
const rules: readonly ScopeRule[] = [
  // No code reads Markdown when it runs or builds; the unit tests that
  // hold documents to the code run for documentation too.
  { scope: "docs", why: "dokumentasjon", pattern: /\.md$/ },
  { scope: "full", why: "CI-oppsett", pattern: /^\.github\// },
  {
    scope: "full",
    why: "avhengigheter",
    pattern:
      /(^|\/)package\.json$|^pnpm-(lock|workspace)\.yaml$|^\.node-version$|^\.npmrc$/,
  },
  { scope: "full", why: "database", pattern: /^supabase\// },
  { scope: "docs", why: "designprototyper", pattern: /^design\// },
  { scope: "docs", why: "dokumentasjon", pattern: /^docs\// },
  {
    scope: "visual",
    why: "stiler for én side eller ett område",
    pattern: /^apps\/web\/src\/app\/.+\.module\.css$/,
  },
];

const code = "kode";

export interface ClassifiedFile {
  readonly path: string;
  readonly scope: CiScope;
  readonly why: string;
}

/** The scope of one changed path. */
export function classifyPath(path: string): ClassifiedFile {
  const rule = rules.find((each) => each.pattern.test(path));

  return rule
    ? { path, scope: rule.scope, why: rule.why }
    : { path, scope: "full", why: code };
}

export interface Classification {
  readonly scope: CiScope;
  readonly files: readonly ClassifiedFile[];
}

/**
 * The scope of a change from every path it adds, changes, deletes or
 * renames (both names): the broadest of them. A change without files is
 * the narrowest.
 */
export function classifyChange(paths: readonly string[]): Classification {
  const files = [...new Set(paths.filter((path) => path !== ""))].map(
    classifyPath,
  );
  const scope = ciScopes[
    Math.max(0, ...files.map((file) => ciScopes.indexOf(file.scope)))
  ] as CiScope;

  return { scope, files };
}

/**
 * The paths in the output of `git diff --name-only -z`: separated by NUL
 * and never quoted, so names such as «Lånbort - …» come through as they are.
 */
export const gitPaths = (output: string) =>
  output.split("\0").filter((path) => path !== "");

/** Whether a scope needs a job. */
export const ciNeeds = (scope: CiScope, job: CiJob) =>
  ciScopeJobs[scope][job] !== undefined;

/** How a job stands for one version, as it is shown everywhere. */
export const ciJobStates = {
  passed: "bestått",
  irrelevant: "ikke relevant",
  failed: "feilet",
  missing: "mangler",
  running: "kjører",
} as const;
export type CiJobState = keyof typeof ciJobStates;

export interface CiVerdictRow {
  readonly job: CiJob;
  readonly required: boolean;
  readonly runs: string | undefined;
  readonly state: CiJobState;
}

export interface CiVerdict {
  readonly passed: boolean;
  readonly scope: CiScope | undefined;
  readonly rows: readonly CiVerdictRow[];
}

/**
 * The verdict of one run, from the scope and each job's result as GitHub
 * Actions gives them (`success`, `failure`, `cancelled`, `skipped`). It
 * passes only when the scope is known and every job it needs succeeded.
 * A job that ran and did not pass fails the run even when it was not
 * needed, and one that was needed but skipped or never ran is missing.
 */
export function ciVerdict(
  scope: CiScope | undefined,
  results: Readonly<Partial<Record<string, string>>>,
): CiVerdict {
  const rows = ciJobs.map((job): CiVerdictRow => {
    const required = scope === undefined || ciNeeds(scope, job);
    const result = results[job];
    const state: CiJobState =
      result === "success"
        ? "passed"
        : result === "failure" || result === "cancelled"
          ? "failed"
          : required
            ? "missing"
            : "irrelevant";

    return {
      job,
      required,
      runs: scope === undefined ? undefined : ciScopeJobs[scope][job],
      state,
    };
  });

  return {
    passed:
      scope !== undefined &&
      rows.every((row) =>
        row.required ? row.state === "passed" : row.state !== "failed",
      ),
    scope,
    rows,
  };
}

export interface CiRun {
  readonly id: number;
  readonly sha: string;
}

/**
 * The newest commit on main whose CI passed with every job (`ciFullRunJob`
 * ran and passed), among the successful runs given newest first: the
 * point from which main's next run judges what has changed. None when no
 * such run is an ancestor of the commit being tested, or `limit` runs
 * have been looked at without one.
 */
export async function newestFullyTested(
  runs: readonly CiRun[],
  {
    isAncestor,
    ranEverything,
    limit = 20,
  }: {
    isAncestor: (sha: string) => Promise<boolean>;
    ranEverything: (run: CiRun) => Promise<boolean>;
    limit?: number;
  },
): Promise<CiRun | undefined> {
  for (const run of runs.slice(0, limit)) {
    if ((await isAncestor(run.sha)) && (await ranEverything(run))) return run;
  }

  return undefined;
}
