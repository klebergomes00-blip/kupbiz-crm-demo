"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive } from "lucide-react";
import { GlassButton } from "@/components/ui/glass-button";
import { GlassModal } from "@/components/ui/glass-modal";
import { DiagnosticField } from "./fields";
import { mutateDiagnostic } from "./actions";

export function ArchiveDiagnostic({
  companyId,
  id,
  version,
}: {
  companyId: string;
  id: string;
  version: number;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [locked, setLocked] = useState(false);
  const [pending, startTransition] = useTransition();
  const busy = useRef(false);
  const router = useRouter();
  function archive() {
    if (busy.current || locked) return;
    if (!reason.trim()) {
      setMessage("Informe o motivo do arquivamento.");
      return;
    }
    busy.current = true;
    startTransition(async () => {
      try {
        const result = await mutateDiagnostic({
          action: "archive",
          company_id: companyId,
          id,
          row_version: version,
          payload: { archive_reason: reason },
        });
        if (result.success) {
          setLocked(true);
          setOpen(false);
          router.refresh();
        } else {
          setMessage(result.message);
          if (result.code !== "VALIDATION") setLocked(true);
        }
      } catch {
        setLocked(true);
        setMessage(
          "Não foi possível confirmar a resposta. Recarregue antes de tentar novamente.",
        );
      } finally {
        busy.current = false;
      }
    });
  }
  return (
    <>
      <GlassButton
        type="button"
        variant="outline"
        disabled={pending || locked}
        onClick={() => setOpen(true)}
      >
        <Archive size={15} /> Arquivar
      </GlassButton>
      <GlassModal
        open={open}
        onOpenChange={(v) => {
          if (!pending) setOpen(v);
        }}
        title="Arquivar diagnóstico"
        description="Somente a versão já salva será arquivada. Salve antes de arquivar se houver alterações pendentes no editor. O histórico será preservado; esta versão não oferece desarquivamento."
      >
        <form
          method="post"
          onSubmit={(e) => {
            e.preventDefault();
            archive();
          }}
          noValidate
        >
          <fieldset className="dd-form-body" disabled={pending || locked}>
            <DiagnosticField
              label="Motivo do arquivamento"
              name="archive_reason"
              value={reason}
              onChange={setReason}
              maxLength={1000}
              required
              type="textarea"
            />
          </fieldset>
          {message && (
            <p className="dd-error" role="alert">
              {message}
            </p>
          )}
          <div className="dd-modal-actions">
            <GlassButton
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setOpen(false)}
            >
              Cancelar
            </GlassButton>
            <GlassButton type="submit" disabled={pending || locked}>
              {pending ? "Arquivando…" : "Confirmar arquivamento"}
            </GlassButton>
          </div>
          {locked && (
            <GlassButton
              type="button"
              variant="outline"
              onClick={() => window.location.reload()}
            >
              Recarregar diagnóstico
            </GlassButton>
          )}
        </form>
      </GlassModal>
    </>
  );
}
