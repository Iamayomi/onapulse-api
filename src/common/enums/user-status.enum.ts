export enum UserStatus {
  PENDING_VERIFICATION = "pending_verification",
  ACTIVE = "active",
  SUSPENDED = "suspended",
  DELETED = "deleted",
  INVITED = "invited",
  REVOKED = "revoked"
}

export const isUserActive = (status: UserStatus): boolean => {
  return status === UserStatus.ACTIVE;
};

export const canUserLogin = (status: UserStatus): boolean => {
  return status === UserStatus.ACTIVE;
};

export const isAccountVerified = (user: {
  status: UserStatus;
  email_verified?: boolean;
}): boolean => {
  return user.email_verified === true;
};

/**
 * Domain of the synthesised address a provider gives an account that was created
 * without one. Undeliverable by construction, so it can never be verified.
 */
const PLACEHOLDER_EMAIL_DOMAINS = [
  ".auth.onapulse.app", // Legacy provider addresses remain recognized.
];

export const isPlaceholderEmail = (email?: string | null): boolean => {
  return (
    !!email &&
    PLACEHOLDER_EMAIL_DOMAINS.some(domain => email.toLowerCase().endsWith(domain))
  );
};
