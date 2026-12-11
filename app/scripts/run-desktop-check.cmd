@echo off
setlocal
cd /d "%~dp0.."
set "APP=%~dp0.."
set "EXE=%APP%\node_modules\electron\dist\electron.exe"
set "LOG=%APP%\..\.cache\desktop-check.log"

echo ===== started %DATE% %TIME% ===== > "%LOG%"
echo user:>> "%LOG%" & whoami >> "%LOG%" 2>&1
echo temp: %TEMP%>> "%LOG%"
echo ELECTRON_RUN_AS_NODE=[%ELECTRON_RUN_AS_NODE%]>> "%LOG%"

del /q "%TEMP%\study-workbench-boot.log" 2>nul
del /q "%TEMP%\study-workbench-probe.json" 2>nul

echo ----- electron --version ----- >> "%LOG%"
"%EXE%" --no-sandbox --version >> "%LOG%" 2>&1
echo version_exit=%ERRORLEVEL% >> "%LOG%"

echo ----- app launch (same args as shortcut) ----- >> "%LOG%"
"%EXE%" --no-sandbox "%APP%" >> "%LOG%" 2>&1
echo app_exit=%ERRORLEVEL% >> "%LOG%"

echo ----- boot log ----- >> "%LOG%"
if exist "%TEMP%\study-workbench-boot.log" (type "%TEMP%\study-workbench-boot.log" >> "%LOG%") else (echo no boot log >> "%LOG%")
echo ===== done %DATE% %TIME% ===== >> "%LOG%"
endlocal
