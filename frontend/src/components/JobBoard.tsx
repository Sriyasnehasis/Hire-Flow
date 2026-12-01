"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { apiFetch } from "@/lib/api";
import {
  Search,
  MapPin,
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  Loader2,
  Building2,
  Sparkles,
  X,
  RefreshCw,
  Briefcase,
  CheckCircle2,
  AlertCircle,
  FileText,
  ArrowUpRight,
  Globe,
  Clock,
} from "lucide-react";

type Job = {
  id: number;
  title: string;
  company: string;
  location: string;
  description?: string;
  redirect_url?: string;
  url?: string;
  created?: string | null;
  source?: string;
  match_score?: number | null;
  matched_skills?: string[];
  missing_skills?: string[];
  saved?: boolean;
  applied?: boolean;
  saved_at?: string | null;
};

const PAGE_LIMIT = 60;

function stripHtml(html: string): string {
  if (!html) return "";
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&rsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/\r/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function timeAgo(value?: string | null): string {
  if (!value) return "Recently";
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return "Recently";
  const mins = Math.max(0, Math.floor((Date.now() - then) / 60000));
  if (mins < 60) return mins <= 1 ? "Just now" : `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(value).toLocaleDateString();
}

function companyTone(name: string): string {
  const tones = [
    "bg-orange-50 text-orange-600 border-orange-100",
    "bg-indigo-50 text-indigo-600 border-indigo-100",
    "bg-emerald-50 text-emerald-600 border-emerald-100",
    "bg-sky-50 text-sky-600 border-sky-100",
    "bg-rose-50 text-rose-600 border-rose-100",
    "bg-violet-50 text-violet-600 border-violet-100",
  ];
  let sum = 0;
  for (let i = 0; i < name.length; i += 1) sum += name.charCodeAt(i);
  return tones[sum % tones.length];
}

function matchTone(score?: number | null) {
  if (score == null) return "bg-slate-100 text-slate-500 border-slate-200";
  if (score >= 75) return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (score >= 50) return "bg-amber-50 text-amber-700 border-amber-200";
  return "bg-rose-50 text-rose-600 border-rose-200";
}

function MatchBadge({ score }: { score?: number | null }) {
  if (score == null) return null;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${matchTone(score)}`}
      title="Deterministic resume-to-job keyword match"
    >
      <Sparkles size={11} /> {Math.round(score)}% match
    </span>
  );
}

