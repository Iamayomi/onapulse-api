import { UserStatus, UserRole } from "@/common";

/**
 * Pagination envelope shared by list use cases.
 */
export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrevious: boolean;
}

/**
 * Persistence-backed user fields. Mirrors `user.entity.ts`.
 */
export interface UserProps {
  id?: string;
  email: string;
  password_hash?: string | null;
  roles: UserRole[];
  email_verified: boolean;
  phone_verified: boolean;
  status: UserStatus;
  temp_password: boolean;
  last_login_at?: Date | null;
  avatar_url?: string | null;
  created_at: Date;
  updated_at: Date;
}

/**
 * Fields an authorized caller may change on a user.
 */
export type UpdateUserData = Partial<
  Pick<
    UserProps,
    | "email"
    | "password_hash"
    | "roles"
    | "email_verified"
    | "phone_verified"
    | "status"
    | "temp_password"
    | "last_login_at"
    | "avatar_url"
  >
>;

/**
 * Public user representation returned by the API.
 */
export interface UserData {
  id: string;
  email: string;
  roles: UserRole[];
  emailVerified: boolean;
  phoneVerified: boolean;
  status: UserStatus;
  tempPassword: boolean;
  lastLoginAt?: Date | null;
  avatarUrl?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Row shape returned by the paginated admin user list.
 */
export interface UserListItem {
  id: string;
  email: string;
  status: string;
  roles: string[];
  email_verified: boolean;
  deleted_at?: Date | null;
  created_at: Date;
}

// ============================================
// USE CASE RESPONSE DATA
// ============================================

export interface GetUserData {
  user: UserData;
}

export interface GetCurrentUserData {
  user: UserData;
}

export interface GetUserByEmailData {
  user: UserData;
}

export interface GetAllUsersData {
  users: UserListItem[];
  pagination: PaginationMeta;
}

export interface SuspendUserData {
  user: UserData;
}

export interface ActivateUserData {
  user: UserData;
}

export interface UploadAvatarData {
  jobId: string;
  message: string;
}
