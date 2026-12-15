import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Resend } from "resend";
import { EnvironmentConfig } from "@/config";
import { StructuredLogger } from "@/common";
import {
  SendEmailOptions,
  SendEmailResponse,
} from "./interface/resend.interface";

export {
  SendEmailOptions,
  SendEmailResponse,
} from "./interface/resend.interface";

@Injectable()
export class ResendService {
  private readonly logger = new StructuredLogger(ResendService.name);
  private readonly resend: Resend;
  private readonly fromAddress: string;
  private readonly apiKey: string;

  constructor(private readonly configService: ConfigService<EnvironmentConfig>) {
    const resendConfig = this.configService.get("resend", { infer: true });

    this.apiKey = resendConfig?.api_key ?? "";
    this.resend = new Resend(this.apiKey);

    const fromEmail = resendConfig?.from_email || "noreply@onapulse.app";
    const fromName = resendConfig?.from_name || "Onapulse";
    this.fromAddress = `${fromName} <${fromEmail}>`;

    this.logger.info("Resend service initialized", {
      fromAddress: this.fromAddress,
      configured: this.isConfigured(),
    });
  }

  isConfigured(): boolean {
    return this.apiKey.length > 0;
  }

  async sendEmail(options: SendEmailOptions): Promise<SendEmailResponse> {
    const recipients = (Array.isArray(options.to) ? options.to : [options.to])
      .map((value) => value?.trim())
      .filter((value): value is string => Boolean(value));

    if (recipients.length === 0) {
      return { id: "", success: false, error: "No recipients provided" };
    }

    if (!this.isConfigured()) {
      this.logger.warn("Resend is not configured; skipping email send", {
        to: recipients,
        template: options.template,
      });
      return { id: "", success: false, error: "RESEND_API_KEY is not configured" };
    }

    try {
      const subject = options.subject ?? this.resolveSubject(options);
      const html = options.html ?? this.renderHtml(options);

      if (!html && !options.text) {
        return {
          id: "",
          success: false,
          error: "Email content could not be resolved (provide html/text or a known template)",
        };
      }

      const base = {
        from: this.fromAddress,
        to: recipients,
        subject,
        ...(options.headers ? { headers: options.headers } : {}),
      };

      const payload = html
        ? { ...base, html, ...(options.text ? { text: options.text } : {}) }
        : options.text
          ? { ...base, text: options.text }
          : null;

      if (!payload) {
        return {
          id: "",
          success: false,
          error: "Email content could not be resolved (provide html/text or a known template)",
        };
      }

      const { data, error } = await this.resend.emails.send(payload);

      if (error) {
        this.logger.error("Resend API error", this.normalizeError(error), {
          to: recipients,
          template: options.template,
          subject,
        });
        return { id: "", success: false, error: error.message };
      }

      this.logger.info("Email sent", {
        id: data?.id,
        to: recipients,
        template: options.template,
        subject,
      });

      return { id: data?.id ?? "", success: true };
    } catch (error) {
      const normalized = this.normalizeError(error);
      this.logger.error("Failed to send email", normalized, {
        to: recipients,
        template: options.template,
      });
      return { id: "", success: false, error: normalized.message };
    }
  }

  private resolveSubject(options: SendEmailOptions): string {
    const appName = this.fromName();
    switch (options.template) {
      case "email-verification":
        return `Verify your ${appName} email`;
      case "password-reset":
        return `Reset your ${appName} password`;
      case "team-invitation":
        return `You've been invited to ${appName}`;
      default:
        return appName;
    }
  }

  private renderHtml(options: SendEmailOptions): string | undefined {
    if (!options.template) return undefined;

    const data = options.templateData ?? {};
    const name = typeof data.name === "string" && data.name ? data.name : "there";
    const code = typeof data.code === "string" ? data.code : undefined;
    const appName = this.fromName();

    if (code) {
      const action =
        options.template === "password-reset"
          ? "reset your password"
          : options.template === "team-invitation"
            ? "accept your invitation"
            : "verify your email address";
      return this.renderOtpEmail({ appName, name, code, action });
    }

    // Fallback for unknown templates with no code: simple message.
    return this.renderMessageEmail({
      appName,
      name,
      title: this.resolveSubject(options),
      body: "You have a new notification.",
    });
  }

  private renderOtpEmail(params: {
    appName: string;
    name: string;
    code: string;
    action: string;
  }): string {
    const { appName, name, code, action } = params;
    return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f6f7fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px;">
          <tr><td>
            <h1 style="margin:0 0 16px;font-size:20px;line-height:28px;color:#111827;">${this.escapeHtml(appName)}</h1>
            <p style="margin:0 0 16px;font-size:14px;line-height:22px;">Hi ${this.escapeHtml(name)},</p>
            <p style="margin:0 0 20px;font-size:14px;line-height:22px;">Use the code below to ${this.escapeHtml(action)}. This code expires in 10 minutes.</p>
            <div style="margin:0 0 24px;padding:16px 20px;background:#f3f4f6;border-radius:8px;text-align:center;">
              <span style="font-size:28px;line-height:36px;font-weight:700;letter-spacing:6px;color:#111827;">${this.escapeHtml(code)}</span>
            </div>
            <p style="margin:0;font-size:12px;line-height:18px;color:#6b7280;">If you didn't request this, you can safely ignore this email.</p>
          </td></tr>
        </table>
        <p style="margin:16px 0 0;font-size:12px;line-height:18px;color:#9ca3af;">&copy; ${new Date().getFullYear()} ${this.escapeHtml(appName)}</p>
      </td></tr>
    </table>
  </body>
</html>`;
  }

  private renderMessageEmail(params: {
    appName: string;
    name: string;
    title: string;
    body: string;
  }): string {
    const { appName, name, title, body } = params;
    return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f6f7fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px;">
          <tr><td>
            <h1 style="margin:0 0 16px;font-size:20px;line-height:28px;color:#111827;">${this.escapeHtml(title)}</h1>
            <p style="margin:0 0 16px;font-size:14px;line-height:22px;">Hi ${this.escapeHtml(name)},</p>
            <p style="margin:0;font-size:14px;line-height:22px;">${this.escapeHtml(body)}</p>
          </td></tr>
        </table>
        <p style="margin:16px 0 0;font-size:12px;line-height:18px;color:#9ca3af;">&copy; ${new Date().getFullYear()} ${this.escapeHtml(appName)}</p>
      </td></tr>
    </table>
  </body>
</html>`;
  }

  private fromName(): string {
    const match = this.fromAddress.match(/^(.*)\s*<[^>]+>\s*$/);
    const name = match?.[1]?.trim();
    return name || "Onapulse";
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  private normalizeError(error: unknown): Error {
    if (error instanceof Error) return error;
    if (typeof error === "string") return new Error(error);
    try {
      return new Error(JSON.stringify(error) ?? "Unknown error");
    } catch {
      return new Error("Unknown error");
    }
  }
}
