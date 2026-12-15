import { randomUUID } from "crypto";

/**
 * Token Utility Functions
 */

export class TokenUtils {
  /**
   * Extract Bearer token from Authorization header
   */
  static extractBearerToken(authHeader: string | undefined): string | null {
    if (!authHeader) {
      return null;
    }

    const [type, token] = authHeader.split(" ");
    return type === "Bearer" ? token : null;
  }

  /**
   * Validate token format
   */
  static validateTokenFormat(token: string): boolean {
    if (!token || typeof token !== "string") {
      return false;
    }

    // Basic JWT format validation (3 parts separated by dots)
    const parts = token.split(".");
    return parts.length === 3;
  }

  /**
   * WARNING: UNSAFE — decodes JWT without signature verification.
   * Use ONLY for logging/tracing. NEVER use for authorization decisions.
   */
  static extractUserIdFromToken(token: string): string | null {
    try {
      const payload = JSON.parse(
        Buffer.from(token.split(".")[1], "base64").toString(),
      );
      return payload.sub || payload.user_id || payload.id || null;
    } catch {
      return null;
    }
  }

  /**
   * Generate correlation ID for request tracing
   */
  static generateCorrelationId(): string {
    return `${Date.now()}-${randomUUID().substring(0, 8)}`;
  }

  /**
   * Sanitize token for logging (show only first and last 4 characters)
   */
  static sanitizeTokenForLogging(token: string): string {
    if (!token || token.length < 8) {
      return "***";
    }
    return `${token.slice(0, 4)}...${token.slice(-4)}`;
  }
}
