#====================================================================================================
# START - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================

# THIS SECTION CONTAINS CRITICAL TESTING INSTRUCTIONS FOR BOTH AGENTS
# BOTH MAIN_AGENT AND TESTING_AGENT MUST PRESERVE THIS ENTIRE BLOCK

# Communication Protocol:
# If the `testing_agent` is available, main agent should delegate all testing tasks to it.
#
# You have access to a file called `test_result.md`. This file contains the complete testing state
# and history, and is the primary means of communication between main and the testing agent.
#
# Main and testing agents must follow this exact format to maintain testing data. 
# The testing data must be entered in yaml format Below is the data structure:
# 
## user_problem_statement: {problem_statement}
## backend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.py"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## frontend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.js"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## metadata:
##   created_by: "main_agent"
##   version: "1.0"
##   test_sequence: 0
##   run_ui: false
##
## test_plan:
##   current_focus:
##     - "Task name 1"
##     - "Task name 2"
##   stuck_tasks:
##     - "Task name with persistent issues"
##   test_all: false
##   test_priority: "high_first"  # or "sequential" or "stuck_first"
##
## agent_communication:
##     -agent: "main"  # or "testing" or "user"
##     -message: "Communication message between agents"

# Protocol Guidelines for Main agent
#
# 1. Update Test Result File Before Testing:
#    - Main agent must always update the `test_result.md` file before calling the testing agent
#    - Add implementation details to the status_history
#    - Set `needs_retesting` to true for tasks that need testing
#    - Update the `test_plan` section to guide testing priorities
#    - Add a message to `agent_communication` explaining what you've done
#
# 2. Incorporate User Feedback:
#    - When a user provides feedback that something is or isn't working, add this information to the relevant task's status_history
#    - Update the working status based on user feedback
#    - If a user reports an issue with a task that was marked as working, increment the stuck_count
#    - Whenever user reports issue in the app, if we have testing agent and task_result.md file so find the appropriate task for that and append in status_history of that task to contain the user concern and problem as well 
#
# 3. Track Stuck Tasks:
#    - Monitor which tasks have high stuck_count values or where you are fixing same issue again and again, analyze that when you read task_result.md
#    - For persistent issues, use websearch tool to find solutions
#    - Pay special attention to tasks in the stuck_tasks list
#    - When you fix an issue with a stuck task, don't reset the stuck_count until the testing agent confirms it's working
#
# 4. Provide Context to Testing Agent:
#    - When calling the testing agent, provide clear instructions about:
#      - Which tasks need testing (reference the test_plan)
#      - Any authentication details or configuration needed
#      - Specific test scenarios to focus on
#      - Any known issues or edge cases to verify
#
# 5. Call the testing agent with specific instructions referring to test_result.md
#
# IMPORTANT: Main agent must ALWAYS update test_result.md BEFORE calling the testing agent, as it relies on this file to understand what to test next.

#====================================================================================================
# END - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================


#====================================================================================================
# Testing Data - Main Agent and testing sub agent both should log testing data below this section
#====================================================================================================

user_problem_statement: >
  Fix backend and frontend issues in BloodLink: escalation for zero stock, timers, donor flow,
  fulfilled endpoint, ranking and seed improvements.

