/**
 * Real API client, talking to the Express/Prisma backend in server/.
 *
 * Every service in `src/services` calls `request()` here instead of the
 * backend directly, so auth headers, token refresh, and the response
 * envelope are handled in exactly one place.
 */

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:4000/api/v1";

import { clearStaleCache } from "@/lib/stale";

export class ApiError extends Error {
  constructor(message: string, public status = 500, public code?: string) {
    super(message);
  }
}

const TOKENS_KEY = "w360_session_tokens";

interface Tokens {
  accessToken: string;
  refreshToken: string;
}

export function getTokens(): Tokens | null {
  const raw = localStorage.getItem(TOKENS_KEY);
  return raw ? (JSON.parse(raw) as Tokens) : null;
}

export function setTokens(tokens: Tokens): void {
  localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
}

export function clearTokens(): void {
  clearStaleCache();
  acting = null;
  localStorage.removeItem(TOKENS_KEY);
}

/**
 * Looking at a family member's records. Requests for her tracking screens carry "X-Acting-For" and the server checks the
 * access on every one; everything else (notifications, settings, the app's own counters) stays her own. Memory only: a
 * reload goes back to her own records. Switching clears the screens' cached data so one person's records never show as another's.
 */
export interface Acting {
  id: string;
  name: string;
  access: "MANAGE" | "MODIFY" | "MONITOR";
}
let acting: Acting | null = null;
const ACTING_PATHS = /^\/(cycle|nutrition|body|activity|sleep|wellbeing|goals|habits|health|insights|reports|conditions|screening|game)(\/|\?|$)|^\/auth\/me$/;

export function setActing(next: Acting | null): void {
  acting = next;
  clearStaleCache();
}
export const getActing = (): Acting | null => acting;

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
}

interface Envelope<T> {
  ok: boolean;
  data?: T;
  meta?: PageMeta;
  error?: { code: string; message: string; details?: unknown };
}

/**
 * What she reads when the request never reached Women360 (no connection, a dropped network, the server not answering). The browser's
 * own wording ("Failed to fetch", "NetworkError when attempting to fetch resource") is never shown: it means nothing to anyone.
 */
export function networkError(): ApiError {
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  return new ApiError(
    offline ? "You're offline. Check your connection and try again." : "Women360 can't be reached right now. Check your connection, or try again in a moment.",
    0,
    "NETWORK"
  );
}

/** Runs a fetch, turning a connection failure into the plain message above. An abort (she left the screen) is passed through untouched. */
async function reaching(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    if (err instanceof TypeError) throw networkError();
    throw err;
  }
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as Envelope<never>;
    if (body.error) return new ApiError(body.error.message, res.status, body.error.code);
  } catch {
    // response body wasn't JSON — fall through to a generic message
  }
  return new ApiError("Something went wrong. Please try again.", res.status);
}

// Shared across concurrent callers so two requests that both hit a 401 at
// the same moment trigger exactly one /auth/refresh call, not a race that
// rotates the refresh token out from under the loser.
let refreshPromise: Promise<string> | null = null;

