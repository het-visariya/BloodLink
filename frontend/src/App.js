import React from "react";
import "@/App.css";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "leaflet/dist/leaflet.css";

import ErrorBoundary from "@/components/ErrorBoundary";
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
import BankDashboard from "@/pages/bank/BankDashboard";
import BankInventory from "@/pages/bank/BankInventory";
import BankRequests from "@/pages/bank/BankRequests";
import BankSurplus from "@/pages/bank/BankSurplus";
import BankRadar from "@/pages/bank/BankRadar";
import DonorHome from "@/pages/donor/DonorHome";
import AdminOverview from "@/pages/admin/AdminOverview";
import AdminMap from "@/pages/admin/AdminMap";
import AdminVerification from "@/pages/admin/AdminVerification";
import AdminUsers from "@/pages/admin/AdminUsers";
import NotificationsPage from "@/pages/NotificationsPage";
import AboutData from "@/pages/AboutData";

import { AuthProvider } from "@/hooks/useAuth";
import { ToastProvider } from "@/components/ui/BLToast";
import RouteGuard from "@/components/RouteGuard";
import { ROLES } from "@/lib/constants";

export default function App() {
  return (
    <ErrorBoundary>
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/about-data" element={<AboutData />} />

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
                  <BankDashboard />
                </RouteGuard>
              }
            />
            <Route
              path="/bank/inventory"
              element={
                <RouteGuard role={ROLES.BANK}>
                  <BankInventory />
                </RouteGuard>
              }
            />
            <Route
              path="/bank/requests"
              element={
                <RouteGuard role={ROLES.BANK}>
                  <BankRequests />
                </RouteGuard>
              }
            />
            <Route
              path="/bank/surplus"
              element={
                <RouteGuard role={ROLES.BANK}>
                  <BankSurplus />
                </RouteGuard>
              }
            />
            <Route
              path="/bank/radar"
              element={
                <RouteGuard role={ROLES.BANK}>
                  <BankRadar />
                </RouteGuard>
              }
            />
            <Route
              path="/bank/*"
              element={
                <RouteGuard role={ROLES.BANK}>
                  <BankDashboard />
                </RouteGuard>
              }
            />

            {/* Donor */}
            <Route
              path="/donor"
              element={
                <RouteGuard role={ROLES.DONOR}>
                  <DonorHome />
                </RouteGuard>
              }
            />
            <Route
              path="/donor/*"
              element={
                <RouteGuard role={ROLES.DONOR}>
                  <DonorHome />
                </RouteGuard>
              }
            />

            {/* Admin */}
            <Route
              path="/admin"
              element={
                <RouteGuard role={ROLES.ADMIN}>
                  <AdminOverview />
                </RouteGuard>
              }
            />
            <Route
              path="/admin/map"
              element={
                <RouteGuard role={ROLES.ADMIN}>
                  <AdminMap />
                </RouteGuard>
              }
            />
            <Route
              path="/admin/verification"
              element={
                <RouteGuard role={ROLES.ADMIN}>
                  <AdminVerification />
                </RouteGuard>
              }
            />
            <Route
              path="/admin/users"
              element={
                <RouteGuard role={ROLES.ADMIN}>
                  <AdminUsers />
                </RouteGuard>
              }
            />
            <Route
              path="/admin/*"
              element={
                <RouteGuard role={ROLES.ADMIN}>
                  <AdminOverview />
                </RouteGuard>
              }
            />

            {/* Notifications (any logged-in user) */}
            <Route path="/notifications" element={<NotificationsPage />} />

            <Route path="/404" element={<NotFound />} />
            <Route path="*" element={<Navigate to="/404" replace />} />
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
    </ErrorBoundary>
  );
}