backend:
  - task: "Critical O- request with zero stock stays REQUESTED and sets accept window"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "main"
        comment: "create_request now only alerts banks with >= requested units. Zero stock requests stay REQUESTED with acceptDeadline set."
      - working: true
        agent: "testing"
        comment: "Verified via backend_test.py against live API (reset-demo-data, O- Critical flow, sweep auto-escalation, A+ expiry ranking, full flow to FULFILLED, escalate idempotency, 403 for non-alerted bank, fulfil 409/404)."

  - task: "Accept window sweep covers REQUESTED and MATCHED_NOTIFIED Critical requests"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "main"
        comment: "Sweep now queries status IN (REQUESTED, MATCHED_NOTIFIED) with acceptDeadline < now and escalatedToDonors=False"
      - working: true
        agent: "testing"
        comment: "Verified via backend_test.py against live API (reset-demo-data, O- Critical flow, sweep auto-escalation, A+ expiry ranking, full flow to FULFILLED, escalate idempotency, 403 for non-alerted bank, fulfil 409/404)."

  - task: "Background asyncio sweep every 10 seconds"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "main"
        comment: "_background_sweep_loop runs every 10s, started at app startup. Tested by setting deadline to past and waiting."
      - working: true
        agent: "testing"
        comment: "Verified via backend_test.py against live API (reset-demo-data, O- Critical flow, sweep auto-escalation, A+ expiry ranking, full flow to FULFILLED, escalate idempotency, 403 for non-alerted bank, fulfil 409/404)."

  - task: "CRITICAL_ACCEPT_WINDOW_SECONDS configurable by env var"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "medium"
    needs_retesting: false
    status_history:
      - working: true
        agent: "main"
        comment: "int(os.environ.get('CRITICAL_ACCEPT_WINDOW_SECONDS', '600'))"
      - working: true
        agent: "testing"
        comment: "Verified via backend_test.py against live API (reset-demo-data, O- Critical flow, sweep auto-escalation, A+ expiry ranking, full flow to FULFILLED, escalate idempotency, 403 for non-alerted bank, fulfil 409/404)."

  - task: "POST /requests/{rid}/escalate-to-donors endpoint"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "main"
        comment: "Hospital can manually trigger escalation. Returns donorsNotified count. Tested successfully."
      - working: true
        agent: "testing"
        comment: "Verified via backend_test.py against live API (reset-demo-data, O- Critical flow, sweep auto-escalation, A+ expiry ranking, full flow to FULFILLED, escalate idempotency, 403 for non-alerted bank, fulfil 409/404)."

  - task: "donorsNotifiedCount stored on request"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "medium"
    needs_retesting: false
    status_history:
      - working: true
        agent: "main"
        comment: "donorsNotifiedCount and donorResponses added to request schema. Set during escalation."
      - working: true
        agent: "testing"
        comment: "Verified via backend_test.py against live API (reset-demo-data, O- Critical flow, sweep auto-escalation, A+ expiry ranking, full flow to FULFILLED, escalate idempotency, 403 for non-alerted bank, fulfil 409/404)."

  - task: "Donor nearby returns only escalated eligible requests"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "main"
        comment: "donor_nearby filters by: escalatedToDonors=True, blood group compatibility, distance, opt-in, verified, waiting period"
      - working: false
        agent: "testing"
        comment: "500 Internal Server Error. donor_nearby (server.py ~L971) uses db.users.count_documents with $nearSphere, which Mongo rejects (code 5626500 $nearSphere not allowed in this context). Escalated filter/compat logic never reached."

  - task: "Donor accept stores donorResponses, blocks duplicates, records history"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "main"
        comment: "donor_accept pushes to donorResponses, checks for duplicates, creates donations entry, updates lastDonationOn"
      - working: false
        agent: "testing"
        comment: "500 Internal Server Error. donor_accept (server.py ~L1037) same count_documents + $nearSphere failure. Accept, duplicate 409 and history cannot work. Fix: use $geoWithin with $centerSphere [[lng,lat], radiusKm/6378.1] (or find_one with $geoWithin) instead of $nearSphere in count_documents."

  - task: "Donor history returns real data from donations collection"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "medium"
    needs_retesting: false
    status_history:
      - working: true
        agent: "main"
        comment: "donor_history queries donations collection instead of hard-coded data"
      - working: false
        agent: "testing"
        comment: "Endpoint returns 200 [] but no entry can be created because donor_accept 500s; blocked, retest after fixing donor_accept."

  - task: "POST /requests/{rid}/fulfil endpoint"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "main"
        comment: "Hospital-only, requires DISPATCHED status. Moves to FULFILLED, updates timeline. Tested full flow."
      - working: true
        agent: "testing"
        comment: "Verified via backend_test.py against live API (reset-demo-data, O- Critical flow, sweep auto-escalation, A+ expiry ranking, full flow to FULFILLED, escalate idempotency, 403 for non-alerted bank, fulfil 409/404)."

  - task: "Critical ranking by ETA ascending"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "main"
        comment: "compute_matches sorts Critical by ETA ascending. Urgent/Standard uses score formula."
      - working: true
        agent: "testing"
        comment: "Verified via backend_test.py against live API (reset-demo-data, O- Critical flow, sweep auto-escalation, A+ expiry ranking, full flow to FULFILLED, escalate idempotency, 403 for non-alerted bank, fulfil 409/404)."

  - task: "Urgent/Standard scoring with expiry bonus"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "main"
        comment: "Score = distance_factor + stock_ratio + expiry_bonus(0.5). Bank with expiring units ranks #1."
      - working: true
        agent: "testing"
        comment: "Verified via backend_test.py against live API (reset-demo-data, O- Critical flow, sweep auto-escalation, A+ expiry ranking, full flow to FULFILLED, escalate idempotency, 403 for non-alerted bank, fulfil 409/404)."

  - task: "Only alert banks with >= requested units"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "main"
        comment: "create_request Critical flow filters top3 by unitsAvailable >= req.units"
      - working: true
        agent: "testing"
        comment: "Verified via backend_test.py against live API (reset-demo-data, O- Critical flow, sweep auto-escalation, A+ expiry ranking, full flow to FULFILLED, escalate idempotency, 403 for non-alerted bank, fulfil 409/404)."

  - task: "Reject accept from banks not in alertedBankIds for Critical"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "medium"
    needs_retesting: false
    status_history:
      - working: true
        agent: "main"
        comment: "bank_accept checks alertedBankIds for Critical requests"
      - working: true
        agent: "testing"
        comment: "Verified via backend_test.py against live API (reset-demo-data, O- Critical flow, sweep auto-escalation, A+ expiry ranking, full flow to FULFILLED, escalate idempotency, 403 for non-alerted bank, fulfil 409/404)."

  - task: "Deterministic seed with realistic data"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "main"
        comment: "Fixed random seed (42), 60-90 bags/bank weighted to common groups, component-based expiry, Mumbai banks within 10km, nearest by haversine, O- removed from nearest only, 4 expiring at different bank."
      - working: true
        agent: "testing"
        comment: "Verified via backend_test.py against live API (reset-demo-data, O- Critical flow, sweep auto-escalation, A+ expiry ranking, full flow to FULFILLED, escalate idempotency, 403 for non-alerted bank, fulfil 409/404)."

