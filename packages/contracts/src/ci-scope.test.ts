import { describe, expect, it } from "vitest";
import {
  type CiRun,
  ciFullRunJob,
  ciJobs,
  ciNeeds,
  ciScopes,
  ciVerdict,
  classifyChange,
  classifyPath,
  gitPaths,
  newestFullyTested,
} from "./ci-scope";

const scopeOf = (...paths: string[]) => classifyChange(paths).scope;

describe("the scope of a change", () => {
  it("is documentation for documents and design prototypes only", () => {
    for (const path of [
      "docs/implementation/quality-gates.md",
      "docs/implementation/pilot-testmatrise.md",
      "design/Lånbort - Plattformforvaltning v1.html",
      "README.md",
      "CLAUDE.md",
      "apps/web/AGENTS.md",
      ".github/pull_request_template.md",
    ]) {
      expect(classifyPath(path).scope, path).toBe("docs");
    }
  });

  it("is visual for the styles of a single page", () => {
    for (const path of [
      "apps/web/src/app/finn/finn.module.css",
      "apps/web/src/app/miljoer/[environmentId]/environment.module.css",
    ]) {
      expect(classifyPath(path).scope, path).toBe("visual");
    }
  });

  it("is full for code, shared and global styles, dependencies, the database and CI", () => {
    for (const [path, why] of [
      ["apps/web/src/app/globals.css", "kode"],
      ["apps/web/src/components/thing-card.module.css", "kode"],
      ["apps/web/src/chat/chat.module.css", "kode"],
      ["apps/web/src/app/finn/page.tsx", "kode"],
      ["apps/web/public/fonts/quicksand.woff2", "kode"],
      ["packages/domain/src/loans/commands.ts", "kode"],
      ["packages/contracts/src/ci-scope.ts", "kode"],
      ["scripts/ci/ci-scope.mts", "kode"],
      ["apps/web/vercel.json", "kode"],
      ["package.json", "avhengigheter"],
      ["apps/web/package.json", "avhengigheter"],
      ["pnpm-lock.yaml", "avhengigheter"],
      [".node-version", "avhengigheter"],
      [".github/workflows/ci.yml", "CI-oppsett"],
      ["supabase/migrations/20261210100000_signed_in_devices.sql", "database"],
      ["supabase/config.toml", "database"],
    ] as const) {
      expect(classifyPath(path), path).toEqual({ path, scope: "full", why });
    }
  });

  it("is the broadest of all its files", () => {
    expect(scopeOf("docs/a.md", "design/b.html")).toBe("docs");
    expect(scopeOf("docs/a.md", "apps/web/src/app/finn/finn.module.css")).toBe(
      "visual",
    );
    expect(
      scopeOf(
        "docs/a.md",
        "apps/web/src/app/finn/finn.module.css",
        "apps/web/src/app/finn/page.tsx",
      ),
    ).toBe("full");
  });

  it("counts both names of a rename, and a deleted file", () => {
    // `git diff --no-renames` lists a moved file as deleted and added.
    expect(scopeOf("apps/web/src/app/finn/page.tsx", "docs/page.md")).toBe(
      "full",
    );
    expect(scopeOf("packages/domain/src/old.ts")).toBe("full");
  });

  it("reads git's paths as they are, also with letters outside ASCII", () => {
    expect(
      gitPaths("design/Lånbort - Plattformforvaltning v1.html\0docs/ø.md\0"),
    ).toEqual(["design/Lånbort - Plattformforvaltning v1.html", "docs/ø.md"]);
    expect(gitPaths("")).toEqual([]);
  });

  it("is the narrowest for a change without files", () => {
    expect(classifyChange([])).toEqual({ scope: "docs", files: [] });
    expect(classifyChange([""]).scope).toBe("docs");
  });

  it("always keeps the quality checks and the security scan", () => {
    for (const scope of ciScopes) {
      expect(ciNeeds(scope, "quality"), scope).toBe(true);
      expect(ciNeeds(scope, "security"), scope).toBe(true);
    }
    expect(ciJobs.every((job) => ciNeeds("full", job))).toBe(true);
    expect(ciNeeds("docs", "e2e")).toBe(false);
    expect(ciNeeds("visual", "database")).toBe(false);
  });

  it("only runs the full-run marker when everything runs", () => {
    expect(ciScopes.filter((scope) => ciNeeds(scope, ciFullRunJob))).toEqual([
      "full",
    ]);
  });
});

const all = (result: string) =>
  Object.fromEntries(ciJobs.map((job) => [job, result]));

describe("the verdict of a run", () => {
  it("passes when every needed job passed, and the others were skipped", () => {
    expect(ciVerdict("full", all("success")).passed).toBe(true);

    const docs = ciVerdict("docs", {
      quality: "success",
      database: "skipped",
      e2e: "skipped",
      security: "success",
    });
    expect(docs.passed).toBe(true);
    expect(docs.rows.map((row) => [row.job, row.state])).toEqual([
      ["quality", "passed"],
      ["database", "irrelevant"],
      ["e2e", "irrelevant"],
      ["security", "passed"],
    ]);
  });

  it("fails when a needed job failed, was cancelled, skipped or never ran", () => {
    for (const result of ["failure", "cancelled", "skipped", undefined]) {
      const verdict = ciVerdict("visual", {
        ...all("success"),
        database: "skipped",
        e2e: result,
      });
      expect(verdict.passed, String(result)).toBe(false);
      expect(verdict.rows.find((row) => row.job === "e2e")?.state).toBe(
        result === "failure" || result === "cancelled" ? "failed" : "missing",
      );
    }
  });

  it("fails when a job that was not needed ran and failed", () => {
    expect(
      ciVerdict("docs", { ...all("success"), database: "failure" }).passed,
    ).toBe(false);
  });

  it("needs everything when the scope is unknown, and still fails", () => {
    const verdict = ciVerdict(undefined, all("success"));

    expect(verdict.passed).toBe(false);
    expect(verdict.rows.every((row) => row.required)).toBe(true);
    expect(ciVerdict(undefined, all("skipped")).rows[0]?.state).toBe("missing");
  });
});

describe("main's last fully tested version", () => {
  const runs: CiRun[] = [
    { id: 5, sha: "e" }, // narrower run
    { id: 4, sha: "x" }, // on another line of history
    { id: 3, sha: "c" }, // ran everything
    { id: 2, sha: "b" },
  ];
  const find = (limit?: number) =>
    newestFullyTested(runs, {
      isAncestor: async (sha) => sha !== "x",
      ranEverything: async (run) => run.id <= 3,
      ...(limit === undefined ? {} : { limit }),
    });

  it("is the newest ancestor whose run ran and passed everything", async () => {
    expect(await find()).toEqual({ id: 3, sha: "c" });
  });

  it("is none when not found among the newest runs", async () => {
    expect(await find(2)).toBeUndefined();
    expect(
      await newestFullyTested([], {
        isAncestor: async () => true,
        ranEverything: async () => true,
      }),
    ).toBeUndefined();
  });
});
