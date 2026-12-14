@echo off
setlocal
title Atlas Hub - Criar instalador

where npm >nul 2>nul
if errorlevel 1 (
    echo Node.js 20 ou superior nao foi encontrado.
    echo Instale o Node.js e execute este arquivo novamente.
    pause
    exit /b 1
)

echo Preparando dependencias do Atlas Hub...
call npm ci
if errorlevel 1 (
    echo Nao foi possivel instalar as dependencias.
    pause
    exit /b 1
)

echo Criando o instalador Windows...
call npm run dist
if errorlevel 1 (
    echo A compilacao falhou. Consulte as mensagens acima.
    pause
    exit /b 1
)

echo.
echo Instalador disponivel na pasta dist.
pause
