import { isFixedPackage, type PackageService } from "@/lib/pricing/servicePackages";

/** One non-package service needs no picker row; the door still auto-picks it. */
export function shouldShowCategoryServicePicker(
  services: ({ id: string } & PackageService)[],
): boolean {
  if (services.length === 0) return false;
  if (services.length > 1) return true;
  return isFixedPackage(services[0]!);
}
