"use client";

import { useCallback, useEffect, useState } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { apiFetch } from "@/lib/api";
import { Check, Sparkles } from "lucide-react";
import { toast } from "react-hot-toast";

const PLANS = [
  {
    id: "free",
    name: "Standard Node",
    price: "$0",
    credits: 25,
    features: ["5 resume templates", "Job board access", "25 AI credits / month", "Application tracker"],
  },
  {
    id: "pro",
    name: "Pro Cluster",
    price: "$29",
    credits: 500,
    features: ["All resume templates", "Unlimited JD tailoring", "500 AI credits / month", "Interview coaching", "Skill gap analysis"],
    popular: true,
  },
  {
    id: "institutional",
    name: "Institutional",
    price: "$99",
    credits: 5000,
    features: ["Everything in Pro", "Branded templates", "Cohort analytics", "Verified credentials", "5,000 AI credits / month"],
  },
];

export default function BillingPage() {
  const [summary, setSummary] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch("/billing/summary");
      if (res.ok) setSummary(await res.json());
    } catch (err) {
      console.error(err);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const selectPlan = async (plan: string) => {
    setBusy(true);
    try {
      const res = await apiFetch("/billing/select-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan }),
      });
      if (!res.ok) throw new Error("Could not change plan");
      toast.success("Plan updated");
      await load();
    } catch (err: any) {
      toast.error(err.message || "Plan change failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <DashboardLayout title="Billing">
      <div className="max-w-6xl mx-auto py-12 space-y-10">
        <div>
          <h1 className="text-4xl font-display font-black text-text">Plans & Usage</h1>
          <p className="text-sm text-text-muted mt-2">
            Current plan: <span className="text-accent font-bold capitalize">{summary?.plan || "—"}</span>
            {summary && <> · {summary.ai_credits} AI credits remaining</>}
          </p>
          {summary?.usage && (
            <p className="text-[11px] text-text-muted mt-1">
              {summary.usage.resumes} resumes · {summary.usage.applications} applications · {summary.usage.interviews} interviews
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {PLANS.map((plan) => {
            const active = summary?.plan === plan.id;
            return (
              <div
                key={plan.id}
                className={`glass-card bg-bg-surface border p-8 space-y-6 relative ${
                  plan.popular ? "border-accent/50" : "border-border"
                }`}
              >
                {plan.popular && (
                  <span className="absolute top-5 right-5 px-2 py-1 bg-accent text-bg-surface rounded-md text-[9px] font-black uppercase tracking-widest">
                    Popular
                  </span>
                )}
                <div>
                  <h2 className="text-sm font-black uppercase tracking-widest text-text flex items-center gap-2">
                    {plan.popular && <Sparkles size={14} className="text-accent" />}
                    {plan.name}
                  </h2>
                  <p className="text-4xl font-black text-text mt-4">{plan.price}<span className="text-xs text-text-muted font-bold"> / month</span></p>
                </div>
                <ul className="space-y-2">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-xs text-text-muted">
                      <Check size={13} className="text-accent mt-0.5 shrink-0" /> {f}
                    </li>
                  ))}
                </ul>
                <button
                  onClick={() => selectPlan(plan.id)}
                  disabled={busy || active}
                  className={`w-full py-3 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${
                    active
                      ? "bg-accent-soft text-accent cursor-default"
                      : "bg-accent text-bg-surface hover:brightness-110 disabled:opacity-50"
                  }`}
                >
                  {active ? "Current plan" : `Switch to ${plan.name}`}
                </button>
              </div>
            );
          })}
        </div>

        <div className="glass-card bg-bg-raised/40 border border-border p-6 text-center space-y-2">
          <p className="text-xs font-bold text-text">Online payment checkout is not enabled yet.</p>
          <p className="text-[11px] text-text-muted">
            Plan selection is recorded so usage limits can be enforced. Connect Stripe keys to enable real billing.
          </p>
        </div>
      </div>
    </DashboardLayout>
  );
}
