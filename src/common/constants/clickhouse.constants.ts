export const CLICKHOUSE_CONSTANTS = {
  DEFAULT_DATABASE: 'onapulse',
  DEFAULT_HOST: 'localhost',
  DEFAULT_PORT: 8123,
  DEFAULT_USERNAME: 'default',
  DEFAULT_PASSWORD: '',
  REQUEST_TIMEOUT_MS: 10_000,
  TABLES: {
    INGESTED_EVENTS: 'ingested_events',
    CURRENT_STATE: 'current_state',
  },
} as const;
