# VS01 en Vercel — ficha de importación

Para el owner. Todo lo de acá se configura **fuera de Git**: este archivo nombra las
variables y explica para qué sirve cada una, y **no contiene ni un solo valor** (R-18).

Estado al 2026-09-24: la app construye y el recorrido completo funciona contra datos
sintéticos. Lo que falta para el piloto son insumos humanos, listados al final.

---

## 1. Repositorio y rama

| | |
| --- | --- |
| Repositorio | `emidc/del-campo` |
| Rama construible | `task/T-0018-app-interna-y-aceptacion-vs01` |

Importá esa rama mientras el PR esté abierto. Una vez mergeado, cambiá la Production
Branch a `main`. **No hace falta esperar el merge para importar el proyecto.**

## 2. Configuración del proyecto

| Ajuste | Valor |
| --- | --- |
| Framework Preset | **Next.js** — fijado también en `apps/web/vercel.json`; si queda vacío, el build termina con «No Output Directory named "public"» |
| Root Directory | **`apps/web`** |
| Include files outside root directory | **Sí** (activado) — el build necesita `packages/` |
| Node.js Version | **24.x** |
| Install Command | dejar el default (`pnpm install`) |
| Build Command | dejar el default (`pnpm build` → `next build`) |
| Output Directory | dejar el default |

**Por qué "include files outside root directory".** `apps/web` importa
`@del-campo/api`, que a su vez importa `@del-campo/db`. Son paquetes del mismo workspace
de pnpm, publicados como TypeScript sin compilar; sin esa opción, Vercel sube sólo
`apps/web` y el build falla al resolverlos.

**pnpm.** La versión está fijada en la raíz por `"packageManager": "pnpm@11.19.0"`, y
Vercel la respeta mediante Corepack sin configuración adicional. `pnpm-workspace.yaml`
ya incluye `apps/*`.

## 3. Variables de entorno

Todas son **de servidor**. Ninguna lleva el prefijo `NEXT_PUBLIC_`, que es lo único que
Next.js expone al navegador: la credencial de base y el secreto de sesión nunca llegan al
cliente.

| Variable | Para qué sirve | Entornos | Quién la provee |
| --- | --- | --- | --- |
| `DATABASE_URL` | Cadena de conexión al Postgres de Supabase (D-0013). Usar el **pooler** de Supabase, no la conexión directa. | Production, Preview, Development | Owner, desde el panel de Supabase |
| `VS01_SESSION_SECRET` | Cifra la cookie de sesión y la del handshake de OIDC. Cadena aleatoria de 32+ caracteres (`openssl rand -base64 48`). **Distinta por entorno.** | Production, Preview, Development | Owner, generada por él |
| `GOOGLE_OAUTH_CLIENT_ID` | Identificador del cliente OAuth web External de Broker OS (T-0035, fase 1). | Production, Preview, Development | Owner |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Secreto de ese cliente. | Production, Preview, Development | Owner |
| `VS01_BASE_URL` | URL pública de la app. De acá se deriva el `redirect_uri`; nunca se usa el header `Host`, que un cliente controla. | Production, Preview, Development | Owner, tras el primer deploy |
| `AUTH_MODE` | Opcional. Sin valor, u `oidc`, la admisión es la de la base: invitación o credencial vinculada, y usuario ACTIVE con rol en cada consulta (T-0035). `legacy` se retiró en la fase 5 y, como un valor desconocido, impide arrancar. | Production, Preview, Development | Owner |
| `GMAIL_OAUTH_CLIENT_ID` | Cliente OAuth web del proyecto de Google Cloud **interno** «broker-os-correo», sólo para conectar Gmail (T-0073). No es el del login, que es External. | Production, Preview | Owner |
| `GMAIL_OAUTH_CLIENT_SECRET` | Secreto de ese cliente. | Production, Preview | Owner |
| `GMAIL_TOKEN_KEY` | Cifra el permiso de Gmail de cada casilla. 32 bytes en base64 (`openssl rand -base64 32`). Si se cambia, cada persona tiene que reconectar. | Production, Preview | Owner, generada por él |
| `PORTALES_KEY` | Cifra las contraseñas de los portales de las compañías (ficha de cada compañía, «Accesos al portal»). 32 bytes en base64 (`openssl rand -base64 32`), distinta de `GMAIL_TOKEN_KEY`. Sin ella se cargan usuarios pero no contraseñas. Si se cambia o se pierde, las contraseñas guardadas no se pueden leer y hay que volver a cargarlas. | Production, Preview | Owner, generada por él |
| `MEDIOS_DE_PAGO_KEY` | Cifra el número de las tarjetas y el CBU de los medios de pago de los clientes (ficha de cada cliente, «Medios de pago»). 32 bytes en base64 (`openssl rand -base64 32`), distinta de `GMAIL_TOKEN_KEY` y de `PORTALES_KEY`. Sin ella no se pueden cargar ni ver medios de pago. Si se cambia o se pierde, los números guardados no se pueden leer y hay que volver a cargarlos. | Production, Preview | Owner, generada por él |

