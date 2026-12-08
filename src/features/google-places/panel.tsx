"use client";
import Image from "next/image";
import { useRef, useState, useTransition } from "react";
import { Search, RefreshCw } from "lucide-react";
import { GlassPanel } from "@/components/ui/glass-surface";
import { GlassButton } from "@/components/ui/glass-button";
import { GlassInput } from "@/components/ui/glass-input";
import { searchGooglePlaces, getGooglePlaceDetails } from "./actions";
import type {
  Candidate,
  SearchResult,
  DetailsResult,
  Attribution,
} from "./schemas";

function Source({
  at,
  attributions = [],
}: {
  at: string;
  attributions?: Attribution[];
}) {
  return (
    <footer className="gp-source">
      <Image
        src="/attribution/google-maps-white.svg"
        alt="Google Maps"
        width={98}
        height={18}
        unoptimized
        className="gp-logo"
      />
      <span>
        Consulta em {new Date(at).toLocaleString("pt-BR")} · horário do
        dispositivo
      </span>
      {attributions.map((a, i) =>
        a.uri ? (
          <a key={i} href={a.uri} target="_blank" rel="noopener noreferrer">
            {a.provider}
          </a>
        ) : (
          <span key={i}>{a.provider}</span>
        ),
      )}
    </footer>
  );
}
export function GooglePlacesPanel({
  company,
  availability,
}: {
  company: {
    id: string;
    name: string;
    city: string | null;
    state: string | null;
    archived: boolean;
  };
  availability: {
    enabled: boolean;
    message: string;
    termsUrl: string | null;
    privacyUrl: string | null;
  };
}) {
  const [name, setName] = useState(company.name);
  const [location, setLocation] = useState(
    [company.city, company.state].filter(Boolean).join(", "),
  );
  const [search, setSearch] = useState<SearchResult | null>(null);
  const [selected, setSelected] = useState("");
  const [details, setDetails] = useState<DetailsResult | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const busy = useRef(false);
  const disabled = !availability.enabled || company.archived;
  function run(operation: "search" | "details") {
    if (busy.current || disabled) return;
    if (operation === "details" && (!selected || !search)) {
      setError(
        "Selecione manualmente uma empresa antes de consultar os detalhes.",
      );
      return;
    }
    busy.current = true;
    setError("");
    setDetails(null);
    if (operation === "search") {
      setSearch(null);
      setSelected("");
    }
    startTransition(async () => {
      try {
        if (operation === "search") {
          const result = await searchGooglePlaces({
            company_id: company.id,
            name,
            location,
          });
          if (result.success) setSearch(result.data);
          else setError(result.message);
        } else {
          const result = await getGooglePlaceDetails({
            company_id: company.id,
            place_id: selected,
            selection_token: search!.selectionToken,
            confirmed: true,
          });
          if (result.success) setDetails(result.data);
          else setError(result.message);
        }
      } catch {
        setError(
          "Não foi possível confirmar a consulta. Verifique sua sessão e tente mais tarde. Não houve repetição automática.",
        );
      } finally {
        busy.current = false;
      }
    });
  }
  const publicStatus = (status: string | null) =>
    ({
      OPERATIONAL: "Em operação",
      CLOSED_TEMPORARILY: "Fechado temporariamente",
      CLOSED_PERMANENTLY: "Fechado permanentemente",
    })[status ?? ""] ?? "Não informado pelo Google";
  return (
    <GlassPanel
      variant="solid"
      className="gp-panel"
      aria-labelledby="google-data-heading"
    >
      <div className="gp-heading">
        <div>
          <p className="eyebrow">CONSULTA PÚBLICA SOB DEMANDA</p>
          <h2 id="google-data-heading">Dados do Google</h2>
        </div>
        <span className="gp-label">Places API (New)</span>
      </div>
      <p>
        Consulte possíveis correspondências e confirme a unidade correta. Os
        dados exibidos não substituem os registros do CRM nem atribuem notas ao
        diagnóstico.
      </p>
      <p className="gp-notice" role="status">
        {company.archived
          ? "Empresa arquivada: novas consultas indisponíveis."
          : availability.message}
      </p>
      <form
        method="post"
        onSubmit={(e) => {
          e.preventDefault();
          run("search");
        }}
        aria-label="Buscar empresa no Google"
      >
        <fieldset disabled={disabled || pending} className="gp-search">
          <label htmlFor="gp-name">
            Nome comercial
            <GlassInput
              id="gp-name"
              name="name"
              required
              minLength={2}
              maxLength={160}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setSelected("");
                setSearch(null);
                setDetails(null);
              }}
            />
          </label>
          <label htmlFor="gp-location">
            Cidade e estado
            <GlassInput
              id="gp-location"
              name="location"
              required
              minLength={2}
              maxLength={160}
              value={location}
              onChange={(e) => {
                setLocation(e.target.value);
                setSelected("");
                setSearch(null);
                setDetails(null);
              }}
            />
          </label>
          <GlassButton type="submit">
            <Search size={16} />
            {pending ? "Consultando…" : "Buscar no Google"}
          </GlassButton>
        </fieldset>
      </form>
      <p className="gp-hint">
        A busca e os detalhes são consultas separadas que podem gerar cobrança.
        Nenhuma consulta é feita ao abrir esta página.
      </p>
      {error && (
        <p className="gp-error" role="alert">
          {error}
        </p>
      )}
      {search && (
        <section className="gp-results" aria-label="Possíveis correspondências">
          <h3>Confirme a correspondência</h3>
          <p>
            Nomes semelhantes podem representar empresas ou unidades diferentes.
            Nenhuma opção é selecionada automaticamente.
          </p>
          {!search.candidates.length ? (
            <p role="status">
              Nenhuma correspondência encontrada neste escopo. Isso não comprova
              ausência de perfil no Google; revise nome e localização.
            </p>
          ) : (
            <>
              <fieldset disabled={pending}>
                <legend>Selecione manualmente a empresa correta</legend>
                {search.candidates.map((candidate: Candidate) => (
                  <label className="gp-candidate" key={candidate.placeId}>
                    <input
                      type="radio"
                      name="google-candidate"
                      value={candidate.placeId}
                      checked={selected === candidate.placeId}
                      onChange={() => {
                        setSelected(candidate.placeId);
                        setDetails(null);
                        setError("");
                      }}
                    />
                    <span>
                      <strong>
                        {candidate.name || "Nome não informado pelo Google"}
                      </strong>
                      <span>
                        {candidate.address ||
                          "Endereço não informado pelo Google"}
                      </span>
                      <small>place_id: {candidate.placeId}</small>
                      {candidate.attributions.map((a, i) =>
                        a.uri ? (
                          <a
                            key={i}
                            href={a.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {a.provider}
                          </a>
                        ) : (
                          <span key={i}>{a.provider}</span>
                        ),
                      )}
                    </span>
                  </label>
                ))}
              </fieldset>
              <GlassButton
                type="button"
                variant="outline"
                disabled={!selected || pending}
                onClick={() => run("details")}
              >
                Confirmar empresa e consultar detalhes
              </GlassButton>
            </>
          )}
          <Source at={search.queriedAt} />
        </section>
      )}
      {details && (
        <section
          className="gp-details"
          aria-label="Detalhes públicos do Google"
        >
          <div className="gp-heading">
            <h3>{details.place.name || "Nome não informado pelo Google"}</h3>
            <GlassButton
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => run("search")}
            >
              <RefreshCw size={15} />
              Atualizar consulta (novo ciclo)
            </GlassButton>
          </div>
          <dl className="gp-data">
            {Object.entries({
              place_id: details.place.placeId,
              Endereço: details.place.address,
              "Categoria principal": details.place.category,
              "Telefone público": details.place.phone,
              "Nota média no Google":
                details.place.rating === null
                  ? null
                  : `${details.place.rating.toLocaleString("pt-BR")} / 5`,
              "Quantidade total de avaliações":
                details.place.ratingCount?.toLocaleString("pt-BR") ?? null,
              "Status comercial": publicStatus(details.place.businessStatus),
            }).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value ?? "Não informado pelo Google"}</dd>
              </div>
            ))}
          </dl>
          <p>
            Website publicado:{" "}
            {details.place.website ? (
              <a
                href={details.place.website}
                target="_blank"
                rel="noopener noreferrer"
              >
                {details.place.website}
              </a>
            ) : (
              "Não informado pelo Google"
            )}
          </p>
          <div>
            <h4>Horários publicados</h4>
            {details.place.hours.length ? (
              <ul>
                {details.place.hours.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            ) : (
              <p>
                Não informados pelo Google. Não é possível concluir se a empresa
                está aberta agora.
              </p>
            )}
          </div>
          {details.place.mapsUrl && (
            <a
              href={details.place.mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Abrir local no Google Maps
            </a>
          )}
          <p className="gp-hint">
            Dados públicos podem estar ausentes ou desatualizados. A nota do
            Google é uma avaliação pública do local, independente da pontuação
            do Diagnóstico Digital.
          </p>
          <Source
            at={details.queriedAt}
            attributions={details.place.attributions}
          />
        </section>
      )}
      {availability.termsUrl && availability.privacyUrl && (
        <p className="gp-hint">
          <a
            href={availability.termsUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Termos de uso da aplicação
          </a>{" "}
          ·{" "}
          <a
            href={availability.privacyUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Política de privacidade
          </a>
        </p>
      )}
      <p className="gp-hint">
        Cada nova busca reserva um ciclo (uma busca e um detalhe). Atualizar
        exige nova busca e confirmação; detalhes não são repetidos no mesmo
        ciclo. Reservas com erro ou sem resposta não são devolvidas
        automaticamente.
      </p>
      <p className="gp-hint">
        Esta consulta não salva dados do Google, não altera a empresa e não
        preenche o Diagnóstico Digital. O vínculo não é mantido ao sair da
        página.
      </p>
    </GlassPanel>
  );
}
