# Histórico de versões

Mais recente primeiro. PATCH a cada envio ao GitHub; MAJOR/MINOR só quando pedido.

## 0.0.6 — 2026-12-23

- Ícone do app em amarelo escuro: na aba do navegador, no app instalado, na barra principal e na tela de login.

## 0.0.5 — 2026-12-18

- Importar do BMapi: abre direto com as bases cadastradas no BMapi (nome e endereço), sem pedir chave de administrador, e com campo para filtrar.
- Dois cliques (ou Enter) na base cria a conexão com o nome, o endereço e o token dela; base do próprio computador (localhost) entra como Base local.

## 0.0.4 — 2026-12-18

- Importar do BMapi: botão no Abrir Base que lista as bases cadastradas na BMapi (com a chave de administrador dela) e mostra se cada uma é só leitura ou leitura e gravação.
- Dois cliques na base listada cria a conexão com o nome e o token dela; dá para importar várias, e as que já existem aparecem como "já cadastrada".
- Funciona com a BMapi deste computador (Base local) ou acessada pelo servidor; nesse caso os tokens vão direto para o cadastro, sem passar pelo navegador.

## 0.0.3 — 2026-12-17

- Nova base: já vem com "Base local" ligado quando a URL é deste computador (localhost), e o botão acompanha a URL até ser mexido.
- Base pelo servidor com endereço do seu computador ou da rede local (localhost, 192.168...): a mensagem de erro explica que é preciso cadastrar de novo com "Base local" ligado.

## 0.0.2 — 2026-12-17

- Base local: em Abrir Base, a opção "Base local" faz o navegador acessar a BMapi direto (deste computador), sem passar pelo servidor do app; serve para usar pela internet uma BMapi que roda no seu PC, sem IP fixo nem redirecionar portas. Fica salva só neste navegador.
- Lista de bases: as locais aparecem com ícone verde e a etiqueta LOCAL.

## 0.0.1 — 2026-12-17

- Primeira versão: o MDBSYS na web, acessando as bases DBISAM pela BMapi.
- Abrir Base (F1): bases cadastradas com a URL da BMapi e o token; a última base usada abre sozinha.
- Lista de tabelas com filtro e seleção de várias (Ctrl, Shift, Ctrl+A); dois cliques ou Enter abre a tabela.
- Tabela em aba: editar, incluir, clonar e excluir registros; memo e imagem em janela própria; registros carregados conforme rola.
- Primeiro e Último registro vão direto ao começo e ao fim da tabela, sem carregar o meio.
- Novo SQL (Ctrl+Q): executar com F9 ou Ctrl+Enter, abrir e salvar arquivo, salvar o resultado como tabela nova.
- Extras: Nova Tabela e Alterar Tabela (campos, índices e opções, com Ver SQL), Renomear, Copiar, Reparar, Verificar, Otimizar, Esvaziar e Deletar, em uma ou várias tabelas.
- Index, Filtro (F3), Locate (F4), Coluna (F6) e Ir Para.
- Imp/Exp: Importar e Exportar TXT com formatação de data, hora, boleano e números, lista de erros da importação, e Exportar Excel.
- Barra de status com base, registro, índice, filtro, coluna, AutoInc e tamanho da tabela.
