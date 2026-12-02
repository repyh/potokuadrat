import { redirect } from "next/navigation";

export default function AdminDrivePage() {
  redirect("/admin/settings?tab=integrations");
}
