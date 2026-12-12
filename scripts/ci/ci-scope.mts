/**
 * The CI workflow's two decisions (.github/workflows/ci.yml), on the rules
 * in packages/contracts/src/ci-scope.ts:
 *
 *   node scripts/ci/ci-scope.mts classify  which jobs this change needs
 *   node scripts/ci/ci-scope.mts verdict   whether every one of them passed
 *
 * Runs with Node alone, before any install. Reads what GitHub Actions
 * gives every step, and for the verdict the jobs' results in `NEEDS`.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import {
  type CiScope,
  type ClassifiedFile,
  ciFullRunJob,
  ciJobStates,
  ciJobs,
  ciNeeds,
  ciScopeJob,
  ciScopeJobs,
  ciScopeNames,
  ciScopes,
  ciVerdict,
  ciVisualSpecs,
  classifyChange,
  gitPaths,
  newestFullyTested,
} from "../../packages/contracts/src/ci-scope.ts";

const env = process.env;
const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8" }).trim();
const short = (sha: string) => sha.slice(0, 7);

function write(file: string | undefined, text: string) {
  if (file) appendFileSync(file, `${text}\n`);
  else console.log(text);
}

const output = (name: string, value: string) =>
  write(env.GITHUB_OUTPUT, `${name}=${value}`);
const summary = (text: string) => write(env.GITHUB_STEP_SUMMARY, text);

async function gitHub<T>(path: string): Promise<T> {
  const response = await fetch(
    `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}${path}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
    },
  );
  if (!response.ok) throw new Error(`GitHub ${response.status} for ${path}`);
  return (await response.json()) as T;
}

/** The newest commit on main that passed with every job, if any. */
async function fullyTestedBase(head: string) {
  // GITHUB_WORKFLOW_REF: owner/repo/.github/workflows/ci.yml@refs/heads/main
  const workflow = env.GITHUB_WORKFLOW_REF?.split("@")[0]?.split("/").at(-1);
  const { workflow_runs: runs } = await gitHub<{
    workflow_runs: { id: number; head_sha: string; event: string }[];
  }>(
    `/actions/workflows/${workflow}/runs?branch=main&status=success&per_page=50`,
  );
  const ofMain = runs
    .filter((run) => run.event !== "pull_request")
    .map((run) => ({ id: run.id, sha: run.head_sha }));

  return newestFullyTested(ofMain, {
    isAncestor: async (sha) => {
      try {
        git("merge-base", "--is-ancestor", sha, head);
        return true;
      } catch {
        return false;
      }
    },
    ranEverything: async (run) => {
      const { jobs } = await gitHub<{
        jobs: { name: string; conclusion: string | null }[];
      }>(`/actions/runs/${run.id}/jobs?per_page=100`);
      return jobs.some(
        (job) => job.name === ciFullRunJob && job.conclusion === "success",
      );
    },
  });
}

const changed = (...range: string[]) =>
  gitPaths(git("diff", "--name-only", "--no-renames", "-z", ...range));

/** What is compared, and the paths that changed, for this event. */
async function change(): Promise<{
  against: string;
  paths?: string[];
  atLeast?: CiScope;
}> {
  const head = env.GITHUB_SHA ?? git("rev-parse", "HEAD");

  if (env.GITHUB_EVENT_NAME === "workflow_dispatch") {
    return { against: "startet manuelt, så alt kontrolleres" };
  }

  if (env.GITHUB_EVENT_NAME === "pull_request") {
    const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH ?? "", "utf8"));
    const { base, head: tip } = event.pull_request;
    // Three dots: everything the pull request changes since it branched
    // off, in all its commits, whatever main has done since.
    return {
      against: `alle endringene i PR-en (${short(base.sha)}...${short(tip.sha)})`,
      paths: changed(`${base.sha}...${tip.sha}`),
    };
  }

  // main: what changed since the newest commit that passed with every job,
  // so a run that failed, or one that was narrower, is never built on.
  const base = await fullyTestedBase(head).catch((error: unknown) => {
    console.log(`Fant ikke forrige fullstendige kontroll: ${String(error)}`);
    return undefined;
  });
  if (!base) {
    return { against: "fant ingen tidligere fullstendig kontrollert versjon" };
  }

  return {
    against: `endringene siden ${short(base.sha)}, den nyeste versjonen som besto full kontroll`,
    paths: changed(base.sha, head),
    // The weekly run tests everything that is not only documentation.
    ...(env.GITHUB_EVENT_NAME === "schedule" ? { atLeast: "full" } : {}),
  };
}

