# Atlas Hub

Hub local de trabalho para Windows, com interface HTML executada dentro do Electron.

## Recursos

- Explorador visual de unidades e pastas que o perfil atual do Windows consegue ler, incluindo unidades de rede mapeadas. Navegação por duplo clique, busca local, seleção múltipla e abertura de PDF/Excel no aplicativo padrão do sistema.
- Ações de contexto no clique direito: categorizar, automatizar, clonar, criar backup local, incluir em área de trabalho e registrar uma nota de modificação.
- Edições de pastas protegidas por cópia: criar, renomear e remover itens somente dentro de `Trabalhos`, a área de cópias locais do Atlas Hub. Os arquivos de origem permanecem preservados.
- Áreas de trabalho com categoria, prioridade, ordem personalizada e itens mistos (pastas e arquivos). Os fluxos visuais podem usar uma pasta ou uma área como origem.
- Automações visuais para ler uma ou mais planilhas Excel/CSV, definir de 1 a 5 linhas de cabeçalho, ignorar totais/subtotais, filtrar linhas por coluna, combinar arquivos por uma chave única e separar até 30 cenários em abas de um novo arquivo Excel. Também pode copiar arquivos e gerar inventários.
- **Unificar PDFs por conta:** automação própria que reconhece os pares pelo número da conta, permite revisar/pular cada par e cria apenas o PDF unificado, com conta corrente seguida pela aplicação.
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
