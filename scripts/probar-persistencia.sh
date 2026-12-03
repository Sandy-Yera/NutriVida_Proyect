#!/usr/bin/env bash
# Prueba de persistencia real (EFT): React ↔ Spring Boot ↔ MySQL, con los contenedores de
# docker-compose.yml ya arriba (./scripts/levantar.sh). Hace por la API lo mismo que la prueba
# del profesor y revisa cada paso con un SELECT directo a MySQL:
#   1. login con una cuenta de la base        5. detiene front y back y reinicia MySQL
#   2. crea un paciente de prueba             6. levanta todo y el registro sigue ahí
#   3. lo encuentra en la tabla usuario       7. lo elimina y ya no está en la tabla
#   4. lo modifica y ve el cambio en la tabla 8. con ms-clinica apagado la API responde error
# Uso (Linux, macOS o Git Bash):  ./scripts/probar-persistencia.sh
# Requiere: docker y curl. No borra el volumen de MySQL (nunca usa down -v).
set -uo pipefail
cd "$(dirname "$0")/.."

API_USUARIOS="http://localhost:8081"
WEB="http://localhost:$(grep -E '^WEB_PORT=' .env 2>/dev/null | cut -d= -f2 | tr -d '\r' || true)"
[ "$WEB" = "http://localhost:" ] && WEB="http://localhost:8080"
fallas=0

pasa() { printf '[PASA]  %s\n' "$1"; }
falla() { printf '[FALLA] %s\n' "$1"; fallas=$((fallas + 1)); }

# SELECT en nutrivida_usuarios con el usuario de la app (la clave no se muestra en pantalla).
sql() {
  docker compose exec -T mysql sh -c \
    'MYSQL_PWD="$MYSQL_PASSWORD" mysql -u"$MYSQL_USER" -N -B nutrivida_usuarios -e "$0"' "$1" 2>/dev/null | tr -d '\r'
}

# Espera a que MySQL y los 3 microservicios queden healthy (máx. 6 min).
esperar_sanos() {
  for _ in $(seq 1 72); do
    sanos=$(docker compose ps --format '{{.Service}} {{.Health}}' | grep -c ' healthy$' || true)
    [ "$sanos" -ge 4 ] && return 0
    sleep 5
  done
  return 1
}

json() { sed -n "s/.*\"$1\":\"\\([^\"]*\\)\".*/\\1/p"; }

login() {
  curl -s -X POST "$API_USUARIOS/api/auth/login" -H 'Content-Type: application/json' \
    -d '{"correo":"admin@nutrivida.cl","clave":"Admin2026!"}' | json token
}

# RUT válido y distinto en cada corrida (dígito verificador módulo 11).
rut_valido() {
  local n=$((20000000 + $(date +%s) % 9000000)) s=0 m=2 d r
  local x=$n
  while [ "$x" -gt 0 ]; do s=$((s + (x % 10) * m)); x=$((x / 10)); m=$((m == 7 ? 2 : m + 1)); done
  r=$((11 - s % 11))
  case $r in 11) d=0 ;; 10) d=K ;; *) d=$r ;; esac
  printf '%d.%03d.%03d-%s' $((n / 1000000)) $((n / 1000 % 1000)) $((n % 1000)) "$d"
}

echo "== 0. Contenedores"
if esperar_sanos; then pasa "MySQL y los 3 microservicios están healthy"; else falla "faltan servicios healthy (./scripts/levantar.sh)"; exit 1; fi

echo "== 1. Login con una cuenta que está en la base"
cuentas=$(sql "SELECT COUNT(*) FROM usuario WHERE correo='admin@nutrivida.cl' AND activo=1")
token=$(login)
if [ "$cuentas" = "1" ] && [ -n "$token" ]; then pasa "admin@nutrivida.cl existe en MySQL y ms-usuarios entregó el JWT"; else falla "login (cuenta en base: '$cuentas')"; exit 1; fi

