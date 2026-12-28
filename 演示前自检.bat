@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

rem ============================================================
rem  Pre-demo check for the public Render backend.
rem  Double-click before a demo. It answers two questions:
rem    1. is the instance awake?  -> uptime must be >= 60s
rem    2. is it the right build?  -> commit == last backend change
rem  Details: DEMO.md section 0 / README.md warm-up section
rem ============================================================

set "BASE=https://nl2chart-api.onrender.com"
set "MIN_UPTIME=60"
set "TMPD=%TEMP%"
set "TMPH=%TMPD%\pre_demo_health.txt"
set "TMPC=%TMPD%\pre_demo_status.txt"
set "HV="
set "CV="
set "COMMIT="
set "UPTIME=0"
set "HSTATUS=unknown"
set "AVAILABLE=unknown"
set "MODEL=unknown"
set "EXPECT="

del "%TMPD%\pre_demo_health.json" "%TMPD%\pre_demo_status.json" 2>nul
del "%TMPH%" "%TMPC%" 2>nul

echo ============================================================
echo   Pre-demo check - is the Render backend awake and current?
echo   Target : %BASE%
echo   Rules  : uptime ^>= %MIN_UPTIME%s  and  commit = last backend change
echo ============================================================
echo.
echo If you have not warmed it up yet:
echo   GitHub - Actions - "Keep Render backend awake" - Run workflow
echo   wait about 60s, then run this check again.
echo.

echo [1/3] GET %BASE%/api/health
curl -s --max-time 30 "%BASE%/api/health" -o "%TMPD%\pre_demo_health.json" 2>nul
if exist "%TMPD%\pre_demo_health.json" powershell -NoProfile -Command "try { $j = Get-Content '%TMPD%\pre_demo_health.json' -Raw | ConvertFrom-Json; Set-Content '%TMPH%' -Encoding ascii -Value ($j.data.commit + ' ' + $j.data.uptime + ' ' + $j.data.status) } catch { Set-Content '%TMPH%' -Encoding ascii -Value 'parse_error 0 unknown' }"
if exist "%TMPH%" set /p HV=<"%TMPH%"
if defined HV for /f "tokens=1,2,3" %%a in ("%HV%") do (
    set "COMMIT=%%a"
    set "UPTIME=%%b"
    set "HSTATUS=%%c"
)
echo        status : %HSTATUS%
echo        commit : %COMMIT%
echo        uptime : %UPTIME% s

echo.
echo [2/3] GET %BASE%/api/chat/status
curl -s --max-time 30 "%BASE%/api/chat/status" -o "%TMPD%\pre_demo_status.json" 2>nul
if exist "%TMPD%\pre_demo_status.json" powershell -NoProfile -Command "try { $j = Get-Content '%TMPD%\pre_demo_status.json' -Raw | ConvertFrom-Json; Set-Content '%TMPC%' -Encoding ascii -Value ('' + $j.data.available + ' ' + $j.data.model) } catch { Set-Content '%TMPC%' -Encoding ascii -Value 'false none' }"
if exist "%TMPC%" set /p CV=<"%TMPC%"
if defined CV for /f "tokens=1,2" %%a in ("%CV%") do (
    set "AVAILABLE=%%a"
    set "MODEL=%%b"
)
echo        available : %AVAILABLE%
echo        model     : %MODEL%

echo.
where git >nul 2>nul
if errorlevel 1 goto :summary
for /f "tokens=1" %%a in ('git log -1 --pretty=oneline -- server package.json package-lock.json .github/workflows/deploy-backend.yml 2^>nul') do set "EXPECTFULL=%%a"
if defined EXPECTFULL set "EXPECT=%EXPECTFULL:~0,7%"
if defined EXPECT echo [3/3] expected commit from local git : %EXPECT%
if not defined EXPECT echo [3/3] no local git history - version check skipped

:summary
echo.
echo ============================================================
echo   RESULT
echo ============================================================
if not defined COMMIT goto :res_wait
if /i "%COMMIT%"=="parse_error" goto :res_wait

for /f "delims=0123456789" %%x in ("%UPTIME%") do set "UPTIME=0"
if "%UPTIME%"=="" set "UPTIME=0"
set /a UPTIME_NUM=0
set /a UPTIME_NUM=%UPTIME%
if %UPTIME_NUM% LSS %MIN_UPTIME% goto :res_wait

set "COMMIT7=%COMMIT:~0,7%"
if defined EXPECT if /i not "%COMMIT7%"=="%EXPECT%" goto :res_version
if /i not "%AVAILABLE%"=="true" goto :res_chat
goto :res_pass

:res_pass
echo   [PASS] awake and current
echo          commit  = %COMMIT7%  ^(matches last backend change^)
echo          uptime  = %UPTIME% s
echo          chat    = %AVAILABLE% / %MODEL%
echo          You are good to start the demo.
goto :done

:res_wait
echo   [WAIT] the instance is not warm yet
echo          uptime = %UPTIME% s  ^(cold start of a Render free instance: 30-60s^)
echo          1. GitHub - Actions - Keep Render backend awake - Run workflow
echo          2. wait 60s, then run this script again
echo          3. start the demo only when uptime ^>= %MIN_UPTIME% s
goto :done

:res_version
echo   [CHECK] online commit %COMMIT7% != expected %EXPECT%
echo           Docs-only commits do not rebuild the backend, so a mismatch
echo           means the last backend change is not deployed yet.
echo           Look at GitHub Actions "Deploy Backend to Render" and the
echo           Render Events page.
goto :done

:res_chat
echo   [WARN] backend is warm but chat is not available ^(available=%AVAILABLE%^)
echo          Check DEEPSEEK_API_KEY on Render and GET /api/chat/status.
goto :done

:done
echo.
echo Done. Press any key to close.
pause >nul
