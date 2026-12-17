# Atlas Hub — Guia de uso e automações disponíveis

Versão de referência 0.3.10 · Windows · Dezembro de 2026

Este guia reúne as funções disponíveis no Atlas Hub e os procedimentos para operá-las. As rotinas processam os arquivos localmente. Confira os resultados no contexto do trabalho antes de utilizá-los na conciliação oficial.

## 1. Visão geral

O Atlas Hub reúne o explorador de arquivos, áreas de trabalho, automações e notas em uma interface desktop. O Excel e o leitor de PDF padrão do Windows continuam disponíveis para abrir os arquivos. A consulta de contas também oferece visualização de extratos dentro do próprio Atlas.

Na barra lateral estão Visão geral, Explorador, Áreas de trabalho, Automações e Notas. O perfil da máquina aparece na parte inferior. A saudação da página inicial muda conforme o horário.

## 2. Instalação e primeiro acesso

1. No GitHub, abra o repositório AtlasHub e entre em Actions.
2. Abra uma execução bem-sucedida de Build Atlas Hub Windows e baixe o artefato AtlasHub-Setup-Windows.
3. Extraia o ZIP baixado e execute o instalador. Escolha a pasta de instalação se desejar e conclua a instalação.
4. Abra o Atlas pelo atalho da área de trabalho ou pelo menu Iniciar.
5. Em Locais detectados, use Atualizar locais se uma unidade de rede tiver sido conectada depois da abertura.

O instalador é por usuário. O Atlas utiliza as permissões do Windows. Unidades de rede precisam estar acessíveis no perfil conectado. O programa não concede acesso a pastas bloqueadas e não solicita elevação para lê-las.

Para acompanhar o Excel, use o Atlas no Windows com o Excel desktop aberto no mesmo perfil. Em Automações, Diagnóstico do Excel mostra o estado do monitor. Instâncias independentes do Excel podem não ser identificadas pelo monitor da instância registrada no Windows.

## 3. Explorador e áreas de trabalho

### Navegar e organizar

- Abra uma pasta com dois cliques. Use Voltar para retornar à pasta anterior e Atualizar para reler o conteúdo.
- Selecione um arquivo ou pasta para usar as ações disponíveis. O clique direito abre o painel de ações.
- Categorizar registra uma categoria no Atlas. Automatizar encaminha o item para a configuração de uma rotina.
- Clonar cria uma cópia de trabalho local. Backup local cria uma cópia de segurança no diretório do Atlas.
- Incluir em área de trabalho adiciona uma referência ao item. Incluir nota de modificação registra uma anotação associada.
- Arquivos PDF e Excel abrem nos aplicativos associados pelo Windows quando você solicita sua abertura pelo explorador.

As operações de criar pasta, renomear e remover são restritas às cópias gerenciadas em Trabalhos. Para modificar uma estrutura sem alterar a original, use Clonar e trabalhe na cópia. Referências adicionadas a uma área continuam apontando para os arquivos de origem.

### Criar uma área de trabalho

1. Abra Áreas de trabalho e crie uma área com nome, categoria, prioridade e ordem.
2. Selecione arquivos e pastas para incluir. Ao editar a área, ajuste os itens e a organização.
3. Abra a área para acessar os itens reunidos. Uma automação pode usar uma área como origem.

### Notas e lembretes

Em Notas, crie uma anotação com título, texto e prioridade. Se desejar, configure um horário de lembrete. As notificações locais são verificadas enquanto o Atlas está aberto. Mantenha o aplicativo em execução para receber os avisos agendados.

## 4. Mapa das automações prontas

| Rotina | Entrada | Resultado |
| --- | --- | --- |
| Unificar PDFs por conta | PDFs de conta corrente e aplicação | Um PDF com os pares ordenados |
| Preencher dados básicos | PDFs de conta corrente e arquivo XLSX | Cópia XLSX com lançamentos revisados |
| Rendimentos e dados avançados | PDFs de aplicação e arquivo XLSX | Cópia XLSX com rendimento bruto revisado |
| Consulta automática de contas | Excel aberto e PDF unificado | Extratos da conta ativa e indicações de conferência |
| Planilhas e relatórios | Pasta ou área de trabalho com arquivos | XLSX consolidado ou relatório CSV |
| Cópia de arquivos | Pasta ou área e filtros de extensão | Cópias na pasta escolhida |
| Notificações | Texto, prioridade e horário | Aviso local agendado |

