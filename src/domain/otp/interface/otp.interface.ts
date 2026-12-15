import { OtpType, OtpStatus } from "@/common";

export interface StoreOtpInput {
  userId: string;
  email: string;
  type: OtpType;
}

export interface VerifyOtpInput {
  email: string;
  code: string;
}

export interface VerifyOtpReferenceInput {
  reference: string;
  code: string;
}

export interface SendOtpToEmailInput {
  userId: string;
  email: string;
  type: OtpType;
}

export interface OtpProps {
  id?: string;
  reference: string;
  code: string;
  user_id: string;
  email: string;
  type: OtpType;
  status: OtpStatus;
  attempts: number;
  max_attempts: number;
  expires_at: Date;
  verified_at?: Date;
  created_at: Date;
  updated_at: Date;
}

export interface OtpData {
  id: string;
  reference: string;
  userId: string;
  email: string;
  type: OtpType;
  status: OtpStatus;
  attempts: number;
  maxAttempts: number;
  expiresAt: Date;
  verifiedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoreOtpData {
  id: string;
  reference: string;
  code: string;
  expiresAt: Date;
}

export interface VerifyOtpData {
  verified: boolean;
  userId: string;
  type: string;
}

export interface VerifyOtpReferenceData {
  verified: boolean;
  userId: string;
  type: string;
}

export interface SendOtpToEmailData {
  reference: string;
  expiresAt: Date;
}
