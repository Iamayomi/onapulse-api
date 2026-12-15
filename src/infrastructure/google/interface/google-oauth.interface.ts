export interface GoogleIdTokenPayload {
  /** Google's stable subject identifier. Use this (not email) as the account key. */
  sub: string;
  email: string;
  email_verified?: boolean;
  given_name?: string;
  family_name?: string;
}

export interface GoogleTokenVerificationResult {
  payload: GoogleIdTokenPayload | null;
}

/**
 * Contract for the Google OAuth provider.
 * All Google OAuth concerns (ID token verification, client construction)
 * live behind this interface so use cases stay provider-agnostic.
 */
export interface IGoogleOauthService {
  verifyIdToken(idToken: string): Promise<GoogleIdTokenPayload | null>;
}
