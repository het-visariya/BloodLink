import React from "react";
import BLChipGroup from "@/components/ui/BLChipGroup";
import { BLOOD_GROUPS } from "@/lib/constants";

/**
 * Blood group single-select chips. 4 per row mobile; wrap to 8 per row on wider.
 */
export default function BloodGroupChips({ value, onChange, ariaLabel = "Blood group", "data-testid": testId }) {
  return (
    <div>
      {/* Mobile */}
      <div className="sm:hidden">
        <BLChipGroup
          ariaLabel={ariaLabel}
          options={BLOOD_GROUPS}
          value={value}
          onChange={onChange}
          chipsPerRowMobile={4}
          chipsPerRowDesktop={4}
          data-testid={testId}
        />
      </div>
      {/* Desktop */}
      <div className="hidden sm:block">
        <BLChipGroup
          ariaLabel={ariaLabel}
          options={BLOOD_GROUPS}
          value={value}
          onChange={onChange}
          chipsPerRowMobile={8}
          chipsPerRowDesktop={8}
          data-testid={testId ? `${testId}-desktop` : undefined}
        />
      </div>
    </div>
  );
}
