---
id: T-0073
title: Guardar en Broker OS los correos que marca el equipo
status: ACTIVE
created: 2026-12-09
linear:
---

## Para qué

Pedido de Manuel, refinado y aprobado por Emiliano (9/12/2026, `D-0091`). Cada integrante
conecta su Gmail y marca los correos importantes; esos quedan copiados en la ficha del
cliente y los ve todo el equipo, aunque se borren de Gmail o se cierre la casilla.

## Listo cuando

- Cada integrante conecta su Gmail desde Comunicación y puede desconectarlo.
- Lo que marca con la etiqueta «Broker OS» (web o celular) aparece en Broker OS la próxima
  vez que alguien del equipo lo abre, con el nombre de sus adjuntos y un enlace para abrirlo
  en Gmail, y las respuestas siguientes del
  hilo se suman solas.
- El hilo se vincula al cliente por el remitente; si no, queda en «Por vincular» y
  cualquiera del equipo lo vincula.
- La ficha del cliente muestra sus correos agrupados por tema: un hilo suelto, o los hilos
  de una misma gestión bajo su título.
- «Mis correos recientes» en Broker OS: los últimos correos de la propia casilla, leídos
  en el momento, con un botón para guardarlos.
- `pnpm check` en verde.

## Fuera de alcance

Responder desde Broker OS, el panel dentro de Gmail y las sugerencias del agente de IA.

## Avance

- 9/12/2026, PR 1: conexión de Gmail, copia por etiqueta al abrir Broker OS (como mucho una
  vez por minuto) y una vez por día, porque Vercel sigue en Hobby; texto y adjuntos,
  vinculación por remitente (migración `0042`). Faltan la ficha, «Por vincular» y
  «Mis correos recientes».
- 10/12/2026, PR 2: pestaña Correos en la ficha, por tema (una gestión con sus hilos o un
  hilo suelto); página de cada hilo con la conversación, lo citado plegado, «Abrir en Gmail»,
  título editable, cliente, gestión sugerida y «Quitar»; los correos en la gestión; y
  «Correos por vincular» en Comunicación (migración `0043`). Los adjuntos quedan sólo en
  Gmail (Emiliano, 10/12/2026): Broker OS guarda el nombre y enlaza al correo en Gmail.
  Falta «Mis correos recientes».
- 10/12/2026, PR 3: «Mis correos recientes» (`/correos/recientes`, también desde Tu Gmail en
  Comunicación): los últimos 20 hilos de la propia casilla, leídos de Gmail en el momento,
  con búsqueda, el cliente destacado y lo ya guardado; «Guardar» copia el hilo como la
  etiqueta y lleva a su página. No pone la etiqueta en Gmail: el permiso es de lectura.
  Sin migración ni variables nuevas.
- 10/12/2026, PR 4: el permiso pasa a `gmail.modify` (Emiliano). «Guardar» en «Mis correos
  recientes» pone la etiqueta en Gmail y «Quitar de Broker OS» la saca en cada casilla que
  marcó el hilo. Quien conectó antes ve «Reconectá tu Gmail» (migración `0044`).
- 10/12/2026, PR 5: Renovaciones envía la póliza nueva por mail desde el Gmail de quien toca
  el botón, con un texto que se revisa antes (sin el premio). El envío queda registrado y el
  tic pasa a ser el ícono del mail, que lleva al mail guardado en la ficha (migración `0045`).
- 10/12/2026, PR 6: en la ficha, la pestaña Comunicación reemplaza a Correos y WhatsApp: una
  línea de tiempo por día y canal de los últimos 90 días, con filtros Todo, WhatsApp y Correo,
  «Ver anteriores», y el mail de un envío marcado. Sin migración.
