import { redirect } from "next/navigation";

export default function AdminSettingsAuditPage() {
  redirect("/admin/settings?tab=audit-log");
}
