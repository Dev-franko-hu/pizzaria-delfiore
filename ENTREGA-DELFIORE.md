# Entrega — Pizzaria Delfiore
Revisão de 22/12/2026, antes da entrega prevista para quarta-feira, 23/12/2026.

## Atualizar sem apagar o banco
1. Faça um backup pelo Supabase e exporte os pedidos/financeiro que já existem.
2. Extraia o ZIP na raiz do repositório atual. Envie as pastas public, server, tests e comandeira, além deste arquivo. **Mescle** as pastas e substitua só os arquivos incluídos. Não exclua arquivos ausentes do ZIP.
3. Não substitua server/database.mjs, .env, certificados, configurações do Supabase, variáveis da Vercel, schema existente nem dados em produção. O patch não os inclui. Não envie a configuração local da comandeira.
4. Aguarde o deploy Ready na Vercel. Teste https://pizzaria-delfiore.vercel.app e https://pizzaria-delfiore.vercel.app/admin. Se algo falhar, mantenha a loja fechada até corrigir e use o histórico de deployments (a reversão de código não restaura dados).
5. Para a comandeira, siga comandeira/README.md. Deixe automático desativado até a impressão de teste real. O sistema funciona com impressão manual enquanto o modelo não for conhecido.

## Checklist obrigatório com o cliente
- Confirmar nome, logotipo, telefone/WhatsApp, endereço, horários, tempo de entrega e aviso de privacidade.
- Revisar preços, ingredientes, tamanhos, fotos e disponibilidade de todos os itens. Não repor produtos ocultados deliberadamente.
- Conferir cidade/bairros, taxa e pedido mínimo; na checagem publicada, havia apenas “Sitio aparecida”, R$ 5,00. Confirmar se corresponde à área atendida.
- Na checagem publicada apareciam cartão de crédito, débito e dinheiro, sem Pix. Habilitar Pix manual somente se o cliente desejar e cadastrar chave e titular da empresa. Não há gateway de cobrança online, conciliação bancária ou emissão fiscal.
- Trocar a senha administrativa por uma senha forte exclusiva do cliente, confirmar o acesso e manter o repositório/conta e backups protegidos.
- No celular real e no computador do cliente: testar navegação, busca, pizza inteira/meio a meio, borda, observações, retirada, entrega, cupom, sacola e acompanhamento. Validar o painel em ambas as telas.
- Em horário combinado com o cliente (loja fechada ou equipe avisada): registrar um pedido de teste no PDV, conferir pedido, impressão manual e caixa; tratar o registro de teste conforme a orientação do responsável. Não fazer cobranças reais nem emitir pedido fictício como se fosse venda real.
- Conectar e homologar a comandeira com a marca/modelo e a interface real. Testar papel, acentuação, largura, cortador (se houver), internet desconectada/reconectada e recuperação de falha. Só então ativar automático.
- Configurar o horário de abertura e fechamento diariamente pelo painel. Horários exibidos são informativos.

## Verificações realizadas
- Site real: abertura do cardápio, logo, 33 cartões visíveis, nenhuma imagem carregada com erro na inspeção, sem transbordamento horizontal no desktop observado, preço meio a meio R$77,00 com borda, sacola e retirada com cotação de R$58,00 e frete zero, até antes de confirmar. Tela pública de login administrativo abriu. Nenhum pedido real foi criado.
- Base isolada: 55 testes automatizados em Node.js/SQLite e testes de tradução PostgreSQL, cobrindo login/CSRF, catálogo/ocultação/exclusão, pedidos, cupom, preços, pagamento manual, histórico, PDV, caixa, backup, retenção de ID em nova tentativa e fila da comandeira, inclusive TCP simulado.
- Limites: não houve acesso às credenciais do painel de produção nem ao Supabase em modo de escrita; não foi feita venda real. Os testes de backend usam banco temporário. O navegador local necessário aos testes automatizados de dimensão de tela não está instalado no executor; a validação visual em celular real e em painel autenticado permanece na lista. Não foi testada impressora física nem driver Windows. A atualização não foi publicada por nós; valide novamente após o deploy.
