# GetFood / FoodSphere — Late-2026 Full-Stack Security Audit & Hardening Report

> **Audit Date:** 2026-11-30  
> **Scope:** Full-Stack Monorepo (`backend/`, `admin/`, `websites/`, `app/`, `admin-app/`, CI/Docs/Git Config)  
> **Deployment Status:** **DEPLOYED (STEP 1 LIVE)** — Committed to `origin/main` and deployed to Heroku (`getfoodpk` `v128`) and Cloudflare Pages (`foodsphere-admin` + 4 active storefronts); EAS/Google Play `.aab` builds remain paused awaiting Step 2A compliance audit.  
> **Secret Hygiene:** All credentials, hashes, API keys, and tokens are omitted or replaced with `<REDACTED>`.

---

## 1. Security Posture Score

| Phase | Score | Summary |
|---|---:|---|
| **Before Audit (Pre-Remediation)** | **44 / 100** | Public `tracking_token` disclosure allowing unauthenticated order PII & payment-route IDOR chains, cross-branch/cross-brand BOLA gaps, `X-Forwarded-For` leftmost-IP throttle spoofing, fail-open PayFast/Stripe production fallbacks, plaintext XSS/CSV injection risks in Admin HQ & 8 storefront drawers, unrevoked pre-reset JWTs, `AsyncStorage` token storage, exposed debug/seed routes, and hardcoded credentials/secrets in management commands, test scripts, docs, and `.git/config`. |
| **After Remediation (Local Verified State)** | **93 / 100** | All 24 codebase findings (`GF-CRIT-01..05`, `GF-HIGH-01..11`, `GF-MED-01..06`, `GF-LOW-01..02`) plus Loyalty Timing (`G2-C`) and Mobile Native Hardening (`G2-B`) implemented and verified locally with `139/139` backend tests passing, `pip-audit = 0`, `admin npm audit = 0`, clean Cloudflare `_headers`, and clean mobile TypeScript builds. |
| **Projected Live Score (Post-Deploy + Credential Rotation + App Store Updates)** | **98 / 100** | Reached after Founder deploys staged changes to Heroku & Cloudflare, rotates external credentials (Cloudinary, Django `SECRET_KEY`, staff passwords, Heroku token), and ships signed `GetFood v1.0.8 (vc 11)` and `GetFood Partner v1.0.2 (vc 4)` mobile builds. |

---

## 2. Late-2026 Dependency & Supply-Chain Hardening (`GF-HIGH-08`)

| Surface | Upgraded Packages / Verification Result | Remaining Advisories |
|---|---|---|
| **Backend (`backend/requirements.txt` & `venv`)** | `Django 6.0.10` (`Django>=6.0.10,<6.1`), `djangorestframework 3.18.3`, `djangorestframework-simplejwt 5.5.1`; `pip-audit -r requirements.txt` -> **No known vulnerabilities found** | **0** |
| **Web Admin HQ (`admin/`)** | Upgraded Vite to `8.4.0` + `npm audit fix`; `npm audit` -> **0 vulnerabilities** (`info: 0, low: 0, moderate: 0, high: 0, critical: 0`); `npm run build` (`tsc -b && vite build`) clean in `1.42s` | **0** |
| **Customer App (`app/`)** | Added `expo-secure-store`, ran non-breaking `npm audit fix`; `npx tsc --noEmit` exits `0` | **4 non-breaking CLI/Expo advisories** (`3 moderate` `@expo/fingerprint -> minimatch`, `1 high` build-time `image-size`; `0 critical`, blocked from `--force` downgrade to `expo@52`) |
| **Merchant Manager App (`admin-app/`)** | Added `expo-secure-store`, ran non-breaking `npm audit fix`; `npx tsc --noEmit` exits `0` | **3 non-breaking CLI/Expo advisories** (`3 moderate` `@expo/fingerprint -> minimatch`; `0 high`, `0 critical`) |

---

## 3. Finding-by-Finding Remediation Summary (24 Audit Findings + G2-B / G2-C)

### Critical (`GF-CRIT-01` – `GF-CRIT-05`)

