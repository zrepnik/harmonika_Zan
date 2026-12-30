FROM python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /repertoar
COPY server/requirements.txt server/
RUN pip install --no-cache-dir -r server/requirements.txt
COPY index.html sw.js manifest.webmanifest ./
COPY css css
COPY js js
COPY icons icons
COPY server/*.py server/
RUN useradd -m repertoar && mkdir /cache && chown repertoar /cache
USER repertoar
ENV CACHE_DIR=/cache
EXPOSE 8080
CMD ["python", "server/server.py"]
