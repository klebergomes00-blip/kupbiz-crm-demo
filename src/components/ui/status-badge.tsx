import { cn } from "@/lib/utils";
export function StatusBadge({
  tone = "neutral",
  size = "default",
  className,
  ...props
}: React.ComponentProps<"span"> & {
  tone?: "neutral" | "blue" | "success" | "warning" | "danger";
  size?: "default" | "small";
}) {
  return (
    <span
      className={cn(
        "status-badge",
        `badge-${tone}`,
        size === "small" && "badge-small",
        className,
      )}
      {...props}
    />
  );
}
