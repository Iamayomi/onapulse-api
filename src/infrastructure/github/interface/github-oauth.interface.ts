export interface GitHubUserProfile {
  /** GitHub stable numeric/string subject identifier. */
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string | null;
  avatar_url?: string | null;
}

export interface IGitHubOauthService {
  /**
   * Exchange an OAuth authorization code for a GitHub access token, then fetch
   * the verified user profile (including primary verified email).
   */
  authenticate(code: string): Promise<GitHubUserProfile | null>;
}
