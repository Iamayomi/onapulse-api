import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { EnvironmentConfig } from "@/config";
import {
  GitHubUserProfile,
  IGitHubOauthService,
} from "./interface/github-oauth.interface";

interface GitHubTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GitHubUserResponse {
  id: number;
  login: string;
  email?: string | null;
  avatar_url?: string | null;
  name?: string | null;
}

interface GitHubEmailResponse {
  email: string;
  primary: boolean;
  verified: boolean;
  visibility?: string | null;
}

/**
 * GitHubOauthService
 * Exchanges a GitHub OAuth authorization code for an access token and resolves
 * the user's stable identity + verified email via the GitHub API.
 */
@Injectable()
export class GitHubOauthService implements IGitHubOauthService {
  private readonly logger = new StructuredLogger(GitHubOauthService.name);
  private readonly clientId: string;
  private readonly clientSecret: string;

  constructor(
    private readonly configService: ConfigService<EnvironmentConfig>,
  ) {
    this.clientId =
      this.configService.get("github.client_id", { infer: true }) || "";
    this.clientSecret =
      this.configService.get("github.client_secret", { infer: true }) || "";
  }

  isConfigured(): boolean {
    return this.clientId.length > 0 && this.clientSecret.length > 0;
  }

  async authenticate(code: string): Promise<GitHubUserProfile | null> {
    if (!this.isConfigured()) {
      this.logger.warn("GitHub OAuth is not configured");
      return null;
    }

    try {
      const accessToken = await this.exchangeCode(code);
      if (!accessToken) return null;

      const [user, emails] = await Promise.all([
        this.fetchUser(accessToken),
        this.fetchEmails(accessToken),
      ]);
      if (!user) return null;

      const primaryVerified = emails.find(e => e.primary && e.verified);
      const anyVerified = emails.find(e => e.verified);
      const chosen = primaryVerified || anyVerified;
      const email = chosen?.email || user.email || "";

      if (!email) return null;

      return {
        sub: String(user.id),
        email,
        email_verified: chosen?.verified === true,
        name: user.name ?? user.login ?? null,
        avatar_url: user.avatar_url ?? null,
      };
    } catch (error) {
      this.logger.error("GitHub OAuth authentication failed", error);
      return null;
    }
  }

  private async exchangeCode(code: string): Promise<string | null> {
    const res = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        code,
      }),
    });

    if (!res.ok) {
      this.logger.warn("GitHub token exchange failed", { status: res.status });
      return null;
    }

    const data = (await res.json()) as GitHubTokenResponse;
    if (!data.access_token) {
      this.logger.warn("GitHub token exchange returned no access token", {
        error: data.error,
      });
      return null;
    }
    return data.access_token;
  }

  private async fetchUser(token: string): Promise<GitHubUserResponse | null> {
    const res = await fetch("https://api.github.com/user", {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "User-Agent": "onapulse-api",
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as GitHubUserResponse;
  }

  private async fetchEmails(token: string): Promise<GitHubEmailResponse[]> {
    const res = await fetch("https://api.github.com/user/emails", {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "User-Agent": "onapulse-api",
      },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as unknown;
    return Array.isArray(data) ? (data as GitHubEmailResponse[]) : [];
  }
}
