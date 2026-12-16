import { Injectable, Logger, Scope } from "@nestjs/common";
import { redact } from "./redact";

/**
 * Log levels following Google's Cloud Logging severity levels
 */
export enum LogLevel {
  DEFAULT = "DEFAULT",
  DEBUG = "DEBUG",
  INFO = "INFO",
  NOTICE = "NOTICE",
  WARNING = "WARNING",
  ERROR = "ERROR",
  CRITICAL = "CRITICAL",
  ALERT = "ALERT",
  EMERGENCY = "EMERGENCY",
}

/**
 * Structured log entry following Google's Cloud Logging format
 */
export interface StructuredLogEntry {
  timestamp: string;
  severity: LogLevel;
  message: string;
  correlation_id?: string;
  trace?: string;
  span_id?: string;
  service: string;
  version: string;
  operation?: string;
  user_id?: string;
  session_id?: string;
  request_id?: string;
  source_location?: {
    file: string;
    line: number;
    function: string;
  };
  labels?: Record<string, string>;
  json_payload?: Record<string, any>;
  error?: {
    type: string;
    message: string;
    stack?: string;
  };
  http_request?: {
    method: string;
    url: string;
    status: number;
    user_agent?: string;
    remote_ip?: string;
    latency?: string;
  };
}

/**
 * Context for structured logging
 */
export interface LogContext {
  correlation_id?: string;
  trace?: string;
  span_id?: string;
  operation?: string;
  user_id?: string;
  session_id?: string;
  request_id?: string;
  labels?: Record<string, string>;
}

/**
 * Google Standard Structured Logger
 * Provides structured logging following Google's Cloud Logging format
 */
@Injectable({ scope: Scope.TRANSIENT })
export class StructuredLogger {
  private readonly logger = new Logger();
  private context: LogContext = {};
  private readonly service: string = "onapulse-api";
  private readonly version: string = "1.0.0";

  constructor(private readonly contextName?: string) {}

  /**
   * Set logging context for all subsequent log entries
   */
  setContext(context: Partial<LogContext>): void {
    this.context = { ...this.context, ...context };
  }

  /**
   * Clear logging context
   */
  clearContext(): void {
    this.context = {};
  }

  /**
   * Get current logging context
   */
  getContext(): LogContext {
    return { ...this.context };
  }

  /**
   * Create a structured log entry
   */
  private createLogEntry(
    severity: LogLevel,
    message: string,
    additionalData?: Record<string, any>,
    error?: Error,
  ): StructuredLogEntry {
    const safeContext = redact(this.context) as LogContext;
    const entry: StructuredLogEntry = {
      timestamp: new Date().toISOString(),
      severity,
      message,
      correlation_id: safeContext.correlation_id,
      trace: safeContext.trace,
      span_id: safeContext.span_id,
      service: this.service,
      version: this.version,
      operation: safeContext.operation,
      user_id: safeContext.user_id,
      session_id: safeContext.session_id,
      request_id: safeContext.request_id,
      labels: safeContext.labels as Record<string, string> | undefined,
    };

    // Add additional structured data (redacted to prevent secret/PII leaks)
    if (additionalData && Object.keys(additionalData).length > 0) {
      entry.json_payload = redact(additionalData) as Record<string, any>;
    }

    // Add error information (redacted/truncated)
    if (error) {
      const safeError = redact(error) as {
        name?: string;
        message?: string;
        stack?: string;
      };
      entry.error = {
        type: safeError.name || error.constructor.name,
        message: safeError.message || error.message,
        stack: safeError.stack,
      };
    }

    // Add source location if in development
    if (process.env.NODE_ENV === "development") {
      const stack = new Error().stack;
      if (stack) {
        const stackLines = stack.split("\n");
        const callerLine = stackLines[3]; // Skip createLogEntry, log method, and Error constructor
        if (callerLine) {
          const match = callerLine.match(/at (.+) \((.+):(\d+):(\d+)\)/);
          if (match) {
            entry.source_location = {
              file: match[2],
              line: parseInt(match[3], 10),
              function: match[1],
            };
          }
        }
      }
    }

    return entry;
  }

  /**
   * Log at DEBUG level
   */
  debug(message: string, data?: Record<string, any>): void {
    const entry = this.createLogEntry(LogLevel.DEBUG, message, data);
    this.logger.debug(JSON.stringify(entry), this.contextName);
  }

  /**
   * Log at INFO level
   */
  info(message: string, data?: Record<string, any>): void {
    const entry = this.createLogEntry(LogLevel.INFO, message, data);
    this.logger.log(JSON.stringify(entry), this.contextName);
  }

  /**
   * Log a use-case/operation entry point at INFO level.
   */
  entry(message: string, data?: Record<string, any>): void {
    this.info(message, data);
  }

  /**
   * Log at NOTICE level (important info)
   */
  notice(message: string, data?: Record<string, any>): void {
    const entry = this.createLogEntry(LogLevel.NOTICE, message, data);
    this.logger.log(JSON.stringify(entry), this.contextName);
  }

  /**
   * Log at WARNING level
   */
  warn(message: string, data?: Record<string, any>): void {
    const entry = this.createLogEntry(LogLevel.WARNING, message, data);
    this.logger.warn(JSON.stringify(entry), this.contextName);
  }

  /**
   * Log at ERROR level
   */
  error(message: string, error?: unknown, data?: Record<string, any>): void {
    let errorObj: Error | undefined;
    let extraData = data;

    if (error instanceof Error) {
      errorObj = error;
    } else if (typeof error === "string") {
      errorObj = new Error(error);
    } else if (error && typeof error === "object") {
      extraData = { ...data, ...error };
    }

    const entry = this.createLogEntry(
      LogLevel.ERROR,
      message,
      extraData,
      errorObj,
    );
    this.logger.error(JSON.stringify(entry), this.contextName);
  }

  /**
   * Log at CRITICAL level
   */
  critical(message: string, error?: Error, data?: Record<string, any>): void {
    const entry = this.createLogEntry(LogLevel.CRITICAL, message, data, error);
    this.logger.error(JSON.stringify(entry), this.contextName);
  }

  /**
   * Log business events (INFO level with structured data)
   */
  business(event: string, data: Record<string, any>): void {
    this.info(`Business Event: ${event}`, {
      event_type: "business",
      event_name: event,
      ...data,
    });
  }

  /**
   * Log security events (NOTICE level)
   */
  security(event: string, data: Record<string, any>): void {
    const entry = this.createLogEntry(
      LogLevel.NOTICE,
      `Security Event: ${event}`,
      {
        event_type: "security",
        event_name: event,
        ...data,
      },
    );
    this.logger.log(JSON.stringify(entry), this.contextName);
  }

  /**
   * Log performance metrics
   */
  performance(
    operation: string,
    durationMs: number,
    data?: Record<string, any>,
  ): void {
    this.info(`Performance Metric: ${operation}`, {
      event_type: "performance",
      operation,
      duration_ms: durationMs,
      ...data,
    });
  }

  /**
   * Log with HTTP request context
   */
  http(
    message: string,
    httpContext: {
      method: string;
      url: string;
      status: number;
      user_agent?: string;
      remote_ip?: string;
      latency?: string;
    },
    data?: Record<string, any>,
  ): void {
    const entry = this.createLogEntry(LogLevel.INFO, message, data);
    entry.http_request = redact(httpContext) as StructuredLogEntry["http_request"];
    this.logger.log(JSON.stringify(entry), this.contextName);
  }
}