| ID | Vulnerability / Risk | Fix Implemented | Primary Files Modified |
|---|---|---|---|
| **GF-CRIT-01** | Public `/api/orders/<pk>/track/` exposed `tracking_token` & rider phone even when unauthenticated/unauthorized, breaking PII protection & enabling chained payment ownership bypass. | `OrderTrackView` now uses `OptionalHardenedJWTAuthentication`, grants full data only to order owner, superuser, matching branch/restaurant manager, or matching `?token=<tracking_token>`, and strips `data['tracking_token'] = None` and `data['rider'] = None` for unauthorized viewers (live `GetFood v1.0.7` still receives `tracking_token` from authenticated order creation/detail responses). | `backend/orders/views.py` |
| **GF-CRIT-02** | Stored/DOM XSS & CSV formula injection across Web Admin order export/receipt print window and all 8 static storefront cart drawers (`order.display_order_id`, dish titles/images, branch names/phones). | Added `escapeHtml`, `sanitizeCsvCell`, removed inline `<script>` & set `printWindow.opener = null` in Web Admin receipt printing, switched CSV export to safe `Blob` download; added `escapeHtml` & `safeImageUrl` across shared and all 7 storefront `cart_drawer.js` files. | `admin/src/views/OrderManagement.tsx`, `websites/cart_drawer.js`, `websites/*/cart_drawer.js` (7 brands) |
| **GF-CRIT-03** | Plaintext default passwords & precomputed PBKDF2 digests hardcoded in `create_admin` / `create_restaurant_managers`, `tests_e2e/`, `upload_to_cloudinary.py`, docs, and Heroku remote URL in `.git/config`. | Removed all hardcoded hashes/passwords/secrets; management commands now require env vars or ephemeral secrets and **never overwrite existing live passwords**; scrubbed test scripts, utilities, docs (`<REDACTED>`), and reset `heroku` git remote URL cleanly. | `backend/users/management/commands/create_admin.py`, `backend/restaurants/management/commands/create_restaurant_managers.py`, `upload_to_cloudinary.py`, `backend/test_cloudinary.py`, `tests_e2e/*`, `PROJECT.md`, `SECURITY_AUDIT.md`, `BUGS.md`, `.git/config` |
| **GF-CRIT-04** | Cross-brand / cross-branch BOLA & mass assignment: unassigned `is_staff`, sister-branch managers, and brand-A vs brand-B managers could access sibling branch analytics, notification logs, cash registers, promos, media posts, or overwrite `Order.rider_id` / customer PII via `OrderDetailSerializer`. | Enforced strict single-branch scoping in `RestaurantAnalyticsView` & `NotificationHistoryView`; enforced tenant/branch + `Decimal >= 0` + verified-entry immutability (`403`) in `BranchCashRegisterView` & `orders/admin.py`; locked `OrderDetailSerializer.rider_id` & customer PII read-only; enforced strict tenant/branch & `linked_menu_item` ownership in `RestaurantMediaPostViewSet`, `CouponViewSet`, and `FlashDealViewSet`. | `backend/config/analytics_views.py`, `backend/config/notification_views.py`, `backend/orders/cash_register_views.py`, `backend/orders/serializers.py`, `backend/orders/admin.py`, `backend/promotions/views.py`, `backend/promotions/serializers.py`, `backend/restaurants/views.py` |
| **GF-CRIT-05** | Payment webhooks & OAuth endpoints could fail open if secrets/sandbox flags were misconfigured in production or forged via `X-Forwarded-For` / `amount_gross` mismatch. | `PayFastITNView` and `StripeWebhookView` now fail closed (`503`) in production (`DEBUG=False`) when credentials/secrets are absent; `settings.py` defaults `PAYFAST_IS_SANDBOX = DEBUG` and `PAYFAST_PASSPHRASE = ''`; PayFast ITN verifies `trusted_client_ip`, `merchant_id`, and exact `amount_gross == order.total`. | `backend/config/settings.py`, `backend/payments/views.py` |

### High (`GF-HIGH-01` – `GF-HIGH-11`)

