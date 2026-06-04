# GSIL Full-Stack MVP

Global Signal Intelligence Layer for Amadeus GCC vendor intelligence.

## Run

```sh
node server.js
```

Open:

```text
http://localhost:4174
```

## What Works

- Persistent JSON database at `data/gsil-db.json`
- Vendor PRISM scorecards and score history
- Daily/weekly/manual vendor pull settings
- Specialist Partner PRISM override
- Source library add/toggle controls
- Scheduler-backed auto-pull simulation
- Pending signal approval/rejection gate
- Impact and PRISM dimension overrides
- Internal data input terminal with score recalculation
- Audit trail for score-changing actions
- QBR snapshot API

## API

- `GET /api/state`
- `POST /api/scheduler/run-pull`
- `PATCH /api/vendors/:id`
- `POST /api/signals/:id/approve`
- `POST /api/signals/:id/reject`
- `POST /api/signals/bulk`
- `POST /api/sources`
- `PATCH /api/sources/:id`
- `POST /api/internal-inputs`
- `POST /api/qbr`
