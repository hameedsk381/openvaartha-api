FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /studio
COPY server.mjs index.html studio.js studio.css ./
USER node
ENV REEL_BIND=0.0.0.0 REEL_PORT=4317
EXPOSE 4317
CMD ["node", "server.mjs"]
