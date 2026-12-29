@echo off
rem Startet den Nachtfalk Client per Doppelklick.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js fehlt. Installiere es von https://nodejs.org und starte diese Datei neu. & pause & exit /b 1)
if not exist node_modules call npm.cmd ci || (pause & exit /b 1)
call npm.cmd start || pause
