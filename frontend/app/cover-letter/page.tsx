"use client";

import DashboardLayout from "@/components/DashboardLayout";
import CoverLetterStudio from "@/components/CoverLetterStudio";

export default function CoverLetterPage() {
  return (
    <DashboardLayout title="Cover Letter" fullWidth>
      <CoverLetterStudio />
    </DashboardLayout>
  );
}
