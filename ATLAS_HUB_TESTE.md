# Atlas Hub — teste local

O programa permite adicionar pastas autorizadas, localizar arquivos, listar documentos recentes e confirmar uma automação de detalhamento. A automação atual cria um relatório `.txt` de teste e não altera os originais.

## Testar com Python

```bat
py atlas_hub.py
```

## Gerar o EXE

```bat
build_atlas.bat
```

O instalador do PyInstaller pode ser bloqueado pela rede corporativa. Nesse caso, o `atlas_hub.py` continua funcionando sem administrador. Outra opção é instalar o PyInstaller em um computador com internet, gerar o `dist\\AtlasHub.exe` e copiar somente esse executável para o PC de teste.
