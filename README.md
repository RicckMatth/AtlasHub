# Atlas Hub

Hub local de trabalho para Windows, com interface HTML executada dentro do Electron.

[Guia completo de uso e automações disponíveis](docs/guia-completo.md)

## Recursos

- Explorador visual de unidades e pastas que o perfil atual do Windows consegue ler, incluindo unidades de rede mapeadas. Navegação por duplo clique, busca local, seleção múltipla e abertura de PDF/Excel no aplicativo padrão do sistema.
- Ações de contexto no clique direito: categorizar, automatizar, clonar, criar backup local, incluir em área de trabalho e registrar uma nota de modificação.
- Edições de pastas protegidas por cópia: criar, renomear e remover itens somente dentro de `Trabalhos`, a área de cópias locais do Atlas Hub. Os arquivos de origem permanecem preservados.
- Áreas de trabalho com categoria, prioridade, ordem personalizada e itens mistos (pastas e arquivos). Os fluxos visuais podem usar uma pasta ou uma área como origem.
- Automações visuais para ler uma ou mais planilhas Excel/CSV, definir de 1 a 5 linhas de cabeçalho, ignorar totais/subtotais, filtrar linhas por coluna, combinar arquivos por uma chave única e separar até 30 cenários em abas de um novo arquivo Excel. Também pode copiar arquivos e gerar inventários.
- **Unificar PDFs por conta:** seleciona todos os PDFs e o destino. Organiza os pares na ordem padrão das 17 contas, com opção de planilha alternativa, mostra a comparação ao concluir e tenta abrir o PDF unificado. A última planilha mãe utilizada é lembrada no perfil local.
- **Preencher dados básicos:** automação independente que lê os PDFs correntes, propõe movimentos, saldos e documentos e pede confirmação em cada aba antes de gerar uma cópia `.xlsx`.
- **Rendimentos e dados avançados:** automação independente que lê os PDFs de aplicação, propõe o valor sob “Rendimento Bruto (+)” e pede revisão em cada aba antes de criar uma cópia `.xlsx`.
- Notas com níveis de prioridade e notificações personalizadas agendadas. Os avisos do Atlas são entregues enquanto o aplicativo está aberto.
- Identificação do perfil pelo nome da pasta do usuário do Windows. O nome aparece no rodapé; a saudação inicial varia conforme o horário.
- Ícone Atlas Hub próprio no aplicativo e no instalador/atalho do Windows.

O aplicativo lista locais acessíveis sem solicitar elevação ou confirmação por pasta. O Windows ainda aplica as permissões já configuradas para cada usuário; locais sem leitura são ignorados. Unidades de rede precisam estar mapeadas ou montadas pelo próprio Windows. A leitura genérica aceita arquivos de até 100 MB e limita a coleta a 250.000 linhas por execução. A combinação por chave interrompe o fluxo se encontrar chaves repetidas na mesma aba, evitando consolidar registros ambiguamente. As rotinas bancárias aceitam PDFs com camada de texto; PDFs digitalizados sem texto precisam de OCR e ficam para uma etapa posterior. O rendimento bruto é uma sugestão e requer conferência do responsável. A cópia de saída usa o mecanismo de planilhas do Atlas; revise fórmulas e formatação no Excel antes de substituir qualquer rotina oficial.

## Desenvolvimento

Requer Node.js 20 ou superior.

```bash
npm ci
npm start
```

## Criar o instalador do Windows

```bash
npm run dist
```

O instalador NSIS é por usuário, permite escolher a pasta de instalação e cria atalhos no menu Iniciar e na área de trabalho. O workflow **Build Atlas Hub Windows** também gera `AtlasHub-Setup-Windows` no GitHub Actions.

## Dados locais

Áreas de trabalho, fluxos, notas, categorias e preferências são guardados no diretório de dados do Atlas Hub do perfil atual. Cópias de trabalho ficam em `Trabalhos`; backups ficam em `Backups`. O aplicativo não solicita privilégios de administrador e não empacota editores próprios de PDF ou planilha.

## Acompanhamento do Excel (Windows)

O instalador inclui um monitor local .NET Framework que acompanha eventos de abertura,
ativação e fechamento do Excel. Uma verificação periódica mantém o acompanhamento quando
os eventos não estão disponíveis. A janela de extratos é fechada após a confirmação de
que a pasta de trabalho deixou de estar aberta. O Atlas não salva nem fecha a planilha.

Em **Automações → Diagnóstico do Excel**, é possível consultar o modo do monitor e os
tempos observados. O monitor usa a instância do Excel registrada no COM do Windows.
Instâncias independentes do Excel podem exigir acompanhamento adicional.

Para gerar o instalador no Windows, execute `npm run dist`. O comando compila o
monitor com o compilador do .NET Framework 4 antes de empacotar o aplicativo.

### PDF recente na consulta de contas

Após gerar um PDF pela automação de unificação, o Atlas guarda seu caminho no
perfil local. Ao reconhecer uma planilha com contas, apresenta a planilha e o
PDF recente para confirmação. É possível alterar o PDF antes de abrir a consulta
ou pelo botão **Alterar PDF** na janela dos extratos. A troca vale para a consulta
atual. Se o arquivo recente não estiver acessível, o Atlas oferece a seleção manual.
O caminho começa a ser lembrado a partir da primeira unificação feita nesta versão.

