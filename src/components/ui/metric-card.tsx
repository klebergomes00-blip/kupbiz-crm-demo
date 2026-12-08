import { ArrowUpRight, Info, type LucideIcon } from "lucide-react";
import { GlassCard } from "./glass-surface";
import { StatusBadge } from "./status-badge";
import { PremiumTooltip } from "./premium-tooltip";
export function MetricCard({
  label,
  value,
  delta,
  detail,
  icon: Icon,
  index = 0,
}: {
  label: string;
  value: string;
  delta: string;
  detail: string;
  icon: LucideIcon;
  index?: number;
}) {
  return (
    <GlassCard
      interactive
      className="metric-card"
      style={{ animationDelay: `${index * 45}ms` }}
    >
      <div className="metric-top">
        <span className="metric-icon">
          <Icon size={19} />
        </span>
        <PremiumTooltip content="Indicador demonstrativo. Ainda não representa dados reais da organização.">
          <button
            type="button"
            className="info-button"
            aria-label={`Sobre ${label}`}
          >
            <Info size={15} />
          </button>
        </PremiumTooltip>
      </div>
      <p className="metric-label">{label}</p>
      <strong className="metric-value">{value}</strong>
      <div className="metric-bottom">
        <StatusBadge tone="success" size="small">
          <ArrowUpRight size={12} />
          {delta}
        </StatusBadge>
        <small>{detail}</small>
      </div>
      <div className="metric-spark" aria-hidden="true">
        <svg viewBox="0 0 120 24">
          <path
            d="M0 22 L14 18 L27 20 L40 11 L54 14 L66 9 L78 12 L93 5 L105 8 L120 1"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
      </div>
    </GlassCard>
  );
}
