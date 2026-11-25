"use client";

import DashboardLayout from "@/components/DashboardLayout";
import ResumeStudio from "@/components/Resume/ResumeStudio";

// Sidebar stays, but the studio gets the full width of the content area.
export default function ResumePage() {
  return (
    <DashboardLayout title="Resume Builder" fullWidth>
      <ResumeStudio />
    </DashboardLayout>
  );
}
