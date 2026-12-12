import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

import type { KeyFilePort } from './llm-key-store.js';

/**
 * The encrypted LLM key file (#234): `read` returns null when absent; `write` goes through a
 * temporary file with mode 0600 and a rename, so a crash never leaves a half-written blob.
 */
export function llmKeyFile(filePath: string): KeyFilePort {
  return {
    read: () => (existsSync(filePath) ? readFileSync(filePath) : null),
    write: (data) => {
      const tmp = `${filePath}.tmp`;
      writeFileSync(tmp, data, { mode: 0o600 });
      renameSync(tmp, filePath);
    },
    remove: () => rmSync(filePath, { force: true }),
  };
}
