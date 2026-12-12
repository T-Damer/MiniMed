# Build-only Linux userspace. The checksum-verified ScriptC, runtime and Zig are mounted at run time.
FROM debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e
RUN apt-get update \
 && apt-get install -y --no-install-recommends clang libc6-dev binutils \
 && rm -rf /var/lib/apt/lists/*
