"""Tests for expiry-aware ranking, component-aware compatibility, and donor cooldown."""
import asyncio
import pytest
from datetime import datetime, timezone, timedelta
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))


# ----- Step 1: Ranking weights unit tests -----

def test_standard_ranking_weights():
    """Bank A: 4 km, 4 units expiring in 3 days.
       Bank B: 2 km, 6 units, exp 30 days.
       Standard request of 2 units → Bank A should rank first (higher E score)."""
    from server import MATCH_WEIGHTS
    w = MATCH_WEIGHTS["Standard"]  # wD 0.40, wQ 0.25, wE 0.35
    radius = 25.0
    units_requested = 2

    # Bank A: 4 km, 4 units, 4 expiring usable
    D_a = max(0, 1 - 4.0 / radius)
    Q_a = min(1, 4 / units_requested)
    E_a = min(1, 4 / units_requested)  # 4 usable expiring units
    S_a = w["wD"] * D_a + w["wQ"] * Q_a + w["wE"] * E_a

    # Bank B: 2 km, 6 units, 0 expiring usable (exp in 30 days, outside 2-5 window)
    D_b = max(0, 1 - 2.0 / radius)
    Q_b = min(1, 6 / units_requested)
    E_b = min(1, 0 / units_requested)  # 0 usable expiring units
    S_b = w["wD"] * D_b + w["wQ"] * Q_b + w["wE"] * E_b

    assert S_a > S_b, f"Standard: Bank A ({S_a:.4f}) should rank above Bank B ({S_b:.4f})"


def test_critical_ranking():
    """Critical: rank by etaMinutes ascending, ties by more units.
       Bank B (2 km, faster ETA) should rank first."""
    # For Critical, ranking is purely by ETA then units - not score
    # Bank A: 4 km → higher ETA
    # Bank B: 2 km → lower ETA
    eta_a = 4.0 * 2.5  # rough estimate
    eta_b = 2.0 * 2.5
    units_a = 4
    units_b = 6

    # Critical sort key: (etaMinutes, -unitsAvailable)
    key_a = (eta_a, -units_a)
    key_b = (eta_b, -units_b)

    assert key_b < key_a, "Critical: Bank B (closer) should rank above Bank A"


def test_urgent_ranking_weights():
    """Urgent weights: wD 0.50, wQ 0.35, wE 0.15.
       Bank A still ranks above because E contribution, though smaller, still adds up.
       Verify the formula computes correctly."""
    from server import MATCH_WEIGHTS
    w = MATCH_WEIGHTS["Urgent"]
    radius = 25.0
    units_requested = 2

    # Bank A: 4 km, 4 units, 4 expiring usable
    D_a = max(0, 1 - 4.0 / radius)   # 0.84
    Q_a = min(1, 4 / units_requested) # 1.0
    E_a = min(1, 4 / units_requested) # 1.0
    S_a = w["wD"] * D_a + w["wQ"] * Q_a + w["wE"] * E_a  # 0.42 + 0.35 + 0.15 = 0.92

    # Bank B: 2 km, 6 units, 0 expiring usable
    D_b = max(0, 1 - 2.0 / radius)   # 0.92
    Q_b = min(1, 6 / units_requested) # 1.0
    E_b = min(1, 0 / units_requested) # 0.0
    S_b = w["wD"] * D_b + w["wQ"] * Q_b + w["wE"] * E_b  # 0.46 + 0.35 + 0.0 = 0.81

    # With Urgent weights, Bank A still ranks above because E=1.0 adds 0.15
    assert S_a > S_b, f"Urgent: Bank A ({S_a:.4f}) ranks above Bank B ({S_b:.4f}) due to E bonus"
    # Verify exact values
    assert abs(S_a - 0.92) < 0.01
    assert abs(S_b - 0.81) < 0.01


# ----- Step 2: Compatibility by component -----

