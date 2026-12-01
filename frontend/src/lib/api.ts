import axios from "axios";

/**
 * Local dev talks to the backend directly; production uses the relative
 * /api/v1 path, which Vercel proxies to the backend (see vercel.json).
 * This keeps the backend URL out of the browser bundle and removes the need
 * for a public NEXT_PUBLIC_API_URL variable.
 */
export const API_ORIGIN =
  typeof window !== "undefined" &&
  /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)
    ? "http://localhost:8000"
    : "";

export const API_BASE = `${API_ORIGIN}/api/v1`;

const api = axios.create({
  baseURL: API_BASE,
  headers: { "Content-Type": "application/json" },
  timeout: 20000,
});

api.interceptors.request.use((config) => {
  const token =
    typeof window !== "undefined" && typeof window.localStorage !== "undefined"
      ? window.localStorage.getItem("token")
      : null;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/**
 * Fetch wrapper used by App Router pages. Adds the bearer token and a hard
 * timeout so a sleeping/offline backend produces a visible error instead of
 * leaving the UI stuck on a spinner forever (Render cold starts did exactly
 * this in production).
 */
export async function apiFetch(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const { timeoutMs = 20000, ...init } = options;
  const controller = new AbortController();
  const timer: ReturnType<typeof setTimeout> = setTimeout(
    () => controller.abort(),
    timeoutMs,
  );
  const token =
    typeof window !== "undefined" && typeof window.localStorage !== "undefined"
      ? window.localStorage.getItem("token")
      : null;

  try {
    const response = await fetch(
      `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`,
      {
        ...init,
        signal: controller.signal,
        headers: {
          // FormData must let the browser set the multipart boundary itself.
          ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(init.headers || {}),
        },
      },
    );

    // Any successful write invalidates cached reads so the next page never
    // shows data from before the change.
    const method = (init.method || "GET").toUpperCase();
    if (method !== "GET" && response.ok) clearApiCache();

    return response;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error(
        "The server is taking too long to respond. It may be waking up — please retry.",
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/**
 * Cache for GET responses plus de-duplication of concurrent requests.
 *
 * The dashboard used to fetch the same resources twice (once in
 * DashboardLayout, once in the page) and every navigation paid the full
 * Render round trip again. Sharing in-flight requests and keeping a short
 * cache makes repeat visits and cross-component reads feel instant.
 */
const CACHE_TTL_MS = 15_000;
type CacheEntry = { at: number; value: unknown };
const responseCache = new Map<string, CacheEntry>();
const inflightGets = new Map<string, Promise<unknown>>();

// Mutations made through the axios instance must also drop cached reads.
api.interceptors.response.use((response) => {
  const method = (response.config.method || "get").toLowerCase();
  if (method !== "get") responseCache.clear();
  return response;
});

function authToken(): string | null {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined"
    ? window.localStorage.getItem("token")
    : null;
}

/** Drop cached responses (call on login/logout so data never leaks across users). */
export function clearApiCache(): void {
  responseCache.clear();
  inflightGets.clear();
}

export interface ApiGetOptions {
  /** How long a previously fetched value may be reused. Defaults to 30s. */
  ttlMs?: number;
  /** Per-request timeout. Defaults to 45s to survive a Render cold start. */
  timeoutMs?: number;
}

/**
 * GET JSON with caching + request de-duplication. Prefer this over apiFetch for
 * read-only dashboard data.
 */
export async function apiGetJson<T>(
  path: string,
  { ttlMs = CACHE_TTL_MS, timeoutMs = 45000 }: ApiGetOptions = {},
): Promise<T> {
  const key = `${authToken() || "anon"}:${path}`;
  const cached = responseCache.get(key);
  if (cached && Date.now() - cached.at < ttlMs) {
    return cached.value as T;
  }

  const pending = inflightGets.get(key);
  if (pending) return pending as Promise<T>;

  const request = (async () => {
    const res = await apiFetch(path, { timeoutMs, cache: "no-store" });
    if (res.status === 401) {
      throw new ApiError(401, "Your session has expired. Please sign in again.");
    }
    if (!res.ok) {
      throw new ApiError(
        res.status,
        `Request failed (${res.status}). Please try again.`,
      );
    }
    const value = (await res.json()) as T;
    responseCache.set(key, { at: Date.now(), value });
    return value;
  })().finally(() => {
    inflightGets.delete(key);
  });

  inflightGets.set(key, request);
  return request;
}

/** Start (or reuse) the dashboard reads while a login redirect is in flight. */
export function prefetchDashboard(): void {
  if (!authToken()) return;
  void apiGetJson("/users/me").catch(() => {});
  void apiGetJson("/users/me/profile-data").catch(() => {});
  void apiGetJson("/resumes").catch(() => {});
  void apiGetJson("/applications").catch(() => {});
  void apiGetJson("/interviews/past-sessions").catch(() => {});
}

export default api;
