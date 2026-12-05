"use client";

import { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/useAuth";
import { apiGetJson } from "@/lib/api";
import SkillGapAnalysis from "@/components/SkillGap/SkillGapAnalysis";
import DashboardLayout from "@/components/DashboardLayout";
import {
  AlertCircle,
  ArrowLeft,
  Briefcase,
  MapPin,
  RefreshCw,
  Sparkles,
  Target,
} from "lucide-react";

interface Job {
  job_id: number;
  title: string;
  company: string;
  location: string;
  description: string;
  score?: number;
}

interface RecommendationsResponse {
  recommendations: Job[];
  total: number;
  resume_present: boolean;
}

export default function SkillGapPage() {
  const { token } = useAuth() as any;
  const [jobs, setJobs] = useState<Job[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [requestedJobId, setRequestedJobId] = useState<number | null>(null);
  const [requestedApplicationId, setRequestedApplicationId] = useState<
    number | null
  >(null);
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [jdText, setJdText] = useState("");
  const [customAnalysis, setCustomAnalysis] = useState<{
    resumeText: string;
    jobDescription: string;
  } | null>(null);
  const [analyzingJd, setAnalyzingJd] = useState(false);
  const [jdError, setJdError] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
    // Deep link from the Application Tracker: /skill-gap?job=123&application=8
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("job");
    const parsed = raw ? Number(raw) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) setRequestedJobId(parsed);
    const rawApp = params.get("application");
    const parsedApp = rawApp ? Number(rawApp) : NaN;
    if (Number.isFinite(parsedApp) && parsedApp > 0) {
      setRequestedApplicationId(parsedApp);
    }
  }, []);

  const fetchJobs = useCallback(
    async (preferredId?: number | null) => {
      if (!token) return;
      setLoading(true);
      setLoadError(null);
      try {
        const data = await apiGetJson<RecommendationsResponse>(
          "/jobs/recommendations",
          { timeoutMs: 60000 },
        );
        const list = data.recommendations || [];
        setJobs(list);
        setSelectedJobId((current) => {
          const preferred = preferredId ?? current;
          if (preferred) {
            // Keep a deep-linked or user-selected job even if it is not in the
            // recommendation list; the report can analyze any job id.
            if (preferred === preferredId) return preferred;
            if (list.some((job) => job.job_id === preferred)) return preferred;
          }
          return list[0]?.job_id ?? null;
        });
      } catch (error) {
        setLoadError(
          error instanceof Error
            ? error.message
            : "Could not load recommended jobs.",
        );
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    if (!mounted || !token) return;
    fetchJobs(requestedJobId);
  }, [mounted, token, requestedJobId, fetchJobs]);

  /** Analyze any pasted JD — works for every industry, not just tech roles. */
  const analyzePastedJd = async () => {
    if (!jdText.trim() || !token) return;
    setAnalyzingJd(true);
    setJdError(null);
    try {
      const me = await apiGetJson<any>("/users/me", { timeoutMs: 45000 }).catch(
        () => ({}),
      );
      let resumeText: string = me.resume_text || "";

      if (!resumeText) {
        // Fall back to the user's most recent saved resume.
        const list = await apiGetJson<any>("/resumes", {
          timeoutMs: 45000,
        }).catch(() => []);
        const latest = Array.isArray(list) ? list[0] : list?.resumes?.[0];
        if (latest) {
          const detail = await apiGetJson<any>(`/resumes/${latest.id}`, {
            timeoutMs: 45000,
          });
          resumeText = detail.raw_text || "";
        }
      }

      if (!resumeText) {
        setJdError(
          "Add or upload a resume first so we have something to compare against.",
        );
        return;
      }
      setCustomAnalysis({ resumeText, jobDescription: jdText });
    } catch (err) {
      setJdError(err instanceof Error ? err.message : "Analysis failed.");
    } finally {
      setAnalyzingJd(false);
    }
  };

  if (!mounted) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-accent" />
      </div>
    );
  }

  const selectedJob = jobs.find((job) => job.job_id === selectedJobId) || null;

  return (
    <DashboardLayout title="Skill Gap">
      <div className="space-y-8">
        {/* Header */}
        <div className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-accent-soft px-3 py-1 text-[10px] font-black uppercase tracking-widest text-accent">
              <Target size={12} /> Career readiness
            </div>
            <h1 className="text-4xl font-display font-black text-text">
              Skill Gap Analysis
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-text-muted">
              See exactly which skills each role needs, what you already have,
              and the shortest path to close the gap.
            </p>
          </div>
          <button
            onClick={() => fetchJobs()}
            disabled={loading}
            className="inline-flex items-center gap-2 self-start rounded-xl border border-border bg-bg-surface px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-text-muted transition-colors hover:text-text disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>

        {/* Paste any job description — industry-agnostic analysis */}
        <div className="rounded-2xl border border-border bg-bg-surface p-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-xs font-black uppercase tracking-widest text-accent">
                Analyze any job description
              </h2>
              <p className="mt-1 text-[11px] text-text-muted">
                Works for any field — the skill set is derived from the
                description you paste.
              </p>
            </div>
            <button
              onClick={analyzePastedJd}
              disabled={analyzingJd || !jdText.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-[10px] font-black uppercase tracking-widest text-bg-surface transition-transform hover:scale-105 disabled:opacity-50"
            >
              <Sparkles size={14} />
              {analyzingJd ? "Analyzing…" : "Analyze JD"}
            </button>
          </div>
          <textarea
            value={jdText}
            onChange={(e) => setJdText(e.target.value)}
            rows={4}
            placeholder="Paste the full job description here…"
            className="mt-4 w-full resize-none rounded-xl border border-border bg-bg-raised px-4 py-3 text-xs leading-relaxed text-text placeholder:text-text-muted/60 focus:border-accent focus:outline-none"
          />
          {jdError && (
            <p className="mt-2 flex items-center gap-1.5 text-[11px] text-red-400">
              <AlertCircle size={12} /> {jdError}
            </p>
          )}
          {customAnalysis && (
            <button
              onClick={() => setCustomAnalysis(null)}
              className="mt-3 inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-accent hover:underline"
            >
              <ArrowLeft size={12} /> Back to recommended jobs
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Job list */}
          <div className="lg:col-span-1">
            <div className="overflow-hidden rounded-2xl border border-border bg-bg-surface">
              <div className="flex items-center justify-between border-b border-border bg-accent-soft px-4 py-3">
                <h2 className="text-[10px] font-black uppercase tracking-widest text-text-muted">
                  Recommended jobs
                </h2>
                <span className="rounded-full bg-bg-surface px-2 py-0.5 text-[10px] font-black text-accent">
                  {jobs.length}
                </span>
              </div>

              {loading ? (
                <div className="p-8 text-center text-text-muted">
                  <div className="mx-auto mb-2 h-6 w-6 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  <span className="text-xs font-semibold">Loading jobs…</span>
                </div>
              ) : loadError ? (
                <div className="space-y-3 p-6 text-center">
                  <p className="text-xs font-semibold text-red-400">
                    {loadError}
                  </p>
                  <button
                    onClick={() => fetchJobs()}
                    className="text-[10px] font-black uppercase tracking-widest text-accent hover:underline"
                  >
                    Try again
                  </button>
                </div>
              ) : jobs.length === 0 ? (
                <div className="p-6 text-center text-xs font-semibold text-text-muted">
                  No recommended jobs yet. Paste a job description above, or
                  sync jobs from the Job Board.
                </div>
              ) : (
                <div className="max-h-[520px] divide-y divide-border overflow-y-auto">
                  {jobs.map((job) => {
                    const active = selectedJobId === job.job_id;
                    return (
                      <button
                        key={job.job_id}
                        onClick={() => setSelectedJobId(job.job_id)}
                        className={`w-full p-4 text-left transition-colors ${
                          active
                            ? "border-l-4 border-accent bg-accent-soft"
                            : "border-l-4 border-transparent hover:bg-bg-raised"
                        }`}
                      >
                        <h3 className="truncate text-sm font-bold uppercase text-text">
                          {job.title}
                        </h3>
                        <p className="mt-1 flex items-center gap-1.5 truncate text-xs text-text-muted">
                          <Briefcase size={11} /> {job.company}
                        </p>
                        <p className="mt-1.5 flex items-center gap-1.5 truncate text-[10px] font-bold tracking-wider text-text-muted/70">
                          <MapPin size={10} /> {job.location}
                        </p>
                        {typeof job.score === "number" && (
                          <p className="mt-2 text-[10px] font-black uppercase tracking-widest text-accent">
                            Match: {job.score}%
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Analysis */}
          <div className="lg:col-span-2">
            <div className="rounded-2xl border border-border bg-bg-surface p-6">
              {customAnalysis ? (
                <SkillGapAnalysis
                  resumeText={customAnalysis.resumeText}
                  jobDescription={customAnalysis.jobDescription}
                />
              ) : selectedJobId ? (
                <SkillGapAnalysis
                  key={`${selectedJobId}:${requestedApplicationId ?? ""}`}
                  jobId={selectedJobId}
                  applicationId={requestedApplicationId ?? undefined}
                  jobTitle={selectedJob?.title}
                  company={selectedJob?.company}
                />
              ) : (
                <div className="py-16 text-center text-sm font-semibold text-text-muted">
                  Select a job on the left to see its skill gap report.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* How it works */}
        <div className="rounded-2xl border border-accent/10 bg-accent-soft p-6">
          <h3 className="mb-4 flex items-center gap-2 text-sm font-black uppercase tracking-widest text-accent">
            <Sparkles size={14} /> How to use this report
          </h3>
          <ul className="grid gap-2 text-[13px] font-semibold text-text-muted sm:grid-cols-2">
            <li>• Start with the priority skills — they move your match the most.</li>
            <li>• Each skill links to a real course and a time estimate.</li>
            <li>• Mark a skill learned to add it to your resume and track progress.</li>
            <li>• Re-analyze after updating your resume to see the new match.</li>
          </ul>
        </div>
      </div>
    </DashboardLayout>
  );
}