const table = (header: string[], rows: string[][]) =>
  [header, header.map(() => "---"), ...rows]
    .map((row) => `| ${row.join(" | ")} |`)
    .join("\n");

function listFiles(files: readonly ClassifiedFile[]) {
  const byWhy = Map.groupBy(files, (file) => `${file.why} (${file.scope})`);

  return [...byWhy].map(([why, each]) => {
    const shown = each.slice(0, 15).map((file) => `\`${file.path}\``);
    const more =
      each.length > shown.length
        ? `, og ${each.length - shown.length} til`
        : "";
    return `- **${why}:** ${shown.join(", ")}${more}`;
  });
}

async function classify() {
  const { against, paths, atLeast } = await change();
  const classification = paths ? classifyChange(paths) : undefined;
  let scope: CiScope = classification?.scope ?? "full";
  if (atLeast && scope !== "docs") scope = atLeast;

  const jobs = ciJobs.filter((job) => ciNeeds(scope, job));
  output("scope", scope);
  output("jobs", JSON.stringify(jobs));
  output("e2e-specs", scope === "visual" ? ciVisualSpecs.join(" ") : "");

  summary(`### Kontrollomfang: ${ciScopeNames[scope]}`);
  summary(`Vurdert: ${against}.\n`);
  summary(
    table(
      ["Kontroll", "Kjøres", "Hva"],
      ciJobs.map((job) => [
        job,
        ciNeeds(scope, job) ? "ja" : "nei, ikke relevant",
        ciScopeJobs[scope][job] ?? "",
      ]),
    ),
  );
  if (classification) {
    summary(`\n${classification.files.length} endrede filer:\n`);
    summary(listFiles(classification.files).join("\n") || "- ingen");
  }
  console.log(
    `::notice title=Kontrollomfang::${ciScopeNames[scope]}: ${jobs.join(", ")}`,
  );
}

function verdict() {
  const needs = JSON.parse(env.NEEDS ?? "{}") as Record<
    string,
    { result?: string; outputs?: Record<string, string> } | undefined
  >;
  const decided = needs[ciScopeJob];
  const scope = ciScopes.find((each) => each === decided?.outputs?.scope);
  const known = decided?.result === "success" ? scope : undefined;
  const result = ciVerdict(
    known,
    Object.fromEntries(ciJobs.map((job) => [job, needs[job]?.result])),
  );

  summary(
    `### ${result.passed ? "Alle påkrevde kontroller er bestått" : "Ikke godkjent"}`,
  );
  summary(
    known
      ? `Omfang: ${ciScopeNames[known]}.\n`
      : `Omfanget ble ikke avgjort (${ciScopeJob}: ${decided?.result ?? "kjørte ikke"}), så alt kreves.\n`,
  );
  summary(
    table(
      ["Kontroll", "Påkrevd", "Resultat"],
      result.rows.map((row) => [
        row.job,
        row.required ? `ja${row.runs ? `: ${row.runs}` : ""}` : "nei",
        ciJobStates[row.state],
      ]),
    ),
  );

  const line = result.rows
    .map((row) => `${row.job} ${ciJobStates[row.state]}`)
    .join(", ");
  console.log(
    `::${result.passed ? "notice" : "error"} title=${result.passed ? "Godkjent" : "Ikke godkjent"}::${line}`,
  );
  if (!result.passed) process.exitCode = 1;
}

const command = process.argv[2];
if (command === "classify") await classify();
else if (command === "verdict") verdict();
else {
  console.error("Bruk: node scripts/ci/ci-scope.mts classify|verdict");
  process.exitCode = 2;
}
