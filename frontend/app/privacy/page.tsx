import LegalPage from "@/components/LegalPage";

export const metadata = { title: "Privacy Policy | CareerZene" };

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated="November 27, 2026"
      intro="CareerZene helps you build, score and tailor resumes, prepare for interviews and track applications. This policy explains what data we collect, why we collect it, who processes it, and the choices you have."
      sections={[
        {
          heading: "1. Information you provide",
          paragraphs: [
            "When you create an account or use the Resume Builder, you may provide your name, email address, phone number, professional details, resume content, education and work history, skills, projects, certifications, job descriptions you paste, and notes or application data you enter.",
          ],
          bullets: [
            "Account and profile information (name, email, phone, profession, target role)",
            "Resume content you type, upload as PDF/DOCX, or import from LinkedIn/GitHub",
            "Job descriptions you paste for tailoring and match scoring",
            "Interview practice responses and reports",
            "HR contacts, application statuses and notes",
          ],
        },
        {
          heading: "2. Information from third-party profiles",
          paragraphs: [
            "If you choose to connect or import a profile, we may receive publicly available information from GitHub (profile details, repository names, descriptions, languages and links) and, where you paste it, LinkedIn profile text. We only request data that is needed to build your resume. We do not scrape private profile data.",
          ],
        },
        {
          heading: "3. How we use your information",
          bullets: [
            "To create, edit, score and tailor resumes and cover letters",
            "To generate AI suggestions based on your content and any job description you provide",
            "To provide mock interviews, skill-gap analysis, job matching and application tracking",
            "To operate, secure and improve the service",
          ],
        },
        {
          heading: "4. AI providers and data processing",
          paragraphs: [
            "We use third-party AI providers to process resume text and generate suggestions. Depending on availability, requests may be sent to Google Gemini, Groq, Cloudflare Workers AI or OpenRouter. Your resume text and any job description you paste may be included in those requests so the model can do the work you asked for. These providers process data under their own terms and privacy policies.",
          ],
        },
        {
          heading: "5. Storage and retention",
          paragraphs: [
            "Account and resume data are stored in a hosted PostgreSQL database. Parsed raw documents and caches may be stored in MongoDB and Redis. Uploaded files and generated exports are handled by the service and are not used for advertising. We retain your data while your account is active so you can return to your documents. You can delete your account from the Settings page, which removes your dependent records.",
          ],
        },
        {
          heading: "6. Sign-in and cookies",
          paragraphs: [
            "We support email/password sign-in and OAuth sign-in through Google and GitHub. When you sign in with Google or GitHub, we receive basic profile information such as your name, email address and public profile details. We use browser localStorage to keep you signed in and remember preferences; we do not use advertising cookies.",
          ],
        },
        {
          heading: "7. Your choices and rights",
          bullets: [
            "Access and edit your profile and resume data in the app",
            "Export your resumes as PDF or DOCX",
            "Delete your account and associated data from Settings",
            "Withdraw OAuth access in your Google or GitHub account settings",
          ],
        },
        {
          heading: "8. Children",
          paragraphs: [
            "CareerZene is not intended for children under 13. We do not knowingly collect personal information from children.",
          ],
        },
        {
          heading: "9. Changes to this policy",
          paragraphs: [
            "We may update this policy as the product evolves. Changes will be posted on this page with a new last-updated date.",
          ],
        },
      ]}
    />
  );
}
