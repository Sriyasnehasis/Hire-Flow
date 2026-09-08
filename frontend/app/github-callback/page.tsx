"use client";

import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, CheckCircle2, AlertTriangle } from "lucide-react";
import { IconBrandGithub } from "@tabler/icons-react";
import { motion } from "framer-motion";
import { SiteLogo } from "@/components/SiteLogo";

function GitHubCallbackContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [message, setMessage] = useState("Connecting to GitHub secure node...");
  const [isLoginFlow, setIsLoginFlow] = useState(true);

  const rawApiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
  const apiBase = rawApiUrl.endsWith("/api/v1") ? rawApiUrl : `${rawApiUrl}/api/v1`;

  useEffect(() => {
    const code = searchParams.get("code");
    const state = searchParams.get("state");
    const existingToken = localStorage.getItem("token");

    // Determine whether this is a Login flow or a Profile linking flow
    // If state === "login" OR there is no existing session token, it's a login/signup attempt
    const isLogin = state === "login" || !existingToken;
    setIsLoginFlow(isLogin);

    if (!code) {
      setStatus("error");
      setMessage("No authorization code received from GitHub. Please try again.");
      return;
    }

    const processCallback = async () => {
      try {
        if (isLogin) {
          // ── DIRECT LOGIN / SIGNUP FLOW ───────────────────────────
          setStatus("loading");
          setMessage("Authenticating with GitHub and initializing session...");

          const response = await fetch(`${apiBase}/auth/github/direct-login`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              code,
              redirect_uri: `${window.location.origin}/github-callback`,
            }),
          });

          const data = await response.json();

          if (response.ok && data.access_token) {
            localStorage.setItem("token", data.access_token);
            if (data.user) {
              localStorage.setItem("user", JSON.stringify(data.user));
            }

            setStatus("success");
            setMessage(
              `Welcome, ${data.user?.full_name || data.user?.github_username || "Professional"}! Redirecting to CareerZene...`
            );

            setTimeout(() => {
              if (data.user && !data.user.profession) {
                router.replace("/auth/onboarding");
              } else {
                router.replace("/dashboard");
              }
            }, 1200);
          } else {
            setStatus("error");
            setMessage(data.detail || "GitHub authentication failed. Please try again.");
          }
        } else {
          // ── PROFILE REPOSITORY LINKING FLOW ──────────────────────
          setStatus("loading");
          setMessage("Linking GitHub profile and syncing repository metadata...");

          const response = await fetch(`${apiBase}/github/auth/callback?code=${code}`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${existingToken}`,
              "Content-Type": "application/json",
            },
          });

          const data = await response.json();

          if (response.ok && data.success) {
            setStatus("success");
            setMessage(`Successfully linked GitHub account: @${data.github_username}! Redirecting to profile...`);

            setTimeout(() => {
              router.replace("/profile");
            }, 1500);
          } else {
            setStatus("error");
            setMessage(data.detail || "Failed to link GitHub account to your profile.");
          }
        }
      } catch (err) {
        console.error("GitHub callback exchange failed", err);
        setStatus("error");
        setMessage("Connection timeout while contacting the authentication gateway.");
      }
    };

    processCallback();
  }, [searchParams, router, apiBase]);

  return (
    <div className="min-h-screen bg-bg flex flex-col items-center justify-center font-sans px-6 text-text overflow-hidden relative transition-colors duration-200">
      {/* Background radial glow */}
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "radial-gradient(ellipse 60% 50% at 50% 40%, var(--accent-soft) 0%, transparent 70%)",
          opacity: 0.15,
        }}
      />

      {/* Dotted texture */}
      <div className="absolute inset-0 pointer-events-none opacity-[0.15] bg-[radial-gradient(var(--border)_1.5px,transparent_1.5px)] [background-size:24px_24px]" />

      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4 }}
        className="bg-bg-surface border border-border p-10 max-w-md w-full text-center space-y-6 relative z-10 rounded-[2rem] shadow-sm"
      >
        <div className="flex justify-center">
          <div className="relative">
            <div className="w-20 h-20 bg-bg-raised border border-border rounded-3xl flex items-center justify-center text-text relative shadow-sm">
              <IconBrandGithub size={40} className={status === "loading" ? "animate-pulse text-accent" : "text-text"} />
            </div>

            {status === "loading" && (
              <div className="absolute -bottom-2 -right-2 w-8 h-8 bg-bg border border-border rounded-xl flex items-center justify-center text-accent shadow-sm">
                <Loader2 className="animate-spin" size={16} />
              </div>
            )}

            {status === "success" && (
              <div className="absolute -bottom-2 -right-2 w-8 h-8 bg-bg border border-emerald-500/30 rounded-xl flex items-center justify-center text-emerald-500 shadow-sm">
                <CheckCircle2 size={18} />
              </div>
            )}

            {status === "error" && (
              <div className="absolute -bottom-2 -right-2 w-8 h-8 bg-bg border border-red-500/30 rounded-xl flex items-center justify-center text-red-500 shadow-sm">
                <AlertTriangle size={18} />
              </div>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <h2 className="text-[10px] font-black uppercase tracking-[0.3em] text-accent">
            {status === "loading"
              ? isLoginFlow
                ? "AUTHENTICATING SESSION"
                : "LINKING REPOSITORY"
              : status === "success"
              ? "VERIFICATION COMPLETE"
              : "AUTHENTICATION ERROR"}
          </h2>
          <p className="text-sm font-semibold leading-relaxed text-text">
            {message}
          </p>
        </div>

        {status === "error" && (
          <div className="pt-2">
            <button
              onClick={() => router.push(isLoginFlow ? "/auth/login" : "/profile")}
              className="w-full py-3.5 bg-accent hover:bg-accent-hover text-bg-surface rounded-xl font-bold text-xs uppercase tracking-widest transition-all shadow-sm"
            >
              {isLoginFlow ? "Return to Sign In" : "Return to Profile"}
            </button>
          </div>
        )}
      </motion.div>
    </div>
  );
}

export default function GitHubCallbackPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-bg flex flex-col items-center justify-center font-sans px-6 text-text">
          <div className="bg-bg-surface border border-border p-10 max-w-md w-full text-center space-y-6 rounded-[2rem]">
            <div className="flex justify-center">
              <div className="w-20 h-20 bg-bg-raised border border-border rounded-3xl flex items-center justify-center text-accent">
                <Loader2 className="animate-spin" size={32} />
              </div>
            </div>
            <p className="text-sm font-semibold text-text-muted">
              Initializing GitHub authentication...
            </p>
          </div>
        </div>
      }
    >
      <GitHubCallbackContent />
    </Suspense>
  );
}
