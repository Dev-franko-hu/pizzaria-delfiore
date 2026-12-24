# Delfiore — novo cardápio (24/12/2026)

## Instalação
1. Antes de qualquer alteração, feche temporariamente os pedidos em **Configurações** no painel e faça um backup do Supabase (ou pelo painel, se o limite permitir).
2. Extraia este ZIP. No repositório GitHub atual da Delfiore, use **Add file → Upload files** para enviar as pastas public, server, tests e comandeira, mesclando com as já existentes. Faça commit na branch que a Vercel usa. Não apague o repositório, não substitua server/database.mjs, .env, certificados nem vercel.json. Eles não estão incluídos.
3. Após o deploy Ready, acesse o painel atual em /admin, abra **Cardápio**, pressione **Aplicar novo cardápio** e confirme. O servidor arquiva uma cópia privada do catálogo anterior e substitui apenas o catálogo, em uma transação. Produtos e sabores antigos deixam de aparecer, e seus IDs ficam inutilizados para evitar troca de produto em carrinhos antigos. Não reaplique: o botão some e a API impede nova importação.
4. Atualize o cardápio público, revise todos os preços e ingredientes com a pizzaria, confira o PDV e os pedidos existentes. Reabra os pedidos após validar. A lista é editável normalmente pelo painel. Nunca faça cobranças reais de teste.

## Conteúdo
- 72 pizzas salgadas e 6 doces, todas grandes (8 fatias).
- 36 esfihas salgadas, 15 doces, 4 combos (12, 20, 30 e 50 esfihas, sem alteração de sabores).
- Preço meio a meio: mantida a regra anterior do sistema, pelo maior preço; confirmar essa regra com a pizzaria.
- Apenas os itens das fotos foram incluídos. Bebidas, porções, mini pizzas, brotos, bordas pagas e outros adicionais anteriores foram retirados do cardápio novo porque não aparecem no material. Podem ser cadastrados posteriormente se confirmados.
- O sabor Mineira (pizza n.º 29, R$ 55,00) não possui composição no material. Ficou sem ingredientes cadastrados para evitar inventá-los. Conferir também a leitura de Lombo com Queijo (esfiha n.º 30, R$ 8,00).
- A seção impressa “Vegetariana” foi chamada de “Hortaliças” porque dois sabores incluem bacon. As composições foram preservadas.
- A página 1 duplicada foi contada uma vez; numerações ausentes nas fotos não foram inventadas.
- À Moda do Cliente exige 5 ingredientes distintos separados por vírgula; ingredientes proibidos na foto são bloqueados na validação. A equipe deve verificar a disponibilidade.
- As imagens anteriores compatíveis de alguns sabores foram mantidas como ilustrativas. Não inventamos fotos específicas ou composição das esfihas sem descrição.
- Marca, logotipo, telefone e outras configurações da Delfiore não foram substituídos pelos dados impressos da Eskala.
- Integração com comandeira continua preparada, sem ativação ou impressão real.

## Testes
58 testes passaram: catálogo, contagem, preços, autenticação, importação idempotente, bloqueio de itens antigos, persistência, histórico/financeiro, orçamento no site e PDV, combos, pizza metade/metade, ingredientes e lógica de interface.
Testes em ambiente isolado SQLite e tradução de consultas PostgreSQL. Não houve escrita no Supabase de produção, deploy na Vercel, validação de impressora física ou teste visual no dispositivo real do cliente.
