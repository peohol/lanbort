import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type PilotCheckResult,
  ciJobs,
  ciScopeJob,
  ciVerdictJob,
  ciVisualSpecs,
} from "@lanbort/contracts";
import { describe, expect, it } from "vitest";
import { type PilotCheckDeps, runPilotChecks } from "./pilot-readiness";

const now = new Date("2026-10-28T09:00:00Z");
const sha = "c9243ef892622774ecc99588d1d1f4fb1b5b84d2";
const published = {
  VERCEL_ENV: "production",
  VERCEL_GIT_PROVIDER: "github",
  VERCEL_GIT_REPO_OWNER: "eier",
  VERCEL_GIT_REPO_SLUG: "lanbort",
  VERCEL_GIT_COMMIT_SHA: sha,
  VERCEL_GIT_COMMIT_REF: "main",
  OPERATOR_NAME: "Ansvarlig",
  CONTACT_EMAIL: "sikkerhet@example.no",
};

type Answers = Record<string, unknown>;

let runIds = 0;

/** A GitHub Actions job's run on the published commit. */
const run = (
  name: string,
  conclusion: string | null = "success",
  status = "completed",
) => ({
  id: (runIds += 1),
  name,
  status,
  conclusion,
  app: { slug: "github-actions" },
});

const ciAnswer = (...runs: ReturnType<typeof run>[]) => ({
  [`/commits/${sha}/check-runs?per_page=100`]: { check_runs: runs },
});

/** GitHub and the site as a healthy, protected repository answers. */
const healthy: Answers = {
  "": { default_branch: "main" },
  "/branches/main": {
    name: "main",
    commit: { sha },
    protection: {
      required_status_checks: {
        enforcement_level: "everyone",
        contexts: ["required"],
      },
    },
  },
  "/rules/branches/main": [],
  [`/commits/${sha}/check-runs?per_page=100`]: {
    check_runs: ["quality", "database", "e2e", "security", "required"].map(
      (name) => run(name),
    ),
  },
  "/actions/workflows/restore-drill.yml/runs?branch=main&status=completed&per_page=1":
    {
      workflow_runs: [
        {
          conclusion: "success",
          updated_at: "2026-10-11T07:36:27Z",
          html_url: "https://github.com/eier/lanbort/actions/runs/1",
        },
      ],
    },
  "/private-vulnerability-reporting": { enabled: true },
};

const securityTxt =
  "Contact: mailto:x@example.no\nExpires: 2027-10-01T00:00:00.000Z\n";

function fakeFetch(answers: Answers, status = 200): typeof fetch {
  return (async (input: string | URL) => {
    const url = new URL(String(input));

    if (url.pathname === "/.well-known/security.txt") {
      return new Response(securityTxt);
    }

    const path = `${url.pathname}${url.search}`.replace(
      "/repos/eier/lanbort",
      "",
    );

    return path in answers
      ? new Response(JSON.stringify(answers[path]), {
          status,
          headers: { "x-ratelimit-remaining": status === 403 ? "0" : "10" },
        })
      : new Response("{}", { status: 404 });
  }) as typeof fetch;
}

/** A database that cannot be reached: its checks end unchecked. */
const noDatabase = {
  db: new Proxy(
    {},
    {
      get() {
        throw new Error("no database here");
      },
    },
  ),
} as unknown as PilotCheckDeps["domain"];

const deps = (overrides: Partial<PilotCheckDeps> = {}): PilotCheckDeps => ({
  domain: noDatabase,
  now,
  env: published,
  fetch: fakeFetch(healthy),
  migrations: [],
  origin: "https://www.example.no",
  email: null,
  newAccountsOpen: async () => false,
  ...overrides,
});

const byId = (results: PilotCheckResult[]) =>
  Object.fromEntries(results.map((result) => [result.requirementId, result]));

