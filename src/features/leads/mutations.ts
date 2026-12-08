import {
  activitySchema,
  companySchema,
  contactSchema,
  interactionSchema,
  idSchema,
  versionSchema,
  LeadError,
} from "./schemas";
import type { LeadRepository } from "./repository";
import type { LeadState } from "./types";
type Context = { role: string; repo: LeadRepository };
export async function executeLeadMutation(
  context: () => Promise<Context>,
  form: FormData,
): Promise<LeadState & { destination?: string }> {
  // Invocado novamente a cada requisição, inclusive POST direto sem interface.
  const { role, repo } = await context();
  if (!["administrador", "gestor", "comercial"].includes(role))
    return { message: "Você não tem permissão para gerenciar leads." };
  const raw = Object.fromEntries(form.entries());
  const intent = raw.intent;
  const activityIntent = ["activity", "complete", "reopen"].includes(
    String(intent),
  );
  let activityPhase = "company";
  const edit = intent === "company-update";
  try {
    if (intent === "company-create" || edit) {
      const parsed = companySchema.safeParse(raw);
      if (!parsed.success)
        return {
          message: "Revise os campos indicados.",
          fields: parsed.error.flatten().fieldErrors,
        };
      const id = edit ? idSchema.parse(raw.id) : undefined;
      const version = edit ? versionSchema.parse(raw.row_version) : undefined;
      if (id && !(await repo.company(id)))
        throw new LeadError("Registro indisponível.");
      const input = parsed.data;
      if (input.owner_id) {
        const owners = await repo.assignees();
        const prior = id ? await repo.company(id) : null;
        if (
          prior?.owner_id !== input.owner_id &&
          !owners.some((m) => m.user_id === input.owner_id && m.active)
        )
          throw new LeadError(
            "Escolha um responsável ativo desta organização.",
          );
      }
      const duplicates = await repo.duplicates(input, id);
      if (duplicates.length && raw.confirm_duplicates !== "yes")
        return {
          message:
            "Possíveis duplicidades encontradas. Consulte os registros ou confirme o cadastro separado.",
          duplicates,
        };
      let contact = null;
      if (
        !edit &&
        ["full_name", "position", "email", "phone", "whatsapp", "notes"].some(
          (k) => raw[`contact_${k}`],
        )
      ) {
        const parsedContact = contactSchema.safeParse(
          Object.fromEntries(
            [
              "full_name",
              "position",
              "email",
              "phone",
              "whatsapp",
              "notes",
            ].map((k) => [k, raw[`contact_${k}`] ?? ""]),
          ),
        );
        if (!parsedContact.success)
          return {
            message: "Revise o contato inicial.",
            fields: Object.fromEntries(
              Object.entries(parsedContact.error.flatten().fieldErrors).map(
                ([k, v]) => [`contact_${k}`, v ?? []],
              ),
            ),
          };
        contact = parsedContact.data;
      }
      if (id) await repo.updateCompany(id, version!, input);
      const saved = id ?? (await repo.create(input, contact));
      return {
        message: "Empresa salva com sucesso.",
        success: true,
        destination: `/leads/${saved}?saved=1`,
      };
    }
    const companyId = idSchema.parse(raw.company_id);
    if (!(await repo.company(companyId)))
      throw new LeadError("Empresa indisponível.");
    const id = raw.id ? idSchema.parse(raw.id) : undefined;
    const version = id ? versionSchema.parse(raw.row_version) : undefined;
    if (intent === "archive" || intent === "restore") {
      await repo.updateCompany(
        companyId,
        versionSchema.parse(raw.row_version),
        { archived_at: intent === "archive" ? new Date().toISOString() : null },
      );
    } else if (intent === "contact") {
      const parsed = contactSchema.safeParse(raw);
      if (!parsed.success)
        return {
          message: "Revise o contato.",
          fields: parsed.error.flatten().fieldErrors,
        };
      await repo.saveChild("contacts", companyId, parsed.data, id, version);
    } else if (intent === "activity") {
      activityPhase = "validation";
      const parsed = activitySchema.safeParse(raw);
      if (!parsed.success)
        return {
          message: "Revise a atividade.",
          fields: parsed.error.flatten().fieldErrors,
        };
      if (
        parsed.data.assigned_to &&
        !(await repo.assignees()).some(
          (m) => m.user_id === parsed.data.assigned_to && m.active,
        )
      )
        throw new LeadError("Escolha um responsável ativo.");
      activityPhase = "persistence";
      await repo.saveChild("activities", companyId, parsed.data, id, version);
    } else if (intent === "complete" || intent === "reopen") {
      activityPhase = "persistence";
      if (!id) throw new LeadError("Atividade inválida.");
      await repo.saveChild(
        "activities",
        companyId,
        {
          completed_at: intent === "complete" ? new Date().toISOString() : null,
        },
        id,
        version,
      );
    } else if (intent === "interaction") {
      const parsed = interactionSchema.safeParse(raw);
      if (!parsed.success)
        return {
          message: "Revise a interação.",
          fields: parsed.error.flatten().fieldErrors,
        };
      if (
        parsed.data.contact_id &&
        !(await repo.childCompany(
          "contacts",
          parsed.data.contact_id,
          companyId,
        ))
      )
        throw new LeadError("Contato indisponível nesta empresa.");
      await repo.interaction(companyId, parsed.data);
    } else return { message: "Operação inválida." };
    return { message: "Alteração salva com sucesso.", success: true };
  } catch (error) {
    if (activityIntent)
      console.error("[leads.activity] mutation_failed", {
        phase: activityPhase,
        category: error instanceof LeadError ? "controlled" : "unexpected",
      });
    return {
      message:
        error instanceof LeadError
          ? error.message
          : "Não foi possível salvar. Confira os dados, atualize a página e tente novamente.",
    };
  }
}
