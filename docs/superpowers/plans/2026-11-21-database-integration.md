# OutdoorPOS Database Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace every OutdoorPOS mock read and browser-only mutation with authenticated, transactional PostgreSQL persistence.

**Architecture:** SvelteKit server loads/actions call focused Drizzle services. PostgreSQL constraints and transactions protect business invariants; existing Svelte pages render server data and submit IDs/user input only. Work proceeds as vertical slices so each domain becomes usable before dependent domains move.

**Tech Stack:** SvelteKit 3.2, Svelte 5.57, TypeScript 6, Drizzle ORM 0.45/PostgreSQL, Better Auth 1.7, Bun

**Spec:** `docs/superpowers/specs/2026-11-21-database-integration-design.md`

## Global Constraints

- Preserve existing Indonesian UI and visual design.
- No new dependency unless current stack cannot perform required validation or persistence.
- Money is integer rupiah; business dates are PostgreSQL `date`; audit timestamps are timezone-aware.
- Business timezone is `Asia/Jakarta`.
- Server reconstructs prices, totals, statuses, identity, and availability; never trust hidden client values.
- All `(app)` routes require Better Auth session.
- DB reset is development-only and requires explicit confirmation.
- Deposit is refundable collateral and excluded from revenue.
- Keep pure calculation tests; add database integration checks for critical invariants.

## Review Focus

- Concurrent overlapping reservation submissions for last available item: exactly one succeeds; Task 5 test pins this.
- Malformed dynamic line-item JSON, negative money, invalid dates, and unknown IDs: action returns 400 without mutation; Tasks 3–8 tests pin this.
- Unit scheduled across overlapping versus disjoint date ranges: overlap rejected, disjoint accepted; Task 6 test pins this.
- Mixed good/damaged/lost return quantities that do not equal rented quantity: finalization rejects and rolls back; Task 7 test pins this.
- Auth redirect containing external URL or malformed `redirectTo`: only safe local path accepted; Task 2 test pins this.

---

## File Structure

- `src/lib/server/db/schema.ts`: business tables, constraints, indexes, relations exports.
- `src/lib/server/db/index.ts`: shared Drizzle connection and transaction-capable database.
- `src/lib/server/forms.ts`: native `FormData` parsers and safe redirect helper.
- `src/lib/server/services/*.ts`: one service per business domain; queries, view models, transactions.
- `src/lib/server/services/*.test.ts`: DB-backed invariant checks runnable by Bun.
- `src/routes/**/+page.server.ts`: route-specific loads/actions; no business SQL.
- Existing `+page.svelte` and form components: consume `data`, submit forms/actions, render failures.
- `scripts/reset-db.ts`, `scripts/seed.ts`: guarded development reset and deterministic fixture seed.

### Task 1: Business Schema, Reset, and Seed

**Files:**
- Modify: `src/lib/server/db/schema.ts`
- Modify: `src/lib/server/db/index.ts`
- Create: `src/lib/server/db/schema.test.ts`
- Create: `scripts/reset-db.ts`
- Create: `scripts/seed.ts`
- Create: `drizzle/0000_outdoor_pos.sql` via Drizzle Kit
- Modify: `package.json`
- Modify: `.env.example`

**Interfaces:**
- Produces: exported Drizzle tables `categories`, `products`, `productVariants`, `inventoryUnits`, `inventoryMovements`, `customers`, `reservations`, `reservationItems`, `rentalTransactions`, `rentalItems`, `rentalItemUnits`, `payments`, `returns`, `returnInspections`, `maintenanceRecords`.
- Produces scripts: `db:reset`, `db:seed`, `test:db`.

- [ ] **Step 1: Write failing schema test**

Assert table exports exist; invalid negative amounts/quantities fail; duplicate SKU/code fails; required FK deletion is restricted; transaction rollback leaves no row.

- [ ] **Step 2: Run test and verify failure**

Run: `bun src/lib/server/db/schema.test.ts`
Expected: FAIL because business tables do not exist.

- [ ] **Step 3: Define minimum schema and relations**

Use UUID business IDs, integer money/check constraints, date/timestamptz columns, unique business codes, indexed FKs/status/date columns, and existing Better Auth table exports. Remove `task`.

- [ ] **Step 4: Add guarded reset and deterministic seed**

`scripts/reset-db.ts` must require `NODE_ENV !== 'production'` and `CONFIRM_DB_RESET=outdoor-pos`; `scripts/seed.ts` inserts fixtures inside one transaction and creates admin through `auth.api.signUpEmail` using `SEED_ADMIN_PASSWORD`.

