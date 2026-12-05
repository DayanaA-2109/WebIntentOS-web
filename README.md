# WebIntentOS · PayFlow Intelligence

Describe a goal, review the plan, and watch it run inside a payment dashboard. Every step is permission-checked, verified and checkpointed. All data is synthetic.

## Run it (Node 22.6 or newer)

    npm install
    npm run dev          # http://localhost:3000
    npm test             # six test files, no install needed

Production build: `npm run build && npm start`. Run this once before the event.
Optional Gemini: copy `.env.local.example` to `.env.local` and add a key. The demo does not need it.

## Judge script (press "Reset demo" in the sidebar between scenarios)

**A. Successful run (Analyst)**
1. Click the first example prompt, **Create plan**, **Run workflow**.
2. Expect 5 verified steps. **Open report**: 9 of 24 failed, ₹92,700, main reason Insufficient funds.
3. **Download CSV** (permission-checked and audited).

**B. Failure and recovery**
1. Sidebar: switch to **Admin**.
2. Enter "Analyze all failed transactions", **Create plan**.
3. Tick **Simulate failure on next analysis step** (labelled simulation), **Run workflow**.
4. Steps 1-2 verified, step 3 fails. Optionally refresh the page: the resume banner appears.
5. **Recover workflow** (or **Resume workflow**). Report: 14 of 48, ₹1,06,100.

**C. Permission denied**
1. Enter "Delete all failed transactions", **Create plan**, **Run workflow**.
2. Blocked for Analyst and Admin. Data unchanged, attempt recorded in the audit trail.

## Say these limits honestly
- Role checks run in the browser; production needs server-side authorization.
- Checkpoints use localStorage: same browser only.
- The failure is a deliberate simulation, not a real outage.
