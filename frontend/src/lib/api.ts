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
    return await fetch(`${API_BASE}${path.startsWith("/") ? path : `/${path}`}`, {
      ...init,
      signal: controller.signal,
      headers: {
        // FormData must let the browser set the multipart boundary itself.
        ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers || {}),
      },
    });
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

export default api;
