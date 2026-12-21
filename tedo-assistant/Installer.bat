@echo off
chcp 65001 >nul
title Installation - Assistant TEDO
cd /d "%~dp0"
echo.
echo  === Installation de l'Assistant TEDO ===
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo  [!] Node.js n'est pas installe.
  echo      Telechargez la version "LTS" sur https://nodejs.org puis relancez ce fichier.
  start https://nodejs.org/fr/download
  pause
  exit /b 1
)
echo  1/2 Installation des composants...
call npm install --no-audit --no-fund
if errorlevel 1 ( echo  [!] Echec de npm install. & pause & exit /b 1 )
echo  2/2 Installation du navigateur de secours (si Google Chrome est absent)...
call npx playwright install chromium
echo.
echo  === Installation terminee. Double-cliquez maintenant sur "Lancer.bat". ===
pause
