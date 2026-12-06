# ---- Stage 1: Build ----
FROM node:20-alpine AS build

WORKDIR /app

COPY package*.json ./

RUN npm ci --production

COPY . .

# ---- Stage 2: Runtime ----
FROM node:20-alpine

RUN addgroup -S appgroup && adduser -S appuser -G appgroup

WORKDIR /app

COPY --from=build --chown=appuser:appgroup /app /app

EXPOSE 8081

USER appuser

CMD ["node", "server.js"]
