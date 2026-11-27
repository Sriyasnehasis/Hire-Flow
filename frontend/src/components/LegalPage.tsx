import Link from "next/link";

export type LegalSection = {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
};

export default function LegalPage({
  title,
  intro,
  sections,
  updated,
}: {
  title: string;
  intro: string;
  sections: LegalSection[];
  updated: string;
}) {
  return (
    <main className="min-h-screen bg-bg text-text transition-colors duration-200">
      <div className="mx-auto max-w-3xl px-6 py-16">
        <Link href="/" className="text-xs font-bold uppercase tracking-widest text-accent hover:underline">
          ← CareerZene
        </Link>
        <h1 className="mt-6 text-4xl font-display font-black tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-text-muted">Last updated: {updated}</p>
        <p className="mt-8 text-sm leading-relaxed text-text-muted">{intro}</p>

        <div className="mt-10 space-y-10">
          {sections.map((section, i) => (
            <section key={i}>
              <h2 className="text-lg font-bold text-text mb-3">{section.heading}</h2>
              {section.paragraphs?.map((p, j) => (
                <p key={j} className="mb-3 text-sm leading-relaxed text-text-muted">{p}</p>
              ))}
              {section.bullets && (
                <ul className="list-disc pl-5 space-y-2 text-sm leading-relaxed text-text-muted">
                  {section.bullets.map((b, j) => <li key={j}>{b}</li>)}
                </ul>
              )}
            </section>
          ))}
        </div>

        <div className="mt-16 border-t border-border pt-8 text-sm text-text-muted">
          <p>
            Questions? Contact us at{" "}
            <a href="mailto:support@careerzene.com" className="text-accent hover:underline">
              support@careerzene.com
            </a>
            .
          </p>
          <div className="mt-4 flex gap-6">
            <Link href="/privacy" className="hover:text-accent">Privacy Policy</Link>
            <Link href="/terms" className="hover:text-accent">Terms of Service</Link>
          </div>
        </div>
      </div>
    </main>
  );
}
