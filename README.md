# Eskala — Vercel + Supabase
Node.js 24. Na Vercel, Framework Other, Root Directory ./, saída public (vercel.json).
Variáveis privadas: POSTGRES_URL (URL PostgreSQL do pooler Supabase, não URL HTTPS da API), ADMIN_PASSWORD (12–200 caracteres). DATABASE_URL e SUPABASE_DB_URL são alternativas. Não use prefixo NEXT_PUBLIC_ para a URL PostgreSQL. PUBLIC_URL opcional.
Use um banco novo dedicado à Eskala. A API cria tabelas, ativa RLS e revoga acesso de anon/authenticated na primeira inicialização; somente o servidor usa a conexão PostgreSQL privilegiada. O login existente do painel é mantido, não usa Supabase Auth. A loja inicia fechada. Não há migração automática de dados Turso/SQLite. Não exclua bancos anteriores.
Local: npm install; npm run setup; npm start. Sem URL PostgreSQL, desenvolvimento usa SQLite local. Produção sem URL falha de forma segura. npm test executa testes locais e de tradução SQL.
Backup do painel exporta snapshot SQLite, não é restauração automática para PostgreSQL. Use também backups do Supabase.