async function performRefresh(): Promise<string> {
  const tokens = getTokens();
  if (!tokens) throw new ApiError("No session to refresh.", 401);

  const res = await reaching(() =>
    fetch(`${BASE_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: tokens.refreshToken }),
    })
  );
  if (!res.ok) throw await parseError(res);

  const body = (await res.json()) as Envelope<{ accessToken: string; refreshToken: string }>;
  setTokens({ accessToken: body.data!.accessToken, refreshToken: body.data!.refreshToken });
  return body.data!.accessToken;
}

function getSharedRefresh(): Promise<string> {
  if (!refreshPromise) {
    refreshPromise = performRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

/** A fresh random key (the server accepts 8-100 letters, digits, dashes and underscores). */
function newIdempotencyKey(): string {
  const c: Crypto = globalThis.crypto;
  if (typeof c.randomUUID === "function") return c.randomUUID();
  const bytes = new Uint8Array(16);
  c.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Every POST that creates something carries an Idempotency-Key, one per call. The server remembers the answer under that key,
 * so repeating the same call (see fetchRetrying below, or a refreshed sign-in re-sending it) can never create a second record.
 * A caller may supply its own key to cover a retry it makes itself, such as a form re-submitted after an error.
 */
function withIdempotencyKey(path: string, init: RequestInit): RequestInit {
  if ((init.method ?? "GET").toUpperCase() !== "POST" || /^\/(auth|usage|client-errors|chat|invites)(\/|$)/.test(path)) return init;
  return { ...init, headers: { "Idempotency-Key": newIdempotencyKey(), ...(init.headers as Record<string, string> | undefined) } };
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  return (await requestEnvelope<T>(path, withIdempotencyKey(path, init))).data as T;
}

/**
 * A POST whose answer arrives as a stream (the chat). Same sign-in handling as request() (Bearer token, one shared refresh on a 401),
 * but the body is handed back unread, and there is no Idempotency-Key and no automatic resend: the server must never store or replay it.
 */
export async function requestStream(path: string, body: unknown, signal: AbortSignal, isRetry = false): Promise<Response> {
  const tokens = getTokens();
  const res = await reaching(() =>
    fetch(`${BASE_URL}${path}`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...(tokens ? { Authorization: `Bearer ${tokens.accessToken}` } : {}) },
      body: JSON.stringify(body),
    })
  );
  if (res.status === 401 && tokens && !isRetry) {
    try {
      await getSharedRefresh();
    } catch {
      clearTokens();
      window.dispatchEvent(new Event("w360:session-expired"));
      throw new ApiError("Your session has expired. Please sign in again.", 401, "UNAUTHORIZED");
    }
    return requestStream(path, body, signal, true);
  }
  if (res.status === 401) {
    clearTokens();
    window.dispatchEvent(new Event("w360:session-expired"));
  }
  if (!res.ok) throw await parseError(res);
  return res;
}

/** For list endpoints that return pagination metadata beside the items. */
export async function requestPage<T>(path: string, init: RequestInit = {}): Promise<{ items: T[]; meta: PageMeta }> {
  const body = await requestEnvelope<T[]>(path, withIdempotencyKey(path, init));
  return { items: body.data ?? [], meta: body.meta ?? { page: 1, pageSize: body.data?.length ?? 0, total: body.data?.length ?? 0 } };
}

// A request still waiting after this long is probably the free server waking from sleep: say so (WakingNotice).
const SLOW_AFTER_MS = 4000;
let slowRequests = 0;
function announceSlow(active: boolean) {
  window.dispatchEvent(new CustomEvent("w360:api-slow", { detail: active }));
}

/** fetch that announces itself as "slow" if it takes longer than SLOW_AFTER_MS, and clears that when it ends. */
async function timedFetch(url: string, init: RequestInit): Promise<Response> {
  let flagged = false;
  const timer = setTimeout(() => {
    flagged = true;
    slowRequests += 1;
    announceSlow(true);
  }, SLOW_AFTER_MS);
  try {
    return await fetch(url, init);
  } finally {
    clearTimeout(timer);
    if (flagged) {
      slowRequests -= 1;
      if (slowRequests <= 0) {
        slowRequests = 0;
        announceSlow(false);
      }
    }
  }
}

/**
 * fetch, with one more try for a POST that never got an answer (the connection dropped or the phone changed networks). That is only
 * safe because of the Idempotency-Key: if the first attempt did reach the server, the retry gets its answer back instead of repeating it.
 */
async function fetchRetrying(url: string, init: RequestInit): Promise<Response> {
  try {
    return await timedFetch(url, init);
  } catch (err) {
    const keyed = Boolean((init.headers as Record<string, string> | undefined)?.["Idempotency-Key"]);
    if (!(err instanceof TypeError) || !keyed) throw err;
    await new Promise((resolve) => setTimeout(resolve, 700));
    return timedFetch(url, init);
  }
}

async function requestEnvelope<T>(path: string, init: RequestInit = {}, isRetry = false): Promise<Envelope<T>> {
  const tokens = getTokens();
  const actingFor = acting && ACTING_PATHS.test(path) ? acting : null;
  // View-only access: say so at once rather than send a change the server will refuse.
  if (actingFor?.access === "MONITOR" && (init.method ?? "GET").toUpperCase() !== "GET") {
    throw new ApiError(`${actingFor.name.split(" ")[0]} gave you view-only access, so you can look but not change anything.`, 403, "FORBIDDEN");
  }
  const res = await reaching(() =>
    fetchRetrying(`${BASE_URL}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(tokens ? { Authorization: `Bearer ${tokens.accessToken}` } : {}),
        ...(actingFor ? { "X-Acting-For": actingFor.id } : {}),
        ...init.headers,
      },
    })
  );

  if (res.status === 401 && tokens && !isRetry) {
    try {
      await getSharedRefresh();
    } catch {
      clearTokens();
      window.dispatchEvent(new Event("w360:session-expired"));
      throw new ApiError("Your session has expired. Please sign in again.", 401, "UNAUTHORIZED");
    }
    return requestEnvelope<T>(path, init, true);
  }

  if (res.status === 401) {
    clearTokens();
    window.dispatchEvent(new Event("w360:session-expired"));
  }

  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return { ok: true } as Envelope<T>;

  return (await res.json()) as Envelope<T>;
}

/**
 * The free-tier API sleeps when idle and takes a while to wake. Calling its
 * health endpoint as a page loads lets it wake while the visitor reads, so the
 * first real request (signing in) is not the one that waits. The answer is
 * ignored, and the request carries nothing.
 */
export function warmUpApi(): void {
  try {
    const origin = new URL(BASE_URL).origin;
    void fetch(`${origin}/health`, { mode: "no-cors", cache: "no-store" }).catch(() => undefined);
  } catch {
    // an unusable base URL just means there is nothing to warm
  }
}
