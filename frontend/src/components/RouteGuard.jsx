import React, { useEffect } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/ui/BLToast";
import { ROLE_HOME_PATH } from "@/lib/constants";

/**
 * Route guard for role-protected areas.
 * - Logged-out visitors are redirected to /login with ?from=<path>.
 * - Logged-in visitors on another role's route are redirected to their own home.
 */
export default function RouteGuard({ role, children }) {
  const { user } = useAuth();
  const location = useLocation();
  const toast = useToast();

  const wrongRole = user && user.role !== role;

  useEffect(() => {
    if (wrongRole) {
      toast.info("That page is for a different role.");
    }
  }, [wrongRole, toast]);

  if (!user) {
    const search = new URLSearchParams();
    search.set("from", location.pathname);
    return <Navigate to={`/login?${search.toString()}`} replace />;
  }

  if (wrongRole) {
    return <Navigate to={ROLE_HOME_PATH[user.role]} replace />;
  }

  return children;
}
