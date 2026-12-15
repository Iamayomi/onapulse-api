export enum UserRole {
  USER = "user",
  ADMIN = "admin",
}

/**
 * Roles a user can hold inside a single organization. The role is stored on the
 * membership row, not on the user, so the same person can be an owner of one
 * workspace and a viewer of another.
 */
export enum MembershipRole {
  OWNER = "owner",
  ADMIN = "admin",
  ANALYST = "analyst",
  VIEWER = "viewer",
}

/**
 * Platform-level operator roles. Kept separate from `UserRole` so customer
 * accounts cannot accidentally receive platform privileges.
 */
export enum Role {
  SUPER = "super",
  SUPPORT = "support",
}
