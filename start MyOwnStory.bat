@echo off
rem My Own Story - runs the narrator's model itself (no KoboldCpp needed for the story).
rem For pictures, start KoboldCpp with only the image model (see README, Character pictures).
cd /d "%~dp0"
".venv\Scripts\python.exe" server.py
pause