### Consulta guiada pelo Excel

Na janela de extratos, **Foco automático** ajusta a largura dos painéis conforme a
posição de rolagem do Excel. Ao selecionar uma célula numérica sob o cabeçalho
“Rendimento acumulado do dia”, o Atlas procura o rendimento bruto no extrato
de aplicação e destaca o valor em azul. Com **Copiar automaticamente** habilitado,
a seleção elegível pode copiar o valor para a área de transferência. Valores ausentes
ou ambíguos exigem conferência manual. A comparação de saldo considera diferenças
de até R$ 0,10 inclusive. O Atlas não preenche células nesta consulta.

A identificação de cabeçalhos considera as primeiras 160 linhas e 30 colunas
da aba. O PDF precisa conter texto selecionável. Consulte o
[guia completo](docs/guia-completo.md) para os procedimentos e limites.


### Pasta de extratos e análise cruzada

No Windows, o Atlas consulta por padrão
`G:\DICOF\Financeiro 2026\04 - EXTRATOS - DIÁRIOS\12 - DEZEMBRO` quando a unidade está acessível.
A janela de consulta oferece uma lista suspensa dos PDFs da pasta, ordenada por data no nome.
Ao trocar o PDF, a planilha permanece vinculada. Use a atualização da lista para incluir arquivos novos.
Em **PDF’s**, selecione um extrato para reabrir a análise cruzada com a planilha aberta no Excel.
Se a unidade G: estiver indisponível, conecte-a no Windows ou use **Alterar PDF** para selecionar outro local.

### Biblioteca PDF’s

A aba **PDF’s** reúne os arquivos PDF da pasta `G:\DICOF\Financeiro 2026\04 - EXTRATOS - DIÁRIOS\12 - DEZEMBRO`. Os nomes originais são preservados e a primeira página é exibida como prévia. É possível alternar entre cartões e lista, buscar pelo nome e atualizar a pasta.

Abra a planilha mensal no Excel e selecione um PDF na biblioteca. Com uma pasta de trabalho aberta, o Atlas a vincula automaticamente. Com várias, apresenta os nomes para escolha. A consulta abre com o mesmo acompanhamento de abas, foco e conferência de saldos já disponíveis. Se nenhum Excel estiver aberto, abra a planilha e tente novamente. A unidade de rede precisa estar acessível ao perfil do Windows.

### Financeiro

A aba **Financeiro** consulta `G:\DICOF\Financeiro 2026` e exibe arquivos XLSX ou XLSM com nomes mensais, como `12 - DEZEMBRO 2026.xlsx`. A lista verifica a presença de múltiplas abas de contas, aceitando contas adicionais e diferenças na ordem entre meses.

Os cartões mostram prévias locais. Selecione um cartão para consultar as abas em modo somente leitura ou use **Abrir no Excel** para editar com o aplicativo associado ao arquivo no Windows. A prévia mostra até 24 linhas e 12 colunas de cada aba. Macros não são executadas na prévia.

Na aba **PDF’s**, os documentos abrem mesmo sem Excel. Extratos com pares identificados podem se vincular a uma planilha de contas aberta posteriormente. O botão **Unificar PDFs** inicia a rotina de unificação. Explorador e Áreas de trabalho ficam temporariamente indisponíveis na navegação.

### Extratos diários

Com o Atlas Hub aberto e a unidade G: acessível, o monitor verifica a raiz de
`G:\\DICOF\\Financeiro 2026\\04 - EXTRATOS - DIÁRIOS` a cada 5 segundos.
A oferta aparece após os arquivos permanecerem estáveis por 12 segundos e
formarem pares identificáveis de conta corrente e aplicação. A data vem do
período do extrato corrente. Períodos com datas diferentes exigem conferência.

Se houver extratos sem par, o monitor aguarda até 25 segundos desde a última mudança na pasta. **Verificar agora** relê os PDFs após uma amostra de estabilidade de 1,2 segundo e limpa o cache de identificação.

Ao confirmar **Organizar e unificar**, o Atlas cria a pasta do dia em
`MM - MÊS\\RASCUNHO\\DD.MM.AAAA`, move e verifica os originais, unifica na
ordem padrão e salva `DD.MM.pdf` na pasta mensal. O painel mostra as etapas e
o resumo. Arquivos de destino existentes não são sobrescritos. Se houver falha
após a movimentação, os originais permanecem na pasta indicada para conferência
e eventual unificação manual. O monitor pode ser desativado na aba Extratos diarios.

### Documentos excedentes

A unificação seleciona somente pares de conta corrente e aplicação da mesma
conta e agência, quando a agência está disponível. A data com mais pares
completos é usada no lote. Entre duplicatas do mesmo tipo, é priorizado o
arquivo com modificação mais recente. Empates usam o nome do arquivo.

Os arquivos selecionados que ficarem sem par, inclusive documentos diferentes,
duplicados e arquivos sem identificação, são encaminhados para
`12 - DEZEMBRO/BLOQUEIO` após a identificação de pelo menos um par válido.
O resultado informa o nome, o motivo e o destino. Nomes já existentes recebem
um número adicional. A cópia é verificada antes de remover a origem.
Se a movimentação falhar, a unificação é interrompida para conferência.
