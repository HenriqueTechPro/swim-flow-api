# Control ↔ Swim Flow: canal autenticado staging v1

## Escopo

Handshake somente de leitura e desativado por padrão. Não consulta o banco da
escola, não identifica administradores, não altera status de clientes, não gera
tokens de recuperação e não envia e-mail. O probe público de prontidão permanece
independente. O resultado autentica a instância fixa Swim Flow staging, não
qualquer tenant cadastrado na central.

## Contrato

- Control: POST /api/integrations/swim-flow-staging/authenticate, exige sessão
  administrativa, SUPER_ADMIN, política MFA existente e Origin confiável.
- Escola: GET /api/control-integration/v1/handshake, 204 com x-control-proof.
- HTTPS para destino fixo swim-flow-api-staging.onrender.com, sem redirects.
- HMAC-SHA256 com chave de 32 bytes aleatórios; mensagem UTF-8 formada por
  raianexo-control-v1, direção (request/response), swim-flow-staging, GET,
  caminho, nonce de 32 bytes hex e timestamp Unix em milissegundos,
  separados por LF, sem LF final. Assinaturas hex minúsculas.
- A escola aceita diferença de relógio de até 30 segundos. A resposta é
  vinculada ao desafio aleatório desta tentativa. Repetir um pedido durante
  a janela é possível, mas não altera estado: NÃO reutilizar este protocolo
  em recuperação de senha; operações futuras precisam de nonce persistente,
  idempotência, autorização por escopo e auditoria.

## Configuração manual, somente após aprovação e CI verde nos dois repositórios

Gerar uma chave aleatória de 32 bytes em base64 localmente, armazenar apenas
nos secrets dos serviços Render staging (nunca em Vercel, GitHub ou chat).
Não reutilizar JWT/MFA/Blob nem copiar para produção.

- Swim Flow API: SWIMFLOW_CONTROL_HANDSHAKE_ENABLED=true e
  SWIMFLOW_CONTROL_HANDSHAKE_KEY=<secret>. Exige RENDER_EXTERNAL_HOSTNAME
  fornecido pelo Render exatamente igual a swim-flow-api-staging.onrender.com.
- Control: CONTROL_SWIMFLOW_STAGING_HANDSHAKE_ENABLED=true e
  CONTROL_SWIMFLOW_STAGING_HANDSHAKE_KEY=<mesmo secret exclusivo deste par>.
  Exige CONTROL_DEPLOYMENT_SCOPE=staging.

Não configurar ou ativar nesta PR. O CI é offline. Após deploy manual aprovado
de ambas as APIs, iniciar sessão no Control staging com MFA e solicitar o POST
pela origem autorizada. Esperar AUTHENTICATED, instance=swim-flow-staging,
checkedAt e latencyMs. Se UNAVAILABLE, não expor provas nem erros do upstream.
Desabilitar ambos os flags para rollback, remover a chave se necessário.
Nenhuma migração ou modificação de banco.

Próxima etapa: associação imutável do tenant à instância, autorização específica,
auditoria persistente e consulta mínima de administradores antes de integrar
recuperação de senha e Resend. Não confundir com recuperação da conta do Control.
