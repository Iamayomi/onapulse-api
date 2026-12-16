export enum ConnectorEnvKey {
  CONTROL_PLANE_URL = 'CONTROL_PLANE_URL',
  CONNECTOR_ID = 'CONNECTOR_ID',
  CONNECTOR_CREDENTIAL = 'CONNECTOR_CREDENTIAL',
  SOURCE_CREDENTIAL = 'SOURCE_CREDENTIAL',
  POLL_MS = 'CONNECTOR_POLL_MS',
  ENABLED = 'CONNECTOR_ENABLED',
}

export enum ConnectorControlPlanePath {
  HEARTBEAT = '/heartbeat',
  WORK = '/work',
  DISCOVERY = '/discovery',
  EVENTS = '/events',
}
