/**
 * JWT Token Payload Interface - Google Cloud Standard Claims
 * Following RFC 7519 and Google Cloud IAM patterns
 */
export interface JwtPayload {
  sub: string; // Subject (User ID) - RFC 7519
  email?: string; // User email
  roles?: string[]; // User roles array
  scope?: string[]; // Token scopes/permissions
  iss?: string; // Issuer - RFC 7519
  exp?: number; // Expiration - RFC 7519
  iat?: number; // Issued at - RFC 7519
  token_type?: string; // Token type (access/refresh)
  jti?: string; // Token ID for blacklist
  [key: string]: unknown; // Allow additional claims
}