- [ ] **Step 5: Generate migration, reset, seed, and pass schema test**

Run: `bun run db:generate && CONFIRM_DB_RESET=outdoor-pos bun run db:reset && bun run db:seed && bun src/lib/server/db/schema.test.ts`
Expected: migration succeeds, fixture counts are non-zero, test prints `schema: ok`.

- [ ] **Step 6: Commit**

```bash
git add src/lib/server/db scripts drizzle package.json .env.example
git commit -m "feat: add outdoor rental database schema"
```

### Task 2: Authentication Boundary

**Files:**
- Create: `src/lib/server/forms.ts`
- Create: `src/lib/server/forms.test.ts`
- Create: `src/routes/(app)/+layout.server.ts`
- Create: `src/routes/login/+page.server.ts`
- Create: `src/routes/login/+page.svelte`
- Modify: `src/routes/(app)/+layout.svelte`
- Modify: `src/lib/components/app-sidebar.svelte`
- Modify: `src/lib/components/app-header.svelte`

**Interfaces:**
- Produces: `safeRedirect(value: FormDataEntryValue | string | null, fallback: string): string`.
- Produces: authenticated layout data `{ user: App.Locals['user'] }` and login/logout actions.

- [ ] **Step 1: Write failing safe-redirect test**

Assert `/transaksi?id=1` passes; `https://evil.test`, `//evil.test`, malformed input, and missing input return `/dashboard`.

- [ ] **Step 2: Run test and verify failure**

Run: `bun src/lib/server/forms.test.ts`
Expected: FAIL because `safeRedirect` does not exist.

- [ ] **Step 3: Implement parser and auth server routes**

Guard `(app)` in layout server using `locals.user`; login uses Better Auth email/password API; logout ends session; authenticated login requests redirect to dashboard.

- [ ] **Step 4: Connect session identity to layout UI**

Replace hard-coded admin name/email, add logout form, and preserve mobile/sidebar behavior.

- [ ] **Step 5: Verify auth behavior**

Run: `bun src/lib/server/forms.test.ts && bun run check`
Expected: `forms: ok`, 0 errors/warnings. Manual: anonymous `/dashboard` redirects to login; seeded admin logs in and out.

- [ ] **Step 6: Commit**

```bash
git add src/lib/server/forms* src/routes/login "src/routes/(app)/+layout.server.ts" "src/routes/(app)/+layout.svelte" src/lib/components/app-{sidebar,header}.svelte
git commit -m "feat: protect app routes with authentication"
```

### Task 3: Inventory Persistence

**Files:**
- Create: `src/lib/server/services/inventory.ts`
- Create: `src/lib/server/services/inventory.test.ts`
- Create/Modify: `src/routes/(app)/inventaris/**/+page.server.ts`
- Modify: `src/routes/(app)/inventaris/**/+page.svelte`

**Interfaces:**
- Produces: `listProducts()`, `getProduct(id)`, `createProduct(input, actorId)`, `updateProduct(id, input, actorId)`, `adjustStock(input, actorId)`, `updateUnit(input, actorId)`, `archiveProduct(id, actorId)`.
- Produces DB-backed product view models compatible with existing `InventoryProduct`, `ProductVariant`, `ProductUnit`, `InventoryActivity` UI fields.

- [ ] **Step 1: Write failing inventory service test**

Test create/update product with variants, variant-combination SKU uniqueness, positive/negative quantity movement, malformed/negative adjustment rejection, unit update, archive, and computed availability/status.

- [ ] **Step 2: Run test and verify failure**

Run: `bun src/lib/server/services/inventory.test.ts`
Expected: FAIL because service does not exist.

- [ ] **Step 3: Implement inventory service**

Derive quantity stock from movements and unit stock from non-archived units. Return existing page shapes; throw typed domain errors for invalid operations.

- [ ] **Step 4: Add inventory server loads/actions**

Parse only names, IDs, attributes, prices, thresholds, movement reason/quantity, unit condition/location. Resolve all product/variant facts from DB.

- [ ] **Step 5: Replace inventory mock imports and local success mutations**

Use `data` and native forms/action results; retain existing interactions and toast only after successful action response.

- [ ] **Step 6: Verify inventory slice**

Run: `bun src/lib/server/services/inventory.test.ts && bun run test:variants && bun run check`
Expected: both tests print `ok`; Svelte check clean. Manual CRUD survives refresh.

- [ ] **Step 7: Commit**

```bash
git add src/lib/server/services/inventory* "src/routes/(app)/inventaris"
git commit -m "feat: persist inventory operations"
```

