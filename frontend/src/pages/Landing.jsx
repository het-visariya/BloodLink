import React from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Activity,
  MapPin,
  Clock,
  Droplet,
  Hospital,
  Building2,
  HeartHandshake,
  Zap,
  Bell,
  CheckCircle2,
} from "lucide-react";
import PageContainer from "@/components/layout/PageContainer";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import BLButton from "@/components/ui/BLButton";
import BLBadge from "@/components/ui/BLBadge";
import BLCard from "@/components/ui/BLCard";
import { CITIES } from "@/lib/constants";

export default function Landing() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar variant="public" />

      {/* Hero */}
      <section
        className="w-full"
        style={{ backgroundColor: "var(--bl-rose-tint)" }}
      >
        <PageContainer>
          <div className="py-10 sm:py-14 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-center">
            <div className="lg:col-span-7">
              <h1
                className="text-[28px] leading-9 sm:text-[36px] sm:leading-[44px] font-medium text-[var(--bl-text-primary)]"
                data-testid="hero-title"
              >
                Find the right blood, faster.
              </h1>
              <p className="mt-4 text-[17px] sm:text-[18px] leading-7 text-[var(--bl-text-secondary)] max-w-[520px]">
                BloodLink connects hospitals, blood banks and verified donors
                across Maharashtra, with live stock and live request tracking.
              </p>
              <div className="mt-8 flex flex-col sm:flex-row gap-3">
                <BLButton
                  leftIcon={Droplet}
                  onClick={() =>
                    navigate("/login?role=hospital", { state: { role: "hospital" } })
                  }
                  data-testid="hero-cta-primary"
                >
                  Raise a blood request
                </BLButton>
                <BLButton
                  variant="secondary"
                  leftIcon={Building2}
                  onClick={() =>
                    navigate("/login?role=bank", { state: { role: "bank" } })
                  }
                  data-testid="hero-cta-secondary"
                >
                  I am a blood bank
                </BLButton>
              </div>
              <p className="mt-3 text-[13px] text-[var(--bl-text-secondary)]">
                Free for hospitals and blood banks in the demo.
              </p>
            </div>
            <div className="lg:col-span-5">
              <PreviewCard />
            </div>
          </div>
        </PageContainer>
      </section>

      {/* Trust strip */}
      <section style={{ backgroundColor: "var(--bl-mint-tint)" }}>
        <PageContainer>
          <div className="py-8 grid grid-cols-1 sm:grid-cols-3 gap-6 text-center sm:text-left">
            <TrustItem icon={Activity} label="Live stock updates" />
            <TrustItem icon={MapPin} label="Nearest banks ranked in seconds" />
            <TrustItem icon={Clock} label="Expiry-aware matching" />
          </div>
        </PageContainer>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="pt-12 lg:pt-16">
        <PageContainer>
          <h2 className="text-[20px] leading-7 sm:text-[22px] font-medium text-[var(--bl-text-primary)]">
            How BloodLink works
          </h2>
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StepCard
              step="Step 1"
              icon={Droplet}
              title="Request blood"
              text="Hospitals enter group, component, units and urgency."
            />
            <StepCard
              step="Step 2"
              icon={Zap}
              title="Smart matching"
              text="Nearby banks are ranked by distance, stock and expiry."
            />
            <StepCard
              step="Step 3"
              icon={Bell}
              title="Instant notification"
              text="Top banks are alerted and can accept at once."
            />
            <StepCard
              step="Step 4"
              icon={CheckCircle2}
              title="Track and fulfil"
              text="Both sides watch live status until the units arrive."
            />
          </div>
        </PageContainer>
      </section>

      {/* Built for everyone */}
      <section className="pt-12 lg:pt-16">
        <PageContainer>
          <h2 className="text-[20px] leading-7 sm:text-[22px] font-medium text-[var(--bl-text-primary)]">
            Built for everyone
          </h2>
          <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-4">
            <RoleCard
              id="for-hospitals"
              icon={Hospital}
              title="Hospitals"
              bullets={[
                "Raise a request in under a minute",
                "See ranked banks with reasons",
                "Track every step live",
              ]}
              onClick={() => navigate("/register")}
            />
            <RoleCard
              id="for-blood-banks"
              icon={Building2}
              title="Blood banks"
              bullets={[
                "Keep stock up to date in one place",
                "Accept requests and reserve units",
                "Reduce wastage with expiry alerts",
              ]}
              onClick={() => navigate("/register")}
            />
            <RoleCard
              id="for-donors"
              icon={HeartHandshake}
              title="Donors"
              bullets={[
                "See when you are eligible",
                "Get alerts for nearby emergencies",
                "Your phone number stays hidden until you accept",
              ]}
              onClick={() => navigate("/register")}
            />
          </div>
        </PageContainer>
      </section>

      {/* City strip */}
      <section className="pt-12 lg:pt-16 pb-12 lg:pb-16">
        <PageContainer>
          <h2 className="text-[20px] leading-7 sm:text-[22px] font-medium text-[var(--bl-text-primary)]">
            Starting in Maharashtra
          </h2>
          <div className="mt-5 flex flex-wrap gap-2">
            {CITIES.map((city) => (
              <span
                key={city}
                className="inline-flex items-center h-10 px-4 rounded-full bg-[var(--bl-surface)] border border-[var(--bl-border)] text-sm text-[var(--bl-text-primary)]"
                data-testid={`city-pill-${city.replace(/\s+/g, "-")}`}
              >
                {city}
              </span>
            ))}
          </div>
        </PageContainer>
      </section>

      <Footer />
    </div>
  );
}

