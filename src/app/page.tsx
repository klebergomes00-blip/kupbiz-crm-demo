import { InviteCallback } from "@/features/auth/invite-callback";
export default function Home() {
  // O destino padrão do e-mail é a Site URL. Ler o fragmento antes de redirecionar.
  return <InviteCallback fallbackToDashboard />;
}
