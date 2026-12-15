export enum OtpType {
  EMAIL_VERIFICATION = "email_verification",
  PASSWORD_RESET = "password_reset",
  LOGIN = "login",
  INVITATION = "invitation",
}

export enum OtpStatus {
  PENDING = "pending",
  VERIFIED = "verified",
  EXPIRED = "expired",
  FAILED = "failed",
}
