#!/bin/sh
# Testa a migration num Postgres descartável. Precisa dos programas do PostgreSQL instalados.
set -e
cd "$(dirname "$0")"
B=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
D=$(mktemp -d); chmod 755 "$D"
U=""; if [ "$(id -u)" = 0 ]; then chown postgres "$D"; U="runuser -u postgres --"; fi
trap '$U "$B/pg_ctl" -D "$D/d" -m immediate stop >/dev/null 2>&1; rm -rf "$D"' EXIT
$U "$B/initdb" -D "$D/d" -A trust -E UTF8 --locale=C.UTF-8 >/dev/null
$U "$B/pg_ctl" -D "$D/d" -o "-k $D -c listen_addresses=''" -w start >/dev/null
P="$U psql -h $D -d postgres -qAt -v ON_ERROR_STOP=1"
$P < preparo.sql
$P < ../../supabase/migrations/20261222000000_tilibra_base.sql
$P < permissoes.sql | tail -1
$P < ../../supabase/desfazer_tilibra_base.sql
