"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { apiFetch, apiGetJson } from "@/lib/api";
import {
  AlertCircle,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  Target,
  TrendingUp,
  X,
} from "lucide-react";

interface SkillGapAnalysisProps {
  jobId?: number;
  /** Tracked application whose submitted resume snapshot should be analysed. */
  applicationId?: number;
  jobTitle?: string;
  company?: string;
  resumeText?: string;
  jobDescription?: string;
}

const norm = (value: string) => value.trim().toLowerCase();

function toneFor(score: number) {
  if (score >= 75) {
    return {
      text: "text-emerald-400",
      bar: "bg-emerald-500",
      chip: "bg-emerald-500/10 text-emerald-300 border-emerald-500/30",
      label: "Strong match",
      copy: "You already cover most of what this role needs.",
    };
  }
  if (score >= 50) {
    return {
      text: "text-amber-400",
      bar: "bg-amber-500",
      chip: "bg-amber-500/10 text-amber-300 border-amber-500/30",
      label: "Moderate match",
      copy: "A few focused skills will move you into the shortlist.",
    };
  }
  return {
    text: "text-red-400",
    bar: "bg-red-500",
    chip: "bg-red-500/10 text-red-300 border-red-500/30",
    label: "Gap detected",
    copy: "Start with the priority skills below to raise your match.",
  };
}

