# discord-scribe (Rioplatense edition)

A self-hosted Discord bot that joins your voice channel, records each person separately, transcribes on your own machine
with [whisper.cpp](https://github.com/ggml-org/whisper.cpp) and writes the summary, decisions and tasks with Claude.
Afterwards you can ask it questions about the meeting.

It is a fork of [Fishb0ness/discord-scribe](https://github.com/Fishb0ness/discord-scribe) (MIT). The recording and the
architecture come from there. Here we added Rioplatense Spanish, two ways to connect Claude, questions about
meetings and Docker.

**The bot speaks Spanish:** its commands, messages and summaries are in Rioplatense Spanish.

## Commands

| Command | What it does |
| --- | --- |
| `/grabar` (record) | Joins your voice channel, announces that it is recording and renames itself `[GRABANDO]` |
| `/nota` (note) | Saves a link or a comment with its timestamp while recording |
| `/parar` (stop) | Stops, transcribes, summarizes and posts the result in the text channel |
| `/preguntar` (ask) | Answers questions about the last recorded meeting, visible only to you (for example "¿qué me quedó a mí?", "what's left for me to do?") |

You can also talk to it during the meeting: **"che bot, anotá que..."** ("hey bot, note that..."). Whatever you ask for
shows up in the "Pedidos al bot" (requests to the bot) section of the summary, resolved when the conversation makes that
possible. It doesn't answer by voice or live, it does so when the recording ends.

## How it connects to Claude

Choose it with `CLAUDE_AUTH` in `.env`.

| `CLAUDE_AUTH` | Variable it uses | Spends from | Meant for |
| --- | --- | --- | --- |
| `api-key` (recommended) | `ANTHROPIC_API_KEY` | The API. Max, Ultra and Team include [monthly credits](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans) | The team |
| `subscription` | `CLAUDE_CODE_OAUTH_TOKEN` (`claude setup-token`) | The subscription limits of whoever generated the token | That person's own use |
| `cli` | none | Whatever `claude` login the machine already has | Trying it on your computer |

- In `api-key` mode the bot calls the API directly. The credits included in the subscription cover those calls; with the
  same key, `claude -p` answered us "Credit balance is too low".
- In the other two modes it goes through `claude`, with **a single** credential: if you have both the API key and the
  token set, the mode you chose wins.
- Careful with `subscription`: Anthropic [does not allow](https://code.claude.com/docs/en/legal-and-compliance) other
  people to use your plan's credentials and may take action without notice. For a bot the whole team uses, go with the
  API key.
- Claude has no tools. When it goes through `claude`, it also runs without MCP servers and without expanding `@file`
  mentions, so nothing said or asked can make it read files from the machine.

## Rioplatense Spanish and team vocabulary

- Whisper starts with an initial prompt in Rioplatense Spanish.
- Copy `vocabulario.example.txt` to `vocabulario.txt` and add names, projects and jargon. They are used when transcribing
  and when summarizing. The names of the people speaking are added automatically.
- The summary knows the transcript may contain errors, interprets them from context and lists anything doubtful under
  "Para confirmar" (to confirm).

## Installation

You need Node 22 or later, git and `whisper-cli`. For the `subscription` and `cli` modes you also need
[Claude Code](https://code.claude.com/docs) (`claude`).

```sh
git clone https://github.com/AdelFetner/discord-scribe && cd discord-scribe
npm install
npm run download-models          # large-v3 (3 GB) + voice detector
cp .env.example .env             # on Windows: copy .env.example .env
```

Fill in `.env` (see below) and check everything before the first meeting:

```sh
npm run doctor                   # checks config, whisper, models, Claude and Discord, and gives you the link to add the bot
npm start
```

### whisper-cli

- **macOS:** `brew install whisper-cpp`
- **Linux:** `git clone https://github.com/ggml-org/whisper.cpp && cd whisper.cpp && cmake -B build && cmake --build build -j`
- **Windows with an AMD or NVIDIA GPU (Vulkan):** install the [Vulkan SDK](https://vulkan.lunarg.com/sdk/home), CMake and
  a compiler, and run:
  ```sh
  git clone https://github.com/ggml-org/whisper.cpp && cd whisper.cpp
  cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DGGML_VULKAN=ON -DBUILD_SHARED_LIBS=OFF -DCMAKE_EXE_LINKER_FLAGS=-static
  cmake --build build --target whisper-cli
  ```
  Copy `build/bin/whisper-cli.exe` to `tools/` and set `WHISPER_BIN=tools/whisper-cli.exe`. If the build fails with code
  `0xc0000139`, another program's `libstdc++` comes first in `PATH` (it happens with Git Bash): put your compiler's `bin`
  folder first.
- **Windows without a GPU:** download `whisper-bin-x64.zip` from the [releases](https://github.com/ggml-org/whisper.cpp/releases).

Without a GPU, large-v3 is slow. Use `npm run download-models -- --turbo` and `WHISPER_MODEL=models/ggml-large-v3-turbo.bin`.

### With Docker (for a server)

It ships Node, Claude Code and whisper.cpp built for CPU. It works with `CLAUDE_AUTH=api-key` or `subscription`.

```sh
cp .env.example .env && cp vocabulario.example.txt vocabulario.txt    # and fill in .env
mkdir -p recordings && sudo chown 1000:1000 recordings                # on Linux: the bot runs as user 1000
docker compose build
docker compose run --rm bot npm run download-models -- --turbo
# in .env: WHISPER_MODEL=models/ggml-large-v3-turbo.bin
docker compose run --rm bot npm run doctor
docker compose up -d
```

## Creating the Discord application

1. In the [Developer Portal](https://discord.com/developers/applications), create a **New Application**.
2. Copy the **Application ID** into `DISCORD_APP_ID`.
3. Under **Installation**, leave only **Guild Install**, and in "Install Link" choose **None**.
4. Under **Bot**: turn off **Public Bot**, click **Reset Token** and copy it into `DISCORD_TOKEN`. The three *Privileged
   Gateway Intents* stay off.
5. In Discord, turn on Developer Mode (Settings > Advanced), right-click your server > **Copy Server ID**, and paste it
   into `ALLOWED_GUILD_IDS`.
6. `npm run doctor` prints the link to add the bot with just the permissions it needs (view channels, send messages,
   attach files, connect and change its nickname).

To limit who can record or ask: Server Settings > Integrations > (your bot).

## Configuration

Every option is commented in [`.env.example`](.env.example).

## Privacy

- The audio never leaves your machine and is deleted as soon as it is transcribed (if something fails, it stays in
  `recordings/.work/`).
- The transcript **text** goes to Anthropic for summarizing and answering. With `SUMMARY_ENABLED=false` nothing goes out
  and `/preguntar` is disabled.
- `/preguntar` only searches voice channels you can see and join, and only you see the answer.
- The summary is posted in the text channel where `/grabar` was used. Pick it knowing who reads it.
- Tell people you are recording. The bot announces it, getting consent is up to you.

## Output

```
recordings/2026-12-22_1500-general/
  meta.json       # server, channel and time (used by /preguntar)
  transcript.md   # [mm:ss] **Name**: text
  summary.md      # summary, decisions, tasks, requests to the bot, things to confirm
```

## Running it as a service

`scripts/install-service-linux.sh`, `scripts/install-service-macos.sh` or `scripts\install-service-windows.ps1`
(each one has its `uninstall-...`). With `--dry-run` (`-DryRun` on Windows) they show what they would do.

## Troubleshooting

- **The commands don't show up:** check that the log says `Registered slash commands in guild ...` and that the server ID is right.
- **The bot leaves the server on its own:** that ID is not in `ALLOWED_GUILD_IDS`.
- **The transcript is full of "Gracias.":** the voice detector model is missing, run `npm run download-models`.
- **There is no summary:** `npm run doctor` tells you whether the credential is the problem.
- **"Your credit balance is too low" in the log:** this month's API credits ran out.

## Development

```sh
npm test
npm run typecheck
```

Receiving voice on Discord is not official and may break when they change the protocol (DAVE). If that happens, update
Dysnomia and Davey.

## License

[MIT](LICENSE)
