import { Entity, Column, Unique, Index, ManyToOne, JoinColumn } from "typeorm";
import { OtpStatus, OtpType, Collections } from "@/common";
import { BaseEntity } from "../base";
import { User } from "../user/user.entity";

@Entity(Collections.OTP_CODES)
@Unique(["reference"])
@Index(["user_id"])
@Index(["email"])
@Index(["type"])
@Index(["status"])
@Index(["expires_at"])
@Index("idx_otp_codes_expires_at_id", ["expires_at", "id"])
@Index(["created_at"])
@Index(["user_id", "type", "status"])
export class OtpCode extends BaseEntity {
  @Column({
    type: "varchar",
    unique: true,
    length: 64,
  })
  reference: string;

  @Column({
    type: "varchar",
    length: 100,
  })
  code: string;

  @Column({
    type: "uuid",
  })
  user_id: string;

  @ManyToOne(() => User, { onDelete: "CASCADE" })
  @JoinColumn({ name: "user_id" })
  user: User;

  @Column({
    type: "varchar",
    length: 255,
  })
  email: string;

  @Column({
    type: "enum",
    enum: OtpType,
    default: OtpType.EMAIL_VERIFICATION,
  })
  type: OtpType;

  @Column({
    type: "enum",
    enum: OtpStatus,
    default: OtpStatus.PENDING,
  })
  status: OtpStatus;

  @Column({
    type: "int",
    default: 0,
  })
  attempts: number;

  @Column({
    type: "int",
    default: 3,
  })
  max_attempts: number;

  @Column({
    type: "timestamptz",
  })
  expires_at: Date;

  @Column({
    type: "timestamptz",
    nullable: true,
  })
  verified_at?: Date;
}
