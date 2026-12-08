export default function DiagnosticsLoading() {
  return (
    <div className="dd-page" role="status" aria-label="Carregando diagnóstico">
      <div className="dd-skeleton dd-skeleton-heading" />
      <div className="dd-skeleton dd-skeleton-panel" />
      <div className="dd-skeleton dd-skeleton-panel" />
      <span className="sr-only">Carregando dados do diagnóstico…</span>
    </div>
  );
}
