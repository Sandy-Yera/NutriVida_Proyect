<#
.SYNOPSIS
  Verificación de NutriVida antes de cada commit (definición de terminado de EP3).

.DESCRIPTION
  1. backend  : pruebas JUnit de ms-citas, ms-usuarios y ms-clinica, dentro de Docker con Java 21
                (igual que la imagen). Un servicio sin pruebas se omite con aviso.
  1b. mutantes: PIT (pruebas mutantes) sobre la lógica de cálculo de ms-citas. Falla si sobrevive
                un mutante que no esté en la lista de equivalentes conocidos.
  2. frontend : pruebas de Vitest (los services contra un backend falso); deben pasar todas.
  3. docker   : docker compose up -d --build, recarga SOLO el esquema nutrivida_citas con
                database/02_citas.sql (no borra el volumen ni toca los otros dos esquemas),
                espera a ms-citas (Hibernate valida que las entidades calcen con las tablas)
                y hace peticiones de humo contra el contrato (contrato-backend.md §2). También
                muestra con qué cliente de ms-clinica arrancó ms-citas y revisa que los
                catálogos de ms-clinica, si ya existen, traigan los campos que ms-citas usa.

  Termina con una tabla PASA/FALLA y una línea "VEREDICTO". Código de salida 0 solo si todo pasa.
  Los logs completos quedan en %TEMP%\nutrivida-verificar-*.log.

.EXAMPLE
  .\scripts\verificar.ps1                     # todo
  .\scripts\verificar.ps1 -Solo backend       # solo JUnit de los 3 microservicios
  .\scripts\verificar.ps1 -Solo mutantes      # solo PIT (reporte en backend\ms-citas\target\pit-reports)
  .\scripts\verificar.ps1 -Solo frontend      # solo Vitest
  .\scripts\verificar.ps1 -Solo docker        # compose + esquema de citas + humo
  .\scripts\verificar.ps1 -SinRecargarCitas   # no reinicia los datos de nutrivida_citas
#>
param(
    [ValidateSet('todo', 'backend', 'mutantes', 'frontend', 'docker')]
    [string]$Solo = 'todo',
    [switch]$SinRecargarCitas
)

$ErrorActionPreference = 'Continue'   # los comandos nativos escriben en stderr sin fallar
$OutputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = $OutputEncoding

$raiz = Split-Path -Parent $PSScriptRoot
$resultados = New-Object System.Collections.Generic.List[object]

function Anotar([string]$paso, [bool]$ok, [string]$detalle) {
    $estado = if ($ok) { 'PASA' } else { 'FALLA' }
    $resultados.Add([pscustomobject]@{ Paso = $paso; Resultado = $estado; Detalle = $detalle })
    $color = if ($ok) { 'Green' } else { 'Red' }
    Write-Host ("[{0}] {1} - {2}" -f $estado, $paso, $detalle) -ForegroundColor $color
}

function Log([string]$nombre) { Join-Path $env:TEMP "nutrivida-verificar-$nombre.log" }

# Devuelve @{ Status = 401; Cuerpo = '{...}' }. Status 0 si no hubo respuesta.
function Pedir([string]$url) {
    $salida = & curl.exe -s -L --max-time 10 -w "`n%{http_code}" $url 2>$null
    if (-not $salida) { return @{ Status = 0; Cuerpo = '' } }
    $lineas = @($salida)
    $status = [int]$lineas[-1]
    $cuerpo = if ($lineas.Count -gt 1) { ($lineas[0..($lineas.Count - 2)] -join "`n") } else { '' }
    return @{ Status = $status; Cuerpo = $cuerpo }
}

# Como Pedir, pero con método, cuerpo JSON y token. El cuerpo va por archivo (--data-binary @):
# PowerShell 5.1 rompe las comillas de un JSON pasado como argumento a curl.exe.
function PedirApi([string]$metodo, [string]$url, [string]$cuerpo = '', [string]$token = '', [string]$origen = '') {
    $argumentos = @('-s', '--max-time', '15', '-X', $metodo, '-w', "`n%{http_code}")
    if ($origen) { $argumentos += @('-H', "Origin: $origen") }
    if ($token) { $argumentos += @('-H', "Authorization: Bearer $token") }
    if ($cuerpo) {
        $archivo = Join-Path $env:TEMP 'nutrivida-verificar-cuerpo.json'
        [IO.File]::WriteAllText($archivo, $cuerpo, (New-Object Text.UTF8Encoding $false))
        $argumentos += @('-H', 'Content-Type: application/json', '--data-binary', "@$archivo")
    }
    $salida = & curl.exe @argumentos $url 2>$null
    if (-not $salida) { return @{ Status = 0; Cuerpo = '' } }
    $lineas = @($salida)
    $status = [int]$lineas[-1]
    $texto = if ($lineas.Count -gt 1) { ($lineas[0..($lineas.Count - 2)] -join "`n") } else { '' }
    return @{ Status = $status; Cuerpo = $texto }
}