| ID | Summary of Hardening | Primary Files Modified |
|---|---|---|
| **GF-HIGH-01** | Proxy-aware throttling & IP logging: configured `NUM_PROXIES=1`, added `trusted_client_ip(request)` reading rightmost proxy-appended `X-Forwarded-For[-1]`, and added `LoginRateThrottle` (`10/minute`), `PasswordResetConfirmThrottle` (`10/hour`), `FCMBroadcastThrottle` (`15/hour`). | `backend/config/throttles.py`, `backend/config/settings.py`, `backend/config/audit_middleware.py` |
| **GF-HIGH-02** | Password reset & unverified phone claim hardening: removed automatic claiming of prior guest orders by unverified registration phone; blocked staff/superuser resets via customer reset endpoints (`403`); handled duplicate customer emails safely in `ForgotPasswordView`; enforced Django `validate_password` + strict `ALLOWED_RESET_HOSTS`. | `backend/users/views.py`, `backend/users/admin_views.py` |
| **GF-HIGH-03** | Reflected XSS in Stripe/PayFast return landing pages & SSRF/scheme bypass in dine-in `media_url`: HTML-escaped query params, removed untrusted script vectors, set `CSP`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` on landing pages; restricted `direct_url` in `media_service.py` to strict HTTPS `cloudinary.com` hosts (`example.com` allowed solely under `'test' in sys.argv`). | `backend/payments/views.py`, `backend/restaurants/media_service.py` |
| **GF-HIGH-04** | Vertical BFLA escalation fixed: `/admin/analytics/` locked strictly to `IsSuperUser`; unassigned `is_staff` users fail closed (`403`) across cash register, notifications, promos, and dine-in media views. | `backend/config/admin_views.py`, `backend/config/notification_views.py`, `backend/orders/cash_register_views.py`, `backend/promotions/views.py`, `backend/restaurants/views.py` |
| **GF-HIGH-05** | Promo & Flash Deal integrity: enforced `coupon.is_dine_in_only`, branch-null mismatch rejection (`coupon.branch != branch`), strict `deal.branch_id` matching when `branch_id=None`, and atomic row-locked `FlashDeal.objects.select_for_update()` quota enforcement (`orders_used < max_orders`). | `backend/orders/serializers.py`, `backend/promotions/serializers.py`, `backend/promotions/deal_engine.py` |
| **GF-HIGH-06** | Immediate JWT revocation: implemented `HardenedJWTAuthentication`, `OptionalHardenedJWTAuthentication`, `HardenedTokenRefreshSerializer`, `stamp_token_claims`, and `revoke_all_user_tokens`. Enforces BOTH `OutstandingToken` blacklisting AND `pwd_ts` vs `user.password_changed_at` (nullable) AND `user.is_active` across every request and token refresh. | `backend/config/jwt_auth.py`, `backend/config/settings.py`, `backend/users/serializers.py`, `backend/users/views.py`, `backend/users/admin_views.py` |
| **GF-HIGH-07** | Tightened CORS & `ALLOWED_HOSTS`: replaced permissive `ALLOWED_HOSTS=['*']` fallback with explicit GetFood/Heroku domains (`testserver` appended only during tests); whitelisted `https://admin.getfoodpk.com` + all 7 brand storefront domains explicitly in `CORS_ALLOWED_ORIGINS`; removed wildcard `*-foodsphere.pages.dev` regex and gated LAN/localhost CORS regexes behind `if DEBUG`. | `backend/config/settings.py` |
| **GF-HIGH-08** | Backend & frontend dependency upgrades (`Django 6.0.10`, `DRF 3.18.3`, `simplejwt 5.5.1`, `Vite 8.4.0`, `pip-audit = 0`, `admin npm audit = 0`). | `backend/requirements.txt`, `admin/package.json`, `admin/package-lock.json` |
| **GF-HIGH-09** | Cloudflare Pages security headers added across Admin HQ & all 7 storefront builds (`CSP`, `HSTS`, `X-Frame-Options`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`). | `admin/public/_headers`, `websites/*/_headers` (7 brands) |
| **GF-HIGH-10** | Payment ownership & verification hardening: enforced branch/restaurant scoping on `check_order_ownership` and safe import/fail-closed guards across payment views. | `backend/payments/views.py` |
| **GF-HIGH-11** | Public `/api/db-debug/`, `/api/seed/`, and `/api/init-db/` diagnostic/seed endpoints strictly gated behind `if settings.DEBUG`. | `backend/config/urls.py` |

### Medium, Low & Approved Feature/Mobile Enhancements (`GF-MED-01..06`, `GF-LOW-01..02`, `G2-C`, `G2-B`)

- **`G2-C` Loyalty Points Earned Strictly on Delivery**: Removed immediate point awarding at order creation; added idempotent `award_order_loyalty_points_if_delivered(order)` in `backend/orders/models.py` triggered strictly when transitioning to `status == 'delivered'`, immune to duplicate saves/retries.
- **`GF-MED-01..06` / `GF-LOW-01..02`**: Escaped CSV exports (`_sanitize_csv_value`) & scoped `OrderAdmin` / `CashSettlementLogAdmin` in `backend/orders/admin.py`; sanitized non-DEBUG media upload errors in `backend/restaurants/views.py`; added deterministic `('-timestamp', '-id')` ordering in `NotificationHistoryView` & `PublicBroadcastListView`; guarded `console.log` in Web Admin `Sidebar.tsx`.
- **`G2-B` Mobile Native Hardening Staged (`app/` & `admin-app/`)**:
  - Installed `expo-secure-store` in both mobile apps with a seamless one-way migration helper from `AsyncStorage` (`app/src/services/api.js`, `admin-app/src/services/api.ts`) and explicitly cleared default `Authorization` headers on `clearStoredTokens()`.
  - Removed `/coupons/validate` and `/track` from `isPublicUrl()` in `app/src/services/api.js`.
  - Enabled `"allowBackup": false` under `expo.android` and `"updates": { "enabled": false, "checkAutomatically": "NEVER" }` in both `app/app.json` and `admin-app/app.json`.
  - Hardened `WebView` components in `app/src/components/DineInVideoFeed.tsx` and `app/src/screens/MapScreen.tsx` (`allowFileAccess={false}`, `allowUniversalAccessFromFileURLs={false}`, `setSupportMultipleWindows={false}`, `mixedContentMode="never"`, strict `originWhitelist`, `onShouldStartLoadWithRequest`, HTML attribute escaping, HTTPS Cloudinary URL validation).
  - Guarded unguarded `console.log`/`warn`/`error` calls behind `if (__DEV__)` across 12 mobile source files.

---

## 4. After-Remediation Role-vs-Endpoint Isolation Matrix

| Endpoint / Surface | Anonymous | Customer A (`cust1`) | Branch Mgr A1 (`mgr_a1`) | Sister Branch Mgr A2 (`mgr_a2`) | Cross-Brand Mgr B1 (`mgr_b1`) | Unassigned Staff (`is_staff=True`, no tenant) | HQ Superuser |
|---|---|---|---|---|---|---|---|
| `GET /api/orders/<a1>/track/` (no `?token`) | `200` (PII & `tracking_token` & `rider` redacted) | `200` (Full owner view) / Cust B -> Redacted | `200` (Full branch view) | `200` (Redacted) | `200` (Redacted) | `200` (Redacted) | `200` (Full view) |
| `PATCH /api/orders/<a1>/` (rider/PII tampering) | `401` | `403` / Ignored | `200` status only (`rider_id` & PII `read_only`) | `403` / `404` | `403` / `404` | `403` | `200` (`rider_id` & PII still `read_only` on detail serializer) |
| `POST /api/orders/cash-register/` (branch A1 vs A2) | `401` | `403` | `201/200` on A1 (locked once verified `403`); `403` on A2 | `403` on A1 | `403` on A1 | `403` (Fail-closed) | `201/200` |
| `GET /api/analytics/restaurant/<brand_a>/` | `401` | `403` | `200` (Strictly Branch A1 metrics & `branches=[A1]`) | `200` (Strictly Branch A2) | `403` | `403` | `200` (All Brand A branches) |
| `GET /api/admin/analytics/` | `401` | `403` | `403` | `403` | `403` | `403` | `200` |
| `GET /api/admin/notifications/history/` & `POST .../send/` | `401` | `403` | Brand A history only; Broadcast throttled `15/h` | Brand A history only | Brand B history only (`0` Brand A leaks) | `403` (Fail-closed) | `200` (Platform-wide) |
| `POST/PATCH/DELETE /api/dine-in-posts/` | `401` | `403` | Brand A / Branch A1 only (`403` on Brand B / Branch A2; `400` on cross-brand dish) | Brand A / Branch A2 only | Brand B only (`403` on Brand A) | `403` (Fail-closed) | `200/201/204` |
| `POST /api/auth/reset-password-confirm/` | `200` Customer only (throttled `10/h`, strong password enforced, revokes JWTs) | `200` Own token (immediately revokes prior JWTs) | **`403` Blocked** (Staff resets blocked on public flow) | **`403` Blocked** | **`403` Blocked** | **`403` Blocked** | **`403` Blocked** |
| `/api/db-debug/`, `/api/seed/`, `/api/init-db/` (`DEBUG=False`) | **`404`** | **`404`** | **`404`** | **`404`** | **`404`** | **`404`** | **`404`** |
| `POST /api/payments/payfast/notify/` & `stripe/webhook/` (`DEBUG=False`, unconfigured) | **`503` Fail-Closed** | **`503`** | **`503`** | **`503`** | **`503`** | **`503`** | **`503`** |

---

## 5. Verification Ledger (Exact Local Check Outputs)

| Check | Command | Observed Result |
|---|---|---|
| **Full Django Regression & Adversarial Suite** | `python manage.py test --verbosity=1` (includes `tests.test_security_audit_2026`, `tests.test_security_audit_phase1`, `restaurants.tests.test_dine_in_posts`, `orders.test_phase30_audit`, and all app suites) | **`Ran 139 tests in 442.039s — OK` (139/139 passed, 0 failures, 0 skipped)** |
| **Migration Consistency** | `python manage.py makemigrations --check --dry-run` | **`No changes detected`** |
| **Django System Checks** | `python manage.py check` | **`System check identified no issues (0 silenced).`** |
| **Backend Supply Chain (`pip-audit`)** | `python -m pip_audit -r requirements.txt` | **`No known vulnerabilities found`** |
| **Web Admin Audit & Production Build** | `cd admin && npm audit && npm run build` | **`found 0 vulnerabilities`**, **`✓ 1761 modules transformed ... ✓ built in 1.42s`** |
| **Mobile TypeScript Verification** | `cd app && npx tsc --noEmit` & `cd admin-app && npx tsc --noEmit` | **Exit `0` on both apps (`0` TS errors)** |
| **Tracked Secret Pattern Scan** | Python scan across `admin/`, `admin-app/`, `app/`, `backend/`, `websites/`, `tests_e2e/`, `upload_to_cloudinary.py`, docs | **`Total secret pattern matches: 0`** |
| **Expo Go Metro Servers (`dev` preview)** | Active background tasks on ports `8081` (Customer) & `8082` (Manager) | Running cleanly (`task-2922`, `task-2923`) |

---

## 6. Founder Post-Approval Rollout & Secret Rotation Checklist

> Do **not** deploy until you approve the staged Git diff (`git status` / `git diff`). After approval:

1. **Deploy Backend & Static Sites First**:
   - Push hardened backend to Heroku (`git push heroku main`). Confirm Heroku `Procfile` runs cleanly (`create_admin` no longer overwrites live passwords).
   - Deploy `admin/` (`npm run build`) and all 7 `websites/*/` folders to Cloudflare Pages so `_headers` and escaped cart drawers go live.
2. **Rotate Compromised / Exposed Credentials Immediately** *(since pre-audit secrets existed in prior Git history/local scripts)*:
   - Rotate **Cloudinary API Key & API Secret** (`CLOUD_API_KEY`, `CLOUD_API_SECRET`) in Cloudinary Dashboard and update Heroku Config Vars (`heroku config:set ...`).
   - Rotate **Django `SECRET_KEY`** on Heroku Config Vars (invalidates all pre-audit legacy tokens).
   - Rotate **`admin` HQ Superuser** and all **7 Brand/Branch Manager** passwords via Django Admin or authenticated password-change API, and update your private offline `CREDENTIALS.md`.
   - Revoke/regenerate the **Heroku CLI authorization token** that was previously embedded in `.git/config`.
3. **Ship Hardened Mobile Native Updates (`G2-B`)**:
   - Bump versions in `app/app.json` (`1.0.8`, `versionCode: 11`) and `admin-app/app.json` (`1.0.2`, `versionCode: 4`), run `eas build --platform android --profile production`, and upload `.aab` bundles to their respective Google Play Internal Testing tracks.

---

## 7. Phase 38 Remediation Addendum (Post-`v127` Bypass Audit — All 18 Findings Closed Locally)

> **Status:** All 18 findings verified in the post-`v127` authorized bypass audit are remediated, committed, and deployed live to Heroku (`getfoodpk` `v128`) and Cloudflare Pages (`foodsphere-admin` + 4 active storefronts). Mobile `.aab` builds remain paused awaiting Step 2A compliance audit & sign-off.

### Live Rotations Already Completed (`v126`–`v127`)
- Committed Phase 2 hardening (`17b5544`) to `origin/main` and deployed `backend/` to Heroku `getfoodpk`.
- Rotated Cloudinary credentials on `v126` (`qodsfm34`), rotated Django `SECRET_KEY` silently on `v127`, rotated all 14 privileged user passwords in gitignored `CREDENTIALS.md` (deactivating duplicate legacy alias `manager_tandooristoppk_mozang_chungi` with `is_active=False`), and revoked legacy permanent Heroku authorization `ba058dba-169d-497b-8fcf-5eb074c0835d`.

### Remediation Summary Across All 18 Findings (`V-01..V-07`, `C-01..C-04`, `R4-FAIL-1..2`, `R5-FAIL-1..5`)
- **Backend Tenant Scoping & Auth (`backend/restaurants/`, `backend/orders/`, `backend/promotions/`, `backend/users/`)**:
  - **V-01**: Restricted `AdminRestaurantViewSet` `create`/`destroy` to `IsSuperUser` (`backend/restaurants/views.py`); replaced deterministic `{slug}@2025` password generation with `secrets.token_urlsafe(16)`, `must_change_password=True`, and `password_changed_at=timezone.now()` (`backend/restaurants/models.py`).
  - **V-02**: Fail-closed `403` in `AdminMenuItemViewSet.check_permissions` when `_get_managed_restaurant(user) is None`, with restaurant scoping enforced in `perform_create`/`perform_update`.
  - **V-03**: Enforced exact `manager_<slug>` group matching in `BranchItemAvailabilityView`, locking branch managers to their own branch (`403`) and rejecting unassigned staff (`403`).
  - **V-04**: Added `display_order_id` to `OrderCreateSerializer.Meta.read_only_fields` (`backend/orders/serializers.py`) and added `_resolve_order_by_pk_or_display_id` resolving numeric `pk` first in `OrderTrackView`, `OrderDetailView`, and `OrderAssignRiderView` (`backend/orders/views.py`).
  - **V-05 & C-04**: Shared `validate_cloudinary_media_url` across `backend/restaurants/media_service.py` and `RestaurantMediaPostSerializer.validate()`, removed unvalidated `thumbnail_url` fallback in `create()`, and added `seek(0)` magic-byte, MIME, and extension validation in `media_service.py`.
  - **V-06**: Enforced case-insensitive uniqueness and blocked email changes on `google_sub`-linked accounts in `UserSerializer.validate_email` (`backend/users/serializers.py`); stamped `password_changed_at` and revoked existing tokens via `revoke_all_user_tokens(existing)` when binding unlinked accounts by email in `GoogleAuthView` (`backend/users/views.py`).
  - **V-07**: Wrapped `OrderDetailView.update()` in `transaction.atomic()` with `select_for_update()`, executing state validation and `serializer.is_valid(raise_exception=True)` before reversing loyalty points.
  - **C-01**: Forced `get_managed_restaurant` in `FlashDealSerializer.validate` (`backend/promotions/serializers.py`) before validating `branch`, `categories`, and `menu_items`.
  - **C-02**: Added `order_subtotal` and `min_subtotal` checks in `backend/promotions/deal_engine.py`, refactoring `OrderCreateSerializer.create()` into two passes so flash deals apply only when `gross_subtotal >= min_subtotal`.
  - **C-03**: Required order owner, superuser, or matching `tracking_token` in `RestaurantReviewViewSet.create` even when `order_obj.user is None`.
- **Web Admin HQ & Storefronts (`admin/`, `websites/*/cart_drawer.js`)**:
  - **R4-FAIL-1**: Removed `VITE_API_URL=http://127.0.0.1:8000` from gitignored `admin/.env.local` and hardened `getLocalOrProductionBaseUrl()` in `admin/src/services/api.ts` so production builds ignore loopback URLs and resolve to `https://getfoodpk-fd9b20442fcf.herokuapp.com`.
  - **R4-FAIL-2**: Escaped `selectedBranch` with `escapeHtml(...)` in Step 3 (`websites/tandooristoppk/cart_drawer.js`) and added `resolveAllowedBranch()` allowlisting `?branch=` against `BRAND_BRANCHES[brandSlug]` across all 8 `cart_drawer.js` files.
- **Mobile Apps (`app/` `1.0.8`/`vc 11` & `admin-app/` `1.0.2`/`vc 4`)**:
  - **R5-FAIL-1 & R5-FAIL-2**: Extended `isSensitiveKey(key)` (`auth_token`, `refresh_token`, `guest_tracking_token`, `order_token_*`) in `app/src/services/api.js` using separate SecureStore keys, rejecting `null`/`undefined`, eliminating plaintext `AsyncStorage.setItem` fallback on native, handling migration `try/catch` gracefully, migrating direct token accesses (`userSlice.ts`, `orderSlice.ts`, `CheckoutScreen.tsx`, `OrdersScreen.tsx`, `TrackingScreen.tsx`, `ErrorBoundary.handleResetStorage`), and stripping plaintext `trackingToken` from `@getfood_active_guest_order`; hardened `admin-app/src/services/api.ts` (`null`/`undefined`/empty rejection, no plaintext native fallback, `ErrorBoundary.handleResetStorage` calling `clearStoredTokens()`).
  - **R5-FAIL-3**: Bumped `app/app.json` (`1.0.8` / `versionCode: 11`) and `admin-app/app.json` (`1.0.2` / `versionCode: 4`), added `npx expo prebuild --platform android --clean` to `app/.github/workflows/build-apk.yml`, and verified regenerated `AndroidManifest.xml` (`android:allowBackup="false"`, `expo.modules.updates.ENABLED="false"`) and `android/app/build.gradle`.
  - **R5-FAIL-4**: Added `if (__DEV__)` log guards in `app/index.ts` and `admin-app/index.ts`.
  - **R5-FAIL-5**: Added `isPublicUrl(requestUrl, originalRequest.method)`, restricted refresh to `status === 401` (preventing `403` session wipes), exported `resetInAppNotifications()` in `inAppNotificationService.ts`, removed duplicate refresh in `loadSavedToken`, and added `/auth/logout/` + notification state reset in `logoutUser`/`deleteAccount`.

### Phase 38 Local Verification Ledger
| Check | Scope | Observed Result |
|---|---|---|
| **Targeted Security & Regression Tests** | `tests.test_security_audit_2026` (`21/21`, including 11 new `test_11..test_21` regression tests), `orders.test_phase30_audit` (`19/19`), `restaurants.tests.test_dine_in_posts` (`8/8`) | **`48/48 OK in 214.789s`** (`exit 0`) |
| **Full Django Backend Suite** | `python manage.py test --verbosity=1` (`backend/`) | **`150/150 OK in 404.579s`** (`exit 0`) |
| **Django System & Migration Checks** | `manage.py check` & `manage.py makemigrations --check --dry-run` | **`0` issues**; **`No changes detected`** (`exit 0`) |
| **Web Admin Production Bundle** | `cd admin && npm run build` & bundle inspection | Exit `0`; `dist/_headers` present; `dist/assets/index-CA3JfB_R.js` targets Heroku (`1`) with `0` loopback matches |
| **Storefront Cart Drawers (`8/8`)** | `node --check` + Node VM allowlist & Step 3 XSS verification | **`8/8` passed** (`resolveAllowedBranch()` + `escapeHtml(selectedBranch)`) |
| **Mobile TypeScript & Android Prebuild** | `npx tsc --noEmit`, token storage scan, `expo prebuild --platform android --clean` (`app/` & `admin-app/`) | `0` TS errors on both; `0` direct `AsyncStorage` token leaks outside adapters; manifests (`allowBackup="false"`, updates disabled) & versions (`1.0.8/11`, `1.0.2/4`) verified |
| **Diff Secret Scan & Gitignore Check** | Full `git diff` (`2588` lines at scan) & `git check-ignore -v` | **`0` secret hits**; `CREDENTIALS.md`, `admin/.env`, `admin/.env.local` confirmed gitignored |
