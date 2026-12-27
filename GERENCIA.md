# Delfiore • Gerência

## Primeiro acesso e atualização

1. Faça um backup do banco atual e valide a atualização em uma cópia. O servidor usa Node.js 24. Instale as dependências com `npm ci` e execute `npm test`.
2. Antes de publicar, importe a linha do arquivo privado de ativação como variável de ambiente do servidor. O nome é `DELFIORE_INITIAL_ACCESS`. Na Vercel, cole no valor somente o trecho após o primeiro sinal de igual. No ambiente local, adicione a linha inteira ao arquivo .env. Nunca envie o arquivo ao GitHub. Ele contém o login e os hashes das senhas. Sem essa configuração, a migração mantém o acesso administrativo anterior e não cria a conta Atendente.
3. Mantenha a conexão e o banco existentes. A inicialização aplica a versão 2, cria as tabelas de funcionários e vínculos de sessão e mantém pedidos, lançamentos e histórico. Sessões antigas sem usuário vinculado deixam de funcionar. Em PostgreSQL use a conexão privada do servidor com permissões para criar tabelas e habilitar RLS. Os papéis anon e authenticated permanecem sem acesso direto.
4. Em `/admin`, entre com o nome completo da proprietária e a senha definida. A ativação cria também o login Atendente e invalida as sessões anteriores. Se já houver um usuário chamado atendente, a ativação é interrompida para preservar a conta. A ativação ocorre uma única vez por banco. Remova-o do ambiente após confirmar o acesso. Para trocar a senha depois, use Segurança e backup. Se necessário, o comando local `npm run reset-password` redefine a senha da proprietária e encerra todas as sessões.
5. Em Gerência, escolha **Adicionar funcionário** e cadastre logins próprios. Atendente é o perfil inicial. Gerência concede acesso integral, inclusive à equipe e aos backups. Editar o perfil, bloquear ou trocar a senha encerra as sessões da conta. A conta da proprietária não pode ser bloqueada. Não compartilhe logins. Use Sair ao trocar o operador.
6. Confira em sessões separadas que a atendente vê Pedidos, PDV, Comandas, Cardápio, Cupons e Configurações. Faça uma venda de teste somente em homologação. Confirme impressão, pagamento, conclusão, cancelamento e estorno. Verifique a auditoria e o saldo na conta da proprietária.

## Leitura do painel

O período usa o horário de São Paulo. A semana começa na segunda-feira. O faturamento considera pagamentos de pedidos válidos pela data do recebimento. O saldo considera entradas e saídas efetivas. Cancelar uma venda paga exclui seu faturamento. O dinheiro só sai do saldo quando a devolução é registrada. Estornar no painel registra a operação, sem transferir dinheiro. A contagem de cancelados usa a data de criação dos pedidos. O painel mostra as últimas 100 operações do período, mantendo o restante no banco.

Apenas a Gerência pode recusar, cancelar e registrar estornos. Atendentes podem editar produtos, preços, cupons, endereço, contatos, horários, entregas e formas de pagamento, incluindo a chave Pix. Confira os dados do destinatário ao alterar o Pix. O valor individual aparece no atendimento, confirmação e comanda. A fila não envia totais nem histórico de pedidos fechados. A comandeira mantém suas credenciais próprias.