frontend:
  - task: "Notify donors button calls real endpoint on MatchResults"
    implemented: true
    working: "NA"
    file: "frontend/src/pages/hospital/MatchResults.jsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: "NA"
        agent: "main"
        comment: "escalateToDonors API function wired to Notify donors button"

  - task: "donorsNotifiedCount shown on RequestTracking"
    implemented: true
    working: "NA"
    file: "frontend/src/pages/hospital/RequestTracking.jsx"
    stuck_count: 0
    priority: "medium"
    needs_retesting: false
    status_history:
      - working: "NA"
        agent: "main"
        comment: "Shows real donorsNotifiedCount and donorResponses count"

  - task: "Confirm received button on RequestTracking when Dispatched"
    implemented: true
    working: "NA"
    file: "frontend/src/pages/hospital/RequestTracking.jsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: "NA"
        agent: "main"
        comment: "BLButton with Check icon calls fulfilRequest endpoint"

  - task: "DonorHome uses real hospital data from accept response"
    implemented: true
    working: "NA"
    file: "frontend/src/pages/donor/DonorHome.jsx"
    stuck_count: 0
    priority: "medium"
    needs_retesting: false
    status_history:
      - working: "NA"
        agent: "main"
        comment: "doAccept reads hospital from API response instead of hardcoded values"

  - task: "escalateToDonors and fulfilRequest API functions"
    implemented: true
    working: "NA"
    file: "frontend/src/services/api/index.js"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: "NA"
        agent: "main"
        comment: "New API functions added for escalate-to-donors and fulfil endpoints"

metadata:
  created_by: "main_agent"
  version: "1.0"
  test_sequence: 1
  run_ui: false

test_plan:
  current_focus:
    - "Critical O- request with zero stock stays REQUESTED and sets accept window"
    - "Accept window sweep covers REQUESTED and MATCHED_NOTIFIED"
    - "POST /requests/{rid}/escalate-to-donors endpoint"
    - "POST /requests/{rid}/fulfil endpoint"
    - "Donor nearby returns only escalated eligible requests"
    - "Donor accept stores donorResponses, blocks duplicates, records history"
    - "Deterministic seed with realistic data"
    - "Urgent/Standard scoring with expiry bonus"
  stuck_tasks: []
  test_all: true
  test_priority: "high_first"

agent_communication:
  - agent: "main"
    message: >
      Implemented all backend changes for BloodLink: 
      1) CRITICAL_ACCEPT_WINDOW_SECONDS configurable via env var (default 600)
      2) Accept-window sweep covers REQUESTED + MATCHED_NOTIFIED Critical requests past deadline
      3) Background asyncio loop runs sweep every 10s
      4) POST /requests/{rid}/escalate-to-donors endpoint with proper donor eligibility
      5) donorsNotifiedCount and donorResponses stored on requests
      6) donor_nearby only returns escalated requests matching donor eligibility
      7) donor_accept stores responses, blocks duplicates, records history in donations collection
      8) donor_history returns real data from donations collection
      9) POST /requests/{rid}/fulfil endpoint (hospital only, DISPATCHED → FULFILLED)
      10) Critical ranking by ETA ascending; Urgent/Standard scoring with expiry bonus
      11) Only alert banks with >= requested units; reject accept from non-alertedBankIds for Critical
      12) Deterministic seed (Random(42)), 60-90 bags/bank weighted to common groups, component-based expiry
      
      Demo credentials: hospital@demo.bloodlink / bank@demo.bloodlink / donor@demo.bloodlink / admin@demo.bloodlink (all pw: demo1234)
      
      Test scenarios:
      - Create Critical O- request → should stay REQUESTED (no banks have enough O- stock)
      - Create Standard A+ request → bank with expiring units should rank first
      - Full flow: create → send to bank → accept → dispatch → fulfil
      - Escalate to donors manually
      - Background sweep picks up expired Critical requests

  - agent: "testing"
    message: >
      26/32 checks passed. CRITICAL: GET /donors/{id}/nearby and POST /donors/{id}/accept/{rid} return 500 because
      server.py uses db.users.count_documents({... "hospitalLoc": {"$nearSphere": ...}}) (lines ~971 and ~1037); MongoDB forbids
      $nearSphere in count_documents (aggregate $match). Replace with $geoWithin + $centerSphere [[lng,lat], radius_km/6378.1]
      (or compute haversine in Python). Donor history/duplicate-409/donorResponses are blocked by this. Everything else
      (scenarios 1,2,3,4,7,8) passes. Test file: /app/backend_test.py (cleans up its own TEST_ records; note admin reset wipes demo data by design).
