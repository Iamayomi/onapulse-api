export interface SessionData {
  session_id: string;
  user_id: string;
  device_info: string;
  ip_address: string;
  device_id?: string;
  device_name?: string;
  created_at: string;
  last_accessed_at?: string;
  expires_at: string;
  is_active: boolean;
  refresh_token_hash?: string; // For security - store hash, not actual token
}

export interface CreateSessionRequest {
  user_id: string;
  device_info: string;
  ip_address: string;
  device_id?: string;
  device_name?: string;
  refresh_token?: string;
  access_jti?: string;
  refresh_jti?: string;
  ttl_seconds?: number;
}
