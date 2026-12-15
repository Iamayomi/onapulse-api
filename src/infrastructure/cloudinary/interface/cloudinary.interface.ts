import { UploadedFileData } from "@/common";
import { UploadApiErrorResponse, UploadApiResponse } from "cloudinary";

/**
 * Contract for the Cloudinary provider.
 * All Cloudinary upload/deletion concerns live behind this interface so
 * use cases stay provider-agnostic.
 */
export interface ICloudinaryService {
  uploadImage(
    file: UploadedFileData,
    folder: string,
  ): Promise<UploadApiResponse>;
  uploadFile(
    file: UploadedFileData,
    folder: string,
  ): Promise<UploadApiResponse>;
  deleteImage(public_id: string): Promise<unknown>;
}

export type CloudinaryUploadError = UploadApiErrorResponse;
