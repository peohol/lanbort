import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appVersionHeader } from "@lanbort/contracts";
import { appVersion } from "@/app-version";
import { getJson, postFile, postJson } from "./api-client";

function respond(body: string, status: number, version?: string) {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(body, {
          status,
          headers: version ? { [appVersionHeader]: version } : {},
        }),
    ),
  );
}

const unknownField = JSON.stringify({
  error: { code: "invalid_input", fields: ["note"] },
});

afterEach(() => vi.unstubAllGlobals());

describe("postJson", () => {
  it("returns the API's error code", async () => {
    respond(JSON.stringify({ error: { code: "invalid_code" } }), 400);

    expect(await postJson("/api/x", {})).toEqual({
      ok: false,
      code: "invalid_code",
    });
  });

  it.each([
    [502, "unavailable"],
    [429, "rate_limited"],
    [404, "internal_error"],
    [200, "internal_error"],
  ])("turns a non-JSON %i page into %s", async (status, code) => {
    respond("<html>Bad gateway</html>", status);

    expect(await postJson("/api/x", {})).toEqual({ ok: false, code });
  });

  it("reports a failed connection as a network error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );

    expect(await postJson("/api/x", {})).toEqual({
      ok: false,
      code: "network",
    });
  });
});

describe("an answer that does not come", () => {
  it("is a network error once the time runs out, not a wait for ever", async () => {
    const clock = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(clock.signal);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_path: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () =>
              reject(init.signal?.reason),
            );
          }),
      ),
    );

    const result = postJson("/api/x", {});
    clock.abort(new DOMException("timed out", "TimeoutError"));

    expect(await result).toEqual({ ok: false, code: "network" });
    expect(timeout).toHaveBeenCalledWith(60_000);
    timeout.mockRestore();
  });

  it("is a network error when the connection breaks during the answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: new Headers(),
        text: async () => {
          throw new TypeError("network error");
        },
      })),
    );

    expect(await getJson("/api/x")).toEqual({ ok: false, code: "network" });
  });
});

describe("getJson", () => {
  it("returns the API's data", async () => {
    respond(JSON.stringify({ unreadCount: 2 }), 200);

    expect(await getJson("/api/x")).toEqual({
      ok: true,
      data: { unreadCount: 2 },
    });
  });
});

describe("postFile", () => {
  it("sends the file as the body, with its type and the command's key", async () => {
    const fetch = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const file = new Blob(["png"], { type: "image/png" });

    await postFile("/api/x", file, { idempotencyKey: "key" });

    expect(fetch).toHaveBeenCalledWith("/api/x", {
      method: "POST",
      headers: { "content-type": "image/png", "Idempotency-Key": "key" },
      body: file,
      signal: expect.any(AbortSignal),
    });
  });
});

/**
 * A tab opened before a release, talking to the server after it (#269):
 * what the newer API refuses because it changed, is said as the app being
 * updated, not as something the user filled in wrong. Each test starts as
 * a freshly loaded tab, since what it has learned lasts as long as it.
 */
describe("a tab older than the server", () => {
  let tab: typeof import("./api-client");
  let updates: typeof import("./app-updates");

  beforeEach(async () => {
    vi.resetModules();
    tab = await import("./api-client");
    updates = await import("./app-updates");
  });

  it.each([
    ["a field the server no longer takes", unknownField, 400],
    [
      "a key the server now requires",
      JSON.stringify({ error: { code: "idempotency_key_required" } }),
      400,
    ],
    [
      "an error this code cannot read",
      JSON.stringify({ error: { code: "some_new_code" } }),
      409,
    ],
  ])("is told the app is updated for %s", async (_case, body, status) => {
    respond(body, status, "ny1234");

    expect(await tab.postJson("/api/x", { note: "hei" })).toEqual({
      ok: false,
      code: "outdated",
    });
    expect(updates.isOutdated()).toBe(true);
  });

  it("is told so for a route that is gone, once it knows it is out of date", async () => {
    // The platform's page for a missing route has no version on it.
    respond("<html>Not found</html>", 404);
    expect(await tab.postJson("/api/x", {})).toEqual({
      ok: false,
      code: "internal_error",
    });

    respond("{}", 200, "ny1234");
    await tab.getJson("/api/health");
    respond("<html>Not found</html>", 404);
    expect(await tab.postJson("/api/x", {})).toEqual({
      ok: false,
      code: "outdated",
    });
  });

  it("still hears what the newer server says about the thing itself", async () => {
    respond(JSON.stringify({ error: { code: "conflict" } }), 409, "ny1234");

    expect(await tab.postJson("/api/x", {})).toEqual({
      ok: false,
      code: "conflict",
    });
  });

  it("is told so for a file the server hands over too", async () => {
    respond(unknownField, 400, "ny1234");

    expect(await tab.postForFile("/api/x", {})).toEqual({
      ok: false,
      code: "outdated",
    });
  });

  it("is not suspected from the same version, or from an answer without one", async () => {
    for (const version of [appVersion, undefined]) {
      respond(unknownField, 400, version);

      expect(await tab.postJson("/api/x", {})).toEqual({
        ok: false,
        code: "invalid_input",
      });
    }
    expect(updates.isOutdated()).toBe(false);
  });
});