echo "== 2. Crear un registro desde la API"
correo="persistencia.$(date +%s)@correo.cl"
creado=$(curl -s -X POST "$API_USUARIOS/api/usuarios" -H "Authorization: Bearer $token" -H 'Content-Type: application/json' \
  -d "{\"nombre\":\"Prueba\",\"apellido\":\"Persistencia\",\"rut\":\"$(rut_valido)\",\"correo\":\"$correo\",\"telefono\":\"+56 9 3333 0001\",\"rol\":\"PACIENTE\",\"clave\":\"Clave2026!\"}")
id=$(echo "$creado" | json id)
if [ -n "$id" ]; then pasa "POST /api/usuarios creó $id ($correo)"; else falla "POST /api/usuarios: $creado"; exit 1; fi

echo "== 3. Comprobarlo directo en MySQL"
fila=$(sql "SELECT id, correo, telefono FROM usuario WHERE id='$id'")
echo "   SELECT → $fila"
[ -n "$fila" ] && pasa "el registro está en nutrivida_usuarios.usuario" || falla "no aparece en la tabla"

echo "== 4. Modificarlo y verificar el cambio"
curl -s -o /dev/null -X PATCH "$API_USUARIOS/api/usuarios/$id" -H "Authorization: Bearer $token" \
  -H 'Content-Type: application/json' -d '{"telefono":"+56 9 3333 0002"}'
tel=$(sql "SELECT telefono FROM usuario WHERE id='$id'")
echo "   SELECT telefono → $tel"
[ "$tel" = "+56 9 3333 0002" ] && pasa "PATCH guardó el teléfono nuevo en MySQL" || falla "el teléfono no cambió en la tabla"

echo "== 5. Detener frontend y backend, y reiniciar MySQL"
docker compose stop frontend ms-usuarios ms-citas ms-clinica >/dev/null 2>&1
docker compose restart mysql >/dev/null 2>&1
pasa "frontend y microservicios detenidos; MySQL reiniciado (el volumen se conserva)"

echo "== 6. Levantar todo y comprobar que el registro sigue"
docker compose up -d >/dev/null 2>&1
if esperar_sanos; then
  token=$(login)
  codigo=$(curl -s -o /tmp/nutrivida-persistencia.json -w '%{http_code}' "$API_USUARIOS/api/usuarios/$id" -H "Authorization: Bearer $token")
  tel=$(json telefono < /tmp/nutrivida-persistencia.json)
  echo "   GET /api/usuarios/$id → HTTP $codigo, teléfono $tel"
  [ "$codigo" = "200" ] && [ "$tel" = "+56 9 3333 0002" ] && pasa "después del reinicio el registro y su cambio siguen ahí" || falla "el registro no sobrevivió al reinicio"
else
  falla "los servicios no volvieron a quedar healthy"
fi

echo "== 7. Eliminarlo y verificar que ya no existe"
curl -s -o /dev/null -X PATCH "$API_USUARIOS/api/usuarios/$id/estado" -H "Authorization: Bearer $token" \
  -H 'Content-Type: application/json' -d '{"activo":false}'
borrado=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE "$API_USUARIOS/api/usuarios/$id" -H "Authorization: Bearer $token")
quedan=$(sql "SELECT COUNT(*) FROM usuario WHERE id='$id'")
echo "   DELETE → HTTP $borrado · SELECT COUNT(*) → $quedan"
[ "$borrado" = "204" ] && [ "$quedan" = "0" ] && pasa "el registro ya no está en la base" || falla "el registro sigue en la base"

echo "== 8. Prueba adicional: backend apagado"
docker compose stop ms-clinica >/dev/null 2>&1
codigo=$(curl -s -o /dev/null -w '%{http_code}' "$WEB/api/servicios")
echo "   con ms-clinica detenido, GET $WEB/api/servicios → HTTP $codigo"
[ "$codigo" != "200" ] && pasa "la API informa el error (la app muestra 'No se pudo conectar'), sin datos simulados" || falla "respondió 200 con ms-clinica apagado"
docker compose start ms-clinica >/dev/null 2>&1

echo
if [ "$fallas" -eq 0 ]; then echo "VEREDICTO: PASA (persistencia real en MySQL)"; else echo "VEREDICTO: FALLA ($fallas paso(s))"; fi
exit "$fallas"
