import { cn } from "@/lib/utils";
export function GlassInput({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"input"> & { variant?: "default" | "quiet" }) {
  return (
    <input
      className={cn(
        "glass-input",
        variant === "quiet" && "input-quiet",
        className,
      )}
      {...props}
    />
  );
}
