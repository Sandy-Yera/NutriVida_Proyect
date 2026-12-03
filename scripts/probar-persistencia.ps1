<#
.SYNOPSIS
  Prueba de persistencia real (EFT): React <-> Spring Boot <-> MySQL.

.DESCRIPTION
  Con los contenedores de docker-compose.yml ya arriba (.\scripts\levantar.ps1), hace por la API
  lo mismo que la prueba del profesor y revisa cada paso con un SELECT directo a MySQL:
    1. login con una cuenta de la base        5. detiene front y back y reinicia MySQL
    2. crea un paciente de prueba             6. levanta todo y el registro sigue ahí
    3. lo encuentra en la tabla usuario       7. lo elimina y ya no está en la tabla
    4. lo modifica y ve el cambio en la tabla 8. con ms-clinica apagado la API responde error
  Nunca usa "down -v": el volumen de MySQL se conserva. Equivale a scripts/probar-persistencia.sh.

.EXAMPLE
  .\scripts\probar-persistencia.ps1
#>
$ErrorActionPreference = 'Continue'
$OutputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = $OutputEncoding
Set-Location (Split-Path -Parent $PSScriptRoot)

$api = 'http://localhost:8081'
$puertoWeb = (Select-String -Path .env -Pattern '^WEB_PORT=(.+)$' -ErrorAction SilentlyContinue).Matches.Groups[1].Value
$web = "http://localhost:$(if ($puertoWeb) { $puertoWeb.Trim() } else { '8080' })"
$script:fallas = 0

function Pasa([string]$t) { Write-Host "[PASA]  $t" -ForegroundColor Green }
function Falla([string]$t) { Write-Host "[FALLA] $t" -ForegroundColor Red; $script:fallas++ }

# SELECT en nutrivida_usuarios con el usuario de la app (la clave no se muestra).
function Sql([string]$consulta) {
    $salida = docker compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -u"$MYSQL_USER" -N -B nutrivida_usuarios -e "$0"' $consulta 2>$null
    return (@($salida) -join "`n").Trim()
}

function EsperarSanos {
    for ($i = 0; $i -lt 72; $i++) {
        $sanos = @(docker compose ps --format '{{.Service}} {{.Health}}' | Where-Object { $_ -match ' healthy$' }).Count
        if ($sanos -ge 4) { return $true }
        Start-Sleep -Seconds 5
    }
    return $false
}

function Login {
    $cuerpo = @{ correo = 'admin@nutrivida.cl'; clave = 'Admin2026!' } | ConvertTo-Json
    return (Invoke-RestMethod -Method Post -Uri "$api/api/auth/login" -ContentType 'application/json' -Body $cuerpo).token
}

function Pedir([string]$metodo, [string]$url, [string]$token, $cuerpo) {
    $opciones = @{ Method = $metodo; Uri = $url; Headers = @{ Authorization = "Bearer $token" }; ContentType = 'application/json'; UseBasicParsing = $true }
    if ($null -ne $cuerpo) { $opciones.Body = ($cuerpo | ConvertTo-Json) }
    try { $r = Invoke-WebRequest @opciones; return @{ Status = [int]$r.StatusCode; Cuerpo = $r.Content } }
    catch { $s = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 0 }; return @{ Status = $s; Cuerpo = '' } }
}

# RUT válido y distinto en cada corrida (dígito verificador módulo 11).
function RutValido {
    $n = 20000000 + ([int][double]::Parse((Get-Date -UFormat %s)) % 9000000)
    $x = $n; $s = 0; $m = 2
    while ($x -gt 0) { $s += ($x % 10) * $m; $x = [math]::Floor($x / 10); $m = if ($m -eq 7) { 2 } else { $m + 1 } }
    $r = 11 - ($s % 11)
    $dv = switch ($r) { 11 { '0' } 10 { 'K' } default { "$r" } }
    return ('{0:N0}' -f $n).Replace(',', '.') + "-$dv"
}

Write-Host '== 0. Contenedores'
if (EsperarSanos) { Pasa 'MySQL y los 3 microservicios están healthy' } else { Falla 'faltan servicios healthy (.\scripts\levantar.ps1)'; exit 1 }

Write-Host '== 1. Login con una cuenta que está en la base'
$cuentas = Sql "SELECT COUNT(*) FROM usuario WHERE correo='admin@nutrivida.cl' AND activo=1"
$token = Login
if ($cuentas -eq '1' -and $token) { Pasa 'admin@nutrivida.cl existe en MySQL y ms-usuarios entregó el JWT' } else { Falla "login (cuenta en base: '$cuentas')"; exit 1 }