As três rotinas bancárias podem ser executadas separadamente. A consulta automática acompanha o trabalho no Excel e não preenche células.

## 5. Unificar PDFs por conta

### Preparação

Reúna os extratos de conta corrente e de aplicação de cada conta. Os PDFs precisam conter texto legível. O nome do arquivo pode ajudar na identificação, mas o pareamento usa os dados encontrados no documento. O lote aceita até 250 PDFs.

### Executar

1. Em Automações, abra Unificar PDFs por conta.
2. Selecione todos os PDFs do lote na janela de seleção.
3. Informe o nome do PDF unificado e a pasta de destino.
4. A ordem das 17 contas do modelo é aplicada automaticamente. Para usar uma sequência diferente, marque Usar outra ordem de planilha e selecione o XLSX.
5. Execute a unificação. O Atlas identifica os documentos e agrupa corrente e aplicação da mesma conta.
6. Na conclusão, confira os pares na visualização lado a lado. O topo dos documentos facilita a verificação dos números. Navegue pelos pares para conferir os demais.
7. Abra o PDF unificado pelo botão disponível. O Atlas também tenta abri-lo automaticamente ao concluir.

A ordem padrão segue o modelo de 17 contas, incluindo somente contas presentes no lote. Com a opção de outra planilha, a ordem segue as abas selecionadas. Por exemplo, se as primeiras abas de conta forem 5.262-0 e 6.198-0, esses pares aparecem primeiro. Contas sem aba correspondente ou com correspondência ambígua interrompem a geração. A planilha mãe é apenas lida. Cada par é gravado com a conta corrente antes da aplicação. Documentos sem identificação suficiente, pares incompletos ou duplicados podem impedir a geração. Confira a mensagem exibida e corrija o lote antes de tentar novamente. Escolha um nome de saída diferente dos arquivos de entrada.

O Atlas guarda o caminho do último PDF gerado para sugeri-lo na consulta automática. O caminho fica no perfil local. Se o arquivo for movido ou a unidade estiver desconectada, selecione o PDF novamente.

## 6. Consulta automática Excel–PDF

### Iniciar

1. Abra o Excel desktop e a pasta de trabalho mensal.
2. Quando o Atlas identificar abas de contas, confira a sugestão de consulta.
3. Verifique o nome do PDF sugerido. Use a opção de alterar se o unificado estiver incorreto ou indisponível.
4. Inicie a consulta. Se não houver PDF salvo acessível, escolha manualmente o arquivo unificado.
5. No Excel, clique em uma aba de conta. O Atlas procura o par correspondente e exibe os extratos corrente e aplicação.

A identificação considera nomes de abas com número de conta e dígito. Contas não reconhecidas ou sem par completo exigem conferência manual. Ao fechar a pasta de trabalho, o Atlas fecha a janela de consulta depois de confirmar o encerramento. Ele não fecha o Excel nem salva a planilha.

### Navegar pelos extratos

- Use a lista de pares e os botões Anterior e Próximo para navegar manualmente.
- Com Foco automático, a visualização acompanha a posição de rolagem da planilha e dá mais espaço ao extrato relacionado.
- Clique no painel menos destacado para direcionar o foco a ele.
- Role dentro dos painéis e use os controles de página quando o extrato tiver mais de uma página.
- Selecione texto no PDF com o mouse e use Ctrl+C para copiar. O botão Copiar seleção também está disponível na consulta.
- Use o menu PDFs da pasta para trocar o extrato mantendo a planilha vinculada. Atualize a lista pelo botão de recarga. Alterar PDF permite escolher um arquivo em outro local.
- Em Automações, use Reabrir análise cruzada para recuperar a consulta da planilha ativa após fechar a janela.

### Rendimento bruto

Ao selecionar uma célula de valor sob o cabeçalho Rendimento acumulado do dia, o Atlas procura Rendimento Bruto no extrato de aplicação e destaca o valor em azul. Com Copiar automaticamente habilitado, a seleção elegível pode copiar o valor para a área de transferência. Confira o aviso junto ao destaque e cole na célula desejada.

A seleção de um cabeçalho ou de uma célula sem correspondência não deve ser usada como indicação de valor copiado. Se o valor estiver ausente ou houver ambiguidade, confira o PDF manualmente. O campo do resumo é um rendimento do período apresentado no extrato. A adequação ao lançamento diário deve ser validada pelo responsável.

