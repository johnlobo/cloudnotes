#!/usr/bin/env bash
# Run on VPS1 by the release workflow, using the app's SSH credentials.
set -euo pipefail
source_sha="${1:?Full source commit SHA required}"
[[ "$source_sha" =~ ^[0-9a-f]{40}$ ]] || { echo 'Invalid source commit'; exit 1; }
app_dir=/home/ubuntu/docker/notes
caddy_file=/home/ubuntu/docker/caddy/Caddyfile
source_base="https://raw.githubusercontent.com/johnlobo/notes/$source_sha"
test -f "$caddy_file" || { echo "Missing Caddy configuration: $caddy_file"; exit 1; }
docker network inspect proxy >/dev/null
docker inspect caddy >/dev/null
mkdir -p "$app_dir"
staging_dir="$(mktemp -d)"
trap 'rm -rf "$staging_dir"' EXIT
curl -fsSL "$source_base/compose.yml" -o "$staging_dir/compose.yml"
curl -fsSL "$source_base/deploy/notes.caddy" -o "$staging_dir/notes.caddy"
if test -f "$app_dir/compose.yml"; then
    cp "$app_dir/compose.yml" "$app_dir/compose.yml.bak-$(date -u +%Y%m%dT%H%M%SZ)"
fi
cp "$staging_dir/compose.yml" "$app_dir/compose.yml"
cd "$app_dir"
docker compose config -q
docker compose pull notes
docker compose up -d --no-build notes
ready=false
for attempt in $(seq 1 30); do
    if docker exec notes node -e 'fetch("http://127.0.0.1:3000/admin").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' >/dev/null 2>&1; then
        ready=true
        break
    fi
    sleep 2
done
"$ready" || { echo 'Notes did not become ready; Caddy has not been changed.'; exit 1; }
# Preserve existing sites. If this hostname already exists, keep its routing intact.
if ! grep -Eq '^[[:space:]]*notes\.vps1\.digitalpartners\.es([[:space:]]|\{)' "$caddy_file"; then
    caddy_backup="$caddy_file.bak-notes-$(date -u +%Y%m%dT%H%M%SZ)"
    cp "$caddy_file" "$caddy_backup"
    printf '\n' >> "$caddy_file"
    cat "$staging_dir/notes.caddy" >> "$caddy_file"
    if ! docker exec caddy caddy validate --config /etc/caddy/Caddyfile; then
        cat "$caddy_backup" > "$caddy_file"
        echo 'Caddy validation failed; original configuration restored.'
        exit 1
    fi
    if ! docker exec caddy caddy reload --config /etc/caddy/Caddyfile; then
        cat "$caddy_backup" > "$caddy_file"
        docker exec caddy caddy reload --config /etc/caddy/Caddyfile
        echo 'Caddy reload failed; original configuration restored.'
        exit 1
    fi
fi
printf '%s\n' 'Notes ready: https://notes.vps1.digitalpartners.es/admin'

printf 'NOTES_DEPLOY_OK %s\n' "$source_sha"
