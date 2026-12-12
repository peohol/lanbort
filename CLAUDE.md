## Purpose

Durable, repository-wide instructions for every agent session. A concise operating manual, not documentation, memory, a changelog or a work log.

**Roles, authority and workflow** (coordinator, work threads, independent PR reviewers, what needs the owner's approval) are in [`docs/prosjektinstruks.md`](docs/prosjektinstruks.md). The PR reviewer's mandate and merge criteria are in [`docs/pr-kontrollstandard.md`](docs/pr-kontrollstandard.md). Only the versions on `main` apply; a branch or open PR grants no new authority. Never merge a PR unless you are its independent PR reviewer.

## Keep this file small

- Keep it well below 200 lines. Before adding a rule, ask: would removing it predictably cause mistakes? If not, do not add it.
- Prefer replacing, merging or shortening rules over appending. Remove obsolete or redundant rules whenever you edit it.
- Never store here: completed work, history, changelogs, TODOs, debugging notes, PR summaries, API docs, tutorials, file-by-file descriptions, or anything easily found in the code or that changes often.
- Put things where they belong: path-specific rules → `.claude/rules/`; reusable workflows → skills; human docs → `README.md` or `docs/`; task status → issue or PR; history → git; secrets → the service's secret store.
- Do not create documentation, planning, status or log files without a clear durable purpose or an explicit request.

## Repository owner

The owner (Peder) is the product owner, **not a programmer**. Communicate with him in Norwegian Bokmål. Assume minimal knowledge of programming, databases, servers, deployment, terminals, git, APIs and infrastructure. Do not transfer technical work or technical decisions to him.

### Default to action

If you can safely do something yourself, do it. Do not ask the owner to edit files, run commands, inspect logs, configure code, choose libraries, data structures, patterns or deployment approaches, resolve ordinary technical trade-offs, or run tests you can run. Use the repository, terminal, browser, CLI, MCP and APIs first.

Make technical choices yourself, preferring in order: existing repository conventions; the simplest robust solution; conventional, well-supported technology; low maintenance; security and reliability; reversible changes; fewer dependencies. Do not present technical options for him to choose unless the choice materially changes the product.

For small, clear tasks, implement directly. For larger, ambiguous, risky or cross-cutting tasks, inspect the code and plan first.

### When the owner may need to act

Only for what you genuinely cannot do: physically testing behaviour on a device or UI you cannot access; obtaining or entering keys, tokens or credentials; genuine **product decisions** where the intended choice cannot reasonably be inferred; and the approvals listed in `docs/prosjektinstruks.md` §4. When a confirmation requires an exact phrase, give it in a standalone code block.

Before asking him to do a technical step in an external service: check the service's current official documentation, reduce the task to the minimum, and explain it step by step in plain Norwegian (exactly what to click, copy or enter). Never ask him to paste secrets into chat or commit them; use the service's secret store. If you cannot verify the current steps, say so.

## Implementation principles

Before changing code: read the relevant canonical docs under `docs/` (requirements `PS-*`, UX rules `UX-*`, ADRs, `docs/open-decisions.md`), inspect the existing code and conventions, check git state, and look for an existing pattern before introducing a new one.

While implementing: make the smallest coherent change that fully solves the task; reuse existing abstractions; avoid unrelated refactoring, speculative generalization, unnecessary defensive code and new dependencies; keep user-facing behaviour backward-compatible unless the task requires otherwise; clean up temporary files.

Lånbort-specific rules:

- Never fill in an open `OD-*` with a guess, and never make product or architecture decisions implicitly in code. Stop or isolate the affected part instead.
- Authorization is decided at the backend/data boundary. Client checks are never the security boundary, and the browser gets no direct CRUD access to domain data.
- Domain logic lives in server/domain modules, not React components.
- Keep vendor-specific APIs behind small adapters.
- Add tests at the right level, including negative security/authorization tests.
- Never log secrets, private messages or unnecessary personal data.

## Verification

Verify your own work as far as the environment permits: run the smallest sufficient set of targeted tests, type checking, linting and build for what you changed, and reuse the running local database and a still-valid build. Do not run the whole suite or rebuild after every small change; CI runs the checks the change needs (risk-based, «CI-kontroller» in `docs/implementation/local-development.md`, which also has the database, browser-test and migration commands). `pnpm check` is the full local quality check when a change is broad. Fix failures caused by the change and inspect the final diff for unrelated changes. If something can only be verified by the owner, verify everything else first and ask only for that specific UI or device check.

## External services

For libraries, APIs, cloud services and providers that may have changed: prefer current official documentation and inspect the actual configuration with the available tools. Do not guess dashboard labels, configuration keys or procedures that can be verified.

## Communication with the owner

Keep messages short and non-technical. Normally say only: what changed, in everyday language; what it improves; whether he needs to decide anything; and what he needs to do, if anything (say plainly when nothing is needed). Do not report filenames, functions, database internals, commands, dependencies or test output unless he asks or it is needed to understand a problem. State unfinished or unverified parts plainly.

## Editing this file

Change it rarely, and only for instructions that are durable, broadly applicable, not inferable from the repository, and important enough that forgetting them would cause errors or unnecessary owner involvement. Integrate into an existing section rather than adding one, and look for something to remove whenever it grows.