Notas de uso:

- **`VS01_BASE_URL`** hay que cargarla después del primer despliegue, cuando Vercel te dé
  el dominio. Si cambiás a un dominio propio, actualizala junto con las URIs de Google.
- Cambiar cualquiera de estas variables **exige un redespliegue** para que tome efecto.
- **Quién entra lo decide la base**, no una variable: se invita y se da de baja con
  `pnpm acceso` (T-0035). Una baja corta el acceso en el request siguiente, sin
  redesplegar. `VS01_ADMITTED_ACCOUNTS` y `VS01_GOOGLE_WORKSPACE_DOMAIN` se retiraron en
  la fase 5 y el código ya no las lee.

## 4. Cliente OAuth

- Tipo: **aplicación web**, audiencia **External** (T-0035, D-0072): se admiten cuentas de
  Google fuera del Workspace, y la admisión la decide la invitación en la base. El cliente
  Internal original se retiró en la fase 5.
- Scopes: **`openid`, `email`, `profile`** y nada más. **Sin ningún scope de Drive**:
  D-0057 y D-0059 los excluyen, y la app no llama a la API de Drive.
- **URI de redirección autorizada — exacta, con esta ruta literal:**

  ```
  https://<dominio-de-vercel>/api/auth/google/callback
  http://localhost:3000/api/auth/google/callback
  ```

  La ruta es `/api/auth/google/callback`. Un carácter distinto y Google rechaza el
  intercambio con `redirect_uri_mismatch`.
- Orígenes JavaScript autorizados: no hacen falta (el intercambio ocurre en el servidor).
- **No hace falta una cuenta de servicio, ni delegación de dominio, ni tocar permisos de
  Drive.** Si algo de eso aparece en la conversación, está fuera de D-0057.

## 5. Supabase

- Sólo **Postgres** (D-0013). **No se habilita Supabase Auth**, ni Storage, ni Realtime.
- Usá un **proyecto de Supabase dedicado** a VS01 (desde D-0062, el de producción). La base siempre se llama
  `postgres`, así que no puede declararse sintética por su nombre.
- **Cadenas de conexión** (Connect → Direct → Connection string):
  - Para la app en Vercel (`DATABASE_URL`): **Transaction pooler**, puerto `6543`. La app ya
    usa `prepare: false`, que ese modo exige.
  - Para migrar y sembrar desde tu máquina: **Session pooler**, puerto `5432` del mismo host.
    Las migraciones corren con `psql` y no conviene pasarlas por el modo transacción.
  - En ambas, agregá `?sslmode=require` al final.
  - Usá una contraseña de base **sin símbolos** (`openssl rand -hex 24`). Con `#`, `@`, `/`,
    `?` o `%`, `psql` acepta la cadena pero la librería de la app la interpreta mal
    (`getaddrinfo ENOTFOUND postgres.<ref>`).