### Task 4: Customer Persistence

**Files:**
- Create: `src/lib/server/services/customers.ts`
- Create: `src/lib/server/services/customers.test.ts`
- Create/Modify: `src/routes/(app)/pelanggan/**/+page.server.ts`
- Modify: `src/routes/(app)/pelanggan/**/+page.svelte`
- Modify: `src/lib/components/customer-form.svelte`

**Interfaces:**
- Produces: `listCustomers()`, `getCustomer(id)`, `createCustomer(input, actorId)`, `updateCustomer(id, input, actorId)`, `setCustomerStatus(id, status, actorId)`, `getCustomerMetrics(id)`.

- [ ] **Step 1: Write failing customer service test**

Test required contact fields, unique non-empty identity number, unknown ID, create/update, block/unblock, and metrics excluding cancelled transactions/deposit.

- [ ] **Step 2: Run test and verify failure**

Run: `bun src/lib/server/services/customers.test.ts`
Expected: FAIL because service does not exist.

- [ ] **Step 3: Implement service, route loads, and actions**

Generate customer code server-side; trim optional identity to null; return 400/404/409 appropriately.

- [ ] **Step 4: Replace customer mock imports and browser-only mutations**

Bind forms to action data, persist notes/status edits, and render DB transaction history.

- [ ] **Step 5: Verify customer slice**

Run: `bun src/lib/server/services/customers.test.ts && bun run test:customers && bun run check`
Expected: tests print `ok`; check clean.

- [ ] **Step 6: Commit**

```bash
git add src/lib/server/services/customers* "src/routes/(app)/pelanggan" src/lib/components/customer-form.svelte
git commit -m "feat: persist customer management"
```

### Task 5: Reservation Persistence and Concurrent Availability

**Files:**
- Create: `src/lib/server/services/reservations.ts`
- Create: `src/lib/server/services/reservations.test.ts`
- Create/Modify: `src/routes/(app)/reservasi/**/+page.server.ts`
- Modify: `src/routes/(app)/reservasi/**/+page.svelte`
- Modify: `src/lib/components/reservation-form.svelte`
- Modify: `src/lib/reservations/calculation.ts`

**Interfaces:**
- Produces: `getAvailability(variantIds, startDate, returnDate, excludeReservationId?)`, `listReservations()`, `getReservation(id)`, `createReservation(input, actorId)`, `updateReservation(id, input, actorId)`, `transitionReservation(id, target, actorId)`.
- Consumes: inventory physical stock view and active rental rows.

- [ ] **Step 1: Write failing reservation integration test**

Test inclusive overlap; active/terminal statuses; blocked customer; invalid dates/JSON/unknown IDs; exclusion during edit; two concurrent requests for final item yield one success and one conflict with no overbooking.

- [ ] **Step 2: Run test and verify failure**

Run: `bun src/lib/server/services/reservations.test.ts`
Expected: FAIL because service does not exist.

- [ ] **Step 3: Implement locked availability and reservation transitions**

Lock affected variant rows in sorted ID order inside create/update/transition transactions. Re-read DB prices and customer status. Keep calculation module pure by passing datasets rather than importing mocks.

- [ ] **Step 4: Add server loads/actions and convert form inputs**

Dynamic item JSON contains only `variantId` and positive integer `quantity`; malformed input returns 400 without writes.

- [ ] **Step 5: Replace reservation mock imports**

Lists/details/forms use server data; status buttons submit named actions; converted/cancelled reservations disable editing.

- [ ] **Step 6: Verify reservation slice**

Run: `bun src/lib/server/services/reservations.test.ts && bun run test:reservations && bun run check`
Expected: concurrency and calculation tests pass; check clean.

- [ ] **Step 7: Commit**

```bash
git add src/lib/server/services/reservations* "src/routes/(app)/reservasi" src/lib/components/reservation-form.svelte src/lib/reservations/calculation.ts
git commit -m "feat: persist reservation scheduling"
```

### Task 6: Rental, Unit Allocation, and Payments

**Files:**
- Create: `src/lib/server/services/transactions.ts`
- Create: `src/lib/server/services/transactions.test.ts`
- Create/Modify: `src/routes/(app)/transaksi/**/+page.server.ts`
- Modify: `src/routes/(app)/transaksi/**/+page.svelte`

**Interfaces:**
- Produces: `listTransactions()`, `getTransaction(id)`, `createTransaction(input, actorId)`, `convertReservation(reservationId, actorId)`, `transitionTransaction(id, target, actorId)`, `assignUnits(transactionId, assignments, actorId)`, `recordPayment(input, actorId)`.
- Consumes: reservation availability/locking rules and inventory unit eligibility.

