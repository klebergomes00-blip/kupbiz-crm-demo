import { cn } from "@/lib/utils";
export function SectionHeader({
  title,
  description,
  eyebrow,
  actions,
  level = 2,
  className,
  id,
}: {
  title: React.ReactNode;
  description?: string;
  eyebrow?: string;
  actions?: React.ReactNode;
  level?: 1 | 2;
  className?: string;
  id?: string;
}) {
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <div
      className={cn(
        "section-header",
        level === 1 && "section-header-page",
        className,
      )}
    >
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <Heading id={id}>{title}</Heading>
        {description && <p className="section-description">{description}</p>}
      </div>
      {actions && <div className="section-actions">{actions}</div>}
    </div>
  );
}
