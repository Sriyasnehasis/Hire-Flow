"use client";

/**
 * Resume Studio — clean, light, split-screen builder.
 * Left: structured editor. Right: live A4 preview.
 * Bottom: explainable score panel + JD tailoring.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import { apiFetch } from "@/lib/api";
import TemplateRenderer, { TEMPLATE_META } from "@/components/Resume/TemplateRenderer";
import {
  Sparkles,
  Download,
  Plus,
  Trash2,
  Wand2,
  Check,
  Upload,
  Bot,
  FileText,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { toast } from "react-hot-toast";

type Section = "basics" | "summary" | "experience" | "education" | "skills" | "projects" | "certifications" | "extracurricular";

const SECTIONS: { id: Section; label: string }[] = [
  { id: "basics", label: "Basics" },
  { id: "summary", label: "Summary" },
  { id: "experience", label: "Experience" },
  { id: "education", label: "Education" },
  { id: "skills", label: "Skills" },
  { id: "projects", label: "Projects" },
  { id: "certifications", label: "Certifications" },
  { id: "extracurricular", label: "Extra-curricular" },
];

const emptyContact = () => ({
  email: "",
  phone: "",
  location: "",
  linkedin: "",
  github: "",
  website: "",
});

const emptyDraft = () => ({
  title: "",
  target_role: "",
  contact: emptyContact(),
  summary: "",
  template: "professional",
  skills: [] as string[],
  experience: [] as any[],
  education: [] as any[],
  projects: [] as any[],
  certifications: [] as any[],
  extracurricular: [] as any[],
});

export default function ResumeStudio() {
  const [resumes, setResumes] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState<any>(emptyDraft());
  const [candidateName, setCandidateName] = useState("");
  const [section, setSection] = useState<Section>("summary");
  const [scores, setScores] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [rewriting, setRewriting] = useState<string | null>(null);
  const [jd, setJd] = useState("");
  const [tailoring, setTailoring] = useState(false);
  const [tailorResult, setTailorResult] = useState<any>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [aiRole, setAiRole] = useState("");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [entry, setEntry] = useState<"choose" | "studio" | "fresh" | "freshLinkedin" | "freshGithub">("choose");

  // Entry-path state
  const [pasteText, setPasteText] = useState("");
  const [entryJd, setEntryJd] = useState("");
  const [linkedinText, setLinkedinText] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const [combineWithId, setCombineWithId] = useState<number | null>(null);
  const [manual, setManual] = useState({
    name: "",
    role: "",
    email: "",
    phone: "",
    location: "",
    linkedin: "",
    github: "",
    website: "",
    summary: "",
    skills: "",
    experience: [] as any[],
    education: [] as any[],
    projects: [] as any[],
    certifications: [] as any[],
  });
  const [busy, setBusy] = useState(false);

  const previewRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null); // the actual A4 page used for pixel-perfect PDF
  const [scale, setScale] = useState(0.6);

  const loadList = useCallback(async (preferredId?: number) => {
    try {
      const res = await apiFetch("/resumes");
      if (!res.ok) return;
      const list = await res.json();
      const items = Array.isArray(list) ? list : list?.resumes || [];
      setResumes(items);
      const id = preferredId ?? items[0]?.id ?? null;
      setSelectedId(id);
      if (!id) setDraft(emptyDraft());
    } catch (e) {
      console.error(e);
    }
  }, []);

  const loadResume = useCallback(async (id: number) => {
    setLoading(true);
    try {
      const [detailRes, scoreRes] = await Promise.all([
        apiFetch(`/resumes/${id}`),
        apiFetch(`/resumes/${id}/scores`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        }),
      ]);
      if (detailRes.ok) {
        const d = await detailRes.json();
        setDraft({
          title: d.title || "Professional Resume",
          target_role: d.target_role || "",
          contact: { ...emptyContact(), ...(d.contact || {}) },
          summary: d.summary || "",
          template: d.template || "professional",
          skills: d.parsed_data?.skills || [],
          experience: d.parsed_data?.experience || [],
          education: d.parsed_data?.education || [],
          projects: d.parsed_data?.projects || [],
          certifications: d.parsed_data?.certifications || [],
          extracurricular: d.parsed_data?.extracurricular || [],
        });
        setCandidateName(d.candidate_name || "");
      }
      if (scoreRes.ok) setScores(await scoreRes.json());
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadList(); }, [loadList]);
  useEffect(() => { if (selectedId) loadResume(selectedId); }, [selectedId, loadResume]);

  // Deep-link support from the Job Board: /resume?jd=…
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const jdParam = params.get("jd");
    if (jdParam) {
      setJd(jdParam);
      setEntryJd(jdParam);
    }
  }, []);

  useEffect(() => {
    const el = previewRef.current;
    if (!el) return;
    const update = () => setScale(Math.min(1, Math.max(0.35, (el.clientWidth - 24) / 794)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading]);

  const patch = (key: string, value: any) => setDraft((p: any) => ({ ...p, [key]: value }));

  const save = async () => {
    if (!selectedId) return;
    setSaving(true);
    try {
      const res = await apiFetch(`/resumes/${selectedId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: draft.title,
          candidate_name: candidateName,
          target_role: draft.target_role,
          contact: draft.contact,
          summary: draft.summary,
          template: draft.template,
          skills: draft.skills,
          experience: draft.experience,
          education: draft.education,
          projects: draft.projects,
          certifications: draft.certifications,
          extracurricular: draft.extracurricular,
        }),
      });
      if (!res.ok) throw new Error("Save failed");
      toast.success("Resume saved");
      const scoreRes = await apiFetch(`/resumes/${selectedId}/scores`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (scoreRes.ok) setScores(await scoreRes.json());
      loadList(selectedId);
    } catch (e: any) {
      toast.error(e.message || "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const rewrite = async () => {
    if (!selectedId) return;
    setRewriting(section);
    try {
      const res = await apiFetch(`/resumes/${selectedId}/section/ai-rewrite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section, role: aiRole || draft.title || "Professional" }),
      });
      if (!res.ok) throw new Error("Rewrite failed");
      const data = await res.json();
      patch(section, data.data);
      toast.success(`${section} improved by AI`);
    } catch (e: any) {
      toast.error(e.message || "Rewrite failed");
    } finally {
      setRewriting(null);
    }
  };

  const exportFile = async (format: "pdf" | "docx") => {
    if (!selectedId) return;
    const baseName = (displayName || "resume")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/\s+/g, "_");

    if (format === "pdf") {
      // Capture the exact preview DOM so the PDF is pixel-identical to what
      // the user sees. The backend ReportLab layout was only an approximation.
      const node = pageRef.current;
      if (!node) { toast.error("Preview is not ready yet"); return; }
      const t = toast.loading("Rendering PDF from preview…");
      const style = node.style;
      const previous = {
        transform: style.transform,
        left: style.left,
        marginLeft: style.marginLeft,
        position: style.position,
      };
      try {
        // Remove the on-screen scale transform before capturing.
        style.transform = "none";
        style.left = "0";
        style.marginLeft = "0";
        style.position = "static";
        const canvas = await html2canvas(node, {
          scale: 2,
          backgroundColor: "#ffffff",
          useCORS: true,
          logging: false,
          windowWidth: 794,
        });
        const image = canvas.toDataURL("image/jpeg", 0.95);
        const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
        const pageW = pdf.internal.pageSize.getWidth();
        const pageH = pdf.internal.pageSize.getHeight();
        const imgH = (canvas.height * pageW) / canvas.width;
        let remaining = imgH;
        let offset = 0;
        pdf.addImage(image, "JPEG", 0, offset, pageW, imgH);
        remaining -= pageH;
        while (remaining > 0) {
          offset -= pageH;
          pdf.addPage();
          pdf.addImage(image, "JPEG", 0, offset, pageW, imgH);
          remaining -= pageH;
        }
        pdf.save(`${baseName}_Resume.pdf`);
        toast.success("PDF downloaded — matches the preview", { id: t });
      } catch (e: any) {
        toast.error(e.message || "Could not render PDF", { id: t });
      } finally {
        style.transform = previous.transform;
        style.left = previous.left;
        style.marginLeft = previous.marginLeft;
        style.position = previous.position;
      }
      return;
    }

    // DOCX stays server-side (structure-based, editable in Word).
    try {
      const res = await apiFetch(`/resumes/${selectedId}/export/docx`, { timeoutMs: 60000 });
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${baseName}_Resume.docx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("DOCX downloaded");
    } catch (e: any) {
      toast.error(e.message || "Export failed");
    }
  };

  const tailor = async () => {
    if (!selectedId || !jd.trim()) return;
    setTailoring(true);
    try {
      const res = await apiFetch(`/resumes/${selectedId}/tailor`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ job_description: jd }),
      });
      if (!res.ok) throw new Error("Tailoring failed");
      setTailorResult(await res.json());
    } catch (e: any) {
      toast.error(e.message || "Tailoring failed");
    } finally {
      setTailoring(false);
    }
  };

  const createResume = async (mode: "upload" | "ai") => {
    try {
      const token = localStorage.getItem("token");
      let endpoint = "";
      let body: FormData | string;
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (mode === "upload") {
        if (!uploadFile) { toast.error("Choose a PDF or DOCX first"); return; }
        endpoint = "/resumes/upload";
        const fd = new FormData();
        fd.append("file", uploadFile);
        body = fd;
      } else {
        if (!aiRole.trim()) { toast.error("Enter a target role"); return; }
        endpoint = "/resumes/synthesize-ai";
        headers["Content-Type"] = "application/json";
        body = JSON.stringify({ target_job: aiRole, template: draft.template, enrich_github: false });
      }
      const res = await apiFetch(endpoint, { method: "POST", headers, body });
      if (!res.ok) throw new Error("Could not create resume");
      const data = await res.json();
      toast.success("Resume created");
      setShowCreate(false);
      await loadList(data.resume_id || data.id);
    } catch (e: any) {
      toast.error(e.message || "Could not create resume");
    }
  };

  /** Create from pasted resume text, optionally tailoring to a JD. */
  const createFromText = async () => {
    if (pasteText.trim().length < 20) { toast.error("Paste at least a few lines of your resume"); return; }
    setBusy(true);
    try {
      const res = await apiFetch("/resumes/parse-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: pasteText,
          title: manual.name ? `${manual.name}'s Resume` : "My Resume",
          candidate_name: manual.name || undefined,
          target_role: manual.role || aiRole || undefined,
          template: draft.template,
          job_description: entryJd || undefined,
        }),
      });
      if (!res.ok) throw new Error("Could not parse resume text");
      const data = await res.json();
      toast.success("Resume parsed — review every section");
      setEntry("studio");
      await loadList(data.resume_id);
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  /** Fresher path: build a fully structured resume from the intake form. */
  const createManual = async () => {
    if (!manual.name.trim()) { toast.error("Add your full name first"); return; }
    setBusy(true);
    try {
      const experience = (manual.experience || [])
        .filter((e) => (e.position || "").trim() || (e.company || "").trim())
        .map((e) => ({
          position: e.position || "",
          company: e.company || "",
          start_date: e.start_date || "",
          end_date: e.is_current ? "Present" : e.end_date || "",
          is_current: Boolean(e.is_current),
          description: e.description || "",
        }));
      const education = (manual.education || [])
        .filter((e) => (e.degree || "").trim() || (e.school || "").trim())
        .map((e) => ({
          degree: e.degree || "",
          school: e.school || "",
          field_of_study: e.field_of_study || "",
          start_date: e.start_date || "",
          end_date: e.end_date || "",
          grade: e.grade || "",
          description: e.description || "",
        }));
      const projects = (manual.projects || [])
        .filter((p) => (p.title || "").trim())
        .map((p) => ({
          title: p.title || "",
          description: p.description || "",
          technologies: (p.technologies || "")
            .split(",")
            .map((t: string) => t.trim())
            .filter(Boolean),
          link: p.link || "",
        }));
      const certifications = (manual.certifications || [])
        .filter((c) => (c.name || "").trim())
        .map((c) => ({
          name: c.name || "",
          issuer: c.issuer || "",
          issue_date: c.issue_date || "",
          credential_url: c.credential_url || "",
        }));

      const res = await apiFetch("/resumes/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          template: draft.template || "professional",
          title: `${manual.name.trim()}'s Resume`,
          candidate_name: manual.name.trim(),
          target_role: manual.role.trim(),
          contact: {
            email: manual.email.trim(),
            phone: manual.phone.trim(),
            location: manual.location.trim(),
            linkedin: manual.linkedin.trim(),
            github: manual.github.trim(),
            website: manual.website.trim(),
          },
          summary: manual.summary.trim(),
          skills: manual.skills.split(",").map((s) => s.trim()).filter(Boolean),
          experience,
          education,
          projects,
          certifications,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Could not create resume");
      toast.success("Your resume is ready — review and polish each section");
      if (entryJd.trim()) setJd(entryJd);
      setEntry("studio");
      await loadList(data.resume_id);
    } catch (e: any) { toast.error(e.message || "Could not create resume"); } finally { setBusy(false); }
  };

  /** Import a LinkedIn profile from pasted text. */
  const createLinkedIn = async () => {
    if (linkedinText.trim().length < 20) { toast.error("Paste your LinkedIn profile text"); return; }
    setBusy(true);
    try {
      const res = await apiFetch("/resumes/parse-linkedin-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile_text: linkedinText, title: "LinkedIn Profile", template: draft.template }),
      });
      if (!res.ok) throw new Error("LinkedIn import failed");
      const data = await res.json();
      toast.success("LinkedIn profile imported");
      setEntry("studio");
      await loadList(data.resume_id);
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  /** Import a real public GitHub profile by URL. */
  const importGithubUrl = async () => {
    if (!/github\.com\//i.test(githubUrl)) { toast.error("Enter a GitHub profile URL"); return; }
    setBusy(true);
    try {
      const res = await apiFetch("/resumes/import-github", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: githubUrl,
          template: draft.template,
          target_job: aiRole || undefined,
          combine_with_resume_id: combineWithId || undefined,
          job_description: entryJd || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "GitHub import failed");
      toast.success("Resume shaped from your real GitHub data");
      const missing = data.sections_needing_manual_input || [];
      if (missing.length) {
        toast(`Please add manually: ${missing.join(", ")}`, { duration: 7000 });
      }
      setEntry("studio");
      await loadList(data.resume_id);
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  /** Import a real public LinkedIn profile by URL. */
  const importLinkedinUrl = async () => {
    if (!/linkedin\.com\/in\//i.test(linkedinUrl)) { toast.error("Enter a LinkedIn profile URL"); return; }
    setBusy(true);
    try {
      const res = await apiFetch("/resumes/import-linkedin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: linkedinUrl, template: draft.template, target_job: aiRole || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "LinkedIn import failed");
      toast.success("LinkedIn profile imported");
      if (data.note) toast(data.note, { duration: 6000 });
      setEntry("studio");
      await loadList(data.resume_id);
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  /** Generate a resume using AI + connected GitHub profile data. */
  const createWithGithub = async () => {
    if (!aiRole.trim()) { toast.error("Enter a target role"); return; }
    setBusy(true);
    try {
      const res = await apiFetch("/resumes/synthesize-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_job: aiRole, template: draft.template, enrich_github: true }),
      });
      if (!res.ok) throw new Error("Generation failed");
      const data = await res.json();
      toast.success("Resume generated from your profile");
      setEntry("studio");
      await loadList(data.resume_id);
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  /** Enter the editor with an already selected/parsed resume. */
  const enterStudio = async (id?: number) => {
    if (id) setSelectedId(id);
    setEntry("studio");
    setShowCreate(false);
  };

  const overall = scores?.scores?.overall ?? 0;
  const displayName = (candidateName || draft.title || "")
    .replace(/_Resume/gi, "")
    .replace(/AI_Synthesized_/gi, "")
    .replace(/LinkedIn Profile/gi, "")
    .replace(/\bResume\b/gi, "")
    .replace(/[_-]+/g, " ")
    .trim();

  /* ── Field renderers ─────────────────────────────────────────────── */
  const listEditor = (key: "experience" | "education" | "projects" | "certifications" | "extracurricular", fields: { k: string; label: string; placeholder?: string }[]) => (
    <div className="space-y-4">
      {(draft[key] || []).map((item: any, i: number) => (
        <div key={i} className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/60">
          <div className="flex justify-between items-center">
            <span className="text-xs font-semibold text-slate-500">Entry {i + 1}</span>
            <button
              onClick={() => patch(key, draft[key].filter((_: any, n: number) => n !== i))}
              className="text-slate-400 hover:text-red-500"
            >
              <Trash2 size={15} />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {fields.map((f) => (
              <input
                key={f.k}
                value={item[f.k] ?? ""}
                placeholder={f.placeholder || f.label}
                onChange={(e) => {
                  const next = [...draft[key]];
                  next[i] = { ...next[i], [f.k]: e.target.value };
                  patch(key, next);
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 bg-white focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
              />
            ))}
          </div>
        </div>
      ))}
      <button
        onClick={() => patch(key, [...(draft[key] || []), {}])}
        className="w-full rounded-xl border border-dashed border-slate-300 py-3 text-sm font-medium text-slate-500 hover:border-orange-400 hover:text-orange-600 flex items-center justify-center gap-2"
      >
        <Plus size={16} /> Add {key}
      </button>
    </div>
  );

  /* ── Entry screen: two clear paths ─────────────────────────────────── */
  if (entry === "choose") {
    return (
      <div className="workspace-themed min-h-screen w-full bg-slate-50 text-slate-800">
        <div className="px-8 py-8 bg-white border-b border-slate-200">
          <p className="text-[11px] font-bold uppercase tracking-widest text-orange-600">Resume Builder</p>
          <h1 className="text-3xl font-bold text-slate-900 mt-1">Let&apos;s build your resume</h1>
          <p className="text-slate-500 mt-2"> Choose the path that fits you. You can switch to manual input or import your profiles at any time.</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 p-8">
          {/* PATH 1 — already have a resume */}
          <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm flex flex-col">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-11 h-11 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center"><Upload size={22} /></div>
              <div>
                <h2 className="text-xl font-bold text-slate-900">I already have a resume</h2>
                <p className="text-sm text-slate-500">Bring it in — we&apos;ll structure it and tailor it to any job.</p>
              </div>
            </div>

            <div className="mt-6 space-y-5 flex-1">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-2">1. Add your resume</label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="cursor-pointer rounded-xl border border-slate-300 px-4 py-3 text-center text-sm font-medium text-slate-600 hover:border-orange-400 hover:text-orange-600 transition">
                    <Upload size={16} className="mx-auto mb-1" /> Upload PDF / DOCX
                    <input type="file" accept=".pdf,.doc,.docx" className="hidden" onChange={async (e) => {
                      const f = e.target.files?.[0]; if (!f) return;
                      setBusy(true);
                      try {
                        const token = localStorage.getItem("token");
                        const fd = new FormData(); fd.append("file", f);
                        const res = await apiFetch("/resumes/upload", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd });
                        if (!res.ok) throw new Error("Upload failed");
                        const data = await res.json();
                        toast.success("Resume parsed — review every section");
                        setEntry("studio"); await loadList(data.resume_id);
                      } catch (err: any) { toast.error(err.message); } finally { setBusy(false); }
                    }} />
                  </label>
                  <button onClick={() => document.getElementById("paste-resume")?.focus()} className="rounded-xl border border-slate-300 px-4 py-3 text-center text-sm font-medium text-slate-600 hover:border-orange-400 hover:text-orange-600 transition">
                    <FileText size={16} className="mx-auto mb-1" /> Paste text / manual
                  </button>
                </div>
                <textarea id="paste-resume" value={pasteText} onChange={(e) => setPasteText(e.target.value)} rows={4} placeholder="Or paste your existing resume text here…" className="mt-3 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100" />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-2">2. Job description <span className="font-normal text-slate-400">(optional but recommended)</span></label>
                <textarea value={entryJd} onChange={(e) => setEntryJd(e.target.value)} rows={3} placeholder="Paste the job description you are targeting…" className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100" />
              </div>
            </div>

            <div className="mt-6 flex flex-wrap gap-3">
              <button onClick={createFromText} disabled={busy || pasteText.trim().length < 20} className="rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 flex items-center gap-2">
                <Sparkles size={16} /> Modify with AI
              </button>
              {resumes.length > 0 && (
                <button onClick={() => enterStudio(resumes[0].id)} className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 hover:border-orange-400 hover:text-orange-600">
                  Open my last resume →
                </button>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-3">No document? Import from a <button onClick={() => setEntry("freshLinkedin")} className="text-orange-600 underline">LinkedIn URL</button> or <button onClick={() => setEntry("freshGithub")} className="text-orange-600 underline">GitHub URL</button> instead.</p>
          </div>

          {/* PATH 2 — fresh start */}
          <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm flex flex-col">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><FileText size={22} /></div>
              <div>
                <h2 className="text-xl font-bold text-slate-900">I&apos;m starting fresh</h2>
                <p className="text-sm text-slate-500">No resume yet? No problem — tell us about yourself.</p>
              </div>
            </div>

            <div className="mt-5 flex-1 min-h-0">
              <div className="max-h-[62vh] min-h-[380px] overflow-y-auto pr-1 space-y-5">
                <section>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">Contact details</h3>
                    <span className="text-xs text-slate-400">Only your name is required</span>
                  </div>
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label="Full name *" value={manual.name} onChange={(v) => setManual({ ...manual, name: v })} placeholder="Your full name" />
                    <Field label="Target role" value={manual.role} onChange={(v) => setManual({ ...manual, role: v })} placeholder="e.g. Software Engineer" />
                    <Field label="Email" value={manual.email} onChange={(v) => setManual({ ...manual, email: v })} placeholder="you@email.com" />
                    <Field label="Phone" value={manual.phone} onChange={(v) => setManual({ ...manual, phone: v })} placeholder="+91 98765 43210" />
                    <Field label="Location" value={manual.location} onChange={(v) => setManual({ ...manual, location: v })} placeholder="City, Country" />
                    <Field label="LinkedIn" value={manual.linkedin} onChange={(v) => setManual({ ...manual, linkedin: v })} placeholder="linkedin.com/in/you" />
                    <Field label="GitHub" value={manual.github} onChange={(v) => setManual({ ...manual, github: v })} placeholder="github.com/you" />
                    <Field label="Portfolio / website" value={manual.website} onChange={(v) => setManual({ ...manual, website: v })} placeholder="yoursite.com" />
                  </div>
                </section>

                <section className="space-y-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Professional summary</h3>
                    <p className="mt-0.5 text-xs text-slate-500">2–3 sentences on who you are, your strongest skills and what you want next.</p>
                    <textarea
                      value={manual.summary}
                      onChange={(e) => setManual({ ...manual, summary: e.target.value })}
                      rows={3}
                      placeholder="Final-year Computer Science student with hands-on React and Python projects, seeking a software engineering internship."
                      className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
                    />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Skills</h3>
                    <p className="mt-0.5 text-xs text-slate-500">Comma separated — languages, frameworks, tools and strengths.</p>
                    <input
                      value={manual.skills}
                      onChange={(e) => setManual({ ...manual, skills: e.target.value })}
                      placeholder="Python, React, SQL, Git, Communication"
                      className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
                    />
                  </div>
                </section>

                <EntryList
                  title="Work experience"
                  hint="Internships, part-time and freelance work all count."
                  items={manual.experience}
                  onChange={(items) => setManual({ ...manual, experience: items })}
                  addLabel="Add role"
                  emptyText="No work experience yet? That is fine for a fresher — add projects instead."
                  makeEmpty={() => ({ position: "", company: "", start_date: "", end_date: "", is_current: false, description: "" })}
                  fields={[
                    { k: "position", label: "Job title", placeholder: "Software Engineering Intern" },
                    { k: "company", label: "Company", placeholder: "Acme Pvt Ltd" },
                    { k: "start_date", label: "Start", placeholder: "Jun 2025" },
                    { k: "end_date", label: "End", placeholder: "Aug 2025" },
                    { k: "is_current", label: "I currently work here", type: "checkbox" },
                    { k: "description", label: "What you did", placeholder: "One achievement per line — include numbers where you can.", type: "textarea" },
                  ]}
                />

                <EntryList
                  title="Education"
                  hint="Most recent first. Include your degree, institution and years."
                  items={manual.education}
                  onChange={(items) => setManual({ ...manual, education: items })}
                  addLabel="Add education"
                  emptyText="Add your degree, diploma or school."
                  makeEmpty={() => ({ degree: "", school: "", field_of_study: "", start_date: "", end_date: "", grade: "" })}
                  fields={[
                    { k: "degree", label: "Degree", placeholder: "B.Tech Computer Science" },
                    { k: "school", label: "Institution", placeholder: "IIT Delhi" },
                    { k: "field_of_study", label: "Field of study", placeholder: "Computer Science" },
                    { k: "grade", label: "Grade / GPA", placeholder: "8.6 GPA" },
                    { k: "start_date", label: "Start year", placeholder: "2021" },
                    { k: "end_date", label: "End year", placeholder: "2025" },
                  ]}
                />

                <EntryList
                  title="Projects"
                  hint="The strongest section for freshers — show what you built and the impact."
                  items={manual.projects}
                  onChange={(items) => setManual({ ...manual, projects: items })}
                  addLabel="Add project"
                  emptyText="Add 2–3 projects with real outcomes."
                  makeEmpty={() => ({ title: "", link: "", technologies: "", description: "" })}
                  fields={[
                    { k: "title", label: "Project name", placeholder: "Resume Analyzer" },
                    { k: "link", label: "Link", placeholder: "github.com/you/project" },
                    { k: "technologies", label: "Tech stack", placeholder: "React, FastAPI, PostgreSQL" },
                    { k: "description", label: "What it does & impact", placeholder: "Built an ATS checker used by 300+ students; cut review time by 60%.", type: "textarea" },
                  ]}
                />

                <EntryList
                  title="Certifications"
                  hint="Courses, certifications and licences."
                  items={manual.certifications}
                  onChange={(items) => setManual({ ...manual, certifications: items })}
                  addLabel="Add certification"
                  emptyText="Optional — skip if you do not have any yet."
                  makeEmpty={() => ({ name: "", issuer: "", issue_date: "", credential_url: "" })}
                  fields={[
                    { k: "name", label: "Certification", placeholder: "AWS Cloud Practitioner" },
                    { k: "issuer", label: "Issuer", placeholder: "Amazon Web Services" },
                    { k: "issue_date", label: "Date", placeholder: "2025" },
                    { k: "credential_url", label: "Credential link", placeholder: "https://..." },
                  ]}
                />

                <section>
                  <h3 className="text-sm font-bold text-slate-900">Target job description <span className="font-normal text-slate-400">(optional)</span></h3>
                  <p className="mt-0.5 text-xs text-slate-500">Paste it now and the studio pre-fills the Tailor tool for keyword alignment.</p>
                  <textarea
                    value={entryJd}
                    onChange={(e) => setEntryJd(e.target.value)}
                    rows={3}
                    placeholder="Paste the job description you are targeting…"
                    className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
                  />
                </section>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                onClick={createManual}
                disabled={busy || !manual.name.trim()}
                className="rounded-xl bg-orange-600 px-5 py-3 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50 flex items-center gap-2"
              >
                {busy ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
                {busy ? "Creating…" : "Create my resume"}
              </button>
              <button onClick={() => setEntry("freshLinkedin")} className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 hover:border-orange-400 hover:text-orange-600">Import LinkedIn</button>
              <button onClick={() => setEntry("freshGithub")} className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 hover:border-orange-400 hover:text-orange-600">Import GitHub</button>
            </div>
            <p className="mt-3 text-xs text-slate-400">Scroll inside the panel for experience, education, projects and certifications.</p>
          </div>
        </div>
      </div>
    );
  }

  /* Full builder for people starting from scratch */
  if (entry === "fresh") {
    return (
      <div className="workspace-themed min-h-screen w-full bg-slate-50 text-slate-800">
        <div className="px-8 py-7 bg-white border-b border-slate-200">
          <button onClick={() => setEntry("choose")} className="text-sm text-slate-500 hover:text-orange-600 mb-2">← Back</button>
          <p className="text-[11px] font-bold uppercase tracking-widest text-orange-600">Starting fresh</p>
          <h1 className="text-3xl font-bold text-slate-900 mt-1">Build your resume</h1>
          <p className="text-slate-500 mt-2">
            Fill in what you have — only your name is required. You can edit everything later in the studio.
          </p>
        </div>

        <div className="mx-auto max-w-4xl px-6 py-6 space-y-5">
          {/* Basics */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-bold text-slate-900">Contact details</h3>
            <p className="mt-0.5 text-xs text-slate-500">This line appears at the top of your resume.</p>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Full name *" value={manual.name} onChange={(v) => setManual({ ...manual, name: v })} placeholder="Your full name" />
              <Field label="Target role" value={manual.role} onChange={(v) => setManual({ ...manual, role: v })} placeholder="e.g. Software Engineer" />
              <Field label="Email" value={manual.email} onChange={(v) => setManual({ ...manual, email: v })} placeholder="you@email.com" />
              <Field label="Phone" value={manual.phone} onChange={(v) => setManual({ ...manual, phone: v })} placeholder="+91 98765 43210" />
              <Field label="Location" value={manual.location} onChange={(v) => setManual({ ...manual, location: v })} placeholder="Bengaluru, India" />
              <Field label="LinkedIn" value={manual.linkedin} onChange={(v) => setManual({ ...manual, linkedin: v })} placeholder="linkedin.com/in/you" />
              <Field label="GitHub" value={manual.github} onChange={(v) => setManual({ ...manual, github: v })} placeholder="github.com/you" />
              <Field label="Portfolio / website" value={manual.website} onChange={(v) => setManual({ ...manual, website: v })} placeholder="yoursite.com" />
            </div>
          </section>

          {/* Summary + skills */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Professional summary</h3>
              <p className="mt-0.5 text-xs text-slate-500">2–3 sentences on who you are, your strongest skills and what you want next.</p>
              <textarea
                value={manual.summary}
                onChange={(e) => setManual({ ...manual, summary: e.target.value })}
                rows={4}
                placeholder="e.g. Final-year Computer Science student with hands-on experience building React and Python projects. Seeking a software engineering internship where I can ship user-facing features."
                className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
              />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Skills</h3>
              <p className="mt-0.5 text-xs text-slate-500">Comma separated — tools, languages, frameworks and strengths.</p>
              <input
                value={manual.skills}
                onChange={(e) => setManual({ ...manual, skills: e.target.value })}
                placeholder="Python, React, SQL, Git, Communication"
                className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
              />
            </div>
          </section>

          <EntryList
            title="Work experience"
            hint="Internships, part-time and freelance work all count."
            items={manual.experience}
            onChange={(items) => setManual({ ...manual, experience: items })}
            addLabel="Add role"
            emptyText="No work experience yet — that is fine for a fresher. Add projects instead."
            makeEmpty={() => ({ position: "", company: "", start_date: "", end_date: "", is_current: false, description: "" })}
            fields={[
              { k: "position", label: "Job title", placeholder: "Software Engineering Intern" },
              { k: "company", label: "Company", placeholder: "Acme Pvt Ltd" },
              { k: "start_date", label: "Start", placeholder: "Jun 2025" },
              { k: "end_date", label: "End", placeholder: "Aug 2025" },
              { k: "is_current", label: "I currently work here", type: "checkbox" },
              { k: "description", label: "What you did", placeholder: "One achievement per line — include numbers where you can.", type: "textarea" },
            ]}
          />

          <EntryList
            title="Education"
            hint="Most recent first. Include your degree, institution and years."
            items={manual.education}
            onChange={(items) => setManual({ ...manual, education: items })}
            addLabel="Add education"
            emptyText="Add your degree, diploma or school."
            makeEmpty={() => ({ degree: "", school: "", field_of_study: "", start_date: "", end_date: "", grade: "" })}
            fields={[
              { k: "degree", label: "Degree", placeholder: "B.Tech Computer Science" },
              { k: "school", label: "Institution", placeholder: "IIT Delhi" },
              { k: "field_of_study", label: "Field of study", placeholder: "Computer Science" },
              { k: "grade", label: "Grade / GPA", placeholder: "8.6 GPA" },
              { k: "start_date", label: "Start year", placeholder: "2021" },
              { k: "end_date", label: "End year", placeholder: "2025" },
            ]}
          />

          <EntryList
            title="Projects"
            hint="The strongest section for freshers — show what you built and the impact."
            items={manual.projects}
            onChange={(items) => setManual({ ...manual, projects: items })}
            addLabel="Add project"
            emptyText="Add 2–3 projects with real outcomes."
            makeEmpty={() => ({ title: "", link: "", technologies: "", description: "" })}
            fields={[
              { k: "title", label: "Project name", placeholder: "Resume Analyzer" },
              { k: "link", label: "Link", placeholder: "github.com/you/project" },
              { k: "technologies", label: "Tech stack", placeholder: "React, FastAPI, PostgreSQL" },
              { k: "description", label: "What it does & impact", placeholder: "Built an ATS checker used by 300+ students; cut review time by 60%.", type: "textarea" },
            ]}
          />

          <EntryList
            title="Certifications"
            hint="Courses, certifications and licences."
            items={manual.certifications}
            onChange={(items) => setManual({ ...manual, certifications: items })}
            addLabel="Add certification"
            emptyText="Optional — skip if you do not have any yet."
            makeEmpty={() => ({ name: "", issuer: "", issue_date: "", credential_url: "" })}
            fields={[
              { k: "name", label: "Certification", placeholder: "AWS Cloud Practitioner" },
              { k: "issuer", label: "Issuer", placeholder: "Amazon Web Services" },
              { k: "issue_date", label: "Date", placeholder: "2025" },
              { k: "credential_url", label: "Credential link", placeholder: "https://..." },
            ]}
          />

          {/* Optional JD */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-bold text-slate-900">Target job description <span className="font-normal text-slate-400">(optional)</span></h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Paste it now and the studio will pre-fill the Tailor tool so you can align keywords after creating.
            </p>
            <textarea
              value={entryJd}
              onChange={(e) => setEntryJd(e.target.value)}
              rows={4}
              placeholder="Paste the job description you are targeting…"
              className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
            />
          </section>

          <div className="flex flex-wrap items-center gap-3 pb-4">
            <button
              onClick={createManual}
              disabled={busy || !manual.name.trim()}
              className="rounded-xl bg-orange-600 px-6 py-3 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50 flex items-center gap-2"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
              {busy ? "Creating…" : "Create my resume"}
            </button>
            <button onClick={() => setEntry("choose")} className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 hover:border-orange-400 hover:text-orange-600">
              Cancel
            </button>
            <p className="text-xs text-slate-400">You can save and edit at any time.</p>
          </div>
        </div>
      </div>
    );
  }

  /* LinkedIn / GitHub import sub-screens */
  if (entry === "freshLinkedin" || entry === "freshGithub") {
    const isLinkedIn = entry === "freshLinkedin";
    return (
      <div className="workspace-themed min-h-screen w-full bg-slate-50 text-slate-800">
        <div className="px-8 py-8 bg-white border-b border-slate-200">
          <button onClick={() => setEntry("choose")} className="text-sm text-slate-500 hover:text-orange-600 mb-2">← Back</button>
          <h1 className="text-2xl font-bold text-slate-900">{isLinkedIn ? "Import from LinkedIn" : "Import from GitHub"}</h1>
          <p className="text-slate-500 mt-1">Works whether you already have a resume or are starting fresh — we fetch real public profile data. Nothing is invented.</p>
        </div>
        <div className="max-w-2xl mx-auto p-8 space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
            <label className="block text-sm font-semibold text-slate-700">Profile URL</label>
            <input
              value={isLinkedIn ? linkedinUrl : githubUrl}
              onChange={(e) => isLinkedIn ? setLinkedinUrl(e.target.value) : setGithubUrl(e.target.value)}
              placeholder={isLinkedIn ? "https://www.linkedin.com/in/your-name" : "https://github.com/your-username"}
              className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm"
            />
            <p className="text-xs text-slate-500">Target role (optional)</p>
            <input value={aiRole} onChange={(e) => setAiRole(e.target.value)} placeholder="e.g. Frontend Developer" className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm" />
            {!isLinkedIn && (
              <div className="pt-2">
                <label className="block text-sm font-semibold text-slate-700 mb-2">Combine with an existing resume (optional)</label>
                <select
                  value={combineWithId ?? ""}
                  onChange={(e) => setCombineWithId(e.target.value ? Number(e.target.value) : null)}
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm bg-white"
                >
                  <option value="">Only use GitHub data</option>
                  {resumes.map((r) => <option key={r.id} value={r.id}>{r.title || r.original_filename}</option>)}
                </select>
                <p className="text-xs text-slate-500 mt-1">We merge your real GitHub data with your old resume — education, certifications and extra-curricular stay yours to confirm.</p>
              </div>
            )}
            <button
              onClick={isLinkedIn ? importLinkedinUrl : importGithubUrl}
              disabled={busy}
              className="rounded-xl bg-orange-600 px-6 py-3 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
            >
              {isLinkedIn ? "Import LinkedIn profile" : "Import GitHub profile"}
            </button>
          </div>

          {isLinkedIn && (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
              <label className="block text-sm font-semibold text-slate-700">Or paste profile text</label>
              <p className="text-xs text-slate-500">LinkedIn often blocks automated URL access. Paste your profile text for complete, exact details.</p>
              <textarea value={linkedinText} onChange={(e) => setLinkedinText(e.target.value)} rows={8} placeholder="Paste your LinkedIn profile text here (experience, education, skills)…" className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm" />
              <button onClick={createLinkedIn} disabled={busy} className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:border-orange-400 hover:text-orange-600">Parse pasted profile</button>
            </div>
          )}

          {!isLinkedIn && (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
              <label className="block text-sm font-semibold text-slate-700">Or use your connected GitHub account</label>
              <p className="text-xs text-slate-500">If you already connected GitHub in your Profile, we can generate a resume from your repos too.</p>
              <button onClick={createWithGithub} disabled={busy} className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:border-orange-400 hover:text-orange-600">Generate from connected account</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="workspace-themed min-h-screen w-full bg-slate-50 text-slate-800">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-8 py-6 bg-white border-b border-slate-200">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-orange-600">Your documents</p>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">Resume Builder</h1>
          <div className="mt-3 flex items-center gap-2">
            <label className="text-xs font-medium text-slate-500">Name on resume:</label>
            <input
              value={candidateName}
              onChange={(e) => setCandidateName(e.target.value)}
              placeholder="Your full name"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm w-56"
            />
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setEntry("choose")} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-500 hover:text-slate-800">← Start over</button>
          <button onClick={() => setShowCreate(true)} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-orange-400 hover:text-orange-600 flex items-center gap-2">
            <Upload size={16} /> Upload / Create
          </button>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-4 px-8 py-4 bg-white border-b border-slate-200">
        <select
          value={selectedId ?? ""}
          onChange={(e) => setSelectedId(Number(e.target.value))}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white text-slate-700"
        >
          {resumes.length === 0 && <option value="">No resumes yet</option>}
          {resumes.map((r) => <option key={r.id} value={r.id}>{r.title || r.original_filename}</option>)}
        </select>
        <select
          value={draft.template}
          onChange={(e) => patch("template", e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white text-slate-700"
        >
          {TEMPLATE_META.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>

        <div className="ml-auto flex items-center gap-5">
          <div className="min-w-[190px]">
            <div className="flex justify-between text-[11px] font-semibold text-slate-500 mb-1">
              <span>Resume score</span><span className="text-orange-600">{overall}/100</span>
            </div>
            <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${overall}%`,
                  background: "linear-gradient(90deg,#ef4444 0%,#f59e0b 45%,#22c55e 100%)",
                }}
              />
            </div>
          </div>
          <button onClick={() => exportFile("pdf")} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:border-orange-400 hover:text-orange-600 flex items-center gap-1.5">
            <Download size={15} /> PDF
          </button>
          <button onClick={() => exportFile("docx")} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:border-orange-400 hover:text-orange-600 flex items-center gap-1.5">
            <Download size={15} /> DOCX
          </button>
        </div>
      </div>

      {showCreate && (
        <div className="mx-8 mt-6 rounded-2xl border border-slate-200 bg-white p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h3 className="font-semibold text-slate-900">Upload an existing resume</h3>
            <input type="file" accept=".pdf,.doc,.docx" onChange={(e) => setUploadFile(e.target.files?.[0] || null)} className="block w-full text-sm text-slate-600" />
            <button onClick={() => createResume("upload")} className="rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-orange-700">Upload & parse</button>
          </div>
          <div className="space-y-3 md:border-l md:border-slate-200 md:pl-6">
            <h3 className="font-semibold text-slate-900">Generate with AI</h3>
            <input value={aiRole} onChange={(e) => setAiRole(e.target.value)} placeholder="Target role, e.g. Product Manager" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <button onClick={() => createResume("ai")} className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 flex items-center gap-2"><Bot size={16} /> Generate resume</button>
          </div>
          <button onClick={() => setShowCreate(false)} className="md:col-span-2 text-left text-xs text-slate-500 hover:text-slate-800">Cancel</button>
        </div>
      )}

      {loading ? (
        <div className="py-24 flex justify-center">
          <div className="w-9 h-9 border-4 border-orange-200 border-t-orange-600 rounded-full animate-spin" />
        </div>
      ) : !selectedId ? (
        <div className="py-24 text-center">
          <FileText size={44} className="mx-auto text-slate-300 mb-4" />
          <p className="text-slate-600 font-medium">No resume yet. Upload one or generate with AI to get started.</p>
          <button onClick={() => setShowCreate(true)} className="mt-4 rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white">Create your first resume</button>
        </div>
      ) : (
        <>
          {/* Split workspace */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 p-6">
            {/* EDITOR */}
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
                <div>
                  <h2 className="font-semibold text-slate-900">Edit content</h2>
                  <p className="text-xs text-slate-500 mt-0.5">Changes appear instantly on the right</p>
                </div>
                <button onClick={save} disabled={saving} className="rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-60">
                  {saving ? "Saving…" : "Save changes"}
                </button>
              </div>

              <div className="flex flex-wrap gap-1 px-4 pt-3 border-b border-slate-200">
                {SECTIONS.map((s) => (
                  <button key={s.id} onClick={() => setSection(s.id)} className={`px-3 py-2 text-sm font-medium rounded-t-lg border-b-2 ${section === s.id ? "border-orange-600 text-orange-600" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
                    {s.label}
                  </button>
                ))}
              </div>

              <div className="p-6 space-y-4 max-h-[640px] overflow-y-auto">
                <div className="flex items-center justify-between gap-3">
                  <input value={aiRole} onChange={(e) => setAiRole(e.target.value)} placeholder="Target role for AI (optional)" className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                  <button onClick={rewrite} disabled={rewriting !== null} className="rounded-lg bg-orange-50 text-orange-700 border border-orange-200 px-3 py-2 text-sm font-semibold hover:bg-orange-100 flex items-center gap-1.5 shrink-0">
                    <Wand2 size={15} /> {rewriting ? "Rewriting…" : "Rewrite with AI"}
                  </button>
                </div>

                {section === "basics" && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Field label="Full name" value={candidateName} onChange={setCandidateName} placeholder="Your full name" />
                      <Field label="Target role" value={draft.target_role || ""} onChange={(v) => patch("target_role", v)} placeholder="e.g. Software Engineer" />
                      <Field label="Email" value={draft.contact?.email || ""} onChange={(v) => patch("contact", { ...draft.contact, email: v })} placeholder="you@email.com" />
                      <Field label="Phone" value={draft.contact?.phone || ""} onChange={(v) => patch("contact", { ...draft.contact, phone: v })} placeholder="+91 98765 43210" />
                      <Field label="Location" value={draft.contact?.location || ""} onChange={(v) => patch("contact", { ...draft.contact, location: v })} placeholder="Bengaluru, India" />
                      <Field label="LinkedIn" value={draft.contact?.linkedin || ""} onChange={(v) => patch("contact", { ...draft.contact, linkedin: v })} placeholder="linkedin.com/in/you" />
                      <Field label="GitHub" value={draft.contact?.github || ""} onChange={(v) => patch("contact", { ...draft.contact, github: v })} placeholder="github.com/you" />
                      <Field label="Portfolio / website" value={draft.contact?.website || ""} onChange={(v) => patch("contact", { ...draft.contact, website: v })} placeholder="yoursite.com" />
                    </div>
                    <p className="text-xs text-slate-500">This contact line appears at the top of your resume and in PDF/DOCX exports.</p>
                  </div>
                )}

                {section === "summary" && (
                  <textarea value={draft.summary || ""} onChange={(e) => patch("summary", e.target.value)} rows={9} placeholder="Write a 2–3 sentence professional summary…" className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm leading-relaxed text-slate-800 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100" />
                )}

                {section === "experience" && listEditor("experience", [
                  { k: "position", label: "Job title" },
                  { k: "company", label: "Company" },
                  { k: "start_date", label: "Start date" },
                  { k: "end_date", label: "End date" },
                  { k: "description", label: "Responsibilities & achievements" },
                ])}

                {section === "education" && listEditor("education", [
                  { k: "degree", label: "Degree" },
                  { k: "school", label: "School / University" },
                  { k: "start_date", label: "Start year" },
                  { k: "end_date", label: "End year" },
                ])}

                {section === "projects" && listEditor("projects", [
                  { k: "name", label: "Project name" },
                  { k: "description", label: "Description" },
                  { k: "link", label: "Link" },
                ])}

                {section === "certifications" && listEditor("certifications", [
                  { k: "name", label: "Certification" },
                  { k: "issuer", label: "Issuer" },
                ])}

                {section === "extracurricular" && listEditor("extracurricular", [
                  { k: "name", label: "Activity / role" },
                  { k: "description", label: "What you did" },
                ])}

                {section === "skills" && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                      {(draft.skills || []).map((s: string, i: number) => (
                        <span key={i} className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-3 py-1.5 text-sm text-slate-700">
                          {s}
                          <button onClick={() => patch("skills", draft.skills.filter((_: string, n: number) => n !== i))} className="text-slate-400 hover:text-red-500">×</button>
                        </span>
                      ))}
                    </div>
                    <SkillInput onAdd={(s) => patch("skills", [...(draft.skills || []), s])} />
                  </div>
                )}
              </div>
            </div>

            {/* PREVIEW */}
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden xl:sticky xl:top-6 self-start">
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
                <div>
                  <h2 className="font-semibold text-slate-900">Live preview</h2>
                  <p className="text-xs text-slate-500 mt-0.5">Exactly what gets exported</p>
                </div>
                <span className="rounded-md bg-orange-50 text-orange-700 px-2 py-1 text-xs font-semibold capitalize">{draft.template}</span>
              </div>
              <div ref={previewRef} className="relative flex justify-center bg-slate-100 overflow-hidden" style={{ height: Math.round(1123 * scale + 24) }}>
                <div ref={pageRef} className="resume-paper absolute top-3 shadow-xl border border-slate-200 bg-white" style={{ width: 794, left: "50%", marginLeft: -397, transform: `scale(${scale})`, transformOrigin: "top center" }}>
                  <TemplateRenderer
                    templateId={draft.template}
                    data={{
                      title: displayName || "Your Name",
                      targetRole: draft.target_role || "",
                      contact: draft.contact || emptyContact(),
                      summary: draft.summary || "",
                      skills: draft.skills || [],
                      experience: draft.experience || [],
                      education: draft.education || [],
                      projects: draft.projects || [],
                      certifications: draft.certifications || [],
                      extracurricular: draft.extracurricular || [],
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Score + JD tailor */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 px-6 pb-8">
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="font-semibold text-slate-900 mb-4">Score breakdown</h2>
              {scores?.scores ? (
                <div className="space-y-4">
                  {[
                    ["Expertise", scores.scores.expertise],
                    ["Education", scores.scores.education],
                    ["Structure", scores.scores.structure],
                    ["JD Compliance", scores.scores.jd_compliance],
                  ].map(([label, value]: any) => (
                    <div key={label}>
                      <div className="flex justify-between text-sm mb-1.5">
                        <span className="text-slate-700 font-medium">{label}</span>
                        <span className="text-orange-600 font-semibold">{value}</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full bg-orange-500 rounded-full" style={{ width: `${value}%` }} />
                      </div>
                    </div>
                  ))}
                  {scores.issues?.length > 0 && (
                    <div className="mt-5 border-t border-slate-200 pt-4 space-y-2">
                      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">What to fix</p>
                      {scores.issues.slice(0, 4).map((issue: any, i: number) => (
                        <p key={i} className="text-sm text-slate-600 flex gap-2">
                          <AlertCircle size={15} className="text-orange-500 shrink-0 mt-0.5" /> {issue.message}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              ) : <p className="text-sm text-slate-500">Score will appear here.</p>}

              {scores?.faang_quality && (
                <div className="mt-5 border-t border-slate-200 pt-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-semibold text-slate-900">FAANG / MAANG Readiness</h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">Impact, specificity &amp; scope signals recruiters screen for</p>
                    </div>
                    <span className="text-2xl font-bold text-orange-600">{scores.faang_quality.overall}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 mt-3">
                    {Object.entries(scores.faang_quality.dimensions || {})
                      .filter(([, v]) => v !== null)
                      .map(([key, value]: any) => (
                        <div key={key} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
                          <span className="text-slate-600 capitalize">{key.replace(/_/g, " ")}</span>
                          <span className="font-semibold text-slate-900">{value}</span>
                        </div>
                      ))}
                  </div>
                  {scores.faang_quality.issues?.length > 0 && (
                    <div className="mt-3 space-y-1.5">
                      {scores.faang_quality.issues.slice(0, 3).map((issue: any, i: number) => (
                        <p key={i} className="text-[11px] text-slate-600">• {issue.fix}</p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="font-semibold text-slate-900 mb-1">Tailor to a job description</h2>
              <p className="text-xs text-slate-500 mb-4">Paste a JD to get a real match score and missing keywords.</p>
              <textarea value={jd} onChange={(e) => setJd(e.target.value)} rows={4} placeholder="Paste the job description here…" className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100" />
              <button onClick={tailor} disabled={tailoring || !jd.trim()} className="mt-3 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 flex items-center gap-2">
                <Sparkles size={15} /> {tailoring ? "Analyzing…" : "Tailor resume"}
              </button>
              {tailorResult && (
                <div className="mt-5 border-t border-slate-200 pt-4 space-y-3">
                  <div className="flex items-center gap-4">
                    <div className="text-3xl font-bold text-slate-900">{tailorResult.jd_match_score_after ?? 0}%</div>
                    <div className="text-sm text-slate-500">match after tailoring<br />(was {tailorResult.jd_match_score ?? 0}%)</div>
                  </div>
                  {tailorResult.missing_keywords?.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-slate-500 mb-2">Missing keywords</p>
                      <div className="flex flex-wrap gap-2">
                        {tailorResult.missing_keywords.map((k: string, i: number) => <span key={i} className="rounded-full bg-red-50 border border-red-200 px-3 py-1 text-xs text-red-700">{k}</span>)}
                      </div>
                    </div>
                  )}
                  <button
                    onClick={async () => {
                      const updated = { ...draft };
                      if (tailorResult.rewritten_summary) updated.summary = tailorResult.rewritten_summary;
                      if (tailorResult.suggested_skills) {
                        updated.skills = [...new Set([...(draft.skills || []), ...tailorResult.suggested_skills])];
                      }
                      if (tailorResult.rewritten_experience) updated.experience = tailorResult.rewritten_experience;
                      setDraft(updated);
                      // Persist immediately so exported PDF/DOCX contain the tailored content.
                      try {
                        const res = await apiFetch(`/resumes/${selectedId}`, {
                          method: "PUT",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            candidate_name: candidateName,
                            target_role: updated.target_role,
                            contact: updated.contact,
                            summary: updated.summary,
                            skills: updated.skills,
                            experience: updated.experience,
                            projects: updated.projects,
                            education: updated.education,
                            certifications: updated.certifications,
                            extracurricular: updated.extracurricular,
                            template: updated.template,
                            title: updated.title,
                          }),
                        });
                        if (!res.ok) throw new Error("Could not save");
                        toast.success("Suggestions applied and saved — exports are up to date");
                      } catch (e: any) {
                        toast.error(e.message || "Applied locally but could not save");
                      }
                    }}
                    className="rounded-xl bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 flex items-center gap-2"
                  >
                    <Check size={15} /> Apply suggestions
                  </button>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function EntryList({
  title,
  hint,
  items,
  onChange,
  fields,
  makeEmpty,
  addLabel,
  emptyText,
}: {
  title: string;
  hint?: string;
  items: any[];
  onChange: (items: any[]) => void;
  fields: {
    k: string;
    label: string;
    placeholder?: string;
    type?: "text" | "textarea" | "checkbox";
  }[];
  makeEmpty: () => any;
  addLabel: string;
  emptyText?: string;
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">{title}</h3>
          {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
        </div>
        <button
          type="button"
          onClick={() => onChange([...items, makeEmpty()])}
          className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-orange-400 hover:text-orange-600"
        >
          <Plus size={13} /> {addLabel}
        </button>
      </div>

      <div className="mt-4 space-y-3">
        {items.length === 0 && (
          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-xs text-slate-400">
            {emptyText || "Nothing added yet."}
          </p>
        )}
        {items.map((item, i) => (
          <div key={i} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {title} {i + 1}
              </span>
              <button
                type="button"
                onClick={() => onChange(items.filter((_, n) => n !== i))}
                className="text-slate-400 hover:text-red-500"
                aria-label={`Remove ${title} ${i + 1}`}
              >
                <Trash2 size={14} />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {fields.map((f) => {
                const value = item[f.k] ?? "";
                const set = (v: any) => {
                  const next = [...items];
                  next[i] = { ...next[i], [f.k]: v };
                  onChange(next);
                };
                if (f.type === "checkbox") {
                  return (
                    <label key={f.k} className="flex items-center gap-2 text-sm text-slate-600 sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={Boolean(value)}
                        onChange={(e) => set(e.target.checked)}
                        className="h-4 w-4 accent-orange-600"
                      />
                      {f.label}
                    </label>
                  );
                }
                if (f.type === "textarea") {
                  return (
                    <label key={f.k} className="block sm:col-span-2">
                      <span className="mb-1 block text-xs font-semibold text-slate-500">{f.label}</span>
                      <textarea
                        value={value}
                        onChange={(e) => set(e.target.value)}
                        rows={3}
                        placeholder={f.placeholder}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
                      />
                    </label>
                  );
                }
                return (
                  <label key={f.k} className="block">
                    <span className="mb-1 block text-xs font-semibold text-slate-500">{f.label}</span>
                    <input
                      value={value}
                      onChange={(e) => set(e.target.value)}
                      placeholder={f.placeholder}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
                    />
                  </label>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-slate-500">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
      />
    </label>
  );
}

function SkillInput({ onAdd }: { onAdd: (s: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <div className="flex gap-2">
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && value.trim()) { e.preventDefault(); onAdd(value.trim()); setValue(""); } }}
        placeholder="Type a skill and press Enter"
        className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
      />
      <button onClick={() => { if (value.trim()) { onAdd(value.trim()); setValue(""); } }} className="rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white">Add</button>
    </div>
  );
}
