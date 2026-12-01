"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import { apiFetch } from "@/lib/api";
import {
  Sparkles,
  Download,
  Copy,
  Check,
  Loader2,
  Trash2,
  FileText,
  Save,
  RefreshCw,
} from "lucide-react";
import { toast } from "react-hot-toast";

const TONES = [
  { id: "professional", label: "Professional & Direct" },
  { id: "enthusiastic", label: "Enthusiastic" },
  { id: "confident", label: "Bold & Confident" },
  { id: "conversational", label: "Warm & Conversational" },
];

const TEMPLATES = [
  { id: "professional", label: "Professional" },
  { id: "modern", label: "Modern" },
  { id: "minimal", label: "Minimal" },
  { id: "executive", label: "Executive" },
];

export default function CoverLetterStudio() {
  const [resumes, setResumes] = useState<any[]>([]);
  const [resumeId, setResumeId] = useState<number | null>(null);
  const [form, setForm] = useState({
    full_name: "",
    profession: "",
    company_name: "",
    job_title: "",
    skills: "",
    job_description: "",
    tone: "professional",
    template: "professional",
  });
  const [letter, setLetter] = useState("");
  const [saved, setSaved] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const paperRef = useRef<HTMLDivElement>(null);

  const loadResumes = useCallback(async () => {
    try {
      const res = await apiFetch("/resumes");
      if (res.ok) {
        const list = await res.json();
        const items = Array.isArray(list) ? list : list?.resumes || [];
        setResumes(items);
        if (items.length) setResumeId(items[0].id);
      }
    } catch (e) { console.error(e); }
  }, []);

  const loadSaved = useCallback(async () => {
    try {
      const res = await apiFetch("/cover-letter/list");
      if (res.ok) setSaved(await res.json());
    } catch (e) { console.error(e); }
  }, []);

  useEffect(() => { loadResumes(); loadSaved(); }, [loadResumes, loadSaved]);

  // Prefer the user's real name/profile, then enrich from the selected resume.
  useEffect(() => {
    const raw = localStorage.getItem("user");
    if (raw) {
      try {
        const u = JSON.parse(raw);
        setForm((p) => ({ ...p, full_name: p.full_name || u.full_name || "", profession: p.profession || u.profession || "" }));
      } catch {}
    }
  }, []);

  // Deep-link support from the Job Board: /cover-letter?company=…&role=…&jd=…
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const company = params.get("company") || "";
    const role = params.get("role") || "";
    const jd = params.get("jd") || "";
    if (company || role || jd) {
      setForm((p) => ({
        ...p,
        company_name: p.company_name || company,
        job_title: p.job_title || role,
        job_description: p.job_description || jd,
      }));
    }
  }, []);

  const selectResume = async (id: number | null) => {
    setResumeId(id);
    if (!id) return;
    try {
      const res = await apiFetch(`/resumes/${id}`);
      if (!res.ok) return;
      const d = await res.json();
      const skills = d.parsed_data?.skills || [];
      setForm((p) => ({
        ...p,
        full_name: p.full_name || d.candidate_name || "",
        profession: p.profession || d.target_role || d.title || "",
        skills: p.skills || skills.join(", "),
      }));
    } catch (e) { console.error(e); }
  };

  const generate = async () => {
    if (!form.company_name.trim() || !form.job_title.trim()) {
      toast.error("Add the company and target role first");
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch("/cover-letter/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          skills: form.skills.split(",").map((s) => s.trim()).filter(Boolean),
          resume_id: resumeId,
          save: false,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Generation failed");
      setLetter(data.cover_letter || "");
      toast.success(data.used_real_resume ? "Letter written from your resume" : "Letter generated");
    } catch (e: any) {
      toast.error(e.message || "Generation failed");
    } finally {
      setLoading(false);
    }
  };

  const saveLetter = async () => {
    if (!letter.trim()) return;
    setSaving(true);
    try {
      const res = await apiFetch("/cover-letter/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company_name: form.company_name,
          job_title: form.job_title,
          content: letter,
          tone: form.tone,
          template: form.template,
          resume_id: resumeId,
        }),
      });
      if (!res.ok) throw new Error("Save failed");
      toast.success("Cover letter saved");
      loadSaved();
    } catch (e: any) { toast.error(e.message || "Save failed"); }
    finally { setSaving(false); }
  };

  const removeLetter = async (id: string) => {
    try {
      const res = await apiFetch(`/cover-letter/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      setSaved((prev) => prev.filter((l) => l.id !== id));
      toast.success("Deleted");
    } catch (e: any) { toast.error(e.message || "Delete failed"); }
  };

  const copyLetter = async () => {
    await navigator.clipboard.writeText(letter);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadPdf = async () => {
    const node = paperRef.current;
    if (!node) return;
    const t = toast.loading("Rendering PDFâ€¦");
    try {
      const canvas = await html2canvas(node, {
        scale: 2,
        backgroundColor: "#ffffff",
        useCORS: true,
        logging: false,
      });
      const img = canvas.toDataURL("image/jpeg", 0.95);
      const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const imgH = (canvas.height * pageW) / canvas.width;
      let remaining = imgH;
      let offset = 0;
      pdf.addImage(img, "JPEG", 0, offset, pageW, imgH);
      remaining -= pageH;
      while (remaining > 0) {
        offset -= pageH;
        pdf.addPage();
        pdf.addImage(img, "JPEG", 0, offset, pageW, imgH);
        remaining -= pageH;
      }
      const name = (form.full_name || "cover_letter").replace(/\s+/g, "_");
      pdf.save(`${name}_Cover_Letter.pdf`);
      toast.success("PDF downloaded", { id: t });
    } catch (e: any) {
      toast.error(e.message || "PDF failed", { id: t });
    }
  };

  return (
    <div className="workspace-themed min-h-screen w-full bg-slate-50 text-slate-800">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-4 px-8 py-4 bg-white border-b border-slate-200">
        <select
          value={resumeId ?? ""}
          onChange={(e) => selectResume(e.target.value ? Number(e.target.value) : null)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">No resume selected</option>
          {resumes.map((r) => (
            <option key={r.id} value={r.id}>{r.title || r.original_filename}</option>
          ))}
        </select>
        <select
          value={form.template}
          onChange={(e) => setForm({ ...form, template: e.target.value })}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          {TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
        <div className="ml-auto flex gap-2">
          <button onClick={saveLetter} disabled={!letter || saving} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 flex items-center gap-1.5 hover:border-orange-400 hover:text-orange-600">
            <Save size={15} /> Save
          </button>
          <button onClick={downloadPdf} disabled={!letter} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 flex items-center gap-1.5 hover:border-orange-400 hover:text-orange-600">
            <Download size={15} /> PDF
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 p-6">
        {/* Form */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
          <h2 className="text-xl font-bold text-slate-900">Write a cover letter</h2>
          <p className="text-sm text-slate-500">We use real achievements from your resume â€” nothing invented.</p>

          <div className="grid grid-cols-2 gap-3">
            <input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} placeholder="Full name" className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm" />
            <input value={form.profession} onChange={(e) => setForm({ ...form, profession: e.target.value })} placeholder="Profession" className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} placeholder="Company name" className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm" />
            <input value={form.job_title} onChange={(e) => setForm({ ...form, job_title: e.target.value })} placeholder="Target role" className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm" />
          </div>
          <input value={form.skills} onChange={(e) => setForm({ ...form, skills: e.target.value })} placeholder="Key skills (comma separated)" className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm" />
          <textarea value={form.job_description} onChange={(e) => setForm({ ...form, job_description: e.target.value })} rows={6} placeholder="Paste the job descriptionâ€¦" className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm" />
          <select value={form.tone} onChange={(e) => setForm({ ...form, tone: e.target.value })} className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm">
            {TONES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <button onClick={generate} disabled={loading} className="w-full rounded-xl bg-orange-600 px-5 py-3 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50 flex items-center justify-center gap-2">
            {loading ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
            {loading ? "Writingâ€¦" : "Generate cover letter"}
          </button>
        </div>

        {/* Preview */}
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between px-6 py-3 border-b border-slate-200 bg-slate-50/60">
            <span className="text-xs font-bold uppercase tracking-widest text-slate-500 capitalize">{form.template} template</span>
            <button onClick={copyLetter} disabled={!letter} className="text-xs font-semibold text-slate-600 hover:text-orange-600 flex items-center gap-1.5 disabled:opacity-40">
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <div ref={paperRef} className="resume-paper bg-white px-10 py-12 min-h-[720px] text-[13px] leading-7 text-slate-800 whitespace-pre-wrap">
            {letter || (
              <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 gap-3">
                <FileText size={40} />
                <p className="font-medium">Your letter will appear here</p>
                <p className="text-xs">Fill in the form, then generate.</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {saved.length > 0 && (
        <div className="px-6 pb-10">
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h3 className="font-semibold text-slate-900 mb-4">Saved letters</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {saved.map((l) => (
                <div key={l.id} className="rounded-xl border border-slate-200 p-4 space-y-2">
                  <div className="flex justify-between gap-2">
                    <p className="font-bold text-sm truncate">{l.company_name}</p>
                    <button onClick={() => removeLetter(l.id)} className="text-slate-400 hover:text-red-500"><Trash2 size={14} /></button>
                  </div>
                  <p className="text-xs text-slate-500 truncate">{l.job_title} Â· {l.tone}</p>
                  <button onClick={() => { setLetter(l.content); setForm((p) => ({ ...p, company_name: l.company_name, job_title: l.job_title, tone: l.tone, template: l.template })); }} className="text-xs font-semibold text-orange-600 hover:underline flex items-center gap-1">
                    <RefreshCw size={12} /> Open in editor
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
