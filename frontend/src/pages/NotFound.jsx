import React from "react";
import { Link } from "react-router-dom";
import BloodLinkLogo from "@/components/domain/BloodLinkLogo";
import BLButton from "@/components/ui/BLButton";

export default function NotFound() {
  return (
    <div
      className="min-h-screen w-full flex items-center justify-center py-12 px-4"
      style={{ backgroundColor: "var(--bl-page)" }}
    >
      <div className="text-center max-w-md">
        <BloodLinkLogo size="lg" />
        <h1 className="mt-6 text-[28px] leading-9 font-medium">
          Page not found
        </h1>
        <p className="mt-2 text-[var(--bl-text-secondary)]">
          The page you asked for does not exist or has been moved.
        </p>
        <div className="mt-6 inline-block">
          <Link to="/">
            <BLButton data-testid="notfound-home">Go to home</BLButton>
          </Link>
        </div>
      </div>
    </div>
  );
}
