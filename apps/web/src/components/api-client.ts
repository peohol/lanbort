import {
  type ApiErrorCode,
  apiErrorSchema,
  appVersionHeader,
  idempotencyKeyHeader,
} from "@lanbort/contracts";
import { noteServerVersion } from "./app-updates";

function nonJsonErrorCode(status: number): ApiErrorCode {
  if (status === 429) return "rate_limited";
  return status >= 500 ? "unavailable" : "internal_error";
}

/**
 * Why a call failed: the API's own code, no answer at all, or an answer
 * from another version of the app than the one this tab runs (`outdated`).
 */
export type ApiFailureCode = ApiErrorCode | "network" | "outdated";

/**
 * What an older tab's call can fail with when the API it was written for
 * has since changed: a field the server no longer takes, a key it now
 * requires, or an answer this code cannot read. From a server of another
 * version, they mean the tab is out of date, not that the user did wrong.
 */
const outdatedFailures: ReadonlySet<ApiFailureCode> = new Set([
  "invalid_input",
  "idempotency_key_required",
  "internal_error",
]);

/** Notes who answered, and tells whether it is another version (`app-updates`). */
const fromOtherVersion = (response: Response) =>
  noteServerVersion(response.headers.get(appVersionHeader));

/** The failure as the user should hear it, given who answered. */
const failure = (otherVersion: boolean, code: ApiErrorCode): ApiFailureCode =>
  otherVersion && outdatedFailures.has(code) ? "outdated" : code;

export type ApiResult<T> =
  { ok: true; data: T } | { ok: false; code: ApiFailureCode };

/** How a command is sent; the API's commands take one key per attempt. */
export interface SendOptions {
  readonly idempotencyKey?: string;
  readonly method?: "POST" | "PATCH" | "DELETE";
  /** Sent through even if the page is left meanwhile. */
  readonly keepalive?: boolean;
}

/**
 * How long an answer may take before the call counts as unanswered, so a
 * dead connection does not leave a button waiting for as long as the
 * browser would. Enough for a chat archive part, and longer for a file,
 * on a slow mobile connection.
 */
const answerWithinMs = 60_000;
const fileAnswerWithinMs = 120_000;

const keyHeader = (options: SendOptions) =>
  options.idempotencyKey
    ? { [idempotencyKeyHeader]: options.idempotencyKey }
    : {};

/**
 * Same-origin JSON calls to Lånbort's API. Session cookies are HttpOnly and
 * travel automatically; the browser never handles tokens.
 */
export async function postJson<T = unknown>(
  path: string,
  body: unknown,
  options: SendOptions = {},
): Promise<ApiResult<T>> {
  return request<T>(path, {
    method: options.method ?? "POST",
    headers: { "content-type": "application/json", ...keyHeader(options) },
    body: JSON.stringify(body ?? {}),
    keepalive: options.keepalive ?? false,
  });
}

/** A file as the whole body, such as a photo of a thing. */
export async function postFile<T = unknown>(
  path: string,
  file: Blob,
  options: Pick<SendOptions, "idempotencyKey"> = {},
): Promise<ApiResult<T>> {
  return request<T>(path, {
    method: "POST",
    headers: {
      "content-type": file.type || "application/octet-stream",
      ...keyHeader(options),
    },
    body: file,
    signal: AbortSignal.timeout(fileAnswerWithinMs),
  });
}

/** A same-origin read from Lånbort's API. */
export function getJson<T = unknown>(path: string): Promise<ApiResult<T>> {
  return request<T>(path, { method: "GET" });
}

async function request<T>(
  path: string,
  init: RequestInit,
): Promise<ApiResult<T>> {
  let response: Response;

  try {
    response = await fetch(path, {
      signal: AbortSignal.timeout(answerWithinMs),
      ...init,
    });
  } catch {
    return { ok: false, code: "network" };
  }

  const otherVersion = fromOtherVersion(response);
  let text: string;

  try {
    text = await response.text();
  } catch {
    // The connection broke, or the time ran out, while the answer came.
    return { ok: false, code: "network" };
  }

  let json: unknown;

  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Not our API's JSON, e.g. an error page from a proxy or the platform.
    return {
      ok: false,
      code: failure(otherVersion, nonJsonErrorCode(response.status)),
    };
  }

  if (response.ok) {
    return { ok: true, data: json as T };
  }

  return { ok: false, code: failure(otherVersion, failureCode(json)) };
}

function failureCode(json: unknown): ApiErrorCode {
  const parsed = apiErrorSchema.safeParse(json);

  return parsed.success ? parsed.data.error.code : "internal_error";
}

/**
 * A file the API hands over for a command, such as an export, with the
 * name it gives the file.
 */
export async function postForFile(
  path: string,
  body: unknown,
): Promise<ApiResult<{ file: Blob; name: string }>> {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(fileAnswerWithinMs),
    });

    const otherVersion = fromOtherVersion(response);

    if (!response.ok) {
      const text = await response.text();
      let code: ApiErrorCode;

      try {
        code = failureCode(JSON.parse(text));
      } catch {
        code = nonJsonErrorCode(response.status);
      }

      return { ok: false, code: failure(otherVersion, code) };
    }

    const name =
      /filename="([^"]+)"/.exec(
        response.headers.get("content-disposition") ?? "",
      )?.[1] ?? "lanbort";

    return { ok: true, data: { file: await response.blob(), name } };
  } catch {
    return { ok: false, code: "network" };
  }
}
