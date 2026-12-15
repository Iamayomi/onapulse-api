import type { NodeRequest } from '@nestjs/platform-node';

/**
 * User Context Interface for metadata
 */
export interface UserContext {
  userId: string;
  email?: string;
  roles?: string[];
  // JWT claims
  sub: string;
  iss?: string;
  aud?: string;
  exp?: number;
  iat?: number;
  jti?: string;
  [key: string]: any;
}

/** Node adapter request enriched with the authenticated user's context. */
export interface AuthenticatedRequest extends NodeRequest {
  user?: UserContext;
  bearerToken?: string;
}
