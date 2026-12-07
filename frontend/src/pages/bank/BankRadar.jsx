import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Radar, AlertTriangle, Clock, ArrowRight } from "lucide-react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLBadge from "@/components/ui/BLBadge";
import BLSkeleton from "@/components/ui/BLSkeleton";
import ErrorState from "@/components/ui/ErrorState";
import CountdownTimer from "@/components/domain/CountdownTimer";
import { SimulatedInventoryBadge } from "@/components/domain/ProvenanceBadge";
import MapView from "@/components/domain/MapView";
import { useAuth } from "@/hooks/useAuth";
import { getBankRadar, subscribeToStockUpdates } from "@/services/api";
import { COMPONENTS } from "@/lib/constants";
import { formatRelative } from "@/lib/formatters";

export default function BankRadar() {
  const { user } = useAuth();
  const [status, setStatus] = useState("loading");
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    if (!user?.bankId) return;
    try {
      const r = await getBankRadar(user.bankId);
      setData(r);
      setStatus("ok");
    } catch {
      setStatus("error");
    }
  }, [user?.bankId]);

  useEffect(() => { load(); }, [load]);

  // Real-time refresh on stock changes
  useEffect(() => {
    const off = subscribeToStockUpdates(() => load());
    return off;
  }, [load]);

  if (status === "loading") {
    return (
      <div className="min-h-screen bg-zinc-950 flex flex-col">
        <Navbar /><PageContainer><BLSkeleton className="h-64 w-full" /></PageContainer><Footer />
      </div>
    );
  }
  if (status === "error") {
    return (
      <div className="min-h-screen bg-zinc-950 flex flex-col">
        <Navbar /><PageContainer><ErrorState onRetry={load} /></PageContainer><Footer />
      </div>
    );
  }

  const { bank, nearbyCritical, expiringUnits } = data;

  // Map pins: own bank + nearby Critical request areas
  const bankPin = {
    id: bank.id, lat: bank.lat, lng: bank.lng,
    label: bank.name, color: "teal",
  };
  const critPins = nearbyCritical.map((r) => ({
    id: r.id, lat: r.areaLat, lng: r.areaLng,
    label: `${r.bloodGroup} · ${r.units} units`,
    color: "rose",
  }));
  const allPins = [bankPin, ...critPins];

  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col" data-testid="bank-radar-page">
      <Navbar />
      <PageContainer>
        <div className="flex items-center gap-3 mb-6">
          <Radar className="w-6 h-6 text-teal-400" />
          <h1 className="text-2xl font-semibold text-zinc-100">Radar</h1>
          <SimulatedInventoryBadge />
        </div>

        {/* Map */}
        <BLCard className="mb-6 p-0 overflow-hidden" data-testid="radar-map">
          <div className="h-[340px]">
            <MapView
              pins={allPins}
              center={[bank.lat, bank.lng]}
              zoom={12}
            />
          </div>
        </BLCard>

        {/* Nearby Critical requests */}
        <h2 className="text-lg font-medium text-zinc-200 mb-3 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400" />
          Nearby Critical requests
        </h2>
        {nearbyCritical.length === 0 ? (
          <BLCard className="mb-6">
            <p className="text-zinc-400 text-sm">No Critical requests nearby.</p>
          </BLCard>
        ) : (
          <div className="grid gap-3 mb-6" data-testid="nearby-critical-list">
            {nearbyCritical.map((r) => (
              <BLCard key={r.id} className="border-rose-500/30">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <BLBadge variant="rose">{r.bloodGroup}</BLBadge>
                    <span className="text-zinc-200 text-sm">
                      {r.units} {r.units === 1 ? "unit" : "units"} · {COMPONENTS[r.component] || r.component}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-zinc-400">
                    <span>{r.distanceKm} km away</span>
                    <span>·</span>
                    <span>{r.city} area</span>
                    {r.acceptDeadline && (
                      <>
                        <span>·</span>
                        <Clock className="w-3 h-3" />
                        <CountdownTimer deadline={r.acceptDeadline} />
                      </>
                    )}
                  </div>
                </div>
              </BLCard>
            ))}
          </div>
        )}

        {/* Expiring units */}
        <h2 className="text-lg font-medium text-zinc-200 mb-3 flex items-center gap-2">
          <Clock className="w-4 h-4 text-amber-400" />
          Units expiring within 5 days
        </h2>
        {expiringUnits.length === 0 ? (
          <BLCard>
            <p className="text-zinc-400 text-sm">No units expiring soon.</p>
          </BLCard>
        ) : (
          <div className="space-y-2" data-testid="expiring-units-table">
            {expiringUnits.map((u, i) => (
              <BLCard key={i} className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BLBadge variant="amber">{u.bloodGroup}</BLBadge>
                  <span className="text-zinc-300 text-sm">
                    {COMPONENTS[u.component] || u.component}
                  </span>
                  <span className="text-zinc-400 text-sm">
                    — {u.units} {u.units === 1 ? "unit" : "units"}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-zinc-500">
                    Soonest: {formatRelative(u.soonestExpiry)}
                  </span>
                  <Link
                    to="/bank/surplus"
                    className="text-xs text-teal-400 hover:text-teal-300 flex items-center gap-1"
                    data-testid={`offer-surplus-${i}`}
                  >
                    Offer to a nearby bank <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
              </BLCard>
            ))}
          </div>
        )}
      </PageContainer>
      <Footer />
    </div>
  );
}
