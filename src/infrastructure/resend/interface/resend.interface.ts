export interface SendEmailOptions {
  to: string | string[];
  subject?: string;
  template?: string;
  templateData?: Record<string, unknown>;
  html?: string;
  text?: string;
  headers?: Record<string, string>;
}

export interface SendEmailResponse {
  id: string;
  success: boolean;
  error?: string;
}