describe("the pilot's automatic readiness checks", () => {
  it("pass on a healthy, published deployment, each with its ground", async () => {
    const results = byId(await runPilotChecks(deps()));

    for (const id of [
      "ci",
      "deploy",
      "protected-flow",
      "restore-drill",
      "signup-closed",
      "contact",
    ]) {
      expect(results[id], id).toMatchObject({ status: "passed" });
      expect(results[id]!.details.length, id).toBeGreaterThan(0);
    }
    expect(results.ci!.summary).toBe(
      "Alle påkrevde tester er bestått for versjonen som er publisert: quality, database, e2e, security.",
    );
    expect(results.ci!.links).toEqual([
      {
        label: "Testkjøringene på GitHub",
        href: `https://github.com/eier/lanbort/commit/${sha}/checks`,
      },
    ]);
  });

  it("never pass without an answer: the database's checks end unchecked", async () => {
    const results = byId(
      await runPilotChecks(deps({ migrations: ["20261028070000"] })),
    );

    for (const id of ["migrations", "email", "journal-private"]) {
      expect(results[id], id).toMatchObject({
        status: "unchecked",
        summary: "Fikk ikke svar fra databasen. Prøv igjen om en stund.",
      });
    }
  });

  it("fail on what they find wrong", async () => {
    const results = byId(
      await runPilotChecks(
        deps({
          fetch: fakeFetch({
            ...healthy,
            "/branches/main": { name: "main", commit: { sha: "f".repeat(40) } },
            [`/compare/${sha}...${"f".repeat(40)}`]: {
              status: "ahead",
              total_commits: 1,
              files: [{ filename: "apps/web/src/app/page.tsx" }],
            },
            ...ciAnswer(run("e2e", "failure"), run("required", "failure")),
            "/actions/workflows/restore-drill.yml/runs?branch=main&status=completed&per_page=1":
              {
                workflow_runs: [
                  {
                    conclusion: "success",
                    updated_at: "2026-09-01T03:20:00Z",
                    html_url: "https://github.com/eier/lanbort/actions/runs/1",
                  },
                ],
              },
            "/private-vulnerability-reporting": { enabled: false },
          }),
          env: { ...published, CONTACT_EMAIL: undefined },
          newAccountsOpen: async () => true,
        }),
      ),
    );

    expect(results.ci).toMatchObject({
      status: "failed",
      summary:
        "Testene er ikke bestått for versjonen som er publisert: e2e feilet.",
      details: [
        `Versjon ${sha.slice(0, 7)}.`,
        "required: feilet",
        "quality: mangler",
        "database: mangler",
        "e2e: feilet",
        "security: mangler",
      ],
    });
    expect(results.deploy!.status).toBe("failed");
    expect(results["protected-flow"]).toMatchObject({
      status: "failed",
      summary:
        "main slipper gjennom endringer uten grønne tester: required er ikke påkrevd for alle.",
    });
    expect(results["restore-drill"]).toMatchObject({
      status: "failed",
      summary: "Den siste vellykkede øvelsen er 57 dager gammel.",
    });
    expect(results["signup-closed"]!.status).toBe("failed");
    expect(results.contact).toMatchObject({
      status: "failed",
      summary:
        "Kontaktkanalene er ikke i orden: kontaktadressen mangler, private sårbarhetsmeldinger er av.",
    });
  });

  it("pass CI only when the verdict passed, and never call a skipped job passed", async () => {
    const ciWith = async (...runs: ReturnType<typeof run>[]) =>
      byId(
        await runPilotChecks(
          deps({ fetch: fakeFetch({ ...healthy, ...ciAnswer(...runs) }) }),
        ),
      ).ci!;
    const docsOnly = [
      run("quality"),
      run("database", "skipped"),
      run("e2e", "skipped"),
      run("security"),
    ];

    // Documentation only: the jobs it did not need are not relevant.
    expect(await ciWith(...docsOnly, run("required"))).toMatchObject({
      status: "passed",
      summary:
        "Alle påkrevde tester er bestått for versjonen som er publisert: quality, security. Ikke relevante for endringene: database, e2e.",
      details: [
        `Versjon ${sha.slice(0, 7)}.`,
        "required: bestått",
        "quality: bestått",
        "database: ikke relevant",
        "e2e: ikke relevant",
        "security: bestått",
      ],
    });
    // Without a passed verdict nothing skipped is shown as not relevant.
    expect(await ciWith(...docsOnly, run("required", "failure"))).toMatchObject(
      {
        status: "failed",
        summary: "Testene er ikke bestått for versjonen som er publisert.",
      },
    );
    expect(await ciWith(...docsOnly)).toMatchObject({
      status: "failed",
      summary:
        "Samlekontrollen «required» ble ikke kjørt for versjonen som er publisert, så det er ikke vist at de påkrevde testene er bestått.",
      details: expect.arrayContaining([
        "required: mangler",
        "database: mangler",
      ]),
    });
    // A skipped or cancelled verdict is no verdict.
    expect(await ciWith(...docsOnly, run("required", "skipped"))).toMatchObject(
      { status: "failed" },
    );
    expect(
      await ciWith(...docsOnly, run("required", "cancelled")),
    ).toMatchObject({ status: "failed" });
    expect(
      await ciWith(...docsOnly, run("required", null, "in_progress")),
    ).toMatchObject({
      status: "unchecked",
      summary: "Testene kjører fortsatt. Kontroller igjen når de er ferdige.",
    });
    // A verdict from another app with the same name does not count.
    expect(
      await ciWith(...docsOnly, { ...run("required"), app: { slug: "other" } }),
    ).toMatchObject({ status: "failed" });
    // The newest run counts: a re-run that passed replaces a failure, and a
    // job that failed when run again after the verdict is not outweighed.
    expect(
      await ciWith(...docsOnly, run("required", "failure"), run("required")),
    ).toMatchObject({ status: "passed" });
    expect(
      await ciWith(...docsOnly, run("required"), run("quality", "failure")),
    ).toMatchObject({
      status: "failed",
      summary:
        "Testene er ikke bestått for versjonen som er publisert: quality feilet.",
    });
  });

  it("pass deploy when all that main has after the published version is documentation", async () => {
    const newest = "a".repeat(40);
    const deployWith = async (compare: unknown) =>
      byId(
        await runPilotChecks(
          deps({
            fetch: fakeFetch({
              ...healthy,
              "/branches/main": { name: "main", commit: { sha: newest } },
              [`/compare/${sha}...${newest}`]: compare,
            }),
          }),
        ),
      ).deploy!;
    const ahead = (
      ...files: { filename: string; previous_filename?: string }[]
    ) => ({
      status: "ahead",
      total_commits: 2,
      files,
    });

    expect(
      await deployWith(
        ahead(
          { filename: "docs/implementation/quality-gates.md" },
          { filename: "design/x.html" },
        ),
      ),
    ).toMatchObject({
      status: "passed",
      summary:
        "Produksjonen kjører den nyeste versjonen av main som endrer appen. Det som er nyere, er bare dokumentasjon.",
    });
    // Anything else newer, also a file moved out of the documentation, is
    // not published yet.
    for (const files of [
      [{ filename: "docs/a.md" }, { filename: "apps/web/src/app/page.tsx" }],
      [{ filename: "docs/page.md", previous_filename: "apps/web/src/x.ts" }],
      [],
    ]) {
      expect((await deployWith(ahead(...files))).status).toBe("failed");
    }
    // Production on another line of history, or behind it, is not newest.
    expect(
      (
        await deployWith({
          ...ahead({ filename: "docs/a.md" }),
          status: "diverged",
        })
      ).status,
    ).toBe("failed");
  });

  it("pass protection only when main requires the verdict of everyone", async () => {
    const protectedBy = async (answers: Answers) =>
      byId(
        await runPilotChecks(
          deps({ fetch: fakeFetch({ ...healthy, ...answers }) }),
        ),
      )["protected-flow"]!;
    const protection = (
      contexts: string[],
      enforcement_level = "everyone",
    ) => ({
      "/branches/main": {
        name: "main",
        commit: { sha },
        protection: {
          required_status_checks: { enforcement_level, contexts },
        },
      },
    });
    const all = ["required"];

    // The jobs alone are not enough: GitHub counts a skipped one as passed.
    expect(
      await protectedBy(protection(["quality", "database", "e2e", "security"])),
    ).toMatchObject({
      status: "failed",
      summary:
        "main slipper gjennom endringer uten grønne tester: required er ikke påkrevd for alle.",
    });
    // Administrators may go around protection that is not for everyone.
    expect(await protectedBy(protection(all, "non_admins"))).toMatchObject({
      status: "failed",
    });
    expect(
      await protectedBy({
        "/branches/main": {
          name: "main",
          commit: { sha },
          protection: {
            required_status_checks: {
              enforcement_level: "everyone",
              checks: all.map((context) => ({ context, app_id: 15368 })),
            },
          },
        },
      }),
    ).toMatchObject({ status: "passed" });

    // A ruleset counts when nobody may go around it, which GitHub only
    // shows to those who may change it.
    const ruleset = (bypass?: unknown[]) => ({
      "/branches/main": { name: "main", commit: { sha } },
      "/rules/branches/main": [
        { type: "pull_request", ruleset_id: 7 },
        {
          type: "required_status_checks",
          ruleset_id: 7,
          parameters: {
            required_status_checks: all.map((context) => ({ context })),
          },
        },
      ],
      "/rulesets/7": {
        name: "Krev grønne tester",
        ...(bypass ? { bypass_actors: bypass } : {}),
      },
    });

    expect(await protectedBy(ruleset([]))).toMatchObject({
      status: "passed",
    });
    expect(await protectedBy(ruleset())).toMatchObject({
      status: "unchecked",
      summary:
        "GitHub viser ikke hvem som kan gå utenom regelsettet uten lesetilgang til innstillingene.",
    });
    expect(
      await protectedBy(ruleset([{ actor_type: "RepositoryRole" }])),
    ).toMatchObject({ status: "failed" });
  });

  it("say so when GitHub will not answer, and when this is not production", async () => {
    const limited = byId(
      await runPilotChecks(deps({ fetch: fakeFetch(healthy, 403) })),
    );

    expect(limited["protected-flow"]).toMatchObject({
      status: "unchecked",
      summary:
        "GitHub tar ikke imot flere spørsmål akkurat nå. Prøv igjen om en stund.",
    });

    const local = byId(await runPilotChecks(deps({ env: {} })));

    for (const id of ["ci", "deploy", "protected-flow", "restore-drill"]) {
      expect(local[id], id).toMatchObject({
        status: "unchecked",
        summary:
          "Kontrolleres bare i den publiserte appen, ikke i et test- eller utviklingsmiljø.",
      });
    }

    // A preview has the repository's variables too, but is never checked.
    const preview = byId(
      await runPilotChecks(
        deps({ env: { ...published, VERCEL_ENV: "preview" } }),
      ),
    );
    for (const id of [
      "ci",
      "deploy",
      "protected-flow",
      "restore-drill",
      "contact",
    ]) {
      expect(preview[id], id).toMatchObject({
        status: "unchecked",
        summary:
          "Kontrolleres bare i den publiserte appen, ikke i et test- eller utviklingsmiljø.",
      });
    }
  });

  it("leave the contact channels unchecked when GitHub will not say if private reports are on", async () => {
    const withoutAnswer = Object.fromEntries(
      Object.entries(healthy).filter(
        ([path]) => path !== "/private-vulnerability-reporting",
      ),
    );
    const results = byId(
      await runPilotChecks(deps({ fetch: fakeFetch(withoutAnswer) })),
    );

    expect(results.contact).toMatchObject({
      status: "unchecked",
      summary: "Fikk ikke svar fra GitHub. Prøv igjen om en stund.",
    });
  });

  it("leave the sign-in check unchecked when the provider does not answer", async () => {
    const results = byId(
      await runPilotChecks(
        deps({
          newAccountsOpen: () => Promise.reject(new Error("unavailable")),
        }),
      ),
    );

    expect(results["signup-closed"]).toMatchObject({
      status: "unchecked",
      summary:
        "Fikk ikke svar fra innloggingstjenesten. Prøv igjen om en stund.",
    });
  });
});

