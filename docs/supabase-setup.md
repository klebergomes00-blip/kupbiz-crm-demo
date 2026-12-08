# Conectar um projeto Supabase de desenvolvimento

## Limites

O aplicativo não usa `service_role`, chave secret ou senha de PostgreSQL. Clientes browser e servidor usam a chave publishable com a sessão do usuário. O bootstrap administrativo é uma operação exclusiva do operador do banco. Nunca exponha o schema `private` pela Data API nem conceda execução das funções privadas ao público.

Nenhuma migração foi aplicada remotamente. Os testes usam PostgreSQL embarcado PGlite com um contrato mínimo de `auth.users` e `auth.uid()`, sem o serviço Auth, PostgREST ou SMTP. A validação completa no Supabase de desenvolvimento continua necessária.

## 1. Configuração externa

1. Escolha um projeto Supabase **exclusivamente de desenvolvimento**, inicialmente vazio, e confirme que não contém dados de produção.
2. Copie `.env.example` para `.env.local`. Preencha `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` com os valores reais. O arquivo local é ignorado pelo Git. Reinicie o servidor após mudar variáveis.
3. No painel Auth, habilite e-mail/senha, **desabilite novos cadastros públicos** e mantenha confirmação de e-mail habilitada. Configure regras de senha (mínimo 12 caracteres), limitação de tentativas e expiração dos links.
4. Mantenha o template padrão **Invite user**, que usa `{{ .ConfirmationURL }}`. Ele é compatível com a ponte de sessão implementada no CRM. Não é necessário personalizar o template para o fluxo atual.
5. Configure Site URL como `http://127.0.0.1:3000` (origem raiz) e inclua `http://127.0.0.1:3000/auth/confirm` na lista de redirecionamentos permitidos. Use sempre a mesma origem para cookies. O convite do painel que não define `redirectTo` usa a Site URL; um convite futuro via API pode indicar explicitamente `/auth/confirm`. Não redirecione o convite padrão diretamente a `/definir-senha`, `/dashboard` ou outra página privada: a sessão ainda não está nos cookies.
6. Sem SMTP próprio, o remetente padrão do Supabase é destinado a testes: envia somente a endereços de membros da **equipe da plataforma Supabase**, não a qualquer membro do CRM, com limite atualmente de 2 e-mails por hora. Confirme a elegibilidade do destinatário de teste. Para convidar colaboradores fora dessa equipe, configure SMTP próprio antes do envio. Não conceda acesso à plataforma Supabase apenas para contornar essa limitação.

### Como funciona o convite padrão com SSR

O link padrão verifica o convite no Supabase e retorna `#access_token=...&refresh_token=...&type=invite`. Fragmentos não chegam ao servidor. Por isso `/` recebe o fragmento no navegador antes de qualquer redirecionamento; `/auth/confirm` também aceita esse retorno. Sem fragmento na raiz, o navegador segue normalmente para `/dashboard`.

O callback remove fragmento e query da barra/histórico e mantém os tokens apenas no estado/formulário em memória. Não usa localStorage, parâmetros de redirecionamento ou logs para transportá-los. O usuário clica em **Verificar convite**; uma Server Action verifica o access token com `getUser` no Auth e exibe o e-mail confirmado. Somente ao clicar em **Confirmar esta conta** a ação valida novamente a identidade, valida o refresh token via `refreshSession` e revalida a identidade resultante via `getUser`. Um par de tokens de usuários diferentes é rejeitado.

Os cookies SSR são acumulados em buffer e só são gravados depois de todas as verificações. O callback não muda o cliente global para fluxo implicit, não usa `getSession` como prova de identidade e não concede organização, papel ou Administrador. Após estabelecer a sessão, redireciona para `/definir-senha`, cuja página e ação exigem identidade convidada e e-mail confirmado. Depois da senha, `/acesso` continua exigindo bootstrap autorizado ou convite da organização.

Essa ponte exige JavaScript. Os tokens são credenciais de sessão: evite ferramentas de analytics/replay nessas páginas e não registre corpos de Server Actions em observabilidade. Links padrão podem ser consumidos por scanners de e-mail **no endpoint do Supabase**, antes de chegar ao CRM; a confirmação local não impede esse consumo anterior. Nesse caso será necessário um novo convite autorizado.

### Template personalizado opcional

Se futuramente houver SMTP próprio e personalização habilitada, a rota existente continua aceitando `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}`. Nesse modo, a verificação `verifyOtp(type: invite)` ocorre somente no POST da confirmação, sem consumo pelo GET do aplicativo. Evite registrar query strings desse caminho. Não misture o token_hash com tokens de sessão em um mesmo link.

## 2. Aplicação das migrações — somente após revisão e autorização

Os arquivos em `supabase/migrations` devem ser aplicados **na ordem do nome**, como operador `postgres` proprietário das tabelas/funções. Cada arquivo contém transação. Não modificar uma migração depois de aplicada; evoluir com uma nova migração.

Para desenvolvimento remoto, o operador pode executar o conteúdo de cada arquivo no SQL Editor do projeto de desenvolvimento após conferir a URL e o projeto selecionado. Alternativamente, use a Supabase CLI com fluxo de migrações revisado para seu ambiente. Não apontar comandos de migração ao projeto de produção.

Para Supabase local completo, instale a CLI oficial e Docker, execute `supabase init` uma vez para criar a configuração local, depois `supabase start` e `supabase migration up --local`. Este repositório não instala nem inicia Docker e não inclui credenciais ou vínculo com projeto remoto. Não usar `db reset` contra dados que precisam ser preservados.

