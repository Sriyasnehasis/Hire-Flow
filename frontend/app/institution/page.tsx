"use client";

import { useCallback, useEffect, useState } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { apiFetch } from "@/lib/api";
import { Building2, Users, GraduationCap, FileText, ShieldCheck, Plus } from "lucide-react";
import { toast } from "react-hot-toast";

interface Org {
  id: string;
  name: string;
  slug: string;
  logo_url?: string | null;
  primary_color?: string | null;
  role: string;
}

export default function InstitutionPage() {
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [selected, setSelected] = useState<Org | null>(null);
  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState<any>(null);
  const [cohorts, setCohorts] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [newOrg, setNewOrg] = useState({ name: "", slug: "" });
  const [newMember, setNewMember] = useState({ email: "", role: "student" });
  const [newCohort, setNewCohort] = useState("");
  const [newTemplate, setNewTemplate] = useState({ name: "", template_id: "professional" });

  const loadOrgs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch("/orgs");
      if (res.ok) {
        const list = await res.json();
        setOrgs(list);
        setSelected((prev) => prev || list[0] || null);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadOrgs(); }, [loadOrgs]);

  const loadOrgData = useCallback(async () => {
    if (!selected) return;
    const [a, c, m, t] = await Promise.allSettled([
      apiFetch(`/orgs/${selected.id}/analytics`),
      apiFetch(`/orgs/${selected.id}/cohorts`),
      apiFetch(`/orgs/${selected.id}/members`),
      apiFetch(`/orgs/${selected.id}/templates`),
    ]);
    if (a.status === "fulfilled" && a.value.ok) setAnalytics(await a.value.json());
    if (c.status === "fulfilled" && c.value.ok) setCohorts(await c.value.json());
    if (m.status === "fulfilled" && m.value.ok) setMembers(await m.value.json());
    if (t.status === "fulfilled" && t.value.ok) setTemplates(await t.value.json());
  }, [selected]);

  useEffect(() => { loadOrgData(); }, [loadOrgData]);

  const post = async (path: string, body: any, label: string, refresh = true) => {
    try {
      const res = await apiFetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || label);
      }
      toast.success(`${label} saved`);
      if (refresh) { await loadOrgData(); await loadOrgs(); }
    } catch (err: any) {
      toast.error(err.message || `${label} failed`);
    }
  };

  const canManage = selected && ["admin", "faculty"].includes(selected.role);

  if (loading) {
    return (
      <DashboardLayout title="Institution">
        <div className="py-24 flex justify-center"><div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin" /></div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout title="Institution">
      <div className="space-y-8 pb-16">
        <div>
          <h1 className="text-4xl font-display font-black text-text">Institution Console</h1>
          <p className="text-sm text-text-muted mt-2">
            Manage cohorts, verify student credentials and track placement readiness.
          </p>
        </div>

        {orgs.length === 0 ? (
          <div className="glass-card bg-bg-surface border-border p-8 max-w-lg space-y-5">
            <h2 className="text-lg font-black text-text">Create your institution workspace</h2>
            <input
              value={newOrg.name}
              onChange={(e) => setNewOrg({ ...newOrg, name: e.target.value })}
              placeholder="Institution name"
              className="input-premium w-full bg-bg-raised"
            />
            <input
              value={newOrg.slug}
              onChange={(e) => setNewOrg({ ...newOrg, slug: e.target.value.toLowerCase().replace(/\s+/g, "-") })}
              placeholder="short-name"
              className="input-premium w-full bg-bg-raised"
            />
            <button
              onClick={() => post("/orgs", newOrg, "Institution")}
              disabled={!newOrg.name || !newOrg.slug}
              className="px-6 py-3 bg-accent text-bg-surface rounded-xl font-bold text-sm disabled:opacity-50"
            >
              Create workspace
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-3 items-center">
              {orgs.map((org) => (
                <button
                  key={org.id}
                  onClick={() => setSelected(org)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all ${
                    selected?.id === org.id
                      ? "bg-accent-soft border-accent text-accent"
                      : "bg-bg-surface border-border text-text-muted hover:text-text"
                  }`}
                >
                  <Building2 size={13} className="inline mr-2" />{org.name}
                  <span className="ml-2 opacity-60 uppercase text-[9px]">{org.role}</span>
                </button>
              ))}
            </div>

            {analytics && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  ["Students", analytics.students, Users],
                  ["Resumes built", analytics.resumes_built, FileText],
                  ["Avg JD Match", `${analytics.average_match_score}%`, GraduationCap],
                  ["Verified", analytics.verified_credentials, ShieldCheck],
                  ["Mock interviews", analytics.mock_interviews, Users],
                  ["Applications", analytics.applications, FileText],
                  ["Cohorts", analytics.cohorts, GraduationCap],
                  ["Total members", analytics.total_members, Users],
                ].map(([label, value, Icon]: any) => (
                  <div key={label} className="glass-card bg-bg-surface border-border p-5 space-y-2">
                    <Icon size={16} className="text-accent" />
                    <p className="text-2xl font-black text-text">{value}</p>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted">{label}</p>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="glass-card bg-bg-surface border-border p-6 space-y-4">
                <h2 className="text-xs font-black uppercase tracking-widest text-accent">Cohorts</h2>
                {canManage && (
                  <div className="flex gap-2">
                    <input
                      value={newCohort}
                      onChange={(e) => setNewCohort(e.target.value)}
                      placeholder="e.g. B.Tech 2027"
                      className="input-premium flex-1 bg-bg-raised text-xs"
                    />
                    <button
                      onClick={() => { post(`/orgs/${selected!.id}/cohorts`, { name: newCohort }, "Cohort"); setNewCohort(""); }}
                      className="px-3 bg-accent text-bg-surface rounded-lg"
                    ><Plus size={14} /></button>
                  </div>
                )}
                <div className="space-y-2">
                  {cohorts.map((c) => (
                    <div key={c.id} className="flex justify-between p-3 bg-bg-raised rounded-lg text-xs text-text">
                      <span className="font-bold">{c.name}</span>
                      <span className="text-text-muted">{c.graduation_year || "—"}</span>
                    </div>
                  ))}
                  {cohorts.length === 0 && <p className="text-xs text-text-muted">No cohorts yet.</p>}
                </div>
              </div>

              <div className="glass-card bg-bg-surface border-border p-6 space-y-4">
                <h2 className="text-xs font-black uppercase tracking-widest text-accent">Members</h2>
                {canManage && (
                  <div className="flex gap-2">
                    <input
                      value={newMember.email}
                      onChange={(e) => setNewMember({ ...newMember, email: e.target.value })}
                      placeholder="student@college.edu"
                      className="input-premium flex-1 bg-bg-raised text-xs"
                    />
                    <select
                      value={newMember.role}
                      onChange={(e) => setNewMember({ ...newMember, role: e.target.value })}
                      className="bg-bg-raised border border-border rounded-lg text-xs px-2 text-text"
                    >
                      <option value="student">Student</option>
                      <option value="faculty">Faculty</option>
                      <option value="admin">Admin</option>
                    </select>
                    <button
                      onClick={() => { post(`/orgs/${selected!.id}/members`, newMember, "Member"); setNewMember({ email: "", role: "student" }); }}
                      className="px-3 bg-accent text-bg-surface rounded-lg"
                    ><Plus size={14} /></button>
                  </div>
                )}
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {members.map((m) => (
                    <div key={m.id} className="flex justify-between p-3 bg-bg-raised rounded-lg text-xs">
                      <span className="font-bold text-text">{m.email}</span>
                      <span className="text-accent uppercase text-[9px] font-black">{m.role}</span>
                    </div>
                  ))}
                  {members.length === 0 && <p className="text-xs text-text-muted">No members yet.</p>}
                </div>
              </div>

              <div className="glass-card bg-bg-surface border-border p-6 space-y-4 lg:col-span-2">
                <h2 className="text-xs font-black uppercase tracking-widest text-accent">Branded Resume Templates</h2>
                {canManage && (
                  <div className="flex flex-wrap gap-2">
                    <input
                      value={newTemplate.name}
                      onChange={(e) => setNewTemplate({ ...newTemplate, name: e.target.value })}
                      placeholder="Template name"
                      className="input-premium bg-bg-raised text-xs"
                    />
                    <select
                      value={newTemplate.template_id}
                      onChange={(e) => setNewTemplate({ ...newTemplate, template_id: e.target.value })}
                      className="bg-bg-raised border border-border rounded-lg text-xs px-2 text-text"
                    >
                      {["professional", "modern", "creative", "minimal", "executive"].map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                    <button
                      onClick={() => { post(`/orgs/${selected!.id}/templates`, newTemplate, "Template"); setNewTemplate({ name: "", template_id: "professional" }); }}
                      className="px-4 bg-accent text-bg-surface rounded-lg text-xs font-bold"
                    >Add template</button>
                  </div>
                )}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {templates.map((t) => (
                    <div key={t.id} className="p-4 border border-border rounded-xl text-xs text-text">
                      <p className="font-black">{t.name}</p>
                      <p className="text-text-muted mt-1 capitalize">{t.template_id}</p>
                    </div>
                  ))}
                  {templates.length === 0 && <p className="text-xs text-text-muted">No branded templates yet.</p>}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
