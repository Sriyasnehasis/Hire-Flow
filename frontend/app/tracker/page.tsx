"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import DashboardLayout from "@/components/DashboardLayout";
import { useAuth } from "@/hooks/useAuth";
import { apiFetch, apiGetJson } from "@/lib/api";
import { motion, AnimatePresence } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Briefcase,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Loader2,
  Mail,
  MapPin,
  RefreshCw,
  Send,
  Sparkles,
  Target,
  Trash2,
  Trophy,
  X,
} from "lucide-react";

interface TimelineEntry {
  status: string;
  at: string;
  note?: string;
}

interface Application {
  id: number;
  job_id: number;
  job_title: string;
  company: string;
  location: string;
  job_url?: string | null;
  source?: string | null;
  status: string;
  ai_match_score: number | null;
  applied_at: string | null;
  last_updated: string | null;
  interview_scheduled: string | null;
  follow_up_at: string | null;
  notes: string | null;
  status_history?: TimelineEntry[];
  resume_id?: number | null;
  has_resume_snapshot?: boolean;
  follow_up_reminder_status?: string | null;
  follow_up_reminder_sent_at?: string | null;
  follow_up_reminder_channel?: string | null;
  follow_up_reminder_recipient?: string | null;
  follow_up_reminder_error?: string | null;
}

interface GapResource {
  platform?: string;
  hours?: number;
  url?: string;
}

interface SkillGapReport {
  job?: { id?: number; title?: string; company?: string; location?: string };
  application_id?: number | null;
  resume_snapshot_used?: boolean;
  overall_match_percentage?: number;
  overall_match?: number;
  matched_skills?: string[];
  matched_keywords?: string[];
  missing_skills?: string[];
  missing_keywords?: string[];
  priority_skills?: string[];
  learning_path?: {
    resources?: Record<string, GapResource>;
    total_hours?: number;
    estimated_weeks?: number;
    recommendation?: string;
  };
}

const STAGES = [
  {
    id: "pending",
    label: "Wishlist",
    dot: "bg-slate-400",
    border: "border-t-slate-400",
    badge: "text-slate-300 bg-slate-500/10",
  },
  {
    id: "applied",
    label: "Applied",
    dot: "bg-indigo-400",
    border: "border-t-indigo-400",
    badge: "text-indigo-300 bg-indigo-500/10",
  },
  {
    id: "interview",
    label: "Interviewing",
    dot: "bg-amber-400",
    border: "border-t-amber-400",
    badge: "text-amber-300 bg-amber-500/10",
  },
  {
    id: "accepted",
    label: "Offer",
    dot: "bg-emerald-400",
    border: "border-t-emerald-400",
    badge: "text-emerald-300 bg-emerald-500/10",
  },
  {
    id: "closed",
    label: "Closed",
    dot: "bg-rose-400",
    border: "border-t-rose-400",
    badge: "text-rose-300 bg-rose-500/10",
  },
];

const FLOW = ["pending", "applied", "interview", "accepted"];

