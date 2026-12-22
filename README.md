# discord-scribe (edición rioplatense)

Un bot de Discord propio que entra al canal de voz, graba a cada persona por separado, transcribe en tu equipo con
[whisper.cpp](https://github.com/ggml-org/whisper.cpp) y arma el resumen, las decisiones y las tareas con Claude.
Después le podés preguntar cosas sobre la reunión.

Es un fork de [Fishb0ness/discord-scribe](https://github.com/Fishb0ness/discord-scribe) (MIT). La grabación y la
arquitectura vienen de ahí. Acá le sumamos voseo, dos formas de conectar Claude, preguntas sobre las reuniones y Docker.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `/grabar` | Entra a tu canal de voz, avisa que está grabando y se renombra `[GRABANDO]` |
| `/nota` | Guarda un link o un comentario con la hora, mientras se graba |
| `/parar` | Corta, transcribe, resume y publica el resultado en el canal de texto |
| `/preguntar` | Responde sobre la última reunión grabada, solo a vos (por ejemplo "¿qué me quedó a mí?") |

Durante la reunión también podés hablarle: **"che bot, anotá que..."**. Lo que le pidas aparece en la sección
"Pedidos al bot" del resumen, resuelto si se puede con lo que se dijo. No contesta por voz ni en vivo, lo hace cuando
termina la grabación.

## Cómo se conecta a Claude

Se elige con `CLAUDE_AUTH` en el `.env`.

| `CLAUDE_AUTH` | Variable que usa | Gasta de | Para qué |
| --- | --- | --- | --- |
| `api-key` (recomendado) | `ANTHROPIC_API_KEY` | La API. Max, Ultra y Team traen [créditos mensuales](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans) | El equipo |
| `subscription` | `CLAUDE_CODE_OAUTH_TOKEN` (`claude setup-token`) | Los límites de la suscripción de quien generó el token | Uso de esa persona |
| `cli` | ninguna | El login de `claude` que ya tenga la máquina | Probar en tu compu |

- En modo `api-key` el bot llama directo a la API. Los créditos incluidos en la suscripción cubren esas llamadas; con
  la misma key, `claude -p` nos respondió "Credit balance is too low".
- En los otros dos modos pasa por `claude`, con **una sola** credencial: si tenés la API key y el token cargados, manda
  el modo que elegiste.
- Ojo con `subscription`: Anthropic [no permite](https://code.claude.com/docs/en/legal-and-compliance) que otras
  personas usen las credenciales de tu plan y puede tomar medidas sin aviso. Para un bot que usa todo el equipo va la
  API key.
- Claude no tiene herramientas. Cuando pasa por `claude`, además va sin servidores MCP y sin expandir menciones
  `@archivo`, así que lo que se diga o se pregunte no puede hacerle leer archivos del equipo.

## Voseo y palabras del equipo

- Whisper arranca con un prompt inicial en rioplatense.
- Copiá `vocabulario.example.txt` a `vocabulario.txt` y poné nombres, proyectos y jerga. Se usan al transcribir y al
  resumir. Los nombres de quienes hablan se agregan solos.
- El resumen sabe que la transcripción puede venir con errores, los interpreta por contexto y lista lo dudoso en
  "Para confirmar".

## Instalación

Necesitás Node 22 o más, git y `whisper-cli`. Para los modos `subscription` y `cli` también
[Claude Code](https://code.claude.com/docs) (`claude`).

```sh
git clone https://github.com/AdelFetner/discord-scribe && cd discord-scribe
npm install
npm run download-models          # large-v3 (3 GB) + detector de voz
cp .env.example .env             # en Windows: copy .env.example .env
```

Completá el `.env` (ver abajo) y chequeá todo antes de la primera reunión:

```sh
npm run doctor                   # revisa config, whisper, modelos, Claude y Discord, y te da el link para agregar el bot
npm start
```

### whisper-cli

- **macOS:** `brew install whisper-cpp`
- **Linux:** `git clone https://github.com/ggml-org/whisper.cpp && cd whisper.cpp && cmake -B build && cmake --build build -j`
- **Windows con GPU AMD o NVIDIA (Vulkan):** instalá el [Vulkan SDK](https://vulkan.lunarg.com/sdk/home), CMake y un
  compilador, y corré:
  ```sh
  git clone https://github.com/ggml-org/whisper.cpp && cd whisper.cpp
  cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DGGML_VULKAN=ON -DBUILD_SHARED_LIBS=OFF -DCMAKE_EXE_LINKER_FLAGS=-static
  cmake --build build --target whisper-cli
  ```
  Copiá `build/bin/whisper-cli.exe` a `tools/` y poné `WHISPER_BIN=tools/whisper-cli.exe`. Si la compilación falla con
  el código `0xc0000139`, hay un `libstdc++` de otro programa primero en el `PATH` (le pasa a Git Bash): poné adelante
  la carpeta `bin` de tu compilador.
- **Windows sin GPU:** bajá `whisper-bin-x64.zip` de las [releases](https://github.com/ggml-org/whisper.cpp/releases).

Sin GPU, large-v3 es lento. Usá `npm run download-models -- --turbo` y `WHISPER_MODEL=models/ggml-large-v3-turbo.bin`.

### Con Docker (para un servidor)

Trae Node, Claude Code y whisper.cpp compilado para CPU. Sirve con `CLAUDE_AUTH=api-key` o `subscription`.

```sh
cp .env.example .env && cp vocabulario.example.txt vocabulario.txt    # y completá el .env
mkdir -p recordings && sudo chown 1000:1000 recordings                # en Linux: el bot corre con el usuario 1000
docker compose build
docker compose run --rm bot npm run download-models -- --turbo
# en .env: WHISPER_MODEL=models/ggml-large-v3-turbo.bin
docker compose run --rm bot npm run doctor
docker compose up -d
```

## Crear la aplicación en Discord

1. En el [Developer Portal](https://discord.com/developers/applications) creá una **New Application**.
2. Copiá el **Application ID** en `DISCORD_APP_ID`.
3. En **Installation** dejá solo **Guild Install**, y en "Install Link" elegí **None**.
4. En **Bot**: desactivá **Public Bot**, tocá **Reset Token** y copialo en `DISCORD_TOKEN`. Los tres *Privileged
   Gateway Intents* van apagados.
5. En Discord activá el Modo desarrollador (Ajustes > Avanzado), clic derecho en tu servidor > **Copiar ID**, y pegalo
   en `ALLOWED_GUILD_IDS`.
6. `npm run doctor` te imprime el link para agregar el bot con los permisos justos (ver canales, mandar mensajes,
   adjuntar archivos, conectarse y cambiarse el apodo).

Para limitar quién puede grabar o preguntar: Ajustes del servidor > Integraciones > (tu bot).

## Configuración

Todas las opciones están comentadas en [`.env.example`](.env.example).

## Privacidad

- El audio no sale de tu equipo y se borra apenas se transcribe (si algo falla, queda en `recordings/.work/`).
- El **texto** de la transcripción va a Anthropic para resumir y responder. Con `SUMMARY_ENABLED=false` no sale nada y
  `/preguntar` queda desactivado.
- `/preguntar` solo busca en canales de voz que puedas ver y en los que puedas entrar, y la respuesta la ves vos.
- El resumen se publica en el canal de texto donde se usó `/grabar`. Elegilo sabiendo quién lo lee.
- Avisá que estás grabando. El bot lo anuncia, el consentimiento es cosa tuya.

## Salida

```
recordings/2026-12-22_1500-general/
  meta.json       # servidor, canal y hora (lo usa /preguntar)
  transcript.md   # [mm:ss] **Nombre**: texto
  summary.md      # resumen, decisiones, tareas, pedidos al bot, cosas para confirmar
```

## Correrlo como servicio

`scripts/install-service-linux.sh`, `scripts/install-service-macos.sh` o `scripts\install-service-windows.ps1`
(cada uno tiene su `uninstall-...`). Con `--dry-run` (`-DryRun` en Windows) muestran qué harían.

## Si algo no anda

- **Los comandos no aparecen:** fijate que el log diga `Registered slash commands in guild ...` y que el ID del servidor esté bien.
- **El bot se va solo del servidor:** ese ID no está en `ALLOWED_GUILD_IDS`.
- **La transcripción sale llena de "Gracias.":** falta el modelo detector de voz, corré `npm run download-models`.
- **No hay resumen:** `npm run doctor` te dice si el problema es la credencial.
- **"Your credit balance is too low" en el log:** se terminaron los créditos de API del mes.

## Desarrollo

```sh
npm test
npm run typecheck
```

La recepción de voz en Discord no es oficial y se puede romper cuando cambien el protocolo (DAVE). Si pasa, hay que
actualizar Dysnomia y Davey.

## Licencia

[MIT](LICENSE)
