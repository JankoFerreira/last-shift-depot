# Build the game, then run the small Node server that serves it and hosts co-op rooms (/ws).
FROM node:22-alpine AS build
WORKDIR /app
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=80 DATA_DIR=/app/data
COPY package*.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY --from=build /app/server-dist ./server-dist
COPY --from=build /app/dist ./dist
# coin accounts live here: mount a persistent volume at /app/data so redeploys keep them
RUN mkdir -p /app/data
VOLUME /app/data
EXPOSE 80
CMD ["node", "server/index.mjs"]
