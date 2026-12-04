@echo off
setlocal
rem This preview has its own data home; production conversations stay separate.
set "INFERINT_ALPHA_BUILD=@@ALPHA_BUILD@@"
if "%INFERINT_ALPHA_BUILD:~0,1%"=="@" (
  echo This is an unrendered release template. Use a staged alpha package.
  exit /b 1
)
set "INFERINT_DATA_DIR=%LOCALAPPDATA%\Inferint-Alpha\%INFERINT_ALPHA_BUILD%"
if not exist "%INFERINT_DATA_DIR%\temp" mkdir "%INFERINT_DATA_DIR%\temp"
if errorlevel 1 exit /b 1
set "TEMP=%INFERINT_DATA_DIR%\temp"
set "TMP=%TEMP%"
set "ELECTRON_RUN_AS_NODE="
set "NODE_OPTIONS="
set "INFERINT_PACKAGE_TEST_DIR="
set "INFERINT_ALPHA_FIXTURES="
set "INFERINT_ALPHA_PHASE="
set "INFERINT_PROMOTE_NOTIFICATION_SHORTCUT="
start "" "%~dp0app\Inferint.exe" --inferint-alpha