## 3. Primeiro administrador

1. Após autorização, pelo painel Auth de desenvolvimento, o operador convida o proprietário da agência. Nenhuma conta é criada pelo aplicativo. No template padrão, o usuário abre o link, verifica o e-mail exibido pelo CRM, confirma a conta e define sua senha em `/definir-senha`.
2. Confirme no painel o UUID e o e-mail confirmado do proprietário. Não use `user_metadata` para definir papéis.
3. Como operador `postgres`, execute `private.bootstrap_organization(nome_da_agencia, uuid_do_usuario_confirmado)` com os dados reais, em uma chamada SQL revisada. A função cria organização, associação Administrador e evento `organization.bootstrap` atomicamente. Ela **não é executável por `anon` ou `authenticated`**, não é exposta como RPC pública e exige usuário já confirmado.
4. Faça login em `/login` e confirme o acesso. Não repita o bootstrap por engano: cada chamada cria uma nova organização. Novos administradores de uma organização existente devem ser convidados ou promovidos por um administrador ativo.

## 4. Colaboradores e convites

O fluxo separa **identidade Supabase** e **acesso à organização**:

1. O operador convida a identidade no painel Auth (ou usa uma conta confirmada já existente). O envio do e-mail ocorre no Supabase; o aplicativo não possui credenciais administrativas para criá-la.
2. O Administrador autenticado abre `/equipe`, informa e-mail e perfil e gera um código. O RPC verifica o papel novamente no banco. O código tem 64 caracteres aleatórios, validade de 48 horas e apenas SHA-256 é armazenado. Não existe envio automático de e-mail do código.
3. Compartilhe o código por canal privado. O colaborador entra com sua própria conta confirmada e cola o código em `/acesso`. O RPC consulta o e-mail confirmado em `auth.users`, sem confiar em metadata ou dados do formulário. Aceitação é transacional e de uso único.
4. Convites não alteram ou reativam membros existentes. Mudanças exigem `change_member`; a função impede a remoção/desativação/rebaixamento do último administrador ativo e serializa alterações por organização.
5. `revoke_invitation` invalida convites pendentes. Há Server Actions protegidas para revogação e mudança de membro em `team-actions.ts`; os controles visuais dessas duas operações ainda não foram incluídos. Invocação direta dos RPCs também exige Administrador no banco.

Não envie tokens para logs ou auditoria. As políticas não permitem DML direto em membros, convites ou auditoria por usuários autenticados. O administrador pode consultar os metadados dos convites via RLS. Eventos preservam `actor_id` como identificador histórico sem dependência da exclusão futura do usuário.

## Matriz de acesso no banco

| Entidade                       | Administrador           | Gestor             | Comercial          | Operacional                                            |
| ------------------------------ | ----------------------- | ------------------ | ------------------ | ------------------------------------------------------ |
| Organização e membros          | Ler da organização      | Ler da organização | Ler da organização | Ler da organização                                     |
| Perfil pessoal                 | Ler/editar próprio nome | Igual              | Igual              | Igual                                                  |
| Empresas, contatos, negócios   | CRUD                    | CRUD               | Ler/criar/editar   | Sem acesso                                             |
| Pipelines e etapas             | CRUD                    | CRUD               | Ler                | Sem acesso                                             |
| Atividades                     | CRUD                    | CRUD               | Ler/criar/editar   | Ler/criar/editar apenas próprias sem negócio vinculado |
| Convites e mudanças de membros | RPCs administrativos    | Negado             | Negado             | Negado                                                 |
| Auditoria                      | Ler                     | Ler                | Negado             | Negado                                                 |

Todos os acessos estão limitados às organizações com associação ativa. Desativação é consultada diretamente no banco e não depende de atualizar claims do JWT. FKs compostas impedem referências a registros de outra organização e a etapas de outro pipeline. O helper de RLS é `security definer`, com `search_path` vazio, pertencente ao operador que ignora RLS; isso evita recursão em `organization_members`. Não alterar o proprietário dessas funções para um papel sujeito às mesmas políticas.

As permissões dos módulos também são verificadas no servidor em cada página. Financeiro, Equipe, Relatórios e Automações exigem Administrador/Gestor; Configurações exige Administrador; módulos comerciais não aceitam Operacional. Isso não implementa o CRUD dos módulos futuros. Cada nova tabela/ação deverá repetir autorização e isolamento no banco. A organização ativa é uma associação validada, com preferência em cookie HTTP-only; na ausência dela usa-se a primeira associação ativa. Não há seletor visual de organizações nesta etapa.

## Validação externa ainda necessária

- Executar as migrações no Supabase de desenvolvimento e verificar os advisors de segurança.
- Testar login válido/inválido, logout, expiração/renovação de cookies, convite de identidade e definição de senha via e-mail real de teste autorizado.
- Testar os quatro perfis em pelo menos duas organizações usando a Data API e o navegador, inclusive requisições com IDs alterados e membro desativado.
- Confirmar que cadastros públicos estão desabilitados, `private` não é exposto e nenhum segredo entrou no bundle cliente.
- Configurar backups, retenção de auditoria, SMTP e monitoramento antes de qualquer uso em produção.

Referências: [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [funções de banco](https://supabase.com/docs/guides/database/functions), [usuários e convites](https://supabase.com/docs/guides/auth/users), [fluxo implicit](https://supabase.com/docs/guides/auth/sessions/implicit-flow), [templates](https://supabase.com/docs/guides/auth/auth-email-templates), [limitações do remetente padrão](https://supabase.com/docs/guides/auth/auth-smtp).
