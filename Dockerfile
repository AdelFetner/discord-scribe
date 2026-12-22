# CPU build of whisper.cpp
FROM debian:bookworm-slim AS whisper
ARG WHISPER_REF=v1.9.6
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git cmake g++ make
RUN git clone --depth 1 --branch ${WHISPER_REF} https://github.com/ggml-org/whisper.cpp /src
# GGML_NATIVE=OFF keeps the binary portable to a server with an older CPU than the build machine.
RUN cmake -S /src -B /src/build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DWHISPER_BUILD_TESTS=OFF \
 && cmake --build /src/build -j "$(nproc)" --target whisper-cli

FROM node:22-bookworm-slim AS deps
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git python3 make g++
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY scripts/setup-hooks.mjs scripts/
RUN npm ci --no-audit --no-fund

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libgomp1 \
 && npm install -g --no-audit --no-fund @anthropic-ai/claude-code
COPY --from=whisper /src/build/bin/whisper-cli /usr/local/bin/whisper-cli
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY package.json tsconfig.json ./
COPY src src
COPY scripts scripts
RUN mkdir -p models recordings && chown node:node models recordings
USER node
CMD ["node", "--import", "tsx", "src/main.ts"]