describe("the CI workflow the pilot relies on", () => {
  const workflow = readFileSync(
    new URL("../../../../.github/workflows/ci.yml", import.meta.url),
    "utf8",
  );
  const jobs = workflow.slice(workflow.indexOf("\njobs:\n"));
  /** The text of one job, up to the next. */
  const job = (name: string) => {
    const start = jobs.indexOf(`\n  ${name}:\n`);
    const end = jobs.slice(start + 1).search(/\n {2}[a-z0-9_-]+:\n/);
    return jobs.slice(start, end < 0 ? undefined : start + 1 + end);
  };

  it("has the jobs of the model, the scope and the verdict", () => {
    const names = [...jobs.matchAll(/^ {2}([a-z0-9_-]+):\s*$/gm)].map(
      ([, name]) => name,
    );

    expect(names.sort()).toEqual([ciScopeJob, ...ciJobs, ciVerdictJob].sort());
  });

  it("runs each job only when the scope needs it", () => {
    for (const name of ciJobs) {
      expect(job(name), name).toContain(`needs: ${ciScopeJob}`);
      expect(job(name), name).toContain(
        `if: contains(fromJSON(needs.${ciScopeJob}.outputs.jobs), '${name}')`,
      );
    }
  });

  it("decides the verdict after every job, whatever happened to them", () => {
    const verdict = job(ciVerdictJob);

    expect(verdict).toContain(`needs: [${[ciScopeJob, ...ciJobs].join(", ")}]`);
    expect(verdict).toContain("if: always()");
    expect(verdict).toContain("ci-scope.mts verdict");
  });

  it("classifies a pull request from git itself, whatever the file names", () => {
    const repo = mkdtempSync(join(tmpdir(), "ci-scope-"));
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        ["-c", "user.name=CI", "-c", "user.email=ci@example.no", ...args],
        { cwd: repo, encoding: "utf8" },
      ).trim();
    const commit = (path: string) => {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), path);
      git("add", "-A");
      git("commit", "-q", "-m", path);
      return git("rev-parse", "HEAD");
    };
    const classify = (base: string, head: string) => {
      const event = join(repo, "event.json");
      const output = join(repo, "output.txt");
      writeFileSync(
        event,
        JSON.stringify({
          pull_request: { base: { sha: base }, head: { sha: head } },
        }),
      );
      writeFileSync(output, "");
      execFileSync(
        process.execPath,
        [
          fileURLToPath(
            new URL("../../../../scripts/ci/ci-scope.mts", import.meta.url),
          ),
          "classify",
        ],
        {
          cwd: repo,
          env: {
            ...process.env,
            GITHUB_EVENT_NAME: "pull_request",
            GITHUB_EVENT_PATH: event,
            GITHUB_OUTPUT: output,
            GITHUB_STEP_SUMMARY: join(repo, "summary.md"),
          },
        },
      );
      return readFileSync(output, "utf8");
    };

    try {
      git("init", "-q");
      const base = commit("README.md");
      const prototype = commit("design/Lånbort - Plattformforvaltning v1.html");
      const page = commit("apps/web/src/app/finn/finn.module.css");
      const code = commit("apps/web/src/app/finn/page.tsx");

      expect(classify(base, prototype)).toContain("scope=docs\n");
      // Every commit of the pull request counts, not only the last.
      expect(classify(base, page)).toContain("scope=visual\n");
      expect(classify(base, page)).toContain(
        `e2e-specs=${ciVisualSpecs.join(" ")}\n`,
      );
      expect(classify(base, code)).toContain("scope=full\n");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it("selects visual browser tests that exist", () => {
    const specs = readdirSync(new URL("../../e2e", import.meta.url));

    for (const filter of ciVisualSpecs) {
      expect(
        specs.some(
          (spec) => spec.includes(filter) && spec.endsWith(".spec.ts"),
        ),
        filter,
      ).toBe(true);
    }
  });
});
