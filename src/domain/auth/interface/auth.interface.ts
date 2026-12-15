import { UserData } from "@/domain/user/interface/user.interface";

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
}

export interface AuthPayload {
  userId: string;
  email: string;
  roles: string[];
}

export interface AuthTokensData {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
}

export interface AuthMetadata {
  ip_address?: string;
  device_info?: string;
  /** Stable client-generated device identifier (persisted by the client). */
  device_id?: string;
  /** Human-friendly device name supplied by the client. */
  device_name?: string;
}

export interface LoginData {
  user: UserData;
  tokens: AuthTokensData;
  session_id: string;
  temp_password?: boolean;
}

export interface GoogleAuthData {
  user: UserData;
  tokens: AuthTokensData;
  session_id: string;
}

export interface RefreshTokenData {
  tokens: AuthTokensData;
}

export interface ForgotPasswordData {
  reference: string;
}

export interface VerifyEmailData {
  user: UserData;
  tokens: AuthTokensData;
  session_id: string;
}

export interface ResendVerificationData {
  reference: string;
}
