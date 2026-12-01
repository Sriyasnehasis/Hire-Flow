/**
 * GitHub OAuth callback URL.
 *
 * The callback must match the Authorization callback URL registered in the
 * GitHub OAuth App EXACTLY. Using window.location.origin made login work on
 * one domain but break on the other (careerzene.com vs careerzene.vercel.app).
 * Production uses a fixed canonical URL; localhost keeps the dev flow working.
 */
/** Start Google OAuth on the frontend domain; Vercel proxies it to the backend. */
export function googleLoginUrl(apiBase: string): string {
  if (
    typeof window !== "undefined" &&
    /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)
  ) {
    return `${apiBase}/auth/google/login`;
  }
  return "/api/v1/auth/google/login";
}

/**
 * Google consent URL, built in the browser.
 *
 * Navigating to the backend's /auth/google/login endpoint is a document
 * navigation to a Render-served URL, so a sleeping free-tier dyno replaces
 * the click with Render's raw "service waking up" page. Building the consent
 * URL locally opens Google immediately; the backend is only contacted after
 * consent, when Google redirects to the callback.
 *
 * `redirect_uri` must match the backend's GOOGLE_REDIRECT_URI exactly, since
 * the token exchange sends that same value to Google.
 */
export function googleAuthUrl(): string {
  const isLocal =
    typeof window !== "undefined" &&
    /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);

  const clientId =
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
    "65839874408-l54eo2jo2rn6ejklja75u83jc7pohrku.apps.googleusercontent.com";

  const redirectUri = isLocal
    ? "http://localhost:8000/api/v1/auth/google/callback"
    : process.env.NEXT_PUBLIC_GOOGLE_REDIRECT_URI ||
      "https://careerzene.com/api/v1/auth/google/callback";

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    access_type: "offline",
    prompt: "consent",
    // Echoed back by Google; the backend allowlists it and returns the user to
    // this same origin, so the success redirect never depends on FRONTEND_URL.
    state:
      typeof window !== "undefined" ? window.location.origin : "login",
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export function githubCallbackUrl(): string {
  if (typeof window === "undefined") {
    return "https://careerzene.com/github-callback";
  }
  const isLocal = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
  if (isLocal) {
    return `${window.location.origin}/github-callback`;
  }
  return (
    process.env.NEXT_PUBLIC_GITHUB_REDIRECT_URI ||
    "https://careerzene.com/github-callback"
  );
}
