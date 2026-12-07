# Сборка: статический бандл Vite
FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci --no-audit --no-fund --loglevel=error

COPY . .
RUN npm run build

# Раздача: nginx. nginx.conf — шаблон: при старте контейнера официальный образ
# подставляет в него переменные окружения (EDITOR_LISTEN, EDITOR_PORT, API_UPSTREAM) из docker-compose.yml
FROM nginx:alpine

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/templates/default.conf.template

ENV EDITOR_LISTEN=127.0.0.1 \
    EDITOR_PORT=3010 \
    API_UPSTREAM=http://127.0.0.1:8020 \
    NGINX_ENVSUBST_FILTER=^(EDITOR_LISTEN|EDITOR_PORT|API_UPSTREAM)$

EXPOSE 3010
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
    CMD wget -q -O /dev/null "http://127.0.0.1:${EDITOR_PORT}/health" || exit 1

CMD ["nginx", "-g", "daemon off;"]