const STATUS_LABEL: Record<string, string> = {
  pending: "Wishlist",
  applied: "Applied",
  interview: "Interviewing",
  accepted: "Offer",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

const STATUS_OPTIONS = [
  "pending",
  "applied",
  "interview",
  "accepted",
  "rejected",
  "withdrawn",
];

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toIso(local: string): string | null {
  return local ? new Date(local).toISOString() : null;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString();
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
}

function isClosed(status: string) {
  return status === "rejected" || status === "withdrawn";
}

function followUpState(app: Application): {
  label: string;
  className: string;
} | null {
  if (!app.follow_up_at || isClosed(app.status)) return null;
  const due = new Date(app.follow_up_at);
  if (Number.isNaN(due.getTime())) return null;
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  if (due < startOfToday) {
    return {
      label: `Follow-up overdue · ${formatDate(app.follow_up_at)}`,
      className: "border-red-500/30 bg-red-500/10 text-red-300",
    };
  }
  if (due <= endOfToday) {
    return {
      label: "Follow up today",
      className: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    };
  }
  return {
    label: `Follow up ${formatDate(app.follow_up_at)}`,
    className: "border-border bg-bg-raised text-text-muted",
  };
}

function timelineFor(app: Application): TimelineEntry[] {
  if (app.status_history?.length) return app.status_history;
  const entries: TimelineEntry[] = [];
  if (app.applied_at) entries.push({ status: "applied", at: app.applied_at });
  if (app.status !== "applied" && app.last_updated) {
    entries.push({ status: app.status, at: app.last_updated });
  }
  return entries;
}

function gapTone(score: number) {
  if (score >= 75) return { text: "text-emerald-400", bar: "bg-emerald-500" };
  if (score >= 50) return { text: "text-amber-400", bar: "bg-amber-500" };
  return { text: "text-red-400", bar: "bg-red-500" };
}

export default function TrackerPage() {
  const { token } = useAuth() as any;
  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedApp, setSelectedApp] = useState<Application | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [followUpSending, setFollowUpSending] = useState<"user" | "hr" | null>(
    null,
  );
  const [followUpNote, setFollowUpNote] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const [formStatus, setFormStatus] = useState("applied");
  const [interviewDate, setInterviewDate] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [appNotes, setAppNotes] = useState("");
  const [gapByJob, setGapByJob] = useState<Record<number, SkillGapReport>>({});
  const [gapLoadingJob, setGapLoadingJob] = useState<number | null>(null);
  const [gapError, setGapError] = useState<{
    jobId: number;
    message: string;
  } | null>(null);

  const fetchApplications = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiGetJson<Application[]>("/applications", {
        timeoutMs: 45000,
      });
      setApplications(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load your pipeline.",
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchApplications();
  }, [fetchApplications]);

  /**
   * Load the skill gap for one tracked role. Cached per job in component state
   * so reopening a card is instant; "Re-analyze" forces a fresh comparison.
   */
  const loadSkillGap = useCallback(
    async (jobId: number, applicationId?: number, force = false) => {
      if (!token || !jobId) return;
      if (!force && gapByJob[jobId]) return;
      setGapLoadingJob(jobId);
      setGapError(null);
      try {
        const query = applicationId ? `?application_id=${applicationId}` : "";
        const res = await apiFetch(`/jobs/skill-gap/${jobId}${query}`, {
          timeoutMs: 90000,
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(
            body.detail || "Could not analyze your fit for this role.",
          );
        }
        const data = (await res.json()) as SkillGapReport;
        setGapByJob((prev) => ({ ...prev, [jobId]: data }));
      } catch (err) {
        setGapError({
          jobId,
          message:
            err instanceof Error
              ? err.message
              : "Could not analyze your fit for this role.",
        });
      } finally {
        setGapLoadingJob((current) => (current === jobId ? null : current));
      }
    },
    [token, gapByJob],
  );

  const openDetails = (app: Application) => {
    setSelectedApp(app);
    setFormStatus(app.status);
    setInterviewDate(toLocalInput(app.interview_scheduled));
    setFollowUpDate(toLocalInput(app.follow_up_at));
    setAppNotes(app.notes || "");
    setNotice(null);
    setFollowUpNote(null);
    setFollowUpSending(null);
    void loadSkillGap(app.job_id, app.id);
  };

  const applyUpdate = (updated: any) => {
    if (!updated?.id) return;
    setApplications((prev) =>
      prev.map((app) => {
        if (app.id !== updated.id) return app;
        return {
          ...app,
          status: updated.status ?? app.status,
          notes: "notes" in updated ? updated.notes : app.notes,
          interview_scheduled:
            "interview_scheduled" in updated
              ? updated.interview_scheduled
              : app.interview_scheduled,
          follow_up_at:
            "follow_up_at" in updated ? updated.follow_up_at : app.follow_up_at,
          status_history:
            "status_history" in updated
              ? updated.status_history
              : app.status_history,
          last_updated: updated.last_updated ?? app.last_updated,
        };
      }),
    );
  };

  const patchApplication = async (
    appId: number,
    payload: Record<string, unknown>,
  ) => {
    const res = await apiFetch(`/applications/${appId}/status`, {
      method: "PATCH",
      body: JSON.stringify(payload),
      timeoutMs: 45000,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.detail || "Could not update this application.");
    }
    return res.json();
  };

  const quickMove = async (app: Application, nextStatus: string) => {
    setNotice(null);
    try {
      const updated = await patchApplication(app.id, { status: nextStatus });
      applyUpdate(updated);
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : "Could not move this card.",
      );
    }
  };

  const moveCard = (app: Application, direction: "left" | "right") => {
    const index = FLOW.indexOf(app.status);
    if (index === -1) return;
    const next = direction === "right" ? FLOW[index + 1] : FLOW[index - 1];
    if (next) quickMove(app, next);
  };

  const saveDetails = async () => {
    if (!selectedApp) return;
    setSaving(true);
    setNotice(null);
    try {
      const updated = await patchApplication(selectedApp.id, {
        status: formStatus,
        // Send explicitly so an empty value clears the field.
        interview_scheduled: toIso(interviewDate),
        follow_up_at: toIso(followUpDate),
        notes: appNotes.trim() ? appNotes : null,
      });
      applyUpdate(updated);
      setSelectedApp(null);
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : "Could not save your changes.",
      );
    } finally {
      setSaving(false);
    }
  };

  const sendFollowUp = async (channel: "user" | "hr") => {
    if (!selectedApp) return;
    setFollowUpSending(channel);
    setFollowUpNote(null);
    try {
      const res = await apiFetch(
        `/applications/${selectedApp.id}/follow-up`,
        {
          method: "POST",
          body: JSON.stringify({ channel }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.detail === "string"
            ? data.detail
            : "Could not send the follow-up email.",
        );
      }
      const patch = {
        follow_up_reminder_status: data.reminder_status ?? data.status ?? null,
        follow_up_reminder_sent_at: data.reminder_sent_at ?? null,
        follow_up_reminder_channel: data.channel ?? channel,
        follow_up_reminder_recipient: data.reminder_recipient ?? null,
        follow_up_reminder_error:
          data.status === "failed" ? data.message || "Send failed" : null,
      };
      setSelectedApp((prev) => (prev ? { ...prev, ...patch } : prev));
      setApplications((prev) =>
        prev.map((app) =>
          app.id === selectedApp.id ? { ...app, ...patch } : app,
        ),
      );
      setFollowUpNote({
        kind: data.status === "failed" ? "error" : "ok",
        text: data.message || "Follow-up email sent.",
      });
    } catch (err) {
      setFollowUpNote({
        kind: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not send the follow-up email.",
      });
    } finally {
      setFollowUpSending(null);
    }
  };

  const withdraw = async () => {
    if (!selectedApp) return;
    if (!confirm("Remove this job from your active pipeline?")) return;
    setSaving(true);
    setNotice(null);
    try {
      const updated = await patchApplication(selectedApp.id, {
        status: "withdrawn",
      });
      applyUpdate(updated);
      setSelectedApp(null);
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : "Could not remove this entry.",
      );
    } finally {
      setSaving(false);
    }
  };

  const summary = useMemo(() => {
    const active = applications.filter((app) =>
      ["pending", "applied", "interview"].includes(app.status),
    ).length;
    const interviews = applications.filter(
      (app) => app.status === "interview" || Boolean(app.interview_scheduled),
    ).length;
    const offers = applications.filter((app) => app.status === "accepted").length;
    const submitted = applications.filter((app) =>
      ["applied", "interview", "accepted", "rejected", "withdrawn"].includes(
        app.status,
      ),
    ).length;
    const responded = applications.filter((app) =>
      ["interview", "accepted", "rejected"].includes(app.status),
    ).length;
    const responseRate = submitted
      ? Math.round((responded / submitted) * 100)
      : 0;
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const dueFollowUps = applications.filter(
      (app) =>
        app.follow_up_at &&
        new Date(app.follow_up_at) <= endOfToday &&
        !isClosed(app.status) &&
        app.status !== "accepted",
    ).length;

    return {
      total: applications.length,
      active,
      interviews,
      offers,
      responseRate,
      dueFollowUps,
    };
  }, [applications]);

  const appsForStage = (stageId: string) =>
    stageId === "closed"
      ? applications.filter((app) => isClosed(app.status))
      : applications.filter((app) => app.status === stageId);

  const selectedGap = selectedApp ? gapByJob[selectedApp.job_id] : undefined;
  const selectedGapLoading = Boolean(
    selectedApp && gapLoadingJob === selectedApp.job_id,
  );
  const selectedGapError =
    selectedApp && gapError?.jobId === selectedApp.job_id
      ? gapError.message
      : null;
  const gapMatch = Math.round(
    selectedGap?.overall_match_percentage ?? selectedGap?.overall_match ?? 0,
  );
  const gapMatched =
    selectedGap?.matched_skills || selectedGap?.matched_keywords || [];
  const gapMissing =
    selectedGap?.missing_skills || selectedGap?.missing_keywords || [];
  const gapPriority = selectedGap?.priority_skills || [];
  const gapResources = selectedGap?.learning_path?.resources || {};
  const gapHours = selectedGap?.learning_path?.total_hours ?? 0;
  const gapWeeks = selectedGap?.learning_path?.estimated_weeks ?? 0;
  const tone = gapTone(gapMatch);

  return (
    <DashboardLayout title="Tracker">
      <div className="flex h-full flex-col space-y-6">
        {/* Header */}
        <div className="flex flex-col justify-between gap-4 border-b border-border pb-6 md:flex-row md:items-end">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-accent-soft px-3 py-1 text-[10px] font-black uppercase tracking-widest text-accent">
              <Sparkles size={12} /> Application pipeline
            </div>
            <h1 className="text-4xl font-display font-black text-text">
              Application Tracker
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-text-muted">
              Move each role through your pipeline, log notes, and never miss a
              follow-up or interview.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/jobs"
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-bg-surface transition-transform hover:scale-105"
            >
              <Briefcase size={14} /> Find jobs
            </Link>
            <button
              onClick={fetchApplications}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-bg-surface px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-text-muted transition-colors hover:text-text disabled:opacity-50"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
              Refresh
            </button>
          </div>
        </div>

        {/* Summary */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {[
            { label: "Tracked", value: summary.total, icon: Briefcase },
            { label: "Active", value: summary.active, icon: Send },
            { label: "Interviews", value: summary.interviews, icon: CalendarClock },
            { label: "Offers", value: summary.offers, icon: Trophy },
            {
              label: "Response rate",
              value: `${summary.responseRate}%`,
              icon: CheckCircle2,
            },
          ].map((metric) => (
            <div
              key={metric.label}
              className="rounded-2xl border border-border bg-bg-surface p-4"
            >
              <div className="flex items-center justify-between">
                <p className="text-[9px] font-black uppercase tracking-widest text-text-muted">
                  {metric.label}
                </p>
                <metric.icon size={13} className="text-accent" />
              </div>
              <p className="mt-2 text-2xl font-display font-black text-text">
                {metric.value}
              </p>
            </div>
          ))}
        </div>

        {summary.dueFollowUps > 0 && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs font-semibold text-amber-300">
            <CalendarClock size={14} />
            {summary.dueFollowUps} follow-up
            {summary.dueFollowUps === 1 ? "" : "s"} due today or overdue.
          </div>
        )}

        {notice && (
          <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-300">
            <AlertCircle size={14} /> {notice}
          </div>
        )}

        {/* Board */}
        {loading && applications.length === 0 ? (
          <div className="flex flex-grow flex-col items-center justify-center gap-4 py-20 text-text-muted">
            <Loader2 size={36} className="animate-spin text-accent" />
            <p className="text-xs font-black uppercase tracking-widest">
              Loading pipeline…
            </p>
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-8 text-center">
            <AlertCircle className="mx-auto mb-3 text-red-400" size={28} />
            <p className="text-sm font-bold text-red-300">{error}</p>
            <button
              onClick={fetchApplications}
              className="mt-4 inline-flex items-center gap-2 rounded-xl border border-red-400/40 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-red-200 hover:bg-red-500/10"
            >
              <RefreshCw size={12} /> Try again
            </button>
          </div>
        ) : applications.length === 0 ? (
          <div className="flex flex-grow flex-col items-center justify-center rounded-2xl border border-dashed border-border py-20 text-center">
            <Briefcase size={32} className="mb-3 text-text-muted" />
            <p className="text-sm font-bold text-text">Your pipeline is empty.</p>
            <p className="mt-1 max-w-sm text-xs text-text-muted">
              Save or apply to a role on the Job Board and it will show up here.
            </p>
            <Link
              href="/jobs"
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-bg-surface"
            >
              Browse live jobs <ArrowRight size={12} />
            </Link>
          </div>
        ) : (
          <div className="grid flex-grow grid-cols-1 gap-4 overflow-x-auto pb-4 md:grid-cols-2 lg:grid-cols-5">
            {STAGES.map((stage) => {
              const stageApps = appsForStage(stage.id);
              return (
                <div
                  key={stage.id}
                  className={`flex h-[68vh] min-w-[240px] flex-col rounded-2xl border border-border/60 border-t-4 bg-bg-surface/40 p-4 ${stage.border}`}
                >
                  <div className="mb-4 flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-text">
                      <span className={`h-2 w-2 rounded-full ${stage.dot}`} />
                      {stage.label}
                    </h3>
                    <span
                      className={`rounded-md border border-border px-2 py-0.5 text-[10px] font-black ${stage.badge}`}
                    >
                      {stageApps.length}
                    </span>
                  </div>

                  <div className="flex-1 space-y-3 overflow-y-auto pr-1">
                    {stageApps.length === 0 ? (
                      <div className="flex h-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-border/40 p-4 text-center text-text-muted/30">
                        <Briefcase size={20} className="mb-2" />
                        <p className="text-[9px] font-black uppercase tracking-wider">
                          Empty stage
                        </p>
                      </div>
                    ) : (
                      stageApps.map((app) => {
                        const followUp = followUpState(app);
                        const flowIndex = FLOW.indexOf(app.status);
                        const cachedGap = gapByJob[app.job_id];
                        const matchScore = cachedGap
                          ? Math.round(
                              cachedGap.overall_match_percentage ??
                                cachedGap.overall_match ??
                                0,
                            )
                          : app.ai_match_score;
                        return (
                          <motion.div
                            key={app.id}
                            layoutId={String(app.id)}
                            onClick={() => openDetails(app)}
                            className="group relative cursor-pointer overflow-hidden rounded-xl border border-border bg-bg-surface p-4 transition-all hover:border-accent/40"
                            whileHover={{ y: -2 }}
                          >
                            {matchScore ? (
                              <span className="absolute right-2 top-2 rounded bg-accent-soft px-1.5 py-0.5 text-[8px] font-black uppercase tracking-tighter text-accent">
                                {Math.round(matchScore)}% match
                              </span>
                            ) : null}

                            <h4 className="max-w-[80%] text-xs font-black uppercase leading-tight tracking-wide text-text transition-colors group-hover:text-accent">
                              {app.job_title}
                            </h4>
                            <p className="mt-1 text-[10px] font-bold text-text-muted/80">
                              {app.company}
                            </p>

                            <div className="mt-2 flex items-center gap-1 text-[9px] font-bold uppercase text-text-muted/50">
                              <MapPin size={10} />
                              <span className="max-w-[140px] truncate">
                                {app.location}
                              </span>
                            </div>

                            {app.applied_at && (
                              <p className="mt-2 text-[9px] font-semibold text-text-muted/60">
                                Added {formatDate(app.applied_at)}
                              </p>
                            )}

                            {app.interview_scheduled && (
                              <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-amber-500/20 bg-amber-500/10 p-1.5 text-[9px] font-black uppercase tracking-wider text-amber-300">
                                <Calendar size={10} />
                                <span>{formatDateTime(app.interview_scheduled)}</span>
                              </div>
                            )}

                            {followUp && (
                              <div
                                className={`mt-2 flex items-center gap-1.5 rounded-lg border p-1.5 text-[9px] font-bold ${followUp.className}`}
                              >
                                <CalendarClock size={10} />
                                <span className="truncate">{followUp.label}</span>
                              </div>
                            )}

                            {app.notes && (
                              <p className="mt-2 flex items-center gap-1 text-[9px] text-text-muted/60">
                                <FileText size={10} /> Notes
                              </p>
                            )}

                            {!isClosed(app.status) && (
                              <div className="mt-3 flex items-center justify-between border-t border-border/40 pt-2 opacity-0 transition-opacity group-hover:opacity-100">
                                <button
                                  disabled={flowIndex <= 0}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    moveCard(app, "left");
                                  }}
                                  className="rounded-lg border border-border bg-bg-raised p-1.5 text-text-muted/60 hover:border-accent/40 hover:text-accent disabled:opacity-30"
                                  aria-label="Move to previous stage"
                                >
                                  <ArrowLeft size={10} />
                                </button>
                                <button
                                  disabled={
                                    flowIndex === -1 ||
                                    flowIndex >= FLOW.length - 1
                                  }
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    moveCard(app, "right");
                                  }}
                                  className="rounded-lg border border-border bg-bg-raised p-1.5 text-text-muted/60 hover:border-accent/40 hover:text-accent disabled:opacity-30"
                                  aria-label="Move to next stage"
                                >
                                  <ArrowRight size={10} />
                                </button>
                              </div>
                            )}
                          </motion.div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Details modal */}
        <AnimatePresence>
          {selectedApp && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                className="relative max-h-[92vh] w-full max-w-xl space-y-5 overflow-y-auto rounded-2xl border border-border bg-bg-surface p-6 shadow-2xl"
              >
                <button
                  onClick={() => setSelectedApp(null)}
                  className="absolute right-4 top-4 rounded-lg p-1.5 text-text-muted hover:bg-bg-raised hover:text-text"
                  aria-label="Close"
                >
                  <X size={16} />
                </button>

                <div className="pr-8">
                  <span
                    className={`inline-flex rounded-lg px-2.5 py-1 text-[8px] font-black uppercase tracking-widest ${
                      STAGES.find((stage) =>
                        stage.id === "closed"
                          ? isClosed(selectedApp.status)
                          : stage.id === selectedApp.status,
                      )?.badge || "bg-accent-soft text-accent"
                    }`}
                  >
                    {STATUS_LABEL[selectedApp.status] || selectedApp.status}
                  </span>
                  <h2 className="mt-3 text-2xl font-display font-black leading-tight text-text">
                    {selectedApp.job_title}
                  </h2>
                  <p className="mt-1 text-xs font-bold text-text-muted">
                    {selectedApp.company} · {selectedApp.location}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {selectedApp.job_url && (
                      <a
                        href={selectedApp.job_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-[9px] font-black uppercase tracking-widest text-text-muted hover:text-accent"
                      >
                        View job <ExternalLink size={10} />
                      </a>
                    )}
                    <Link
                      href="/interviews"
                      className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-[9px] font-black uppercase tracking-widest text-text-muted hover:text-accent"
                    >
                      Prep interview <ArrowRight size={10} />
                    </Link>
                  </div>
                </div>

                {notice && (
                  <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-300">
                    <AlertCircle size={14} /> {notice}
                  </div>
                )}

                {/* Skill gap for this role */}
                <div className="rounded-2xl border border-border bg-bg-raised p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-text-muted">
                      <Target size={12} className="text-accent" /> Skill gap
                    </p>
                    <div className="flex items-center gap-2">
                      {selectedGap && (
                        <button
                          onClick={() => loadSkillGap(selectedApp.job_id, selectedApp.id, true)}
                          disabled={selectedGapLoading}
                          className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[9px] font-black uppercase tracking-widest text-text-muted hover:text-accent disabled:opacity-50"
                        >
                          <RefreshCw
                            size={10}
                            className={
                              selectedGapLoading ? "animate-spin" : ""
                            }
                          />
                          Re-analyze
                        </button>
                      )}
                      <Link
                        href={`/skill-gap?job=${selectedApp.job_id}&application=${selectedApp.id}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[9px] font-black uppercase tracking-widest text-text-muted hover:text-accent"
                      >
                        Full report <ArrowUpRight size={10} />
                      </Link>
                    </div>
                  </div>

                  {selectedGap?.resume_snapshot_used && (
                    <p className="mt-2 text-[10px] font-semibold text-text-muted">
                      Based on the resume you submitted with this application.
                    </p>
                  )}

                  {selectedGapLoading && !selectedGap ? (
                    <div className="mt-4 flex items-center gap-2 text-xs text-text-muted">
                      <Loader2 size={13} className="animate-spin text-accent" />
                      Comparing your resume with this role…
                    </div>
                  ) : selectedGapError && !selectedGap ? (
                    <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5">
                      <p className="text-[11px] font-semibold text-red-300">
                        {selectedGapError}
                      </p>
                      <button
                        onClick={() => loadSkillGap(selectedApp.job_id, selectedApp.id, true)}
                        className="mt-2 inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-red-200 hover:text-red-100"
                      >
                        <RefreshCw size={10} /> Try again
                      </button>
                    </div>
                  ) : selectedGap ? (
                    <div className="mt-3 space-y-3">
                      <div>
                        <div className="flex items-end justify-between gap-3">
                          <p
                            className={`text-3xl font-display font-black ${tone.text}`}
                          >
                            {gapMatch}%
                          </p>
                          <p className="text-[9px] font-black uppercase tracking-widest text-text-muted">
                            {gapMatched.length} /{" "}
                            {gapMatched.length + gapMissing.length} covered
                          </p>
                        </div>
                        <div className="mt-2 h-2 overflow-hidden rounded-full bg-bg-surface">
                          <div
                            className={`h-full rounded-full transition-all duration-700 ${tone.bar}`}
                            style={{
                              width: `${Math.max(0, Math.min(gapMatch, 100))}%`,
                            }}
                          />
                        </div>
                      </div>

                      {gapMissing.length ? (
                        <div>
                          <p className="text-[9px] font-black uppercase tracking-widest text-text-muted">
                            Top gaps
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {gapMissing.slice(0, 8).map((skill, index) => (
                              <span
                                key={`${skill}-${index}`}
                                className="rounded-md border border-red-500/30 bg-red-500/10 px-2 py-1 text-[10px] font-semibold text-red-200"
                              >
                                {skill}
                              </span>
                            ))}
                            {gapMissing.length > 8 && (
                              <span className="rounded-md border border-border bg-bg-surface px-2 py-1 text-[10px] font-semibold text-text-muted">
                                +{gapMissing.length - 8} more
                              </span>
                            )}
                          </div>
                        </div>
                      ) : (
                        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                          <CheckCircle2 size={12} /> Every required skill is
                          covered.
                        </p>
                      )}

                      {gapPriority.length > 0 && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[9px] font-black uppercase tracking-widest text-text-muted">
                              Start here
                            </p>
                            {gapHours > 0 && (
                              <p className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-accent">
                                <Clock size={9} /> {gapHours}h · {gapWeeks}w
                              </p>
                            )}
                          </div>
                          {gapPriority.slice(0, 3).map((skill, index) => {
                            const resource =
                              gapResources[skill] || gapResources[skill.trim()];
                            return (
                              <div
                                key={`${skill}-${index}`}
                                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-bg-surface px-3 py-2"
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[9px] font-black text-bg-surface">
                                    {index + 1}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-bold text-text">
                                      {skill}
                                    </p>
                                    <p className="truncate text-[10px] text-text-muted">
                                      {resource?.platform || "Pick a course"}
                                      {resource?.hours
                                        ? ` · ${resource.hours}h`
                                        : ""}
                                    </p>
                                  </div>
                                </div>
                                {resource?.url && (
                                  <a
                                    href={resource.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border px-2 py-1 text-[9px] font-black uppercase tracking-widest text-text-muted hover:text-accent"
                                  >
                                    Learn <ArrowUpRight size={9} />
                                  </a>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <button
                      onClick={() => loadSkillGap(selectedApp.job_id, selectedApp.id, true)}
                      className="mt-3 inline-flex items-center gap-2 rounded-xl border border-border bg-bg-surface px-3 py-2 text-[10px] font-black uppercase tracking-widest text-text-muted hover:text-accent"
                    >
                      <Target size={11} /> Check my fit
                    </button>
                  )}
                </div>

                <div className="space-y-4">
                  <div className="space-y-2">
                    <label className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-text-muted">
                      <Briefcase size={12} /> Stage
                    </label>
                    <select
                      value={formStatus}
                      onChange={(event) => setFormStatus(event.target.value)}
                      className="w-full rounded-xl border border-border bg-bg px-4 py-2.5 text-sm text-text focus:border-accent focus:outline-none"
                    >
                      {STATUS_OPTIONS.map((option) => (
                        <option key={option} value={option}>
                          {STATUS_LABEL[option]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <label className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-text-muted">
                        <Calendar size={12} /> Interview
                      </label>
                      <input
                        type="datetime-local"
                        value={interviewDate}
                        onChange={(event) => setInterviewDate(event.target.value)}
                        className="w-full rounded-xl border border-border bg-bg px-3 py-2.5 text-xs text-text focus:border-accent focus:outline-none"
                      />
                      {interviewDate && (
                        <button
                          onClick={() => setInterviewDate("")}
                          className="text-[9px] font-bold uppercase tracking-widest text-text-muted hover:text-red-400"
                        >
                          Clear date
                        </button>
                      )}
                    </div>

                    <div className="space-y-2">
                      <label className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-text-muted">
                        <CalendarClock size={12} /> Follow-up
                      </label>
                      <input
                        type="datetime-local"
                        value={followUpDate}
                        onChange={(event) => setFollowUpDate(event.target.value)}
                        className="w-full rounded-xl border border-border bg-bg px-3 py-2.5 text-xs text-text focus:border-accent focus:outline-none"
                      />
                      {followUpDate && (
                        <button
                          onClick={() => setFollowUpDate("")}
                          className="text-[9px] font-bold uppercase tracking-widest text-text-muted hover:text-red-400"
                        >
                          Clear date
                        </button>
                      )}

                      {selectedApp.follow_up_reminder_status && (
                        <p
                          className={`text-[10px] font-semibold ${
                            selectedApp.follow_up_reminder_status === "failed"
                              ? "text-red-400"
                              : selectedApp.follow_up_reminder_status === "demo"
                                ? "text-amber-400"
                                : "text-emerald-400"
                          }`}
                        >
                          {selectedApp.follow_up_reminder_status === "sent" &&
                            `Reminder sent ${formatDateTime(
                              selectedApp.follow_up_reminder_sent_at,
                            )} to ${selectedApp.follow_up_reminder_recipient}`}
                          {selectedApp.follow_up_reminder_status === "demo" &&
                            `Demo mode: logged ${formatDateTime(
                              selectedApp.follow_up_reminder_sent_at,
                            )} for ${
                              selectedApp.follow_up_reminder_recipient
                            } (SMTP not configured)`}
                          {selectedApp.follow_up_reminder_status === "failed" &&
                            `Last attempt failed: ${
                              selectedApp.follow_up_reminder_error ||
                              "unknown error"
                            }`}
                          {selectedApp.follow_up_reminder_status ===
                            "sending" && "Sending reminder…"}
                        </p>
                      )}

                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          onClick={() => sendFollowUp("user")}
                          disabled={followUpSending !== null}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-[9px] font-black uppercase tracking-widest text-text-muted hover:text-accent disabled:opacity-50"
                        >
                          {followUpSending === "user" ? (
                            <Loader2 size={11} className="animate-spin" />
                          ) : (
                            <Mail size={11} />
                          )}
                          Remind me
                        </button>
                        <button
                          onClick={() => sendFollowUp("hr")}
                          disabled={followUpSending !== null}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-[9px] font-black uppercase tracking-widest text-text-muted hover:text-accent disabled:opacity-50"
                        >
                          {followUpSending === "hr" ? (
                            <Loader2 size={11} className="animate-spin" />
                          ) : (
                            <Send size={11} />
                          )}
                          Email HR
                        </button>
                      </div>
                      {followUpNote && (
                        <p
                          className={`text-[10px] font-semibold ${
                            followUpNote.kind === "ok"
                              ? "text-emerald-400"
                              : "text-red-400"
                          }`}
                        >
                          {followUpNote.text}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-text-muted">
                      <FileText size={12} /> Notes
                    </label>
                    <textarea
                      rows={4}
                      value={appNotes}
                      onChange={(event) => setAppNotes(event.target.value)}
                      placeholder="Contacts, salary details, interview feedback…"
                      className="w-full resize-none rounded-xl border border-border bg-bg px-4 py-3 text-xs text-text placeholder:text-text-muted/40 focus:border-accent focus:outline-none"
                    />
                  </div>

                  {timelineFor(selectedApp).length > 0 && (
                    <div className="space-y-2 rounded-xl border border-border bg-bg-raised p-4">
                      <p className="text-[10px] font-black uppercase tracking-widest text-text-muted">
                        Timeline
                      </p>
                      <div className="space-y-3">
                        {timelineFor(selectedApp)
                          .slice()
                          .reverse()
                          .map((entry, index) => (
                            <div
                              key={`${entry.status}-${entry.at}-${index}`}
                              className="flex items-start gap-3"
                            >
                              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-accent" />
                              <div>
                                <p className="text-xs font-bold text-text">
                                  {STATUS_LABEL[entry.status] || entry.status}
                                </p>
                                <p className="text-[10px] text-text-muted">
                                  {formatDateTime(entry.at)}
                                </p>
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-col items-center justify-between gap-3 border-t border-border pt-4 sm:flex-row">
                  <button
                    onClick={withdraw}
                    disabled={saving || isClosed(selectedApp.status)}
                    className="flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-red-400/70 hover:text-red-400 disabled:opacity-30"
                  >
                    <Trash2 size={12} /> Remove entry
                  </button>

                  <div className="flex w-full gap-3 sm:w-auto">
                    <button
                      onClick={() => setSelectedApp(null)}
                      className="flex-1 rounded-xl border border-border px-5 py-2.5 text-[10px] font-black uppercase tracking-widest text-text-muted hover:bg-bg-raised hover:text-text sm:flex-none"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={saveDetails}
                      disabled={saving}
                      className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-[10px] font-black uppercase tracking-widest text-bg-surface transition-transform hover:scale-105 disabled:opacity-50 sm:flex-none"
                    >
                      {saving && <Loader2 size={12} className="animate-spin" />}
                      Save changes
                    </button>
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    </DashboardLayout>
  );
}
