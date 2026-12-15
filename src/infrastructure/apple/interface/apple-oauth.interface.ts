export interface AppleIdTokenPayload {
  /** Apple's stable subject identifier. */
  sub: string;
  email?: string;
  email_verified?: boolean | string;
  is_private_email?: boolean | string;
}

export interface IAppleOauthService {
  /**
   * Verifies an Apple identity token (JWT) and returns the normalized payload.
   * Returns null when the token is invalid or Apple auth is not configured.
   */
  verifyIdToken(idToken: string): Promise<AppleIdTokenPayload | null>;
}
