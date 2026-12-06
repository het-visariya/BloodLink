import React from "react";
import "@/App.css";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "leaflet/dist/leaflet.css";

import Landing from "@/pages/Landing";
import Login from "@/pages/Login";
import Register from "@/pages/Register";
import NotFound from "@/pages/NotFound";
import RoleHome from "@/pages/RoleHome";
import HospitalDashboard from "@/pages/hospital/HospitalDashboard";
import NewRequest from "@/pages/hospital/NewRequest";
import MatchResults from "@/pages/hospital/MatchResults";
import RequestTracking from "@/pages/hospital/RequestTracking";
import MyRequests from "@/pages/hospital/MyRequests";

import { AuthProvider } from "@/hooks/useAuth";
import { ToastProvider } from "@/components/ui/BLToast";
import RouteGuard from "@/components/RouteGuard";
import { ROLES } from "@/lib/constants";

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />

            {/* Hospital */}
            <Route
              path="/hospital"
              element={
                <RouteGuard role={ROLES.HOSPITAL}>
                  <HospitalDashboard />
                </RouteGuard>
              }
            />
            <Route
              path="/hospital/new"
              element={
                <RouteGuard role={ROLES.HOSPITAL}>
                  <NewRequest />
                </RouteGuard>
              }
            />
            <Route
              path="/hospital/requests"
              element={
                <RouteGuard role={ROLES.HOSPITAL}>
                  <MyRequests />
                </RouteGuard>
              }
            />
            <Route
              path="/hospital/request/:id/matches"
              element={
                <RouteGuard role={ROLES.HOSPITAL}>
                  <MatchResults />
                </RouteGuard>
              }
            />
            <Route
              path="/hospital/request/:id"
              element={
                <RouteGuard role={ROLES.HOSPITAL}>
                  <RequestTracking />
                </RouteGuard>
              }
            />
            <Route
              path="/hospital/*"
              element={
                <RouteGuard role={ROLES.HOSPITAL}>
                  <HospitalDashboard />
                </RouteGuard>
              }
            />

            {/* Blood bank */}
            <Route
              path="/bank"
              element={
                <RouteGuard role={ROLES.BANK}>
                  <RoleHome role={ROLES.BANK} />
                </RouteGuard>
              }
            />
            <Route
              path="/bank/*"
              element={
                <RouteGuard role={ROLES.BANK}>
                  <RoleHome role={ROLES.BANK} />
                </RouteGuard>
              }
            />

            {/* Donor */}
            <Route
              path="/donor"
              element={
                <RouteGuard role={ROLES.DONOR}>
                  <RoleHome role={ROLES.DONOR} />
                </RouteGuard>
              }
            />
            <Route
              path="/donor/*"
              element={
                <RouteGuard role={ROLES.DONOR}>
                  <RoleHome role={ROLES.DONOR} />
                </RouteGuard>
              }
            />

            {/* Admin */}
            <Route
              path="/admin"
              element={
                <RouteGuard role={ROLES.ADMIN}>
                  <RoleHome role={ROLES.ADMIN} />
                </RouteGuard>
              }
            />
            <Route
              path="/admin/*"
              element={
                <RouteGuard role={ROLES.ADMIN}>
                  <RoleHome role={ROLES.ADMIN} />
                </RouteGuard>
              }
            />

            <Route path="/404" element={<NotFound />} />
            <Route path="*" element={<Navigate to="/404" replace />} />
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
