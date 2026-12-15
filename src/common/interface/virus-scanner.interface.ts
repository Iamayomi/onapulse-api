import { UploadedFileData } from "./upload.interface";

export interface VirusScanResult {
  clean: boolean;
  virus?: string;
  error?: string;
}

export interface IVirusScanner {
  scanBuffer(buffer: Buffer, fileName?: string): Promise<VirusScanResult>;
  scanFile(file: UploadedFileData): Promise<VirusScanResult>;
  isHealthy(): Promise<boolean>;
}
