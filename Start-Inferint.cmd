@echo off
set "INFERINT_DATA_DIR=%~dp0desktop-data"
set "TEMP=%~dp0.cache\temp"
set "TMP=%TEMP%"
start "" "%~dp0dist-0.38.0\win-unpacked\Inferint.exe"
