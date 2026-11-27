import LegalPage from "@/components/LegalPage";

export const metadata = { title: "Terms of Service | CareerZene" };

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      updated="November 27, 2026"
      intro="These terms govern your use of CareerZene. By creating an account or using the service, you agree to them. If you do not agree, please do not use the service."
      sections={[
        {
          heading: "1. The service",
          paragraphs: [
            "CareerZene provides tools to create, edit, score and tailor resumes, generate cover letters, practice interviews, analyse skill gaps, discover jobs and track applications. Some features use artificial intelligence to draft or improve text based on information you provide.",
          ],
        },
        {
          heading: "2. Your account",
          bullets: [
            "You must provide accurate information and keep your account credentials secure",
            "You are responsible for activity that happens under your account",
            "You may sign out or delete your account at any time from Settings",
          ],
        },
        {
          heading: "3. Your content and ownership",
          paragraphs: [
            "You retain ownership of the resumes, profile details, job descriptions and other content you provide. You grant us a limited licence to process that content only to operate and improve the features you use, including sending it to AI providers for the purpose of generating the suggestions you request.",
          ],
        },
        {
          heading: "4. AI-generated content — important",
          paragraphs: [
            "Resume drafts, scores, match percentages and suggestions are generated automatically and may be inaccurate or incomplete. They are a starting point, not professional advice. Always review and verify every detail before submitting a resume or application to an employer. Do not rely on CareerZene for factual claims about your experience.",
          ],
          bullets: [
            "Never invent employers, dates, degrees, metrics or credentials in your resume",
            "Match scores are estimates based on keyword and content analysis, not a guarantee of how an employer or ATS will evaluate you",
            "We do not guarantee an interview, offer, job placement or any particular outcome",
          ],
        },
        {
          heading: "5. Acceptable use",
          bullets: [
            "Do not use the service to create misleading documents, impersonate others or submit false information to employers",
            "Do not attempt to scrape, overload or disrupt the service or its providers",
            "Do not upload content you do not have the right to use",
          ],
        },
        {
          heading: "6. Third-party services",
          paragraphs: [
            "The service integrates with third parties including Google, GitHub, AI model providers and job data sources. Their terms and privacy policies apply to your use of those services. We are not responsible for their content or availability.",
          ],
        },
        {
          heading: "7. Availability and changes",
          paragraphs: [
            "We may add, change or remove features, and may experience downtime. We aim to keep the service available but do not guarantee uninterrupted access. We may update these terms; the current version will always be posted here.",
          ],
        },
        {
          heading: "8. Limitation of liability",
          paragraphs: [
            "To the maximum extent permitted by law, CareerZene is not liable for indirect or consequential losses arising from use of the service, including rejected applications or employment decisions made by third parties.",
          ],
        },
        {
          heading: "9. Contact",
          paragraphs: [
            "Questions about these terms can be sent to support@careerzene.com.",
          ],
        },
      ]}
    />
  );
}
