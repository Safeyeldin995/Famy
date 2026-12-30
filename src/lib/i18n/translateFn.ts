/** Shared translate callback (no i18next types — safe for web and mobile). */
export type TranslateFn = (key: string, values?: Record<string, unknown>) => string;