export default function SkillGapAnalysis({
  jobId,
  applicationId,
  jobTitle,
  company,
  resumeText,
  jobDescription,
}: SkillGapAnalysisProps) {
  const { token } = useAuth() as any;
  const [analysis, setAnalysis] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [learned, setLearned] = useState<Set<string>>(new Set());
  const [savingSkill, setSavingSkill] = useState<string | null>(null);
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string } | null>(
    null,
  );
  const [extraSkills, setExtraSkills] = useState<string[]>([]);

  const scope = jobId ? `job:${jobId}` : "custom";
  const storageKey = `skillgap:learned:${scope}`;

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setLearned(new Set(Array.isArray(parsed) ? parsed : []));
    } catch {
      setLearned(new Set());
    }
  }, [storageKey]);

  const persistLearned = useCallback(
    (next: Set<string>) => {
      setLearned(next);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify([...next]));
      } catch {
        // localStorage can be unavailable (private mode); progress is best-effort.
      }
    },
    [storageKey],
  );

  const fetchSkillGap = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      if (jobId) {
        const query = applicationId
          ? `?application_id=${applicationId}`
          : "";
        const data = await apiGetJson<any>(
          `/jobs/skill-gap/${jobId}${query}`,
          {
            timeoutMs: 60000,
          },
        );
        setAnalysis(data);
      } else if (resumeText && jobDescription) {
        const combinedResume = `${resumeText} ${extraSkills.join(" ")}`.trim();
        const res = await apiFetch("/jobs/analyze-resume-vs-job", {
          method: "POST",
          body: JSON.stringify({
            resume_text: combinedResume,
            job_description: jobDescription,
          }),
          timeoutMs: 60000,
        });
        if (!res.ok) {
          const detail = await res.json().catch(() => ({}));
          throw new Error(detail.detail || "Could not analyze this job.");
        }
        setAnalysis(await res.json());
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load the skill gap.",
      );
    } finally {
      setLoading(false);
    }
  }, [jobId, applicationId, resumeText, jobDescription, token, extraSkills]);

  useEffect(() => {
    if (token && (jobId || (resumeText && jobDescription))) {
      fetchSkillGap();
    }
  }, [token, jobId, resumeText, jobDescription, fetchSkillGap]);

  const match = Math.round(
    analysis?.overall_match_percentage ?? analysis?.overall_match ?? 0,
  );
  const matched: string[] = useMemo(() => {
    const list =
      analysis?.matched_keywords || analysis?.matched_skills || [];
    return Array.isArray(list) ? list.filter(Boolean) : [];
  }, [analysis]);
  const missing: string[] = useMemo(() => {
    const list =
      analysis?.missing_keywords || analysis?.missing_skills || [];
    return Array.isArray(list) ? list.filter(Boolean) : [];
  }, [analysis]);
  const priority: string[] = useMemo(() => {
    const raw = analysis?.priority_skills?.length
      ? analysis.priority_skills
      : missing;
    const seen = new Set<string>();
    const out: string[] = [];
    for (const skill of Array.isArray(raw) ? raw : []) {
      const key = norm(String(skill));
      if (key && !seen.has(key)) {
        seen.add(key);
        out.push(String(skill));
      }
    }
    return out.slice(0, 5);
  }, [analysis, missing]);

  const categories: [string, any][] = useMemo(
    () => Object.entries(analysis?.category_gaps || {}),
    [analysis],
  );
  const resources: Record<string, any> =
    analysis?.learning_path?.resources || {};
  const totalHours = analysis?.learning_path?.total_hours ?? 0;
  const weeks = analysis?.learning_path?.estimated_weeks ?? 0;
  const recommendation: string = analysis?.learning_path?.recommendation || "";
  const tone = toneFor(match);

  const learnedCount = learned.size;
  const totalTracked = learnedCount + priority.length;
  const progress = totalTracked
    ? Math.round((learnedCount / totalTracked) * 100)
    : 0;
  const totalRequired = matched.length + missing.length;

  const markLearned = async (skill: string) => {
    if (!token) return;
    const key = skill.trim();
    const lower = norm(key);
    if (!key) return;

    // Toggle off locally without touching the resume.
    if (learned.has(lower)) {
      const next = new Set(learned);
      next.delete(lower);
      persistLearned(next);
      return;
    }

    setSavingSkill(skill);
    setNote(null);
    try {
      const list = await apiGetJson<any>("/resumes", { timeoutMs: 45000 });
      const items = Array.isArray(list) ? list : list?.resumes || [];
      const current =
        items.find((resume: any) => resume.is_current) || items[0];
      if (!current) {
        throw new Error(
          "Add a resume first, then you can track the skills you learn.",
        );
      }

      const detail = await apiGetJson<any>(`/resumes/${current.id}`, {
        timeoutMs: 45000,
      });
      const skills: string[] = Array.isArray(detail?.parsed_data?.skills)
        ? detail.parsed_data.skills
        : [];
      const already = skills.some((existing) => norm(existing) === lower);

      if (!already) {
        const res = await apiFetch(`/resumes/${current.id}`, {
          method: "PUT",
          body: JSON.stringify({ skills: [...skills, key] }),
          timeoutMs: 45000,
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.detail || "Could not update your resume.");
        }
      }

      const next = new Set(learned);
      next.add(lower);
      persistLearned(next);
      if (!jobId) setExtraSkills((prev) => [...prev, key]);

      setNote({
        kind: "ok",
        text: already
          ? `${key} is already on your resume.`
          : applicationId
            ? `${key} added to your current resume. This report stays based on the resume you submitted with this application.`
            : `${key} added to your resume. Re-checking your match…`,
      });

      // Give the write a moment to settle, then recompute the match. For a
      // pasted JD the extraSkills state change re-runs the analysis already.
      // A snapshot report intentionally stays frozen, so don't re-fetch it.
      if (jobId && !applicationId) window.setTimeout(() => fetchSkillGap(), 600);
    } catch (err) {
      setNote({
        kind: "error",
        text:
          err instanceof Error ? err.message : "Could not save your progress.",
      });
    } finally {
      setSavingSkill(null);
    }
  };

  if (loading && !analysis) {
    return (
      <div className="space-y-4">
        <div className="h-6 w-40 animate-pulse rounded bg-bg-raised" />
        <div className="h-32 animate-pulse rounded-2xl bg-bg-raised" />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="h-28 animate-pulse rounded-2xl bg-bg-raised" />
          <div className="h-28 animate-pulse rounded-2xl bg-bg-raised" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-6">
        <p className="flex items-center gap-2 text-sm font-bold text-red-300">
          <AlertCircle size={16} /> Could not load the skill gap
        </p>
        <p className="mt-2 text-xs text-red-200/80">{error}</p>
        <button
          onClick={fetchSkillGap}
          className="mt-4 inline-flex items-center gap-2 rounded-xl border border-red-400/40 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-red-200 hover:bg-red-500/10"
        >
          <RefreshCw size={12} /> Try again
        </button>
      </div>
    );
  }

  if (!analysis) {
    return (
      <div className="py-16 text-center">
        <Target className="mx-auto mb-3 text-text-muted" size={32} />
        <p className="text-sm font-semibold text-text-muted">
          Select a job to see its skill gap.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-[10px] font-black uppercase tracking-widest text-accent">
            Skill gap report
          </p>
          <h2 className="mt-1 text-2xl font-display font-black text-text">
            {jobTitle || analysis?.job?.title || "Selected role"}
          </h2>
          {(company || analysis?.job?.company) && (
            <p className="mt-1 text-xs font-semibold text-text-muted">
              {company || analysis?.job?.company}
            </p>
          )}
          {analysis?.resume_snapshot_used && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-border bg-bg-raised px-3 py-1 text-[10px] font-semibold text-text-muted">
              <Target size={10} className="text-accent" />
              Based on the resume you submitted with this application
            </p>
          )}
        </div>
        <button
          onClick={fetchSkillGap}
          disabled={loading}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-border bg-bg-raised px-4 py-2 text-[10px] font-black uppercase tracking-widest text-text-muted transition-colors hover:text-text disabled:opacity-50"
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
          Re-analyze
        </button>
      </div>

      {/* Overall match */}
      <div className="rounded-2xl border border-border bg-bg-raised p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-text-muted">
              Overall match
            </p>
            <p className={`text-5xl font-display font-black ${tone.text}`}>
              {match}%
            </p>
          </div>
          <div className="text-right">
            <p className="text-2xl font-black text-text">
              {matched.length}
              <span className="text-base font-bold text-text-muted">
                {" "}
                / {totalRequired}
              </span>
            </p>
            <p className="text-[10px] font-black uppercase tracking-widest text-text-muted">
              required skills covered
            </p>
          </div>
        </div>
        <div className="mt-4 h-3 overflow-hidden rounded-full bg-bg-surface">
          <div
            className={`h-full rounded-full transition-all duration-700 ${tone.bar}`}
            style={{ width: `${Math.max(0, Math.min(match, 100))}%` }}
          />
        </div>
        <div className="mt-3 flex items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-[10px] font-black uppercase tracking-widest ${tone.chip}`}
          >
            {tone.label}
          </span>
          <p className="text-xs text-text-muted">{tone.copy}</p>
        </div>
      </div>

      {/* Learning progress */}
      {(priority.length > 0 || learnedCount > 0) && (
        <div className="rounded-2xl border border-border bg-bg-surface p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-text-muted">
              <TrendingUp size={13} className="text-accent" /> Learning progress
            </p>
            <p className="text-[10px] font-black uppercase tracking-widest text-accent">
              {learnedCount} learned · {priority.length} to go
            </p>
          </div>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-bg-raised">
            <div
              className="h-full rounded-full bg-accent transition-all duration-700"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] text-text-muted">
            Mark a skill learned to add it to your resume. Re-analyze to see the
            match climb.
          </p>
        </div>
      )}

      {note && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs font-semibold ${
            note.kind === "ok"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              : "border-red-500/30 bg-red-500/10 text-red-300"
          }`}
        >
          {note.kind === "ok" ? (
            <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
          ) : (
            <AlertCircle size={14} className="mt-0.5 shrink-0" />
          )}
          {note.text}
        </div>
      )}

      {/* Matched & missing */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-5">
          <h3 className="mb-3 flex items-center gap-2 text-xs font-black uppercase tracking-widest text-emerald-300">
            <Check size={14} /> Matched skills ({matched.length})
          </h3>
          <div className="flex flex-wrap gap-2">
            {matched.length ? (
              matched.map((skill, index) => (
                <span
                  key={`${skill}-${index}`}
                  className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-200"
                >
                  {skill}
                </span>
              ))
            ) : (
              <p className="text-xs text-text-muted">
                No directly matched skills found yet.
              </p>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-red-500/30 bg-red-500/5 p-5">
          <h3 className="mb-3 flex items-center gap-2 text-xs font-black uppercase tracking-widest text-red-300">
            <X size={14} /> Missing skills ({missing.length})
          </h3>
          <div className="flex flex-wrap gap-2">
            {missing.length ? (
              missing.map((skill, index) => (
                <span
                  key={`${skill}-${index}`}
                  className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-200"
                >
                  {skill}
                </span>
              ))
            ) : (
              <p className="text-xs text-text-muted">
                All required skills matched — nice.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Category breakdown */}
      {categories.length > 0 && (
        <div className="rounded-2xl border border-border bg-bg-surface p-5">
          <h3 className="mb-4 text-xs font-black uppercase tracking-widest text-text-muted">
            Category breakdown
          </h3>
          <div className="space-y-4">
            {categories.map(([category, gap]) => {
              const pct = Math.round(gap?.match_percentage ?? 0);
              const have = Array.isArray(gap?.you_have)
                ? gap.you_have.length
                : 0;
              const required = Array.isArray(gap?.job_requires)
                ? gap.job_requires.length
                : 0;
              return (
                <div key={category}>
                  <div className="mb-1.5 flex items-center justify-between gap-3">
                    <span className="text-xs font-bold text-text">
                      {category}
                    </span>
                    <span className="text-[10px] font-black uppercase tracking-widest text-text-muted">
                      {have}/{required} · {pct}%
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-bg-raised">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ${
                        pct >= 75
                          ? "bg-emerald-500"
                          : pct >= 50
                            ? "bg-amber-500"
                            : "bg-red-500"
                      }`}
                      style={{ width: `${Math.max(0, Math.min(pct, 100))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Priority learning plan */}
      {priority.length > 0 && (
        <div className="rounded-2xl border border-accent/20 bg-accent-soft p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-accent">
              <Target size={14} /> Priority learning plan
            </h3>
            {totalHours > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-bg-surface px-3 py-1 text-[10px] font-black uppercase tracking-widest text-text-muted">
                <Clock size={11} /> ~{totalHours}h · {weeks}w
              </span>
            )}
          </div>

          {recommendation && (
            <p className="mb-4 text-xs font-semibold text-text-muted">
              {recommendation}
            </p>
          )}

          <div className="space-y-3">
            {priority.map((skill, index) => {
              const resource = resources[skill] || resources[skill.trim()];
              const isLearned = learned.has(norm(skill));
              const isSaving = savingSkill === skill;
              return (
                <div
                  key={`${skill}-${index}`}
                  className="rounded-xl border border-border bg-bg-surface p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] font-black text-bg-surface">
                        {index + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-text">
                          {skill}
                        </p>
                        {resource ? (
                          <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
                            <BookOpen size={11} />
                            {resource.platform}
                            {resource.hours ? (
                              <span className="inline-flex items-center gap-1">
                                <Clock size={10} /> {resource.hours}h
                              </span>
                            ) : null}
                          </p>
                        ) : (
                          <p className="mt-1 text-[11px] text-text-muted">
                            Pick a course that fits your schedule.
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {resource?.url && (
                        <a
                          href={resource.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-text-muted transition-colors hover:text-accent"
                        >
                          Learn <ArrowUpRight size={11} />
                        </a>
                      )}
                      <button
                        onClick={() => markLearned(skill)}
                        disabled={isSaving}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[10px] font-black uppercase tracking-widest transition-colors disabled:opacity-60 ${
                          isLearned
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-accent text-bg-surface hover:opacity-90"
                        }`}
                      >
                        {isSaving ? (
                          <Loader2 size={11} className="animate-spin" />
                        ) : isLearned ? (
                          <CheckCircle2 size={11} />
                        ) : (
                          <Check size={11} />
                        )}
                        {isLearned ? "Learned" : "Mark learned"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
