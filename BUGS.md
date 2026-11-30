# 🐛 BUGS.md — GetFood Platform Bug Log

## Resolved Bugs Log

### Bug #48: Phase 33 End-to-End Order Lifecycle, Pickup/Tracking State Isolation, Active Bottom Tab Icon Collapse, Review Persistence, Math Breakdown & Fomo Branding (Resolved 2026-11-25)
- **Symptoms:**
  - Manager App (`admin-app/`) active bottom tab rendered as a solid orange circle without its vector icon on Android Expo Go (repeat of Phase 30 Item #10).
  - Customer App (`app/`) Self-Pickup orders rendered `"Pickup Outlet Information"` with the customer's home street address, still passed/saved customer address during checkout, showed Delivery wording/steps on confirmation & checkout, and displayed `COD` instead of `PAY AT COUNTER`.
  - Navigating between orders on `TrackingScreen` leaked high-water-mark step progress (`maxStepRef`) and flashed stale `#135 / Restaurant` state during initial load.
  - Delivered & reviewed orders remained clickable (`★ Rate`) instead of showing `Rated`, unrated Home banner showed numeric `#id`, and `"Order Picked Up!"` notification toasts fired repeatedly.
  - Item `special_notes` duplicated `selected_options` strings; Flash/Loyalty discount math wasn't broken out cleanly while `CheckoutScreen` flashed `Rs. 0.00` during order submit; Home cover banners used unflattened PNGs and `AuthScreen` header clipped under Android status bar; `"Get A Fomo"` appeared instead of `"Fomo"` and Jushh PK/other savory items carried demo/non-halal options.
- **Root Cause & Permanent Fix:**
  - **Bottom Tab Icon (`admin-app/src/navigation/AppNavigator.tsx`)**: `@react-navigation/bottom-tabs` v7 clamps Android `wrapperMaterial` to `24×24px`; `tabIconPill` `paddingHorizontal: 16` reduced inner width to `24 - 32 = 0px`. Added `tabBarIconStyle: { width: 56, height: 32 }`, fixed pill size (`width: 52, height: 30, borderRadius: 15, paddingHorizontal: 0`), explicit active icon tint (`#FFFFFF` / amber accent), and `includeFontPadding: false`.
  - **Pickup & Order Lifecycle (`backend/`, `app/`, `admin/`)**: `OrderCreateSerializer.create()` now enforces `{branch.name} Branch — {branch.address}` for `PICKUP`/`TAKEAWAY` and exposes `branch_id`, `branch_name`, `branch_address`, `branch_phone`, `has_reviewed`, `review_rating`, `review_comment`, `restaurant_name`, `restaurant_logo`, and reconciled breakdown fields (`items_subtotal`, `flash_discount`, `loyalty_discount`, `coupon_discount`) while preserving DB `subtotal`/`discount` invariants. Updated Checkout (`submittedSnapshot`, `getCleanSpecialNotes`, Pickup copy), OrderConfirmation, Tracking (per-order `maxStepByOrderRef` & `lastTrackedStatusByOrderRef` maps, `isInitialFetching` skeleton guard, review persistence, `status_key` toast dedupe, centered oscillating scooter hero), Home, Orders, Auth (`SafeAreaView`), Manager App (silent polling, 11-digit PK rider phone validation), and Web Admin (`OrderManagement.tsx`, `AdminContext.tsx`).
  - **Universal Halal Add-Ons & `"Fomo"` Branding**: Rewrote `seed_menu_options.py` with category-aware halal add-ons across all 4 active brands (`Blue`, `Fomo`, `Jushh PK`, `Tandoori Stop`), renamed `"Get A Fomo"` -> `"Fomo"` across DB/seeders/apps/Web Admin/static legal HTML (`slug='getafomo'` preserved), and deployed to Heroku & Cloudflare Pages.

### Bug #47: Customer App Map Tile Watermark, Branch Routing Desync, Auth/Checkout Launch Leaks & Play Store Legal Compliance (Resolved 2026-11-25)
- **Severity**: High / Map Rendering, Navigation Accuracy & Google Play Pre-Launch Blockers
- **Status**: FIXED
- **Reported In**: Phase 32-B — Customer App (`app/`) Map Tile & Branch Navigation Fix, Auth & COD-Only Launch Cleanup, and Google Play Store Pre-Launch Rejection Remediation
- **Symptoms**:
  - Store locator map rendered `"API KEY REQUIRED — carto.com/basemaps/apikey"` across all tiles without falling back to Esri or OpenStreetMap.
  - Tapping `"Order Now"` on `"Jushh PK — Lake City Branch"` opened `RestaurantScreen` with `"DHA Phase 1"` selected, flashed stale rating/description (`4.6 (412+)` -> `4.5 (180+)`), and reverted to `"DHA Phase 1"` on Checkout.
  - `AuthScreen` showed a duplicate orange chicken icon above `getfood_logo.png`, read `"3 premium dining spots"` instead of `4`, clipped the wrapped Sign Up phone placeholder, and exposed a dummy `__DEV__` Phone OTP tab (`1234`).
  - `CheckoutScreen` exposed broken Stripe (`NameError: name 'stripe' is not defined` in backend) and South African PayFast sandbox options.
  - `RestaurantScreen` had an unwired Share & dead Heart button; `ProfileScreen` had `"Coming Soon"` alerts on Avatar camera and Live Chat, non-persisting notification switches, `foodsphere-admin.pages.dev` URLs, and hardcoded `v1.0.4`.
  - Public legal URLs had legacy `"FoodSphere"` branding, `Admin HQ` `/` link, and lacked a standalone static `delete-account.html` page for Google Play Console compliance.
- **Root Cause**:
  - CartoDB returned HTTP `200 image/png` watermark images (`tileload` fired, preventing `tileerror` and clearing the 6s watchdog).
  - `MapScreen.tsx` navigated only with `{ slug }`, `cartSlice` did not store `selectedBranchId`, and `RestaurantScreen.tsx` bypassed `state.restaurant.restaurants` until full categories arrived, falling back to stale `FALLBACK_RESTAURANTS`.
  - Shadowed `from django.conf import settings` inside `CreatePayFastPaymentView.post`'s `except` block raised `UnboundLocalError` when accessing `settings` at the top of `post()`.
- **Fix Applied**:
  - **Map, Branch Sync & Flicker (`app/`)**: Switched `MapScreen.tsx` `TILE_PROVIDERS` to Esri World Street Map (Tier 0), OpenStreetMap (Tier 1), and Esri World Topo Map (Tier 2); propagated `numericBranchId` + `branchName` from both WebView popup and bottom sheet through `App.tsx`, `RestaurantScreen.tsx`, `cartSlice.ts` (`selectedBranchId` with same-restaurant cart safety guard), and `CheckoutScreen.tsx`; hydrated header metadata immediately from live Redux list and synced `fallbackData.ts` across all 4 active brands.
  - **Auth & UI Polish (`app/`)**: Removed dummy Phone OTP stub, duplicate `getfood_icon.png` badge, dead `heart-outline` button, Avatar/Live Chat `"Coming Soon"` alerts, and non-persisting Notification toggles modal; wired `Share.share`, `Linking.openSettings()`, dynamic active brand count (`4`), single-line phone placeholder, `SUPPORT_HOTLINE_*` / `SUPPORT_EMAIL` constants, and dynamic `Constants.expoConfig?.version`.
  - **Payments COD Lock (`app/`, `backend/`)**: Locked `CheckoutScreen` to Cash on Delivery (COD) only; returned HTTP `503` JSON from Stripe create/confirm (`NameError` eliminated) and PayFast sandbox/default merchant ID in `backend/payments/views.py`; removed shadowed `settings` import; added 5 tests in `backend/payments/tests.py`.
  - **Play Store Compliance & Bump (`admin/public/`, `app/`, docs)**: Created `admin/public/delete-account.html`, removed `"FoodSphere"` / Admin `/` links / old emails across `privacy-policy.html`, `terms-of-service.html`, `LegalScreen.tsx`, `DEPLOYMENT_GUIDE.md`, and `GOOGLE_SIGNIN_SETUP.md`, unified links to `https://admin.getfoodpk.com/...` + `support@getfoodpk.com`, and bumped `app/app.json` to `1.0.7` (`versionCode: 10`).
- **Verification Evidence**:
  - `app/`: `npx tsc --noEmit` -> `0` errors; `npx expo-doctor` -> `20/21` (known SDK 57 upstream patch-version notice intentionally preserved).
  - `admin/`: `npm run build` -> built cleanly (`4.14s`), `0` `"FoodSphere"` matches in `dist/*.html`.
  - `backend/`: `manage.py check` -> `0 silenced`; `manage.py test payments users.tests orders.tests` -> **`29/29` passed (`OK`)**.
  - **Live Cloudflare (`admin.getfoodpk.com`)**: `privacy-policy`, `terms-of-service`, and `delete-account` all verified `HTTP 200` static HTML (zero SPA shell, zero `"FoodSphere"`).
  - **Live Heroku (`getfoodpk` / commit `377cadd` -> `b4c6ff8`)**: `POST /api/payments/stripe/create/`, `/stripe/confirm/`, and `/payfast/create/` all return `HTTP 503` JSON; `POST /api/payments/cod/confirm/` (`400 order_id is required`) and `GET /api/restaurants/` (`200`, all 4 active brands) verified live.

### Bug #46: Manager App ("GetFood Partner") Full Video Audit — Riders Visibility, Route Shadowing, Hardcoded Metrics, Legacy Branding, Contrast & CRUD Gaps (Resolved 2026-11-23)
- **Severity**: High / Full-Stack Functionality, Branding, UI Contrast & Operational Gaps
- **Status**: FIXED
- **Reported In**: Phase 30 — Comprehensive Manager App ("GetFood Partner") Full Audit, Riders Visibility Fix, UI/UX Polish & Zero-Defect Handover
- **Symptoms & Root Causes Diagnosed**:
  - **Riders Visibility & Scoping**: `AdminBranchRiderViewSet` inherited default `PAGE_SIZE = 20` pagination while `fetchRiders` did not paginate, brand managers (`branchId=null`) fell back to hardcoded `branch: 1`, 6s polling flickered loading spinners, and riders lacked `restaurant_id`/`restaurant_name` brand counts or scope/filter-aware empty copy.
  - **URL Shadowing (`POST /api/admin/branches/`)**: `backend/users/urls.py` registered legacy `AdminBranchListView`, shadowing `restaurants/urls.py`'s `AdminBranchViewSet` with HTTP `405`.
  - **Workspace Metrics, `View All` & Tab Bar Contrast**: `BranchDashboardScreen` hardcoded `'4.8 / 5.0'` & `'20-30 mins'` contradicting 0 reviews, `View All` lacked `targetTab`/`navNonce` (staying on `'cancelled'`), and light-mode bottom tab icons disappeared into the pill (`activeTabBg` / `activeTabIcon` collision).
  - **HQ Ranking, Collision, `More` Navigation & Counter**: `PlatformAnalyticsView` returned unsorted breakdown, `Customer Feedback & Ratings` collided with `0 Verified Reviews`, `More (6)` miscounted `7` modules, sub-screens lacked `< Back` headers, and HQ lacked a Global Live Orders tab/filters.
  - **Media, Contrast, Labels, Validation & CRUD**: `MediaTypeOptions.Images` emitted deprecation banners, `removeClippedSubviews` clipped stock thumbs, Unsplash reel URLs showed blank black boxes, Reel cards showed `1-Tap Buy` instead of `Tagged Item`, `Lake City` chip contrast in Flash Deals was illegible, `New Loyalty Points Balance` allowed `-`/non-digits, and Manager CRUD (`PATCH`/`DELETE` w/ `dineatblue` parity), CRM Order/Loyalty drill-down, Promo limits/Edit `is_active` preservation, Brand logo/branch controls, and Login eye toggle were missing or incomplete.
  - **Security/Resilience Extras**: Unicode `.isdigit()` (`'²'`) raised `ValueError` HTTP 500s across query/body int parsers; 5 `AnonRateThrottle` classes shared one `'anon'` scope; duplicate permissions in `admin-app/app.json` and 5 SDK 57 patch pins flagged `expo-doctor` (`20/21`).
- **Fix Applied**:
  - **Backend (`backend/`)**: Removed `users/urls.py` shadowing route & exposed `restaurant_id`/`restaurant_name` on `BranchSerializer`; set `pagination_class = None` on `AdminBranchRiderViewSet`/`AdminBranchViewSet` & enabled brand-manager rider creation (`restaurants/views.py`); added `AdminManagerDetailView` (`GET/PATCH/DELETE` w/ JWT token revocation & 409 FK guard) + `dineatblue` parity (`users/admin_views.py`); added `Order.dispatched_at`/`delivered_at` (`0018`) & real `verified_rating`/`avg_delivery_minutes` (`config/analytics_views.py`, `orders/models.py`); added `recipient_count`/`target_label` in `SendNotificationView` (`notification_views.py`); expanded `AdminCustomerDetailView.orders` & ASCII integer loyalty checks; added `OrderListCreateView` HQ `?status=`/`?order_type=`/`?search=` filters; added Cloudinary frame-0 video poster builder & serializer fallback (`media_service.py`, `serializers.py`); cleaned branding strings (`@getfoodpk.com`, `'Blue'`, `'GetFood Partner'`); isolated `AnonRateThrottle` scopes (`throttles.py`); expanded `orders/test_phase30_audit.py` to `19` tests (`test_01`–`test_19`).
  - **Manager App (`admin-app/`)**: Upgraded `AppNavigator.tsx` & `theme.ts` (5th HQ `Orders` tab, dynamic `More (7)`, `< Back` headers on all 7 sub-screens, high-contrast `#FFFFFF` on `#EA580C` active pill, `useSafeAreaInsets`); updated all primary & `More` screens (`LoginScreen`, `BranchDashboard`, `SuperDashboard`, `OrderManagement`, `MenuManagement`, `RiderManagement`, `NotificationCenter`, `DineInPostManagement`, `CustomerManagement`, `PromoManagement`, `FlashDealManagement`, `ManagerManagement`, `TenantManagement`) plus Redux slices & `api.ts`; deduplicated `app.json` permissions and added `expo.install.exclude` to `package.json`.
  - **Customer App (`app/`) & Web Admin (`admin/`)**: Updated `NotificationCenter.tsx`, `FlashDealManagement.tsx`, `admin/src/services/api.ts` (`dineatblue`), `FlashDealsScreen.tsx`, and `HomeScreen.tsx` for full `PICKUP` & broadcast parity.
- **Verification Evidence**:
  - `backend`: `manage.py check` -> `0 silenced`; `makemigrations --check --dry-run` -> `No changes detected`; `manage.py test orders.test_phase30_audit orders.test_pickup_lifecycle orders.test_step1_optimizations users.tests tests.test_security_audit_phase1 test_tier1_remediation_suite` -> **`64/64` passed (`OK`)**.
  - `admin-app`: `npx tsc --noEmit` -> `0` errors; `npx expo-doctor` -> **`21/21` checks passed**; legacy/deprecation grep -> `0` matches; `impeccable detect --json` -> `[]`.
  - `app` & `admin`: `npx tsc --noEmit` -> `0` errors; `admin` `npm run build` -> built in `5.49s` (`0` errors).
  - Live Heroku `v118` (`bf3dd63`): Verified Riders CRUD visibility, Branch `POST` (`201`), Manager `PATCH`/`DELETE` + `dineatblue` parity, Platform & Restaurant Analytics KPIs, CRM drill-down & negative loyalty `400`, HQ Orders filters, notification validation, and Cloudinary reel posters (all temporary records deleted cleanly afterward).

### Bug #45: Pickup Order 1-Step Collapse, Delivery-Worded Notifications & Misleading Manager Labels (Resolved 2026-11-21)
- **Severity**: High / Fulfillment Lifecycle & Customer UX Mismatch
- **Status**: FIXED
- **Reported In**: Phase 29 — Fix Pickup Order 2-Step Lifecycle ("Ready for Pickup" -> "Picked Up") & Pickup-Aware UI/Notifications
- **Symptoms**:
  - In Manager Mobile App (`admin-app`), `PICKUP` orders in `Preparing` stage only offered `Mark Ready / Pickup`, immediately transitioning directly to `delivered` (`Completed`) and moving straight out of the `Active` tab without stopping at `Ready for Pickup`.
  - Manager App order cards displayed `"Delivery Address:"` above pickup counter text (e.g., `"Counter Pickup - DHA Phase 1"`), showed `"Delivered"` on the completed tab, and could trigger `"No Rider Assigned"` warnings on `out_for_delivery` pickup orders.
  - Customer Mobile App (`app`) emitted `"🛵 Your Order is On Its Way!"` / `"🎉 Order Delivered!"` in-app toasts and backend FCM push notifications ignored `order_type`, sending delivery/rider wording for `PICKUP` orders.
  - Web Admin HQ (`admin/`) dropped `order_type`, `display_order_id`, and `table_number` inside `mapApiOrder()`, forcing all orders into Delivery/Rider flows.
- **Root Cause**:
  - `OrderManagementScreen.tsx` (`admin-app`) branched `!isDelivery` straight from `preparing` to `delivered` and hardcoded delivery badge/address/rider UI strings.
  - `TrackingScreen.tsx`, `inAppNotificationService.ts` (`app`), `notification_views.py`, and `OrderDetailView.update` (`backend`) omitted `order_type` (`PICKUP` / `TAKEAWAY` vs `DINE_IN` vs `DELIVERY`) checks when composing notification titles/bodies.
  - `OrderDetailSerializer.validate` blocked cancelling any Stage-3 order (`out_for_delivery`), blocking customer no-show cancellations on ready pickup orders.
  - `AdminContext.tsx` (`admin`) omitted `order_type` in `mapApiOrder()`, and `OrderManagement.tsx` omitted `'PICKUP'` / pickup Kanban transitions.
- **Fix Applied**:
  - **Backend (`backend/`)**: Added `Order.is_pickup_order` and `Order.get_contextual_status_display()` (`models.py`), exposed read-only `status_label` on `OrderListSerializer`, `AdminOrderListSerializer`, and `OrderDetailSerializer`, allowed Stage-3 cancellation for `PICKUP`/`TAKEAWAY` orders with reason while keeping `DELIVERY` locked (`serializers.py`), updated `send_out_for_delivery_push_notification`, `send_post_delivery_push_notification`, `OrderDetailView.update`, and branch new-order emails for contextual pickup/dine-in/delivery copy (`notification_views.py`, `views.py`), and added 6 automated tests in `orders/test_pickup_lifecycle.py`.
  - **Manager App (`admin-app/`)**: Added optional `orderType` prop to `StatusBadge.tsx` (`🛍️ Ready for Pickup`, `✅ Picked Up`, `🍽️ Served`); split `PICKUP`/`TAKEAWAY` into a 2-step lifecycle (`🛍️ Mark Ready for Pickup` -> stays in `Active` with amber counter banner -> `✅ Mark Picked Up` -> moves to `Completed` tab), replaced `"Delivery Address:"` with `"Pickup Location:"` / `"Dine-In / Table:"`, suppressed Delivery-only rider warnings & Delivery Stage-3 Cancel button cleanly (`OrderManagementScreen.tsx`, `BranchDashboardScreen.tsx`).
  - **Customer App (`app/`)**: Updated `TrackingScreen.tsx` status-change toasts & review prompt copy, guarded Rider Contact Card with `!isPickup`, and added pickup-aware notification messages across authenticated & guest polling in `inAppNotificationService.ts`.
  - **Web Admin HQ (`admin/`)**: Updated `types.ts`, `api.ts`, `AdminContext.tsx` (`mapApiOrder` preserves `display_order_id`, `order_type`, `table_number`), `OrderManagement.tsx` (pickup badges, no Rider modal for non-delivery, counter-ready pill, mode-aware buttons/dropdown/archive badges), and `BranchDashboard.tsx`.
- **Verification Evidence**:
  - `backend/manage.py test orders.test_pickup_lifecycle orders.test_cash_register_api orders.tests -v 2`: 24/24 tests passing (`OK`), `manage.py check` 0 issues.
  - `admin-app`: `npx tsc --noEmit` -> 0 errors.
  - `app`: `npx tsc --noEmit` -> 0 errors.
  - `admin`: `npm run build` -> Vite build succeeded cleanly (0 errors).

### Bug #44: Manager App ("GetFood Partner") Reel Upload HTTP 500 `TypeError: cannot pickle '_io.BufferedRandom' object` (Resolved 2026-11-13)
- **Severity**: High / Production Reel Upload Crash (> 2.5 MB Videos)
- **Status**: FIXED
- **Reported In**: Phase 27 — Fix Manager App ("GetFood Partner") Reel Upload HTTP 500 Error & Harden Backend Media / Serializer Pipeline
- **Symptoms**:
  - Uploading a Dine-In Reel video > 2.5 MB with a tagged menu item ("Chicken Corn Soup" under Blue) reached `99%` upload progress in `admin-app` and failed with `Upload Failed — Request failed with status code 500`.
- **Root Cause**:
  1. In Django, multipart file uploads exceeding `FILE_UPLOAD_MAX_MEMORY_SIZE` (`2.5 MB`) are streamed to disk as `TemporaryUploadedFile` wrapping `_io.BufferedRandom`. Calling `request.data.copy()` inside `RestaurantMediaPostViewSet.create` (and `.update` / `RestaurantReviewViewSet.create`) invoked `QueryDict.__deepcopy__()`, crashing Python with `TypeError: cannot pickle '_io.BufferedRandom' object` (HTTP 500).
  2. `heroku/main` was still on commit `83540d3` (`2026-11-05`), so Phase 23's `media_service.py` chunked streaming fixes were not yet deployed to Heroku.
  3. `cloudinary_public_id` in `RestaurantMediaPostSerializer` was in `read_only_fields`, dropping the value when set via `data` instead of `serializer.save(...)`, and `linked_menu_item` lacked cross-brand ownership validation.
  4. `admin-app` (`DineInPostManagementScreen.tsx` & `sanitizeErrorMessage` in `api.ts`) did not extract `response.data.message` from `custom_exception_handler`.
- **Fix Applied**:
  1. Replaced `request.data.copy()` in `backend/restaurants/views.py` with safe scalar dictionary extraction excluding file handles (`not hasattr(v, 'read')`), added payload aliases and empty FK normalization, and passed `cloudinary_public_id` directly to `serializer.save(...)`.
  2. Added cross-brand `linked_menu_item` ownership check in `RestaurantMediaPostSerializer.validate()`.
  3. Passed `media_file.temporary_file_path()` to `cloudinary.uploader.upload_large()` in `backend/restaurants/media_service.py` when `TemporaryUploadedFile` is present.
  4. Updated `admin-app/src/screens/placeholders/DineInPostManagementScreen.tsx` and `admin-app/src/services/api.ts` to extract `message`, `error`, `detail`, and field validation errors.
- **Verification Evidence**:
  - `backend/manage.py test restaurants.tests.test_dine_in_posts`: 8/8 tests passing (including `TemporaryUploadedFile` multipart regression & cross-brand 400 validation).
  - `admin-app`: `npx tsc --noEmit` returned 0 errors.
  - Deployed to Heroku v111 (`getfoodpk`); `heroku run python manage.py check` returned `0 silenced`.
  - Live upload of 7.77 MB `4.mp4` tagged to `"Chicken Corn Soup"` (`id=179`) returned HTTP `201 Created` with Cloudinary video URL and `cloudinary_public_id`, appeared in public feed, and cleaned up with `DELETE` (204).
- **Files Modified**:
  - `backend/restaurants/views.py`
  - `backend/restaurants/serializers.py`
  - `backend/restaurants/media_service.py`
  - `backend/restaurants/tests/test_dine_in_posts.py`
  - `admin-app/src/screens/placeholders/DineInPostManagementScreen.tsx`
  - `admin-app/src/services/api.ts`

### Bug #43: Admin App Dine-In Reel 500 Upload Crash, Missing Progress Percentage, Inoperable Menu Tagging & Static Placeholders (Resolved 2026-11-06)
- **Severity**: High / Admin App Core Creation Flow & Media Pipeline Stability
- **Status**: FIXED
- **Reported In**: Phase 23 — Fix Admin App Dine-In Reel Upload Pipeline, Progress Tracking, Brand-Specific Menu Tagging, and Dynamic Placeholders
- **Symptoms**:
  - Selecting a video in the "New Dine-In Reel" modal and pressing "Publish Reel" failed with `Upload Failed: Request failed with status code 500`.
  - Video upload took an excessive amount of time before failing, with only a static spinner and zero progress percentage or visual progress bar.
  - The "Tag Menu Item" field showed a static red badge `None (General Reel)` with zero dishes available to select.
  - The Highlight Title placeholder hardcoded Dine At Blue dishes (`e.g. Sizzling Kunafa Prawns or Naan Pull`) when logged in as Jushh PK or Tandoori Stop.
- **Root Cause**:
  1. `media_service.py` was uploading videos synchronously with `eager` transformations, blocking the worker thread for 30–70s and exceeding Heroku's 30-second H12 request timeout.
  2. The fallback handler in `media_service.py` attempted to save the already-consumed file stream (`seek(0)` missing) to `default_storage.save`, which in production is `MediaCloudinaryStorage`, raising `cloudinary.exceptions.BadRequest: Empty file` and returning HTTP 500.
  3. `admin-app/src/services/api.ts` `createDineInPost` lacked an `onUploadProgress` hook to track percentage.
  4. In `DineInPostManagementScreen.tsx`, `loadMenuCatalog` expected `res.data` to be an array or `res.data.categories`, but `RestaurantMenuView` returns `{ success: true, data: [...] }`. This caused `cats` to evaluate to `[]` and `menuItems` was permanently empty.
  5. The title placeholder was hardcoded in `TextInput` without evaluating active brand context.
- **Fix Applied**:
  1. Updated `backend/restaurants/media_service.py` to use chunked streaming via `cloudinary.uploader.upload_large(media_file, resource_type='video', chunk_size=6000000, eager_async=True)` and rewound stream pointers with `seek(0)`.
  2. Updated `backend/restaurants/views.py` to log full stack traces and return clean, structured HTTP 400 responses with exact error descriptions instead of raw 500 crashes.
  3. Updated `admin-app/src/services/api.ts` to accept `onProgress?: (percent: number) => void` and wire Axios `onUploadProgress` calculating percentage. Also sanitized `Content-Type` from `AxiosHeaders` for FormData.
  4. Fixed `loadMenuCatalog` in `DineInPostManagementScreen.tsx` to unpack `res.data?.data || res.data?.categories || res.data`.
  5. Replaced the horizontal chip row with an interactive dish selection button/card and built a searchable dish picker modal filtered strictly by the active brand catalog.
  6. Implemented dynamic contextual placeholders matching the active brand (Jushh PK, Tandoori Stop, Dine At Blue).
  7. Added real-time visual progress bar and live status (`Uploading Reel: X%...` -> `Processing stream on Cloud CDN...`) in the submit action area.
- **Verification Evidence**:
  - `backend/manage.py test restaurants.tests.test_dine_in_posts`: 6/6 tests passing (100% OK).
  - `npx tsc --noEmit` in `admin-app`: 0 errors.
  - End-to-end integration test `scratch/test_dine_in_upload_e2e.py` passed 100%: 8.12 MB real video uploaded via chunked `upload_large` in 3.39 seconds, returning valid Cloudinary URL, and attaching linked dish details.
- **Files Modified**:
  - `backend/restaurants/media_service.py`
  - `backend/restaurants/views.py`
  - `admin-app/src/services/api.ts`
  - `admin-app/src/screens/placeholders/DineInPostManagementScreen.tsx`

---


### Bug #41: Header Logo Truncation, Color Swatch Misattribution & Mobile Header Flex Crowding (Resolved 2026-10-19)
- **Severity**: High / Visual Brand Identity & Viewport Ergonomics
- **Status**: FIXED
- **Reported In**: Phase 8.1 Header Polish — Logo Resolution on Mobile & PC View
- **Symptoms**:
  - In Tandoori Stop (`websites/tandooristoppk`), header logo was pointing to an internal brand guidelines swatch sheet (`tandoori_logo_horizontal_clean.png`) showing an orange strip, white block, and black square, which squeezed into an unreadable vertical sliver on mobile and looked broken on PC.
  - In Dine At Blue (`websites/dineatblue`), the 40px circular emblem was pushed right against the fulfillment toggle on mobile without breathing room, and appeared lost/unbranded on PC view without brand typography.
  - In Jushh PK (`websites/jushhpk`), `jushh_logo.jpg` had large 300px white margins, scaling the logo text down to ~14px.
- **Root Cause**:
  - Tandoori Stop asset file was incorrectly cropped from a color palette sheet instead of the vector logo suite in `Guideline.pdf`.
  - Header containers used uniform padding and gaps that did not give adequate breathing room on narrow (360px-390px) viewports.
  - Dine At Blue header omitted brand wordmark typography on tablet/desktop viewports.
- **Fix Applied**:
  - Extracted the official vector Secondary Horizontal Logo (1260x267) and Primary Vertical Logo (1040x648) directly from `Tandoori stop/Guideline.pdf` at 8x scale with crisp transparent RGBA channels.
  - Replaced `tandoori_logo_horizontal_clean.png` and `tandoori_stop_logo_horizontal.png` with this pristine high-def transparent vector logo.
  - Updated Dine At Blue header to feature the circular emblem + responsive brand typography (`Dine At Blue` / `Ocean Catch & Pan-Asian`), hiding the text on viewports <440px to ensure zero header crowding.
  - Cropped Jushh PK logo tightly to content (855x424) with transparent alpha (`jushh_logo_clean.png`).
  - Added responsive padding and gap tokens (`px-2.5 sm:px-6`, `gap-1.5 sm:gap-4`, `p-0.5 sm:p-1` on toggles) so mobile headers never crowd, clip, or overflow.
  - Verified 100% pass on Playwright mobile suite and deployed live to Cloudflare Pages.
- **Files Modified**:
  - `websites/tandooristoppk/images/tandoori_logo_horizontal_clean.png`
  - `websites/tandooristoppk/images/tandoori_stop_logo_horizontal.png`
  - `websites/tandooristoppk/images/tandoori_stop_logo.png`
  - `websites/tandooristoppk/images/tandoori_logo_vertical.png`
  - `websites/tandooristoppk/index.html`
  - `websites/tandooristoppk/menu.html`
  - `websites/dineatblue/index.html`
  - `websites/dineatblue/menu.html`
  - `websites/jushhpk/images/jushh_logo_clean.png`
  - `websites/jushhpk/images/jushh_logo.jpg`
  - `websites/jushhpk/index.html`
  - `websites/jushhpk/menu.html`

### Bug #40: Mobile Header Viewport Congestion, Monolithic Single-Page Catalog Clutter & Hero Silhouette Homogeneity (Resolved 2026-10-19)
- **Severity**: High / Mobile UX Ergonomics & Conversion
- **Status**: FIXED
- **Reported In**: Phase 8.1 — Mobile-First KFC 2-Page Storefront, Header De-Congestion, Hamburger Drawer & 3 Distinct Brand Heroes
- **Symptoms**:
  - On mobile screens (375x812), the top announcement strip and crowded headers caused visual clutter and layout wrapping.
  - Fulfillment switchers and cart bucket buttons contained long price strings (`Rs. 150`, `Rs. 0`, `Rs. 2,450`), causing header text overflow and horizontal stretching on narrow mobile viewports.
  - Complete catalogs with 35-46 menu items were rendered directly onto `index.html`, burying brand showcase content and requiring endless scrolling.
  - Dine At Blue retained legacy `"SIGNATURE OCEAN BANQUET"` badges and long paragraphs, while hero showcases lacked distinct brand personality.
- **Root Cause**:
  - Absence of strict 2-page storefront architecture (`index.html` showcase vs `menu.html` catalog).
  - Header elements bundled delivery fees and total price text inside interactive buttons instead of relying on compact icons and counts.
- **Fix Applied**:
  - Purged 100% of top announcement bars above `<header>` across all pages for Dine At Blue, Tandoori Stop, and Jushh PK. `<header>` is strictly the first child of `<body>` (`sticky top-0 z-40`).
  - Added universal 3-lines hamburger menu button (`#hamburger-btn` / `☰`) on the far left of `<header>` across all viewports.
  - Wired mobile slide-out drawer (`#mobile-nav-drawer`) with Backdrop blur, Close `✕`, Home, All Menu, Order Mode / Branch Switcher, Branch Locations, and About Us links.
  - Stripped price text from fulfillment toggle buttons (`[ 🛵 Delivery ]` / `[ 🛍️ Pickup ]`) and header cart bucket button (retaining SVG bag icon and dynamic item counter badge only).
  - Refactored storefronts into a strict 2-page architecture:
    - `index.html`: Showcase only (Header ➔ Order Mode Modal ➔ Distinct Hero ➔ Explore Menu category grid ➔ Best Sellers <= 6 dishes with steppers ➔ About Us ➔ Footer).
    - `menu.html`: Dedicated full catalog page with sticky category ribbon, live search, and full menu stacks with synchronized steppers.
  - Crafted 3 distinct brand hero layouts:
    - Dine At Blue: Full-bleed 3-slide auto carousel `h-[195px] sm:h-[290px]` with dots, clean white text, and 3x2 bento category grid.
    - Tandoori Stop: 2-card visual promo showcase with Tandoori Chicken & Cheese Naan card + Whole Roasted Sajji card, and authentic Handi photos.
    - Jushh PK: Compact horizontal split card with 7-col maroon/orange gradient + 5-col edge-to-edge upright food photo.
  - Verified 100% pass in mobile Playwright test suite (`websites/test_mobile_kfc_verification.py`), and deployed to Cloudflare Pages via Wrangler CLI direct upload.
- **Files Modified**:
  - `websites/dineatblue/index.html`
  - `websites/dineatblue/menu.html`
  - `websites/tandooristoppk/index.html`
  - `websites/tandooristoppk/menu.html`
  - `websites/jushhpk/index.html`
  - `websites/jushhpk/menu.html`
  - `websites/test_mobile_kfc_verification.py`
  - `websites/verify_static.py`

### Bug #39: Jushh PK Plain Fries Asset Audit, Tandoori Stop Handi & Card Layout Differentiation, and Dine At Blue KFC Rebuild with 1024x1024 Logo Upscale (Resolved 2026-10-18)
- **Severity**: High / Commercial QSR Brand Silhouette & Asset Integrity
- **Status**: FIXED
- **Reported In**: Phase 8 — Jushh PK Audit, Tandoori Stop Handi & Card Layout Fix, Dine At Blue Complete KFC Rebuild
- **Symptoms**:
  - In Jushh PK (`websites/jushhpk`), `Plain Fries` incorrectly displayed `chicken_doner_fries.jpg` with sliced chicken instead of an official logo placeholder.
  - In Tandoori Stop (`websites/tandooristoppk`), all 4 Handi dishes (`Nawabi Handi`, `Shahi Kabab Masala Handi`, `Mughlai Cheese Handi`, `Reshmi Handi`) displayed BBQ skewer/platter photos, category bar used rounded pills identical to Jushh PK, and cards lacked bottom-right docked price badges and full-width action steppers.
  - In Dine At Blue (`websites/dineatblue`), previous builds retained dark mode templates (`#050A18`, `#D4AF37`), fake gold-crown logos, serif fonts (`Cinzel`, `Playfair Display`), obsolete splash animations, and low-res brochure crops with baked-in printed text and prices.
- **Root Cause**:
  - Catalog image mapping assigned wrong BBQ platter photos to Handi items; brochure crops with printed text were used for dishes without dedicated studio photos; legacy dark theme CSS files and unstandardized cart drawers.
- **Fix Applied**:
  - Uploaded 48 clean studio assets across all 3 brands to Cloudinary CDN (`depa8gfnk`) and cataloged in `websites/cloudinary_urls.json`.
  - Upscaled official circular Dine At Blue emblem to 1024x1024 RGBA with transparent outer corners using 4x Lanczos + unsharp masking (`websites/dineatblue/images/logo.png`, `logo.webp`).
  - In Jushh PK, updated `Plain Fries` to use official Jushh logo placeholder card (`bg-[#FFF7ED]` with `object-contain p-6`).
  - In Tandoori Stop, updated category ribbon to bottom-underline commercial tabs (`border-b-4 border-[#C81E1E] text-[#C81E1E] bg-transparent rounded-none`), docked price badge to bottom-right of image container on charcoal `#1C1917` with saffron gold border `#F59E0B`, upgraded action button to 100% full-width crimson CTA, upgraded active stepper to full-width charcoal stepper, and assigned official Tandoori Stop logo placeholder card on all 4 Handi dishes.
  - In Dine At Blue, executed complete KFC commercial storefront rebuild: locked cool coastal ice-white palette (`--bg-canvas: #F4F7F9`, `--bg-surface: #FFFFFF`, Deep Ocean Teal `--blue-primary: #16384C`, Coastal Sand `--blue-sand: #EFE6D5`, strictly ZERO fake gold), Google Fonts `'Montserrat'` + `'DM Sans'`, auto-opening entry modal (`#blue-order-modal`), 41 dishes (studio photos for 10 studio dishes, enhanced circular logo placeholder cards for all others), light `cart_drawer.css` & `cart_drawer.js`, and clean instant redirects for sub-routes.
  - Verified 100% pass across all 3 Playwright verification test suites (9/9 on Jushh PK, 10/10 on Tandoori Stop, 10/10 on Dine At Blue) and deployed all 3 live to Cloudflare Pages via Wrangler direct upload.
- **Files Modified**:
  - `websites/jushhpk/index.html`
  - `websites/tandooristoppk/theme_ts.css`
  - `websites/tandooristoppk/index.html`
  - `websites/dineatblue/theme_blue.css`
  - `websites/dineatblue/cart_drawer.css`
  - `websites/dineatblue/cart_drawer.js`
  - `websites/dineatblue/index.html`
  - `websites/dineatblue/menu.html`
  - `websites/dineatblue/deals.html`
  - `websites/dineatblue/about.html`
  - `websites/dineatblue/locations.html`
  - `test_dineatblue_kfc_verification.py`
  - `enhance_blue_logo.py`
  - `upload_to_cloudinary.py`
  - `websites/cloudinary_urls.json`


### Bug #38: Sideways Hero Promo Collage on Jushh PK & Complete KFC-Style Overhaul of Tandoori Stop (Resolved 2026-10-18)
- **Severity**: High / Commercial QSR Brand Silhouette & UX Conversion
- **Status**: FIXED
- **Reported In**: Phase 7 — Jushh PK Hero Polish & Complete KFC-Style Commercial Rebuild of Tandoori Stop
- **Symptoms**:
  - In Jushh PK (`websites/jushhpk`), hero promo image used a flat-lay collage where pouches appeared sideways/upside-down, and headline copy mentioned generic burgers rather than the actual Turkish Shawarma, Doner, and Platter catalog.
  - In Tandoori Stop (`websites/tandooristoppk`), previous builds retained a dark clay/black AI template (`#0F0806`), with low-contrast serif typography (`Cinzel`, `Playfair Display`), obsolete splash screen animations, fragmented multi-page navigation, and hardcoded legacy banners.
- **Root Cause**:
  - Collage image asset orientation in hero banner container; outdated text copy unaligned with DRF menu models.
  - Legacy dark theme CSS files (`theme_ts.css`) and unstandardized cart drawer styles with dark cards (`#0D0000`).
- **Fix Applied**:
  - Updated Jushh PK right-side hero banner to use an upright, high-resolution photo (`./images/chicken_turkish_doner.jpg`), aligned headline to Turkish Doners, Shawarmas & Platters, and updated search placeholder.
  - Purged 100% of dark clay styling in Tandoori Stop. Implemented locked light QSR color system: `--bg-canvas: #FAF8F5`, `--bg-surface: #FFFFFF`, `--ts-crimson: #C81E1E`, `--ts-charcoal: #1C1917`, `--ts-gold: #F59E0B`, strictly ZERO orange.
  - Applied Google Fonts `'Barlow Condensed'` (700, 800) for punchy headings/cards and `'Inter'` for body/UI text.
  - Rebuilt `index.html` with full commercial KFC storefront: top charcoal utility bar with operational branch hotlines, 76px sticky commercial header with 1-click Delivery (Rs. 150) / Pickup (Rs. 0) switcher, branch location trigger, search filter, and cart bucket (0 login buttons).
  - Implemented auto-opening modal (`#ts-order-modal`) with real physical branches (Johar Town, Lake City, GT Road Baghbanpura).
  - Ingested 46 food cards across 11 categories with local `IMG_75xx` photos and inline quantity steppers (`- qty +`).
  - Rewrote `cart_drawer.css` & `cart_drawer.js` with light ivory QSR tokens, card stepper synchronization, active order persistence, and 12-hour purge.
  - Replaced sub-routes with clean instant redirects to `index.html`.
  - Verified 10/10 assertions on Tandoori Stop and 9/9 on Jushh PK with Playwright; deployed both to Cloudflare Pages.
- **Files Modified**:
  - `websites/jushhpk/index.html`
  - `websites/tandooristoppk/theme_ts.css`
  - `websites/tandooristoppk/cart_drawer.css`
  - `websites/tandooristoppk/cart_drawer.js`
  - `websites/tandooristoppk/index.html`
  - `websites/tandooristoppk/menu.html`
  - `websites/tandooristoppk/deals.html`
  - `websites/tandooristoppk/about.html`
  - `websites/tandooristoppk/locations.html`
  - `websites/tandooristoppk/menu/index.html`
  - `websites/tandooristoppk/deals/index.html`
  - `websites/tandooristoppk/about/index.html`
  - `websites/tandooristoppk/locations/index.html`
  - `test_tandooristoppk_kfc_verification.py`

### Bug #22: Web Admin & Mobile Admin Viewport Layout Stacking, Modal Overflow & Validation Hardening (Resolved 2026-09-10)
- **Severity**: High / Enterprise UX & Navigation Polish
- **Status**: FIXED
- **Reported In**: Phase 11 — Web Admin HQ Viewport Layout De-Cluttering, Stacking Overflows & Enterprise Feature Polish
- **Symptoms**:
  - Header actions on narrow mobile viewports in `admin-app` (`TenantManagementScreen`, `ManagerManagementScreen`, `SuperDashboardScreen`, `CustomerManagementScreen`, `PromoManagementScreen`) collided with title/subtitle text or caused truncation.
  - In `TenantManagementScreen`, `toggleRow` side-by-side layout cramped `is_active` switches and lacked confirmation when toggling emergency Force Close status.
  - In Web Admin HQ (`/admin`), z-index clashes occurred across in-page buttons (`z-20`), sticky navbar (`z-20`), mobile sidebar backdrop (`z-40`/`z-45`), modals (`z-50`), and toasts (`z-50`), and several modals lacked backdrop click-dismiss and explicit `✕` close buttons.
  - In DRF backend `CouponSerializer` and `FlashDealSerializer`, missing model-level serializer validation allowed negative subtotal or discounts > 100%, and hardcoded date logic in `test_02_midnight_rollover_and_active_days` caused recurring rollover tests to fail past August 2026.
- **Root Cause**:
  1. Lack of `flex: 1` wrapping on title/subtitle headers and missing `flexShrink: 0` on action buttons.
  2. Unstandardized z-index scale in Tailwind layouts allowing in-page components to overlap navbars or modals.
  3. Modals omitted outer backdrop `onClick` handlers and inner `stopPropagation()`.
  4. Missing `validate()` checks in `promotions/serializers.py` and static `datetime(2026, 8, 17, ...)` references in test assertions.
- **Fix Applied**:
  1. Wrapped headers across all `admin-app` management screens with `flex: 1` and `numberOfLines={1}`, and added `flexShrink: 0` to action buttons.
  2. Refactored `toggleRow` into stacked full-width rows with native confirmation alerts before toggling Force Close.
  3. Hardened `ManagerManagementScreen` with email regex format validation and 8-character password checks.
  4. Extended `zIndex` in `admin/tailwind.config.js` (`45: '45'`, `60: '60'`) ensuring `.z-45` and `.z-60` are compiled into production CSS, restoring proper stacking for toasts and sidebar drawers.
  5. Standardized Web Admin z-index scale: in-page controls (`z-10`), sticky navbar (`z-30`), sidebar backdrop/drawer (`z-40`/`z-45`), modals (`z-50`), toasts (`z-60`).
  6. Added backdrop click-dismiss and `✕` close buttons across all modals in Web Admin (`TenantManagement`, `BranchDashboard`, `RiderManagement`, `PromoManagement`, `CustomerManagement`, `MenuManagement`, `FlashDealManagement`, `OrderManagement`, `ManagerManagement`, `Sidebar`).
  7. Hardened mobile modals in `admin-app` with the `StyleSheet.absoluteFill` backdrop touchable and pure `<View style={styles.modalCard}>` pattern, eliminating Android touch responder conflicts with nested `<ScrollView>` elements.
  8. Implemented `validate()` in DRF `CouponSerializer` and `FlashDealSerializer`, enforcing positive values, percentage bounds (≤ 100%), valid date chronologies (fixed timing validation to remove nonexistent `'fixed_window'` check), and non-negative subtotals.
  9. Fixed dynamic midnight test dates in `test_flash_deals_v2_engine_suite.py` and added `test_09_serializer_validation_rules` with comprehensive assertions, plus `FlashDeal.objects.all().delete()` in `setUp()` for complete test isolation.
  10. Recompiled standalone manager release APK ➔ `D:\GetFood-Manager.apk` (63.4 MB).
- **Files Modified**:
  - `admin-app/src/screens/placeholders/TenantManagementScreen.tsx`
  - `admin-app/src/screens/placeholders/ManagerManagementScreen.tsx`
  - `admin-app/src/screens/placeholders/SuperDashboardScreen.tsx`
  - `admin-app/src/screens/placeholders/FlashDealManagementScreen.tsx`
  - `admin-app/src/screens/placeholders/RiderManagementScreen.tsx`
  - `admin-app/src/screens/placeholders/CustomerManagementScreen.tsx`
  - `admin-app/src/screens/placeholders/PromoManagementScreen.tsx`
  - `admin-app/src/screens/placeholders/OrderManagementScreen.tsx`
  - `admin-app/src/screens/placeholders/MenuManagementScreen.tsx`
  - `admin-app/src/navigation/AppNavigator.tsx`
  - `admin/tailwind.config.js`
  - `admin/src/App.tsx`
  - `admin/src/components/Sidebar.tsx`
  - `admin/src/components/Toast.tsx`
  - `admin/src/views/TenantManagement.tsx`
  - `admin/src/views/BranchDashboard.tsx`
  - `admin/src/views/RiderManagement.tsx`
  - `admin/src/views/PromoManagement.tsx`
  - `admin/src/views/CustomerManagement.tsx`
  - `admin/src/views/MenuManagement.tsx`
  - `admin/src/views/FlashDealManagement.tsx`
  - `admin/src/views/OrderManagement.tsx`
  - `admin/src/views/ManagerManagement.tsx`
  - `backend/promotions/serializers.py`
  - `backend/test_flash_deals_v2_engine_suite.py`
- **Verification**:
  - `.\venv\Scripts\python.exe manage.py test` (40/40 tests passed, 100%).
  - `.\venv\Scripts\python.exe -m unittest test_flash_deals_v2_engine_suite.py` (6/6 tests passed, 100%).
  - `npx tsc --noEmit` in `admin-app/`, `admin/`, and `app/` (0 errors across all 3 codebases).
  - Web Admin production build verified: `npm run build` in `admin/` generated valid `.z-45` and `.z-60` CSS rules.
  - Standalone Manager APK recompiled cleanly (`gradlew assembleRelease` successful, 63.4 MB).

---

### Bug #21: Exposed Debug Server Selector in Production & Registration/Login Credential Resolution (Resolved 2026-09-10)
- **Severity**: Critical / Production UX & Authentication Blocker
- **Status**: FIXED
- **Reported In**: Phase 10 — Production Server Hard-Lock & New User Registration/Login Lifecycle Resolution
- **Symptoms**:
  - In `AuthScreen.tsx`, an active backend server button (`Backend: 🚀 Heroku Cloud (24/7)`) was mounted at the bottom of the screen, and the error banner prompted `⚙️ Tap here to check server connection`, opening the `ServerConfigModal` with developer presets (Local Dev LAN IP, Android Emulator Loopback, Custom URL).
  - Newly registered users attempting to log in with their credentials experienced authentication errors if username casing differed, if email/phone was entered into the login identifier field, or if keyboard autocorrect injected whitespace.
- **Root Cause**:
  1. `ServerConfigModal` and server trigger touchables were left un-guarded by `__DEV__` in production layouts, and `api.js` allowed `@getfood_custom_api_url` to override the production Heroku URL.
  2. `UserRegisterSerializer` did not strip whitespace from username/email/phone, and `CustomTokenObtainPairSerializer` only looked up users by `username__iexact`, failing if users entered their email, phone number, or formatted digits.
  3. `AuthScreen.tsx` trimmed passwords on registration (`password.trim()`) but not on login, creating credential hash mismatches if whitespace was entered during login.
- **Fix Applied**:
  1. Removed the bottom backend trigger button completely from `AuthScreen.tsx` and converted the error banner to a clean, non-clickable error card.
  2. Guarded `ServerConfigModal` and logo triple-tap diagnostics behind `__DEV__` checks.
  3. Hard-locked `api.js` and `admin-app/src/services/api.ts` to `PRODUCTION_API_URL` (`https://getfoodpk-fd9b20442fcf.herokuapp.com/api`) in `!__DEV__`, purging legacy custom URL storage keys.
  4. Enhanced `UserRegisterSerializer` to strip/lowercase fields, enforce PBKDF2 password hashing via `User.objects.create_user(..., is_active=True)`, and reject duplicate usernames/emails case-insensitively with 400 Bad Request.
  5. Enhanced `CustomTokenObtainPairSerializer` with multi-identifier resolution (exact/case-insensitive username, email, and normalized phone numbers with +92 / 0 prefix tolerance) and embedded the user payload directly in the login response for instant profile hydration.
  6. Symmetrically trimmed inputs on login/register in `AuthScreen.tsx` and added `autoCorrect={false}` to username, email, phone, and password fields.
  7. Deployed release **v86** live to Heroku 24/7 backend (`git subtree push --prefix backend heroku main`).
  8. Re-assembled release APK (`app/android/gradlew.bat assembleRelease`) ➔ `D:\GetFood-Customer.apk` (93.0 MB).
- **Files Modified**:
  - `app/src/services/api.js`
  - `app/src/screens/AuthScreen.tsx`
  - `app/src/store/userSlice.ts`
  - `admin-app/src/services/api.ts`
  - `backend/users/serializers.py`
  - `backend/users/views.py`
  - `test_phase10_live_auth_hardlock.py`
- **Verification**:
  - `test_phase10_live_auth_hardlock.py` (7/7 tests pass, 100% on live Heroku v86).
  - `test_live_heroku_auth_order_flow.py` (12/12 tests pass, 100%).
  - `test_live_heroku_e2e_deep.py` (11/11 tests pass, 100%).
  - `test_backend_local.py` (all audits pass, 100%).
  - `test_phase8_production_regression.py` (23/23 tests pass, 100%).
  - `test_security_concurrency_penetration.py` (18/18 tests pass, 100%).
  - `test_deep_invariant_matrix.py` (21/21 tests pass, 100%).
  - `npx tsc --noEmit` on `app` and `admin-app` (0 errors).
  - `npx expo export --platform android` on `app` and `admin-app` (Hermes bytecode compiled cleanly with 0 errors).
  - Standalone release APK assembled with Gradle 8.13 (`BUILD SUCCESSFUL in 2m 29s`, 991 tasks).

---
- **Severity**: Fatal / Standalone Launch Blocker
- **Status**: FIXED
- **Reported In**: Phase 9 — Manager App Standalone APK Cold Launch Crash
- **Symptoms**:
  - Launching `GetFood-Manager.apk` on a Samsung Galaxy device in Dark Mode (video `1.mp4`) crashed within ~240ms of splash screen appearance, terminating the process before React or JS error handlers mounted.
- **Root Cause**:
  1. `admin-app/android/app/src/main/res/values-night/colors.xml` contained an empty `<resources/>` stub. In Android DayNight mode on Samsung devices, resolving `@color/colorPrimary` from an empty `values-night` table triggered an uncaught native `Resources$NotFoundException` inside `MainActivity.onCreate()` (`setTheme(R.style.AppTheme)`). The Customer App worked because it had no `values-night` directory, causing Android to resolve from `values/colors.xml`.
  2. Manifest declared `RECORD_AUDIO`, imposing an implicit `android.hardware.microphone` hardware requirement, and camera requirement without `android:required="false"`.
  3. `OrderPollingProvider` mounted unconditionally on unauthenticated cold boot, initiating polling and AppState listeners while storage hydration was still in-flight.
- **Fix Applied**:
  1. Populated `values-night/colors.xml` with complete color tokens matching `values/colors.xml`.
  2. Wrapped `setTheme(R.style.AppTheme)` in defensive `try/catch` in `MainActivity.kt`.
  3. Purged `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, and `SYSTEM_ALERT_WINDOW` from `AndroidManifest.xml` and added `uses-feature-not-required` camera flags.
  4. Guarded `OrderPollingProvider` and `NewOrderAlertOverlay` in `admin-app/App.tsx` behind `isAuthenticated && role === 'branch_manager'`.
  5. Wrapped navigators in `AppNavigator.tsx` inside an `<ErrorBoundary>` directly within `<NavigationContainer>`.
  6. Recompiled standalone release APK ➔ `D:\GetFood-Manager.apk` (63.4 MB).
- **Files Modified**:
  - `admin-app/android/app/src/main/res/values-night/colors.xml`
  - `admin-app/android/app/src/main/java/com/abdullah958/getfoodmanager/MainActivity.kt`
  - `admin-app/android/app/src/main/AndroidManifest.xml`
  - `admin-app/App.tsx`
  - `admin-app/src/navigation/AppNavigator.tsx`
  - `admin-app/src/screens/LoginScreen.tsx`
  - `admin-app/src/components/ServerConfigModal.tsx`
  - `admin-app/src/services/api.ts`
- **Verification**:
  - `@expo/cli export:embed` (1066 modules bundled with 0 errors).
  - `.\gradlew assembleRelease` (Build successful in 1m 30s, binary 63,375,869 bytes).
  - `aapt2 dump badging GetFood-Manager.apk` (features, permissions, and ABIs verified).
  - 101/101 automated tests passing across test suites.

---

### Bug #19: Customer App Standalone APK Cold Launch Force-Close / Instant Crash (Resolved 2026-09-08)
- **Severity**: Fatal / Standalone Launch Blocker
- **Status**: FIXED
- **Reported In**: Phase 9 — Mobile App Standalone APK Cold Launch Crash & Native Initialization Fix
- **Symptoms**:
  - Launching the compiled standalone Android APK (`GetFood-Customer.apk`) immediately crashed right after displaying the native splash screen (within 1–2 seconds), terminating the process and returning to the Android launcher.
- **Root Cause**:
  1. Missing `import 'react-native-gesture-handler';` at the top of `app/index.ts`. React Navigation stack/tab navigators require gesture handler to be loaded as line 1 of the app entry file; otherwise native modules fail to initialize on Android startup.
  2. Missing `enableScreens(true);` call from `react-native-screens` in `app/App.tsx`.
  3. Lack of global unhandled JS error interception (`ErrorUtils.setGlobalHandler`), which caused any unhandled error during JS initialization to invoke React Native's default fatal handler, killing the Android Activity.
  4. Missing native permissions in `app.json` and `AndroidManifest.xml` (`android.permission.ACCESS_NETWORK_STATE`, `WAKE_LOCK`, `POST_NOTIFICATIONS`), required by `expo-updates` and network listeners.
  5. Missing multi-architecture support in `app/android/gradle.properties` (`arm64-v8a,armeabi-v7a,x86_64`) causing potential UnsatisfiedLinkError on non-arm64 devices.
  6. `ErrorBoundary` was only wrapping the inner `Stack.Navigator` instead of the root application tree outside `Provider`.
- **Fix Applied**:
  1. Prepended `import 'react-native-gesture-handler';` at line 1 of `app/index.ts` and `admin-app/index.ts`.
  2. Added global `ErrorUtils.setGlobalHandler` and promise rejection interception to both entry points.
  3. Created dedicated `app/src/components/ErrorBoundary.tsx` with user-friendly recovery UI (Reload App & Clear Cache actions) and wrapped `<Provider>` at the root of `App.tsx`.
  4. Invoked `enableScreens(true)` and `enableFreeze(true)` in `app/App.tsx`.
  5. Hardened `AppContent` startup lifecycle with defensive try/catch blocks around token hydration, push notifications, and deep link resolution.
  6. Hardened `SplashScreen.tsx` navigation transitions with safe try/catch fallbacks.
  7. Added `ACCESS_NETWORK_STATE`, `WAKE_LOCK`, and `POST_NOTIFICATIONS` to `app/app.json` and `app/android/app/src/main/AndroidManifest.xml`.
  8. Configured multi-arch builds (`arm64-v8a,armeabi-v7a,x86_64`) in `app/app.json` and `app/android/gradle.properties`.
  9. Successfully compiled standalone release APK via `./gradlew.bat assembleRelease` (`D:\GetFood-Customer.apk`, 93.0 MB).
- **Files Modified**:
  - `app/index.ts`
  - `admin-app/index.ts`
  - `app/App.tsx`
  - `app/src/components/ErrorBoundary.tsx` (created)
  - `app/src/screens/SplashScreen.tsx`
  - `app/app.json`
  - `app/android/app/src/main/AndroidManifest.xml`
  - `app/android/gradle.properties`
  - `app/android/local.properties` (created)
  - `admin-app/android/local.properties` (created)
  - `test_phase9_apk_crash_guard_suite.py` (created)
- **Verification**:
  - `test_phase9_apk_crash_guard_suite.py` (10/10 tests pass, 100%).
  - `npx expo export --platform android` for both `app` and `admin-app` (Hermes bytecode `.hbc` compiled cleanly with 0 errors).
  - `npx tsc --noEmit` across both apps (0 errors).
  - Standalone release APK assembled with Gradle 8.13 (`BUILD SUCCESSFUL in 15m 9s`, 991 actionable tasks).

---

### Bug #18: Cross-User Order History Bleed via Fuzzy Substring Auto-Linking in DRF Backend (Resolved 2026-09-01)
- **Severity**: Critical / Security & Privacy
- **Status**: FIXED
- **Reported In**: Phase 6 — Customer Order History User-Scoping & Cross-Account Cache Isolation
- **Symptoms**:
  - Newly registered customer accounts (e.g., `malik121`) navigated to "My Orders" and found historical orders from previous months (July and August) and other customers appearing in their order feed.
- **Root Cause**:
  1. In `MyOrdersListView.get_queryset` (`backend/orders/views.py`), legacy auto-linking code extracted `base_name = user.username.replace('1','').replace('2','')` and executed `link_query = Q(guest_name__icontains=base_name)`. It then ran `Order.objects.filter(link_query).update(user=user)`. Any historical guest order in the DB matching "malik" was re-assigned to `malik121`.
  2. In `app/src/store/orderSlice.ts`, `fetchMyOrders.fulfilled` pre-populated its Map from `state.myOrders` (existing local Redux state) before iterating `fetchedArray`, causing previous session orders on shared devices to persist in state.
- **Fix Applied**:
  1. Refactored `MyOrdersListView.get_queryset` to strictly query `Order.objects.filter(user=user)` with no guest name guessing, no substring searches, and zero mutations.
  2. Refactored Redux `orderSlice.ts` to construct state maps strictly from `fetchedArray` (the active user's authenticated response) and added full cache purges on `guestLogin.fulfilled`.
  3. Deployed release v85 to live Heroku production.
- **Files Modified**:
  - `backend/orders/views.py`
  - `app/src/store/orderSlice.ts`
- **Verification**: `test_dual_app_e2e.py` Step 5 verified 100% multi-account isolation.

---

### Bug #17: Customer App Post-Authentication Hanging Spinner on Flat Root Reset (Resolved 2026-09-01)
- **Severity**: High / Navigation Blocker
- **Status**: FIXED
- **Reported In**: Phase 5 — Auth Navigation Reset & Post-Login Redirection Fix
- **Symptoms**:
  - Logging in or registering a new customer account successfully authenticated with the server, but the screen became permanently stuck on the loading spinner without redirecting away from `AuthScreen.tsx`.
- **Root Cause**:
  - `AuthScreen.tsx` was executing `navigation.reset({ index: 1, routes: [{ name: 'Main' }, { name: returnScreen }] })`. When `returnScreen` was `'Profile'` (or any nested tab inside `'Main'`), React Navigation rejected the action because `'Profile'` is not a direct root stack screen, causing unhandled action rejections.
- **Fix Applied**:
  - Built `handlePostAuthNavigation` distinguishing nested tab targets (`'Home'`, `'Map'`, `'Search'`, `'Cart'`, `'Orders'`, `'Profile'`) from root stack screens (`'Checkout'`, `'Restaurant'`). For nested tabs, resets root to `Main` with nested state projection (`state: { routes: [{ name: returnScreen, params }] }`).
  - Wrapped in defensive `try/catch` with fallback `navigate`.
- **Files Modified**:
  - `app/src/screens/AuthScreen.tsx`
- **Verification**: `npx tsc --noEmit` (0 errors), Android Hermes bundle export (0 errors).

---

### Bug #16: Manager App Rider Modal Unhandled Navigation Exception & Distorted Tab Bar Emojis (Resolved 2026-09-01)
- **Severity**: Medium / UI & Navigation
- **Status**: FIXED
- **Reported In**: Phase 4 — Manager App Rider Navigation Route Fix & Bottom Tab Icon Standardization
- **Symptoms**:
  1. Tapping "Go to Rider Roster" in the dispatch modal on `OrderManagementScreen.tsx` threw `The action 'NAVIGATE' with payload {"name":"Riders"} was not handled by any navigator.`
  2. Bottom navigation tab bar icons appeared vertically cropped, distorted, and sliced on physical Android devices.
- **Root Cause**:
  1. The bottom tab screen was registered as `name="RiderManagement"` in `AppNavigator.tsx`, but `OrderManagementScreen.tsx` called `navigation.navigate('Riders')`.
  2. Bottom tab bar rendered raw unicode emojis inside text components, which are clipped by Android font line-height metrics.
- **Fix Applied**:
  1. Updated `OrderManagementScreen.tsx` line 507 to `navigation.navigate('RiderManagement')`.
  2. Installed `@expo/vector-icons` and replaced raw emojis with standardized vector `Ionicons` and styled active pill highlights across all manager and super admin tab bars.
- **Files Modified**:
  - `admin-app/src/screens/placeholders/OrderManagementScreen.tsx`
  - `admin-app/src/navigation/AppNavigator.tsx`
  - `admin-app/package.json`
- **Verification**: `npx tsc --noEmit` in `admin-app` (0 errors), Android production export (0 errors).

---

### Bug #15: Merchant Manager App Cold Launch Crash on Standalone Android APK (Resolved 2026-09-01)
- **Severity**: Critical / Production Build Stability
- **Status**: FIXED
- **Reported In**: Phase 3 — Merchant Manager App Standalone APK Startup Crash Fix
- **Symptoms**:
  - Standalone compiled Android APK of the Merchant Manager App crashed immediately on cold launch before reaching the login screen, while working inside Expo Go.
- **Root Cause**:
  1. Missing `import 'react-native-gesture-handler';` at top of `index.ts`.
  2. Root component tree lacked `<GestureHandlerRootView style={{ flex: 1 }}>`.
  3. Missing Android permissions (`"android.permission.VIBRATE"`, `"android.permission.WAKE_LOCK"`, `"android.permission.POST_NOTIFICATIONS"`) used by foreground alarms.
  4. Lacked top-level React Error Boundary.
- **Fix Applied**:
  1. Added `react-native-gesture-handler` entry import and wrapped root in `GestureHandlerRootView` and `enableScreens(true)`.
  2. Built dark-mode `ErrorBoundary.tsx` with diagnostic details and restart actions.
  3. Added native permissions, build architectures (`arm64-v8a`, `armeabi-v7a`, `x86_64`), and plugins to `admin-app/app.json`.
- **Files Modified**:
  - `admin-app/index.ts`
  - `admin-app/App.tsx`
  - `admin-app/app.json`
  - `admin-app/src/components/ErrorBoundary.tsx` [NEW]
- **Verification**: `npx tsc --noEmit` (0 errors), `npx expo export --platform android` (0 errors).

---

### Bug #14: Riders Filter Chip Fragmentation & Inactive Phase 2 Brands in Admin Modals
- **Severity**: Low / UI-UX Polish
- **Status**: FIXED
- **Reported In**: Phase 3 — Riders Segmented Control UI Polish & Phase 1 Active Launch Brands Invariant
- **Symptoms**:
  1. Riders screen status filter buttons (`ALL | AVAILABLE | ON DELIVERY | OFFLINE`) were displayed as uneven loose chips without cohesive container padding, causing visual fragmentation.
  2. Brand pickers and target modals across the admin app (e.g. Riders and Flash Deals) listed inactive Phase 2 brands (`SeenBanao`, `DineAtBlue`, `SandMelts`, `Birdman`) instead of strictly scoping to the 3 active Phase 1 launch brands.
- **Root Cause**:
  1. `RiderManagementScreen.tsx` used individual `filterChip` elements with `marginRight` rather than a unified segmented tab container.
  2. `fetchRestaurants()` in `api.ts` passed `all=true` without applying a whitelist filter for the 3 active launch brands (`jushhpk`, `tandooristoppk`, `getafomo`).
- **Fix Applied**:
  1. Rebuilt status filters in `RiderManagementScreen.tsx` using a unified `filterBarContainer` and flexed `filterTab` elements with active elevation and cohesive theme background.
  2. Exported `filterActiveLaunchBrands` in `admin-app/src/services/api.ts` and `admin/src/services/api.ts`, ensuring all brand selectors and target modals strictly return the 3 active launch brands and their 7 real operational branches.
- **Files Modified**:
  - `admin-app/src/screens/placeholders/RiderManagementScreen.tsx`
  - `admin-app/src/screens/placeholders/FlashDealManagementScreen.tsx`
  - `admin-app/src/services/api.ts`
  - `admin/src/services/api.ts`
  - `GEMINI.md`
  - `FRONTEND.md`
  - `CHANGELOG.md`
  - `LESSONS.md`
- **Verification**: `npx tsc --noEmit` across `admin-app`, `admin`, and `app` (0 errors).

### Bug #13: Super Admin Rider Modal Missing Branch Selector & Customer CRM Zero Spend Metrics
- **Severity**: Medium
- **Status**: FIXED
- **Reported In**: Phase 2 — Super Admin Rider Creation, CRM Metrics Aggregation & Visual DatePickers
- **Symptoms**:
  1. Super Admin adding riders in the mobile management app defaulted `branch` to `1` (Johar Town) without allowing selection of target brand or branch.
  2. Customer CRM profiles in administrative interfaces showed `ORDERS PLACED: 0` and `TOTAL SPENT: Rs. 0` because `AdminCustomerListView` omitted delivered orders count and total spend annotations.
  3. Flash Deal and Promo creation modals required manual typing of raw ISO 8601 timestamps on virtual keyboards.
- **Root Cause**:
  1. `RiderManagementScreen.tsx` modal state only managed `name`, `phone`, `vehicleType`, `status`, lacking `brand_id` and `branch_id` selectors for Super Admin.
  2. `AdminCustomerListView.list()` in `backend/users/admin_views.py` only annotated `total_orders_count` without filtering `status='delivered'` or summing `orders__total`.
  3. Deal and coupon creation interfaces lacked interactive UI date/time picker modals and duration presets.
- **Fix Applied**:
  1. Added Brand and Branch selection chip pickers inside the Add/Edit Rider modal for Super Admin in `RiderManagementScreen.tsx`.
  2. Updated `AdminCustomerListView` to annotate `delivered_orders_count = Count('orders', filter=Q(orders__status='delivered'))` and `delivered_total_spent = Sum('orders__total', filter=Q(orders__status='delivered'))`, populating `orders_count`, `orders_placed`, `total_orders`, and `total_spent`.
  3. Built cross-platform `DateTimePickerModal.tsx` in `admin-app/src/components/ui/` with calendar grid, hour/minute selectors, and fast presets (+24h, +3d weekend, +7d, End of Month) wired into `FlashDealManagementScreen.tsx` and `PromoManagementScreen.tsx`.
- **Files Modified**:
  - `backend/users/admin_views.py`
  - `backend/promotions/serializers.py`
  - `admin-app/src/components/ui/DateTimePickerModal.tsx`
  - `admin-app/src/components/ui/index.ts`
  - `admin-app/src/screens/placeholders/RiderManagementScreen.tsx`
  - `admin-app/src/screens/placeholders/FlashDealManagementScreen.tsx`
  - `admin-app/src/screens/placeholders/PromoManagementScreen.tsx`
  - `test_phase2_rider_crm_datepicker_suite.py`
- **Verification**: `test_phase2_rider_crm_datepicker_suite.py` (100% pass, 6/6 steps).

---

### Bug #12: Menu Sync 404 on Numeric ID Lookups & Promo Code TypeError on Cart/Checkout (Resolved 2026-08-16)
- **Symptom**: Branch Manager App displayed `Menu Sync Notice - Request failed with status code 404` when viewing the Stock tab; Mobile Customer App displayed `Cannot read property 'code' of undefined` in red text below the promo code input on CartScreen and CheckoutScreen when typing or applying invalid promo codes; Native order alerts lacked continuous physical vibration haptics.
- **Root Cause**:
  1. `RestaurantMenuView` in `backend/restaurants/views.py` queried `Restaurant.objects.get(slug=slug)` strictly by slug string. When branch managers logged in, their JWT token provided numeric `restaurant_id` (e.g. `60`), which caused `activeSlug = "60"` in `MenuManagementScreen.tsx`. Querying `GET /api/restaurants/60/menu/` threw `Restaurant.DoesNotExist` and returned HTTP 404.
  2. `CartScreen.tsx` directly accessed `res.data.code` inside `handleApplyPromo`. If the response structure varied or was unwrapped, accessing `res.data.code` threw a JavaScript `TypeError: Cannot read property 'code' of undefined`. The catch block then captured `err.message` and displayed the raw TypeError string on screen.
  3. `isPublicUrl` in `app/src/services/api.js` lacked `/coupons/validate` in public route patterns, creating auth header edge cases for guest carts.
  4. Native order alerts in `admin-app/src/components/NewOrderAlertOverlay.tsx` lacked vibration haptics fallback for devices in silent mode or without audio modules.
- **Fix Applied**:
  1. Updated `RestaurantMenuView` and `RestaurantDetailView` in `backend/restaurants/views.py` to support dual lookup: resolving either numeric integer `id` or slug string `slug__iexact`.
  2. Refactored promo code validation in `CartScreen.tsx` and `CheckoutScreen.tsx` with defensive unwrapping (`const data = res?.data?.data || res?.data || res;`) and comprehensive multi-format error extraction covering `code[0]`, `non_field_errors[0]`, `detail`, and `message`.
  3. Added `/coupons/validate` and `/coupons/active` to `publicPatterns` in `app/src/services/api.js`.
  4. Integrated continuous tactile vibration haptics (`Vibration.vibrate([0, 600, 300, 600], true)`) and clean cancellation (`Vibration.cancel()`) in `NewOrderAlertOverlay.tsx`.
- **Verification Evidence**: `test_phase1_repair_audio_menu_promo_suite.py` (100% Pass Rate), `test_phase2_revenue_reviews_riders_suite.py` (100% Pass Rate), `test_phase1_audio_dispatch_sync_suite.py` (100% Pass Rate), `test_dual_app_e2e.py` (100% Pass Rate), `npx tsc --noEmit` in `admin-app` (0 errors), `npx tsc --noEmit` in `app` (0 errors), `npm run build` in `admin` (0 errors).

---

### Bug #11: Premature Revenue Accounting on In-Progress Orders & Missing Review Interfaces (Resolved 2026-08-16)
- **Symptom**: Gross revenue metrics across Super Admin analytics and branch manager dashboards aggregated all active/in-progress orders (including `received` and `preparing`) rather than earned revenue from completed orders; Customer reviews and ratings submitted in mobile apps lacked dedicated administrative UI surfaces; Super Admin fleet dashboards lacked visual brand tags and brand filters.
- **Root Cause**:
  1. `PlatformAnalyticsView` and `RestaurantAnalyticsView` in `backend/config/analytics_views.py` aggregated `Sum('total')` without filtering by `status='delivered'`.
  2. `BranchDashboard.tsx`, `SuperDashboard.tsx`, and `BranchDashboardScreen.tsx` summed `o.total` over orders with `o.status !== 'cancelled'`, prematurely inflating revenue before delivery.
  3. Customer reviews were stored in `RestaurantReview` database models but neither branch dashboards nor super admin dashboards provided UI cards or endpoints to view customer comments and star ratings.
  4. Super Admin rider fleet views only displayed raw branch names without prominent brand tags or brand filtering.
- **Fix Applied**:
  1. Enforced universal `status='delivered'` filtering across all backend analytics endpoints (`PlatformAnalyticsView`, `RestaurantAnalyticsView`) and all web/mobile dashboard revenue reducers.
  2. Registered `admin/reviews` router endpoint in `backend/restaurants/urls.py` and implemented `fetchReviews()` in both `admin` and `admin-app` service layers.
  3. Integrated responsive Customer Reviews & Ratings cards across web and mobile Branch/Super dashboards.
  4. Added `restaurant_slug` to `BranchRiderSerializer`, Brand Filter dropdowns, and prominent brand pill badges (`🏪 Brand • 📍 Branch`) across Super Admin rider management interfaces.
- **Verification Evidence**: `test_phase2_revenue_reviews_riders_suite.py` (100% Pass Rate), `test_phase1_audio_dispatch_sync_suite.py` (100% Pass Rate), `test_dual_app_e2e.py` (100% Pass Rate), `npx tsc --noEmit` in `admin-app` (0 errors), `npm run build` in `admin` (0 errors).

---

### Bug #10: Native Audio Crash, 403 Dispatch Forbidden & Busy Rider Assignment (Resolved 2026-08-16)
- **Symptom**: `NewOrderAlertOverlay.tsx` threw `Cannot find native module 'ExponentAV'`, suppressing audio incoming order alerts; Order dispatch endpoint returned HTTP 403 Forbidden for branch managers; Rider modal allowed selecting busy (`ON_DELIVERY`) or `OFFLINE` riders without validation; Riders screen lacked live synchronization.
- **Root Cause**:
  1. `NewOrderAlertOverlay.tsx` called `expo-av` methods on web and non-native runtimes without guarding against unlinked native bridge modules or browser autoplay policy blocks.
  2. `AdminBranchRiderViewSet.get_queryset()` had a fallback bug that returned riders from other branches when local branch queries were empty, causing `OrderAssignRiderView` to trigger cross-branch 403 Forbidden rejections for branch managers.
  3. `OrderAssignRiderView` and dispatch modals lacked validation guards for `rider.status == 'ON_DELIVERY'` or `rider.status == 'OFFLINE'`.
  4. `RiderManagementScreen.tsx` and `OrderManagementScreen.tsx` only fetched data on initial mount (`useEffect`), failing to re-sync when navigating between tabs.
- **Fix Applied**:
  1. Implemented a universal resilient audio driver in `NewOrderAlertOverlay.tsx` with Web Audio API oscillator synthesis fallback and safe `NativeModules` isolation.
  2. Fixed `AdminBranchRiderViewSet` queryset scoping to strictly respect `branch_id` query params without leaking other branch riders.
  3. Updated `OrderAssignRiderView` to support `display_order_id` lookups, validate rider availability (rejecting `ON_DELIVERY` and `OFFLINE` with HTTP 400), and allow valid branch dispatches.
  4. Universally disabled and styled busy/offline riders in both mobile and web dispatch modals.
  5. Added `@react-navigation/native` `useFocusEffect` hooks and polling intervals to ensure real-time synchronization on screen focus.
- **Verification Evidence**: `test_phase1_audio_dispatch_sync_suite.py` (100% Pass Rate), `test_dual_app_e2e.py` (100% Pass Rate), `npx tsc --noEmit` in `admin-app` (0 errors), `npm run build` in `admin` (0 errors).

---

### Bug #1: HTTP 404 Error on Save Coupon in Admin Panel (Resolved 2026-07-27)
- **Symptom**: Clicking 'Save Coupon' in the Super Admin Promo Code modal triggered a browser alert popup: HTTP 404.
- **Root Cause**: admin/src/services/api.ts called POST /api/coupons/, but backend/promotions/urls.py only contained /api/coupons/validate/ and /api/coupons/active/ without any list/create/update/delete CRUD views registered.
- **Fix Applied**:
  - Implemented CouponListCreateView and CouponDetailView in backend/promotions/views.py.
  - Registered path('coupons/', ...) and path('coupons/<int:pk>/', ...) in backend/promotions/urls.py.
  - Updated admin/src/services/api.ts to call /api/coupons/ with optional scope filtering.
  - Verified with test_promo_engine.py (100% Pass Rate).

---

### Bug #2: Missing Branch Scoping on Promo Code Model & Validation (Resolved 2026-07-27)
- **Symptom**: Promos could only be global or scoped to a restaurant, preventing individual branches from running localized promo campaigns.
- **Root Cause**: Coupon model in backend/promotions/models.py only had a restaurant ForeignKey, missing a branch ForeignKey.
- **Fix Applied**:
  - Added branch ForeignKey to Coupon model and generated migration promotions.0003_coupon_branch.
  - Updated CouponValidateSerializer and OrderCreateSerializer to enforce branch-specific validation.
  - Added Scope Selector UI in admin/src/views/PromoManagement.tsx allowing Global, Specific Restaurant, or Specific Branch configuration.

---

### Bug #3: Unauthenticated Mutation Risk on Coupons & Flash Deals (Resolved 2026-08-10)
- **Symptom**: `CouponListCreateView`, `CouponDetailView`, `FlashDealListCreateView`, and `FlashDealDetailView` endpoints permitted unauthenticated write operations (`POST`, `PUT`, `PATCH`, `DELETE`).
- **Root Cause**: `permission_classes = [permissions.AllowAny]` was specified without method-level overrides.
- **Fix Applied**: Updated `get_permissions()` across all promotion management views to strictly require `permissions.IsAdminUser` for mutation methods.

---

### Bug #5: Orders Tab Shows Login/Signup Guard Screen After Successful Guest Order (Resolved 2026-08-10)
- **Symptom**: User places an order successfully (confirmation screen displays order ID), but navigating to track the order via the "Orders" tab shows a "Sign in to see your order history" / Login-Signup prompt instead of order tracking details.
- **Part 12 Stuck-Loop Investigation & Root Causes**:
  - **Step 1-3 Deploy Chain Root Cause**: `app/app.json` has `updates.enabled: false` (OTA updates via `eas update` are disabled). Code fixes committed to git previously were never published into a new release APK or pushed to the device via active Expo Metro development server, leaving test devices running older pre-built bundles.
  - **Step 4 Application Logic Root Cause**: `OrdersScreen.tsx` unconditionally rendered the Login/Signup fallback UI whenever `!isAuthenticated || !user || user.is_guest` evaluated to true. It completely ignored active guest order tracking tokens stored in `AsyncStorage` (`@getfood_active_guest_order`, `guest_tracking_token`).
- **Fix Applied**:
  - Refactored `OrdersScreen.tsx` to asynchronously fetch active guest order credentials from `AsyncStorage` (`@getfood_active_guest_order`, `guest_tracking_token`, `foodsphere_guest_active_order_id`) when unauthenticated or in guest mode.
  - Added live guest order card rendering directly inside `OrdersScreen.tsx` with 1-tap "Track" and "Details" navigation.
  - Added a fallback "🔍 Track Order by ID / Code" input bar for guest users without an active local token.
---

### Bug #6: Order History Overwriting, Guest Form Reset on Login & Raw DRF Error Leaks (Resolved 2026-08-10)
- **Symptom**: Placed order history array was reset/wiped on guest auth triggers; guest form fields (Name, Phone, Address) were lost when redirecting to Sign In from checkout; raw Django error strings (`non_field_errors`) leaked into UI popups; order cards showed fallback "Restaurant" text.
- **Root Cause**:
  1. `guestLogin.pending` in `orderSlice.ts` purged `state.myOrders = []`, and `placeOrder.fulfilled` did not prepend the newly created order object to `myOrders`.
  2. `CartScreen` and `CheckoutScreen` did not pass guest form values (`savedGuestName`, `savedGuestPhone`, `savedAddress`) in `returnParams` during authentication redirects.
  3. `sanitizeErrorMessage` in `orderSlice.ts` formatted `non_field_errors` key names rawly with JSON formatting.
  4. `OrdersScreen.tsx` lacked fallback key path resolution (`brand_name`, `restaurant.name`, Redux store lookup).
- **Fix Applied**:
  1. Updated `orderSlice.ts` to preserve `myOrders` during `guestLogin.pending` and prepend created orders in `placeOrder.fulfilled`.
  2. Updated `CheckoutScreen.tsx` to save and pass `savedGuestName`, `savedGuestPhone`, `savedAddress` across `AuthScreen` redirects.
  3. Refactored `sanitizeErrorMessage` to strip `non_field_errors` prefixes and format field validation errors cleanly.
  4. Added `resolveBrandName()` in `OrdersScreen.tsx` checking `restaurant_name`, `brand_name`, `restaurant.name`, `branch_name`, and Redux store fallback.
  5. Added `distanceInfo` Haversine radius validation banner and disabled Place Order CTA if location exceeds `max_radius`.
- **Verification Evidence**: Ran `npx tsc --noEmit` (0 errors) and `test_backend_local.py` (23/23 tests passed, code 0).

### Bug #7: Orders History Disappears After Logout → Re-login Same Account (Resolved 2026-08-10)
- **Symptom**: Authenticated user logs out then logs back in with the same account. Orders appear in the Orders tab for ~1 second, then vanish — the screen either goes blank or shows the Login/Signup guard screen.
- **Part 12 Stuck-Loop Investigation — This is a DIFFERENT root cause from Bug #5 (guest) and Bug #6 (form resets). The user was logged in, not a guest.**
- **True Root Cause — 3 interlocking race conditions in `orderSlice.ts`**:
  1. `loginUser.pending` cleared `state.myOrders = []` immediately. The moment login started, orders were wiped from Redux — before the new user was even confirmed authenticated.
  2. `fetchMyOrders.pending` set `state.loading = true` whenever `myOrders.length === 0`. Since `.pending` on login just wiped the array, the very next 4-second polling interval would trigger `loading = true` → the `OrdersScreen` loading guard (`loading && myOrders.length === 0`) would blank the screen.
  3. The combined effect: orders load briefly via `fetchMyOrders.fulfilled`, show for ~1s, then the background poll fires → `loading = true` + empty array → screen blanks out.
- **Fix Applied** (`app/src/store/orderSlice.ts`):
  1. Removed `state.myOrders = []` from `loginUser.pending` and `registerUser.pending`.
  2. Added `state.myOrders = []` to `loginUser.fulfilled` and `registerUser.fulfilled` — orders are now cleared only once the new account token is confirmed authenticated (security invariant preserved, race window eliminated).
  3. Added `&& !state.loading` guard to `fetchMyOrders.pending` loading setter — prevents double-trigger of the loading spinner on polling when orders already exist.
- **Verification**: `npx tsc --noEmit` → 0 errors (exit code 0)

### Bug #8: Infinite 401 → sessionExpired → myOrders Wipe Loop (ACTUAL Root Cause — Resolved 2026-08-10)
- **Symptom**: Orders disappear after re-login. Metro logs showed `401 Unauthorized → [API Interceptor] session expired. Purging tokens and resetting state...` repeating every 4 seconds.
- **Part 12 — Bug #7 fix was wrong diagnosis**: The real issue was `ROTATE_REFRESH_TOKENS=True` + `BLACKLIST_AFTER_ROTATION=True` in Django settings. Every refresh rotates and blacklists the old token. But `loadSavedToken` (userSlice.ts) and the `api.js` 401 interceptor both saved the new `access` token while **discarding the new `refresh` token**. Old (blacklisted) refresh stayed in AsyncStorage → next 401 → interceptor sends blacklisted refresh → 401 → `sessionExpired` dispatched → `myOrders=[]` wiped → infinite loop.
- **Fix Applied**: Both `userSlice.ts loadSavedToken` and `api.js` interceptor now parse and save `response.data?.refresh` alongside `response.data?.access` after every successful token refresh.
- **Verification**: `npx tsc --noEmit` → 0 errors. Backend confirmed healthy via Python test (admin login + profile + my-orders = all 200 OK).

### Feature / Architecture Upgrade #9: Restrict Guest Order Placement & Checkout Form Preservation (Completed 2026-08-10)
- **Objective**: Eliminate guest order creation pathways across mobile app and backend while maintaining frictionless guest browsing and form state preservation.
- **Frontend Changes**:
  - `CartScreen.tsx`: Direct navigation to `CheckoutScreen` without intrusive upfront auth popups.
  - `CheckoutScreen.tsx`: Intercepted `Place Order` button execution for `!isAuthenticated` or `user.is_guest` with a user-friendly modal ("Sign In Required to Complete Order").
  - Form State Preservation: Saved all checkout input fields (`savedGuestName`, `savedGuestPhone`, `savedAddress`, `savedInstructions`, `savedBranchId`, `savedFulfillmentMode`, `savedTableNumber`, `savedPaymentMethod`, `savedIsScheduled`, `savedSchedDate`, `savedSchedTime`, `savedUseLoyaltyPoints`, `savedPromoCode`) to `AsyncStorage` (`@getfood_checkout_saved_form`) and passed as `returnParams` to `AuthScreen`.
  - Form State Auto-Population: Added post-auth hydration effect restoring all saved form fields automatically upon returning to `CheckoutScreen`.
- **Backend Changes**:
  - `backend/orders/views.py`: Enforced `permissions.IsAuthenticated()` on POST `/api/orders/`.
  - `backend/orders/serializers.py`: `OrderCreateSerializer.validate()` rejects anonymous or guest user order creation with `401 / 400` validation error ("Account registration is required to place an order. Please sign in or register.").
- **Verification**: `npx tsc --noEmit` → 0 errors (exit code 0).

### Bug #10: HTTP 500 Internal Server Error & Raw Toast Output on Order Submission (Resolved 2026-08-10)
- **Symptom**: Submitting an order post-login with auto-restored guest details triggered an alert: "Checkout Error: An internal server error occurred" and bottom toast: `[placeOrder] Error (500): {"success":false,...}` with Expo RedBox popup.
- **Root Cause**:
  1. `backend/orders/serializers.py`: `Order.objects.create(user=user, subtotal=..., **validated_data)` passed `user=user` explicitly while `validated_data` ALREADY contained `'user': user`. In Python, passing duplicate kwargs raises `TypeError: Order.objects.create() got multiple values for keyword argument 'user'`, triggering an unhandled HTTP 500 Exception on Django REST Framework.
  2. `app/src/store/orderSlice.ts`: Line 37 called `console.error` with raw `JSON.stringify(error.response.data)`, which Expo RedBox caught as an unhandled console error frame.
- **Fix Applied**:
  1. Removed duplicate `user=user` keyword parameter from `Order.objects.create` in `backend/orders/serializers.py`.
  2. Refactored `orderSlice.ts` error handling to log DEV warnings via `console.warn` (suppressing RedBox) and sanitize HTTP 500 responses into clean user-friendly alerts.
- **Verification**: `npx tsc --noEmit` → 0 errors. Python API test confirmed order placement succeeds with HTTP 201/200 OK.

---

### Bug #11: Mobile Admin App TypeScript Build Verification Errors (Resolved 2026-08-13)
- **Symptom**: `npx tsc --noEmit` flagged missing `fetchBranches` exported function in `api.ts`, implicit `any` parameter `list` in `ManagerManagementScreen.tsx`, and unimported `Platform` symbol in `PromoManagementScreen.tsx`.
- **Root Cause**: Strict React Native TypeScript compilation rules (`noImplicitAny`) and missing `Platform` import from `react-native`.
- **Fix Applied**:
  1. Added `fetchBranches(restaurantId?: number)` helper to `admin-app/src/services/api.ts`.
  2. Added `: any` type annotation to `fetchBranches(selectedRestId).then((list: any) => ...)` in `ManagerManagementScreen.tsx`.
  3. Imported `Platform` from `react-native` in `PromoManagementScreen.tsx`.
- **Verification**: `npx tsc --noEmit` → Exit code 0 (0 compilation errors across all 12 views in `admin-app`).

---

### Bug #12: Price Tampering Test Authentication Failure in Integration Test Suite (Resolved 2026-08-13)
- **Symptom**: `test_backend_local.py` reported `Testing Price Modifier Tampering Protection... [FAILED] Price Tampering Test request failed: 401`.
- **Root Cause**: In invariant 25 (`GEMINI.md`), POST `/api/orders/` requires authentication (`IsAuthenticated`). In `test_backend_local.py`, the price tampering test request did not call `force_authenticate(req_tamper, user=admin_user)`, causing DRF to correctly reject the unauthenticated request with HTTP 401 Unauthorized.
- **Fix Applied**: Added `force_authenticate(req_tamper, user=admin_user)` to `test_backend_local.py` before invoking `OrderListCreateView`.
- **Verification Evidence**: `python test_backend_local.py` → `[PASSED] Price Tampering Protection: Negative modifier -1000 ignored | Computed Subtotal: Rs. 1150.0` (All integration & security tests PASSED with exit code 0).

---

### Bug #13: Unhandled Date Parsing Exception & Missing Submit Loading Feedback in Promo Coupon Modal (Resolved 2026-08-13)
- **Symptom**: Clicking 'Save Coupon' in `PromoManagement.tsx` could fail silently or throw `RangeError: Invalid time value` if datetime-local inputs were partially entered or unparsed, and lacked visual submit feedback or toast popups.
- **Root Cause**:
  1. `valid_from` / `valid_to` used raw `new Date(formData.valid_from).toISOString()` without checking if `formData.valid_from` was invalid or empty.
  2. Form submission lacked `submitting` boolean state, leaving the submit button active without loading indicators during network requests.
  3. Pre-flight field scope validation was missing for non-global target scopes.
- **Fix Applied**:
  1. Added `safeISODate` helper to gracefully parse datetime strings or default to valid ISO timestamps.
  2. Added pre-flight field validation checking brand and branch selection for non-global campaign scopes.
  3. Added `submitting` loading state with spinner animation and disabled button handler.
  4. Formatted DRF backend error payloads into human-readable error messages and rendered animated Toast notification banners.
- **Verification Evidence**: `npm run build` in `admin/` → 0 errors (Exit code 0). `python test_promo_engine.py` → `[SUCCESS] ALL PROMO CODE ENGINE INTEGRATION TESTS PASSED (100%)`.

---

### Bug #14: Local Mobile App API Host Desync & Metro Cache Desynchronization (Resolved 2026-08-13)
- **Symptom**: User reported promo coupon fixes worked on production/web but failed on local app runs ("abi bhi wahi ho rha local run pa").
- **Part 12 Stuck-Loop Diagnosis — Root Cause**:
  1. `app/src/services/api.js`, `admin-app/src/services/api.ts`, and `admin/src/services/api.ts` defaulted API base URLs to Heroku Production (`https://getfoodpk-fd9b20442fcf.herokuapp.com`). When running local dev servers (`http://127.0.0.1:8000`), local promo codes created in the local database did not exist on Heroku production, causing validation failures on the local app.
  2. Local `.env` files in `app/` and `admin/` specified Heroku production targets or empty strings.
  3. Metro bundler held cached JavaScript bundles in `.expo` / `node_modules/.cache`.
- **Fix Applied**:
  1. Implemented `getLocalOrProductionBaseUrl()` across `app/src/services/api.js`, `admin-app/src/services/api.ts`, and `admin/src/services/api.ts` automatically detecting `localhost` / `127.0.0.1` browser hostnames and routing requests to `http://127.0.0.1:8000`.
  2. Updated `app/.env` (`EXPO_PUBLIC_API_URL=http://127.0.0.1:8000/api`) and `admin/.env.local` (`VITE_API_URL=http://127.0.0.1:8000`).
  3. Stopped active Expo processes and restarted both Customer App and Merchant App Metro bundlers with `--clear` cache flags (`npx expo start -c --web`).
- **Verification Evidence**: `python test_promo_engine.py` → 100% Pass Rate. `python test_dual_app_e2e.py` → 100% Pass Rate. Both Metro bundlers active on ports 8081 & 8082.

---

### Bug #15: Merchant App Localhost CORS Block & Host Mismatch (Resolved 2026-08-13)
- **Symptom**: Opening `http://localhost:8082` (Merchant Manager App) displayed `⚠️ Network Error` `Retry Fetch` on the HQ Command Center screen.
- **Root Cause**:
  1. Django backend `CORS_ALLOWED_ORIGINS` in `backend/config/settings.py` lacked `http://localhost:8082` and `http://localhost:5173`. Cross-origin XHR preflight requests from browser tabs at `localhost:8082` were blocked by Django CORS middleware.
  2. Hardcoding `127.0.0.1:8000` created cross-host domain mismatches when browser tabs loaded on `localhost:8082`.
  3. Unauthenticated or non-superuser API requests returned `401`/`403` which displayed generic `Network Error` text rather than explicit authentication prompts.
- **Fix Applied**:
  1. Updated `CORS_ALLOWED_ORIGINS` and `CORS_ALLOWED_ORIGIN_REGEXES` in `backend/config/settings.py` to allow `http://localhost:8082`, `http://localhost:5173`, `http://127.0.0.1:8082`, `http://127.0.0.1:5173`, and any `http://localhost:*` port in local development.
  2. Refactored `getLocalOrProductionBaseUrl()` in `admin-app/src/services/api.ts`, `app/src/services/api.js`, and `admin/src/services/api.ts` to use `http://${window.location.hostname}:8000`, matching `localhost` / `127.0.0.1` dynamically.
  3. Upgraded `analyticsSlice.ts` error formatting to report explicit authentication guidance on `401`/`403` status responses.
### Audit #16: Backend Endpoints, Redux Reducer Roster & Field Mapping Audit (Verified 2026-08-13)
- **Symptom**: Verification pass requesting line-by-line audit of Analytics, Customer CRM, Push Notifications, and Manager Provisioning backend endpoints against `admin-app` service layer, alongside Redux reducer registration verification and field-level payload matching.
- **Audit Findings**:
  1. Analytics endpoint `/api/analytics/platform/` verified in `backend/users/urls.py#L39` & `backend/config/analytics_views.py#L18` — matches `admin-app/src/services/api.ts#L475`.
  2. Customer CRM endpoints `/api/admin/customers/` & `/api/admin/customers/<int:pk>/loyalty/` verified in `backend/users/urls.py#L26-28` & `backend/users/admin_views.py#L22,L77` — matches `admin-app/src/services/api.ts#L559,L568`.
  3. Push Notification endpoint `/api/admin/notifications/send/` verified in `backend/users/urls.py#L43` & `backend/config/notification_views.py#L165` — matches `admin-app/src/services/api.ts#L618`.
  4. Manager Provisioning endpoint `/api/admin/managers/create/` (POST) & `/api/admin/managers/` (GET) verified in `backend/users/urls.py#L32-33` & `backend/users/admin_views.py#L167,L274` — matches `admin-app/src/services/api.ts#L494,L504`.
  5. Redux Reducer Roster in `admin-app/src/store/index.ts`: All 8 slice files (`auth`, `orders`, `menu`, `riders`, `analytics`, `tenant`, `customer`, `promo`) are 100% registered with 0 duplicates, 0 typos, and 0 unregistered slices.
  6. Field-level tracing: Manager account creation payload (`restaurant_id`, `branch_id`, `notification_email`, `password`) and Customer loyalty adjustment payload (`loyalty_points`, `reason`) match DRF backend serializer expectations 100%.
- **Verification Evidence**: `npx tsc --noEmit` in `admin-app/` → 0 errors. All endpoints, reducers, and serializer fields verified against actual backend Python source code.

### Bug #17: Missing get_user_model Import in AdminManagerCreateView (Resolved 2026-08-13)
- **Symptom**: Calling `POST /api/admin/managers/create/` returned `HTTP 500 Internal Server Error` with `NameError: name 'get_user_model' is not defined`.
- **Root Cause**: `backend/users/admin_views.py` line 210 called `User = get_user_model()` inside `AdminManagerCreateView.post()` without importing `get_user_model` from `django.contrib.auth`.
- **Fix Applied**: Added `from django.contrib.auth import get_user_model` at top of `backend/users/admin_views.py`.
- **Verification Evidence**: Executed 6-feature HQ suite (`test_hq_features_suite.py`) — `POST /api/admin/managers/create/` succeeded with `HTTP 201 Created` returning provisioned manager credentials.

### Bug #18: Localhost Staff Login Network Error (Resolved 2026-08-13)
- **Symptom**: Clicking "Sign In" on `http://localhost:8082` with username `admin` and password `<REDACTED>` displayed a red `Network Error` banner.
- **Root Cause**: `admin-app/src/services/api.ts` resolves `BASE_URL` to `http://localhost:8000/api` when `window.location.hostname` is `localhost`. The local Django REST API server on port 8000 was not running on the local host machine.
- **Fix Applied**: Launched local Django API server on `http://localhost:8000/api` as a daemon background task (`python backend/manage.py runserver 0.0.0.0:8000`).
- **Verification Evidence**:
  1. `Invoke-WebRequest http://localhost:8000/api/health/` ➔ HTTP 200 OK (`{"status":"OK","database":"ok"}`).
  2. `POST http://localhost:8000/api/auth/login/` ➔ HTTP 200 OK returning JWT `access` and `refresh` tokens for `admin`.
  3. Playwright automated test `test_login_flow.py` filled credentials and submitted login form on `http://localhost:8082` with 100% clean authentication success.

### Bug #19: Mobile Localhost API Base URL & Android Emulator 10.0.2.2 / LAN IP CORS Desync (Resolved 2026-08-13)
- **Symptom**: Mobile clients (`app` and `admin-app`) failed to reach local Django API when running inside Android emulators (`10.0.2.2`), physical devices over Wi-Fi, or when `typeof window === 'undefined'`.
- **Root Cause**:
  1. Mobile app `getLocalOrProductionBaseUrl()` in `app/src/services/api.js` and `admin-app/src/services/api.ts` checked `typeof window !== 'undefined'`. Native mobile engines bypass this check and fell back to production Heroku or failed loopback calls. Native Android emulators require `10.0.2.2:8000`, while physical devices require host packager LAN IP (`Constants.expoConfig.hostUri`).
  2. `CORS_ALLOWED_ORIGINS` and `CORS_ALLOWED_ORIGIN_REGEXES` in `backend/config/settings.py` lacked explicit permissions for `http://10.0.2.2:8000`, `http://10.0.2.2:8081`, `http://10.0.2.2:8082`, and LAN IP regex ranges (`192.168.*`, `10.*`, `172.16-31.*`).
- **Fix Applied**:
  1. Enhanced `getLocalOrProductionBaseUrl()` in `app/src/services/api.js` and `admin-app/src/services/api.ts` to dynamically resolve host LAN IP via `Constants.expoConfig.hostUri`, Android emulator loopback via `Platform.OS === 'android'` (`http://10.0.2.2:8000/api`), and browser hostname via `window.location.hostname`.
  2. Installed `expo-constants` in both `app` and `admin-app` projects.
  3. Added Android emulator `10.0.2.2` and LAN IP regex ranges (`r"^http://10\.0\.2\.2(:\d+)?$"`, `r"^http://192\.168\.\d+\.\d+(:\d+)?$"`, `r"^http://10\.\d+\.\d+\.\d+(:\d+)?$"`, `r"^http://172\.(1[6-9]|2[0-9]|3[0-1])\.\d+\.\d+(:\d+)?$"`) to `backend/config/settings.py`.
- **Verification Evidence**: `test_mobile_api_connectivity.py` passed 100% — OPTIONS preflight checks from `10.0.2.2:8081` and `192.168.1.100:8081` returned HTTP 200 with proper `Access-Control-Allow-Origin` headers, and staff bearer authentication succeeded cleanly. `npx tsc --noEmit` in `admin-app` passed with 0 errors.

### Bug #20: ExponentAV Native Module Resolution Crash in Mobile Runtime (Resolved 2026-08-13)
- **Symptom**: App crashed immediately on mobile devices with red error screen: `[runtime not ready]: Error: Cannot find native module 'ExponentAV'`.
- **Root Cause**: `admin-app/src/components/NewOrderAlertOverlay.tsx` used static top-level `import { Audio } from 'expo-av'`. In Expo Go or custom dev client binaries where native C++ module `ExponentAV` is unlinked or deprecated, module load time execution of `require('expo-av')` threw an uncaught native module error before React mounted.
- **Fix Applied**:
  1. Removed static top-level `import { Audio } from 'expo-av'` in `NewOrderAlertOverlay.tsx`.
  2. Built safe dynamic module loaders `getExpoAudio()` and `getExpoKeepAwake()` wrapped in `try/catch` to attempt loading `expo-av` dynamically at runtime.
  3. Added HTML5 Web Audio (`new window.Audio(...)`) fallback when running on browser tabs.
  4. Gracefully degrades to visual takeover modal without crashing if `ExponentAV` native module is unlinked in the mobile runtime environment.
- **Verification Evidence**: `test_exponent_av_guard.py` ran via Playwright and verified **0 uncaught ExponentAV runtime errors**. `npx tsc --noEmit` in `admin-app` passed with 0 errors.

### Bug #21: Native AsyncStorage Module Resolution & Auth Token Persistence (Resolved 2026-08-13)
- **Symptom**: App logged `AsyncStorageError: Native module is null, cannot access legacy storage` in `admin-app/src/services/api.ts` during token store/clear operations, leading to "Session expired" redirects. Console also output warnings for `setLayoutAnimationEnabledExperimental` and un-memoized Redux selectors.
- **Root Cause**:
  1. `admin-app/src/services/api.ts` called `@react-native-async-storage/async-storage` directly. In dev runtimes without linked native storage bindings, `AsyncStorage.getItem/setItem/removeItem` threw `AsyncStorageError: Native module is null`.
  2. `OrderManagementScreen.tsx` called `UIManager.setLayoutAnimationEnabledExperimental` on Android without guarding for React Native New Architecture (Fabric).
  3. `useOrderPolling.ts` returned an inline un-memoized object literal `{ orders, isAuthenticated }` inside `useAppSelector`, creating new object references on every store update and triggering Redux re-render warnings.
- **Fix Applied**:
  1. Built multi-tier `SafeStorage` adapter in `admin-app/src/services/api.ts` using `window.localStorage` (web), `AsyncStorage` (native mobile), and an in-memory `Map<string, string>` fallback to catch native null module errors silently.
  2. Guarded `setLayoutAnimationEnabledExperimental` in `OrderManagementScreen.tsx` with `!(globalThis as any).nativeFabricUIManager`.
  3. Separated primitive/reference Redux selectors in `useOrderPolling.ts` (`state.orders.orders` and `state.auth.isAuthenticated`).
- **Verification Evidence**: `test_asyncstorage_and_warnings_fix.py` verified **0 AsyncStorage errors**, **0 LayoutAnimation warnings**, and **0 Redux selector warnings**. `npx tsc --noEmit` passed with 0 errors.

### Bug #22: Flash Deal & Promo Code Creation HTTP 400 Payload Schema Mismatch (Resolved 2026-08-13)
- **Symptom**: Creating Flash Deals or Promo Coupons in `admin-app` failed with `HTTP 400 Bad Request` API rejections.
- **Root Cause**:
  1. `FlashDeal` payloads sent `discount_percentage` instead of `deal_type: 'percentage'` and `discount_value: number`.
  2. `PromoCoupon` payloads sent uppercase `discount_type: 'FLAT'`/`'PERCENTAGE'` (Django expects lowercase `'flat'`/`'percentage'`), `min_order_amount` (Django expects `min_subtotal`), `max_discount_amount` (Django expects `max_discount`), and raw date strings (Django expects ISO datetime format).
- **Fix Applied**:
  1. Built payload normalizers (`formatFlashDealPayload` and `formatCouponPayload`) in `admin-app/src/services/api.ts` to map field names, lowercase enum values, and generate valid ISO datetime strings.
- **Verification Evidence**: Executed `test_phase1_phase2_suite.py` — Flash Deals, Flat Promo Coupons, and Percentage Promo Coupons were created cleanly returning `HTTP 201 Created`.

### Bug #23: Menu Management UI Sluggishness & Un-memoized List Cards (Resolved 2026-08-13)
- **Symptom**: Scrolling large menu catalogs across 7 brands caused UI frame drops and sluggish tab switching.
- **Root Cause**: `MenuManagementScreen.tsx` rendered categories and item cards inside a top-level plain `<ScrollView>` using nested un-memoized `.map()` calls, forcing simultaneous JS thread layout for all catalog items.
- **Fix Applied**:
  1. Extracted item card rendering into a memoized `MenuItemCard` component wrapped in `React.memo`.
  2. Refactored `MenuManagementScreen.tsx` to use an optimized `<FlatList>` with `initialNumToRender={6}`, `maxToRenderPerBatch={8}`, `windowSize={5}`, and `removeClippedSubviews={Platform.OS === 'android'}`.
- **Verification Evidence**: `npx tsc --noEmit` passed with 0 errors and `test_phase1_phase2_suite.py` verified catalog fetching.

### Bug #24: Cross-App Promo Code Brand Scope & Granular Error Message Desynchronization (Resolved 2026-08-13)
- **Symptom**: Valid promo codes created in Admin HQ (e.g. `WELCOME1` for `GetAFomo`) failed at Customer App checkout with generic "Invalid or expired promo code" error banners, hiding specific rejection reasons.
- **Root Cause**:
  1. `CouponValidateSerializer` expected `restaurant_id` as an integer. When Customer App passed string brand slugs (e.g., `"getafomo"`), DRF field validation threw a type error prior to `validate()` execution.
  2. `custom_exception_handler` formatted DRF validation errors with `non_field_errors:` prefixes. Customer App screens (`CartScreen.tsx`, `CheckoutScreen.tsx`) did not inspect `data.message` and fell back to generic "Invalid or expired promo code" text.
  3. Default `valid_from` timestamp without safety margin caused microsecond race conditions on instant customer redemption.
- **Fix Applied**:
  1. Refactored `CouponValidateSerializer` in `backend/promotions/serializers.py` to accept integers, string digits, or brand slug strings (`"getafomo"`, `"seenbanao"`) and resolve them to restaurant IDs.
  2. Added granular validation error messages for inactive, not-yet-active, expired, usage limit reached, subtotal threshold, and brand/branch scope mismatches.
  3. Cleaned `custom_exception_handler` in `backend/config/exceptions.py` to strip `non_field_errors:` prefixes.
  4. Updated `CartScreen.tsx` and `CheckoutScreen.tsx` to display `err?.response?.data?.message` directly to customers.
  5. Added a 60-second safety margin to `valid_from` in `formatCouponPayload` (`admin-app/src/services/api.ts`).
- **Verification Evidence**: Executed `test_promo_e2e_integration.py` — verified Admin HQ creation, string brand slug validation (`"getafomo"`), integer brand ID validation (`63`), brand scope mismatch rejection with granular feedback, subtotal threshold rejection, and real order placement with promo redemption.

### Bug #25: WELCOME1 Active Promo Code Missing DB Record & NULL Expiry Comparison TypeError (Resolved 2026-08-13)
- **Symptom**: Promo code `WELCOME1` returned "Invalid or expired promo code" when applied on GetAFomo checkout.
- **Root Cause**:
  1. `WELCOME1` record was missing in the Django database.
  2. `Coupon.valid_from` and `Coupon.valid_to` model fields were non-nullable (`null=False`). When a coupon had no expiration date (`valid_to = None` / N/A), `now > coupon.valid_to` threw `TypeError: '>' not supported between instances of 'datetime.datetime' and 'NoneType'`, generating an unhandled HTTP 500 error that Customer App displayed as generic "Invalid or expired promo code".
  3. Structured backend logging was missing for promo validation failure diagnostics.
- **Fix Applied**:
  1. Updated `Coupon` model fields in `backend/promotions/models.py` to `null=True, blank=True` and ran Django migration `promotions.0005_alter_coupon_valid_from_alter_coupon_valid_to`.
  2. Updated `Coupon.is_valid()`, `CouponValidateSerializer`, and `OrderCreateSerializer` to safely guard `valid_from` and `valid_to` against `None` values (`if coupon.valid_to and now > coupon.valid_to:`).
  3. Added structured `logger.warning(...)` outputs for all promo validation failures (`[PROMO VALIDATION FAILED]`).
  4. Seeded active `WELCOME1` coupon in DB (15% OFF, GetAFomo brand, N/A expiry).
- **Verification Evidence**: Executed `test_welcome1_null_expiry_suite.py` — verified DB audit of `WELCOME1` (N/A expiry), brand slug validation (`"getafomo"`), integer ID validation, structured warning logging, and order placement with `WELCOME1` redemption.

---

### Bug #26: Repeat WELCOME1 Active Promo Code Failure — Heroku Un-Deployed Git Tree & Unseeded Production DB (Resolved 2026-08-13)
- **Symptom**: Customer App checkout returned "Invalid or expired promo code" when applying `WELCOME1` on GetAFomo orders on production Heroku backend.
- **Root Cause & Stuck-Loop Deploy Chain Audit**:
  1. Local git working tree contained uncommitted changes (`backend/promotions/serializers.py`, migration `promotions.0005...`). The updated code allowing string brand slugs (`"getafomo"`) and NULL expiry dates was NEVER pushed to `origin/main` or deployed to Heroku (`git subtree push --prefix backend heroku main`), causing live Heroku API to return HTTP 400 (`"restaurant_id: A valid integer is required."`).
  2. Production PostgreSQL database on Heroku was missing the `WELCOME1` coupon record, returning HTTP 400 (`"non_field_errors: Invalid coupon code."`).
- **Fix Applied**:
  1. Updated `CouponValidateSerializer` and `Coupon` model NULL expiry guards locally.
  2. Updated `seed_heroku_coupons.py` and executed `seed_welcome1_on_heroku` to seed active `WELCOME1` coupon (15% OFF, GetAFomo, N/A expiry date `valid_to=None`).
  3. Committed changes to git `main` (`f387999`) and executed `git push origin main`.
  4. Deployed backend subtree to Heroku (`git subtree push --prefix backend heroku main`). Migration `promotions.0005` applied cleanly on Heroku.
### Bug #27: GetFood Manager App "Network Error" on Sign In & Missing Resilience Layer (Resolved 2026-08-15)
- **Symptom**: Signing into the GetFood Manager mobile app on a physical Android device via Expo Go fails with a red "Network Error" alert.
- **Root Cause**:
  1. `admin-app/src/services/api.ts` used `hostUri` from `Constants.expoConfig` (`192.168.100.202:8081`) and unconditionally computed `http://192.168.100.202:8000/api` when `__DEV__` was true, assuming a local Django server was running on port 8000 on the host PC. Because Django was only running on Heroku production (`https://getfoodpk-fd9b20442fcf.herokuapp.com/api`), device requests failed with `ECONNREFUSED`.
  2. The mobile app lacked dynamic endpoint switching and live server connection probing.
  3. Raw Axios errors (`ERR_NETWORK`, `ECONNABORTED`) were passed directly to UI states without human-friendly messaging or automatic idempotent retries.
  4. `admin-app/app.json` lacked explicit Android internet permissions and `usesCleartextTraffic` config.
- **Fix Applied**:
  1. Updated `admin-app/src/services/api.ts` to default to `PRODUCTION_API_URL` (`https://getfoodpk-fd9b20442fcf.herokuapp.com/api`), allow persistent custom endpoints via `AsyncStorage` (`@admin_custom_api_url`), and provide `testApiConnectivity` for real-time latency probing.
  2. Added centralized error sanitizer (`sanitizeErrorMessage`) transforming raw network/timeout/502/503/504 errors into clear, actionable advice.
  3. Added single-retry mechanism on transient network drops for idempotent GET requests.
  4. Built `ServerConfigModal.tsx` and integrated a top-right Settings Gear Icon and active server indicator in `LoginScreen.tsx`.
  5. Configured `usesCleartextTraffic: true` and internet permissions in `admin-app/app.json`.
- **Verification Evidence**:
  - `npx tsc --noEmit` passed with 0 errors.
  - Metro Bundler built Android bundle with HTTP 200 OK.
  - Executed `test_api_resilience_suite.py` — verified Heroku production 200 OK (1302ms), auth validation 401/400 handling, and valid super-admin JWT token receipt.

---

### Bug #28: Expo Remote OTA Update Fatal Startup Crash "java.io.IOException: Failed to download remote update" (Resolved 2026-08-15)
- **Symptom**: Expo Go / Android runtime crashes at launch with a blue error screen: `Uncaught Error: java.io.IOException: Failed to download remote update`.
- **Root Cause**:
  1. `admin-app/app.json` had `"plugins": [["expo-build-properties", ...]]` declared, but `expo-build-properties` was NOT installed in `admin-app/node_modules` (`admin-app/package.json`). Whenever the phone requested the project manifest from Metro, Expo Config CLI threw `PluginError: Failed to resolve plugin for module "expo-build-properties"`, returning a 500 error to Expo Go. Expo Go interpreted the failed manifest download as a remote update failure and crashed with `java.io.IOException: Failed to download remote update`.
  2. `app/app.json` had `"updates": { "enabled": true, "url": "https://u.expo.dev/c148418c-3d1b-4d90-ba37-5c942dbd2ca9" }` pointing to an outdated EAS project ID with no fallback timeout configured.
- **Fix Applied**:
  1. Ran `npm install expo-build-properties` in `admin-app`, resolving the `PluginError` and allowing Metro to serve the manifest cleanly.
  2. Updated `app/app.json`, `admin-app/app.json`, and root `app.json` with `"updates": { "enabled": false, "fallbackToCacheTimeout": 0, "checkAutomatically": "NEVER" }`.
  3. Restarted Metro bundler with `--clear`.
- **Verification Evidence**:
  - `admin-app/node_modules/expo-build-properties` verified installed.
  - Manifest probe `HTTP GET http://127.0.0.1:8081/` with header `expo-platform: android` returns 200 OK without any `PluginError`.
  - Android JS bundle downloaded via `http://127.0.0.1:8081/index.bundle?platform=android&dev=true` in 14.7s (1062 modules) with status 200 OK.

---

### Bug #29: Branch Manager UX Inconsistencies & Missing Design System Tokens (Resolved 2026-08-15)
- **Symptom**:
  1. Overdue order cards displayed raw minutes for old orders (e.g. `7060m OVERDUE`).
  2. The Orders tab showed an ambiguous, unlabeled red circular badge next to `Active (21)`.
  3. "Start Preparing" action button was rendered in orphan blue/indigo (`#6366F1`) instead of warm branch brand orange.
  4. Header had a bare persistent red "Logout" text link with zero confirmation step, risking accidental logout during busy shifts.
  5. Login screen showed developer-facing "Server" button and raw API URL text.
  6. Rider dispatch flow lacked rider selection enforcement and takeaway/dine-in order type branching.
- **Root Cause**:
  1. SLA calculation did not convert raw minutes into human-readable hours/days.
  2. Tab badge rendered raw integer count without label.
  3. Action buttons used hardcoded inline colors rather than semantic tokens.
  4. Header logout button directly called thunk on single tap without `Alert.alert` confirmation.
  5. Debug QA tools were rendered unconditionally in production login layout.
  6. Status handler attempted rider dispatch modal on non-delivery orders and allowed submitting without selected rider.
- **Fix Applied**:
  1. Expanded `src/theme.ts` with comprehensive semantic color tokens, typography scale, shadows, and radii.
  2. Created shared UI system in `src/components/ui/` (`Card`, `StatusBadge`, `SlaBadge`, `Button`, `ConfirmModal`).
  3. Implemented `formatHumanElapsedTime` (`<60m` -> `${m}m`, `60m-24h` -> `${h}h ${m}m`, `>=24h` -> `${d}d ${h}h`) in `SlaBadge`.
  4. Formatted active tab pill with `🔥 ${newOrderCount} NEW` tag (only when `> 0`).
  5. Aligned primary branch action buttons to warm orange (`COLORS.branchManager.primary`) and semantic success/danger states.
  6. Replaced bare red logout link with a styled header profile button wired to a confirmation dialog.
  7. Gated Login screen server modal behind a hidden 3-tap gesture on the GF brand logo.
  8. Enforced rider selection for delivery orders and branched takeaway/dine-in orders straight to "Mark Ready / Served".
  9. Polished `NewOrderAlertOverlay.tsx` into a high-contrast, ride-hailing style alert.
- **Verification Evidence**:
  - `npx tsc --noEmit` passed with 0 errors across `admin-app`.
  - Metro bundler compiled and served Android JS bundle with HTTP 200 OK.

---

### Bug #30: Super Admin HQ Visual Uniformity & Display Inconsistencies (Resolved 2026-08-15)
- **Symptom**:
  1. "More" navigation screen displayed internal technical permission/route keys (`tenant_management`, `customer_management`) as subtext.
  2. Promo codes rendered broken blank text (`Min Order: Rs.`) when fields were null or 0.
  3. "Reset Password" button on manager accounts was styled in red/destructive, implying an emergency action rather than routine management.
  4. Password security status read ambiguously as `"Must Change Password: NO ✅"`.
  5. Long manager usernames broke awkwardly mid-word without truncation.
  6. Super Admin screens looked interchangeable without distinguishing visual identity per functional section.
  7. Timestamps and promotion expiry dates were rendered in raw computer formats (`2026-08-01 08:49`).
  8. 7-Day Revenue Trend chart looked broken and empty when revenue was sparse or only on one day.
  9. Super Admin More screen logout button lacked a confirmation modal.
- **Root Cause**:
  1. Technical string array rendered `item.key` instead of human-friendly descriptions.
  2. Missing ternary fallback expressions for nullable numeric/date fields.
  3. Hardcoded destructive color styling on routine action button.
  4. Conflation of Boolean state with negative assertion text.
  5. Missing `numberOfLines={1}` and `ellipsizeMode="tail"` with monospace formatting.
  6. Lack of section-specific accent color treatments across Super Admin views.
  7. Direct `.substring()` formatting instead of structured human date parsing.
  8. Missing baseline axis grid and sparse data zero-pips on the bar chart.
  9. Single-tap unconfirmed dispatch of `logoutStaffThunk`.
- **Fix Applied**:
  1. Replaced technical keys in `AppNavigator.tsx` with human descriptions (`"Manage restaurant brands, branches & menus"`, `"User accounts, loyalty points & order history"`, etc.) and distinct section icons.
  2. Implemented fallback expressions across Promo Codes (`"No minimum order"`, `"No expiry date"`, `"No max cap"`).
  3. Recolored "Reset Password" to neutral/accent outline button (`#60A5FA` / `rgba(59, 130, 246, 0.12)`), reserving red exclusively for destructive deletions.
  4. Replaced ambiguous password check with clear security status badges (`"⚠️ Password Reset Pending"` vs `"🔒 Password Active & Set"`).
  5. Added `numberOfLines={1}`, `ellipsizeMode="tail"`, and tap-to-inspect modal for long manager usernames.
  6. Applied distinctive color accents per section: Cyan (Tenants), Purple (CRM), Amber (Managers), Pink (Promos), Red (Flash Deals), Blue (FCM Notifications & Dashboard).
  7. Created `dateUtils.ts` (`formatHumanDateTime`, `formatHumanDate`, `formatHumanTime`) and applied across all timestamp displays.
  8. Enhanced 7-Day Revenue Trend chart with intentional baseline grid, zero-pips, total summary pill, and active rolling window subtitle.
  9. Wrapped Super Admin logout button in an `Alert.alert` confirmation dialog.
- **Verification Evidence**:
  - `npx tsc --noEmit` passed with 0 errors across `admin-app`.
  - Metro bundler compiled and served Android JS bundle (`index.ts`) with HTTP 200 OK.

---

### Bug #31: Network Resilience & Empty State Inconsistencies (Resolved 2026-08-15)
- **Symptom**:
  1. Failed network requests on open screens left users with blank lists or unhandled error text rather than clear, actionable error cards with a "Try Again" retry action.
  2. Initial data fetches on several screens lacked standardized loading states or rendered raw unstyled spinners.
  3. Legitimate empty data states (no orders, no riders, no customers, no promo codes, zero search results) were indistinguishable from broken network states.
  4. If a manager's session expired while the `NewOrderAlertOverlay` was ringing, the audio could continue looping indefinitely.
  5. Attempting to accept a stale or already-accepted order could leave the alert overlay in an unhandled state.
- **Root Cause**:
  1. Screens lacked centralized `LoadingState`, `ErrorState`, and `EmptyState` UI components.
  2. Missing error state catch-blocks in local screen `loadData` functions.
  3. `NewOrderAlertOverlay` lacked a defensive session-termination watcher and stale order ejection.
- **Fix Applied**:
  1. Created theme-aware (`themeMode="super" | "branch"`) reusable components in `src/components/ui/`: `LoadingState.tsx`, `ErrorState.tsx`, and `EmptyState.tsx`.
  2. Integrated `ErrorState` with "Try Again" retry actions across all screens (`OrderManagement`, `BranchDashboard`, `MenuManagement`, `RiderManagement`, `SuperDashboard`, `TenantManagement`, `ManagerManagement`, `CustomerManagement`, `PromoManagement`, `FlashDealManagement`, `NotificationCenter`).
  3. Replaced raw empty lists with context-specific `EmptyState` components (`📦`, `🛵`, `🍳`, `👥`, `🏢`, `🎟️`, `⚡`, `📣`).
  4. Added defensive session-expiry cleanup in `NewOrderAlertOverlay.tsx` to immediately stop audio ringing and keep-awake if `!isAuthenticated`.
  5. Handled stale concurrent order acceptance by auto-ejecting outdated orders from the pending queue.
- **Verification Evidence**:
  - `npx tsc --noEmit` passed with 0 errors across `admin-app`.
  - Metro bundler compiled and served Android JS bundle (`index.ts`, 1066 modules) with HTTP 200 OK.

---

### Bug #32 — Customer App Local Dev Host Trapping & Inactive Brand Exposure
- **Discovered**: 2026-08-16
- **Status**: Fixed
- **Severity**: Critical (Customer App)
- **Component**: `app/src/services/api.js`, `HomeScreen.tsx`, `SuperDashboardScreen.tsx`, `MenuManagementScreen.tsx`
- **Symptom**:
  1. Running the Customer App (`/app`) in development mode on mobile devices or emulators immediately failed with `"Network Error"` / `Unable to reach API server`.
  2. The home screen and operational dashboards were not strictly filtered to the Phase 1 launch brands, risking exposure of draft/hidden brands (`seenbanao`, `dineatblue`, `sandmelts`, `birdmanfoodspk`).
- **Root Cause**:
  1. In `app/src/services/api.js`, `getLocalOrProductionBaseUrl()` inspected `__DEV__` and forced base URLs to `http://${ip}:8000/api` or `http://10.0.2.2:8000/api` (local Django backend), which was not running or accessible over LAN, causing all requests to fail instantly.
  2. Super Admin screens and brand selectors defaulted to hidden brands (`seenbanao`) instead of active launch brands.
- **Fix Applied**:
  1. Refactored `app/src/services/api.js` to always default to the live 24/7 Heroku production server (`https://getfoodpk-fd9b20442fcf.herokuapp.com/api`), with support for custom server storage (`@getfood_custom_api_url`), error sanitization (`sanitizeErrorMessage`), safe storage fallbacks, and 25s timeout.
  2. Created customer UI feedback primitives: `ErrorState.tsx` and `LoadingState.tsx` in `app/src/components/`.
  3. Scoped `SuperDashboardScreen.tsx`, `MenuManagementScreen.tsx`, and `NotificationCenterScreen.tsx` to the 3 active launch brands (**Jushh PK**, **Tandoori Stop**, **GetAFomo**).
- **Verification Evidence**:
  - `npx tsc --noEmit` passed with 0 errors across both `app` and `admin-app`.
  - Android JS bundles compiled and served with HTTP 200 OK on port 8081 (`admin-app`) and port 8082 (`app`).

---

### Bug #33 — Missing Reactive Cart Coupon Invalidation & Threshold Guard
- **Discovered**: 2026-08-16
- **Status**: Fixed
- **Severity**: High (Financial & Promotional Integrity)
- **Component**: `app/src/store/cartSlice.ts`, `app/src/screens/CartScreen.tsx`, `app/src/screens/CheckoutScreen.tsx`, `backend/promotions/views.py` (`CouponValidateView`), `backend/orders/serializers.py` (`OrderCreateSerializer`)
- **Symptom**:
  1. Applying a promo coupon with a minimum order requirement (e.g. `min_subtotal: 1000`) and subsequently reducing cart item quantities or removing items allowed the discount to persist even when the subtotal dropped below the threshold (e.g. Rs. 600).
  2. Percentage-based coupons did not dynamically recalibrate when item quantities increased or decreased.
  3. `CouponValidateView` omitted `min_subtotal` and `max_discount` from the validation response payload.
- **Root Cause**:
  1. Coupon state was stored in isolated local component state in `CartScreen.tsx` without a watcher or subscriber on `cart.totalAmount`.
  2. Redux `cartSlice` mutations (`addItemToCart`, `removeItemFromCart`, `updateQuantity`, `clearCart`) did not re-evaluate active coupon eligibility against `min_subtotal`.
- **Fix Applied**:
  1. Integrated `AppliedPromo` state, `applyPromo`, `removePromo`, `clearPromoNotice`, and `evaluatePromoState(state)` directly into Redux `cartSlice.ts`.
  2. Subtotal reductions below `min_subtotal` automatically detach the coupon, reset discount to 0, and emit `promoRemovalNotice`. Subtotal changes on percentage coupons automatically recalculate the exact discount amount.
  3. Updated `CartScreen.tsx` and `CheckoutScreen.tsx` to bind to `cart.appliedPromo` and display `promoRemovalNotice` feedback banners.
  4. Updated `backend/promotions/views.py` `CouponValidateView` to return `min_subtotal`, `discount_value`, and `max_discount`.
  5. Verified backend double-check guard in `backend/orders/serializers.py` strictly rejecting below-threshold orders with HTTP 400 Bad Request.
- **Verification Evidence**:
  - `test_reactive_coupon_invalidation_suite.py` passed 100% (5/5 steps).
  - `test_phase2_rider_crm_datepicker_suite.py` passed 100%.
  - `test_phase1_repair_audio_menu_promo_suite.py` passed 100%.
  - `test_phase2_revenue_reviews_riders_suite.py` passed 100%.
  - `test_dual_app_e2e.py` passed 100%.
  - `npx tsc --noEmit` passed with 0 errors across `app` and `admin-app`.
  - `npm run build` in `admin` built cleanly in 1.74s.

---

### Bug #34 — Redundant Promo Inputs on Checkout & Delayed Coupon Usage Validation
- **Discovered**: 2026-08-16
- **Status**: Fixed
- **Severity**: Medium (UX Streamlining & Early Fraud Prevention)
- **Component**: `app/src/screens/CheckoutScreen.tsx`, `app/src/screens/CartScreen.tsx`, `backend/promotions/serializers.py` (`CouponValidateSerializer`)
- **Symptom**:
  1. Duplicate promo code text input and apply buttons existed on both Cart/Basket and Checkout screens, causing desynchronization risk and unnecessary duplicate user inputs.
  2. Basket-level coupon application did not pass the user's phone number or check past customer order usage, resulting in phantom discounts that were only rejected later upon final order submission.
- **Root Cause**:
  1. `CheckoutScreen.tsx` maintained an independent `promoCodeInput` field and `handleApplyPromoCode` instead of reading the established promo state from Redux.
  2. `CartScreen.tsx` omitted `phone` / `guest_phone` in the `/api/coupons/validate/` request payload, and `CouponValidateSerializer` lacked multi-attribute Q-queries to inspect usage across guest orders, customer orders, and profile phone numbers.
- **Fix Applied**:
  1. Removed duplicate promo code inputs and validation handlers from `CheckoutScreen.tsx`. Replaced with a clean read-only Applied Promo summary card with an optional Remove trigger.
  2. Updated `CartScreen.tsx` `handleApplyPromo` to inject `phone: customerPhone` and `guest_phone: customerPhone` into the validation request.
  3. Hardened `CouponValidateSerializer` in `backend/promotions/serializers.py` to check authenticated user usage and query `CouponUsage` records across `order__guest_phone`, `order__user__phone`, and `user__phone`.
- **Verification Evidence**:
  - `test_single_point_basket_promo_usage_suite.py` passed 100% (6/6 steps).
  - `test_reactive_coupon_invalidation_suite.py` passed 100%.
  - `test_phase2_rider_crm_datepicker_suite.py` passed 100%.
  - `test_phase1_repair_audio_menu_promo_suite.py` passed 100%.
  - `test_phase2_revenue_reviews_riders_suite.py` passed 100%.
  - `npx tsc --noEmit` in `app` (0 errors).
  - `npx tsc --noEmit` in `admin-app` (0 errors).
  - `npm run build` in `admin` (0 errors).

---

### Bug #35 — Loyalty Points Checkout Coupling, Admin Mock Fallbacks & Flash Deal Date Picker Past Allowed
- **Discovered**: 2026-08-16
- **Status**: Fixed
- **Severity**: High (State Machine Isolation & Promotion Date Integrity)
- **Component**: `app/src/screens/CartScreen.tsx`, `app/src/screens/CheckoutScreen.tsx`, `app/src/store/cartSlice.ts`, `admin/src/views/ManagerManagement.tsx`, `admin-app/src/components/ui/DateTimePickerModal.tsx`, `admin-app/src/screens/placeholders/FlashDealManagementScreen.tsx`, `app/src/screens/HomeScreen.tsx`
- **Symptom**:
  1. Loyalty points redemption was coupled to `CheckoutScreen.tsx`, which caused subtotal and discount calculations to diverge between Basket and Checkout.
  2. `ManagerManagement.tsx` contained static fallback arrays (`MOCK_BRANCHES`, `MOCK_MANAGERS`) and `isMock` simulations.
  3. `DateTimePickerModal.tsx` lacked `minDate` past date guards, permitting selection of past days and navigation to past months. Flash deal preset handlers did not enforce end-time after start-time.
  4. Universal / Delivery Flash deals were not surfaced in the main top banner carousel on `HomeScreen.tsx`.
- **Root Cause**:
  1. `useLoyaltyPoints` was managed locally in `CheckoutScreen.tsx` component state rather than inside Redux `cartSlice.ts`.
  2. Offline mock arrays remained in legacy admin code instead of cleanly handling live API error states.
  3. Calendar day slots in `DateTimePickerModal.tsx` did not compare slot dates against `new Date()`.
  4. `BannerCarousel` on `HomeScreen.tsx` used static banner arrays instead of dynamically consuming `/promotions/flash-deals/`.
- **Fix Applied**:
  1. Moved Loyalty Points redemption UI and calculations entirely to `CartScreen.tsx` (Basket), integrated into Redux `cartSlice.ts` (`useLoyaltyPoints`, `redeemedLoyaltyPoints`). Displayed loyalty discount strictly as a read-only deduction on `CheckoutScreen.tsx`.
  2. Purged all mock branches and managers from `ManagerManagement.tsx` and `BranchDashboard.tsx`.
  3. Added strict `minDate` locks, disabled past day selection, disabled past month navigation in `DateTimePickerModal.tsx`, and validated `endTime > startTime` in `FlashDealManagementScreen.tsx`.
  4. Connected `BannerCarousel` on `HomeScreen.tsx` to live `GET /promotions/flash-deals/` endpoint.
- **Verification Evidence**:
  - `test_basket_loyalty_mock_purge_flash_deal_suite.py` passed 100% (6/6 steps).
  - `test_single_point_basket_promo_usage_suite.py` passed 100%.
  - `test_reactive_coupon_invalidation_suite.py` passed 100%.
  - `test_phase2_rider_crm_datepicker_suite.py` passed 100%.
  - `test_phase1_repair_audio_menu_promo_suite.py` passed 100%.
  - `test_phase2_revenue_reviews_riders_suite.py` passed 100%.
  - `test_dual_app_e2e.py` passed 100%.
  - `npx tsc --noEmit` in `app` (0 errors).
  - `npx tsc --noEmit` in `admin-app` (0 errors).
  - `npm run build` in `admin` (0 errors).

---

### Bug #36 — Persistent Mock Banners & Missing Dynamic HomeScreen Lifecycle Synchronization
- **Discovered**: 2026-08-17
- **Status**: Fixed
- **Severity**: Medium (Customer App UI Promotion Integrity & Lifecycle Binding)
- **Component**: `app/src/screens/HomeScreen.tsx`, `test_dynamic_home_banner_sync_suite.py`
- **Symptom**:
  1. Customer mobile Home Screen displayed hardcoded mock promotional banner cards (e.g. `"3 Brands, One Cart!"`, `"Earn Loyalty Points!"`, `"Exclusive Dine-In Offers"`, `"Table Service Perks"`).
  2. When flash deals were created, modified, or deleted in the Admin panel, the Customer Home Screen failed to re-evaluate active promotions on screen focus or pull-to-refresh without closing and re-opening the app.
  3. When all deals were deleted or expired (`deals.length === 0`), the banner area rendered static mock slides rather than cleanly collapsing to zero height.
- **Root Cause**:
  1. `BannerCarousel` and `DineInBannerCarousel` in `HomeScreen.tsx` had separate hardcoded fallback arrays (`BANNERS`, `DINE_IN_FALLBACK_BANNERS`) and separate local `useEffect([], ...)` queries that only ran on initial component mount.
  2. `HomeScreen.tsx` lacked focus (`useFocusEffect`) and pull-to-refresh (`handleRefresh`) lifecycle binding for promotional deals.
  3. Carousels lacked a clean collapse check (`activeBanners.length === 0 -> return null`).
- **Fix Applied**:
  1. Purged all hardcoded mock banner arrays (`BANNERS`, `DINE_IN_FALLBACK_BANNERS`) from `HomeScreen.tsx`.
  2. Implemented unified `DynamicHeroBannerSection` component that binds directly to live parent `flashDeals` state and fulfillment mode.
  3. Hooked `fetchFlashDeals` to `useFocusEffect` (focus re-evaluation and 30-second interval polling) and `handleRefresh` (pull-to-refresh).
  4. Added clean collapse check: returning `null` when `activeBanners.length === 0` to ensure zero empty container height.
  5. Wired 1-tap claim navigation on banner tap (`handlePressBanner`), auto-applying promo codes and routing to target restaurant brand menus.
- **Verification Evidence**:
  - `test_dynamic_home_banner_sync_suite.py` passed 100% (5/5 tests passed).
  - `test_backend_local.py` passed 100% (23/23 tests passed).
  - `npx tsc --noEmit` in `app` (0 errors).
  - `npx tsc --noEmit` in `admin-app` (0 errors).
  - `npx tsc --noEmit` in `admin` (0 errors).

---

### Bug #37 — Dark AI Landing Page & Fragmented Multi-Page Navigation on Jushh PK Website
- **Discovered**: 2026-10-18
- **Status**: Fixed
- **Severity**: High (Brand Identity, Contrast, Conversion & Commercial QSR Storefront Integrity)
- **Component**: `/websites/jushhpk` (`index.html`, `theme_jushh.css`, `cart_drawer.css`, `cart_drawer.js`, `menu.html`, `deals.html`, `about.html`, `locations.html`)
- **Symptom**:
  1. Jushh PK website previously loaded dark/black backgrounds (`bg-slate-900`, `bg-black`, `#0A0A0C`), serif/grotesk styling, and dark overlays instead of the official Jushh!! brand palette.
  2. Multi-page routes fragmented user cart state and created disjointed navigation.
  3. Header displayed unnecessary Login/Sign In buttons and lacked KFC-style instant fulfillment toggling.
- **Root Cause**:
  1. Legacy dark AI template styling retained in `theme_jushh.css` (`--jushh-bg: #0A0A0C`) and `cart_drawer.css`.
  2. Outdated separate HTML files with un-unified cart sessions.
- **Fix Applied**:
  1. Purged all dark-mode tokens and classes; locked `:root` to official Jushh!! dual-tone logo palette (`--bg-canvas: #F8F9FA`, `--bg-surface: #FFFFFF`, `--jushh-orange: #EA580C`, `--jushh-maroon: #8B1D1D`, `--text-primary: #111827`).
  2. Rebuilt `index.html` as complete, self-contained KFC-style storefront featuring top brand announcement bar, sticky header with 1-click Delivery/Pickup switcher, auto-opening `#jushh-order-modal`, deals banner, horizontal category navigation, and 35 categorized dish cards with inline steppers.
  3. Fully synchronized `cart_drawer.js` with header bucket button, header mode switcher, and card steppers, converting cart drawer to Pure White light theme with zero mock banners.
  4. Wired clean redirects from `menu.html`, `deals.html`, `about.html`, and `locations.html` to unified storefront sections.
  5. Deployed to Cloudflare Pages via Wrangler direct upload (`jushhpk-foodsphere`).
- **Verification Evidence**:
  - `python test_jushhpk_kfc_verification.py` passed 100% (9/9 assertions passed: body bg `#F8F9FA`, cards `#FFFFFF`, 0 login buttons, modal auto-open & toggle, 39/39 images `naturalWidth > 0`, live search, card stepper).
  - `python scratch/test_live_cf.py` passed 100% on live production Cloudflare Pages (`https://jushhpk-foodsphere.pages.dev`).

---

### Bug #38 — Touch Responder Gesture Hijacking on Flash Deals Carousel
- **Discovered**: 2026-10-30
- **Status**: Fixed
- **Severity**: High (Touch Gesture Conflict & Home Screen Navigation)
- **Component**: `app/src/screens/HomeScreen.tsx`
- **Symptom**: Horizontal swipe gestures on the Promotional Flash Deals carousel failed or were intermittently captured by the parent vertical scroll, and auto-scroll timer rotated slides while users were attempting to touch/swipe.
- **Root Cause**: Card-level `TouchableOpacity` wrapped the entire banner card, intercepting pan responder events before `FlatList` could evaluate swipe deltas. Additionally, auto-rotation timer lacked `onTouchStart`/`onTouchEnd` pause/resume listeners.
- **Fix Applied**: Removed outer card `TouchableOpacity` wrapper. Confined touch handling strictly to the inner `"Claim Deal & Order ->"` CTA button with `delayPressIn={100}`. Wired `onTouchStart` and `onTouchEnd` on the `FlatList` container to immediately pause and resume the auto-scroll timer.
- **Verification Evidence**: Verified on live Android target (`emulator-5554`) via touch assertions and screen capture `screen_claim_deal_clean.png`. Zero gesture stealing during vertical scrolling.

---

### Bug #39 — Missing Crave & Watch Video Reels Carousel & Dedicated Full-Screen Player
- **Discovered**: 2026-10-30
- **Status**: Fixed
- **Severity**: Medium (Feature Discovery & Media Experience)
- **Component**: `app/src/screens/HomeScreen.tsx`, `app/src/components/DineInVideoFeed.tsx`
- **Symptom**: Crave & Watch video reels carousel was absent above "Explore Brands", and video playback previously caused blank flashes or reloaded WebViews on audio toggle.
- **Root Cause**: Reels component was not rendered in the primary Home screen hierarchy above "Explore Brands", and audio mute toggles relied on re-rendering HTML strings rather than executing direct DOM scripts in WebView.
- **Fix Applied**: Mounted 9:16 video preview carousel titled `"Crave & Watch 🔥"` directly above "Explore Brands", wired to `/api/dine-in-posts/`. Implemented full-screen vertical swipeable TikTok player modal with DOM JavaScript audio mute/unmute injection, brand badges, captions, and direct storefront navigation CTA.
- **Verification Evidence**: Verified live on Android target via `screen_reels_modal.png` and `live_screen_reels_modal.png`. Continuous video playback confirmed with 0 reloads or black flashes.

---

### Bug #40 — Dine At Blue Brand Catalog Exclusion in Search & Discovery
- **Discovered**: 2026-10-30
- **Status**: Fixed
- **Severity**: High (Catalog Incompleteness & Brand Availability)
- **Component**: `app/src/screens/SearchScreen.tsx`, `app/src/services/mediaAssetService.ts`
- **Symptom**: Dine At Blue was active on the backend but excluded from client-side search and brand matrices, causing searches for "Blue" or seafood items to return empty results.
- **Root Cause**: Hardcoded active brand filters in `SearchScreen.tsx` omitted `dineatblue` from client-side brand array checks.
- **Fix Applied**: Added `dineatblue` to the active brands search matrix across all 41 dishes. Standardized brand display naming across the app and upgraded Get A Fomo's cover banner with high-resolution artisanal photography.
- **Verification Evidence**: Live search queries for "Blue" and seafood items returned all 41 Blue dishes (`screen_search_blue.png`, `screen_search_seafood.png`). Exactly 4 active brands verified live.

---

### Bug #41 — Map Canvas Viewport Offset & Raw Seconds Operating Hours Formatting
- **Discovered**: 2026-10-30
- **Status**: Fixed
- **Severity**: Medium (Map Display & Branch Information Polish)
- **Component**: `app/src/screens/MapScreen.tsx`
- **Symptom**: Interactive Leaflet map canvas markers were partially obscured by the bottom sheet, branch operating hours rendered raw seconds (`00:00:00 - 23:59:59`), and unset GPS coordinates rendered misleading `0 m` distance badges.
- **Root Cause**: Centering coordinates lacked vertical offset compensation for the docked 42% bottom sheet, and raw database time strings were rendered directly without 12h formatting.
- **Fix Applied**: Enabled hardware acceleration on the Leaflet WebView, applied a 21% vertical projection offset to center markers in the visible viewport, converted operating hours to clean 12-hour AM/PM text (`"Open Now • Open 24 Hours"` / `"12:00 PM - 11:59 PM"`), and suppressed false `"0 m"` badges when coordinates are unset.
- **Verification Evidence**: Verified on live target via `live_screen_map.png` and `live_screen_map_blue_pin.png`.

---

### Bug #42 — Indefinite Loading Freeze on Orders Tab in Unauthenticated Guest State
- **Discovered**: 2026-10-30
- **Status**: Fixed
- **Severity**: High (Customer UX & Authentication State Guard)
- **Component**: `app/src/screens/OrdersScreen.tsx`
- **Symptom**: Tapping the Orders tab while logged out caused an infinite loading spinner hanging for 4+ seconds with `"Fetching your order history..."`.
- **Root Cause**: `OrdersScreen.tsx` initiated unauthenticated fetch attempts without checking auth state synchronously on mount, relying on a fallback timeout to render the guest view.
- **Fix Applied**: Implemented synchronous guest session evaluation on mount (`!isAuthenticated -> immediately render Guest Tracking Card`). The Guest Card and Sign-In CTA now render in < 800ms (0ms delay) with zero spinner freeze.
- **Verification Evidence**: Verified live on Android target via `live_screen_orders_guest.png`. Instant guest prompt confirmed.



---

### Bug #43 — Phase 25 End-to-End System Audit & Cross-Application Interlink Disconnections (AUD-01 through AUD-11)
- **Discovered**: 2026-11-07
- **Status**: Fixed
- **Severity**: High (Data Integrity, Cross-App Interoperability & Tenant Scoping)
- **Component**: `app`, `admin-app`, `backend`
- **Symptom**: 
  1. False out-of-stock rejections or unhandled fallbacks during customer checkout stock verification (`AUD-01`).
  2. HTTP 403 Forbidden errors when customer app queried unrated orders via admin-only endpoint (`AUD-02`).
  3. Live tracking metrics remained blank on order confirmation screen for guest checkout (`AUD-03`).
  4. Querying order tracking with human-readable string ID (`?order_id=JK-DHA1-1011`) returned 404 (`AUD-04`).
  5. Restaurant reviews and popular search tags failed to unwrap DRF response envelope, rendering blank lists (`AUD-05`).
  6. Stale or deactivated promotional flash deals persisted on the Customer home screen due to static fallback array (`AUD-06`).
  7. Dine At Blue (`dineatblue`) was omitted from active brand slugs and brand filtering tabs in manager app (`AUD-07`).
  8. Branch managers could not toggle stock availability or edit item details for their restaurant in manager app (`AUD-08`).
  9. Order cards in manager app omitted dish add-ons and kitchen notes, and pickup orders showed "Rider Dispatch" instead of pickup handoff (`AUD-09`).
  10. 1-Tap Reorder bypassed live stock availability guards and dropped customizations; Tracking screen forced delivery rider steps for pickup orders (`AUD-10`).
  11. Customer reels feed retained stale reels when all reels were deactivated by restaurant managers (`AUD-11`).
- **Root Cause**:
  - Double-nested response envelope unwrapping discrepancies (`res.data.data` vs `res.data`).
  - Misrouted admin endpoints queried by unprivileged customer clients.
  - Primary key vs query parameter lookup mismatch in `OrderTrackView`.
  - Static fallback arrays that shadowed dynamic API responses.
  - Role-gating logic that blocked branch managers from managing menu item availability and catalog details.
  - Missing add-on rendering logic and mode-agnostic tracking step configurations.
- **Fix Applied**:
  - Implemented safe unwrapping across `CheckoutScreen.tsx`, `HomeScreen.tsx`, `inAppNotificationService.ts`, `OrderConfirmationScreen.tsx`, `RestaurantScreen.tsx`, and `SearchScreen.tsx`.
  - Replaced `/api/orders/` with `/api/orders/my-orders/` for customer-facing order queries.
  - Updated `OrderTrackView.get` to resolve `pk = pk or request.query_params.get('order_id') or request.query_params.get('id')`.
  - Removed sticky fallback deals; deal list is 100% driven by live API.
  - Added `dineatblue` to `ACTIVE_LAUNCH_BRAND_SLUGS` and `LAUNCH_BRAND_SLUGS`.
  - Enabled stock toggle and edit modals for branch managers, and scoped DRF viewsets accordingly.
  - Rendered `selected_options` and `special_notes` in `OrderManagementScreen.tsx`.
  - Upgraded 1-tap reorder endpoint and client handler to enforce stock availability and retain customizations; added distinct `PICKUP_STEPS` and pickup headers in `TrackingScreen.tsx`.
  - Updated `DineInVideoFeed.tsx` to clear reels feed unconditionally on empty list response.
- **Verification Evidence**: Automated end-to-end verification suite `test_phase25_full_system_e2e.py` passed 100% (6/6 flows). Static TypeScript checks on `app` and `admin-app` passed with 0 errors. Backend check passed with 0 issues.
