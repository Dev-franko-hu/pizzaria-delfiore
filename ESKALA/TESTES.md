# Validação da versão Vercel (2.1)
20/12/2026 — Node.js 24.24.0, SDK @libsql/client 0.18.0.

Resultado: 23 testes aprovados, 0 falhas.
- Suíte anterior de integração: banco real local libSQL/SQLite, catálogo 83 sabores, autorização, preço, estoque, pedidos, financeiro, cupons, exportações, backup restaurável e persistência.
- Rotas reescritas de API testadas pelo mesmo handler da função Vercel em servidor local.
- Criação idempotente simultânea e confirmação de pagamento concorrente verificadas.
- Cenário em modo produção com SDK libSQL HTTP real conectado a transporte Hrana simulado e SQLite de teste temporário: inicialização, sessão segura, settings, pedido, acompanhamento, rollback e backup.
- A camada de interface mantém a identidade verificada na versão anterior; não houve novo teste visual completo ou celular físico nesta pequena adaptação de infraestrutura.

A conexão real à Turso e o deploy final dependem das contas e variáveis do contratante. A validação acima não é um deploy real nem teste contra uma conta Turso ativa. Não foram feitas cobranças, mensagens ou publicação. Sem conexão remota em produção, a API deve falhar sem criar banco local. A loja começa fechada.
