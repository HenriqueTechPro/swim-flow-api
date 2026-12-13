# RaiaNexo: recuperação manual de senha do administrador por GitHub Actions

## Objetivo

Permitir que o administrador já **ativado** do Neon production recupere o acesso
sem copiar bcrypt do staging, criar outro administrador, desativar o login,
expor e-mail em logs ou publicar o formulário de solicitação de reset.

Este procedimento usa:
- GitHub Actions com `workflow_dispatch` exclusivo no `main`;
- GitHub Environment **`swimflow-neon-production`**, sujeito às aprovações
  configuradas pelo mantenedor do repositório;
- os Secrets de produção previamente utilizados pelo bootstrap (os valores
  precisam **existir** e ser válidos, não são copiados de Render ou staging);
- URL e banco Neon production rigidamente validados pelo preflight existente;
- `LocalAuthActionTokensService.issueForIdentity('PASSWORD_RESET')`,
  com token aleatório de 256 bits, digest SHA-256 persistido, 30 minutos de
  validade, revogação de tokens anteriores da mesma finalidade;
- `ResendPasswordResetMailSender` (sender e origem HTTPS já testados);
- confirmação no dashboard via `POST /api/auth/local-password-reset/confirm`
  com token e nova senha (bcrypt e revogação de sessões em uma transação).

## Segurança importante

- O workflow exige **um único administrador ativo e confirmado** e somente
  **uma identidade local total** no banco de produção. Recusa automaticamente
  outras situações, inclusive contas pendentes, desativadas ou leitores.
- O destinatário vem apenas do Secret `RAIANEXO_ADMIN_EMAIL`, e é
  comparado **exatamente** com a identidade confirmada no Neon. Nunca há
  campo para digitar outro e-mail.
- `inspect` executa apenas leituras. `send` emite um token e solicita
  um único e-mail após aprovação. Nenhuma das operações modifica o hash
  da senha. O hash muda somente quando o administrador usa o link e define
  uma nova senha. Ao concluir, as sessões existentes são revogadas.
- O remetente gratuito `onboarding@resend.dev` fica restrito ao próprio
  e-mail de titularidade Resend, com identidade de administrador validada.
  A API do Resend pode rejeitar o envio se a chave pertencer a outra conta.
- Um pedido de e-mail aceito pelo Resend **não prova entrega**: verificar
  a caixa de entrada e o painel Resend.
- Não executar o workflow antigo de *first admin invitation* para uma conta
  que já aceitou convite.
- Não anexar logs de produção com URLs, chaves, e-mails, tokens ou hashes.
- **Apenas confirmação do reset é liberada na API pública**. A rota de
  solicitação `/request` permanece desligada.

## Etapa 1 — revisar e fazer merge da PR

Conferir o gate da API, PostgreSQL e os testes offline:
`node --test scripts/raianexo-production-password-recovery.test.cjs`
e `npm run test:e2e`. Fazer merge manual no `main`.

## Etapa 2 — publicar a API e habilitar somente a confirmação

No Render `swim-flow-api-production`, após o merge e deploy do novo SHA:

- `SWIMFLOW_LOCAL_PASSWORD_RESET_CONFIRM_ENABLED=true`
- `SWIMFLOW_LOCAL_PASSWORD_RESET_API_ENABLED=false`
- `SWIMFLOW_LOCAL_PASSWORD_RESET_ENABLED=false`

O login local existente continua ligado. Não é necessário
`RESEND_API_KEY` no Render para este fluxo; o GitHub faz o envio.
`API_CORS_ORIGIN` **deve incluir**
`https://swim-flow-dash.vercel.app`. Os valores de Neon production e JWT
permanecem inalterados. **Testar** que `/request` continua 503; `/confirm`
sem token válido retorna 400/401 (a partir de um Origin autorizado).

## Etapa 3 — publicar o dashboard e habilitar a confirmação

Após merge da PR complementar no frontend, configurar **somente**
no projeto Vercel `swim-flow-dash`, target Production:

- `VITE_LOCAL_PASSWORD_RESET_CONFIRM_ENABLED=true`
- `VITE_LOCAL_PASSWORD_RESET_ENABLED` omitida ou `false`.

Fazer redeploy de Production e validar o `version.json`. O link
`https://swim-flow-dash.vercel.app/auth/reset-local-password#token=...`
deve exibir o formulário **somente quando há token válido**.
O botão `Esqueceu a senha?` continua exibindo recuperação pública
indisponível; não depende de Resend no Render.

## Etapa 4 — inspecionar e enviar link pelo GitHub

Abra Actions no repositório `HenriqueTechPro/swim-flow-api`,
workflow **RaiaNexo production — recover existing admin password (manual)**:

1. `Run workflow`, branch `main`, operação `inspect`, confirmação
   `INSPECT_RAIANEXO_PASSWORD_RECOVERY`. Verifique os checks verdes.
2. Com o formulário e a API habilitados e homologados, execute
   `send`, confirmação `SEND_RAIANEXO_PASSWORD_RECOVERY_EMAIL`.
3. Se o GitHub Environment exigir aprovação, revise o alvo e aprove
   conforme a política do repositório.
4. Os Secrets esperados no escopo do ambiente/repositório são:
   `SWIMFLOW_PRODUCTION_DATABASE_URL`,
   `SWIMFLOW_PRODUCTION_DIRECT_URL`, `RAIANEXO_ADMIN_EMAIL`,
   `RAIANEXO_RESEND_API_KEY`, `RAIANEXO_RESEND_FROM_EMAIL`.
   Para remetentes de domínio próprio, o domínio precisa ser autorizado
   na conta Resend. Para o teste administrativo sem domínio próprio,
   o remetente `onboarding@resend.dev` só é permitido quando existir
   também o Secret **`RAIANEXO_RESEND_OWNER_EMAIL`** contendo o e-mail
   titular da conta Resend e esse valor for **idêntico** ao e-mail do
   administrador configurado, depois confirmado no Neon.
   Nunca colocar o titular como destinatário arbitrário digitado no
   formulário; não habilitar testes com remetente gratuito para outros
   administradores, clientes, convites ou recuperação pública.
5. Abra o e-mail **somente no dispositivo do administrador**, confira que
   o domínio da URL é `swim-flow-dash.vercel.app`, e defina uma nova senha
   (12–72 bytes UTF-8). O token expira em **30 minutos**.
6. Faça login na produção. Não reutilize a senha do staging.
   Não copie o link, senha ou token para a conversa do ChatGPT.

## Rollback e limitações

- Se o envio falhar, o workflow termina com erro genérico. Verifique o
  remetente no Resend e a permissão do Environment. O token eventualmente
  emitido pode permanecer ativo por até 30 minutos, sem modificar senha.
- Se a confirmação apresentar problemas, **desative**
  `SWIMFLOW_LOCAL_PASSWORD_RESET_CONFIRM_ENABLED` no Render e
  `VITE_LOCAL_PASSWORD_RESET_CONFIRM_ENABLED` na Vercel (novo deploy).
- O mecanismo de limitação de tentativas HTTP é em memória/instância.
  O fluxo manual não substitui as proteções de borda e a homologação
  necessária para habilitar recuperação pública de forma permanente.
- A emissão manual NÃO depende do flag público
  `SWIMFLOW_LOCAL_PASSWORD_RESET_ENABLED` no Render. No processo isolado
  do GitHub Actions, esse flag vale `true` apenas para inicializar
  o adaptador de envio de e-mail.
- Nenhuma migração, cópia de usuários ou alteração direta de hash está
  prevista.
