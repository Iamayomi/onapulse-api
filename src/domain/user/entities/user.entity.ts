import { UserStatus, UserRole } from "@/common";
import { UserProps, UserData } from "../interface/user.interface";

/**
 * User domain entity. Mirrors the persistence model in
 * `infrastructure/database/user/user.entity.ts`.
 */
export class User {
  private constructor(private readonly props: UserProps) {}

  static create(
    props: Omit<UserProps, "id" | "created_at" | "updated_at">,
  ): User {
    const now = new Date();
    return new User({
      ...props,
      status: props.status || UserStatus.PENDING_VERIFICATION,
      email_verified: props.email_verified ?? false,
      phone_verified: props.phone_verified ?? false,
      temp_password: props.temp_password ?? false,
      created_at: now,
      updated_at: now,
    });
  }

  static fromPersistence(props: UserProps): User {
    return new User({ ...props });
  }

  get id(): string {
    return this.props.id as string;
  }

  get email(): string {
    return this.props.email;
  }

  get roles(): UserRole[] {
    return this.props.roles;
  }

  get status(): UserStatus {
    return this.props.status;
  }

  get email_verified(): boolean {
    return this.props.email_verified;
  }

  get phone_verified(): boolean {
    return this.props.phone_verified;
  }

  get password_hash(): string | null {
    return this.props.password_hash ?? null;
  }

  get temp_password(): boolean {
    return this.props.temp_password ?? false;
  }

  get last_login_at(): Date | null | undefined {
    return this.props.last_login_at;
  }

  get avatar_url(): string | null | undefined {
    return this.props.avatar_url;
  }

  update(patch: Partial<UserProps>): User {
    return new User({
      ...this.props,
      ...patch,
      updated_at: new Date(),
    });
  }

  snapshot(): UserProps {
    return { ...this.props };
  }

  toJSON(): UserData {
    return {
      id: this.props.id as string,
      email: this.props.email,
      roles: this.props.roles,
      emailVerified: this.props.email_verified,
      phoneVerified: this.props.phone_verified,
      status: this.props.status,
      tempPassword: this.props.temp_password,
      lastLoginAt: this.props.last_login_at,
      avatarUrl: this.props.avatar_url,
      createdAt: this.props.created_at,
      updatedAt: this.props.updated_at,
    };
  }
}