### Conferência de saldo

O Atlas procura Saldo Atual e Disponível p/ Resg no extrato de aplicação. Quando há um saldo de referência reconhecido no Excel, compara os valores.

| Diferença absoluta | Indicação |
| --- | --- |
| Até R$ 0,10 inclusive | Verde com ✓ |
| Acima de R$ 0,10 | Amarelo com ! |
| Sem referência confiável | Sem confirmação de correspondência |

A comparação usa centavos arredondados. Por exemplo, R$ 650.261,55 e R$ 650.261,52 diferem em R$ 0,03 e são considerados compatíveis. Uma diferença de R$ 0,11 recebe o aviso amarelo. A referência pode vir da célula de saldo selecionada ou do saldo identificado na seção de investimento. Confira a conta e a célula antes de concluir a conciliação.

## 7. Preencher dados básicos

Esta rotina propõe lançamentos a partir de PDFs de conta corrente. Use uma cópia de teste da planilha na primeira execução.

1. Abra Preencher dados básicos em Automações.
2. Selecione os PDFs de conta corrente, a pasta de trabalho XLSX e a data de referência.
3. Inicie a análise e confira as contas e abas identificadas.
4. Revise cada aba. Ajuste os campos disponíveis na prévia ou pule a aba quando a proposta não for adequada.
5. Confirme as abas desejadas e gere a cópia XLSX.
6. Abra a cópia no Excel e confira valores, datas, fórmulas e formatação.

A rotina procura data, histórico, documento, saldo anterior, entradas e saídas nos dados reconhecidos. A disposição esperada usa Data em B, Histórico em C, Documento em D, Saldo anterior em E, Entrada em G e Saída em H. Movimentos podem conter saldo extraído para conferência. O reconhecimento depende do formato do extrato e dos cabeçalhos da aba.

Lançamentos que parecem repetidos são sinalizados ou evitados por comparação de data, histórico e valor. A detecção é heurística. Verifique especialmente transferências, protocolos e históricos semelhantes. O programa cria uma cópia e mantém a planilha original.

## 8. Rendimentos e dados avançados

1. Abra Rendimentos e dados avançados em Automações.
2. Selecione os PDFs de aplicação, o arquivo XLSX e a data de referência.
3. Analise as propostas por conta e aba.
4. Confira o campo Rendimento Bruto (+) no PDF e ajuste a proposta se necessário.
5. Confirme ou pule cada aba e gere a cópia XLSX.
6. Revise o arquivo resultante no Excel.

A rotina propõe uma linha de rendimento bruto na coluna F, correspondente a Rendimento acumulado do dia, com histórico de rendimento de aplicação. Ela não calcula automaticamente o rendimento diário a partir do resumo mensal. A equipe precisa validar o período e o lançamento antes da confirmação. IR, IOF, aplicações e resgates não são preenchidos por essa regra avançada.

As duas rotinas de preenchimento gravam arquivos XLSX novos. O mecanismo de leitura e gravação pode alterar características de formatação e fórmulas do Excel. Não substitua o arquivo oficial sem conferir a cópia produzida.

## 9. Automações de planilhas e arquivos

O construtor visual permite criar, configurar, testar e salvar fluxos. A origem pode ser uma pasta ou uma área de trabalho. Use a prévia para verificar as entradas e as condições antes de executar a saída.

### Coletar e filtrar planilhas

1. Crie uma automação de planilhas e escolha a origem.
2. Se necessário, filtre extensões, como XLSX e CSV.
3. Adicione Coletar dados de planilhas. Informe de uma a cinco linhas de cabeçalho e configure a opção de ignorar totais e subtotais.
4. Adicione filtros de linhas por coluna. Escolha igualdade, diferença, contém, começa com, termina com, comparação numérica, vazio ou preenchido.
5. Escolha Exportar planilha ou Gerar relatório como saída.
6. Analise a prévia, salve o fluxo e execute quando estiver satisfeito.

São aceitos XLSX, XLSM, XLS, XLSB, ODS, CSV e TSV na coleta. Cada arquivo tem limite de 100 MB e a execução aceita até 250.000 linhas. A coleta pode incluir várias abas. Quando há cabeçalhos em várias linhas, seus nomes são combinados. Use os nomes mostrados na prévia ao configurar condições.

### Combinar e separar cenários

