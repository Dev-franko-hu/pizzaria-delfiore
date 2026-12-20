# Pizzaria Eskala 2.1 — Vercel
Projeto Node.js 24 + libSQL/Turso com cardápio, painel e banco persistente remoto.
`vercel.json` define as rotas, arquivos estáticos e função Node.
Em produção, são necessárias as variáveis `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` e `ADMIN_PASSWORD` (senha inicial). Nunca comite segredos.
A loja inicia fechada. Use banco separado para desenvolvimento/preview; configure produção antes de receber pedidos.
Desenvolvimento local: `npm ci`, `npm run setup`, `npm start`. Testes: `npm test`.
A versão local usa arquivo SQLite apenas fora da Vercel. Em produção, o servidor recusa iniciar a API sem banco remoto.
O backup direto do painel tem limite de 4 MB, e backups maiores devem ser gerenciados pelo provedor. Pagamentos permanecem manuais.