- [ ] **Step 1: Write failing transaction integration test**

Test server price reconstruction; blocked customer and malformed item rejection; full reservation conversion exactly once; assignment at `Siap diambil`; overlapping unit schedule rejected; disjoint schedule accepted; payment/deposit separation; rollback on any failed line.

- [ ] **Step 2: Run test and verify failure**

Run: `bun src/lib/server/services/transactions.test.ts`
Expected: FAIL because service does not exist.

- [ ] **Step 3: Implement transaction service**

Use sorted variant/unit locks. Derive effective `Terlambat` using `Asia/Jakarta`. Payment status uses rental-charge payments; deposit receipts remain collateral ledger entries.

- [ ] **Step 4: Add transaction server loads/actions**

Create, convert, assign, pickup/status, and payment actions accept IDs and user-entered amounts only; totals come from service.

- [ ] **Step 5: Replace transaction mock imports and fake toasts**

New transaction redirects to actual generated ID. Detail actions persist status/payment and reload authoritative data.

- [ ] **Step 6: Verify transaction slice**

Run: `bun src/lib/server/services/transactions.test.ts && bun run test:rentals && bun run check`
Expected: tests pass; check clean.

- [ ] **Step 7: Commit**

```bash
git add src/lib/server/services/transactions* "src/routes/(app)/transaksi"
git commit -m "feat: persist rentals and payments"
```

### Task 7: Mixed-Condition Returns

**Files:**
- Create: `src/lib/server/services/returns.ts`
- Create: `src/lib/server/services/returns.test.ts`
- Create/Modify: `src/routes/(app)/pengembalian/**/+page.server.ts`
- Modify: `src/routes/(app)/pengembalian/**/+page.svelte`

**Interfaces:**
- Produces: `listReturns()`, `getReturn(transactionId)`, `saveInspections(input, actorId)`, `finalizeReturn(input, actorId)`.
- Consumes: transaction, payment, inventory movement, unit, and maintenance tables.

- [ ] **Step 1: Write failing return integration test**

Test incremental saves; mixed buckets; quantities below/above rental rejected at finalization; manual fee requires reason; good stock remains physical; lost/irreparable quantity creates negative movement; damaged unit opens maintenance; deposit refund/excess due entries; double finalization rejected; full rollback on error.

- [ ] **Step 2: Run test and verify failure**

Run: `bun src/lib/server/services/returns.test.ts`
Expected: FAIL because service does not exist.

- [ ] **Step 3: Implement return service and atomic finalization**

Lock transaction, return, affected variants/units, and payment ledger. Recompute late fee and all totals from DB. Finalized return becomes immutable.

- [ ] **Step 4: Add return loads/actions and adapt mixed-bucket UI**

Submit rows with rental item/unit ID, allow-listed condition, integer quantity/fee, notes. Preserve draft after refresh.

- [ ] **Step 5: Remove return mock reads and verify**

Run: `bun src/lib/server/services/returns.test.ts && bun run test:returns && bun run check`
Expected: tests pass; check clean.

- [ ] **Step 6: Commit**

```bash
git add src/lib/server/services/returns* "src/routes/(app)/pengembalian"
git commit -m "feat: persist rental returns"
```

### Task 8: Maintenance Workflow

**Files:**
- Create: `src/lib/server/services/maintenance.ts`
- Create: `src/lib/server/services/maintenance.test.ts`
- Create/Modify: `src/routes/(app)/perawatan/**/+page.server.ts`
- Modify: `src/routes/(app)/perawatan/**/+page.svelte`

**Interfaces:**
- Produces: `listMaintenance()`, `getMaintenance(id)`, `updateMaintenance(input, actorId)`, `transitionMaintenance(id, target, actorId)`.
- Consumes: return-created records, units, inventory movements.

- [ ] **Step 1: Write failing maintenance test**

Test valid/invalid transitions, negative costs and unknown IDs, completion requiring action/location/assignee, repaired quantity positive movement exactly once, unit condition reset to good, irreparable unit remains unavailable, and terminal transition replay rejection.

- [ ] **Step 2: Run test and verify failure**

Run: `bun src/lib/server/services/maintenance.test.ts`
Expected: FAIL because service does not exist.

- [ ] **Step 3: Implement maintenance service and route actions**

Complete/irreparable operations lock record and stock target, then update lifecycle and inventory atomically.

- [ ] **Step 4: Replace maintenance mock imports and fake mutations**

