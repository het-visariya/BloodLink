import React, { useCallback, useEffect, useState } from "react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLButton from "@/components/ui/BLButton";
import BLSkeleton from "@/components/ui/BLSkeleton";
import BLModal from "@/components/ui/BLModal";
import EmptyState from "@/components/ui/EmptyState";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/ui/BLToast";
import { getSurplusSuggestions } from "@/services/api";
import { COMPONENTS } from "@/lib/constants";
import { SimulatedInventoryBadge } from "@/components/domain/ProvenanceBadge";

export default function BankSurplus() {
  const { user } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState("loading");
  const [items, setItems] = useState([]);
  const [offerFor, setOfferFor] = useState(null);

  const load = useCallback(async () => {
    if (!user?.bankId) return;
    setStatus("loading");
    try {
      const xs = await getSurplusSuggestions(user.bankId);
      setItems(xs);
      setStatus("ok");
    } catch {
      setStatus("error");
    }
  }, [user?.bankId]);

  useEffect(() => {
    load();
  }, [load]);

  function dismiss(idx) {
    setItems((xs) => xs.filter((_, i) => i !== idx));
    toast.info("Suggestion dismissed.");
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar variant="role" />
      <main className="flex-1 py-8 lg:py-12">
        <PageContainer>
          <h1 className="text-[24px] leading-8 sm:text-[28px] sm:leading-9 font-medium flex items-center gap-2">
            Units nearing expiry <SimulatedInventoryBadge />
          </h1>
          <div className="mt-6">
            {status === "loading" ? (
              <BLSkeleton className="h-40 w-full rounded-[12px]" />
            ) : status === "error" ? (
              <BLCard>
                <p className="text-sm text-[var(--bl-critical-fg)]">
                  We could not load suggestions.
                </p>
              </BLCard>
            ) : items.length === 0 ? (
              <BLCard>
                <EmptyState message="No units are close to expiry. Nice work." />
              </BLCard>
            ) : (
              <div className="flex flex-col gap-3">
                {items.map((s, idx) => (
                  <BLCard key={`${s.bloodGroup}-${s.component}`}>
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                      <div>
                        <p className="text-base font-medium">
                          {s.units} units of {s.bloodGroup}{" "}
                          {(COMPONENTS[s.component] || s.component).toLowerCase()}{" "}
                          expire in 2 days.
                        </p>
                        <div
                          className="mt-3 p-3 rounded-[10px] text-sm"
                          style={{ backgroundColor: "var(--bl-lavender-tint)" }}
                        >
                          Nearby bank <strong>Seaview Community Blood Bank</strong>{" "}
                          in Mumbai has a shortage of {s.bloodGroup}{" "}
                          {(COMPONENTS[s.component] || s.component).toLowerCase()}.
                          <div className="text-[13px] text-[var(--bl-text-secondary)] mt-1">
                            6.8 km away
                          </div>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <BLButton
                          variant="ghost"
                          onClick={() => dismiss(idx)}
                          data-testid={`surplus-dismiss-${idx}`}
                        >
                          Dismiss
                        </BLButton>
                        <BLButton
                          onClick={() => setOfferFor({ ...s, idx })}
                          data-testid={`surplus-offer-${idx}`}
                        >
                          Offer to Seaview Community Blood Bank
                        </BLButton>
                      </div>
                    </div>
                  </BLCard>
                ))}
              </div>
            )}
          </div>
        </PageContainer>
      </main>
      <Footer />

      <BLModal
        open={!!offerFor}
        onClose={() => setOfferFor(null)}
        title="Send this offer?"
        data-testid="surplus-modal"
        footer={
          <>
            <BLButton variant="ghost" onClick={() => setOfferFor(null)}>
              Cancel
            </BLButton>
            <BLButton
              onClick={() => {
                toast.success("Offer sent.");
                if (offerFor) dismiss(offerFor.idx);
                setOfferFor(null);
              }}
              data-testid="surplus-modal-confirm"
            >
              Send offer
            </BLButton>
          </>
        }
      >
        <p className="text-sm">
          The receiving bank will see the units available and their expiry.
        </p>
      </BLModal>
    </div>
  );
}
