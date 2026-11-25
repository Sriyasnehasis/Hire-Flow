/**
 * GitHub OAuth callback URL.
 *
 * The callback must match the Authorization callback URL registered in the
 * GitHub OAuth App EXACTLY. Using window.location.origin made login work on
 * one domain but break on the other (careerzene.com vs careerzene.vercel.app).
 * Production uses a fixed canonical URL; localhost keeps the dev flow working.
 */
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
