"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import DashboardLayout from "@/components/DashboardLayout";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { Shield, Bell, Lock, Trash2, User, CheckCircle2 } from "lucide-react";
import { toast } from "react-hot-toast";

export default function SettingsPage() {
  const router = useRouter();
  const { logout } = useAuth();
  const [passwords, setPasswords] = useState({ current_password: "", new_password: "" });
  const [savingPassword, setSavingPassword] = useState(false);
  const [notifications, setNotifications] = useState(() => {
    if (typeof window === "undefined") return { email: true, product: true };
    try {
      return JSON.parse(localStorage.getItem("cz_notifications") || '{"email":true,"product":true}');
    } catch {
      return { email: true, product: true };
    }
  });
  const [confirmDelete, setConfirmDelete] = useState(false);

  const changePassword = async () => {
    setSavingPassword(true);
    try {
      const res = await apiFetch("/users/me/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(passwords),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Could not change password");
      }
      toast.success("Password updated");
      setPasswords({ current_password: "", new_password: "" });
    } catch (err: any) {
      toast.error(err.message || "Password change failed");
    } finally {
      setSavingPassword(false);
    }
  };

  const saveNotifications = (next: typeof notifications) => {
    setNotifications(next);
    localStorage.setItem("cz_notifications", JSON.stringify(next));
    toast.success("Preferences saved");
  };

  const deleteAccount = async () => {
    try {
      const res = await apiFetch("/users/me", { method: "DELETE" });
      if (!res.ok) throw new Error("Could not delete account");
      logout();
      toast.success("Account deleted");
      router.push("/");
    } catch (err: any) {
      toast.error(err.message || "Delete failed");
    }
  };

  return (
    <DashboardLayout title="Settings">
      <div className="max-w-4xl mx-auto py-12 space-y-8">
        <div>
          <h1 className="text-4xl font-display font-black text-text">Settings</h1>
          <p className="text-sm text-text-muted mt-2">Manage your account, security and preferences.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="glass-card bg-bg-surface border-border p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-accent-soft rounded-xl text-accent"><User size={18} /></div>
              <h2 className="text-xs font-black uppercase tracking-widest text-text">Profile</h2>
            </div>
            <p className="text-xs text-text-muted">
              Your career profile powers every module — resume scoring, interviews and job matches.
            </p>
            <Link href="/profile" className="inline-block px-5 py-2.5 border border-border rounded-xl text-xs font-bold text-text hover:border-accent hover:text-accent transition-all">
              Edit profile →
            </Link>
          </section>

          <section className="glass-card bg-bg-surface border-border p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-accent-soft rounded-xl text-accent"><Bell size={18} /></div>
              <h2 className="text-xs font-black uppercase tracking-widest text-text">Notifications</h2>
            </div>
            {[
              ["email", "Email updates about my applications"],
              ["product", "Product tips and new features"],
            ].map(([key, label]) => (
              <label key={key} className="flex items-center justify-between gap-4 text-xs text-text-muted cursor-pointer">
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={!!notifications[key]}
                  onChange={(e) => saveNotifications({ ...notifications, [key]: e.target.checked })}
                  className="w-4 h-4 accent-[var(--accent)]"
                />
              </label>
            ))}
          </section>

          <section className="glass-card bg-bg-surface border-border p-6 space-y-4 md:col-span-2">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-accent-soft rounded-xl text-accent"><Lock size={18} /></div>
              <h2 className="text-xs font-black uppercase tracking-widest text-text">Change password</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="password"
                placeholder="Current password"
                value={passwords.current_password}
                onChange={(e) => setPasswords({ ...passwords, current_password: e.target.value })}
                className="input-premium w-full bg-bg-raised text-xs"
              />
              <input
                type="password"
                placeholder="New password (8+ characters)"
                value={passwords.new_password}
                onChange={(e) => setPasswords({ ...passwords, new_password: e.target.value })}
                className="input-premium w-full bg-bg-raised text-xs"
              />
            </div>
            <button
              onClick={changePassword}
              disabled={savingPassword || !passwords.current_password || !passwords.new_password}
              className="px-6 py-2.5 bg-accent text-bg-surface rounded-xl text-xs font-bold disabled:opacity-50"
            >
              {savingPassword ? "Updating…" : "Update password"}
            </button>
          </section>

          <section className="glass-card bg-bg-surface border-red-500/20 p-6 space-y-4 md:col-span-2">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-red-500/10 rounded-xl text-red-400"><Shield size={18} /></div>
              <h2 className="text-xs font-black uppercase tracking-widest text-red-400">Danger zone</h2>
            </div>
            <p className="text-xs text-text-muted">
              Deleting your account removes your resumes, applications and interview history. This cannot be undone.
            </p>
            {!confirmDelete ? (
              <button onClick={() => setConfirmDelete(true)} className="px-6 py-2.5 border border-red-500/40 text-red-400 rounded-xl text-xs font-bold hover:bg-red-500/10">
                Delete my account
              </button>
            ) : (
              <div className="flex items-center gap-3">
                <CheckCircle2 size={16} className="text-red-400" />
                <span className="text-xs text-text">Confirm permanent deletion?</span>
                <button onClick={deleteAccount} className="px-4 py-2 bg-red-500 text-white rounded-lg text-xs font-bold">Yes, delete</button>
                <button onClick={() => setConfirmDelete(false)} className="px-4 py-2 border border-border rounded-lg text-xs font-bold text-text-muted">Cancel</button>
              </div>
            )}
          </section>

          <section className="md:col-span-2 flex items-center gap-4 p-6 glass-card bg-accent-soft/40 border-accent/20">
            <Trash2 size={20} className="text-accent" />
            <p className="text-xs text-text-muted">
              Need your data exported before leaving? Export resumes as PDF/DOCX from the Resume Builder.
            </p>
          </section>
        </div>
      </div>
    </DashboardLayout>
  );
}
