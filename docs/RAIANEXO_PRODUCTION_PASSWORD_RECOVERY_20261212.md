# RaiaNexo — recuperação do administrador de produção (12/12/2026)

## Situação auditada — somente leitura

- API produção e API staging têm o mesmo commit publicado: `314fcd9ebdd15d7dfe131138e0a3231de0cc52ab`.
- Neon produção: 12 migrations concluídas, identidade administrativa confirmada, com senha bcrypt e sem bloqueio. Último login histórico em 16/11/2026.
- Neon staging: mesma estrutura Prisma, identidade independente. Autenticação validada em 12/12/2026.
- Vercel production `swim-flow-dash` usa `VITE_API_URL=https://swim-flow-api-production.onrender.com`.
- Não há motivo para copiar senha, hash, usuários ou migrações entre os bancos.

**A PR não habilita recuperação, não dispara e-mail, não atualiza serviços, não muda Neon nem redefine senha.**

## Fluxo existente — sem reimplementar autenticação

A API já tem `POST /api/auth/local-password-reset/request` e `/confirm`,
com validação Zod, origem explícita, rate-limit por IP em memória,
token aleatório de uso único (30 min) armazenado como hash SHA-256,
senha com bcrypt, e revogação transacional de sessões anteriores.
O dashboard já contém `/forgot-password` e `/auth/reset-local-password`;
a UI somente apresenta o formulário se `VITE_LOCAL_PASSWORD_RESET_ENABLED=true`.

O endpoint devolve resposta uniforme e não confirma se um e-mail possui conta.
O link recebido por e-mail coloca o token no **fragmento** da URL, não na query;
a página apaga imediatamente o fragmento e envia o token apenas no corpo do POST.

Esta PR reforça a configuração do remetente: a origem HTTPS do link
(`SWIMFLOW_AUTH_APP_ORIGIN`) **deve estar explicitamente autorizada**
em `API_CORS_ORIGIN`. Com isso, uma configuração da API de produção que
aponta para o frontend de staging falha antes de enviar qualquer e-mail.

## Sequência de homologação, sem escrita automática

1. Revisar e integrar a PR apenas com CI (lint, build, Jest/E2E, gate PostgreSQL) verde.
2. Testar primeiro no **staging** com identidade de teste não sensível:
   contrato HTTP, 503 com flags desligadas, origem rejeitada (403),
   429 de rate limit, e-mail recebido, expiração e uso único do token,
   senha alterada e sessões anteriores revogadas. Exigir proteção de borda,
   monitoramento e revisão anti-abuso antes de exposição pública contínua:
   o rate limiter atual é em memória por instância.
3. Preparar **um provedor Resend distinto para produção**, com remetente
   em domínio verificado. Não copiar credenciais entre Control, staging
   e RaiaNexo. Não usar `onboarding@resend.dev` para destinatários externos
   a uma conta de testes autorizada.
4. No serviço Render de produção `swim-flow-api-production`, configurar
   privadamente as variáveis, mantendo as duas flags de recuperação
   `false` até o teste final:
   - `RESEND_API_KEY` — chave protegida **exclusiva deste serviço**;
   - `RESEND_FROM_EMAIL` — remetente verificado no provedor;
   - `SWIMFLOW_AUTH_APP_ORIGIN=https://swim-flow-dash.vercel.app`;
   - `API_CORS_ORIGIN` contendo exatamente `https://swim-flow-dash.vercel.app`;
   - `SWIMFLOW_LOCAL_PASSWORD_RESET_API_ENABLED=false`;
   - `SWIMFLOW_LOCAL_PASSWORD_RESET_ENABLED=false`.
5. Validar deploy manual do mesmo SHA aprovado em produção, sem alterar
   `DATABASE_URL`, `DIRECT_URL`, `JWT_ACCESS_SECRET` ou o login existente.
6. Somente com aprovação específica e proteções de borda: mudar as duas
   flags de recuperação no **Render production** para `true`. Não alterar
   flags de staging para esta etapa.
7. No projeto **Vercel `swim-flow-dash`**, configurar
   `VITE_LOCAL_PASSWORD_RESET_ENABLED=true` **apenas em Production**
   e realizar redeploy manual aprovado; não alterar o projeto separado
   `swim-flow-dash-staging`. Confirmar build/URL e PWA atualizados.
8. Solicitar uma única recuperação para o e-mail já cadastrado do
   administrador, verificar o remetente e o domínio do link,
   definir uma senha nova na página HTTPS e fazer login novamente.
   **Nunca colocar senha, tokens, link de recuperação ou segredo no chat**.
9. Conferir login, refresh, logout e a revogação das sessões antigas.
   Observar logs de forma sanitizada, sem expor e-mails ou links.
10. Se houver falha, desligar as duas flags do Render e a flag da Vercel
    (com novo deployment da UI); preservar as contas e o Neon.
    Tokens não podem ser resgatados enquanto a API estiver desligada.

## Limites importantes

- As flags de senha/local login são independentes das flags de recuperação.
  `SWIMFLOW_LOCAL_PASSWORD_LOGIN_ENABLED=true` não habilita reset.
- Não executar o bootstrap de primeiro administrador, nem `retarget`,
  `resend` do convite inicial, SQL de alteração de hash ou `migrate reset`.
- A configuração de Resend ainda precisa ser homologada. Um HTTP 201 da
  rota de solicitação não comprova entrega por e-mail.
- Código sincronizado entre ambientes não significa que bancos ou senhas
  são sincronizados; evitar qualquer cópia entre Neon production e staging.
- Restaurar a marca RaiaNexo na produção é uma mudança **separada**,
  após validar o fluxo de autenticação e o PWA. Staging continua Swim Flow.
