import { cn } from "@/lib/utils";

type SurfaceVariant = "default" | "accent" | "solid";
export function GlassCard({
  variant = "default",
  interactive = false,
  className,
  ...props
}: React.ComponentProps<"article"> & {
  variant?: SurfaceVariant;
  interactive?: boolean;
}) {
  return (
    <article
      className={cn(
        "glass-card",
        `surface-${variant}`,
        interactive && "surface-interactive",
        className,
      )}
      {...props}
    />
  );
}
export function GlassPanel({
  variant = "default",
  className,
  ...props
}: React.ComponentProps<"section"> & { variant?: SurfaceVariant }) {
  return (
    <section
      className={cn("panel glass-panel", `surface-${variant}`, className)}
      {...props}
    />
  );
}
