// Cache-related type definitions

export interface SessionData {
  session_id: string;
  user_id: string;
  device_info?: string;
  ip_address?: string;
  device_id?: string;
  device_name?: string;
  created_at: Date;
  expires_at: Date;
  is_active: boolean;
}

export interface OTPData {
  otp_code: string;
  user_id: string;
  otp_type: string;
  destination: string;
  created_at: Date;
  expires_at: Date;
  attempts: number;
}

export interface RateLimitResult {
  count: number;
  remaining: number;
  reset_time: Date;
  blocked: boolean;
}
