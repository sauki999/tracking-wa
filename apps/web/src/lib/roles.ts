export type Role = "owner" | "admin" | "user";

export function roleLabel(role?: string | null): string {
  if (role === "owner") return "Owner";
  if (role === "admin") return "Manager";
  return "CS";
}

export function roleColor(role?: string | null): string {
  if (role === "owner") return "yellow";
  if (role === "admin") return "violet";
  return "blue";
}

export const isOwner = (role?: string | null) => role === "owner";
export const isManagerOrAbove = (role?: string | null) => role === "owner" || role === "admin";
