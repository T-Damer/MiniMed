import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Resolve the llama-server binary for Inkling-2-Mini-Ora-2.6bpw.
 * Prefers official llama.cpp >= b12858 installed under `~/.local/share/llama.cpp/`
 * (atomic-engine's older fork mis-dequantizes Ora 2.6bpw tensors).
 */
export function resolveInklingServerBin(): string {
  const explicit = process.env['INKLING_SERVER_BIN'];
  if (explicit && existsSync(explicit)) return explicit;

  const localBase = join(homedir(), '.local/share/llama.cpp');
  if (existsSync(localBase)) {
    const dirs = readdirSync(localBase, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^llama-b\d+/u.test(d.name))
      .map((d) => ({
        name: d.name,
        build: Number(d.name.replace(/^llama-b/u, '').split(/[^0-9]/u)[0] ?? '0'),
      }))
      .toSorted((a, b) => b.build - a.build);
    for (const dir of dirs) {
      const candidate = join(localBase, dir.name, 'llama-server');
      if (existsSync(candidate)) return candidate;
    }
  }

  return 'data/tools/atomic-engine/build-metal-release/bin/llama-server';
}
