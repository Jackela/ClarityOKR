/**
 * Centralized Application Configuration
 *
 * Consolidates scattered configuration into a single, validated config service.
 * Uses Zod for runtime schema validation with environment variable loading.
 */

import { join } from 'node:path';
import { z } from 'zod';

const llmConfigSchema = z.object({
  // Zod 4 reports a missing value as "Invalid input: expected string, received undefined";
  // keep the Zod 3 wording ("Required") for a missing key.
  apiKey: z
    .string({ error: (issue) => (issue.input === undefined ? 'Required' : undefined) })
    .min(1, 'LLM API key is required'),
  baseUrl: z.string().url().default('https://api.openai.com'),
  model: z.string().default('gpt-4o-mini'),
  timeoutMs: z.coerce.number().int().positive().default(5000),
});

const appConfigSchema = z.object({
  llm: llmConfigSchema,
  dataDir: z.string().default(join(process.cwd(), 'data')),
});

export type AppConfig = z.infer<typeof appConfigSchema>;

let configSingleton: AppConfig | null = null;

/** #234: the key saved in the app (decrypted, main process only); null when none. */
let storedApiKey: () => string | null = () => null;

/**
 * Registers where the in-app saved key comes from (see `LlmKeyStore`) and drops the cached
 * configuration so the next call sees it.
 */
export function setStoredApiKeyProvider(provider: () => string | null): void {
  storedApiKey = provider;
  configSingleton = null;
}

/** #234: settles once the saved key has been read at startup (never rejects). */
let storedApiKeyReady: Promise<void> = Promise.resolve();

/**
 * Registers the startup load of the saved key. LLM requests wait for it, so a request made
 * while the key is still being decrypted is not answered with 「缺 key」.
 */
export function setStoredApiKeyReady(ready: Promise<unknown>): void {
  storedApiKeyReady = ready.then(
    () => undefined,
    () => undefined,
  );
}

/** Resolves once the saved key (if any) has been loaded; immediately when nothing is pending. */
export function whenStoredApiKeyReady(): Promise<void> {
  return storedApiKeyReady;
}

/**
 * The API key to use. Precedence (#234): a non-blank `LLM_API_KEY` environment variable
 * first, so CI, development and existing setups behave as before; then the key saved in the app.
 */
function resolveApiKey(): string | undefined {
  const fromEnv = process.env.LLM_API_KEY;
  if (typeof fromEnv === 'string' && fromEnv.trim().length > 0) {
    return fromEnv;
  }
  return storedApiKey() ?? fromEnv;
}

/**
 * Loads application configuration from environment variables.
 *
 * Environment variables:
 * - LLM_API_KEY (required unless a key is saved in the app; when set it wins over the saved key)
 * - LLM_BASE_URL (default: https://api.openai.com)
 * - LLM_MODEL (default: gpt-4o-mini)
 * - LLM_TIMEOUT_MS (default: 5000)
 * - DATA_DIR (default: join(process.cwd(), 'data'))
 *
 * @throws Error if required configuration is missing or invalid
 */
export function loadConfig(): AppConfig {
  const raw = {
    llm: {
      apiKey: resolveApiKey(),
      baseUrl: process.env.LLM_BASE_URL,
      model: process.env.LLM_MODEL,
      timeoutMs: process.env.LLM_TIMEOUT_MS,
    },
    dataDir: process.env.DATA_DIR,
  };

  const result = appConfigSchema.safeParse(raw);

  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid configuration: ${issues}`);
  }

  const cfg = result.data;
  cfg.llm.baseUrl = cfg.llm.baseUrl.replace(/\/$/, '');

  return cfg;
}

/**
 * Returns the singleton application configuration.
 * Lazily loads on first call. Use {@link resetConfig} to force reload.
 */
export function getConfig(): AppConfig {
  if (!configSingleton) {
    configSingleton = loadConfig();
  }
  return configSingleton;
}

/** Resets the configuration singleton for test environments. */
export function resetConfig(): void {
  configSingleton = null;
}
