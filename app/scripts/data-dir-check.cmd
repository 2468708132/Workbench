@echo off
setlocal enabledelayedexpansion
set "APP=D:\work_dir\study_workbench\app"
set "EXE=%APP%\node_modules\electron\dist\electron.exe"
set "LOG=D:\work_dir\study_workbench\.cache\data-dir-check.log"
cd /d "%APP%"

echo ===== started %DATE% %TIME% ===== > "%LOG%"
echo TEMP=%TEMP% >> "%LOG%"

for %%D in ("%APPDATA%\StudyWorkbench" "%LOCALAPPDATA%\StudyWorkbench" "D:\work_dir\study_workbench\.cache\userdata-test" "%TEMP%\sw-data-test") do (
  echo. >> "%LOG%"
  echo === %%D === >> "%LOG%"
  if not exist "%%~D" mkdir "%%~D" 2>nul
  echo cmd-write-probe > "%%~D\cmd-write-test.txt" 2>nul
  echo cmd_write_exit=!ERRORLEVEL! >> "%LOG%"
  del /q "%%~D\smoke-result.json" 2>nul
  "%EXE%" "." --no-sandbox --smoke --user-data-dir="%%~D" >> "%LOG%" 2>&1
  echo smoke_exit=!ERRORLEVEL! >> "%LOG%"
  if exist "%%~D\smoke-result.json" (echo smoke_result=ok >> "%LOG%") else (echo smoke_result=missing >> "%LOG%")
  del /q "%%~D\cmd-write-test.txt" 2>nul
)
echo. >> "%LOG%"
echo ===== done %DATE% %TIME% ===== >> "%LOG%"
endlocal
