FROM node:22-slim

# ffmpeg with libass (Arabic captions) + fonts
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg fonts-noto-core fontconfig ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund

COPY . .
COPY fonts/ /usr/share/fonts/truetype/hikayat/
RUN fc-cache -f >/dev/null 2>&1 || true

ENV NODE_ENV=production
ENV PORT=10000
ENV DATA_DIR=/app/data
EXPOSE 10000
CMD ["node", "server.js"]
