import { hash, compare, genSalt } from "bcryptjs";
import { Injectable } from "@nestjs/common";
import { randomInt } from "crypto";
import { StructuredLogger } from "../logging/structured-logger";

/**
 * Password Security Configuration following Google standards
 */
export interface PasswordConfig {
  saltRounds: number;
  algorithm: "bcrypt";
  minLength: number;
  maxLength: number;
  requireUppercase: boolean;
  requireLowercase: boolean;
  requireNumbers: boolean;
  requireSpecialChars: boolean;
}

/**
 * Default password configuration
 * - Prioritizes length over character complexity
 * - Minimum 8 characters with a strong maximum length cap
 * - Optional character requirements for flexibility
 */
export const DEFAULT_PASSWORD_CONFIG: PasswordConfig = {
  saltRounds: 12, // Google recommends 12+ for bcrypt
  algorithm: "bcrypt",
  minLength: 8,
  maxLength: 128,
  requireUppercase: false, // Google prioritizes length over character types
  requireLowercase: false,
  requireNumbers: false,
  requireSpecialChars: false,
};

/**
 * Password hashing result with metadata
 */
export interface PasswordHashResult {
  hash: string;
  algorithm: string;
  saltRounds: number;
  timestamp: Date;
}

/**
 * Password comparison result with security metadata
 */
export interface PasswordCompareResult {
  isValid: boolean;
  timingMs: number;
  algorithm: string;
  needsRehash: boolean;
}

/**
 * Google Standard Password Utils
 * Secure password hashing and verification following Google's security guidelines
 */
@Injectable()
export class PasswordUtils {
  private readonly logger = new StructuredLogger(PasswordUtils.name);
  private readonly config: PasswordConfig;

  constructor() {
    this.config = { ...DEFAULT_PASSWORD_CONFIG };
  }

  /**
   * Hash a password using bcrypt with Google-recommended settings
   */
  async hashPassword(plainPassword: string): Promise<PasswordHashResult> {
    const startTime = Date.now();

    try {
      this.validatePasswordStrength(plainPassword);
      const salt = await genSalt(this.config.saltRounds);
      const hashedPassword = await hash(plainPassword, salt);

      const result: PasswordHashResult = {
        hash: hashedPassword,
        algorithm: this.config.algorithm,
        saltRounds: this.config.saltRounds,
        timestamp: new Date(),
      };

      // Log security event (without sensitive data)
      this.logger.info("Password hashed successfully", {
        algorithm: this.config.algorithm,
        salt_rounds: this.config.saltRounds,
        duration_ms: Date.now() - startTime,
      });

      return result;
    } catch (error) {
      this.logger.error("Password hashing failed", error, {
        algorithm: this.config.algorithm,
        salt_rounds: this.config.saltRounds,
        duration_ms: Date.now() - startTime,
      });
      throw error;
    }
  }

  /**
   * Compare a plain password with a hashed password
   * Uses constant-time comparison to prevent timing attacks
   */
  async comparePassword(
    plainPassword: string,
    hashedPassword: string,
  ): Promise<PasswordCompareResult> {
    const startTime = Date.now();

    try {
      // Perform constant-time comparison
      const isValid = await compare(plainPassword, hashedPassword);
      const timingMs = Date.now() - startTime;

      // Check if password needs rehashing (if salt rounds have changed)
      const needsRehash = this.shouldRehash(hashedPassword);

      const result: PasswordCompareResult = {
        isValid,
        timingMs,
        algorithm: this.config.algorithm,
        needsRehash,
      };

      // Log authentication attempt
      this.logger.info("Password comparison performed", {
        is_valid: isValid,
        timing_ms: timingMs,
        needs_rehash: needsRehash,
        algorithm: this.config.algorithm,
      });

      return result;
    } catch (error) {
      const timingMs = Date.now() - startTime;

      this.logger.error("Password comparison failed", error, {
        timing_ms: timingMs,
        algorithm: this.config.algorithm,
      });

      // Return false for security (fail closed)
      return {
        isValid: false,
        timingMs,
        algorithm: this.config.algorithm,
        needsRehash: false,
      };
    }
  }