- Desde el worktree, con `psql` instalado, aplicá las migraciones y sembrá el lote sintético
  (la variable de la terminal tiene prioridad sobre el `.env` local):

  ```bash
  export DATABASE_URL='<session pooler>?sslmode=require'
  pnpm db:migrate
  node scripts/vs01/seed-sintetico.mjs --base-sintetica-confirmada
  unset DATABASE_URL
  ```

  El script se niega a correr contra la base de T-0013 y contra cualquier base que tenga
  datos que no sean de este mismo lote sintético, con o sin `--reset`. La bandera
  `--base-sintetica-confirmada` reemplaza la declaración por nombre, no la guarda de
  contenido. La app muestra en pantalla «LOTE SINTÉTICO — sin datos de clientes», de modo
  que nadie pueda confundir ese despliegue con datos de la correduría.
- **La carga de datos reales es una acción aparte y la autorizás vos** (R-13). No está
  incluida en la autorización de preparar Vercel.

## 6. Qué se puede desplegar hoy y qué no

| | Estado |
| --- | --- |
| Importar el proyecto y que el build pase | **Ahora**, sin ninguna variable |
| Ver el recorrido completo con datos sintéticos | Ahora, con `DATABASE_URL` + seed |
| Iniciar sesión | Necesita las cuatro variables de Google y `VS01_BASE_URL` |
| Medir los 20 casos | Necesita además los casos congelados y los datos reales cargados |

Sin las variables de autenticación, la app **no** queda abierta: las páginas y las
consultas de datos fallan al leer la configuración en vez de admitir a cualquiera. La
ausencia de configuración es un error visible, nunca un bypass.

## 7. Volver a la versión anterior

1. En Vercel, **Deployments** → el despliegue anterior que estaba sano → **Promote to
   Production** (o «Instant Rollback»). Tarda segundos y no reconstruye.
2. Comprobá que `/login` responde y que `/api/vs01/search` sin sesión devuelve `401`.
   Comprobá también que una página con datos no se cachea río arriba — el HTML de
   `/poliza/<id>` lleva número de póliza y nombre del tomador:

   ```bash
   curl -sI -H "Cookie: vs01_session=<la tuya>" https://<dominio>/poliza/<id> | grep -i 'cache-control\|x-vercel-cache'
   ```

   Tiene que decir `private`/`no-store` y no un `HIT` de caché.
3. Si el problema fue una **variable**, corregila y redesplegá: un rollback de código no
   revierte variables, que viven fuera del despliegue.
4. Las migraciones de base **no se revierten solas**. Cada una tiene su `down` en
   `packages/db/migrations/down/`, y aplicarla es una acción con tu aprobación explícita.
   VS01 es de solo lectura sobre la base, así que un rollback de la app no deja datos a
   medias.

## 8. Cuenta y costos

