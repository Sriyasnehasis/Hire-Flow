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
} from "lucide-react";
import { toast } from "react-hot-toast";

type Section = "summary" | "experience" | "education" | "skills" | "projects" | "certifications" | "extracurricular";

const SECTIONS: { id: Section; label: string }[] = [
  { id: "summary", label: "Summary" },
  { id: "experience", label: "Experience" },
  { id: "education", label: "Education" },
  { id: "skills", label: "Skills" },
  { id: "projects", label: "Projects" },
  { id: "certifications", label: "Certifications" },
  { id: "extracurricular", label: "Extra-curricular" },
];

const emptyDraft = () => ({
  title: "",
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
  const [entry, setEntry] = useState<"choose" | "studio" | "freshLinkedin" | "freshGithub">("choose");

  // Entry-path state
  const [pasteText, setPasteText] = useState("");
  const [entryJd, setEntryJd] = useState("");
  const [linkedinText, setLinkedinText] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const [combineWithId, setCombineWithId] = useState<number | null>(null);
  const [manual, setManual] = useState({
    name: "", role: "", summary: "", skills: "", experience: "", education: "",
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

  /** Fresher path: build from manually entered details (no upload needed). */
  const createManual = async () => {
    if (!manual.name.trim() && !manual.role.trim()) { toast.error("Add at least your name or target role"); return; }
    setBusy(true);
    try {
      const lines = [
        manual.name && `NAME: ${manual.name}`,
        manual.role && `TARGET ROLE: ${manual.role}`,
        manual.summary && `SUMMARY\n${manual.summary}`,
        manual.skills && `SKILLS\n${manual.skills}`,
        manual.experience && `EXPERIENCE\n${manual.experience}`,
        manual.education && `EDUCATION\n${manual.education}`,
      ].filter(Boolean).join("\n\n");
      const res = await apiFetch("/resumes/parse-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: lines,
          title: `${manual.name || "My"} Resume`,
          candidate_name: manual.name || undefined,
          target_role: manual.role || undefined,
          template: draft.template,
          job_description: entryJd || undefined,
        }),
      });
      if (!res.ok) throw new Error("Could not create resume");
      const data = await res.json();
      toast.success("Your resume is ready to edit");
      setEntry("studio");
      await loadList(data.resume_id);
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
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
      <div className="min-h-screen w-full bg-slate-50 text-slate-800">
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

            <div className="mt-6 space-y-3 flex-1">
              <div className="grid grid-cols-2 gap-3">
                <input value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} placeholder="Full name" className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm" />
                <input value={manual.role} onChange={(e) => setManual({ ...manual, role: e.target.value })} placeholder="Target role" className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm" />
              </div>
              <textarea value={manual.summary} onChange={(e) => setManual({ ...manual, summary: e.target.value })} rows={2} placeholder="Short professional summary (optional)" className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm" />
              <input value={manual.skills} onChange={(e) => setManual({ ...manual, skills: e.target.value })} placeholder="Skills (comma separated)" className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm" />
              <textarea value={manual.experience} onChange={(e) => setManual({ ...manual, experience: e.target.value })} rows={2} placeholder="Experience — one role per line: Job title at Company (dates) — what you did" className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm" />
              <input value={manual.education} onChange={(e) => setManual({ ...manual, education: e.target.value })} placeholder="Education — e.g. B.Tech Computer Science, 2024" className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm" />
            </div>

            <div className="mt-6 flex flex-wrap gap-3">
              <button onClick={createManual} disabled={busy} className="rounded-xl bg-orange-600 px-5 py-3 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50 flex items-center gap-2">
                <Plus size={16} /> Create my resume
              </button>
              <button onClick={() => setEntry("freshLinkedin")} className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 hover:border-orange-400 hover:text-orange-600">Import LinkedIn</button>
              <button onClick={() => setEntry("freshGithub")} className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 hover:border-orange-400 hover:text-orange-600">Import GitHub</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* LinkedIn / GitHub import sub-screens */
  if (entry === "freshLinkedin" || entry === "freshGithub") {
    const isLinkedIn = entry === "freshLinkedin";
    return (
      <div className="min-h-screen w-full bg-slate-50 text-slate-800">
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
    <div className="min-h-screen w-full bg-slate-50 text-slate-800">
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
                <div ref={pageRef} className="absolute top-3 shadow-xl border border-slate-200 bg-white" style={{ width: 794, left: "50%", marginLeft: -397, transform: `scale(${scale})`, transformOrigin: "top center" }}>
                  <TemplateRenderer
                    templateId={draft.template}
                    data={{
                      title: displayName || "Your Name",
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