  /**
   * Generate a secure random password meeting Google standards
   */
  generateSecurePassword(length: number = 16): string {
    const uppercase = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const lowercase = "abcdefghijklmnopqrstuvwxyz";
    const numbers = "0123456789";
    const specialChars = "!@#$%^&*()_+-=[]{}|;:,.<>?";

    const allChars = uppercase + lowercase + numbers + specialChars;

    let password = "";

    // Ensure at least one character from each required category
    if (this.config.requireUppercase) password += this.getRandomChar(uppercase);
    if (this.config.requireLowercase) password += this.getRandomChar(lowercase);
    if (this.config.requireNumbers) password += this.getRandomChar(numbers);
    if (this.config.requireSpecialChars)
      password += this.getRandomChar(specialChars);

    // Fill the rest randomly
    for (let i = password.length; i < length; i++) {
      password += this.getRandomChar(allChars);
    }

    // Shuffle the password to avoid predictable patterns
    return this.shuffleString(password);
  }

  /**
   * Validate password strength against Google standards
   */
  private validatePasswordStrength(password: string): void {
    if (password.length < this.config.minLength) {
      throw new Error(
        `Password must be at least ${this.config.minLength} characters long`,
      );
    }

    if (password.length > this.config.maxLength) {
      throw new Error(
        `Password must not exceed ${this.config.maxLength} characters`,
      );
    }

    if (this.config.requireUppercase && !/[A-Z]/.test(password)) {
      throw new Error("Password must contain at least one uppercase letter");
    }

    if (this.config.requireLowercase && !/[a-z]/.test(password)) {
      throw new Error("Password must contain at least one lowercase letter");
    }

    if (this.config.requireNumbers && !/\d/.test(password)) {
      throw new Error("Password must contain at least one number");
    }

    if (
      this.config.requireSpecialChars &&
      !/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)
    ) {
      throw new Error("Password must contain at least one special character");
    }

    // Check for common weak patterns
    if (this.hasWeakPatterns(password)) {
      throw new Error("Password contains common weak patterns");
    }
  }

  /**
   * Check if password contains weak patterns
   */
  private hasWeakPatterns(password: string): boolean {
    const weakPatterns = [
      /^(.)\1+$/, // All same character
      /^(012|123|234|345|456|567|678|789|890|abc|bcd|cde|def|efg|fgh|ghi|hij|ijk|jkl|klm|lmn|mno|nop|opq|pqr|qrs|rst|stu|tuv|uvw|vwx|wxy|xyz)/i,
      /^(password|123456|qwerty|admin|root|user|login)/i,
    ];

    return weakPatterns.some(pattern => pattern.test(password));
  }

  /**
   * Check if a hashed password needs rehashing (e.g., salt rounds changed)
   */
  private shouldRehash(hashedPassword: string): boolean {
    try {
      // Extract cost factor from bcrypt hash
      const costFactor = parseInt(hashedPassword.split("$")[2], 10);
      return costFactor < this.config.saltRounds;
    } catch {
      return false;
    }
  }

  /**
   * Get a random character from a string
   */
  private getRandomChar(chars: string): string {
    return chars.charAt(randomInt(0, chars.length));
  }

  /**
   * Shuffle a string using Fisher-Yates algorithm with crypto random
   */
  private shuffleString(str: string): string {
    const arr = str.split("");
    for (let i = arr.length - 1; i > 0; i--) {
      const j = randomInt(0, i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr.join("");
  }

  /**
   * Convenience method for hashing password - returns only the hash string
   */
  async hash(plainPassword: string): Promise<string> {
    const result = await this.hashPassword(plainPassword);
    return result.hash;
  }

  /**
   * Convenience method for comparing password - returns only boolean result
   */
  async compare(
    plainPassword: string,
    hashedPassword: string,
  ): Promise<boolean> {
    const result = await this.comparePassword(plainPassword, hashedPassword);
    return result.isValid;
  }

  /**
   * Check if password meets strength requirements
   */
  isStrong(password: string): boolean {
    try {
      this.validatePasswordStrength(password);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Get current password configuration
   */
  getConfig(): PasswordConfig {
    return { ...this.config };
  }
}
