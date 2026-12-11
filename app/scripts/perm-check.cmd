@echo off
setlocal
set "DATA=%APPDATA%\StudyWorkbench"
set "LOG=D:\work_dir\study_workbench\.cache\perm-check.log"

echo ===== started %DATE% %TIME% ===== > "%LOG%"
echo --- whoami /all --- >> "%LOG%"
whoami /all >> "%LOG%" 2>&1
echo --- icacls --- >> "%LOG%"
icacls "%DATA%" >> "%LOG%" 2>&1
echo --- write file test --- >> "%LOG%"
echo hello > "%DATA%\_writetest.txt"
echo write_exit=%ERRORLEVEL% >> "%LOG%"
echo --- mkdir test --- >> "%LOG%"
mkdir "%DATA%\_dirtest" 2>>"%LOG%"
echo mkdir_exit=%ERRORLEVEL% >> "%LOG%"
echo --- lockfile test --- >> "%LOG%"
echo x > "%DATA%\SingletonLock"
echo lock_exit=%ERRORLEVEL% >> "%LOG%"
echo --- dir --- >> "%LOG%"
dir /a "%DATA%" >> "%LOG%" 2>&1
rmdir /q "%DATA%\_dirtest" 2>nul
del /q "%DATA%\_writetest.txt" "%DATA%\SingletonLock" 2>nul
echo ===== done ===== >> "%LOG%"
endlocal