Write-Host '== 2. Crear un registro desde la API'
$correo = "persistencia.$([int][double]::Parse((Get-Date -UFormat %s)))@correo.cl"
$r = Pedir 'Post' "$api/api/usuarios" $token @{ nombre = 'Prueba'; apellido = 'Persistencia'; rut = (RutValido); correo = $correo; telefono = '+56 9 3333 0001'; rol = 'PACIENTE'; clave = 'Clave2026!' }
$id = if ($r.Cuerpo) { ($r.Cuerpo | ConvertFrom-Json).id } else { $null }
if ($id) { Pasa "POST /api/usuarios creó $id ($correo)" } else { Falla "POST /api/usuarios: HTTP $($r.Status)"; exit 1 }

Write-Host '== 3. Comprobarlo directo en MySQL'
$fila = Sql "SELECT id, correo, telefono FROM usuario WHERE id='$id'"
Write-Host "   SELECT -> $fila"
if ($fila) { Pasa 'el registro está en nutrivida_usuarios.usuario' } else { Falla 'no aparece en la tabla' }

Write-Host '== 4. Modificarlo y verificar el cambio'
Pedir 'Patch' "$api/api/usuarios/$id" $token @{ telefono = '+56 9 3333 0002' } | Out-Null
$tel = Sql "SELECT telefono FROM usuario WHERE id='$id'"
Write-Host "   SELECT telefono -> $tel"
if ($tel -eq '+56 9 3333 0002') { Pasa 'PATCH guardó el teléfono nuevo en MySQL' } else { Falla 'el teléfono no cambió en la tabla' }

Write-Host '== 5. Detener frontend y backend, y reiniciar MySQL'
docker compose stop frontend ms-usuarios ms-citas ms-clinica 2>&1 | Out-Null
docker compose restart mysql 2>&1 | Out-Null
Pasa 'frontend y microservicios detenidos; MySQL reiniciado (el volumen se conserva)'

Write-Host '== 6. Levantar todo y comprobar que el registro sigue'
docker compose up -d 2>&1 | Out-Null
if (EsperarSanos) {
    $token = Login
    $r = Pedir 'Get' "$api/api/usuarios/$id" $token $null
    $tel = if ($r.Cuerpo) { ($r.Cuerpo | ConvertFrom-Json).telefono } else { '' }
    Write-Host "   GET /api/usuarios/$id -> HTTP $($r.Status), teléfono $tel"
    if ($r.Status -eq 200 -and $tel -eq '+56 9 3333 0002') { Pasa 'después del reinicio el registro y su cambio siguen ahí' } else { Falla 'el registro no sobrevivió al reinicio' }
} else { Falla 'los servicios no volvieron a quedar healthy' }

Write-Host '== 7. Eliminarlo y verificar que ya no existe'
Pedir 'Patch' "$api/api/usuarios/$id/estado" $token @{ activo = $false } | Out-Null
$r = Pedir 'Delete' "$api/api/usuarios/$id" $token $null
$quedan = Sql "SELECT COUNT(*) FROM usuario WHERE id='$id'"
Write-Host "   DELETE -> HTTP $($r.Status) · SELECT COUNT(*) -> $quedan"
if ($r.Status -eq 204 -and $quedan -eq '0') { Pasa 'el registro ya no está en la base' } else { Falla 'el registro sigue en la base' }

Write-Host '== 8. Prueba adicional: backend apagado'
docker compose stop ms-clinica 2>&1 | Out-Null
$codigo = & curl.exe -s -o NUL -w '%{http_code}' "$web/api/servicios"
Write-Host "   con ms-clinica detenido, GET $web/api/servicios -> HTTP $codigo"
if ($codigo -ne '200') { Pasa "la API informa el error (la app muestra 'No fue posible conectar'), sin datos simulados" } else { Falla 'respondió 200 con ms-clinica apagado' }
docker compose start ms-clinica 2>&1 | Out-Null

Write-Host ''
if ($script:fallas -eq 0) { Write-Host 'VEREDICTO: PASA (persistencia real en MySQL)' -ForegroundColor Green } else { Write-Host "VEREDICTO: FALLA ($($script:fallas) paso(s))" -ForegroundColor Red }
exit $script:fallas
