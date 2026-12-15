import { OtpType, OtpStatus } from "@/common";
import { OtpProps, OtpData } from "../interface/otp.interface";

export class Otp {
  private constructor(private readonly props: OtpProps) {}

  static create(
    props: Omit<
      OtpProps,
      | "id"
      | "created_at"
      | "updated_at"
      | "status"
      | "attempts"
      | "max_attempts"
    > & {
      status?: OtpStatus;
      attempts?: number;
      max_attempts?: number;
    },
  ): Otp {
    const now = new Date();
    return new Otp({
      ...props,
      status: props.status || OtpStatus.PENDING,
      attempts: props.attempts || 0,
      max_attempts: props.max_attempts || 3,
      created_at: now,
      updated_at: now,
    });
  }

  static fromPersistence(props: OtpProps): Otp {
    return new Otp({ ...props });
  }

  get id(): string | undefined {
    return this.props.id;
  }

  get reference(): string {
    return this.props.reference;
  }

  get code(): string {
    return this.props.code;
  }

  get userId(): string {
    return this.props.user_id;
  }

  get email(): string {
    return this.props.email;
  }

  get type(): OtpType {
    return this.props.type;
  }

  get status(): OtpStatus {
    return this.props.status;
  }

  get attempts(): number {
    return this.props.attempts;
  }

  get maxAttempts(): number {
    return this.props.max_attempts;
  }

  get expiresAt(): Date {
    return this.props.expires_at;
  }

  isExpired(): boolean {
    return new Date() > this.props.expires_at;
  }

  canAttempt(): boolean {
    return (
      this.props.status === OtpStatus.PENDING &&
      !this.isExpired() &&
      this.props.attempts < this.props.max_attempts
    );
  }

  incrementAttempts(): Otp {
    const newAttempts = this.props.attempts + 1;
    const newStatus =
      newAttempts >= this.props.max_attempts
        ? OtpStatus.FAILED
        : this.props.status;
    return new Otp({
      ...this.props,
      attempts: newAttempts,
      status: newStatus,
      updated_at: new Date(),
    });
  }

  markVerified(): Otp {
    return new Otp({
      ...this.props,
      status: OtpStatus.VERIFIED,
      verified_at: new Date(),
      updated_at: new Date(),
    });
  }

  snapshot(): OtpProps {
    return { ...this.props };
  }

  toJSON(): OtpData {
    return {
      id: this.props.id ?? "",
      reference: this.props.reference,
      userId: this.props.user_id,
      email: this.props.email,
      type: this.props.type,
      status: this.props.status,
      attempts: this.props.attempts,
      maxAttempts: this.props.max_attempts,
      expiresAt: this.props.expires_at,
      verifiedAt: this.props.verified_at,
      createdAt: this.props.created_at,
      updatedAt: this.props.updated_at,
    };
  }
}