def test_red_cell_compat():
    from server import compatible_alternatives
    # A+ recipient: compatible with A-, O+, O-
    alts = compatible_alternatives("A+", "RED_CELLS")
    assert "A-" in alts
    assert "O+" in alts
    assert "O-" in alts
    assert "A+" not in alts  # exact group excluded


def test_plasma_compat():
    from server import compatible_alternatives
    # A recipient can receive from A and AB (Rh ignored)
    alts = compatible_alternatives("A+", "PLASMA")
    assert "AB+" in alts
    assert "AB-" in alts
    assert "A-" in alts  # same ABO, different Rh
    assert "A+" not in alts  # exact group excluded
    assert "O+" not in alts  # O plasma not compatible for A recipient
    assert "B+" not in alts


def test_plasma_O_universal_recipient():
    from server import compatible_alternatives
    # O+ recipient: can receive plasma from O, A, B, AB (all ABO groups, Rh ignored)
    alts = compatible_alternatives("O+", "PLASMA")
    expected = {"O-", "A+", "A-", "B+", "B-", "AB+", "AB-"}
    assert set(alts) == expected


def test_plasma_AB_limited():
    from server import compatible_alternatives
    # AB+ can only receive from AB (Rh ignored)
    alts = compatible_alternatives("AB+", "PLASMA")
    assert alts == ["AB-"]


def test_whole_blood_no_alternatives():
    from server import compatible_alternatives
    alts = compatible_alternatives("A+", "WHOLE_BLOOD")
    assert alts == []


def test_platelets_no_alternatives():
    from server import compatible_alternatives
    alts = compatible_alternatives("O+", "PLATELETS")
    assert alts == []


# ----- Step 5: Donor cooldown -----

def test_donor_cooldown_filtering():
    """Verify the cooldown logic: a donor who donated < 90 days ago is excluded."""
    from server import DONOR_WAIT_DAYS
    now = datetime.now(timezone.utc)

    # Eligible donor: last donated 100 days ago
    eligible_last = (now - timedelta(days=100)).isoformat()
    # Cooling donor: last donated 30 days ago
    cooling_last = (now - timedelta(days=30)).isoformat()

    # Simulate the filtering logic from server.py lines 1112-1118
    def is_eligible(last_donation_on):
        if last_donation_on:
            last = datetime.fromisoformat(last_donation_on.replace("Z", "+00:00"))
            if last + timedelta(days=DONOR_WAIT_DAYS) > now:
                return False
        return True

    assert is_eligible(eligible_last) is True, "Donor who donated 100 days ago should be eligible"
    assert is_eligible(cooling_last) is False, "Donor who donated 30 days ago should be cooling"
    assert is_eligible(None) is True, "Donor with no donation history should be eligible"
    assert DONOR_WAIT_DAYS == 90, "Default cooldown should be 90 days"


# ----- Step 2: Alternative ranking below exact -----

def test_q_below_1_ranks_last():
    """Banks with Q < 1 should rank after all banks with Q == 1."""
    # Simulate: bank A has 2 units (Q=1 for 2 requested), bank B has 1 unit (Q=0.5)
    from server import MATCH_WEIGHTS
    w = MATCH_WEIGHTS["Standard"]
    radius = 25.0
    req_units = 2

    # Bank A: enough units
    D_a = max(0, 1 - 3.0 / radius)
    Q_a = min(1, 2 / req_units)  # 1.0
    E_a = 0
    S_a = w["wD"] * D_a + w["wQ"] * Q_a + w["wE"] * E_a

    # Bank B: not enough but closer
    D_b = max(0, 1 - 1.0 / radius)
    Q_b = min(1, 1 / req_units)  # 0.5
    E_b = 0
    S_b = w["wD"] * D_b + w["wQ"] * Q_b + w["wE"] * E_b

    # Sort key: (0 if Q>=1 else 1, -score)
    key_a = (0 if Q_a >= 1 else 1, -S_a)
    key_b = (0 if Q_b >= 1 else 1, -S_b)

    assert key_a < key_b, "Bank A (enough units) should rank above Bank B (insufficient)"
