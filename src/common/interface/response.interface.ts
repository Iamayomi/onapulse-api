/**
 * Common Response Interfaces
 * Shared interfaces for standardized API responses
 */

/**
 * API Response Interface
 */
export interface IApiResponse<T = unknown> {
  success: boolean;
  /**
   * Present on every response the server actually emits (both `success` and
   * `error`), but was missing from this interface, so nothing that typed a
   * response through the contract could read it -- least of all the clients,
   * which are required to branch on the status code rather than the message.
   */
  statusCode?: number;
  message?: string;
  data?: T;
  error?: IErrorDetails;
  meta?: IResponseMetadata;
}

/**
 * Error Details Interface
 */
export interface IErrorDetails {
  code: string;
  message: string;
  details?: Record<string, unknown>;
  timestamp?: string;
  correlation_id?: string;
  service?: string;
  stack?: string;
}

/**
 * Error Details Interface (Class-based for DTOs)
 */
export interface ErrorDetails {
  code: string;
  message: string;
  details?: Record<string, unknown>;
  timestamp?: string;
  correlation_id?: string;
  service?: string;
}

/**
 * Response Metadata Interface
 */
export interface IResponseMetadata {
  timestamp?: string;
  correlation_id?: string;
  request_id?: string;
  version?: string;
  service?: string;
  processing_time?: number;
  pagination?: IPaginationMetadata;
}

/**
 * Response Metadata Interface (Class-based for DTOs)
 */
export interface ResponseMetadata {
  timestamp?: string;
  correlation_id?: string;
  request_id?: string;
  version?: string;
  service?: string;
  processing_time?: number;
  pagination?: PaginationMetadata;
}

/**
 * Pagination Metadata Interface
 */
export interface IPaginationMetadata {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrevious: boolean;
}

/**
 * Pagination Metadata Interface (Class-based for DTOs)
 */
export interface PaginationMetadata {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrevious: boolean;
}

/**
 * Pagination Links Interface (HATEOAS)
 */
export interface IPaginationLinks {
  first?: string;
  prev?: string;
  self: string;
  next?: string;
  last?: string;
}

/**
 * Success Response Interface
 */
export interface ISuccessResponse<T = unknown> extends IApiResponse<T> {
  success: true;
  data?: T;
  error?: never;
}

/**
 * Error Response Interface
 */
export interface IErrorResponse extends IApiResponse {
  success: false;
  /** An error response always carries the status it was returned with. */
  statusCode: number;
  data?: never;
  error: IErrorDetails;
}

/**
 * Paginated Response Interface
 */
export interface IPaginatedResponse<T = unknown> extends ISuccessResponse<T[]> {
  data: T[];
  meta: IResponseMetadata & { pagination: IPaginationMetadata };
  links?: IPaginationLinks;
}
