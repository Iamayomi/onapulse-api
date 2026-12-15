import { Injectable } from "@nestjs/common";

/**
 * SlugUtil
 * Turns human-readable names into URL-safe organization slugs.
 */
@Injectable()
export class SlugUtil {
  /**
   * Normalize a name into a lowercase, hyphen-separated slug.
   *
   * @example toSlug("Acme Payments, Inc.") // "acme-payments-inc"
   */
  toSlug(value: string): string {
    return value
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80);
  }

  /**
   * Return the first available slug, appending a numeric suffix when the base
   * slug is already taken (`acme`, `acme-2`, `acme-3`, ...).
   */
  async uniqueSlug(
    base: string,
    isTaken: (slug: string) => Promise<boolean>,
  ): Promise<string> {
    const candidateBase = this.toSlug(base) || "workspace";
    if (!(await isTaken(candidateBase))) {
      return candidateBase;
    }

    for (let suffix = 2; suffix < 1000; suffix += 1) {
      const candidate = `${candidateBase}-${suffix}`;
      if (!(await isTaken(candidate))) {
        return candidate;
      }
    }

    throw new Error("Unable to allocate a unique slug");
  }
}
