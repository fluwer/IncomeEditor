#!/usr/bin/env bash
# Деплой редактора на сервер: закоммиченный код → сервер → docker compose.
# Запуск вручную: ./deploy.sh (настройки в .env) или SSH_HOST=… SSH_USER=… ./deploy.sh.
# Его же вызывает GitHub Actions (.github/workflows/deploy.yml).
# rsync не нужен: код уходит через git archive | ssh tar — работает и в Git Bash на Windows.

set -euo pipefail
cd "$(dirname "$0")"

# .env: переменные окружения важнее значений из файла
if [ -f .env ]; then
    while IFS='=' read -r key value; do
        [[ "$key" =~ ^[A-Z_][A-Z0-9_]*$ ]] || continue
        [ -n "${!key:-}" ] || export "$key=$value"
    done < <(grep -v '^[[:space:]]*#' .env | tr -d '\r')
fi

SSH_HOST="${SSH_HOST:-}"
SSH_USER="${SSH_USER:-}"
SSH_PORT="${SSH_PORT:-22}"
DEPLOY_PATH="${DEPLOY_PATH:-/etc/income/frontend/income_editor}"
EDITOR_PORT="${EDITOR_PORT:-3010}"

if [ -z "$SSH_HOST" ] || [ -z "$SSH_USER" ]; then
    echo "Укажите SSH_HOST и SSH_USER в .env или в окружении: SSH_HOST=server SSH_USER=user ./deploy.sh" >&2
    exit 1
fi

TARGET="$SSH_USER@$SSH_HOST"
SSH=(ssh -p "$SSH_PORT" -o BatchMode=yes "$TARGET")

echo "=== Income Editor: деплой $(git rev-parse --short HEAD) → $TARGET:$DEPLOY_PATH ==="
if [ -n "$(git status --porcelain)" ]; then
    echo "Внимание: есть незакоммиченные изменения — на сервер уйдёт только закоммиченный код (HEAD)."
fi

echo "1/3 Отправка кода..."
# чистим каталог, кроме серверного .env (аналог rsync --delete), и распаковываем HEAD
"${SSH[@]}" "mkdir -p '$DEPLOY_PATH' && find '$DEPLOY_PATH' -mindepth 1 -maxdepth 1 ! -name .env -exec rm -rf {} +"
git archive --format=tar HEAD | "${SSH[@]}" "tar -x -C '$DEPLOY_PATH'"

echo "2/3 Сборка и перезапуск контейнера..."
"${SSH[@]}" "cd '$DEPLOY_PATH' && docker compose up -d --build --force-recreate --remove-orphans && docker image prune -f >/dev/null && docker compose logs --tail=30"

echo "3/3 Проверка..."
for i in 1 2 3 4 5; do
    if "${SSH[@]}" "curl -fsS http://127.0.0.1:$EDITOR_PORT/health" >/dev/null 2>&1; then
        echo "Готово: http://$SSH_HOST:$EDITOR_PORT"
        exit 0
    fi
    sleep 2
done
echo "Контейнер не ответил на /health — смотрите: ssh $TARGET 'cd $DEPLOY_PATH && docker compose logs'" >&2
exit 1
