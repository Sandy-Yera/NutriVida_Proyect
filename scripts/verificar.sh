#!/usr/bin/env bash
# Verificación de NutriVida desde Linux, macOS o Git Bash (equivale a scripts/verificar.ps1):
#   1. backend : mvnw verify en los 3 microservicios: pruebas unitarias y PersistenciaMysqlIT,
#                que corre contra MySQL 8.4 real en un contenedor (necesita Docker y JDK 21).
#   2. sin H2  : ni src/main ni el .jar de cada servicio contienen H2.
#   3. frontend: Vitest, ESLint, build de producción y que el bundle no traiga claves demo.
# Termina con una tabla PASA/FALLA. Código de salida 0 solo si todo pasa.
#   ./scripts/verificar.sh            # todo
#   ./scripts/verificar.sh backend    # solo los microservicios
#   ./scripts/verificar.sh frontend   # solo el frontend
set -uo pipefail
cd "$(dirname "$0")/.."
raiz=$(pwd)
solo=${1:-todo}
resultados=()
fallas=0

anotar() {
  if [ "$2" -eq 0 ]; then resultados+=("PASA   $1"); else resultados+=("FALLA  $1"); fallas=$((fallas + 1)); fi
}

if [ "$solo" = todo ] || [ "$solo" = backend ]; then
  for s in ms-usuarios ms-citas ms-clinica; do
    echo "== $s: mvnw verify"
    # mvn si está instalado; si no, el wrapper del proyecto (descarga Maven la primera vez).
    if command -v mvn >/dev/null 2>&1; then maven=mvn; else maven="sh ./mvnw"; fi
    (cd "backend/$s" && $maven -B -q verify) > "/tmp/nutrivida-verificar-$s.log" 2>&1
    anotar "$s: JUnit + PersistenciaMysqlIT (log en /tmp/nutrivida-verificar-$s.log)" $?
    if grep -rqi "h2" "backend/$s/src/main"; then h2=1; else h2=0; fi
    jar=$(ls "backend/$s"/target/*.jar 2>/dev/null | head -1)
    if [ -n "$jar" ] && unzip -l "$jar" | grep -qi "h2"; then h2=1; fi
    anotar "$s: sin H2 en src/main ni en el .jar" $h2
  done
fi

if [ "$solo" = todo ] || [ "$solo" = frontend ]; then
  cd "$raiz/frontend"
  [ -d node_modules ] || npm ci --no-audit --no-fund > /tmp/nutrivida-verificar-npm.log 2>&1
  echo "== frontend: Vitest"; npm test --silent > /tmp/nutrivida-verificar-vitest.log 2>&1; anotar "Vitest" $?
  echo "== frontend: ESLint"; npm run lint --silent > /tmp/nutrivida-verificar-lint.log 2>&1; anotar "ESLint" $?
  echo "== frontend: build"; npm run build --silent > /tmp/nutrivida-verificar-build.log 2>&1; anotar "Build de producción" $?
  if grep -qE "Admin2026|Paciente2026|Nutri2026|Recepcion2026" dist/assets/*.js 2>/dev/null; then claves=1; else claves=0; fi
  anotar "El bundle no contiene claves demo" $claves
  cd "$raiz"
fi

echo
printf '%s\n' "${resultados[@]}"
if [ "$fallas" -eq 0 ]; then echo "VEREDICTO: PASA"; else echo "VEREDICTO: FALLA ($fallas)"; fi
exit "$fallas"
