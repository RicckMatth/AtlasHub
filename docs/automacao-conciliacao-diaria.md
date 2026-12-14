# Conciliação diária de extratos — Atlas Hub

## O que o lote de referência mostra

O conjunto enviado contém 32 PDFs, correspondentes a 16 pares de extratos: um de conta corrente e um de aplicação por número de conta. Os 16 números de conta encontram abas na pasta de trabalho mensal. Há 17 abas de contas no arquivo, portanto uma delas não aparece no lote. O PDF já unido tem 52 páginas. A pasta de trabalho também contém lançamentos datados de 11/12 em algumas abas; qualquer execução sobre esse dia precisa sinalizar possível repetição.

As abas de conta seguem, em geral, a estrutura `Data`, `Histórico`, `Documento`, `Saldo anterior`, `Rendimento acumulado do dia`, `Entrada`, `Saída` e `Saldo`. Os PDFs de conta corrente apresentam o extrato diário; os PDFs de aplicação apresentam movimentos e indicadores como rendimento bruto e líquido. O casamento por conta é um bom ponto de partida, mas o lote não permite afirmar que todo lançamento bancário deva ser copiado literalmente: históricos, categorias, transferências e protocolos da planilha podem exigir regras de negócio próprias.

## Três automações independentes

1. **Unificar PDFs** — selecionar todos os PDFs, informar nome e destino, parear por conta e revisar cada par. A saída é um PDF consolidado que abre automaticamente para conferência; essa automação não abre nem altera Excel.
2. **Preencher dados básicos** — selecionar PDFs de conta corrente e a pasta mensal. A rotina propõe data, histórico, documento, saldo anterior, entradas, saídas e saldo; pede confirmação individual em cada aba e cria uma cópia.
3. **Rendimentos e regras avançadas** — selecionar PDFs de aplicação e a pasta mensal. A rotina propõe rendimento bruto e, depois de validadas, outras regras por condição; pede confirmação individual em cada aba e cria outra cópia.

As três automações podem ser executadas em separado. As etapas 2 e 3 não dependem da saída da etapa 1 para ler os extratos. As duas que escrevem na planilha preservam o arquivo de origem.

## Regras de segurança e consistência

- Processamento local; arquivos e valores não são enviados a serviços externos.
- Parear pelo número de conta normalizado, não pela ordem alfabética nem pelo sufixo `(1)` do nome do arquivo.
- Não substituir dados, fórmulas ou abas existentes silenciosamente.
- Ao detectar a data já presente, alertar e exigir revisão. A prevenção de duplicidade compara valor e histórico na data informada.
- Preservar o original e registrar os campos de origem usados para cada proposta.
- O rendimento bruto só vai para a coluna “rendimento acumulado do dia” quando a pessoa revisar e confirmar aquela aba. A regra de período ainda precisa ser validada pela equipe.

## O que já está no Atlas Hub

- **Unificação:** agrupa e revisa cada par completo; pares incompletos podem ser pulados, mas não incluídos na saída. Pergunta o nome e destino, gera somente o PDF corrente→aplicação e tenta abri-lo para conferência.
- **Dados básicos:** associa conta e aba, edita a prévia e pede confirmação por aba; gera somente a cópia `.xlsx` básica.
- **Avançada:** extrai “Rendimento Bruto (+)”, permite correção e confirmação por aba; gera somente a cópia `.xlsx` avançada.
- Abas sem correspondência aparecem como “sem PDF” e não podem ser confirmadas.

O extrator inicial cobre PDFs com camada de texto. Ele não faz OCR, não categoriza históricos contábeis e não infere protocolos ou categorias por descrição. As colunas propostas seguem a estrutura observada nas abas: data, histórico, documento, saldo anterior, rendimento bruto, entrada, saída e saldo. A pessoa revisora pode corrigir os campos editáveis da prévia antes de confirmar.

## Etapas de implementação

### Etapa A — leitura e pareamento (implementada; precisa de validação no executável)

Importar PDFs com texto selecionável, identificar conta, tipo e período, agrupar os pares e mapear abas. Mostrar cobertura, exceções e duplicidades sem editar a planilha.

### Etapa B — leitura básica e revisão (primeira versão implementada)

Extrair os campos bancários e de aplicação com texto selecionável; oferecer edição dos campos disponíveis e confirmação obrigatória por aba. Validar amostras contra os lançamentos já existentes antes do uso operacional.

### Etapa C — rendimentos e regras avançadas (pendente validar regras contábeis)

Validar por conta quais valores do demonstrativo de aplicação devem entrar na planilha: rendimento bruto/líquido, IR, IOF, aplicações, resgates e condições. Não tratar “Rendimento Bruto (+)” como valor diário sem essa confirmação.

### Etapa D — cópia, preservação e auditoria (primeira versão de cópia implementada; pendente validar fidelidade do Excel)

Criar cópia da pasta de trabalho e escrever somente em células aprovadas. A gravação em `.xlsx` está implementada, mas ainda precisa de validação de fidelidade de fórmulas/estilos no Excel instalado e de relatório de execução antes de uso oficial.

## Limites da análise do lote

O lote comprova o pareamento e a estrutura das abas, mas não define com segurança todas as regras de classificação e lançamento. A rotina precisa validar amostras por aba, sobretudo o uso do rendimento bruto, saldos, transferências, documentos e descrição contábil. Por isso, a automação deve começar assistida e tornar regras reutilizáveis apenas depois da aprovação explícita do responsável.

## Próxima validação necessária

Executar cada etapa em cópias de teste no Excel usado pelo setor e comparar aba por aba com o procedimento manual. Só depois dessa conferência devem ser acrescentadas regras avançadas específicas (por exemplo, aplicações, resgates, IR/IOF e cenários condicionais) e liberado o uso em rotina oficial.
