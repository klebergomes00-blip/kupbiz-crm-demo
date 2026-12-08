import { Dashboard } from "@/features/dashboard/dashboard";
import { requireMembership } from "@/features/auth/access";
export const metadata = { title: "Dashboard | K. Up Biz CRM" };
export default async function DashboardPage() {
  await requireMembership("dashboard");
  return <Dashboard />;
}
