"use client";
import { useState } from "react";
import { Info } from "lucide-react";
import { GlassModal } from "@/components/ui/glass-modal";
import { GlassButton } from "@/components/ui/glass-button";
export function DashboardInfo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <GlassButton variant="ghost" onClick={() => setOpen(true)}>
        <Info size={15} /> Sobre os indicadores
      </GlassButton>
      <GlassModal
        open={open}
        onOpenChange={setOpen}
        title="Uma prévia da sua visão estratégica"
        description="Os indicadores deste dashboard são demonstrativos."
      >
        <p>
          Receita, leads, clientes, projetos, oportunidades e agenda usam
          exemplos ilustrativos. A conexão desses indicadores aos registros
          reais será feita nas próximas etapas.
        </p>
        <p>
          O acesso ao workspace continua protegido pela autenticação e pelas
          permissões da organização.
        </p>
        <GlassButton onClick={() => setOpen(false)}>Entendi</GlassButton>
      </GlassModal>
    </>
  );
}