function EsErrorComun([string]$cuerpo, [int]$status) {
    foreach ($campo in '"timestamp"', '"status"', '"error"', '"mensaje"', '"ruta"') {
        if ($cuerpo -notmatch [regex]::Escape($campo)) { return $false }
    }
    return $cuerpo -match ('"status"\s*:\s*' + $status)
}

# Ejecuta mysql como root dentro del contenedor. La clave la toma el contenedor de su propia
# variable (MYSQL_PWD), así no se lee el .env. Sin comillas dobles: PowerShell 5.1 las borra al
# pasar argumentos a un programa externo, y el comando llegaría roto a sh.
function MysqlRoot([string]$argumentos) {
    $cmd = "MYSQL_PWD=`$MYSQL_ROOT_PASSWORD mysql -uroot --default-character-set=utf8mb4 $argumentos"
    $salida = & docker compose exec -T mysql sh -c $cmd 2>&1
    return @{ Codigo = $LASTEXITCODE; Salida = ($salida | Out-String).Trim() }
}

# $sql no puede llevar comillas simples (va entre comillas simples para sh).
function ConsultaCitas([string]$sql) {
    return (MysqlRoot "-N -e '$sql'").Salida
}

Push-Location $raiz
try {
    # ---------------------------------------------------------------- 1. backend
    # S-41: las pruebas de los 3 microservicios. Si uno todavía no tiene pruebas, se omite con
    # aviso y no hace fallar la verificación (así nadie depende del avance de los otros).
    if ($Solo -in 'todo', 'backend') {
        foreach ($servicio in 'ms-citas', 'ms-usuarios', 'ms-clinica') {
            Write-Host "`n== Backend: JUnit de $servicio (Docker, Java 21)" -ForegroundColor Cyan
            $ms = Join-Path $raiz "backend\$servicio"
            $pruebas = @(Get-ChildItem -Path (Join-Path $ms 'src\test') -Recurse -Filter '*Test.java' -ErrorAction SilentlyContinue)
            if ($pruebas.Count -eq 0) {
                Anotar "JUnit $servicio" $true 'sin pruebas todavía: omitido'
                continue
            }
            $log = Log "backend-$servicio"
            & docker run --rm -v "${ms}:/app" -v nutrivida-m2:/root/.m2 -w /app `
                maven:3.9-eclipse-temurin-21 mvn -B test 2>&1 | Out-File -Encoding utf8 $log
            $codigo = $LASTEXITCODE
            $texto = Get-Content $log -Raw -Encoding UTF8
            $resumen = [regex]::Matches($texto, 'Tests run: (\d+), Failures: (\d+), Errors: (\d+), Skipped: (\d+)(?!,)')
            if ($resumen.Count -gt 0) {
                $m = $resumen[$resumen.Count - 1]
                $detalle = "{0} pruebas, {1} fallas, {2} errores, {3} omitidas" -f $m.Groups[1], $m.Groups[2], $m.Groups[3], $m.Groups[4]
            } elseif ($texto -match 'No tests to run') {
                $detalle = 'sin pruebas todavía'
            } else {
                $detalle = 'no compiló o Maven falló'
            }
            if ($codigo -ne 0) {
                # Resumen de Surefire ("Clase.prueba » causa" o "Clase.prueba:42 esperado…") o error de compilación.
                $fallas = ([regex]::Matches($texto, '(?m)^\[ERROR\]\s{2,}\S+\.\S+(:\d+)?\s.*$|^\[ERROR\].*\.java:\[\d+.*$') |
                    Select-Object -First 5 | ForEach-Object { $_.Value.Trim() }) -join ' | '
                if ($fallas) { $detalle += " :: $fallas" }
                $detalle += " (log: $log)"
            }
            Anotar "JUnit $servicio" ($codigo -eq 0) $detalle
        }
    }

    # ---------------------------------------------------------------- 1b. pruebas mutantes
    if ($Solo -in 'todo', 'mutantes') {
        Write-Host "`n== Mutantes: PIT sobre la lógica de cálculo de ms-citas" -ForegroundColor Cyan
        $ms = Join-Path $raiz 'backend\ms-citas'
        $log = Log 'mutantes'
        & docker run --rm -v "${ms}:/app" -v nutrivida-m2:/root/.m2 -w /app `
            maven:3.9-eclipse-temurin-21 mvn -B test-compile org.pitest:pitest-maven:mutationCoverage 2>&1 |
            Out-File -Encoding utf8 $log
        $codigo = $LASTEXITCODE
        $xmlPit = Join-Path $ms 'target\pit-reports\mutations.xml'
        if ($codigo -ne 0 -or -not (Test-Path $xmlPit)) {
            Anotar 'Mutantes (PIT)' $false "PIT no terminó (log: $log)"
        } else {
            # Mutantes equivalentes conocidos: cambian el código pero no el resultado, así que ninguna
            # prueba puede matarlos. La razón de cada uno está en el comentario de ReglasPago.pasaLuhn.
            $equivalentes = @(
                'ReglasPago.pasaLuhn|changed conditional boundary',
                'ReglasPago.pasaLuhn|Replaced integer addition with subtraction')
            $mutantes = @(([xml](Get-Content $xmlPit -Raw -Encoding UTF8)).mutations.mutation)
            $muertos = @($mutantes | Where-Object { $_.status -in 'KILLED', 'TIMED_OUT' }).Count
            $vivos = @($mutantes | Where-Object { $_.status -notin 'KILLED', 'TIMED_OUT' } | ForEach-Object {
                    [pscustomobject]@{
                        Clave = ($_.mutatedClass -replace '^.*\.', '') + '.' + $_.mutatedMethod + '|' + $_.description
                        Texto = "{0}.{1} L{2}: {3} ({4})" -f ($_.mutatedClass -replace '^.*\.', ''), $_.mutatedMethod,
                            $_.lineNumber, $_.description, $_.status
                    } })
            $inesperados = @($vivos | Where-Object { $equivalentes -notcontains $_.Clave })
            $pct = if ($mutantes.Count) { [math]::Floor(100 * $muertos / $mutantes.Count) } else { 0 }
            $detalle = "{0} mutantes, {1} muertos ({2} %), {3} equivalentes conocidos" -f $mutantes.Count, $muertos, $pct, ($vivos.Count - $inesperados.Count)
            if ($inesperados.Count -gt 0) {
                $detalle += " :: SOBREVIVEN " + (($inesperados | Select-Object -First 5 | ForEach-Object Texto) -join ' | ')
                $detalle += " (reporte: backend\ms-citas\target\pit-reports\index.html)"
            }
            Anotar 'Mutantes (PIT)' ($inesperados.Count -eq 0) $detalle
        }
    }

    # ---------------------------------------------------------------- 2. frontend
    if ($Solo -in 'todo', 'frontend') {
        Write-Host "`n== Frontend: Vitest" -ForegroundColor Cyan
        $front = Join-Path $raiz 'frontend'
        $log = Log 'frontend'
        # Push-Location no cambia el directorio del proceso: npm lo necesita para hallar package.json.
        $antes = [Environment]::CurrentDirectory
        Push-Location $front
        [Environment]::CurrentDirectory = $front
        if (-not (Test-Path 'node_modules')) { & npm.cmd ci --no-audit --no-fund 2>&1 | Out-File -Encoding utf8 (Log 'npm-ci') }
        & npm.cmd test 2>&1 | Out-File -Encoding utf8 $log
        $codigo = $LASTEXITCODE
        [Environment]::CurrentDirectory = $antes
        Pop-Location
        $texto = (Get-Content $log -Raw -Encoding UTF8) -replace '\x1b\[[0-9;]*m', ''
        $linea = ([regex]::Match($texto, '(?m)^\s*Tests\s+(.+)$')).Groups[1].Value.Trim()
        if (-not $linea) { $linea = 'Vitest no terminó' }
        if ($codigo -ne 0) { $linea += " (log: $log)" }
        Anotar 'Vitest frontend' ($codigo -eq 0) $linea
    }

    # ---------------------------------------------------------------- 3. docker
    if ($Solo -in 'todo', 'docker') {
        Write-Host "`n== Docker: 5 servicios, esquema de citas y humo" -ForegroundColor Cyan
        if (-not (Test-Path '.env')) {
            Anotar 'Archivo .env' $false 'falta .env (copiar .env.example y definir JWT_SECRET)'
            throw 'sin .env'
        }
        $log = Log 'docker'
        & docker compose up -d --build 2>&1 | Out-File -Encoding utf8 $log
        Anotar 'docker compose up --build' ($LASTEXITCODE -eq 0) "log: $log"

        # MySQL sano antes de tocar el esquema.
        for ($i = 0; $i -lt 60; $i++) {
            $salud = (& docker inspect -f '{{.State.Health.Status}}' (& docker compose ps -q mysql) 2>$null | Out-String).Trim()
            if ($salud -eq 'healthy') { break }
            Start-Sleep -Seconds 2
        }
        Anotar 'MySQL healthy' ($salud -eq 'healthy') "estado: $salud"

        $script = Join-Path $raiz 'database\02_citas.sql'
        $hayScript = Test-Path $script
        # ms-citas se detiene mientras se recrea su esquema y vuelve a arrancar después: así
        # Hibernate valida las entidades contra las tablas recién creadas, y no queda ningún
        # mensaje "Started" de la ejecución anterior que confunda la espera.
        & docker compose stop ms-citas 2>&1 | Out-Null
        if ($hayScript -and -not $SinRecargarCitas) {
            # Solo el esquema de ms-citas: los permisos sobre nutrivida_citas.* sobreviven al DROP.
            $r1 = MysqlRoot "-e 'DROP DATABASE IF EXISTS nutrivida_citas; CREATE DATABASE nutrivida_citas CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;'"
            & docker compose cp $script mysql:/tmp/02_citas.sql 2>&1 | Out-Null
            $r2 = MysqlRoot '< /tmp/02_citas.sql'
            $ok = ($r1.Codigo -eq 0) -and ($r2.Codigo -eq 0)
            Anotar 'Carga de 02_citas.sql' $ok $(if ($ok) { 'esquema nutrivida_citas recreado' } else { ($r1.Salida + ' ' + $r2.Salida).Trim() })
        }

        & docker compose start ms-citas 2>&1 | Out-Null
        $arranco = $false; $fallo = $false
        for ($i = 0; $i -lt 60 -and -not $arranco -and -not $fallo; $i++) {
            Start-Sleep -Seconds 2
            $arranco = (Pedir 'http://localhost:8082/v3/api-docs').Status -eq 200
            $logMs = & docker compose logs --tail 300 ms-citas 2>&1 | Out-String
            $fallo = $logMs -match 'APPLICATION FAILED TO START|Schema-validation'
        }
        if ($arranco) {
            Anotar 'ms-citas arranca (validate)' $true 'entidades y tablas calzan'
        } else {
            $motivo = ([regex]::Matches($logMs, '(?m)^.*(Schema-validation|Caused by|Description:|Reason:).*$') |
                Select-Object -First 3 | ForEach-Object { ($_.Value -replace '^ms-citas-1\s*\|\s*', '').Trim() }) -join ' | '
            Anotar 'ms-citas arranca (validate)' $false $(if ($motivo) { $motivo } else { 'no arrancó en 120 s' })
        }

        Start-Sleep -Seconds 3
        $esperados = 'mysql', 'ms-usuarios', 'ms-citas', 'ms-clinica', 'frontend'
        $corriendo = @(& docker compose ps --status running --services 2>$null)
        $faltan = $esperados | Where-Object { $corriendo -notcontains $_ }
        Anotar '5 servicios corriendo' ($faltan.Count -eq 0) $(if ($faltan) { 'caídos: ' + ($faltan -join ', ') } else { $esperados -join ', ' })

        foreach ($puerto in 8081, 8082, 8083) {
            $r = Pedir "http://localhost:$puerto/swagger-ui.html"
            Anotar "Swagger :$puerto" ($r.Status -eq 200) "HTTP $($r.Status)"
        }
        $r = Pedir 'http://localhost:8080/'
        Anotar 'App :8080' ($r.Status -eq 200) "HTTP $($r.Status)"

        $r = Pedir 'http://localhost:8082/api/citas'
        Anotar 'GET /api/citas sin token' (($r.Status -eq 401) -and (EsErrorComun $r.Cuerpo 401)) "HTTP $($r.Status), JSON común: $(EsErrorComun $r.Cuerpo 401)"
        $r = Pedir 'http://localhost:8080/api/citas/mias'
        Anotar 'Proxy /api/citas/mias sin token' (($r.Status -eq 401) -and (EsErrorComun $r.Cuerpo 401)) "HTTP $($r.Status)"
        $r = Pedir 'http://localhost:8080/api/noexiste'
        Anotar 'Proxy ruta inexistente' (($r.Status -eq 404) -and (EsErrorComun $r.Cuerpo 404)) "HTTP $($r.Status)"

        # R6: con qué cliente de ms-clinica arrancó ms-citas (ClinicaConfig deja la línea en el log).
        $modo = ([regex]::Match($logMs, 'ms-clinica: modo (.+)$', 'Multiline')).Groups[1].Value.Trim()
        Anotar 'ms-citas -> ms-clinica (modo)' ([bool]$modo) $(if ($modo) { $modo } else { 'falta la línea "ms-clinica: modo" en el log' })

        # Lo que ms-citas lee de ms-clinica. 404 = C-31 aún no está y el modo auto usa las semillas.
        # 200 = se revisan los campos que ClinicaHttp exige; cualquier otra cosa haría responder 503.
        $catalogos = @(
            @{ Ruta = '/api/nutricionistas'; Campos = '"id"', '"dias"', '"horaInicio"', '"horaFin"' },
            @{ Ruta = '/api/servicios'; Campos = '"codigo"', '"modalidad"', '"precio"', '"duracionMin"' })
        foreach ($c in $catalogos) {
            $r = Pedir "http://localhost:8083$($c.Ruta)"
            if ($r.Status -eq 404) {
                Anotar "Contrato ms-clinica $($c.Ruta)" $true 'aún no existe (C-31): ms-citas usa las semillas de EP2'
            } elseif ($r.Status -eq 200) {
                $faltan = @($c.Campos | Where-Object { $r.Cuerpo -notmatch [regex]::Escape($_) })
                $esLista = $r.Cuerpo.TrimStart().StartsWith('[')
                $ok = $esLista -and $faltan.Count -eq 0
                $detalle = if ($ok) { 'lista con los campos que usa ms-citas' } elseif (-not $esLista) { 'no es una lista JSON' } else { 'faltan: ' + ($faltan -join ', ') }
                Anotar "Contrato ms-clinica $($c.Ruta)" $ok $detalle
            } else {
                Anotar "Contrato ms-clinica $($c.Ruta)" $false "HTTP $($r.Status): ms-citas respondería 503"
            }
        }

        if ($hayScript) {
            $citas = ConsultaCitas 'SELECT COUNT(*) FROM nutrivida_citas.cita'
            $pagos = ConsultaCitas 'SELECT COUNT(*) FROM nutrivida_citas.pago'
            Anotar 'Semillas de citas' (($citas -match '^\d+$') -and [int]$citas -gt 0) "citas: $citas, pagos: $pagos"
        }

        # R8: con qué cliente de ms-usuarios revisa ms-citas que la cuenta siga activa.
        $modoUsuarios = ([regex]::Match($logMs, 'ms-usuarios: modo (.+)$', 'Multiline')).Groups[1].Value.Trim()
        Anotar 'ms-citas -> ms-usuarios (modo)' ([bool]$modoUsuarios) $(if ($modoUsuarios) { $modoUsuarios } else { 'falta la línea "ms-usuarios: modo" en el log' })

        # R7 y R10: humo autenticado contra la API real (MySQL, JWT, roles y dueño). Los tokens
        # salen del login real de ms-usuarios (G-32), con las cuentas demo de 01_usuarios.sql.
        $api = 'http://localhost:8082'
        $tokenDe = {
            param($correo, $clave)
            $r = PedirApi 'POST' 'http://localhost:8081/api/auth/login' ('{"correo":"' + $correo + '","clave":"' + $clave + '"}')
            if ($r.Status -eq 200) { return ($r.Cuerpo | ConvertFrom-Json).token }
            return $null
        }
        $paciente = & $tokenDe 'javiera.soto@correo.cl' 'Paciente2026!'
        if (-not $paciente) {
            Anotar 'Login de ms-usuarios' $false 'POST /api/auth/login no entregó token: humo autenticado omitido'
        } else {
            Anotar 'Login de ms-usuarios' $true 'token del login real (sin perfil dev)'
            $otro = & $tokenDe 'tomas.h@correo.cl' 'Paciente2026!'
            $secretaria = & $tokenDe 'recepcion@nutrivida.cl' 'Recepcion2026!'
            $admin = & $tokenDe 'admin@nutrivida.cl' 'Admin2026!'

            # PowerShell 5.1 entrega el arreglo JSON como un solo objeto: ForEach-Object lo desenrolla.
            $libres = @((PedirApi 'GET' "$api/api/disponibilidad/proximas?cantidad=20").Cuerpo | ConvertFrom-Json | ForEach-Object { $_ })
            Anotar 'GET /api/disponibilidad/proximas' ($libres.Count -ge 2) "$($libres.Count) horas libres"
            if ($libres.Count -ge 2) {
                $reserva = {
                    param($hora, $numero)
                    '{"servicioCodigo":"CN002","nutricionistaId":"' + $hora.nutricionistaId + '","fecha":"' + $hora.fecha +
                        '","hora":"' + $hora.hora + '","motivo":"Prueba de humo de verificar.ps1",' +
                        '"tarjeta":{"titular":"Prueba Humo","numero":"' + $numero + '","vencimiento":"12/30","cvv":"123"}}'
                }
                $r = PedirApi 'POST' "$api/api/citas" (& $reserva $libres[0] '4242424242424242') $paciente
                $cita = if ($r.Status -eq 201) { $r.Cuerpo | ConvertFrom-Json } else { $null }
                Anotar 'POST /api/citas (pago + cita)' ([bool]$cita) $(if ($cita) { "201: $($cita.id) PENDIENTE con pago $($cita.pagoId)" } else { "HTTP $($r.Status) $($r.Cuerpo)" })

                $r = PedirApi 'POST' "$api/api/citas" (& $reserva $libres[0] '4242424242424242') $otro
                Anotar 'Misma hora otra vez' (($r.Status -eq 409) -and (EsErrorComun $r.Cuerpo 409)) "HTTP $($r.Status)"
                $r = PedirApi 'POST' "$api/api/citas" (& $reserva $libres[1] '4000000000000002') $paciente
                Anotar 'Tarjeta rechazada' (($r.Status -eq 402) -and (EsErrorComun $r.Cuerpo 402)) "HTTP $($r.Status)"

                if ($cita) {
                    $r = PedirApi 'GET' "$api/api/citas/$($cita.id)" '' $otro
                    Anotar 'Cita de otro paciente' (($r.Status -eq 403) -and (EsErrorComun $r.Cuerpo 403)) "HTTP $($r.Status)"
                    $r = PedirApi 'GET' "http://localhost:8080/api/citas/$($cita.id)" '' $secretaria
                    Anotar 'Secretaria la ve (proxy :8080)' ($r.Status -eq 200) "HTTP $($r.Status)"
                    $r = PedirApi 'PATCH' "$api/api/citas/$($cita.id)/estado" '{"estado":"CANCELADA"}' $secretaria
                    $cancelada = $r.Status -eq 200
                    $r = PedirApi 'GET' "$api/api/pagos/$($cita.pagoId)" '' $paciente
                    $reembolso = ($r.Status -eq 200) -and ($r.Cuerpo -match '"REEMBOLSADO"')
                    Anotar 'Cancelar reembolsa el pago' ($cancelada -and $reembolso) "cancelada: $cancelada, reembolsado: $reembolso"
                    $r = PedirApi 'DELETE' "$api/api/citas/$($cita.id)" '' $admin
                    Anotar 'DELETE de la cita cancelada' ($r.Status -eq 204) "HTTP $($r.Status)"
                }
            }

            # Como el navegador: un POST por el proxy lleva Origin. Si Nginx no reenvía el puerto
            # en Host, Spring lo toma por otro sitio y responde 403 de CORS (encontrado en R9).
            $r = PedirApi 'POST' 'http://localhost:8080/api/auth/login' '{"correo":"javiera.soto@correo.cl","clave":"Paciente2026!"}' '' 'http://localhost:8080'
            Anotar 'POST por el proxy con Origin' ($r.Status -eq 200) "HTTP $($r.Status) (403 = Host sin puerto en nginx.conf)"
        }
    }
}
catch {
    Anotar 'Script' $false $_.Exception.Message
}
finally {
    Pop-Location
}

Write-Host ''
$resultados | Format-Table -AutoSize -Wrap | Out-String -Width 220 | Write-Host
$fallas = @($resultados | Where-Object { $_.Resultado -eq 'FALLA' }).Count
if ($fallas -eq 0) {
    Write-Host 'VEREDICTO: PASA' -ForegroundColor Green
    exit 0
}
Write-Host "VEREDICTO: FALLA ($fallas)" -ForegroundColor Red
exit 1
