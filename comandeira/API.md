# Contrato da API genérica — v1
Base: https://pizzaria-delfiore.vercel.app
Todos os endpoints do conector exigem HTTPS em produção e cabeçalhos:
`Authorization: Bearer <chave da comandeira>`
`Content-Type: application/json`
A chave é criada no painel, pertence a um único conector lógico e não dá acesso à administração. Nunca coloque em query string, código público ou GitHub.

## Buscar próxima comanda
POST /api/print/claim
Corpo: `{"testOnly":false,"deviceState":"ready"}` (true recebe somente testes). O campo opcional deviceState admite ready, unavailable ou preview. unavailable atualiza o heartbeat sem retirar pedidos; preview limita a testes. Conectores antigos podem omitir o campo.
Resposta sem trabalho: `{"job":null}` (pode incluir busy:true).
Resposta com trabalho:
```json
{"job":{"id":"1730000000000-0123456789abcdef0123","kind":"order","orderId":"E0123456789","lease":"<identificador da tentativa>","leaseUntil":1730000120000,"text":"Comanda em texto UTF-8..."}}
```
Tipos: order, reprint, cancel, test. orderId é nulo em teste. A resposta contém dados operacionais mínimos para a comanda; trate-os como privados. Apenas uma comanda por vez é concedida. O lease dura aproximadamente 120 segundos. Consulte a cada 5 segundos; não consulte concorrente enquanto estiver imprimindo.

## Confirmar envio
POST /api/print/ack
```json
{"id":"<job.id>","lease":"<job.lease>","status":"sent"}
```
- sent: envio aceito pelo subsistema de impressão (não significa papel fisicamente impresso).
- needs_review: falha ou resultado incerto; pode incluir error, texto curto sem segredos ou dados pessoais.
- simulated: exclusivo de testes, sem impressão real. Não habilita modo automático.
Resposta: `{"ok":true}`. Repetir a confirmação com o mesmo lease/status é idempotente; não repetir impressão se somente a resposta da API se perdeu. Lease vencido pode entrar em Conferir. 401 indica chave inválida; 409 indica conflito ou tentativa antiga; 429 pede aguardar o limite. Não reenvie automaticamente em situação incerta.

## Fluxo
O enfileiramento é feito na mesma transação da criação, aceitação ou confirmação de Pix, segundo o tipo de pedido e gatilho escolhido no painel. Novos conectores começam com ao aceitar; chaves legadas preservam ao receber. A fila privada é persistida em registros da tabela config, incluindo estados e identificadores não reaproveitados. O servidor gera o texto ao conceder a comanda. Um pedido cancelado não é despachado como pedido novo; uma notificação de cancelamento separada pode ser enviada. O painel permite conferir, dispensar ou solicitar reenvio manual.
