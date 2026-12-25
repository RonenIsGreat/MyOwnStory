@echo off
rem The narrator on its own, for a My Own Story app that runs on another computer (see README, "The narrator on your PC").
rem Gets the newest version first; without internet, or with changes of your own here, it just starts what is there.
cd /d "%~dp0"
git pull --ff-only
".venv\Scripts\python.exe" narrator.py
pause
