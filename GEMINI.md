# 🍽️ FoodSphere — Project Intelligence File
> One App · Seven Unique Dining Experiences  
> Unified Restaurant Aggregator Platform + 7 Individual Websites

---

## 📌 Project Overview

**FoodSphere** is a full-stack food delivery & restaurant aggregator platform — similar to FoodPanda — that brings **7 unique restaurant brands** under one mobile app while also giving each restaurant its **own fully branded website**.

The client's long-term vision is to **scale and onboard more brands** in the future, so all architecture must be **multi-tenant**, **modular**, and **easily extensible**.

---

## 🏢 Client & Business Context

- **Deal Type:** Full product development contract
- **Client Vision:** FoodPanda-style UX, scalable multi-brand platform
- **Current Scope:** 3 brands active at launch (4 more hidden for now)
- **Future Expectation:** Client will add more restaurant brands over time — architecture must support this cleanly

---

## 🏪 The 7 Restaurant Brands & Phase 1 Scope

### 🚀 Phase 1 Active Launch Brands (3 Brands · 7 Real Operational Branches)
*Note: There are NO upcoming or draft branches. Exactly these 7 live physical branches are active in the system.*

1. **🍗 Tandoori Stop (`tandooristoppk`) — 3 Branches**
   - **Johar Town Branch** (PIA Road, Hakim Chowk, Johar Town, Lahore | `0327-4945947`)
   - **Lake City Branch** (Opposite Lake City Mall, Raiwind Road, Lahore | `0324-4441735`)
   - **GT Road Baghbanpura Branch** (GT Road, Baghbanpura, Lahore | `0326-6811177`)

2. **🍔 Jush PK (`jushhpk`) — 3 Branches**
   - **DHA Phase 1 Branch** (Sector H, DHA Phase 1, Lahore | `03257217221`)
   - **Johar Town Branch** (Block R2, Phase 2 Johar Town, Lahore | `03269946142`)
   - **Lake City Branch** (Business Bay M1, Lake City, Lahore | `03244441735`)

3. **☕ Get A Fomo (`getafomo`) — 1 Branch**
   - **Gulberg III Branch** (65, Block D1, Gulberg III, Lahore | `03212784841`)

### 🏢 Phase 2 Hidden Brands (`is_active = False` for Phase 1)
| Brand Handle | Cuisine / Specialty | Scope |
|---|---|---|
| **seenbanao** | Desi BBQ & Handi items | Phase 2 Website / Direct Outlet |
| **dineatblue** | Seafood specialty | Phase 2 Direct Website |
| **sandmelts** | Sandwiches, melts & shakes | Phase 2 Website / Direct Outlet |
| **birdmanfoodspk** | Grilled & fried chicken | Phase 2 Direct Website |

---

## 📂 Project Directory Structure

```
FoodSphere/
├── /admin                # React Vite Admin Dashboard (HQ Command Center)
│   ├── /src
│   │   ├── /views        # Login, SuperDashboard, BranchDashboard, Order/Menu Mgmt, NotificationCenter, CustomerManagement
│   │   ├── /components   # Sidebar, AnalyticsCharts, Toast, SkeletonLoader
│   │   ├── /services     # api.ts (Fetch wrapper with JWT auth)
│   │   └── AdminContext.tsx # Context managing global state, live API syncing
│   └── package.json
│
├── /admin-app            # React Native / Expo Mobile Management App for Super Admins & Branch Managers
│   ├── /src
│   │   ├── /screens      # LoginScreen, OrderManagementScreen, BranchDashboardScreen, MenuManagementScreen, RiderManagementScreen
│   │   ├── /components   # NewOrderAlertOverlay, RiderAssignmentModal
│   │   ├── /navigation   # AppNavigator (Role-gated navigation shell)
│   │   ├── /store        # Redux Toolkit (auth, orders, menu, riders slices)
│   │   ├── /services     # api.ts (Axios, JWT storage, refresh interception), NewOrderAlertService
│   │   └── theme.ts      # Role-differentiated themes (Super Admin dark vs Branch Manager light)
│   └── package.json
│
├── /app                  # React Native / Expo mobile app

│   ├── /src
│   │   ├── /screens      # Home, Restaurant, Cart, Checkout, Tracking, Rewards, Profile
│   │   ├── /components   # Shared UI components
│   │   ├── /navigation   # Stack & Tab navigators
│   │   ├── /store        # Redux Toolkit state management (user, cart, order, restaurant slices)
│   │   ├── /services     # API calls (axios setup with auth token refresh & session handling)
│   │   └── /assets       # Images, icons, fonts
│   └── package.json
│
├── /backend              # Django REST Framework API
│   ├── /apps (internal structure)
│   │   ├── /restaurants  # Restaurant config, menu, category models, branch overrides
│   │   ├── /orders       # Order placement, status tracking (atomic save, F() expressions)
│   │   ├── /users        # Auth, profiles, loyalty points manual adjustment
│   │   └── /payments     # Stripe, PayFast, COD logic
│   ├── /config           # Settings, URLs, Analytics APIs, FCM notifications, Audit logs
│   ├── requirements.txt
│   └── manage.py
│
├── /websites             # 7 individual restaurant websites
│   ├── /seenbanao
│   ├── /dineatblue
│   ├── /jushhpk
│   ├── /tandooristoppk
│   ├── /sandmelts
│   ├── /birdmanfoodspk
│   └── /getafomo
│
└── GEMINI.md             # This file
```

---

## 🔑 Zaroori Files & Code Routes (Must Know for New Chats)

