import type { ReactNode } from "react";
import { Navigate } from "react-router";
import { useMe } from "../lib/queries";

export function AdminOnly({ children }: { children: ReactNode }) {
  const { data } = useMe();
  if (data && data.user.role !== "admin") return <Navigate to="/app/leads" replace />;
  return <>{children}</>;
}
