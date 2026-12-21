@echo off
chcp 65001 >nul
title Assistant TEDO - NE PAS FERMER
cd /d "%~dp0"
if not exist node_modules (
  echo  Lancez d'abord "Installer.bat".
  pause
  exit /b 1
)
echo  Ouverture de l'Assistant TEDO dans votre navigateur...
node server.js
pause