Proyecto en la cuenta del owner. **Esta tarea no contrata ningún plan ni habilita
cargos.** Técnicamente, la configuración de arriba entra en los límites gratuitos, pero
el plan Hobby de Vercel se limita a uso personal no comercial según sus
[Fair Use Guidelines](https://vercel.com/docs/limits/fair-use-guidelines#commercial-usage),
y una herramienta interna de la correduría muy probablemente es uso comercial. Antes del
piloto con datos reales y de la medición en producción, el owner decide el plan (Pro u
otro) dentro del presupuesto del programa, que sigue abierto (Q4 Operating Plan,
pregunta 9). Lo mismo aplica a revisar las condiciones del plan de Supabase.

## 9. Carga de los datos reales (D-0062)

La ejecuta **el owner** desde su Mac. Ningún agente ve estos datos (R-19). Producción es
un proyecto de Supabase **nuevo** (São Paulo); el proyecto con el lote sintético queda
para Preview. **Nunca corras `pnpm check` en una terminal con `DATABASE_URL` de
Supabase exportada**; las pruebas abortan si lo detectan.

1. **Copia de las tablas de VS01** desde la base local de T-0013, fuera del repositorio.
   Es también el backup manual: el plan Free no hace backups. Antes, comprobá que la
   base local tenga las 1.930 pólizas (`select count(*) from policy`).

   ```bash
   mkdir -p ~/del-campo-privado && chmod 700 ~/del-campo-privado
   pg_dump --data-only --no-owner --no-privileges \
     -t party -t person_profile -t organization_profile -t organization_membership \
     -t insurer -t insurer_alias -t policy -t endorsement -t policy_version \
     -t document_link -t external_reference -t policy_document_reference \
     -t staging_import_batch \
     -f ~/del-campo-privado/vs01-datos-$(date +%F).sql \
     postgres://localhost:5432/delcampo_t0013_dev
   chmod 600 ~/del-campo-privado/vs01-datos-*.sql
   ```

   Las advertencias de claves circulares en `party` y `policy` son autorreferencias y no
   impiden la carga. El archivo se carga tal cual: la línea que vacía el `search_path`
   ya no molesta, porque desde `0006_function_search_path.sql` las funciones de
   validación fijan el suyo (T-0023).

   Este volcado único sirvió para la primera carga, con `document_link` vacía. Con
   vínculos cargados, `pg_dump` ordena `document_link` antes que `policy` y la carga
   aborta: para repetir la carga, volcá `document_link` aparte como en §10.3.

   ```bash
   grep -o '^COPY public\.[a-z_]*' ~/del-campo-privado/vs01-datos-*.sql | sort   # 13 tablas
   ```

2. **Migraciones en el proyecto nuevo** (Session pooler, puerto 5432):

   ```bash
   cd ~/repos/del-campo
   read -rs "DATABASE_URL?Session pooler de PRODUCCIÓN: "
   export DATABASE_URL="${DATABASE_URL}?sslmode=require"
   pnpm db:migrate
   ```

3. **Carga en una sola transacción**, con la salida en un log privado:

   ```bash
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction \
     -f ~/del-campo-privado/vs01-datos-AAAA-MM-DD.sql > ~/del-campo-privado/carga.log 2>&1
   echo "salida: $?"; grep -E '^COPY|ERROR' ~/del-campo-privado/carga.log | cut -c1-80
   ```

   Esperado: `salida: 0` y 13 líneas `COPY n`. Si falla no queda nada cargado. No pegues
   líneas `DETAIL` en ningún lado: pueden traer datos de clientes.

4. **Conteos: deben coincidir** con la base local. Observado el 2026-09-28: policy 1930,
   party 5507, policy_version 1930, endorsement 1910, external_reference 627,
   staging_import_batch 1.

   ```bash
   Q="select 'policy',count(*) from policy union all select 'party',count(*) from party
      union all select 'policy_version',count(*) from policy_version
      union all select 'endorsement',count(*) from endorsement
      union all select 'external_reference',count(*) from external_reference
      union all select 'staging_import_batch',count(*) from staging_import_batch"
   psql "$DATABASE_URL" -tAc "$Q"
   unset DATABASE_URL
   ```

5. **Vercel.** Production: `DATABASE_URL` con el Transaction pooler (6543) del proyecto
   nuevo y `?sslmode=require`, y
   `VS01_BASE_URL` con el dominio de producción; Production Branch `main`. Preview
   conserva la cadena del proyecto sintético. Redesplegá producción y comprobá que la
   cabecera ya no diga «LOTE SINTÉTICO».

6. **Vínculos documentales.** El lote real no trae referencias documentales asociadas
   (`document_link` y `policy_document_reference` en 0): T-0013 no importa los links de
   Zoho y D-0057 exige comprobación humana. Los vínculos comprobados se cargan con la
   CLI de T-0017 y los enlaces que Zoho informa, sin comprobar, con la de T-0022
   (§10.1 y §10.2). Ambas escriben sólo en la base local de T-0013 (D-0053); a
   producción llegan con el refresco de §10.

## 10. Refrescar producción desde la base local

La base local de T-0013 es la fuente; producción es una réplica de sus tablas de VS01.
Cada cambio (por ejemplo, vínculos verificados) se hace en local y se replica entero.

1. **Cargar los vínculos verificados en local** (solo filas `VERIFIED` o `PENDING` con
   motivo, formato de las Notes de T-0017):

   ```bash
   cd ~/repos/del-campo
   export DATABASE_URL=postgres://localhost:5432/delcampo_t0013_dev
   node packages/db/src/document-linking/cli.ts load <ruta>/vinculos.csv
   ```

2. **Regenerar el nivel «según Zoho»** (T-0022 / D-0064). Lee los módulos Pólizas,
   Contactos y Cuentas del lote y **reemplaza por completo** la foto anterior: agrega,
   cambia y quita enlaces de Zoho sin tocar un solo vínculo comprobado ni un pendiente
   registrado por una persona. Es idempotente: correrla dos veces sobre el mismo lote
   deja la base igual. Corre entera en una transacción.

   Antes, aplicá la migración `0005_zoho_document_links.sql` en la base local si todavía
   no está (`pnpm db:migrate` con el mismo `DATABASE_URL`). Desde T-0037 (I1a) la carpeta
   del lote necesita su `lote.json`; el del 16/09 está en
   `docs/migration/zoho/lote-manifiesto.md`.

   ```bash
   node packages/db/src/zoho-links/cli.ts load ~/repos/del-campo/data/zoho-export-2026-09-16
   unset DATABASE_URL
   ```

   La salida es sólo conteos: filas leídas, ofrecidos y omitidos por motivo
   (`CARPETA_EN_POLIZA`, `ARCHIVO_EN_CLIENTE`, `FUERA_DEL_SCOPE`, `VACIA`, …). No imprime
   ninguna URL ni ningún id de registro, así que se puede pegar entera en la evidencia
   (R-19). Los ofrecidos van a ser bastante menos que los 590 / 264 / 83 del export
   completo: sólo cuentan las pólizas y los clientes que T-0013 importó.

   Para **quitar** el nivel de Zoho sin tocar lo comprobado, corré la carga sobre un lote
   vacío, o `delete from document_link where link_level = 'ZOHO_UNVERIFIED'`.

3. **Dos copias nuevas.** `document_link` va en un archivo aparte y se carga al final:
   su validación comprueba que la Policy exista, y `pg_dump` la ordena antes que
   `policy` (`document_link.resource_id … does not reference an existing policy`).

   ```bash
   D=$(date +%F)
   pg_dump --data-only --no-owner --no-privileges \
     -t party -t person_profile -t organization_profile -t organization_membership \
     -t insurer -t insurer_alias -t policy -t endorsement -t policy_version \
     -t external_reference -t policy_document_reference -t staging_import_batch \
     -f ~/del-campo-privado/vs01-base-$D.sql postgres://localhost:5432/delcampo_t0013_dev
   pg_dump --data-only --no-owner --no-privileges -t document_link \
     -f ~/del-campo-privado/vs01-vinculos-$D.sql postgres://localhost:5432/delcampo_t0013_dev
   chmod 600 ~/del-campo-privado/vs01-*-$D.sql
   grep -c '^COPY public' ~/del-campo-privado/vs01-base-$D.sql ~/del-campo-privado/vs01-vinculos-$D.sql  # 12 y 1
   ```

4. **Migraciones pendientes en producción, ANTES de la carga.** El dump del paso 3 trae
   todas las columnas que tiene la base local, así que una columna que exista en local y
   no en producción hace fallar el `COPY` y, por `--single-transaction`, revierte el
   refresco completo. Hoy la pendiente es `0006_function_search_path.sql` (T-0023): los
   volcados del paso 3 se cargan con la línea que vacía el `search_path`, y sin esta
   migración el refresco aborta con `relation "party" does not exist`. No toca datos.

   Es una migración en producción: requiere aprobación humana (R-13).

   ```bash
   cd ~/repos/del-campo
   read -rs "DATABASE_URL?Session pooler de PRODUCCIÓN: "
   export DATABASE_URL="${DATABASE_URL}?sslmode=require"
   pnpm db:migrate
   ```

   Si no imprime ninguna migración nueva, producción ya estaba al día y seguís.

5. **Reemplazo en producción en una sola transacción**: borra las tablas de VS01 y carga
   base y vínculos, en ese orden; si algo falla, producción queda como estaba.

   ```bash
   cat > ~/del-campo-privado/vaciar-vs01.sql <<'SQL'
   delete from policy_document_reference; delete from external_reference;
   delete from document_link; delete from policy_version; delete from endorsement;
   delete from policy; delete from insurer_alias; delete from insurer;
   delete from organization_membership; delete from person_profile;
   delete from organization_profile; delete from party; delete from staging_import_batch;
   SQL
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction \
     -f ~/del-campo-privado/vaciar-vs01.sql \
     -f ~/del-campo-privado/vs01-base-$D.sql \
     -f ~/del-campo-privado/vs01-vinculos-$D.sql > ~/del-campo-privado/refresco.log 2>&1
   echo "salida: $?"; grep -E '^COPY|ERROR' ~/del-campo-privado/refresco.log | cut -c1-80
   ```

6. **Conteos** como en §9.4, más `document_link` y `policy_document_reference`, que deben
   coincidir con la base local. Después, `unset DATABASE_URL`.

   El nivel viaja dentro de `document_link` (columna `link_level`), así que el dump y el
   vaciado de los pasos 3 y 5 ya lo cubren: no hay tabla nueva que sumar. Conviene
   comprobar que el desglose coincida con el de local:

   ```bash
   psql "$DATABASE_URL" -tAc "select link_level, count(*) from document_link group by 1 order by 1"
   ```

   Esperado: una fila `HUMAN` con los vínculos comprobados y una `ZOHO_UNVERIFIED` con lo
   que informó el paso 2. En producción, la pantalla rotula los segundos «según Zoho» con
   el sello «sin comprobar»: si aparecen sin ese rótulo, el despliegue quedó atrás del
   código y hay que redesplegar antes de que alguien los lea como comprobados.

## Correo (T-0073)

El correo queda apagado mientras falte cualquiera de las cuatro variables `GMAIL_*` y `VS01_BASE_URL` de arriba; con
ellas, Comunicación muestra «Conectar mi Gmail». El correo marcado se copia cada vez que
alguien del equipo abre una pantalla, como mucho una vez por minuto, y además el cron
`/api/jobs/correo` corre una vez por día (06:00 de Argentina, con el mismo `CRON_SECRET`)
para que el historial de Gmail no venza si nadie entra. El plan Hobby sólo admite crons
diarios; con Pro, el cron podría correr cada pocos minutos.

- **Proyecto de Google Cloud aparte, con audiencia Interna**, dentro de la organización de
  delcamposeguros.com: API de Gmail y API de Google Drive habilitadas, permisos
  `gmail.modify` (leer y poner o sacar la etiqueta; desde el 10/12/2026 reemplaza a
  `gmail.readonly` y `gmail.labels`) y `drive` (adjuntar y compartir la póliza en el mail de
  renovación, D-0092; quien conectó antes lo da al reconectar), y
  un cliente OAuth web con estas URI de redirección:

  ```
  https://<dominio-de-vercel>/api/correo/google/callback
  http://localhost:3000/api/correo/google/callback
  ```

  Tiene que ser aparte porque el cliente del login es External (lo usan los clientes del
  portal) y Google exige una verificación de seguridad para leer correo con una app
  External. En la consola de Workspace (Seguridad > Controles de API), marcar el cliente
  como «De confianza».
- **Migraciones `0042_correo.sql`, `0043_correo_temas.sql`,
  `0044_correo_permiso_para_etiquetar.sql` y `0045_envios_a_clientes.sql`** antes del
  despliegue que las usa: la 0042 con la conexión de Gmail, la 0043 con la ficha por temas,
  la 0044 con el permiso para etiquetar y enviar, y la 0045 con el registro de lo que se le
  envía al cliente desde Renovaciones.