Forms submit named actions; list/detail render DB state and authoritative costs.

- [ ] **Step 5: Verify maintenance slice**

Run: `bun src/lib/server/services/maintenance.test.ts && bun run test:maintenance && bun run check`
Expected: tests pass; check clean.

- [ ] **Step 6: Commit**

```bash
git add src/lib/server/services/maintenance* "src/routes/(app)/perawatan"
git commit -m "feat: persist maintenance workflow"
```

### Task 9: Dashboard, Reports, and CSV Export

**Files:**
- Create: `src/lib/server/services/reports.ts`
- Create: `src/lib/server/services/reports.test.ts`
- Create: `src/routes/(app)/dashboard/+page.server.ts`
- Create: `src/routes/(app)/laporan/+page.server.ts`
- Create: `src/routes/(app)/laporan/export/+server.ts`
- Modify: `src/routes/(app)/dashboard/+page.svelte`
- Modify: `src/routes/(app)/laporan/+page.svelte`

**Interfaces:**
- Produces: `getDashboard()`, `getReport(period)`, `reportCsv(period)`.
- Consumes: all completed business-domain tables.

- [ ] **Step 1: Write failing reporting test**

Test allow-listed periods; `Asia/Jakarta` boundaries; completion-date attribution; revenue includes rental after discount plus finalized fees; excludes deposit/refund/cancelled transaction; CSV quotes commas/quotes/newlines.

- [ ] **Step 2: Run test and verify failure**

Run: `bun src/lib/server/services/reports.test.ts`
Expected: FAIL because service does not exist.

- [ ] **Step 3: Implement SQL aggregate service and CSV endpoint**

Use DB aggregates, not whole-table loading. CSV endpoint requires session and returns attachment headers.

- [ ] **Step 4: Replace hard-coded dashboard and report mock data**

Period selection uses URL query; export points to endpoint; empty states remain usable.

- [ ] **Step 5: Verify reporting slice**

Run: `bun src/lib/server/services/reports.test.ts && bun run test:reports && bun run check`
Expected: tests pass; check clean.

- [ ] **Step 6: Commit**

```bash
git add src/lib/server/services/reports* "src/routes/(app)/dashboard" "src/routes/(app)/laporan"
git commit -m "feat: derive dashboard and reports from database"
```

### Task 10: Remove Mock Runtime and End-to-End Verification

**Files:**
- Delete: `src/lib/inventory/mock-data.ts`
- Delete: `src/lib/customers/mock-data.ts`
- Delete: `src/lib/reservations/mock-data.ts`
- Delete: `src/lib/transactions/mock-data.ts`
- Delete: `src/lib/returns/mock-data.ts`
- Delete: `src/lib/maintenance/mock-data.ts`
- Delete: `src/lib/reports/mock-data.ts`
- Modify: pure tests that imported fixtures to define local fixtures instead
- Modify: `README.md`
- Modify: `package.json`

**Interfaces:**
- Consumes: every previous service and route.
- Produces: mock-free runtime, documented setup, one `test` command covering pure and DB checks.

- [ ] **Step 1: Prove no runtime mock dependency remains**

Run: `rg "mock-data|MOCK|secara mock|versi backend" src --glob '!*.test.ts'`
Expected before cleanup: matches identify remaining work; after cleanup: no matches.

- [ ] **Step 2: Delete mock modules and localize pure-test fixtures**

Keep domain types/calculations. Remove obsolete aliases/imports and disabled “backend later” copy.

- [ ] **Step 3: Document exact local setup and destructive reset**

README covers env values, migration, guarded reset, seed admin, dev server, tests, and production warning.

- [ ] **Step 4: Run complete automated verification**

Run: `bun run test && bun run check && bun run lint && bun run build`
Expected: every test passes; 0 Svelte diagnostics; Prettier/ESLint clean; production build succeeds.

- [ ] **Step 5: Run clean-database smoke path**

Reset and seed; login; create customer/product; reserve; convert; assign/pick up; record payment; return mixed good/damaged; complete maintenance; verify dashboard/report and CSV; refresh after each mutation.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "chore: complete database-backed rental workflow"
```

## Self-Review Result

- Spec coverage: schema, seed, auth, every route domain, concurrency, return/maintenance side effects, reports, cleanup, and verification mapped to Tasks 1–10.
- Type consistency: downstream services consume named tables/services established earlier; no generic repository layer.
- Review focus: all five high-risk cases have explicit tests in owning tasks.
- Proportion: plan states interfaces/assertions and leaves bodies to implementer.
