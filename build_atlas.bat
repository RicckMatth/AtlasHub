@echo off
setlocal
echo Verificando o PyInstaller...
py -m PyInstaller --version >nul 2>&1
if errorlevel 1 (
    echo.
    echo PyInstaller nao esta instalado neste computador.
    echo A instalacao automatica foi bloqueada pela rede/proxy ou pelo certificado SSL.
    echo.
    echo Este script nao conseguiu gerar o executavel.
    echo O arquivo atlas_hub.py continua funcionando com: py atlas_hub.py
    echo.
    pause
    exit /b 1
)
py -m PyInstaller --noconfirm --onefile --windowed --name AtlasHub atlas_hub.py
if errorlevel 1 (
    echo.
    echo O PyInstaller foi encontrado, mas a compilacao falhou.
    pause
    exit /b 1
)
echo.
echo Executavel criado em dist\AtlasHub.exe
pause