export default function JobBoard() {
  const [tab, setTab] = useState<"discover" | "saved">("discover");
  const [keyword, setKeyword] = useState("Software Developer");
  const [location, setLocation] = useState("India");
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [source, setSource] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [saved, setSaved] = useState<Job[]>([]);
  const [savedIds, setSavedIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [personalized, setPersonalized] = useState(false);
  const [detail, setDetail] = useState<Job | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [applyingId, setApplyingId] = useState<number | null>(null);

  const loadSaved = useCallback(async () => {
    try {
      const res = await apiFetch("/jobs/saved", { timeoutMs: 60000 });
      if (!res.ok) return;
      const data = await res.json();
      const list: Job[] = data.jobs || [];
      setSaved(list);
      setSavedIds(new Set(list.map((j) => j.id)));
    } catch (e) {
      console.error(e);
    }
  }, []);

  const search = useCallback(
    async (opts: { keyword?: string; location?: string; remote?: boolean } = {}) => {
      const q = opts.keyword ?? keyword;
      const loc = opts.location ?? location;
      const remote = opts.remote ?? remoteOnly;
      setLoading(true);
      try {
        const params = new URLSearchParams({
          keyword: q || "Software Developer",
          location: loc || "India",
          remote_only: String(remote),
          limit: String(PAGE_LIMIT),
        });
        let res = await apiFetch(`/jobs/search?${params.toString()}`, { timeoutMs: 90000 });
        let data = res.ok ? await res.json() : { jobs: [] };

        // Empty board (fresh database) — pull live listings once, then re-query.
        if (!data.jobs?.length) {
          setSyncing(true);
          try {
            await apiFetch("/jobs/sync-live", {
              method: "POST",
              timeoutMs: 120000,
              body: JSON.stringify({
                keyword: q || "Software Developer",
                location: loc || "India",
                max_results: PAGE_LIMIT,
              }),
            });
          } catch (e) {
            console.error("sync-live failed", e);
          } finally {
            setSyncing(false);
          }
          res = await apiFetch(`/jobs/search?${params.toString()}`, { timeoutMs: 90000 });
          data = res.ok ? await res.json() : { jobs: [] };
        }

        setJobs(data.jobs || []);
        setPersonalized(Boolean(data.personalized));
      } catch (e: any) {
        toast.error(e?.message || "Could not load jobs. Please retry.");
        setJobs([]);
      } finally {
        setLoading(false);
      }
    },
    [keyword, location, remoteOnly],
  );

  useEffect(() => {
    loadSaved();
    search({ keyword: "Software Developer", location: "India", remote: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sources = useMemo(() => {
    const set = new Set<string>();
    jobs.forEach((j) => j.source && set.add(j.source));
    return Array.from(set).sort();
  }, [jobs]);

  const visibleJobs = useMemo(() => {
    let list = [...jobs];
    if (source) list = list.filter((j) => j.source === source);
    if (remoteOnly) {
      list = list.filter((j) => /remote/i.test(j.location || ""));
    }
    return list;
  }, [jobs, source, remoteOnly]);

  const openDetail = async (job: Job) => {
    setDetail(job);
    setDetailLoading(true);
    try {
      const res = await apiFetch(`/jobs/${job.id}`, { timeoutMs: 60000 });
      if (res.ok) {
        const full = await res.json();
        setDetail({ ...job, ...full });
        setSavedIds((prev) => {
          const next = new Set(prev);
          if (full.saved) next.add(full.id);
          else next.delete(full.id);
          return next;
        });
      }
    } catch (e) {
      console.error(e);
    } finally {
      setDetailLoading(false);
    }
  };

  const toggleSave = async (job: Job) => {
    setSavingId(job.id);
    const isSaved = savedIds.has(job.id);
    try {
      const res = await apiFetch(`/jobs/${job.id}/save`, {
        method: isSaved ? "DELETE" : "POST",
        timeoutMs: 60000,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || "Could not update bookmark");
      }
      setSavedIds((prev) => {
        const next = new Set(prev);
        if (isSaved) next.delete(job.id);
        else next.add(job.id);
        return next;
      });
      setDetail((d) => (d && d.id === job.id ? { ...d, saved: !isSaved } : d));
      toast.success(isSaved ? "Removed from saved jobs" : "Saved for later");
      loadSaved();
    } catch (e: any) {
      toast.error(e?.message || "Could not update bookmark");
    } finally {
      setSavingId(null);
    }
  };

  const applyToJob = async (job: Job) => {
    const url = job.redirect_url || job.url;
    setApplyingId(job.id);
    try {
      const res = await apiFetch("/applications/apply", {
        method: "POST",
        timeoutMs: 90000,
        body: JSON.stringify({ job_listing_id: job.id, status: "applied" }),
      });
      if (res.ok) {
        toast.success("Added to your application tracker");
      } else {
        const data = await res.json().catch(() => ({}));
        const msg = typeof data.detail === "string" ? data.detail : "";
        if (/resume/i.test(msg)) {
          toast.error("Add a resume first to track applications — opening the job now.");
        } else if (/already/i.test(msg)) {
          toast("Already in your tracker — opening the job");
        } else {
          toast.error(msg || "Could not track this application — opening the job");
        }
      }
    } catch {
      toast.error("Could not reach the server — opening the job");
    } finally {
      setApplyingId(null);
      if (url && url !== "#") window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const detailText = useMemo(
    () => stripHtml(detail?.description || ""),
    [detail?.description],
  );

  return (
    <div className="workspace-themed min-h-screen w-full bg-slate-50 text-slate-800">
      {/* Header */}
      <div className="border-b border-slate-200 bg-white">
        <div className="px-6 pt-8 pb-0 md:px-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900 md:text-3xl">Job Board</h1>
              <p className="mt-1 text-sm text-slate-500">
                Live roles from Adzuna, RemoteOK, Remotive, The Muse and more — ranked against your resume.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  setTab("discover");
                  search();
                  loadSaved();
                }}
                className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                  tab === "discover"
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                }`}
              >
                Discover
              </button>
              <button
                onClick={() => {
                  setTab("saved");
                  loadSaved();
                }}
                className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                  tab === "saved"
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                }`}
              >
                Saved
                {saved.length > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      tab === "saved" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {saved.length}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Tabs underline */}
          <div className="mt-6 flex gap-6 border-b border-slate-200">
            <span className="border-b-2 border-orange-500 pb-3 text-sm font-semibold text-slate-900">
              {tab === "discover" ? "Find jobs" : "Saved jobs"}
            </span>
          </div>
        </div>
      </div>

      {tab === "discover" ? (
        <div className="px-6 py-6 md:px-10">
          {/* Search */}
          <div className="flex flex-col gap-3 lg:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && search()}
                placeholder="Role, skill or company — e.g. React Developer"
                className="w-full rounded-xl border border-slate-200 bg-white py-3.5 pl-11 pr-4 text-sm text-slate-900 placeholder-slate-400 shadow-sm outline-none transition focus:border-orange-400 focus:ring-2 focus:ring-orange-500/10"
              />
            </div>
            <div className="relative lg:w-56">
              <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && search()}
                placeholder="Location"
                className="w-full rounded-xl border border-slate-200 bg-white py-3.5 pl-11 pr-4 text-sm text-slate-900 placeholder-slate-400 shadow-sm outline-none transition focus:border-orange-400 focus:ring-2 focus:ring-orange-500/10"
              />
            </div>
            <button
              onClick={() => search()}
              disabled={loading}
              className="flex items-center justify-center gap-2 rounded-xl bg-orange-600 px-7 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-700 disabled:opacity-60"
            >
              {loading ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
              Search
            </button>
          </div>

          {/* Filters */}
          <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-600">
              <input
                type="checkbox"
                checked={remoteOnly}
                onChange={(e) => setRemoteOnly(e.target.checked)}
                className="h-3.5 w-3.5 accent-orange-600"
              />
              <Globe size={14} /> Remote only
            </label>
            {sources.length > 1 && (
              <select
                value={source}
                onChange={(e) => setSource(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-600 outline-none focus:border-orange-400"
              >
                <option value="">All sources</option>
                {sources.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            )}
            <span className="text-xs text-slate-400">
              {loading
                ? syncing
                  ? "Pulling live listings…"
                  : "Searching…"
                : `${visibleJobs.length} roles${personalized ? " · ranked for you" : ""}`}
            </span>
            <button
              onClick={() => search()}
              className="ml-auto flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-orange-600"
            >
              <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
            </button>
          </div>

          {/* List */}
          {loading ? (
            <div className="mt-8 grid grid-cols-1 gap-4 xl:grid-cols-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="animate-pulse rounded-2xl border border-slate-200 bg-white p-6">
                  <div className="flex gap-4">
                    <div className="h-12 w-12 rounded-xl bg-slate-100" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 w-2/3 rounded bg-slate-100" />
                      <div className="h-3 w-1/2 rounded bg-slate-100" />
                    </div>
                  </div>
                  <div className="mt-4 space-y-2">
                    <div className="h-3 w-full rounded bg-slate-100" />
                    <div className="h-3 w-5/6 rounded bg-slate-100" />
                  </div>
                </div>
              ))}
            </div>
          ) : visibleJobs.length === 0 ? (
            <div className="mt-8 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
              <Briefcase className="mx-auto text-slate-300" size={40} />
              <p className="mt-3 font-semibold text-slate-700">No roles matched this search</p>
              <p className="mt-1 text-sm text-slate-500">
                Try a broader keyword or a different location.
              </p>
              <button
                onClick={() => {
                  setKeyword("Developer");
                  setLocation("India");
                  setRemoteOnly(false);
                  setSource("");
                  search({ keyword: "Developer", location: "India", remote: false });
                }}
                className="mt-4 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:border-orange-400 hover:text-orange-600"
              >
                Reset search
              </button>
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-2">
              {visibleJobs.map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  saved={savedIds.has(job.id)}
                  saving={savingId === job.id}
                  applying={applyingId === job.id}
                  onOpen={() => openDetail(job)}
                  onSave={() => toggleSave(job)}
                  onApply={() => applyToJob(job)}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="px-6 py-6 md:px-10">
          {saved.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
              <Bookmark className="mx-auto text-slate-300" size={40} />
              <p className="mt-3 font-semibold text-slate-700">No saved jobs yet</p>
              <p className="mt-1 text-sm text-slate-500">
                Bookmark roles while browsing and they&apos;ll appear here.
              </p>
              <button
                onClick={() => setTab("discover")}
                className="mt-4 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Browse jobs
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {saved.map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  saved
                  saving={savingId === job.id}
                  applying={applyingId === job.id}
                  onOpen={() => openDetail(job)}
                  onSave={() => toggleSave(job)}
                  onApply={() => applyToJob(job)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Detail drawer */}
      {detail && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-sm">
          <div
            className="absolute inset-0"
            onClick={() => setDetail(null)}
            aria-hidden="true"
          />
          <div className="relative flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
            <div className="flex items-start gap-4 border-b border-slate-200 px-6 py-5">
              <div
                className={`flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl border text-lg font-bold ${companyTone(
                  detail.company || "?",
                )}`}
              >
                {(detail.company || "?").charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-lg font-bold text-slate-900">{detail.title}</h2>
                <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Building2 size={13} /> {detail.company}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin size={13} /> {detail.location}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock size={13} /> {timeAgo(detail.created)}
                  </span>
                </p>
              </div>
              <button
                onClick={() => setDetail(null)}
                className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">
              <div className="flex flex-wrap items-center gap-2">
                <MatchBadge score={detail.match_score} />
                {detail.source && (
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-500">
                    via {detail.source}
                  </span>
                )}
                {detail.applied && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                    <CheckCircle2 size={11} /> In your tracker
                  </span>
                )}
              </div>

              {detailLoading ? (
                <div className="mt-6 flex items-center gap-2 text-sm text-slate-500">
                  <Loader2 size={16} className="animate-spin" /> Loading details…
                </div>
              ) : (
                <>
                  {(detail.matched_skills?.length || detail.missing_skills?.length) && (
                    <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <SkillList
                        title="You already match"
                        skills={detail.matched_skills || []}
                        tone="emerald"
                      />
                      <SkillList
                        title="Worth adding"
                        skills={detail.missing_skills || []}
                        tone="amber"
                      />
                    </div>
                  )}

                  <div className="mt-6">
                    <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400">
                      Job description
                    </h3>
                    <div className="mt-3 whitespace-pre-wrap text-sm leading-7 text-slate-700">
                      {detailText || "No description was provided for this listing."}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="border-t border-slate-200 bg-slate-50/70 px-6 py-4">
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => applyToJob(detail)}
                  disabled={applyingId === detail.id}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-orange-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-orange-700 disabled:opacity-60"
                >
                  {applyingId === detail.id ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <ExternalLink size={16} />
                  )}
                  Apply &amp; track
                </button>
                <button
                  onClick={() => toggleSave(detail)}
                  disabled={savingId === detail.id}
                  className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:border-orange-400 hover:text-orange-600"
                >
                  {savedIds.has(detail.id) ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
                  {savedIds.has(detail.id) ? "Saved" : "Save"}
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <Link
                  href={`/resume?jd=${encodeURIComponent(detailText.slice(0, 6000))}`}
                  className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-600 hover:text-orange-600"
                >
                  <FileText size={13} /> Tailor my resume
                </Link>
                <Link
                  href={`/cover-letter?company=${encodeURIComponent(
                    detail.company || "",
                  )}&role=${encodeURIComponent(detail.title || "")}&jd=${encodeURIComponent(
                    detailText.slice(0, 6000),
                  )}`}
                  className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-600 hover:text-orange-600"
                >
                  <Sparkles size={13} /> Write cover letter
                </Link>
                {(detail.redirect_url || detail.url) && (
                  <a
                    href={detail.redirect_url || detail.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ml-auto flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-500 hover:text-orange-600"
                  >
                    Original listing <ArrowUpRight size={13} />
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SkillList({
  title,
  skills,
  tone,
}: {
  title: string;
  skills: string[];
  tone: "emerald" | "amber";
}) {
  if (!skills.length) return null;
  const cls =
    tone === "emerald"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : "border-amber-200 bg-amber-50 text-amber-700";
  return (
    <div>
      <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
        {tone === "emerald" ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
        {title}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {skills.slice(0, 8).map((s) => (
          <span key={s} className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${cls}`}>
            {s}
          </span>
        ))}
      </div>
    </div>
  );
}

function JobCard({
  job,
  saved,
  saving,
  applying,
  onOpen,
  onSave,
  onApply,
}: {
  job: Job;
  saved: boolean;
  saving: boolean;
  applying: boolean;
  onOpen: () => void;
  onSave: () => void;
  onApply: () => void;
}) {
  return (
    <div className="group flex flex-col rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-orange-300 hover:shadow-md">
      <button onClick={onOpen} className="flex flex-1 items-start gap-4 text-left">
        <div
          className={`flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl border text-lg font-bold ${companyTone(
            job.company || "?",
          )}`}
        >
          {(job.company || "?").charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-base font-bold text-slate-900 group-hover:text-orange-700">
              {job.title}
            </h3>
            <MatchBadge score={job.match_score} />
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1 font-medium">
              <Building2 size={12} /> {job.company}
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin size={12} /> {job.location}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock size={12} /> {timeAgo(job.created || job.saved_at)}
            </span>
          </p>
          {job.description && (
            <p className="mt-2 line-clamp-2 text-xs leading-6 text-slate-500">
              {stripHtml(job.description).slice(0, 220)}
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {job.source && (
              <span className="rounded-full bg-slate-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                {job.source}
              </span>
            )}
            {job.applied && (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-600">
                Applied
              </span>
            )}
          </div>
        </div>
      </button>

      <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3">
        <button
          onClick={onOpen}
          className="flex-1 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
        >
          View details
        </button>
        <button
          onClick={onApply}
          disabled={applying}
          className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:border-orange-400 hover:text-orange-600 disabled:opacity-50"
        >
          {applying ? <Loader2 size={13} className="animate-spin" /> : <ExternalLink size={13} />}
          Apply
        </button>
        <button
          onClick={onSave}
          disabled={saving}
          className={`rounded-lg border p-2 transition disabled:opacity-50 ${
            saved
              ? "border-orange-200 bg-orange-50 text-orange-600"
              : "border-slate-200 text-slate-500 hover:border-orange-400 hover:text-orange-600"
          }`}
          aria-label={saved ? "Remove bookmark" : "Save job"}
        >
          {saving ? (
            <Loader2 size={15} className="animate-spin" />
          ) : saved ? (
            <BookmarkCheck size={15} />
          ) : (
            <Bookmark size={15} />
          )}
        </button>
      </div>
    </div>
  );
}