### 🖥️ Admin Panel (React)
- **Official Manager Logins Directory**: [CREDENTIALS.md](file:///d:/sitesdata/Resturent%20App/CREDENTIALS.md) — complete list of usernames and passwords for Super-Admin and all 7 brand/branch managers.
- **API Requests Handler**: [api.ts](file:///d:/sitesdata/Resturent%20App/admin/src/services/api.ts) — handles token refresh and real API fetch calls.
- **Global Context Provider**: [AdminContext.tsx](file:///d:/sitesdata/Resturent%20App/admin/src/AdminContext.tsx) — holds state for active view, live order lists, toggles, and login actions.
- **Push Notification UI**: [NotificationCenter.tsx](file:///d:/sitesdata/Resturent%20App/admin/src/views/NotificationCenter.tsx) — templates and targeted topic-based FCM dispatch.
- **Customer Points Control**: [CustomerManagement.tsx](file:///d:/sitesdata/Resturent%20App/admin/src/views/CustomerManagement.tsx) — handles searching user profiles and adjusting loyalty rewards.

### 📱 Mobile App (React Native)
- **API Service Layer**: [api.js](file:///d:/sitesdata/Resturent%20App/app/src/services/api.js) — handles JWT storage, bearer headers, 401 interception, and token refresh logic.
- **Auth & Session Reducer**: [userSlice.ts](file:///d:/sitesdata/Resturent%20App/app/src/store/userSlice.ts) — manages auth tokens, login, guest login, profile updates, and `sessionExpired` state.
- **Cart & Order Slices**: [cartSlice.ts](file:///d:/sitesdata/Resturent%20App/app/src/store/cartSlice.ts) & [orderSlice.ts](file:///d:/sitesdata/Resturent%20App/app/src/store/orderSlice.ts) — multi-restaurant cart isolation and state purging on logout/session expiry.

### 🐍 Backend API (Django)
- **Analytics APIs**: [analytics_views.py](file:///d:/sitesdata/Resturent%20App/backend/config/analytics_views.py) — consolidates platform summaries, 30d graphs, and active tenant breakdown.
- **FCM Push Notification Views**: [notification_views.py](file:///d:/sitesdata/Resturent%20App/backend/config/notification_views.py) — endpoint that connects backend to Google Firebase API.
- **Admin Audit Logs**: [mixins.py](file:///d:/sitesdata/Resturent%20App/backend/config/mixins.py) — `AuditLogMixin` which automatically captures creation/updates/deletions on models.
- **CSV Data Export**: [orders/admin.py](file:///d:/sitesdata/Resturent%20App/backend/orders/admin.py) — incorporates `django-import-export` v4 for immediate download of order sheets.

---

## 🛠️ Technical Stack

| Layer | Technology |
|---|---|
| **Mobile App** | React Native / Expo |
| **Admin Dashboard** | React.js + Vite + Tailwind CSS |
| **Backend API** | Python · Django · Django REST Framework |
| **Websites** | React.js + Tailwind CSS |
| **Database** | PostgreSQL (production) / SQLite (dev) |
| **Authentication** | JWT Tokens (simplejwt) |
| **Payments** | Stripe + PayFast + Cash on Delivery |
| **Notifications** | Firebase Cloud Messaging (FCM) |
| **Hosting (Websites)** | Cloudflare Pages |
| **Hosting (Admin Dashboard)** | Cloudflare Pages & Vercel (Backup/Primary) |
| **Hosting (Backend)** | Heroku (Primary: https://getfoodpk-fd9b20442fcf.herokuapp.com) / Render (Backup) |

---

## 📦 Deliverables Checklist

- [x] **GetFood Customer Android APK** (`D:\GetFood-Customer.apk` - 93.0 MB, multi-arch arm64/armv7/x86_64)
- [x] **GetFood Merchant Manager Android APK** (`D:\GetFood-Manager.apk` - 63.4 MB, synced to `D:\get\GetFood-Manager.apk`)
- [x] iOS build configuration & Hermes export
- [x] Payment integration (Stripe + PayFast + COD)
- [x] Loyalty Points System (F() expressions based)
- [x] Restaurant admin panel (Django Jazzmin + React Dashboard)
- [x] Super-admin dashboard (real-time order polling & live charts)
- [x] 7 fully responsive websites (live on Cloudflare Pages)
- [x] Full GitHub repository access
- [x] Automated integration & regression testing suite (90/90 tests passing - 100%)
- [x] Session & Auth Lifecycle Protection (Cross-user state leak isolation)
- [x] Full-Stack Security Audit & Remediation (16/16 vulnerabilities remediated, 28/28 verification tests passing - 100%)
- [x] Phase 25 Full-System E2E Interlink Audit (6/6 flows verified - 100%, 0 dummy states, 0 TS errors)


---

## 📅 Milestone Tracker

| Milestone | Status | Target Date |
|---|---|---|
| App UI Design (Google Stitch mockups) | ✅ Completed (Live on Cloudflare) | Done |
| 7 Website UIs (7 brand sites active) | ✅ Completed (Live on Cloudflare Pages) | Done |
| Backend setup & models | ✅ Completed (Live on Heroku) | Done |
| App core screens (Home, Menu, Cart) | ✅ Completed (Build Configured) | Done |
| Payment integration (Stripe + PayFast) | ✅ Completed (Staging endpoints wired) | Done |
| Admin Panels (Django + React Live) | ✅ Completed (100% Integrated) | Done |
| All 7 websites live | ✅ Completed (7/7 Live) | Done |
| Tandoori Stop Asset Upload | ✅ Completed (41 Menu Items + Logo linked to Cloudinary) | Done |
| Branch Manager Settings Modal | ✅ Completed (Interactive contact & status modal) | Done |
| Heroku 24/7 Deployment | ✅ Completed (Live on getfoodpk-fd9b20442fcf.herokuapp.com) | Done |
| Session & State Leak Security Audit | ✅ Completed (Wired `sessionExpired` & Redux Purging across slices) | Done |
| Dynamic Popular Searches Engine | ✅ Completed (Live `/api/v1/search/popular-tags/` endpoint) | Done |
| In-App Notification Center & Top Toast | ✅ Completed (`inAppNotificationService.ts` & `NotificationToast.tsx`) | Done |
| Monotonic Order Status Engine & Live Track | ✅ Completed (`OrderTrackView` & monotonic status merging in Redux) | Done |
| Branch Loading Race Condition Fix | ✅ Completed (Suppressed false branch closed alerts on Checkout) | Done |
| Dispatch Modal Rider Hydration Fix | ✅ Completed (Active live API query fetch & multi-type branch matching) | Done |
| Tenant & Branch Scoped Order ID Overhaul | ✅ Completed (Human-readable `display_order_id` TS-LC-1001 & data migration) | Done |
| Universal Order Mode Engine (Dine-In/Takeaway) | ✅ Completed (Order mode toggle, table_number, delivery fee bypass) | Done |
| Cart Promo Code Input Engine & Validation | ✅ Completed (`CartScreen.tsx` input + `/coupons/validate/` API discount preview) | Done |
| 1-Tap Reorder API Endpoint | ✅ Completed (`POST /api/orders/<pk>/reorder/` with stock availability check) | Done |
| Persistent Search & History | ✅ Completed (`AsyncStorage` `@getfood_recent_searches` with clear & submit handlers) | Done |
| Admin Mobile App Scaffold (Phases 1-3) | ✅ Completed (`admin-app` scaffold, JWT auth, order polling, foreground ringing) | Done |
| Admin Mobile App Menu Management (Phase 4) | ✅ Completed (Role-scoped catalog, per-branch availability toggle, gallery photo upload) | Done |
| Admin Mobile App Rider Roster & Dispatch (Phase 5) | ✅ Completed (Rider roster CRUD, tap-to-call, atomic dispatch modal integration) | Done |
| Admin Mobile App Super Admin HQ Core (Phase 6A) | ✅ Completed (Platform analytics, multi-brand onboarding, branch manager provisioning & password reset) | Done |
| Admin Mobile App Super Admin CRM & Growth Suite (Phase 6B) | ✅ Completed (Customer CRM with loyalty adjustment, Promo Coupons engine, Flash Deals, FCM Push Notification center) | Done |
| Dual-App Integration, Merchant Alarm & Guest Gate | ✅ Completed (`test_dual_app_e2e.py` 100% pass, unstoppable merchant alarm, guest gate form restoration, account isolation) | Done |
| Flash Deals Engine v2.0 (Option A + Recurring Midnight Specials) | ✅ Completed (6-step progressive admin modal, item scoping hierarchy, midnight rollover, FlashDealRedemption ledger, 39/39 test pass) | Done |
| Customer App Guest Profile State & Auth Redirection (Phase 1 & 5) | ✅ Completed (Dual-mode guest profile card, hierarchy-aware post-auth navigation reset, form restoration) | Done |
| Customer App Home Header Layout & Fulfillment Streamlining (Phase 2) | ✅ Completed (Responsive flexbox, compact Sign In pill, truncated location, removal of obsolete toggle bar) | Done |
| Merchant Manager App Standalone APK Startup Crash Fix (Phase 3) | ✅ Completed (`react-native-gesture-handler` root entry, `GestureHandlerRootView`, `ErrorBoundary`, native permissions) | Done |
| Merchant Manager App Rider Modal Navigation & Vector Tabs (Phase 4) | ✅ Completed (Route mismatch fix to `'RiderManagement'`, `@expo/vector-icons` Ionicons integration with active pills) | Done |
| Customer Order History User-Scoping & Cache Isolation (Phase 6) | ✅ Completed (Strict `Order.objects.filter(user=user)` in DRF, Redux map isolation, Heroku v85 deploy) | Done |
| Legal Screens Theme & UI Standardization (Phase 7) | ✅ Completed (100% native warm light UI, interactive segmented switcher, zero dark slate artifacts) | Done |
| Pre-Delivery Production Regression & System Audit (Phase 8) | ✅ Completed (Multi-platform verification, 23/23 audit tests pass, 100% clean builds across all 4 surfaces) | Done |
| Invariant Matrix & OWASP Attack Defense Suite (Phase 8) | ✅ Completed (21/21 passed: Negative price spoofing defense, loyalty refund, Dine-In zero fee, monotonic status, SimpleJWT) | Done |
| Security, Concurrency & Pen-Testing Suite (Phase 8) | ✅ Completed (18/18 passed: OWASP IDOR, SQLi/XSS fuzzing, quantity tampering, single-use coupon DB row locks) | Done |
| Live Heroku 24/7 Deep & Auth Journey Verification (Phase 8) | ✅ Completed (23/23 passed: Live Heroku API discovery, registration, Bearer profile, token rotation) | Done |
| Standalone Production Android APK Builds (Phase 8) | ✅ Completed (Customer App `D:\GetFood-Customer.apk` [55.6 MB] & Manager App `D:\GetFood-Manager.apk` [35.5 MB]) | Done |
| Customer App Standalone APK Cold Launch Crash & Native Precedence Fix (Phase 9) | ✅ Completed (Gesture handler precedence, ErrorUtils global interception, dedicated ErrorBoundary, multi-arch APK 93.0MB) | Done |
| Production Server Hard-Lock & Registration/Login Lifecycle Resolution (Phase 10) | ✅ Completed (Server selector removed, Heroku API hard-locked, multi-identifier auth, 7/7 live Heroku v86 tests pass, APK 93.0MB) | Done |
| Web Admin HQ Viewport Layout De-Cluttering & Stacking Hierarchy (Phase 11) | ✅ Completed (Header/modal z-index fixed, rider brand filter restored, manager card polish, cross-app deals synced) | Done |
| Web Admin HQ Brand Filter Scroll, Viewport Clippings, Bottom Nav Padding & Brand Drill-Down Analytics (Phase 12) | ✅ Completed (Rider/Menu brand horizontal scroll, 7d trend right clip fix, 130px bottom nav clearance, interactive brand/branch analytics drill-down & Heroku v89 deploy, Manager APK 63.4MB) | Done |
| Step 1 Zero-Cost Concurrency & Load Optimization (250+ Users) | ✅ Completed (Async ThreadPoolExecutor email/FCM offload, AnonRateThrottle tracking immunity, row-locked display_order_id, polling tamed, Heroku v91 deploy, 14/14 live tests pass) | Done |
| Phase 14 Multi-Page Architecture, Brand Theme Separation & Premium Entrance Animation | ✅ Completed (Multi-page routes, Eastern Oven-style modals, theme separation, session-skipped entrance animation, Cloudflare Pages live) | Done |
| Phase 15 Tier-1 Enterprise Production Remediation & Security Hardening | ✅ Completed (24-point remediation: sealed payment landing URLs, tracking token spoofing guard, caller-to-order ownership, atomic flash deal checkout deduction, 100-query N+1 elimination, composite DB indexes, Heroku v93 deploy, 14/14 live tests pass) | Done |
| Dine At Blue Launch, 5-Page Luxury Architecture & KFC Fulfillment Mode (Phases 1-5) | ✅ Completed (Ingested 41 dishes/45 assets, 5-page sapphire theme, KFC delivery/pickup toggle across websites/app/manager, SQLite migration 0015, Cloudflare Pages deploy) | Done |
| Dine At Blue Visual Audit & Asset Alignment (Phase 6) | ✅ Completed (Re-cropped all 41 dishes with tight food-only bounding boxes, transparent logo SVG/PNG, context-aware category badges, relocated active order banner to bottom with dismiss & 12h auto-purge, Cloudflare Pages live) | Done |
| Phase 7 Jushh PK Hero Polish & Tandoori Stop KFC Rebuild | ✅ Completed (Upright Turkish Doner hero banner, purged dark AI templates, #FAF8F5 body/#C81E1E crimson/0 orange, 76px sticky header, 3 physical branches modal, 46 food cards, Playwright 19/19 passed, Cloudflare Pages live) | Done |
| Phase 8 Jushh PK Audit, Tandoori Stop Handi/Card Differentiation & Dine At Blue Complete KFC Rebuild | ✅ Completed (48 assets to Cloudinary depa8gfnk, 1024x1024 circular logo upscale, Plain Fries logo placeholder, Tandoori Stop bottom-underline tabs & docked price badges & full-width steppers, Dine At Blue 41-dish cool coastal ice-white KFC rebuild, Playwright 29/29 passed, Cloudflare Pages live) | Done |
| Phase 8.1 Mobile-First KFC 2-Page Storefront, Header De-Congestion, Hamburger Drawer & 3 Distinct Brand Heroes | ✅ Completed (Header de-congested, hamburger drawer on all viewports, index.html <= 6 cards, menu.html full catalog, 3 distinct heroes, Playwright mobile 100% pass, Cloudflare Pages live) | Done |
| Phase 9 Mobile-First Visual Differentiation for Tandoori Stop & Jushh PK | ✅ Completed (Tandoori Snap-Scroll Platter Hero + Circular Dish Avatars + 1-Col Horizontal List Best Sellers; Jushh Full-Photo Feast Card + 2-Col Split Pills with left maroon border + 2-Col Best Sellers 0 plain bun + High-res dessert photography; Playwright mobile 100% pass, Cloudflare Pages live HTTP 200) | Done |
| Phase 10 Dine-In Video Posts & Highlights System with 10-Video FIFO Auto-Cleanup | ✅ Completed (Model `RestaurantMediaPost`, 10-video FIFO quota, public feed with nested `linked_item_details`, Web Admin quota bar & upload modal, Manager App camera roll reel upload & dish tag, Customer App inline HTML5 WebView reels & 1-tap cart add, 5/5 backend test pass, 100% clean builds across all surfaces) | Done |
| Phase 12 Cloudinary Media & PostgreSQL URL Migration (`depa8gfnk` -> `qodsfm34`) | ✅ Completed (169 primary assets + 61 relative paths mirrored on qodsfm34, 23 files updated, live Heroku PostgreSQL updated, 45 Blue items seeded with qodsfm34 images) | Done |
| Dish Add-On Modifiers, Kitchen Notes Modal & Branch Cash Register COD Settlement | ✅ Completed (Anti-tampering modifier verification, native bottom-sheet modal, CashSettlementLog ledger, 4 KPI cards, per-rider cash wallet settle, 52/52 backend tests pass) | Done |
| Phase 12 Customer Mobile App Deep Testing, Layout Inspection & Full Bug Resolution | ✅ Completed (Android CLI layout inspection, Flash Deals touch isolation, Crave & Watch TikTok reels player, 4 active brands parity with Blue, Map canvas + 12h formatting, 0ms Orders guest guard, release APK D:\GetFood-Customer.apk [93.1 MB], 271/271 tests pass, VICTORY CONFIRMED) | Done |
| Phase 15 Reels Lag Elimination, Zero Poster Flash & Instant Image Loading | ✅ Completed (3-slide pre-buffering window, 0 poster flashes on swipe, 100% full-screen bleed with floating card, 9:16 Cloudinary MP4 streams, Frame-1 navigation hydration, background asset prefetching, 0 errors) | Done |
| Phase 16 Full-Stack Security Audit & Remediation (FS-SEC-01 - FS-SEC-16) | ✅ Completed (Loyalty row locks, CREDENTIALS untracked, OrderDetail read_only, CORS/CSRF exact origins, reset host check, purge 403, coupon/flash manager scope, rider perform_update, FCM broadcast guard, cleartext false, DOM XSS sanitized, media extension allowlist, 30m JWT, 28/28 tests pass) | Done |
| Phase 17 Full-Stack Security Audit & Remediation (FS-SEC-17 - FS-SEC-23) | ✅ Completed (Review BOLA/IDOR protected, non-negative loyalty DB constraint & Greatest() clamp, 8 storefront cart drawers XSS sanitized, OrderTrack PII redacted, branch analytics scoped, registration/reset throttled, 16/16 test pass) | Done |
| Phase 16 Admin Dine-In Post Management Fixes | ✅ Completed (Expo-av video preview modal with native controls, status toggle/delete 404 bypass in DRF detail scoping, image picker array migration, multipart/form-data boundary fix, 6/6 tests pass) | Done |
| Phase 17 Customer App Reels Lag Elimination, Menu Image Pre-Warming & Fabric Modal Crash Resolution | ✅ Completed (Zero-reload static video template via injectJavaScript, native Image poster backdrop, React.memo ReelSlide, background Image.prefetch on restaurant/home, #F5EBE1 warm culinary placeholders, unconditional hook refactor in DishCustomizeModal, 0 errors) | Done |
| Phase 18 Metro Bundler Crash on Admin App (expo-av Subpath Isolation) | ✅ Completed (Subpath import isolation to expo-av/build/Video & Video.types, Windows sibling collision bypassed, 0 TypeScript errors, 1232 modules bundled, HTTP 200 on Android & iOS, 0 errors) | Done |
| Phase 19 Reels Scroll Physics & Audio Decoupling to Native TikTok/Instagram Fluidity | ✅ Completed (Strict 1-slide deceleration & momentum arrest, dynamic onLayout modal height eliminating card bleed, 0ms hardware audio muting on pause, mid-gesture 60% viewability switching, 0 errors) | Done |
| Phase 20 Manager App ExponentAV Startup Crash Fix & Safe Video Preview | ✅ Completed (Purged uncompiled expo-av native dependency, safe native preview card with Linking.openURL hardware playback, ExponentAV 0 occurrences in bundle, 0 TypeScript errors, HTTP 200) | Done |
| Phase 21 Manager-to-Customer Real-Time Sync & Invalidation for Dine-In Reels | ✅ Completed (Public endpoint exemption in api.js, hardcoded fallback purged, pull-to-refresh & focus invalidation, DRF slug filter & no-cache headers, 6/6 tests pass) | Done |
| Phase 22 Restore Missing Crave & Watch Live Reels Feed Section | ✅ Completed (Resilient extractPostsList array unpacking in DineInVideoFeed.tsx, Axios unwrap mismatch resolved, Frame-1 fallback resilience, 6/6 live reels restored, 0 TS errors) | Done |
| Phase 23 Fix Admin App Dine-In Reel Upload Pipeline, Progress Tracking, Brand-Specific Menu Tagging, and Dynamic Placeholders | ✅ Completed (Chunked upload_large streaming, Axios onUploadProgress, live percentage progress bar, res.data?.data menu parsing, searchable brand dish picker modal, dynamic placeholders, 6/6 tests pass, 0 TS errors) | Done |
| Phase 24 Real-Time / Automatic Feed Synchronization for "Crave & Watch" Reels | ✅ Completed (AppState foreground resume listener, 25s focused polling interval, areReelListsEqual deep structural comparator, zero-interruption pendingPostsRef deferred modal buffer, DRF ETag/Cache-Control header sync, 4/4 tests pass, 0 TS errors) | Done |
| Phase 25 Complete End-to-End System Audit, Dummy Data Elimination & Cross-Application Real-Time Interlink | ✅ Completed (Eliminated all dummy/unwrapped Axios discrepancies [AUD-01 to AUD-11], multi-tenant scoping, pickup vs delivery tracking, 6/6 E2E flows pass, 0 TS errors) | Done |
| Phase 26 Play Store Production Readiness, Official Branding (`GetFood` / `GetFood Partner`), EAS `.aab` & OTA Setup | ✅ Configured & Verified Locally (`com.getfood.customer` / `com.getfood.manager`, `expo-updates` enabled, 21/21 `expo-doctor` pass, 0 TS errors, `DEPLOYMENT_GUIDE.md`; pending user `eas login` -> cloud `.aab`) | Ready for EAS Build |
| Phase 27 Manager App Reel Upload HTTP 500 Fix & Backend Media/Serializer Hardening | ✅ Completed (`request.data.copy()` `TemporaryUploadedFile` deepcopy fix, `cloudinary_public_id` & cross-brand validation, Heroku v111 deploy, live 7.77 MB `.mp4` HTTP 201 verified, 8/8 backend tests, 0 TS errors) | Done |
| Phase 29 Pickup Order 2-Step Lifecycle & Pickup-Aware UI/Notifications | ✅ Completed (`Preparing` -> `Ready for Pickup` -> `Picked Up` across Manager/Customer/Backend/Web Admin, `Pickup Location:` label, `Completed` tab, pickup-specific push & in-app toasts, 24/24 backend tests, 0 TS/Vite build errors) | Done |
| Phase 30 Comprehensive Manager App (`admin-app`) Audit, UI/UX Polish, CRUD & Heroku `v118` Alignment | ✅ Completed (Removed `admin/branches/` 405 shadowing & rider pagination, HQ `Orders` 5th tab + global filters, `More (7)` dynamic badge & `< Back` headers, high-contrast active tabs & WCAG AA chips, real `Order.dispatched_at`/`delivered_at` KPIs & honest empty states, Manager/CRM/Promo/Tenant CRUD & Login eye toggle, branding cleanup `@getfoodpk.com`/`GetFood Partner`/`Blue`, Heroku v118 deployed & live-verified, `64/64` Django tests, `21/21` `expo-doctor`, `0` TS/Vite errors, 100% JS-only OTA-ready) | Done |
| Firebase Push Notifications | ⏳ Pending (Awaiting client Firebase JSON key) | Client Handoff |
| App store submission | ⏳ Pending (Awaiting client developer accounts) | TBD |


### 🔗 Deployed Prototypes

#### ⛅️ Cloudflare Pages & Vercel (Active)
- **GetFood Customer App (Web Preview):** [https://getfood-app.pages.dev](https://getfood-app.pages.dev)
- **admin panel website:** [https://foodsphere-admin.pages.dev](https://foodsphere-admin.pages.dev) (Vercel Primary: [https://admin-orpin-psi.vercel.app](https://admin-orpin-psi.vercel.app))
- **seenbanao website:** [https://seenbanao-foodsphere.pages.dev](https://seenbanao-foodsphere.pages.dev)
- **dineatblue website:** [https://dineatblue-foodsphere.pages.dev](https://dineatblue-foodsphere.pages.dev)
- **jushhpk website:** [https://jushhpk-foodsphere.pages.dev](https://jushhpk-foodsphere.pages.dev)
- **tandooristoppk website:** [https://tandooristoppk-foodsphere.pages.dev](https://tandooristoppk-foodsphere.pages.dev)
- **sandmelts website:** [https://sandmelts-foodsphere.pages.dev](https://sandmelts-foodsphere.pages.dev)
- **birdmanfoodspk website:** [https://birdmanfoodspk-foodsphere.pages.dev](https://birdmanfoodspk-foodsphere.pages.dev)
- **getafomo website:** [https://getafomo-foodsphere.pages.dev](https://getafomo-foodsphere.pages.dev)

---

## 🔑 Key Architecture Decisions & Technical Invariants

1. **Multi-tenant backend:** Single Django instance serving all restaurants — new brands added via database, not code changes.
2. **Unified API:** One set of endpoints, `restaurant_id` as parameter.
3. **Modular websites:** Each website is an independent React app — can be deployed/updated independently.
4. **Guest ordering:** No account required to place an order (JWT guest token).
5. **Session Expiry & State Reset Invariant:** Whenever HTTP 401 occurs (or user logs out), Redux state across `userSlice`, `cartSlice`, and `orderSlice` MUST be purged completely (`sessionExpired` / `logout`). User A's cart or order data MUST NEVER leak to User B on shared devices.
6. **Mobile Fallback & Database Primary Keys:** Static fallback data in `app/src/services/fallbackData.ts` and component fallback maps match live Heroku PostgreSQL primary keys in Django (`seenbanao`: 1, `dineatblue`: 2, `jushhpk`: 3, `tandooristoppk`: 4, `sandmelts`: 5, `birdmanfoodspk`: 6, `getafomo`: 7). Render backup uses offset keys (70-76).
7. **Stock Availability Rules:** `MenuCategorySerializer` in DRF must **ALWAYS** return all menu items (including `is_available = False`). Out-of-stock items MUST remain visible in customer apps with an **"OUT OF STOCK"** badge and disabled button rather than being removed.
8. **Heroku Deployment Command:** Deploy backend updates using `git subtree push --prefix backend heroku main`.
9. **Branch Serializer Invariant:** `RestaurantSerializer` in DRF must **ALWAYS** include `branches = BranchSerializer(many=True, read_only=True)`. List endpoints (`/api/restaurants/`) MUST return nested branch arrays so managers and mobile apps receive branch location/phone/status data.
10. **Admin Dashboard Branch Binding:** In `AdminContext.tsx` and `BranchDashboard.tsx`, branch manager views MUST bind address, phone, and `is_active` status to `currentBranch` (resolved via `resolveUserBranchId`), NEVER to top-level `restaurant.address` / `restaurant.phone` fallbacks.
11. **Primary Admin Hosting (Vercel):** Live at [https://foodsphere-admin.vercel.app](https://foodsphere-admin.vercel.app). Deploy via CLI `npx vercel --token <TOKEN> --scope abdullah-47c1 --yes --prod` and alias `foodsphere-admin.vercel.app`.
12. **Price Modifier DB Verification Invariant:** `OrderCreateSerializer` in DRF MUST ALWAYS re-verify `selected_options` against `MenuItem.options` stored in database to prevent negative price injection attack vectors.
13. **Loyalty Cancellation Reversal Invariant:** When an order status is updated to `cancelled`, any redeemed loyalty points MUST be refunded to the user's loyalty balance (`F('loyalty_points') + points`), and any earned points reverted.
14. **Branch-Specific Stock Override:** `BranchMenuItemAvailability` model allows branch managers to set items out-of-stock for their specific branch (`POST /api/restaurants/branch-item-availability/`).
15. **Monotonic Order Status Engine Invariant:** Redux `orderSlice.ts` and `TrackingScreen.tsx` MUST use monotonic rank ordering (`getStatusRank`) to ensure polling/refetching data NEVER rolls back an order's status to a previous stage.
16. **Universal Live Track API:** Endpoint `GET /api/v1/orders/<pk>/track/` is unauthenticated (`AllowAny`) to support guest and user real-time order tracking without login header race conditions.
17. **Dispatch Modal Rider Hydration Invariant:** Assign Rider modal MUST perform an active live API fetch (`fetchRiders({ branch_id, status: 'AVAILABLE', is_active: true })`) upon opening, using multi-type branch comparison (`Number(r.branch) === Number(targetBranchId)` || slug || name) to prevent stale cached rider state.
18. **Tenant & Branch-Scoped Order ID Invariant:** `Order.display_order_id` MUST be populated upon order creation in the format `{BRAND_CODE}-{BRANCH_CODE}-{SEQUENCE}` (e.g., `TS-LC-1001`, `JK-JT-1001`). Sequence counters MUST be scoped per branch/tenant starting at 1001. All UI components (Admin Kanban, Order Receipts, Dispatch Modals, Customer Tracking) MUST display `order.display_order_id || `#${order.id}``.
19. **Universal Order Mode Invariant:** `Order.order_type` MUST support `DELIVERY`, `TAKEAWAY`, and `DINE_IN`. Dine-In orders MUST populate `table_number` and bypass delivery address requirements & delivery fees.
20. **Reorder Engine Invariant:** `ReorderView` (`POST /api/orders/<pk>/reorder/`) MUST validate item stock availability against current DB state and segregate out-of-stock items into an `unavailable_items` list.
21. **Persistent Search & App Rebrand Invariant:** App Expo configuration MUST be named `GetFood` in `app.json`. Recent search history MUST be persisted locally via `AsyncStorage` (`@getfood_recent_searches`).
22. **Brand Website Cloudflare Pages Deployment Invariant:** The 7 individual brand websites (`seenbanao`, `dineatblue`, `jushhpk`, `tandooristoppk`, `sandmelts`, `birdmanfoodspk`, `getafomo`) are deployed to Cloudflare Pages via **Wrangler Direct Upload** (`Git Provider: No`). Any updates to `websites/` MUST be deployed using `npx wrangler pages deploy websites/<brand_slug> --project-name=<brand_slug>-foodsphere` in addition to pushing code to GitHub `main`.
23. **Cart Drawer Image & Asset Fallback Invariant:** `CartDrawer.addItem` and `findProductImage` MUST resolve item images dynamically from `window.menuData` (`image_url` / `image` / `thumbnail`), DOM card images, or local brand asset paths (`./images/...`). Unsplash URLs (`https://images.unsplash.com/...`) MUST NEVER be returned by `resolveItemImage()` or used as fallbacks in `live_catalog.js` or `CartDrawer` components. If an item has no image, a clean emoji badge (e.g. `🫓`, `🍖`, `🍟`, `🥤`) MUST be rendered.
24. **JWT Token Rotation & App Launch Invariant:** `loadSavedToken` in `userSlice.ts` MUST NEVER proactively trigger `/auth/refresh/` on app launch. Since Django backend uses `ROTATE_REFRESH_TOKENS=True` and `BLACKLIST_AFTER_ROTATION=True`, proactive refresh invalidates the stored refresh token and creates a race condition where concurrent API requests receive HTTP 401, triggering `sessionExpired` purges. `loadSavedToken` MUST validate the active `auth_token` via `GET /users/profile/` first, and ONLY refresh if `/users/profile/` returns HTTP 401. Furthermore, any token refresh MUST save both the new `access` token and the rotated `refresh` token to `AsyncStorage` (`auth_token` and `refresh_token`), and the API 401 interceptor MUST skip `sessionExpired` dispatches if `!isAuthenticated` or user is a guest.
25. **Mandatory Authenticated Order Placement & Form State Preservation Invariant:** Unauthenticated or guest users MUST NOT be permitted to create orders in the database. Frontend `CheckoutScreen.tsx` MUST allow guests to fill out delivery inputs and select branches, but MUST intercept the `Place Order` button trigger behind a mandatory Sign In modal. Checkout input values MUST be saved to `@getfood_checkout_saved_form` in `AsyncStorage` and passed in `returnParams` to `AuthScreen`, restoring all form fields automatically upon post-auth navigation back to `CheckoutScreen`. Backend `OrderListCreateView` (POST) MUST enforce `IsAuthenticated` and `OrderCreateSerializer.validate()` MUST reject anonymous / guest user order creation.
26. **Admin Mobile App Role & Theme Scoping Invariant:** `admin-app` MUST strictly scope permissions and theme tokens by user role. Super Admin views MUST use slate dark theme (`COLORS.superAdmin.*`), brand selectors across all 7 brands, and full CRUD permissions. Branch Manager views MUST use warm light theme (`COLORS.branchManager.*`), scope strictly to the manager's assigned branch (`auth.branchId` / `auth.restaurantId`), and restrict operations to low-friction operational controls (per-branch stock toggling via `POST /api/restaurants/branch-item-availability/`, order status transitions, rider availability toggles).
27. **Rider Dispatch Atomic Side-Effects Invariant:** Assigning a rider to a `preparing` order (`POST /api/orders/{id}/assign-rider/`) automatically sets `order.status = 'out_for_delivery'` and `rider.status = 'ON_DELIVERY'` server-side. Setting order status to `delivered` or `cancelled` automatically frees up the rider (`rider.status = 'AVAILABLE'`) in backend `orders/models.py`. The mobile app MUST NOT make secondary client-side status PATCH calls after rider assignment.
28. **In-App Foreground Order Ringing Invariant:** `admin-app` uses `NewOrderAlertService` event bus singleton coupled to root-level `useOrderPolling` to trigger a full-screen takeover modal (`NewOrderAlertOverlay`) with looping sound (`expo-av` with `isLooping: true`) and screen keep-awake (`expo-keep-awake`) whenever new unaccepted orders arrive while foregrounded.
29. **Admin Mobile App Comprehensive 12-View Suite:** All 12 views in `admin-app` (Login, OrderManagement, BranchDashboard, MenuManagement, RiderManagement, SuperDashboard, TenantManagement, ManagerManagement, CustomerManagement, PromoManagement, FlashDealManagement, NotificationCenter) are 100% implemented, role-scoped, wired to real DRF backend APIs, and verified with zero compilation errors (`npx tsc --noEmit`).
30. **Flash Deals Engine v2.0 Invariant:** Flash deals support multi-tier item scoping (`ENTIRE_MENU`, `CATEGORY`, `SPECIFIC_ITEMS`), 3-way order modes (`ALL`, `DELIVERY`, `DINE_IN`), recurring daily schedules with timezone-aware midnight rollover (e.g. 10 PM – 2 AM with yesterday date boundary protection), priority conflict resolution (Priority integer -> Specificity -> Discount magnitude), and audit-ready `FlashDealRedemption` ledger tracking with customizable reset frequency (`DAILY` vs `LIFETIME`).
31. **Phase 1 Active Launch Brands Scoping Invariant:** All frontend brand pickers, filter chips, restaurant selectors, and deal/coupon target modals across `admin-app` and `admin` MUST strictly show ONLY the **3 active Phase 1 launch brands** (`tandooristoppk`, `jushhpk`, `getafomo`) and their 7 real operational branches. Inactive Phase 2 brands (`seenbanao`, `dineatblue`, `sandmelts`, `birdmanfoodspk`) MUST be filtered out by default using `filterActiveLaunchBrands` in `api.ts`. Any newly added features, screens, or dropdowns across the mobile and web admin portals MUST strictly inherit this active launch brands filter.
32. **Standalone Android APK Gesture Handler & Crash Recovery Invariant:** `import 'react-native-gesture-handler';` MUST be the very first line executed in the JavaScript bundle (top of `index.ts`), and the root view tree MUST be wrapped in `<GestureHandlerRootView style={{ flex: 1 }}>` and `<ErrorBoundary>`. `app.json` MUST declare `"android.permission.VIBRATE"`, `"android.permission.WAKE_LOCK"`, and `"android.permission.POST_NOTIFICATIONS"` to prevent OS security exceptions during sound/vibration alerts.
33. **Hierarchy-Aware Post-Auth Navigation Redirection Invariant:** In `AuthScreen.tsx`, post-auth redirection MUST distinguish nested tab destinations (`'Home'`, `'Map'`, `'Search'`, `'Cart'`, `'Orders'`, `'Profile'`) from root stack screens (`'Checkout'`, `'Restaurant'`, `'Tracking'`, `'Rewards'`, `'Legal'`, `'FlashDeals'`). For nested tabs, root stack MUST be reset to `Main` with nested state projection (`state: { routes: [{ name: returnScreen, params }] }`). Malformed flat reset arrays containing nested tab names at root level MUST NEVER be passed to `navigation.reset`.
34. **Strict Customer Order History Query Scoping Invariant:** `MyOrdersListView` in DRF backend MUST strictly query `Order.objects.filter(user=request.user)`. Fuzzy substring matching on guest names (`guest_name__icontains`) and database re-assignment mutations (`update(user=user)`) MUST NEVER be executed during customer order listing requests.
35. **Frontend Order State Cache Isolation Invariant:** In `orderSlice.ts`, `fetchMyOrders.fulfilled` MUST construct the order state map strictly from `fetchedArray` (the active user's authenticated response) rather than pre-populating with old session state, preventing cross-account state bleeding on shared devices. Order state MUST be purged completely on `guestLogin.fulfilled`, `logoutUser.fulfilled`, and `sessionExpired`.
36. **Bottom Navigation Vector Icon Standardization Invariant:** All bottom navigation tab bars across `admin-app` and `app` MUST use vector glyphs (`@expo/vector-icons` / `Ionicons`) with explicit theme active/inactive tokens and pill background highlights (`tabIconPill`), NEVER raw emoji unicode characters inside text containers.
37. **React Native New Architecture & Deprecated Native Module Exclusion Invariant:** Projects running React Native 0.86 with New Architecture enabled (`newArchEnabled=true` / Fabric / TurboModules / Bridgeless) MUST NOT include deprecated legacy packages containing pre-0.76 C++ JNI bridges such as `expo-av` (`libexpo-av.so`). When loaded via `System.loadLibrary` during `MainApplication` startup, incompatible legacy JNI modules crash the native Android process immediately on cold launch before JavaScript execution. Standalone release APKs must use modern New Architecture packages or native vibration/keep-awake haptic alerts, and all multi-architecture ABIs (`arm64-v8a`, `armeabi-v7a`, `x86_64`) must be compiled cleanly.
38. **Production Server Hard-Lock & Multi-Identifier Auth Normalization Invariant:** The network layer across Customer Mobile (`/app`) and Manager Mobile (`/admin-app`) MUST be strictly immutable in production release builds (`!__DEV__`), defaulting to `https://getfoodpk-fd9b20442fcf.herokuapp.com/api` and purging legacy debug storage keys (`@getfood_custom_api_url`, `@admin_custom_api_url`). Production screens MUST NEVER mount server selectors, debug environment badges, or clickable diagnostics. Backend `CustomTokenObtainPairSerializer` MUST resolve credentials across exact/case-insensitive username, email, and normalized phone numbers (+92 / 0 prefix tolerance), and embed user profile data in the token response for instant hydration. Inputs MUST be normalized symmetrically (`.trim()`, `autoCorrect={false}`) on mobile clients.
39. **Brand Filter Scroll, Viewport Clippings & Bottom Nav Padding Invariant:** In `admin-app`, horizontal brand filter rows (`ScrollView horizontal`) MUST be wrapped in a non-collapsing container (`styles.brandBar`) with `flexShrink: 0`, and chip items MUST set `flexShrink: 0` and explicit `minHeight` to prevent vertical compression on Android. Dashboard cards with multi-column headers (such as 7-day trend) MUST constrain right-aligned indicator pills (`maxWidth`, `flexShrink: 0`) and wrap left titles in `flex: 1` with text truncation to prevent viewport clipping. All scrollable screens with a floating bottom navigation bar MUST apply at least `paddingBottom: 120` to prevent content cards from being covered by the bottom bar.
40. **Async Non-Blocking I/O & Polling Concurrency Invariant:** All post-order side effects (Gmail SMTP email notifications, FCM push broadcasts) in `backend/orders/views.py` MUST be dispatched asynchronously via `ThreadPoolExecutor(max_workers=4)` with defensive exception logging to prevent blocking Gunicorn worker threads. `OrderTrackView` MUST exempt anonymous tracking requests from `AnonRateThrottle` (`throttle_classes = []`) and use `.filter(query).order_by('-id').first()` to eliminate rate limits and multi-match crashes. Web Admin (`AdminContext.tsx`) polling MUST NOT exceed 15s interval, must eliminate duplicate fetch ticks, and must suspend polling when document visibility is hidden (`document.visibilityState === 'hidden'`). Mobile clients MUST NOT run duplicate polling hooks or auto-polling loops on static menu screens.
41. **Tier-1 Payment Integrity, Object Authorization & Tracking Token Invariant:** Public payment success landing endpoints (`StripeSuccessLandingView`, `PayFastSuccessLandingView`) MUST NEVER mutate payment or order status upon HTTP GET; transitions to `completed`/`received` MUST occur strictly via cryptographically signed webhooks. Payment confirmation (`ConfirmCODPaymentView`, `ConfirmStripePaymentView`, `CreatePayFastPaymentView`) and order review/detail endpoints MUST enforce object-level authorization (`order.user == request.user` or matching `tracking_token`). String token equality MUST require a truthy `order.tracking_token` before comparison (`order.tracking_token and token and str(order.tracking_token).strip() == str(token).strip()`) to prevent `'None' == 'None'` spoofing. Order resolution in payment handlers MUST support polymorphic resolution across integer `pk` and alphanumeric `display_order_id` via `get_order_by_identifier`. `OrderAssignRiderView` MUST verify caller-to-order management permissions (`order.branch == managed_branch` or `order.restaurant == managed_restaurant`) for non-superusers.

---

## 📞 Important Notes for AI Assistants

- Always maintain **multi-tenant** thinking — every feature must work for N restaurants, not just 7.
- **Loyalty points** are a core feature — not an afterthought.
- **COD is the primary payment method** — Stripe/PayFast are secondary.
- App UX must feel as polished as **FoodPanda / Talabat**.
- Backend must have **separate admin access per restaurant owner**.
- All 7 websites are **static-first** (no backend dependency) with form submission via Formspree.
- **getafomo** requires Instagram feed integration — plan for this early.
- Code must be clean, commented, and **handoff-ready** for client's future team.
