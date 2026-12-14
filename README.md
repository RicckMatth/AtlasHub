# Atlas Hub

Hub local de trabalho para Windows. Reúne navegação de arquivos, áreas de trabalho e automações visuais em uma interface HTML executada dentro do Electron.

## O que já está no aplicativo

- Explorador para pastas que o usuário conecta explicitamente, com navegação, busca na pasta aberta, criação de pasta, favoritos, renomeação e envio à Lixeira do Windows.
- Identificação visual pelo nome da pasta do perfil atual do Windows. A configuração do Hub fica separada por conta do Windows.
- Áreas de trabalho que agrupam pastas sem mover nem duplicar os arquivos de origem.
- Construtor visual de automações em sequência: buscar arquivos, filtrar por extensão, copiar para outra pasta conectada e gerar inventário CSV.
- Execução local com confirmação. As ações de cópia e relatório criam saídas nas pastas conectadas e preservam os arquivos de origem.
- PDFs, planilhas e demais documentos abrem no aplicativo padrão configurado no Windows. O Atlas Hub não empacota editores próprios de PDF ou planilha.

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

O instalador NSIS é por usuário, permite escolher a pasta de instalação e cria atalhos no menu Iniciar e na área de trabalho. Também é gerado automaticamente pelo workflow **Build Atlas Hub Windows** no GitHub Actions. O artefato aparece nos resultados da execução como `AtlasHub-Setup-Windows`.

## Dados e segurança

O aplicativo não solicita privilégios de administrador. Somente as pastas conectadas pelo usuário ficam disponíveis no Hub. Preferências, áreas de trabalho e fluxos salvos ficam no diretório de dados do Atlas Hub da conta atual do Windows. Não conecte pastas que não tenha autorização para acessar.

As automações visuais desta etapa oferecem ações locais de cópia e geração de relatório. Ao abrir um PDF ou uma planilha pelo Hub, o Windows encaminha o arquivo ao programa padrão associado à extensão (por exemplo, leitor de PDF ou Excel). O Atlas Hub não modifica esses arquivos ao apenas abri-los.
