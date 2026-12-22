# Delfiore — conector local de comandas
A Vercel e o Supabase não conseguem imprimir diretamente numa impressora USB ou IP privado dentro da pizzaria. Este programa recebe a fila por HTTPS e envia ao dispositivo conectado ao computador local. Não precisa abrir portas na rede, expor a impressora à internet ou informar credenciais do banco.

## Primeiro teste (não imprime pedidos)
1. Atualize o site e entre em https://pizzaria-delfiore.vercel.app/admin → **Comandas**.
2. Clique em **Gerar chave**. Copie a chave uma única vez. Ela é específica do conector e não permite acessar o painel.
3. Instale Node.js 24 LTS pelo site oficial https://nodejs.org/ no computador da pizzaria. Extraia esta pasta. Copie `config.example.json` para `config.local.json` e informe a chave no campo `token`. Mantenha `mode` como `preview`.
4. No Windows, abra `INICIAR-WINDOWS.bat`. Em macOS/Linux, execute `node bridge.mjs config.local.json` nessa pasta.
5. No painel, clique em **Enviar comanda de teste**. O arquivo de texto será salvo em `testes/`. O painel exibirá **Simulada (teste)**. Nenhum pedido real é consumido nesse modo.

## Conexão física (quando o modelo estiver confirmado)
- **Windows/USB/driver de rede:** instale o driver oficial do fabricante, imprima uma página de teste pelo Windows, configure a largura da bobina no driver. Pare o conector (Ctrl+C), altere `mode` para `windows` e preencha `printerName` com o nome exato mostrado nas impressoras do Windows. Use 32 colunas para 58 mm; 42 ou 48 para 80 mm. O script usa o driver do Windows e não ignora as políticas de segurança. Se a execução de PowerShell for bloqueada, configure a integração conforme a política do computador com o responsável — não desative a segurança.
- **Ethernet/Wi-Fi ESC/POS:** somente para equipamentos compatíveis com texto ESC/POS e conexão RAW TCP. Configure `mode` como `network`, `printerHost` com o IP local e `printerPort` com a porta definida pelo fabricante (9100 é apenas um valor comum, não universal). Configure `columns` e deixe `cut` falso até confirmar suporte ao cortador. O modo utiliza texto ASCII sem acentos para não depender da página de códigos da impressora.
- **Sistema com API própria:** o fabricante precisa fornecer a documentação. O contrato genérico da fila está em API.md; ainda pode ser necessário um adaptador específico. Não instale nem contrate serviços antes de confirmar a compatibilidade.

Reinicie o conector no modo real, envie uma **nova comanda de teste** no painel e confira se o papel saiu e se está legível. O status “Enviada ao dispositivo” confirma o envio ao spooler/socket, não a saída física do papel. Somente depois clique em **Ativar automático**. A integração vem desativada por padrão. Novos pedidos do site e PDV entrarão na fila; pedidos anteriores não são disparados retroativamente. Mantenha o programa rodando durante o atendimento. Se o computador ficar offline, os pedidos continuam recebidos e aguardam na fila. Pausar automático impede novas inclusões; para parar imediatamente as saídas, encerre o conector e dispense pendências conscientemente.

## Recuperação e segurança
- Caso a conexão falhe após uma tentativa, o painel marca **Conferir**. Confira se o papel saiu antes de clicar em Reenviar, ou resolva sem reenviar. O sistema não garante impressão física exatamente uma vez.
- A impressão manual no painel permanece disponível. Reimprimir pedidos já enviados exige confirmação. Cancelamentos têm aviso separado.
- Não publique `config.local.json`, os arquivos de teste nem a chave no GitHub. A chave pode ser substituída no painel, o que revoga a anterior e pausa o automático. Este conector não recebe senhas de banco, chaves Pix, tokens de acompanhamento ou notas internas.
- Comandas são recibos operacionais, não documentos fiscais. O dispositivo físico e o driver precisam ser homologados no local.
