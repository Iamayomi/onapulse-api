import { Inject, Injectable } from "@nestjs/common";
import {
  v2 as Cloudinary,
  UploadApiErrorResponse,
  UploadApiResponse,
} from "cloudinary";
import { StructuredLogger, UploadedFileData } from "@/common";
import { CLOUDINARY_SERVICE } from "@/config";
import { ICloudinaryService } from "./interface/cloudinary.interface";

/**
 * Cloudinary Service
 * Handles image upload and deletion using Cloudinary
 */
@Injectable()
export class CloudinaryService implements ICloudinaryService {
  private readonly logger = new StructuredLogger(CloudinaryService.name);

  constructor(
    @Inject(CLOUDINARY_SERVICE) private readonly cloudinary: typeof Cloudinary,
  ) {}

  async uploadImage(file: UploadedFileData, folder: string) {
    this.logger.info("Uploading image to Cloudinary", { file, folder });

    return new Promise<UploadApiResponse>((resolve, reject) => {
      this.cloudinary.uploader
        .upload_stream(
          {
            folder,
            resource_type: "image",
            transformation: [
              { width: 512, height: 512, crop: "limit" },
              { quality: "auto", fetch_format: "auto" },
            ],
          },
          (
            error: UploadApiErrorResponse | undefined,
            result: UploadApiResponse | undefined,
          ) => {
            if (error) {
              const err = new Error(
                error.message || "Cloudinary upload failed",
              );
              this.logger.error("Cloudinary upload failed", error);
              return reject(err);
            }
            if (!result) {
              const err = new Error("Cloudinary upload returned no result");
              this.logger.error("Cloudinary upload failed", err);
              return reject(err);
            }
            resolve(result);
            this.logger.info("Cloudinary upload successful", { result });
          },
        )
        .end(file.buffer);
    });
  }

  async uploadFile(file: UploadedFileData, folder: string) {
    this.logger.info("Uploading file to Cloudinary", { file, folder });

    return new Promise<UploadApiResponse>((resolve, reject) => {
      this.cloudinary.uploader
        .upload_stream(
          {
            folder,
            resource_type: "raw",
          },
          (
            error: UploadApiErrorResponse | undefined,
            result: UploadApiResponse | undefined,
          ) => {
            if (error) {
              const err = new Error(
                error.message || "Cloudinary upload failed",
              );
              this.logger.error("Cloudinary upload failed", error);
              return reject(err);
            }
            if (!result) {
              const err = new Error("Cloudinary upload returned no result");
              this.logger.error("Cloudinary upload failed", err);
              return reject(err);
            }
            resolve(result);
            this.logger.info("Cloudinary upload successful", { result });
          },
        )
        .end(file.buffer);
    });
  }

  async deleteImage(public_id: string) {
    this.logger.info("Deleting image from Cloudinary", { public_id });
    return this.cloudinary.uploader.destroy(public_id);
  }
}
