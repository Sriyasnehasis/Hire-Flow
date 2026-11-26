"use client";
import { API_ORIGIN } from "@/lib/api";

import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";
import SkillGapAnalysis from "@/components/SkillGap/SkillGapAnalysis";
import DashboardLayout from "@/components/DashboardLayout";

interface Job {
  job_id: number;
  title: string;
  company: string;
  location: string;
  description: string;
  score?: number;
}

export default function SkillGapPage() {
  const { user, token } = useAuth() as any;
  const [jobs, setJobs] = useState<Job[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [jdText, setJdText] = useState("");
  const [customAnalysis, setCustomAnalysis] = useState<{ resumeText: string; jobDescription: string } | null>(null);
  const [analyzingJd, setAnalyzingJd] = useState(false);
  const [jdError, setJdError] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || !token) return;

    const fetchJobs = async () => {
      try {
        const rawApiUrl =
          API_ORIGIN;
        const apiBase = rawApiUrl.endsWith("/api/v1")
          ? rawApiUrl
          : `${rawApiUrl}/api/v1`;
        const response = await fetch(`${apiBase}/jobs/recommendations`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (response.ok) {
          const data = await response.json();
          setJobs(data.recommendations || []);
          if (data.recommendations && data.recommendations.length > 0) {
            setSelectedJobId(data.recommendations[0].job_id);
          }
        }
      } catch (error) {
        console.error("Error fetching jobs:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchJobs();
  }, [mounted, token]);

  /** Analyze any pasted JD Ã¢â‚¬â€ works for every industry, not just tech roles. */
  const analyzePastedJd = async () => {
    if (!jdText.trim() || !token) return;
    setAnalyzingJd(true);
    setJdError(null);
    try {
      const rawApiUrl = API_ORIGIN;
      const apiBase = rawApiUrl.endsWith("/api/v1") ? rawApiUrl : `${rawApiUrl}/api/v1`;
      const meRes = await fetch(`${apiBase}/users/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const me = meRes.ok ? await meRes.json() : {};
      let resumeText = me.resume_text || "";

      if (!resumeText) {
        // Fall back to the user's most recent saved resume.
        const resumesRes = await fetch(`${apiBase}/resumes`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (resumesRes.ok) {
          const list = await resumesRes.json();
          const latest = Array.isArray(list) ? list[0] : list?.resumes?.[0];
          if (latest) {
            const detailRes = await fetch(`${apiBase}/resumes/${latest.id}`, {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (detailRes.ok) {
              const detail = await detailRes.json();
              resumeText = detail.raw_text || "";
            }
          }
        }
      }

      if (!resumeText) {
        setJdError("Add or upload a resume first so we have something to compare against.");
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
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  return (
    <DashboardLayout title="Skill Gap">
      <div className="space-y-8">
        {/* Header */}
        <div className="pb-6 border-b border-white/5">
          <h1 className="text-4xl font-bold text-white mb-2">
            Skill Gap Analysis
          </h1>
          <p className="text-slate-400">
            Identify the skills you need to improve your chances for each job.
          </p>
        </div>

        {/* Paste any job description Ã¢â‚¬â€ industry-agnostic analysis */}
        <div className="glass-card bg-bg-surface border-border p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xs font-black uppercase tracking-widest text-accent">
                Analyze Any Job Description
              </h2>
              <p className="text-[11px] text-text-muted mt-1">
                Works for any field Ã¢â‚¬â€ the skill set is derived from the description you paste.
              </p>
            </div>
            <button
              onClick={analyzePastedJd}
              disabled={analyzingJd || !jdText.trim()}
              className="px-5 py-2.5 bg-accent text-bg-surface rounded-xl text-[10px] font-black uppercase tracking-widest disabled:opacity-50 hover:scale-105 transition-transform"
            >
              {analyzingJd ? "AnalyzingÃ¢â‚¬Â¦" : "Analyze JD"}
            </button>
          </div>
          <textarea
            value={jdText}
            onChange={(e) => setJdText(e.target.value)}
            rows={4}
            placeholder="Paste the full job description hereÃ¢â‚¬Â¦"
            className="w-full px-4 py-3 bg-bg-raised border border-border rounded-xl text-xs text-text focus:outline-none focus:border-accent resize-none leading-relaxed"
          />
          {jdError && <p className="text-[11px] text-red-400">{jdError}</p>}
          {customAnalysis && (
            <button
              onClick={() => setCustomAnalysis(null)}
              className="text-[10px] font-bold text-accent hover:underline"
            >
              Ã¢â€ Â Back to recommended jobs
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Job List Sidebar */}
          <div className="lg:col-span-1">
            <div className="glass-card shadow-md overflow-hidden bg-bg-surface border-border">
              <div className="bg-accent-soft text-text p-4 border-b border-border">
                <h2 className="text-lg font-semibold uppercase text-xs font-black tracking-widest text-text-muted">
                  Recommended Jobs ({jobs.length})
                </h2>
              </div>

              {loading ? (
                <div className="p-8 text-center text-slate-500">
                  <div className="w-6 h-6 border-2 border-current border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                  <span>Loading jobs...</span>
                </div>
              ) : jobs.length === 0 ? (
                <div className="p-6 text-center text-slate-500 text-sm font-semibold">
                  No recommended jobs yet. Paste a job description above, or sync jobs from the Job Board.
                </div>
              ) : (
                <div className="divide-y divide-white/5 max-h-[450px] overflow-y-auto">
                  {jobs.map((job) => (
                    <button
                      key={job.job_id}
                      onClick={() => setSelectedJobId(job.job_id)}
                      className={`w-full text-left p-4 hover:bg-white/[0.02] transition-colors ${
                        selectedJobId === job.job_id
                          ? "bg-accent-soft border-l-4 border-accent"
                          : ""
                      }`}
                    >
                      <h3 className="font-bold text-text truncate uppercase text-sm">
                        {job.title}
                      </h3>
                      <p className="text-xs text-text-muted truncate mt-1">
                        {job.company}
                      </p>
                      <p className="text-[10px] text-text-muted/60 mt-2 font-bold tracking-wider">
                        Ã°Å¸â€œÂ {job.location}
                      </p>
                      {typeof job.score === "number" && (
                        <p className="text-[10px] text-accent font-black mt-2 uppercase tracking-widest">
                          Match: {job.score}%
                        </p>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Skill Gap Analysis */}
          <div className="lg:col-span-2">
            <div className="glass-card shadow-md p-6 bg-bg-surface border-border">
              {customAnalysis ? (
                <SkillGapAnalysis
                  resumeText={customAnalysis.resumeText}
                  jobDescription={customAnalysis.jobDescription}
                />
              ) : selectedJobId ? (
                <SkillGapAnalysis jobId={selectedJobId} />
              ) : (
                <div className="text-center text-slate-500 py-12 font-semibold">
                  Select a job on the left to see the skill gap analysis report
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Quick Tips */}
        <div className="bg-accent-soft border border-accent/10 rounded-2xl p-6">
          <h3 className="text-sm font-black uppercase tracking-widest text-accent mb-4">
            Ã°Å¸â€™Â¡ Quick Tips
          </h3>
          <ul className="space-y-2 text-text-muted text-[13px] font-semibold">
            <li>
              Ã¢Å“â€œ Focus on learning the &apos;Priority Skills&apos; to
              improve your match
            </li>
            <li>Ã¢Å“â€œ Use the provided learning resources to bridge skill gaps</li>
            <li>Ã¢Å“â€œ Update your resume after learning new skills</li>
            <li>
              Ã¢Å“â€œ Target jobs where you have 70% skill match for best results
            </li>
          </ul>
        </div>
      </div>
    </DashboardLayout>
  );
}
