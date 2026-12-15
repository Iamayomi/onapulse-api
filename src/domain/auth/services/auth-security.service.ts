import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { RecordAuditEventService } from "@/domain/audit/record-audit-event.service";
import { ResendService } from "@/infrastructure/resend/resend.service";
import { SessionService } from "@/infrastructure/auth/session/session.service";

export interface LoginSecurityContext {
  userId: string;
  email: string;
  ipAddress: string;
  deviceInfo: string;
  deviceId?: string;
  deviceName?: string;
  /** e.g. "password" | "google" | "github" | "email_verification" */
  method: string;
}

export interface LoginSecurityResult {
  isNewDevice: boolean;
  isNewIp: boolean;
}

/**
 * AuthSecurityService
 * Evaluates login risk signals (new device / new network) and reacts:
 * - records an audit event
 * - sends a security alert email when a new device or new IP is seen
 *
 * This is signal/visibility only (no blocking) to avoid false positives.
 */
@Injectable()
export class AuthSecurityService {
  private readonly logger = new StructuredLogger(AuthSecurityService.name);

  constructor(
    private readonly sessionService: SessionService,
    private readonly audit: RecordAuditEventService,
    private readonly resendService: ResendService,
  ) {}

  async evaluateLogin(ctx: LoginSecurityContext): Promise<LoginSecurityResult> {
    const ipAddress = ctx.ipAddress || "unknown";
    const deviceInfo = ctx.deviceInfo || "unknown";

    const [isNewDevice, isNewIp] = await Promise.all([
      this.isNewDevice(ctx.userId, deviceInfo, ctx.deviceId),
      this.sessionService.isKnownIp(ctx.userId, ipAddress).then((known) => !known),
    ]);

    await this.audit.record({
      actor_user_id: ctx.userId,
      action: "auth.login.success",
      resource_type: "user",
      resource_id: ctx.userId,
      metadata: {
        method: ctx.method,
        ip_address: ipAddress,
        device_id: ctx.deviceId,
        device_name: ctx.deviceName,
        device_info: deviceInfo,
        is_new_device: isNewDevice,
        is_new_ip: isNewIp,
      },
    });

    if (isNewDevice || isNewIp) {
      await this.audit.record({
        actor_user_id: ctx.userId,
        action: isNewDevice ? "auth.login.new_device" : "auth.login.new_location",
        resource_type: "user",
        resource_id: ctx.userId,
        metadata: {
          method: ctx.method,
          ip_address: ipAddress,
          device_id: ctx.deviceId,
          device_name: ctx.deviceName,
          device_info: deviceInfo,
          is_new_device: isNewDevice,
          is_new_ip: isNewIp,
        },
      });

      void this.sendNewLoginAlert(ctx, { isNewDevice, isNewIp });
    }

    this.logger.info("Login security evaluated", {
      userId: ctx.userId,
      method: ctx.method,
      isNewDevice,
      isNewIp,
    });

    return { isNewDevice, isNewIp };
  }

  private async isNewDevice(
    userId: string,
    deviceInfo: string,
    deviceId?: string,
  ): Promise<boolean> {
    // No known sessions at all means first login on this account - not an alert.
    const sessions = await this.sessionService.getUserSessions(userId);
    if (sessions.length === 0) return false;
    const known = await this.sessionService.isKnownDevice(
      userId,
      deviceInfo,
      deviceId,
    );
    return !known;
  }

  private async sendNewLoginAlert(
    ctx: LoginSecurityContext,
    result: LoginSecurityResult,
  ): Promise<void> {
    const reasons: string[] = [];
    if (result.isNewDevice) reasons.push("a new device");
    if (result.isNewIp) reasons.push("a new network/location (IP)");
    const reason = reasons.join(" and ");

    const deviceLabel =
      ctx.deviceName || ctx.deviceInfo || "Unknown device";

    try {
      await this.resendService.sendEmail({
        to: ctx.email,
        subject: "New sign-in to your Onapulse account",
        html: this.renderAlertEmail({
          name: ctx.email,
          reason,
          device: deviceLabel,
          ipAddress: ctx.ipAddress || "unknown",
          method: ctx.method,
          when: new Date().toUTCString(),
        }),
      });
    } catch (error) {
      this.logger.warn("Failed to send new-login security alert", error as Error);
    }
  }

  private renderAlertEmail(params: {
    name: string;
    reason: string;
    device: string;
    ipAddress: string;
    method: string;
    when: string;
  }): string {
    const { name, reason, device, ipAddress, method, when } = params;
    const esc = (v: string) =>
      v
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f6f7fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px;">
          <tr><td>
            <h1 style="margin:0 0 16px;font-size:20px;line-height:28px;color:#111827;">New sign-in detected</h1>
            <p style="margin:0 0 16px;font-size:14px;line-height:22px;">Hi ${esc(name)},</p>
            <p style="margin:0 0 16px;font-size:14px;line-height:22px;">We noticed a sign-in to your Onapulse account from ${esc(reason)}.</p>
            <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;font-size:14px;line-height:22px;">
              <tr><td style="padding:4px 12px 4px 0;color:#6b7280;">When</td><td style="padding:4px 0;">${esc(when)}</td></tr>
              <tr><td style="padding:4px 12px 4px 0;color:#6b7280;">Method</td><td style="padding:4px 0;">${esc(method)}</td></tr>
              <tr><td style="padding:4px 12px 4px 0;color:#6b7280;">Device</td><td style="padding:4px 0;">${esc(device)}</td></tr>
              <tr><td style="padding:4px 12px 4px 0;color:#6b7280;">IP address</td><td style="padding:4px 0;">${esc(ipAddress)}</td></tr>
            </table>
            <p style="margin:0;font-size:12px;line-height:18px;color:#6b7280;">If this was you, no action is needed. If you don't recognize this activity, reset your password and sign out of other sessions.</p>
          </td></tr>
        </table>
        <p style="margin:16px 0 0;font-size:12px;line-height:18px;color:#9ca3af;">&copy; ${new Date().getFullYear()} Onapulse</p>
      </td></tr>
    </table>
  </body>
</html>`;
  }
}
