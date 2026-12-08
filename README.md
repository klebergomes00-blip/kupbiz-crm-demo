# K. Up Biz CRM

Demonstração do CRM criado para a K. Up Biz, agência de marketing digital para negócios locais. O projeto ajuda a organizar empresas, contatos e oportunidades que chegam por campanhas, indicações e WhatsApp.

## O que o código inclui

- Login, convites de equipe e permissões por organização.
- Painel com métricas ilustrativas e exemplos fictícios.
- Cadastro e acompanhamento de empresas e leads.
- Diagnóstico digital com critérios, oportunidades e relatório.
- Integração opcional com Google Places, desativada por padrão.

A aplicação usa Next.js, TypeScript, Tailwind CSS e Supabase/PostgreSQL.

## Como rodar

1. Com Node.js 24 e npm, execute `npm ci`.
2. Crie um projeto Supabase de desenvolvimento vazio. Copie `.env.example` para `.env.local` e configure a URL e a chave publicável desse projeto.
3. Siga o [guia de configuração do Supabase](docs/supabase-setup.md) para preparar a autenticação, aplicar as migrações base e criar a organização de teste.
4. Para testar Empresas e Leads e depois Diagnóstico Digital, revise e aplique, nessa ordem e apenas no banco de demonstração, os SQLs `202611040001_leads.sql` e `202611090001_digital_diagnostics.sql` de `supabase/proposed-migrations`.
5. Execute `npm run dev` e abra <http://127.0.0.1:3000>. Use uma conta de teste e cadastre registros fictícios.

O painel exige login. As métricas ilustrativas já fazem parte do código e a atividade comercial pode ser simulada com registros criados no banco de teste. A demonstração funciona com Google Places desativado.

## Verificações locais

```sh
npm test
npm run lint
npm run typecheck
npm run build
```
