import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  Activity,
  Assignee,
  Company,
  Contact,
  Duplicate,
  Interaction,
} from "./types";
import {
  escapeLike,
  pagination,
  LeadError,
  type CompanyInput,
  type Filters,
} from "./schemas";

export const companyColumns =
  "id,organization_id,name,website,industry,city,state,phone,whatsapp,email,instagram,notes,priority,commercial_status,owner_id,archived_at,created_at,updated_at,row_version";
export { LeadError } from "./schemas";
export function databaseError(
  error: { code?: string } | null,
  activityOperation?: "insert" | "update",
) {
  if (!error) return;
  if (activityOperation) {
    // Não registrar message/details/hint: podem conter dados do registro ou sessão.
    const code = /^(?:[0-9A-Z]{5}|PGRST\d{3})$/.test(error.code ?? "")
      ? error.code!
      : "UNKNOWN";
    console.error("[leads.activity] database_error", {
      operation: activityOperation,
      code,
    });
    const reason =
      code === "42501"
        ? "Acesso recusado pelo banco. Confirme a sessão e as permissões com o administrador."
        : code === "23503"
          ? "Não foi possível validar um vínculo da atividade. Atualize a página e confira o responsável."
          : [
                "42703",
                "42P01",
                "42883",
                "PGRST202",
                "PGRST204",
                "PGRST205",
              ].includes(code)
            ? "A estrutura de atividades está indisponível. Solicite ao administrador a conferência do schema e da Data API."
            : "Confira os dados e informe este código ao administrador.";
    throw new LeadError(`Falha ao salvar a atividade (${code}). ${reason}`);
  }
  if (
    ["42703", "42P01", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(
      error.code ?? "",
    )
  )
    throw new LeadError(
      "Ativação pendente: a estrutura de Empresas e Leads ainda não está disponível. O administrador deve revisar a migração 202611040001_leads.sql.",
    );
  if (error.code === "42501")
    throw new LeadError(
      "Sua sessão não tem permissão para esta operação. Atualize a página e confirme seu acesso.",
    );
  throw new LeadError(
    "Não foi possível concluir a operação. Verifique os dados e tente novamente.",
  );
}

// Toda operação recebe o tenant validado no servidor. O cliente utiliza o JWT do usuário e RLS.
export function leadRepository(db: SupabaseClient, org: string) {
  const table = (name: string) => db.from(name);
  async function company(id: string) {
    const { data, error } = await table("companies")
      .select(companyColumns)
      .eq("organization_id", org)
      .eq("id", id)
      .maybeSingle();
    databaseError(error);
    return data as Company | null;
  }
  async function assignees() {
    const { data, error } = await db.rpc("lead_assignees", {
      p_org: org,
      p_include_inactive: true,
    });
    databaseError(error);
    return (data ?? []) as Assignee[];
  }
  async function list(f: Filters) {
    let q = table("companies")
      .select(companyColumns, { count: "exact" })
      .eq("organization_id", org);
    if (f.q) q = q.ilike("search_text", `%${escapeLike(f.q.toLowerCase())}%`);
    if (f.status) q = q.eq("commercial_status", f.status);
    if (f.priority) q = q.eq("priority", f.priority);
    if (f.owner)
      q =
        f.owner === "none" ? q.is("owner_id", null) : q.eq("owner_id", f.owner);
    if (f.state) q = q.eq("state", f.state);
    if (f.city) q = q.ilike("city", `%${escapeLike(f.city)}%`);
    if (f.industry) q = q.ilike("industry", `%${escapeLike(f.industry)}%`);
    if (f.archived !== "all")
      q =
        f.archived === "active"
          ? q.is("archived_at", null)
          : q.not("archived_at", "is", null);
    const column =
      f.sort === "name"
        ? "name"
        : f.sort === "updated"
          ? "updated_at"
          : "created_at";
    const { from, to } = pagination(f.page, f.size, 0);
    const { data, error, count } = await q
      .order(column, { ascending: f.sort === "name" || f.sort === "oldest" })
      .order("id", { ascending: true })
      .range(from, to);
    databaseError(error);
    return { companies: (data ?? []) as Company[], count: count ?? 0 };
  }
  async function duplicates(input: CompanyInput, exclude?: string) {
    const matches = new Map<string, Duplicate>();
    const keys = ["name", "email", "website", "phone", "whatsapp"] as const;
    for (const key of keys) {
      if (!input[key]) continue;
      let q = table("companies")
        .select("id,name")
        .eq("organization_id", org)
        .ilike(key, escapeLike(input[key]!))
        .order("id")
        .limit(5);
      if (exclude) q = q.neq("id", exclude);
      const { data, error } = await q;
      databaseError(error);
      for (const row of data ?? []) matches.set(row.id, row as Duplicate);
    }
    return Array.from(matches.values());
  }
  async function create(
    input: CompanyInput,
    contact: Record<string, unknown> | null,
  ) {
    const { data, error } = await db.rpc("create_company_lead", {
      p_org: org,
      p_company: input,
      p_contact: contact,
    });
    databaseError(error);
    return data as string;
  }
  async function updateCompany(
    id: string,
    version: number,
    input: Partial<CompanyInput> & { archived_at?: string | null },
  ) {
    const { data, error } = await table("companies")
      .update(input)
      .eq("organization_id", org)
      .eq("id", id)
      .eq("row_version", version)
      .select("id");
    databaseError(error);
    if (!data?.length)
      throw new LeadError(
        "Registro indisponível ou atualizado por outra pessoa. Recarregue a página antes de tentar novamente.",
      );
  }
  async function detail(
    id: string,
    section: "contacts" | "interactions" | "activities",
    page: number,
  ) {
    const names = {
      contacts: "contacts",
      interactions: "lead_interactions",
      activities: "activities",
    };
    const columns = {
      contacts:
        "id,full_name,position,email,phone,whatsapp,notes,row_version,archived_at",
      interactions: "id,kind,summary,occurred_at,created_by,contact_id",
      activities:
        "id,title,description,due_at,completed_at,assigned_to,row_version",
    };
    const { data, error, count } = await table(names[section])
      .select(columns[section], { count: "exact" })
      .eq("organization_id", org)
      .eq("company_id", id)
      .order(section === "interactions" ? "occurred_at" : "created_at", {
        ascending: false,
      })
      .order("id")
      .range((page - 1) * 20, page * 20 - 1);
    databaseError(error);
    return {
      rows: (data ?? []) as unknown as (Contact | Interaction | Activity)[],
      count: count ?? 0,
    };
  }
  async function childCompany(
    tableName: "contacts" | "activities",
    id: string,
    companyId: string,
  ) {
    const { data, error } = await table(tableName)
      .select("id")
      .eq("organization_id", org)
      .eq("company_id", companyId)
      .eq("id", id)
      .maybeSingle();
    databaseError(error);
    return !!data;
  }
  async function saveChild(
    tableName: "contacts" | "activities",
    companyId: string,
    values: Record<string, unknown>,
    id?: string,
    version?: number,
  ) {
    const query = id
      ? table(tableName)
          .update(values)
          .eq("organization_id", org)
          .eq("company_id", companyId)
          .eq("id", id)
          .eq("row_version", version!)
      : table(tableName).insert({
          ...values,
          organization_id: org,
          company_id: companyId,
        });
    const { data, error } = await query.select("id");
    databaseError(
      error,
      tableName === "activities" ? (id ? "update" : "insert") : undefined,
    );
    if (!data?.length)
      throw new LeadError(
        "Registro indisponível ou atualizado. Recarregue a página.",
      );
  }
  async function interaction(
    companyId: string,
    values: Record<string, unknown>,
  ) {
    const { error } = await table("lead_interactions").insert({
      ...values,
      organization_id: org,
      company_id: companyId,
    });
    databaseError(error);
  }
  return {
    company,
    list,
    assignees,
    duplicates,
    create,
    updateCompany,
    detail,
    childCompany,
    saveChild,
    interaction,
  };
}
export type LeadRepository = ReturnType<typeof leadRepository>;