function PreviewCard() {
  const rows = [
    { rank: 1, name: "City Central Blood Bank", meta: "4.2 km, about 14 min", badge: { v: "healthy", t: "Healthy" } },
    { rank: 2, name: "Seaview Community Blood Bank", meta: "6.8 km, about 22 min", badge: { v: "low", t: "Low" } },
    { rank: 3, name: "Marine Lines Hospital Blood Bank", meta: "8.1 km, about 26 min", badge: { v: "expiring", t: "Expiring soon" } },
  ];
  return (
    <BLCard className="relative" data-testid="hero-preview-card">
      <div className="absolute right-4 top-4">
        <BLBadge variant="info">Example</BLBadge>
      </div>
      <h3 className="text-base font-medium">Closest banks for O+ red cells</h3>
      <div className="mt-4 flex flex-col gap-3">
        {rows.map((r) => (
          <div
            key={r.rank}
            className="flex items-center gap-3 p-3 rounded-[10px] border border-[var(--bl-border)]"
          >
            <span
              className="h-8 w-8 rounded-full inline-flex items-center justify-center text-white text-sm font-medium"
              style={{ backgroundColor: "var(--bl-primary)" }}
              aria-hidden="true"
            >
              {r.rank}
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium truncate">{r.name}</div>
              <div className="text-[13px] text-[var(--bl-text-secondary)]">
                {r.meta}
              </div>
            </div>
            <BLBadge variant={r.badge.v}>{r.badge.t}</BLBadge>
          </div>
        ))}
      </div>
    </BLCard>
  );
}

function TrustItem({ icon: Icon, label }) {
  return (
    <div className="flex items-center justify-center sm:justify-start gap-3">
      <Icon
        className="h-5 w-5"
        strokeWidth={1.5}
        style={{ color: "var(--bl-teal)" }}
        aria-hidden="true"
      />
      <span className="text-[15px] text-[var(--bl-text-primary)]">{label}</span>
    </div>
  );
}

function StepCard({ step, icon: Icon, title, text }) {
  return (
    <BLCard>
      <div
        className="h-10 w-10 rounded-full inline-flex items-center justify-center"
        style={{ backgroundColor: "var(--bl-rose-tint)" }}
      >
        <Icon
          className="h-5 w-5"
          strokeWidth={1.5}
          style={{ color: "var(--bl-primary)" }}
          aria-hidden="true"
        />
      </div>
      <div className="mt-3 text-[13px] text-[var(--bl-text-secondary)]">
        {step}
      </div>
      <h3 className="mt-1 text-base font-medium text-[var(--bl-text-primary)]">
        {title}
      </h3>
      <p className="mt-1 text-sm text-[var(--bl-text-secondary)]">{text}</p>
    </BLCard>
  );
}

function RoleCard({ id, icon: Icon, title, bullets, onClick }) {
  return (
    <BLCard>
      <div id={id} className="flex items-center gap-3 scroll-mt-20">
        <Icon
          className="h-6 w-6"
          strokeWidth={1.5}
          style={{ color: "var(--bl-primary)" }}
          aria-hidden="true"
        />
        <h3 className="text-base font-medium">{title}</h3>
      </div>
      <ul className="mt-4 flex flex-col gap-2">
        {bullets.map((b) => (
          <li
            key={b}
            className="flex items-start gap-2 text-sm text-[var(--bl-text-primary)]"
          >
            <CheckCircle2
              className="h-5 w-5 shrink-0"
              strokeWidth={1.5}
              style={{ color: "var(--bl-teal)" }}
              aria-hidden="true"
            />
            <span>{b}</span>
          </li>
        ))}
      </ul>
      <div className="mt-4">
        <BLButton
          variant="ghost"
          onClick={onClick}
          className="px-0"
          data-testid={`role-card-cta-${id}`}
        >
          Learn more
          <ArrowRight className="h-4 w-4 ml-1" strokeWidth={1.5} />
        </BLButton>
      </div>
    </BLCard>
  );
}
