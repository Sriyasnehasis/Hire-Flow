"use client";

import DashboardLayout from "@/components/DashboardLayout";
import JobBoard from "@/components/JobBoard";

export default function JobsPage() {
  return (
    <DashboardLayout title="Jobs" fullWidth>
      <JobBoard />
    </DashboardLayout>
  );
}
