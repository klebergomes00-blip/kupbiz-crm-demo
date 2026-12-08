import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { PlacesError } from "../../src/features/google-places/schemas";

export type PlacesIdentity = {
  userId: string;
  organizationId: string;
  companyId: string;
};
type Ticket = PlacesIdentity & { ids: string[]; expires: number };
// Apenas contadores, hashes de consultas próprias e place IDs. Nunca respostas Google.
export function createPlacesGuards(now = Date.now) {
  const users = new Map<
    string,
    {
      count: number;
      expires: number;
      next: number;
      busy: boolean;
      recent: Map<string, number>;
    }
  >();
  const tickets = new Map<string, Ticket>();
  let daily = { start: now(), count: 0 };
  return {
    reserve(
      identity: PlacesIdentity,
      operation: "search" | "details",
      value: string,
    ) {
      const time = now();
      for (const [key, row] of users)
        if (row.expires <= time && !row.busy) users.delete(key);
      for (const [key, row] of tickets)
        if (row.expires <= time) tickets.delete(key);
      if (time - daily.start >= 86400000) daily = { start: time, count: 0 };
      // Limite por usuário, não por organização/sessão: trocar tenant não contorna o orçamento.
      const row = users.get(identity.userId) ?? {
        count: 0,
        expires: time + 3600000,
        next: 0,
        busy: false,
        recent: new Map<string, number>(),
      };
      const fingerprint = createHash("sha256")
        .update(
          `${operation}:${identity.companyId}:${value.normalize("NFKC").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim()}`,
        )
        .digest("hex");
      for (const [hash, until] of row.recent)
        if (until <= time) row.recent.delete(hash);
      if (row.busy || (row.recent.get(fingerprint) ?? 0) > time)
        throw new PlacesError(
          "DUPLICATE",
          "Esta consulta já está em andamento ou foi realizada recentemente. Aguarde um minuto para repeti-la.",
        );
      if (
        row.next > time ||
        row.count >= 20 ||
        daily.count >= 100 ||
        (users.size >= 1000 && !users.has(identity.userId))
      )
        throw new PlacesError(
          "RATE_LIMIT",
          "Limite de consultas atingido. Aguarde antes de consultar novamente.",
        );
      row.count++;
      row.busy = true;
      row.next = time + 5000;
      row.recent.set(fingerprint, time + 60000);
      users.set(identity.userId, row);
      daily.count++;
      return () => {
        row.busy = false;
      };
    },
    issue(identity: PlacesIdentity, ids: string[]) {
      for (const [key, row] of tickets)
        if (row.expires <= now()) tickets.delete(key);
      if (tickets.size >= 1000)
        throw new PlacesError(
          "RATE_LIMIT",
          "Não é possível confirmar outra busca agora. Aguarde e pesquise novamente.",
        );
      const token = randomUUID();
      tickets.set(token, {
        ...identity,
        ids: ids.slice(0, 5),
        expires: now() + 600000,
      });
      return token;
    },
    confirm(identity: PlacesIdentity, token: string, id: string) {
      const row = tickets.get(token);
      if (
        !row ||
        row.expires <= now() ||
        row.userId !== identity.userId ||
        row.organizationId !== identity.organizationId ||
        row.companyId !== identity.companyId ||
        !row.ids.includes(id)
      )
        throw new PlacesError(
          "CONFIRMATION_REQUIRED",
          "Faça uma nova busca e confirme manualmente uma das correspondências apresentadas.",
        );
    },
  };
}