Para combinar arquivos, adicione Combinar planilhas depois da coleta e informe uma coluna-chave comum. São necessários pelo menos dois arquivos. A chave deve ser única dentro de cada aba. Linhas sem chave são ignoradas na combinação. Os campos resultantes identificam arquivo e aba de origem.

Para separar resultados, adicione Separar cenários e escolha a coluna que define cada grupo. A saída XLSX cria uma aba por cenário, até 30 grupos. Se houver mais grupos, refine os filtros e execute em lotes menores.

### Saídas e cópias

A exportação cria novos arquivos na pasta Atlas_Hub_Resultados dentro do destino escolhido. A planilha consolidada e o relatório incluem informações de origem. O CSV utiliza separador de ponto e vírgula e codificação UTF-8 com marca de ordem de bytes.

Para copiar arquivos, escolha origem, filtros e Copiar arquivos como saída. Selecione uma pasta de destino fora da origem. Nomes existentes recebem um nome alternativo para evitar sobrescrita. A cópia não precisa da etapa de coleta de planilhas.

### Exemplo de relatório

Escolha uma pasta de planilhas, filtre XLSX, configure duas linhas de cabeçalho e ignore totais. Filtre a coluna Fonte para o valor desejado e exporte para um novo XLSX. Confira na prévia os nomes reais das colunas antes de executar.

## 10. Notificações personalizadas

Crie uma rotina de notificação separada das rotinas de planilhas. Informe título, texto, prioridade e horário. Salve a configuração no perfil local. Os avisos são disparados enquanto o Atlas está aberto. As notas também podem ter lembretes próprios.

## 11. Problemas comuns

### O Excel não foi reconhecido

Confirme que o Excel desktop está aberto no mesmo usuário do Windows e que as abas têm números de conta. Consulte Diagnóstico do Excel. O monitor acompanha a instância registrada no Windows. Se houver várias instâncias independentes, abra a pasta na instância acompanhada.

### O PDF não foi encontrado ou não mostrou a conta

Verifique se o caminho está acessível, inclusive a unidade de rede. Use Alterar PDF e selecione o unificado correto. Confira se o documento tem texto selecionável e se o par corrente e aplicação está presente. PDFs digitalizados sem camada de texto não são reconhecidos automaticamente.

### O rendimento ou saldo não recebeu indicação

Confira se a aba e a conta correspondem ao PDF, se o campo existe no extrato e se há um único valor identificável. Para saldo, selecione uma célula de saldo válida. Para rendimento, confira a coluna e a opção de cópia automática. Em caso de dúvida, consulte os valores diretamente.

### A automação de planilhas parou

Leia a mensagem de erro. Confira cabeçalhos, nomes de colunas, acesso aos arquivos e destino. Para combinação, elimine chaves duplicadas ou corrija a chave escolhida. Divida lotes que ultrapassem os limites de tamanho ou linhas.

### O XLSX gerado ficou diferente

Abra a cópia em Excel e confira fórmulas, formatos e totais. Preserve a pasta de trabalho original. A exportação por biblioteca pode não manter todos os recursos especiais do Excel.

## 12. Dados locais e cuidados

Categorias, notas, fluxos, áreas e preferências ficam nos dados locais do perfil do Atlas. Trabalhos e Backups contêm cópias locais e podem incluir dados sensíveis. Use pastas autorizadas pela organização e siga as regras internas de acesso, retenção e descarte.

As automações descritas processam arquivos no computador. A consulta ao Excel monitora a seleção para localizar o extrato e oferecer indicações. Ela não altera células da planilha. Não compartilhe extratos ou planilhas reais em repositórios públicos.

## 13. Desenvolvimento e empacotamento

Para executar a partir do código, instale Node.js 20 ou superior e rode `npm ci` e `npm start` na raiz do projeto. No Windows, `npm run dist` gera o instalador NSIS. O processo compila o monitor do Excel com o compilador do .NET Framework 4 disponível no Windows.

O comando `npm test` executa os testes automatizados disponíveis para a orientação do Excel e a seleção do PDF recente. O workflow Build Atlas Hub Windows gera o instalador no GitHub Actions. A validação final da integração com o Excel e dos atalhos deve ser feita em Windows.

A pasta padrão dos extratos no Windows é `G:\DICOF\Financeiro 2026\04 - EXTRATOS - DIÁRIOS\12 - DEZEMBRO`. A unidade precisa estar conectada e acessível ao perfil atual. O Atlas não altera as permissões da rede.
