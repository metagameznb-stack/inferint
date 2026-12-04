@echo off
set "INFERINT_DATA_DIR=%~dp0desktop-data"
set "TEMP=%~dp0.cache\temp"
set "TMP=%TEMP%"
start "" "%~dp0dist-0.54.2\win-unpacked\Inferint.exe"
