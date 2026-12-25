# The main part of My Own Story: the page, the stories, energy and the café. The narrator runs on the PC with the GPU
# (narrator.py). See README, "On a NAS, with Docker".
FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 STORY_DATA=/data STORY_LOCAL_CONFIG=/data/config.local.json
WORKDIR /app
COPY server.py config.json characters.json ./
COPY mos ./mos
COPY static ./static
VOLUME /data
EXPOSE 8765
HEALTHCHECK --interval=60s --timeout=5s --start-period=15s CMD ["python", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:8765/', timeout=4)"]
CMD ["python", "server.py"]
