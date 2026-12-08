import { AppShell } from "@/components/layout/app-shell";
import { requireMembership } from "@/features/auth/access";
export const dynamic = "force-dynamic";
export default async function CrmLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireMembership();
  return <AppShell configured={true}>{children}</AppShell>;
}
