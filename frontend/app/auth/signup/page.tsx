"use client";
import { API_ORIGIN } from "@/lib/api";

import { useState, useCallback, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import toast from "react-hot-toast";
import { 
  IconMail, 
  IconLock, 
  IconArrowRight, 
  IconUser, 
  IconShieldCheck,
  IconBrandGoogle,
  IconBrandGithub
} from "@tabler/icons-react";
import { SiteLogo } from "@/components/SiteLogo";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { useAuthStore } from "@/hooks/useAuth";
import { githubCallbackUrl, googleLoginUrl } from "@/lib/oauth";

export default function SignupPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<"google" | "github" | null>(null);
  const [formData, setFormData] = useState({
    full_name: "",
    email: "",
    password: "",
    confirm: ""
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.password !== formData.confirm) {
      toast.error("Passwords do not match");
      return;
    }

    setLoading(true);
    
    const rawApiUrl = API_ORIGIN;
    const apiBase = rawApiUrl.endsWith("/api/v1") ? rawApiUrl : `${rawApiUrl}/api/v1`;

    try {
      const res = await fetch(`${apiBase}/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: formData.email,
          password: formData.password,
          full_name: formData.full_name,
          phone: ""
        })
      });

      if (res.ok) {
        const data = await res.json();
        // Keep the zustand store and localStorage in sync (single source of truth).
        useAuthStore.getState().setToken(data.access_token);
        
        // Retrieve full user profile
        try {
          const userRes = await fetch(`${apiBase}/users/me`, {
            headers: { Authorization: `Bearer ${data.access_token}` },
          });
          if (userRes.ok) {
            useAuthStore.getState().setUser(await userRes.json());
          } else {
            useAuthStore.getState().setUser({
              full_name: formData.full_name,
              email: formData.email,
            });
          }
        } catch {
          useAuthStore.getState().setUser({
            full_name: formData.full_name,
            email: formData.email,
          });
        }

        router.push("/auth/onboarding");
      } else {
        const errData = await res.json();
        // Parse validation errors from Pydantic
        let errMsg = "Signup failed";
        if (typeof errData.detail === "string") {
          errMsg = errData.detail;
        } else if (Array.isArray(errData.detail)) {
          errMsg = errData.detail.map((err: any) => err.msg).join("\n");
        }
        toast.error(
          /psycopg2|sqlalchemy|database|connection to server|OperationalError/i.test(errMsg)
            ? "We're temporarily unable to save your account. Please try again in a few minutes."
            : errMsg,
        );
      }
    } catch (err) {
      console.error(err);
      toast.error("We couldn't reach the server. Please try again in a moment.");
    } finally {
      setLoading(false);
    }
  };

  const rawApiUrl = API_ORIGIN;
  const apiBase = rawApiUrl.endsWith("/api/v1") ? rawApiUrl : `${rawApiUrl}/api/v1`;

  /**
   * Render's free tier spins down after inactivity, and hitting an OAuth
   * endpoint on a sleeping dyno makes the browser land on Render's raw
   * "service waking up" page. Warm the backend as soon as this page loads,
   * and wait for that same warm-up before handing the user to Google.
   */
  const warmRef = useRef<Promise<void> | null>(null);
  const warmBackend = useCallback(() => {
    if (!warmRef.current) {
      warmRef.current = Promise.race([
        fetch(`${apiBase}/health`, { cache: "no-store" }).then(() => undefined),
        new Promise<void>((_, reject) =>
          setTimeout(() => reject(new Error("timeout")), 45000),
        ),
      ]).catch(() => {
        // Timeout or network error: allow a later click to retry. We still
        // redirect after a failure — the health hit keeps the dyno booting.
        warmRef.current = null;
      });
    }
    return warmRef.current;
  }, [apiBase]);

  useEffect(() => {
    void warmBackend();
  }, [warmBackend]);

  const handleOAuthLogin = useCallback(async (provider: "google" | "github") => {
    setOauthLoading(provider);

    if (provider === "github") {
      // Build GitHub OAuth URL client-side Ã¢â‚¬â€ no Render cold-start delay
      const githubClientId =
        process.env.NEXT_PUBLIC_GITHUB_CLIENT_ID || "Ov23liBmLHUa5LRHPnZG";
      const callbackUrl = githubCallbackUrl();
      const params = new URLSearchParams({
        client_id: githubClientId,
        redirect_uri: callbackUrl,
        scope: "read:user user:email repo",
        state: "login",
        allow_signup: "true",
      });
      window.location.href = `https://github.com/login/oauth/authorize?${params.toString()}`;
      return;
    }

    // Google: redirect to backend OAuth endpoint.
    // Wait for the dyno to wake first so the browser doesn't show Render's
    // cold-start page instead of Google's consent screen.
    const googleUrl = googleLoginUrl(apiBase);
    await warmBackend();
    window.location.href = googleUrl;
  }, [apiBase, warmBackend]);

  return (
    <div className="min-h-screen bg-bg flex items-center justify-center relative overflow-hidden px-4 font-sans text-text transition-colors duration-200">
      
      {/* Ã°Å¸Â§Â­ Top Bar containing logo and theme switcher */}
      <div className="absolute top-6 left-6 right-6 flex items-center justify-between z-20 max-w-6xl mx-auto">
        <Link href="/" className="group flex items-center gap-3">
          <SiteLogo className="w-12 h-12" />
          <img
            src="/careerzene-name-light.svg?v=2"
            alt="CareerZene"
            className="h-7 w-auto block dark:hidden"
            draggable={false}
          />
          <img
            src="/careerzene-name-dark.svg?v=2"
            alt="CareerZene"
            className="h-7 w-auto hidden dark:block"
            draggable={false}
          />
        </Link>
        <ThemeSwitcher />
      </div>

      {/* Dotted background texture */}
      <div 
        className="absolute inset-0 pointer-events-none opacity-[0.15] bg-[radial-gradient(var(--border)_1.5px,transparent_1.5px)] [background-size:24px_24px]" 
      />

      <motion.div
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="w-full max-w-[400px] bg-bg-surface border border-border p-8 md:p-10 rounded-[2rem] relative z-10 shadow-sm mt-12"
      >
        <div className="text-center mb-8">
          <h1 className="text-2xl font-semibold uppercase tracking-tight text-text mb-1 font-display">Create Identity</h1>
          <p className="text-[10px] font-bold text-text-muted uppercase tracking-[0.2em]">New Career Node Initialization</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="relative group">
            <IconUser className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted group-focus-within:text-accent transition-colors" size={16} />
            <input
              type="text"
              placeholder="Full Name"
              className="w-full bg-bg-raised border border-border text-text placeholder:text-text-muted focus:border-accent/50 focus:outline-none transition-all rounded-xl py-3.5 pl-11 pr-4 text-xs font-bold"
              required
              onChange={e => setFormData({...formData, full_name: e.target.value})}
            />
          </div>

          <div className="relative group">
            <IconMail className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted group-focus-within:text-accent transition-colors" size={16} />
            <input
              type="email"
              placeholder="Email"
              className="w-full bg-bg-raised border border-border text-text placeholder:text-text-muted focus:border-accent/50 focus:outline-none transition-all rounded-xl py-3.5 pl-11 pr-4 text-xs font-bold"
              required
              onChange={e => setFormData({...formData, email: e.target.value})}
            />
          </div>

          <div className="relative group">
            <IconLock className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted group-focus-within:text-accent transition-colors" size={16} />
            <input
              type="password"
              placeholder="Password (min 8 chars)"
              className="w-full bg-bg-raised border border-border text-text placeholder:text-text-muted focus:border-accent/50 focus:outline-none transition-all rounded-xl py-3.5 pl-11 pr-4 text-xs font-bold"
              required
              onChange={e => setFormData({...formData, password: e.target.value})}
            />
          </div>

          <div className="relative group">
            <IconShieldCheck className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted group-focus-within:text-accent transition-colors" size={16} />
            <input
              type="password"
              placeholder="Confirm Password"
              className="w-full bg-bg-raised border border-border text-text placeholder:text-text-muted focus:border-accent/50 focus:outline-none transition-all rounded-xl py-3.5 pl-11 pr-4 text-xs font-bold"
              required
              onChange={e => setFormData({...formData, confirm: e.target.value})}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-accent hover:bg-accent-hover text-bg-surface py-3.5 rounded-xl font-bold text-xs uppercase tracking-[0.2em] flex items-center justify-center gap-2 hover:scale-[1.02] active:scale-[0.98] transition-all mt-4"
          >
            {loading ? "Initializing..." : "Launch Node"}
            {!loading && <IconArrowRight size={16} />}
          </button>
        </form>

        {/* Ã°Å¸â€â€” Social Login Divider & Buttons */}
        <div className="relative my-6 flex items-center justify-center">
          <div className="absolute inset-x-0 h-px bg-border" />
          <span className="relative text-[9px] uppercase font-bold text-text-muted bg-bg-surface px-3 z-10">Or continue with</span>
        </div>

        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => handleOAuthLogin("google")}
            disabled={oauthLoading !== null}
            className="flex-1 flex items-center justify-center gap-2 border border-border hover:bg-bg-raised text-text hover:border-accent/40 rounded-xl py-3.5 text-xs font-bold transition-all shadow-sm hover:scale-[1.02] active:scale-[0.98] disabled:opacity-60 disabled:cursor-wait disabled:scale-100"
          >
            {oauthLoading === "google" ? (
              <>
                <svg className="animate-spin" width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" strokeLinecap="round" />
                </svg>
                <span>Connecting…</span>
              </>
            ) : (
              <>
                <IconBrandGoogle size={16} className="text-accent" />
                <span>Google</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => handleOAuthLogin("github")}
            disabled={oauthLoading !== null}
            className="flex-1 flex items-center justify-center gap-2 border border-border hover:bg-bg-raised text-text hover:border-accent/40 rounded-xl py-3.5 text-xs font-bold transition-all shadow-sm hover:scale-[1.02] active:scale-[0.98] disabled:opacity-60 disabled:cursor-wait disabled:scale-100"
          >
            {oauthLoading === "github" ? (
              <>
                <svg className="animate-spin" width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" strokeLinecap="round" />
                </svg>
                <span>Connecting…</span>
              </>
            ) : (
              <>
                <IconBrandGithub size={16} className="text-text-muted" />
                <span>GitHub</span>
              </>
            )}
          </button>
        </div>

        <div className="mt-8 text-center">
          <p className="text-[11px] font-bold text-text-muted">
            Already registered? <Link href="/auth/login" className="text-accent hover:underline font-bold transition-all">Log in here</Link>
          </p>
        </div>
      </motion.div>
    </div>
  );
}
