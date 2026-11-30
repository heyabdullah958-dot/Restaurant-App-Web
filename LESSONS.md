# ð§  LESSONS.md â FoodSphere Architectural Lessons & Past Patterns

> Generalized engineering takeaways, multi-tenant patterns, and invariants learned from debugging across backend, admin, mobile, and web applications.

## Lesson 28 — Late-2026 Full-Stack Security Hardening: Proxy-Hop Throttling, Public Serializer Token Redaction, Dual-Layer JWT Revocation & Non-Destructive Admin Seeding — 2026-11-30
1. **Unauthenticated `/track/` Endpoints Must Redact Their Own Secret Tokens**: Returning `tracking_token` (or rider phone/PII) inside a public `AllowAny` tracking serializer defeats `?token=` capability security and lets anonymous callers chain into payment/order IDOR checks. Use optional JWT authentication (`OptionalHardenedJWTAuthentication`), preserve full fields only for verified owners/matching-branch managers/matching `?token=` holders, and explicitly set `tracking_token = None` and `rider = None` for unauthorized callers.
2. **Leftmost `X-Forwarded-For` Spoofing Breaks Rate Limits Behind Reverse Proxies**: Reading `X-Forwarded-For.split(',')[0]` lets any attacker rotate `10.0.0.X, <real_ip>` to bypass DRF throttles. Configure `'NUM_PROXIES': 1` on `REST_FRAMEWORK` for Heroku and extract the rightmost trusted client hop (`parts[-1]`) in custom throttles and `AuditLogMiddleware`.
3. **Require Dual-Layer JWT Revocation (`OutstandingToken` Blacklist + `pwd_ts` vs `password_changed_at`)**: Blacklisting only refresh tokens leaves already-minted 30-minute access tokens valid after a password change/reset or account deactivation. Stamp a microsecond `pwd_ts` claim on every access/refresh token (`stamp_token_claims`), validate `is_active` and `pwd_ts >= password_changed_at` inside a custom `JWTAuthentication` class (`HardenedJWTAuthentication`), and revoke all outstanding tokens (`revoke_all_user_tokens`) on every password reset/change.
4. **Separate Bound Staff Tenants (`ManagerProfile`) From Unassigned `is_staff` Accounts — and Keep Management Seeders Idempotent**: Tightening viewsets with `user.is_staff and managed_restaurant is not None` breaks legitimate `ManagerProfile`-bound test/API accounts where `is_staff=False`; check `managed_restaurant is not None` instead while still failing closed (`403`) when `managed_restaurant is None`. Never overwrite existing superuser or manager passwords inside `Procfile`-invoked management commands (`create_admin`, `create_restaurant_managers`).
5. **Cloudflare Pages Uses `_headers` + Client Escaping, Not Server Templates, and Mobile Tokens Need Seamless `SecureStore` Migration**: Deploy CSP/HSTS/XFO via `_headers` inside `admin/public/` and every `websites/<brand>/` directory, sanitize CSV cells against formula prefixes (`=`, `+`, `-`, `@`) and HTML-escape dynamic cart/receipt strings (`opener = null`, zero inline `<script>`), and migrate React Native JWTs cleanly from `AsyncStorage` to `expo-secure-store` on read while explicitly clearing Axios default `Authorization` headers on logout.
- **Applies to**: `backend/config/jwt_auth.py`, `backend/config/throttles.py`, `backend/orders/views.py`, `backend/orders/models.py`, `backend/users/views.py`, `backend/payments/views.py`, `backend/restaurants/views.py`, `admin/public/_headers`, `admin/src/views/OrderManagement.tsx`, `websites/*/cart_drawer.js`, `app/src/services/api.js`, `admin-app/src/services/api.ts`.

---

## Lesson 27 — Bottom-Tab Android `wrapperMaterial` 24×24 Width Collapse, Per-Order Ref Isolation & Immutable Accounting Invariants — 2026-11-25
1. **`@react-navigation/bottom-tabs` v7 Android Icon Clipping**: On Android Expo Go, `@react-navigation/bottom-tabs` wraps icons in a fixed `24×24px` container (`wrapperMaterial`). Applying horizontal padding (`paddingHorizontal: 16`) on a nested active pill view without overriding `tabBarIconStyle` (`{ width: 56, height: 32 }`) and giving the pill explicit `width`/`height` reduces the inner icon layout box to `0px`, making the icon invisible against its background tint.
2. **Never Share Single Mutable Refs Across Detail Views**: High-water-mark progress refs (`maxStepRef`) or toast dedupe refs on singleton screen mounts leak between navigations (`#135` -> `#136`). Key refs in a `Record<string, ...>` map keyed by the active entity ID (`maxStepByOrderRef.current[orderKey]`), and render a loading skeleton while the first matching record is still fetching.
3. **Preserve Accounting Invariants While Fixing Receipt Math Breakdowns**: Never alter persisted `Order.subtotal` / `Order.discount` semantics relied upon by financial audit tests when adding itemized UX clarity. Keep DB accounting columns unchanged and expose computed `items_subtotal`, `flash_discount`, `loyalty_discount`, and `coupon_discount` fields at the serializer boundary.

## Lesson 26 — HTTP 200 Watermark Map Tiles, End-to-End Branch State Preservation & Shadowed Local Imports — 2026-11-25
- **Pattern**: WebView Leaflet tile fallback detection, multi-screen branch navigation state in Redux carts, and Python function-scope variable shadowing.
- **Wrong assumption made**:
  1. Assuming Leaflet's `tileerror` event and a `tileSuccessCount === 0` 6s watchdog reliably detect broken third-party tile providers. When CartoDB changed policy, it began serving a valid HTTP `200 image/png` notice image ("API KEY REQUIRED"), firing `tileload`, clearing the watchdog, and trapping the map on broken tiles.
  2. Assuming passing `{ slug }` to `RestaurantScreen` (and saving only `restaurantId` in `cartSlice`) preserves a branch tapped on the Map all the way through Checkout. Alphabetical branch sorting caused Lake City taps to land on DHA Phase 1 and Checkout to revert even after switching branches.
  3. Assuming `from django.conf import settings` inside a nested `except Exception:` block at the bottom of a DRF view method is harmless when `settings` is already imported at module scope.
- **What actually mattered**:
  1. **Tile Providers Must Be Verified Live for Visual Policy Banners**: Never rely solely on HTTP status codes or `tileerror` as a primary defense — place keyless, policy-compliant tile layers first (Esri World Street Map -> OpenStreetMap -> Esri World Topo Map) and validate actual rendered images periodically.
  2. **End-to-End Branch Scoping with Cart Isolation Guard**: Map pins and cards must pass both `{ slug, branchId, branchName }`, `RestaurantScreen` must reconcile incoming route branch params while keeping live list metadata hydrated immediately (preventing stale `fallbackData.ts` header flicker), and `cartSlice.selectedBranchId` must only sync when the cart is empty or already belongs to the same restaurant before Checkout validates it against active branches.
  3. **Zero Shadowed Module Imports Inside Python Methods**: Any `from ... import X` inside a Python function marks `X` as a local variable for the entire function body, triggering `UnboundLocalError` on earlier reads at the top of the method — only import once at module top level.
- **Applies to**: `app/src/screens/MapScreen.tsx`, `app/src/screens/RestaurantScreen.tsx`, `app/src/store/cartSlice.ts`, `app/src/screens/CheckoutScreen.tsx`, `app/src/services/fallbackData.ts`, `backend/payments/views.py`.

---

## Lesson 25 — Never Call `request.data.copy()` on Multipart File Upload Endpoints & Expo Secondary Port Tunneling — 2026-11-13
- **Pattern**: Django REST Framework multipart file handling (`TemporaryUploadedFile` vs `InMemoryUploadedFile`), unified DRF error payload parsing, and multi-app Expo Go LAN/tunnel serving.
- **Wrong assumption made**:
  1. Assuming `data = request.data.copy()` is safe in DRF `ModelViewSet.create()` / `update()` when handling `multipart/form-data` uploads because it passes unit tests using small `SimpleUploadedFile` payloads.
  2. Assuming DRF errors always return `err.response.data.error` or `err.response.data.detail`, overlooking `custom_exception_handler`'s standardized `{"success": false, "message": "..."}` envelope.
  3. Assuming `npm install -g @expo/ngrok@^4.1.0` is sufficient for `npx expo start --tunnel` in non-interactive shells when local project resolution expects `@expo/ngrok` in `node_modules`.
- **What actually mattered**:
  1. **No `request.data.copy()` on File Uploads**: In Django, any uploaded file > 2.5 MB (`FILE_UPLOAD_MAX_MEMORY_SIZE`) is streamed to disk as a `TemporaryUploadedFile` wrapping `_io.BufferedRandom`. Calling `request.data.copy()` invokes `copy.deepcopy()` on the `QueryDict`, crashing with `TypeError: cannot pickle '_io.BufferedRandom' object` (HTTP 500). Always extract scalar fields into a plain dict excluding file streams (`not hasattr(v, 'read')`), pass `media_file.temporary_file_path()` to `cloudinary.uploader.upload_large()`, and write multipart unit tests with `TemporaryUploadedFile`.
  2. **Check `err.response?.data?.message`**: Because `backend/config/exceptions.py` normalizes errors to `{ success: false, message: "..." }`, client catch blocks must check `err?.response?.data?.error || err?.response?.data?.message || err?.response?.data?.detail` and field-level error dictionaries.
  3. **Non-Interactive Expo Tunnels**: When a secondary Metro bundler port (`8082`) is blocked on LAN by Windows Firewall, install `@expo/ngrok@^4.1.0` locally (`npm install --no-save @expo/ngrok@^4.1.0`) before launching `npx expo start --port 8082 --tunnel`.
- **Applies to**: `backend/restaurants/views.py`, `backend/restaurants/serializers.py`, `backend/restaurants/media_service.py`, `admin-app/src/screens/placeholders/DineInPostManagementScreen.tsx`, `admin-app/src/services/api.ts`.

---

## Lesson 24 — Chunked Streaming Video Uploads, Asynchronous Transcoding & Robust Multipart FormData in React Native — 2026-11-06
- **Pattern**: Mobile video reel upload pipeline, Cloudinary SDK chunked streaming, Axios `onUploadProgress`, and nested API payload unpacking.
- **Wrong assumption made**:
  1. Assuming `cloudinary.uploader.upload` works for video files of any size synchronously with `eager` transformations. Synchronous video encoding blocks the server worker for 30–70+ seconds, exceeding Heroku's 30-second H12 request ceiling and terminating in an HTTP 500/503 crash.
  2. Assuming falling back to Django's `default_storage.save` after a failed upload will work without rewinding the consumed file pointer (`seek(0)`). When `default_storage` is configured to `MediaCloudinaryStorage`, passing an empty consumed stream crashes with `cloudinary.exceptions.BadRequest: Empty file`.
  3. Assuming API responses always place arrays directly at `res.data` instead of nested `{ success: true, data: [...] }`. In `DineInPostManagementScreen.tsx`, checking `res.data.categories` caused `cats` to evaluate to `[]`, leaving the menu item picker empty with only a static "None (General Reel)" chip.
- **What actually mattered**:
  1. **Chunked Streaming & Async Transcoding**: For video uploads to Cloudinary, always call `cloudinary.uploader.upload_large(media_file, resource_type='video', chunk_size=6000000, eager_async=True)`. Rewind streams with `seek(0)` before any read or upload operation.
  2. **Clean Error Boundaries**: Catch Cloudinary failures and raise `ValueError` so DRF returns an actionable HTTP 400 with the exact validation message rather than an unhandled 500 exception.
  3. **Axios Header Sanitation**: In React Native with Axios v1.x, default `Content-Type: application/json` headers must be explicitly stripped from `AxiosHeaders` when sending FormData so that native `XMLHttpRequest` correctly injects the multipart boundary.
  4. **Defensive Response Unpacking**: Always unpack REST API data defensively: `res.data?.data || res.data?.categories || (Array.isArray(res.data) ? res.data : [])`.
- **Applies to**: `backend/restaurants/media_service.py`, `backend/restaurants/views.py`, `admin-app/src/services/api.ts`, `admin-app/src/screens/placeholders/DineInPostManagementScreen.tsx`.

---


## Lesson 23 â Mobile-First Header De-Congestion, Strict 2-Page Storefront Separation & Client-Side Template Syntax Isolation â 2026-10-19
- **Pattern**: Mobile viewport ergonomics, KFC 2-page storefront conversion, header congestion relief, and Python code generation template escaping.
- **Wrong assumption made**:
  1. Assuming that displaying the entire restaurant menu on the homepage (`index.html`) alongside marketing banners and about sections is acceptable for fast-casual ordering. On mobile, monolithic full-catalog homepages overwhelm users with hundreds of vertical pixels before they understand the brand's key offerings or bestsellers.
  2. Assuming that having the fulfillment toggle (`Delivery` / `Pickup`) and header cart bucket display full price strings (`Rs. 150`, `Rs. 0`, `Rs. 2,450`) works on mobile viewports. On a 375px wide screen, long text labels cause horizontal scrolling, overlapping buttons, or wrap the header into two awkward rows.
  3. Assuming that client-side JavaScript templates with curly braces (`{}`) can be directly written into Python f-strings (`f'''...'''`) in automated page generator scripts. Python's parser treats all single `{}` inside f-strings as Python expression evaluations, resulting in immediate compilation `SyntaxError` crashes.
- **What actually mattered**:
  1. **Strict 2-Page Flow**: High-converting QSR storefronts separate discovery from catalog browsing. `index.html` must remain a punchy, visual showcase: Header â Order Mode Modal â Distinct Hero Showcase â Explore Menu category grid with "View All" â Best Sellers (max 6 items) with inline steppers â About Us & Footer. Full vertical catalogs (all 35-46 items) belong strictly on `menu.html` with a sticky category ribbon and live search.
  2. **De-Congested Header Architecture**: On mobile viewports (375x812), the `<header>` must be the first child of `<body>` (0 announcement strips above it). The 3-lines hamburger menu (`#hamburger-btn` / `â°`) lives on the far left. Fulfillment buttons must contain only compact labels/icons (`[ ðµ Delivery ]` / `[ ðï¸ Pickup ]`) with 0 fee strings. The header cart bucket button must contain only the SVG shopping bag icon and `#header-cart-count` badge (0 "Rs" price text).
  3. **Template String Isolation in Code Generators**: When writing Python scripts to programmatically generate HTML/JS storefronts, never embed raw JavaScript blocks containing object literals or `${}` inside Python f-strings without escaping (`{{}}`). The cleanest pattern is defining pure JavaScript code blocks in standard non-f-string variables and interpolating them into the HTML document as a single clean token (`{script_block}`).
  4. **Vector Logo Extraction & Responsive Header Sizing**: Never use crops from brand guidelines color-swatch sheets as logo files. Always extract official vector paths directly from brand PDFs (e.g. `Guideline.pdf` via PyMuPDF at 8x scale) with transparent RGBA channels. On mobile viewports (360px-390px), horizontal header space is strictly bounded; logos must be constrained (`max-w-[125px]` on mobile, `max-w-[190px]` on PC), and circular emblems must pair with responsive brand typography that gracefully collapses on viewports <440px to eliminate any collision with fulfillment toggles.
- **Applies to**: `websites/dineatblue/`, `websites/tandooristoppk/`, `websites/jushhpk/`, all 7 brand websites.

---

## Lesson 22 â Strict Missing-Photo Rules, High-Res Circular Logo Upscaling & Commercial QSR Distinct Layout Silhouettes â 2026-10-18
- **Pattern**: Multi-brand storefront visual isolation, asset integrity for missing dish photography, high-resolution logo upscaling, and distinct card layouts.
- **Wrong assumption made**:
  1. Assuming that cropping low-resolution rectangles with printed text, prices, or borders from a physical restaurant menu brochure is better than having no food photo. In reality, text-contaminated crops with printed prices (`850`, `3500`) look broken, unprofessional, and confuse customers when the actual digital prices differ.
  2. Assuming that assigning a different dish's photo (e.g. putting BBQ skewers on a Handi dish, or doner fries with sliced chicken on plain fries) is acceptable filler. Customers immediately notice when delivered food does not match the photo on the card.
  3. Assuming that having identical rounded category pills and left-price/right-button layouts across different brand websites creates consistency. In a multi-tenant platform with 7 brands, each brand must have its own unmistakable visual silhouette: Tandoori Stop uses bottom-underline commercial tabs (`border-b-4`), bottom-right docked price badges on charcoal/gold (`#1C1917`/`#F59E0B`), and 100% full-width action buttons; Dine At Blue uses a cool coastal ice-white theme (`#F4F7F9` body, `#FFFFFF` cards, Deep Ocean Teal `#16384C`, Warm Coastal Sand `#EFE6D5`), Montserrat + DM Sans fonts, and full-width ocean steppers.
- **What actually mattered**:
  1. **Strict Missing-Photo Rule**: When a menu item lacks a dedicated, clean, text-free food photograph, NEVER crop printed brochure rectangles with text and NEVER borrow photos from another dish. Instead, render a clean, branded **Official Logo Placeholder Card** with the high-resolution logo centered (`w-full h-44 flex items-center justify-center p-6 object-contain`) on a brand-tinted background.
  2. **Supersampled Logo Upscaling**: When only a low-res JPEG or brochure photo of an emblem is available (`New Data/logo.jpeg`), use 4x Lanczos interpolation with unsharp masking (`radius=2, percent=150, threshold=3`), clean center fill, and an antialiased supersampled circular mask to generate pristine 1024x1024 RGBA PNG and WebP assets with transparent outer corners.
  3. **Wrangler Deployment & Playwright Verification**: Automated test suites running in headless Chromium with full DOM assertions (background color, card color, 0 login buttons, modal auto-open & fulfillment toggling, broken image detection `naturalWidth > 0`, live search filtering, and cart quantity stepper sync) guarantee zero regressions across all storefronts before Cloudflare Pages direct upload.
- **Applies to**: `websites/dineatblue/`, `websites/tandooristoppk/`, `websites/jushhpk/`, all 7 brand websites.

---

## Lesson 21 â Multi-Brand QSR Design Separation, Local Asset Orientation & Clean Light Storefronts â 2026-10-18
- **Pattern**: Multi-brand storefront visual isolation, local photo asset orientation, and commercial QSR storefront conversion.
- **Wrong assumption made**:
  1. Assuming that AI landing page templates with dark gradients (`#0F0806`, `#160004`, serif fonts, blur overlays) look "luxurious" or convert well for fast-casual food delivery. In reality, modern commercial QSR platforms (KFC, McDonald's) rely on crisp, high-contrast light surfaces (`#FFFFFF` cards, warm light canvas `#FAF8F5` or `#F8F9FA`), punchy condensed typography, and instant 1-tap fulfillment toggles.
  2. Assuming that two different brands can share orange or warm tones without confusing customers. Tandoori Stop must have strictly ZERO orange (`#EA580C`) to preserve its unmistakable Clay Tandoor Crimson (`#C81E1E`), Smoky Charcoal (`#1C1917`), and Saffron Gold (`#F59E0B`) identity distinct from Jushh PK.
  3. Assuming that flat-lay marketing collages will render appetizingly at any angle without inspecting image orientation. When packaging in a hero banner appears sideways or upside down, conversion drops. Using single upright food photography with tight food-only bounding boxes is essential.
- **What actually mattered**:
  1. Storefront DOM hierarchy must follow proven commercial QSR ergonomics: Top utility strip with real operational branch hotlines â Sticky 76px white header with logo, 1-click Delivery (Rs. 150) vs Pickup (Rs. 0) switcher, branch location trigger, search bar, and cart bucket with 0 login buttons â Auto-opening modal on first visit â Sticky horizontal category ribbon with active IntersectionObserver pill highlighting â 4-column menu grid with pure white cards, local high-res photos, and inline quantity steppers (`- qty +`) â Light QSR sliding cart drawer with active order persistence.
  2. Every `img` element must have a local fallback and load with `naturalWidth > 0`.
  3. Cloudflare Pages direct upload via Wrangler CLI (`npx wrangler pages deploy`) requires passing `--commit-dirty=true` or running from a clean git worktree, and custom user agents must be supplied when testing deployed domains over HTTP to avoid Cloudflare automated bot-blocking (HTTP 403).
- **Applies to**: `websites/tandooristoppk/`, `websites/jushhpk/`, `websites/dineatblue/`, all 7 brand websites.

---

## Lesson 20 â Strict Stacking Hierarchies, Mobile Viewport Resiliency & Serializer Invariant Bounds â 2026-09-10
- **Pattern**: Web Tailwind z-index discipline, mobile flexbox wrapping tolerances, and REST API serializer data boundary validation.
- **Wrong assumption made**:
  1. Assuming that arbitrary z-index values (`z-20` on badges, `z-20` on headers, `z-[100]` on modals) work fine as long as things look okay in a desktop test window.
  2. Assuming that header actions and buttons in React Native will naturally fit next to titles on all device widths without explicitly wrapping text and setting `flexShrink: 0`.
  3. Assuming that database checks alone or frontend inputs are sufficient to prevent negative coupon values or >100% discounts.
- **What actually mattered**:
  1. A disciplined global z-index scale is mandatory for full-stack admin interfaces: in-page elements (`z-10`), sticky navigation (`z-30`), sidebar backdrop/drawer (`z-40`/`z-45`), dialog modals (`z-50`), and feedback notifications/toasts (`z-60`). IMPORTANT: Custom z-index numbers like `z-45` and `z-60` MUST be explicitly declared in `tailwind.config.js` (`extend.zIndex`) or written with arbitrary brackets (`z-[45]`, `z-[60]`). Otherwise, Tailwind v3 silently skips generating the CSS rules, causing toasts and sidebar drawers to have no z-index (`auto`) and get trapped behind backdrops!
  2. Every modal MUST implement outer backdrop click-dismiss and an accessible `â` close button. On web, use `onClick={() => setOpen(false)}` on the overlay and `onClick={(e) => e.stopPropagation()}` on the dialog. On mobile (React Native), avoid wrapping `<ScrollView>` or modal cards in nested `<TouchableOpacity>` with no-op `e.stopPropagation?.()`; instead, place a `<TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onDismiss} />` behind the card inside a `<View style={styles.modalOverlay}>` flex container.
  3. On mobile screens, headers containing titles, status badges, and action buttons must ALWAYS isolate the title container with `flex: 1` and `numberOfLines={1}`, while giving action buttons `flexShrink: 0`. Toggles that have distinct destructive consequences (like Force Close) require interactive confirmation dialogs to prevent accidental outages.
  4. Backend DRF serializers (`ModelSerializer`) MUST validate business boundary rules (`validate()`) directly on payloads: percentage discounts must not exceed 100%, amounts must be positive, end dates must follow start dates, and minimum subtotal thresholds cannot be negative. Be vigilant with model choice values (e.g. `FlashDeal.TIMING_TYPES` uses `ONE_TIME`, not hallucinated `fixed_window`).
- **Applies to**: `admin/tailwind.config.js`, `admin/src/App.tsx`, `admin/src/components/Sidebar.tsx`, `admin/src/views/`, `admin-app/src/screens/placeholders/`, `backend/promotions/serializers.py`.

---

## Lesson 19 â Production Network Hard-Locking, Multi-Identifier Authentication & Mobile Keyboard Normalization â 2026-09-10
- **Pattern**: Production environment hardening, user registration lifecycle, and tolerant authentication resolution.
- **Wrong assumption made**:
  1. Assuming that exposing a developer server config modal and bottom server indicator in mobile layouts is a harmless diagnostic aid in case of connection failure.
  2. Assuming that users always log in with the exact casing of their registered username and never enter their email address or phone number in the username field.
  3. Assuming that keyboard autocorrect won't inject whitespace or capitalize inputs, and that asymmetric trimming (`password.trim()` on register but not on login) won't cause credential hash verification failures.
- **What actually mattered**:
  1. Production release APKs must NEVER expose developer server switchers, environment presets, or clickable connection error diagnostics. The network layer must be strictly immutable in release builds (`!__DEV__`), defaulting to the live Heroku URL (`https://getfoodpk-fd9b20442fcf.herokuapp.com/api`) and purging any legacy development overrides from `AsyncStorage`.
  2. End-users frequently enter their email address or phone number when prompted for login credentials. The authentication backend (`CustomTokenObtainPairSerializer`) must resolve credentials across all 3 user identifiers: exact/case-insensitive username, email address, and normalized phone numbers (with +92 and 0 prefix tolerance).
  3. Mobile keyboards (Samsung Keyboard, Gboard) auto-suggest words and append trailing spaces to inputs. Setting `autoCorrect={false}`, `autoCapitalize="none"`, and symmetrically trimming inputs on both registration and login ensures 100% credential consistency.
  4. Embedding the serialized `user` object directly inside the SimpleJWT login response payload guarantees instant profile hydration and eliminates a secondary round-trip network dependency during authentication.
- **Applies to**: `app/src/services/api.js`, `app/src/screens/AuthScreen.tsx`, `app/src/store/userSlice.ts`, `backend/users/serializers.py`, `backend/users/views.py`.

---

## Lesson 18 â Strict Foreign Key Isolation vs Heuristic/Substring Auto-Linking in Multi-Tenant REST APIs â 2026-09-01
- **Pattern**: Multi-tenant customer identity isolation, order history querysets, and Redux cache lifecycle management.
- **Wrong assumption made**: Assuming that matching historical unassigned guest orders by username prefix or substring (`guest_name__icontains=base_name`) and running `update(user=user)` during `GET /api/orders/my-orders/` is a helpful customer convenience feature.
- **What actually mattered**:
  1. Heuristic or substring matching on user names is catastrophic for privacy and database integrity. If user `malik121` signs up, a substring search for `malik` matches every guest order in the DB with "Malik" in the name, permanently re-assigning foreign keys to that user in the database.
  2. Customer order listing endpoints MUST strictly filter by `Order.objects.filter(user=request.user)`. Re-assigning or claiming guest orders must ONLY ever occur through explicit order tracking tokens or authenticated checkout linkages.
  3. Frontend Redux thunks (`fetchMyOrders.fulfilled`) must construct order state maps strictly from the active user's API response (`fetchedArray`) rather than pre-populating with old session state, preventing cross-user data bleeding when switching accounts on shared devices.
- **Applies to**: `backend/orders/views.py`, `app/src/store/orderSlice.ts`, `app/src/screens/OrdersScreen.tsx`.

---

## Lesson 17 â React Navigation Stack vs Nested Tab Routing & Post-Auth Resets â 2026-09-01
- **Pattern**: React Navigation root stack resets, nested bottom tab state projection, and auth flow transitions.
- **Wrong assumption made**: Assuming that `navigation.reset({ index: 1, routes: [{ name: 'Main' }, { name: 'Profile' }] })` will reset the root stack to `Main` and focus the `Profile` tab.
- **What actually mattered**:
  1. `navigation.reset` operates strictly on the routes registered in the *current* navigator. If `'Profile'` is a nested screen inside `'Main'` (and not a direct child of the root stack), passing it at the top-level causes React Navigation to reject the action: `The action 'RESET' with payload ... was not handled by any navigator.`
  2. Because the navigation action fails silently or halts execution, the authentication screen remains stuck on its loading spinner indefinitely.
  3. Redirection helpers MUST distinguish between nested tab targets and root stack screens. For nested tabs, root stack MUST be reset to `Main` with nested state projection (`state: { routes: [{ name: returnScreen, params }] }`), with a defensive `try/catch` fallback to direct `navigation.navigate`.
- **Applies to**: `app/src/screens/AuthScreen.tsx`, `app/src/screens/CheckoutScreen.tsx`, `app/src/screens/ProfileScreen.tsx`.

---

## Lesson 16 â Cross-Platform Vector Icons vs Raw Unicode Emojis in Native Mobile Navigation â 2026-09-01
- **Pattern**: Native mobile bottom navigation bar rendering and OS font metrics stability.
- **Wrong assumption made**: Assuming that rendering unicode emojis (`ðª`, `ð¦`, `ð³`, `ðµ`) inside React Native `Text` components produces clean, centered, and consistent tab bar icons across all mobile devices.
- **What actually mattered**:
  1. On Android OEM distributions (Samsung OneUI, Xiaomi MIUI, Google Pixel), native font line-height calculations clip and distort emoji characters when rendered inside fixed-height tab containers, creating sliced and misaligned UI.
  2. Production native apps MUST use standardized vector glyph libraries (`@expo/vector-icons` / `Ionicons` / `Feather`) with explicit pixel sizing (22â24pt), active/inactive theme color tokens, and pill highlight containers.
  3. Route names in navigation actions (e.g. `navigation.navigate('RiderManagement')`) must strictly match the registered screen name in the navigator, never informal shorthand like `'Riders'`.
- **Applies to**: `admin-app/src/navigation/AppNavigator.tsx`, `admin-app/src/screens/placeholders/OrderManagementScreen.tsx`.

---

## Lesson 15 â Standalone Native Mobile Entry Points & Android APK Initialization Safety â 2026-09-01
- **Pattern**: Standalone compiled Android APK stability, native gesture handler lifecycle, and error boundaries.
- **Wrong assumption made**: Assuming that an Expo app that runs cleanly in Expo Go will automatically launch without issues as a standalone production Android APK.
- **What actually mattered**:
  1. Expo Go automatically injects certain native shims and wrappers that standalone production APKs lack. Standalone APKs running React Navigation stack and bottom tabs REQUIRE `import 'react-native-gesture-handler';` at line 1 of the bundle entry point (`index.ts`) and MUST wrap the root tree in `<GestureHandlerRootView style={{ flex: 1 }}>`.
  2. Native modules like `expo-keep-awake` and `Vibration.vibrate` throw fatal Android OS `SecurityException` crashes if `"android.permission.VIBRATE"`, `"android.permission.WAKE_LOCK"`, and `"android.permission.POST_NOTIFICATIONS"` are not declared in `app.json`.
  3. Every production mobile app MUST include a top-level React class `ErrorBoundary` that intercepts unhandled render exceptions and provides user-accessible recovery actions ("Reload App", "Clear Local Storage") instead of terminating the Android OS process.
- **Applies to**: `admin-app/index.ts`, `admin-app/App.tsx`, `admin-app/app.json`, `admin-app/src/components/ErrorBoundary.tsx`.

---

## Lesson 14 â Branch-Level Availability Gate, Session Notification Isolation & Mobile Tab Layout Balance â 2026-08-27
- **Pattern**: Multi-tenant branch item availability checkout enforcement, session notification isolation, and mobile tab bar layout resilience.
- **Wrong assumption made**: Assuming that checking master `MenuItem.is_available` is sufficient during order creation without joining branch availability overrides (`BranchMenuItemAvailability`), and assuming local in-app notifications can persist unconditionally across anonymous/guest sessions.
- **What actually mattered**:
  1. In a multi-branch restaurant system, items may be in stock globally at the brand level but sold out at specific branches. `OrderCreateSerializer.validate()` and `create()` MUST check both `menu_item.is_available` and `BranchMenuItemAvailability` for the target branch, failing with clear out-of-stock messages.
  2. Guest and unauthenticated users must never see order history or unread count badges from previous sessions. Notification bottom sheets must render dedicated auth prompt views with zero order data leaked.
  3. Mobile tab bars with dynamic counters and alert pills (`Active (15) ð¥ 11 NEW`) must use structured column/row badge layouts with minimum heights and explicit gaps rather than raw horizontal flex text strings, preventing text clipping on narrow mobile screens.
- **Applies to**: `backend/orders/serializers.py`, `backend/restaurants/serializers.py`, `app/src/components/NotificationModal.tsx`, `app/src/screens/HomeScreen.tsx`, `admin-app/src/screens/placeholders/OrderManagementScreen.tsx`, `admin-app/src/screens/placeholders/BranchDashboardScreen.tsx`.

---

## Lesson 13 â Phase 1 Launch Brands Whitelisting & Segmented Filter Control Design â 2026-08-17
- **Pattern**: Multi-tenant brand visibility across phases and mobile UI segmented filter bar design.
- **Wrong assumption made**: Assuming that `GET /api/restaurants/?all=true` can be passed raw to admin UI selectors without distinguishing between Phase 1 live launch brands and Phase 2 hidden draft brands, and rendering filter buttons as separate loose chips with inconsistent margins.
- **What actually mattered**:
  1. In a phased multi-tenant rollout where 3 brands are operational (Tandoori Stop, Jush PK, Get A Fomo) and 4 brands are hidden for Phase 2 (SeenBanao, DineAtBlue, SandMelts, Birdman), API wrappers (`api.ts`) MUST export a dedicated whitelist filter (`filterActiveLaunchBrands`) by default. Raw endpoints returning draft or inactive tenants must be gated to prevent staff from scoping deals, coupons, or riders to inactive brands.
  2. Mobile status filters (e.g. `ALL | AVAILABLE | ON DELIVERY | OFFLINE`) must NEVER be rendered as free-floating individual chips with ad-hoc padding/margins. They must be wrapped in a single, fixed-height segmented control container (`filterBarContainer`) with uniform tab flexing (`filterTab`), cohesive background, and active tab elevation.
- **Applies to**: `admin-app/src/screens/placeholders/RiderManagementScreen.tsx`, `admin-app/src/screens/placeholders/FlashDealManagementScreen.tsx`, `admin-app/src/services/api.ts`, `admin/src/services/api.ts`, `GEMINI.md`.

---

## Lesson 12 â Dynamic Home Banner Synchronization, Focus Binding & Zero-Deal Collapse â 2026-08-17
- **Pattern**: Promotional home banner carousels and marketing campaign state synchronization between Admin HQ and Mobile Customer Clients.
- **Wrong assumption made**: Assuming that banner components can maintain their own isolated mount-only `useEffect` fetching queries with hardcoded static fallback slides (`BANNERS` array) for when backend deals are empty or unreturned.
- **What actually mattered**:
  1. Isolated child components that fetch in `useEffect([], ...)` are immune to screen navigation focus (`useFocusEffect`) and pull-to-refresh (`handleRefresh`), causing stale promotional data to persist indefinitely on user devices until app process termination.
  2. Fallback mock arrays (e.g. `"3 Brands, One Cart!"`, `"Flat Rs. 250 OFF"`) trick user interfaces into rendering outdated campaigns even when all promotions are intentionally deleted or deactivated in Admin HQ.
  3. Promotional carousel components MUST evaluate the real active deals length and **cleanly return `null`** when `activeBanners.length === 0`, allowing the mobile layout to smoothly collapse without orphan cards or empty container whitespace.
  4. Promotional state MUST be managed at the screen container level and wired to `useFocusEffect`, background polling intervals, and pull-to-refresh handlers.
- **Applies to**: `app/src/screens/HomeScreen.tsx`, `app/src/screens/FlashDealsScreen.tsx`, `admin/src/views/FlashDealManagement.tsx`, `admin-app/src/screens/placeholders/FlashDealManagementScreen.tsx`.

---

## Lesson 11 â Super Admin Multi-Tenant Modal Provisioning & Delivered-Only CRM Annotation â 2026-08-16
- **Pattern**: Modal entity creation in role-differentiated apps (Super Admin vs Branch Manager) and CRM user metric aggregation.
- **Wrong assumption made**: Assuming that creation modals designed for branch managers (where branch context is implicitly known from `auth.branchId`) can be rendered unchanged for Super Admin, and assuming customer lists only need raw user model counts.
- **What actually mattered**: 
  1. Creation modals for global administrative roles (Super Admin) MUST provide explicit Brand and Branch selection controls so the target foreign key is deliberately chosen rather than falling back to arbitrary default IDs.
  2. Customer CRM profiles must annotate `delivered_orders_count` and `delivered_total_spent` using conditional Django ORM aggregations (`filter=Q(orders__status='delivered')`) to show true customer lifetime value without counting unearned or cancelled orders.
  3. Interactive UI date/time pickers with quick presets (+24h, +3d, +7d, End of Month) prevent malformed ISO timestamp errors and eliminate the cognitive friction of manual string typing on mobile keyboards.
- **Applies to**: `admin-app/src/screens/placeholders/RiderManagementScreen.tsx`, `admin-app/src/screens/placeholders/FlashDealManagementScreen.tsx`, `admin-app/src/screens/placeholders/PromoManagementScreen.tsx`, `backend/users/admin_views.py`, `backend/promotions/serializers.py`.

---

## Lesson 10 â Dual Slug/Numeric ID Resolution & Defensive Promo Error Extraction â 2026-08-16
- **Pattern**: Handling tenant route identifiers in REST endpoints and parsing validation errors across mobile clients.
- **Wrong assumption made**: Assuming that URLs structured as `/api/restaurants/{slug}/menu/` will only ever receive string slugs, and assuming error responses from coupon validation will always contain an `err.response.data.message` field.
- **What actually mattered**: 
  1. In JWT-authenticated systems, user token payloads frequently supply numeric database primary keys (`restaurant_id`) rather than alphanumeric slugs. REST endpoints taking `{slug}` MUST inspect whether the input is numeric (`isdigit()`) and support resolving either `id=int(slug)` or `slug__iexact=slug` to prevent spurious 404 errors for managers.
  2. Client-side promo handlers must never assume the exact JSON envelope (`res.data.code` vs `res.code` vs `res.data.data.code`). Unwrapping defensively (`res?.data?.data || res?.data || res`) and validating presence before accessing properties prevents JavaScript runtime `TypeError: Cannot read property 'code' of undefined`.
  3. Error parsers must unpack Django REST Framework's array structures (`data.code[0]`, `data.non_field_errors[0]`) rather than letting catch handlers fall back to generic client exceptions.
- **Applies to**: `backend/restaurants/views.py`, `app/src/screens/CartScreen.tsx`, `app/src/screens/CheckoutScreen.tsx`, `app/src/services/api.js`, `admin-app/src/screens/placeholders/MenuManagementScreen.tsx`.

---

## Lesson 9 â Delivered-Only Revenue Accounting & Rider-to-Brand Schema Linkage â 2026-08-16
- **Pattern**: Calculating revenue aggregates and identifying multi-tenant fleet relationships across administrative dashboards.
- **Wrong assumption made**: Assuming that summing `Order.total` with `status != 'cancelled'` accurately reflects earned business revenue, and assuming raw branch names are sufficient for Super Admin to identify rider brand affiliation.
- **What actually mattered**: 
  1. Financial metrics (today, 7d, 30d, all-time, daily trend) MUST filter strictly by `status === 'delivered'`. Counting `placed`, `received`, or `preparing` orders prematurely inflates financial statements with unearned or potentially cancellable funds.
  2. In multi-tenant systems, `BranchRider` is linked to `Branch`, and `Branch` is linked to `Restaurant`. Serializers (`BranchRiderSerializer`) must explicitly flatten `restaurant_id`, `restaurant_name`, and `restaurant_slug` so Super Admin views can provide brand filters and visual brand tags (`ðª Brand â¢ ð Branch`).
  3. Customer feedback submitted on completed deliveries must have dedicated endpoints (`/api/admin/reviews/`) and dedicated cards in operational dashboards.
- **Applies to**: `backend/config/analytics_views.py`, `backend/restaurants/serializers.py`, `backend/restaurants/views.py`, `admin/src/views/BranchDashboard.tsx`, `admin/src/views/SuperDashboard.tsx`, `admin-app/src/screens/placeholders/BranchDashboardScreen.tsx`, `admin-app/src/screens/placeholders/RiderManagementScreen.tsx`.

---

## Lesson 8 â Queryset Fallback Leaks & Multi-Tenant Rider Dispatch Integrity â 2026-08-16
- **Pattern**: Scoping filtered API querysets in multi-tenant backends (e.g. `GET /api/admin/riders/?branch_id=X`).
- **Wrong assumption made**: Assuming that when a branch filter yields 0 records (`t1_qs.exists() == False`), falling back to the base queryset (`qs = base_qs`) provides a "helpful default" list.
- **What actually mattered**: 
  1. Falling back to the base queryset silently leaks entities from other branches and restaurant brands into branch-specific modals.
  2. When the user selects one of these cross-branch entities, mutation endpoints reject the action with 403 Forbidden because of tenancy mismatch.
  3. Queryset filters MUST strictly return the scoped query result (even if empty) unless global fallback is explicitly requested by caller (`allow_global=true`).
  4. Mutation endpoints (`OrderAssignRiderView`) must support both internal integer primary keys and display IDs (`display_order_id`), and reject busy/offline assignments at the API layer with HTTP 400.
- **Applies to**: `backend/restaurants/views.py`, `backend/orders/views.py`, `admin-app/src/screens/placeholders/OrderManagementScreen.tsx`, `admin/src/views/OrderManagement.tsx`.

---

## Lesson 1 â Multi-Tenant Order Sequence Scoping â 2026-07-25
- **Pattern**: Generating branch/tenant scoped display IDs (e.g. `TS-LC-1001`).
- **Wrong assumption made**: Using global auto-incrementing integer IDs (`Order.id`) for customer receipt display and dispatcher modals.
- **What actually mattered**: Customers and branch managers expect tenant/branch isolated readable sequences (`display_order_id`). Scoping must be handled atomically in Django backend models on order save.
- **Applies to**: `backend/orders/models.py`, `backend/orders/serializers.py`, `admin/src/views/OrderManagement.tsx`.

---

## Lesson 2 â Monotonic Order Status Transitions â 2026-07-26
- **Pattern**: Real-time polling/refetching order statuses in mobile app & web trackers.
- **Wrong assumption made**: Incoming API responses during race conditions or background sync can be blindly written to Redux state.
- **What actually mattered**: Order state transitions must be strictly monotonic (`getStatusRank`). State should NEVER roll back to a previous stage (e.g. from `DISPATCHED` back to `PREPARING`) due to delayed HTTP responses.
- **Applies to**: `app/src/store/orderSlice.ts`, `app/src/screens/TrackingScreen.tsx`.

---

---

## Lesson 4 â Deployment Chain Verification & Guest Order State Hydration â 2026-08-10
- **Pattern**: Debugging repeat-reported mobile app bugs across Expo builds & guest navigation screens.
- **Wrong assumption made**: Assuming a git commit alone reaches a test device, and assuming Redux `user.is_guest` state guards are sufficient for guest tracking screens.
- **What actually mattered**: 
  1. For this project, always confirm EAS publish (`eas update`), channel match, and `app.json` `updates.enabled` status before re-diagnosing application code on a repeat-reported mobile bug. (When `updates.enabled` is `false`, fresh APK builds or local Metro dev server runs are required).
  2. Guest navigation screens (`OrdersScreen`, `TrackingScreen`) MUST hydrate active guest order credentials from `AsyncStorage` (`@getfood_active_guest_order` / `guest_tracking_token`) rather than blocking guest users with a static login guard.
---

## Lesson 5 â Redux State Preservation & DRF Error Sanitization â 2026-08-10
- **Pattern**: Handling state array mutations and error alert formatting across authentication boundaries.
- **Wrong assumption made**: Assuming `guestLogin.pending` should clear `myOrders`, and assuming raw stringification of DRF error objects is user-friendly.
- **What actually mattered**: 
  1. `guestLogin.pending` must NOT clear existing order history arrays in Redux state, and `placeOrder.fulfilled` MUST prepend newly created orders to `myOrders` to prevent UI array wipes.
  2. Django REST Framework error objects containing `non_field_errors` MUST have raw key prefixes stripped and field keys formatted nicely (`Guest phone: ...`) before passing to alert UI dialogs.
  3. Form inputs on checkout MUST be preserved in navigation params (`returnParams`) when sending users to AuthScreen so form data auto-restores post-login.
- **Applies to**: `app/src/store/orderSlice.ts`, `app/src/screens/CheckoutScreen.tsx`, `app/src/screens/AuthScreen.tsx`, `app/src/screens/OrdersScreen.tsx`.

---

## Lesson 6 â Redux Auth Lifecycle Race Conditions on Re-Login â 2026-08-10
- **Pattern**: Any screen that reads Redux state populated by polling (fetchMyOrders, fetchGuestOrderStatus) and also reacts to login/logout lifecycle transitions.
- **Wrong assumption made**: Clearing `state.myOrders = []` on `loginUser.pending` is safe because "the user isn't logged in yet." In reality, `.pending` fires the moment the network request starts â before authentication is confirmed â creating a window where old orders are gone and new ones haven't arrived yet.
- **What actually mattered**: State resets tied to auth should fire on `.fulfilled`, not `.pending`. `.pending` = request started, not user confirmed. Moving clears to `.fulfilled` eliminates the race window while keeping the security invariant (old data gone before new user's data loads).
- **Corollary**: Any `loading = true` guard in a polling loop MUST check whether data already exists before activating the loading state. `if (state.array.length === 0)` alone is insufficient â add `&& !state.loading` to prevent double-firing the spinner on the second poll cycle after a login-induced clear.
- **Applies to**: `app/src/store/orderSlice.ts` (`loginUser.pending/fulfilled`, `registerUser.pending/fulfilled`, `fetchMyOrders.pending`). Generalizes to any Redux slice that polls + clears on auth events.

---

## Lesson 7 â Guest Order Interception & Multi-Layer Checkout Form Preservation â 2026-08-10
- **Pattern**: Converting anonymous/guest checkout flows to mandatory authenticated order placement without frustrating users or losing entered form details.
- **Wrong assumption made**: Relying solely on `route.params` to pass saved checkout form fields back from `AuthScreen` after authentication.
- **What actually mattered**: `route.params` can be cleared or overwritten during complex navigation stack resets (`navigation.reset`). Form state preservation MUST use a **dual-persistence strategy**: save to `AsyncStorage` (`@getfood_checkout_saved_form`) AND pass via `returnParams`. `CheckoutScreen` hydration reads `AsyncStorage` first, auto-populates all inputs (Name, Phone, Address, Instructions, Branch, Payment Method, Schedule), and purges the key cleanly post-hydration.
- **Applies to**: `app/src/screens/CheckoutScreen.tsx`, `app/src/screens/AuthScreen.tsx`, `backend/orders/serializers.py`, `backend/orders/views.py`.

---

## Lesson 8 â Django Keyword Argument Collisions in Model.objects.create â 2026-08-10
- **Pattern**: Unpacking `**validated_data` into Django model creation method (`Model.objects.create(...)`).
- **Wrong assumption made**: Assuming passing `user=user` explicitly alongside `**validated_data` (which already contains `'user': user`) is harmless or supported by kwargs merging.
- **What actually mattered**: In Python, passing a keyword argument explicitly while the unpacked `**dict` also contains that key raises a `TypeError: got multiple values for keyword argument`. On Django REST Framework in production, unhandled `TypeError` exceptions trigger HTTP 500 Internal Server Errors (`{"success":false,"message":"An internal server error occurred."}`). Always set model relationship fields directly inside `validated_data` before unpacking `**validated_data` into `objects.create()`.
- **Applies to**: `backend/orders/serializers.py` (`OrderCreateSerializer.create`).

---

## Lesson 9 â Rider Dispatch Server-Side Atomic State Synchronization â 2026-08-13
- **Pattern**: Assigning riders to orders and updating status transitions in client mobile apps.
- **Wrong assumption made**: Client app needs to send a secondary PATCH request (`PATCH /api/orders/{id}/` status='out_for_delivery') after calling `POST /api/orders/{id}/assign-rider/`.
- **What actually mattered**: Backend `OrderAssignRiderView` (`backend/orders/views.py`) ALREADY performs atomic side-effects: assigning a rider to a `preparing` order automatically updates `order.status = 'out_for_delivery'` and `rider.status = 'ON_DELIVERY'` in a single DB transaction. Furthermore, marking an order `delivered` or `cancelled` automatically frees up the rider (`rider.status = 'AVAILABLE'`) in backend signals. Sending redundant client-side status PATCH calls creates race conditions and double network overhead.
- **Applies to**: `admin-app/src/screens/placeholders/OrderManagementScreen.tsx`, `admin-app/src/store/riderSlice.ts`, `backend/orders/views.py`.

---

## Lesson 10 â Admin Mobile App Role-Scoped UI & Optimistic Redux Mutators â 2026-08-13
- **Pattern**: Shared management screens used by both Super Admins and Branch Managers on mobile devices.
- **Wrong assumption made**: Shared screens can use a single monolithic UI layout with conditional if-statements scattered throughout rendering code.
- **What actually mattered**: Role boundaries require completely distinct theme tokens (`COLORS.superAdmin.*` slate dark vs `COLORS.branchManager.*` warm light) and capability scoping. Branch Managers need low-friction, high-speed operational toggles (e.g. per-branch item stock switches via `POST /api/restaurants/branch-item-availability/`, 1-tap rider status switches) backed by **optimistic Redux mutators** (UI state updates immediately, reverts on API failure) so branch managers never experience UI lag on mobile networks. Super Admins receive HQ management controls (brand switcher bars, category creation, item editing with `expo-image-picker` gallery upload).
- **Applies to**: `admin-app/src/screens/placeholders/MenuManagementScreen.tsx`, `admin-app/src/screens/placeholders/RiderManagementScreen.tsx`, `admin-app/src/store/menuSlice.ts`, `admin-app/src/store/riderSlice.ts`.

---

## Lesson 11 â Porting Complex Web Admin Systems to Mobile UX Patterns â 2026-08-13
- **Pattern**: Porting complex web admin dashboards (Vite + React) to mobile apps (Expo / React Native).
- **Wrong assumption made**: Mobile management views can simply copy web admin JSX structures without adjusting touch density, form inputs, modal dialogs, or selector controls.
- **What actually mattered**: Mobile admin apps demand touch-optimized layouts (choice chip selectors, card rows with status pills, numeric touch inputs, `RefreshControl` pull-to-refresh). Super Admin HQ screens (`SuperDashboardScreen`, `TenantManagementScreen`, `ManagerManagementScreen`, `CustomerManagementScreen`, `PromoManagementScreen`, `FlashDealManagementScreen`, `NotificationCenterScreen`) require:
  1. Compact 2Ã2 metric grids and pure Flexbox inline bar charts for performance without heavy web chart dependencies.
  2. One-time copyable credential modals for staff provisioning results.
  3. Mandatory audit reason text inputs for sensitive customer loyalty balance modifications (`PATCH /api/admin/customers/{id}/loyalty/`).
  4. Explicit discount type switchers (`FLAT` vs `PERCENTAGE`) and scope dropdowns (`GLOBAL` vs specific brand ID).
## Lesson 12 â Environment API Base URL Desync & Metro Cache Resets â 2026-08-13
- **Pattern**: Running local development servers (`http://127.0.0.1:8000`) alongside production deployments (`https://getfoodpk-fd9b20442fcf.herokuapp.com`).
- **Wrong assumption made**: Hardcoding production backend fallback URLs or assuming environment variables automatically resolve across Expo Go / browser runs.
- **What actually mattered**: 
  1. API service wrappers across all client apps (`app/src/services/api.js`, `admin-app/src/services/api.ts`, `admin/src/services/api.ts`) MUST dynamically inspect `window.location.hostname` (or local environment flags) to route requests to `http://127.0.0.1:8000` when running locally, avoiding split-brain data states where coupons created in local admin HQ fail on local mobile apps hitting Heroku.
  2. Any repeat report of code fixes not taking effect locally requires resetting Metro bundler cache (`npx expo start -c`) to purge cached JS bundles.
## Lesson 13 â Django CORS Whitelist & Dynamic Browser Host Matching â 2026-08-13
- **Pattern**: Running multiple Expo web instances (`http://localhost:8081`, `http://localhost:8082`) and Vite web apps (`http://localhost:5173`) against a local Django REST API server (`http://localhost:8000`).
- **Wrong assumption made**: Hardcoding `http://127.0.0.1:8000` in API base URLs or leaving new local app dev ports out of Django `CORS_ALLOWED_ORIGINS` will work without issue.
- **What actually mattered**: 
  1. Web browsers enforce strict cross-origin policies. If a browser loads `http://localhost:8082`, sending requests to `http://127.0.0.1:8000` triggers cross-origin preflight requests that fail unless both `http://localhost:8082` and regex `r"^http://localhost(:\d+)?$"` are in `CORS_ALLOWED_ORIGINS` / `CORS_ALLOWED_ORIGIN_REGEXES` in `backend/config/settings.py`.
  2. Client API service wrappers MUST use `http://${window.location.hostname}:8000` to match the exact hostname (`localhost` vs `127.0.0.1`) used in the user's browser address bar.
- **Applies to**: `backend/config/settings.py`, `admin-app/src/services/api.ts`, `app/src/services/api.js`, `admin/src/services/api.ts`.

---

## Lesson 14 â Deploy Chain Verification & Production DB Seeding Invariant â 2026-08-13
- **Pattern**: Debugging repeat reports of backend API validation or data failures where local test suites pass but live production environment fails.
- **Wrong assumption made**: Assuming that because a bug fix passed in local integration tests (`test_welcome1_null_expiry_suite.py`), the live backend API automatically updated and production DB was seeded.
- **What actually mattered**: 
  1. ALWAYS execute `git status` and `git subtree push --prefix backend heroku main` when fixing Django REST Framework backend APIs. Local SQLite DB state and local uncommitted files do NOT affect live production Heroku APIs until committed, pushed to `origin/main`, and deployed via Heroku subtree push.
  2. Production databases (e.g. PostgreSQL on Heroku) are isolated from dev databases. Whenever adding promo codes or static system data, ALWAYS execute a seed script (`seed_welcome1_on_heroku`) against the live API to ensure production database records match local test databases.
  3. ALWAYS run live endpoint probes (`urllib.request` / `curl` against `https://getfoodpk-fd9b20442fcf.herokuapp.com/api/...`) to inspect exact production HTTP status codes and error bodies before concluding that application code is broken.
- **Applies to**: `backend/promotions/serializers.py`, `backend/orders/views.py`, `seed_heroku_coupons.py`, Heroku production deployment workflow.

---

## Lesson 15 â Physical Device Expo Go API Base URL Resolution & Network Error Resilience â 2026-08-15
- **Pattern**: Running mobile applications (React Native / Expo) on physical test devices via Expo Go LAN mode (`exp://192.168.x.x:8081`).
- **Wrong assumption made**: Assuming that because `Constants.expoConfig.hostUri` contains a LAN IP (`192.168.100.202`), the mobile app should automatically default to sending API traffic to `http://192.168.100.202:8000/api`.
- **What actually mattered**: 
  1. If local backend servers (Django on port 8000) are not running on the development machine, mobile devices hitting port 8000 fail immediately with `ECONNREFUSED` / "Network Error".
  2. Mobile apps must default to the production cloud backend (`https://getfoodpk-fd9b20442fcf.herokuapp.com/api`) while providing an interactive **Server Configuration & Connection Probe Modal** (`ServerConfigModal.tsx`) so developers and staff can switch to local LAN/emulator servers on-the-fly with 1-tap presets and real-time ping testing.
  3. Never leak raw Axios error strings (`ERR_NETWORK`, `ECONNABORTED`) to user interface error banners. Always sanitize errors through a centralized error parser (`sanitizeErrorMessage`) that explains the exact reason and offers recovery actions (e.g. "âï¸ Configure API Server").
- **Applies to**: `admin-app/src/services/api.ts`, `admin-app/src/screens/LoginScreen.tsx`, `admin-app/src/components/ServerConfigModal.tsx`, `app/src/services/api.js`.

---

## Lesson 16 â Expo Remote OTA Update Fallback & Timeout Invariant â 2026-08-15
- **Pattern**: Configuring Expo Updates / OTA remote bundle download policies across mobile apps (`app.json`).
- **Wrong assumption made**: Leaving `updates.enabled: true` with a remote EAS URL without explicitly configuring `fallbackToCacheTimeout: 0` or `checkAutomatically: "NEVER"`.
- **What actually mattered**: 
  1. If the remote EAS update URL is mismatched, unreachable, or returns a non-200 response, Expo native runtimes block startup and crash with a fatal `java.io.IOException: Failed to download remote update`.
  2. For development and Expo Go builds, ALWAYS set `"fallbackToCacheTimeout": 0` and `"checkAutomatically": "NEVER"` with `"enabled": false` (or align `updates.url` precisely with the active EAS `projectId`).
  3. A 0-millisecond fallback timeout ensures the Expo runtime immediately boots the cached embedded JS bundle without waiting for or crashing on remote network drops.
- **Applies to**: `app/app.json`, `admin-app/app.json`, `app.json`.

---

## Lesson 17 â Reusable Mobile Design Systems & Operational UX Invariants â 2026-08-15
- **Pattern**: Polishing high-frequency operational mobile screens for branch managers and kitchen staff.
- **Wrong assumption made**: Implementing per-screen inline styles with raw elapsed minutes, unverified action button colors, unconfirmed header logout triggers, and raw debug indicators.
- **What actually mattered**: 
  1. **Time formatting at a glance**: Kitchen and dispatch staff cannot parse `7060m OVERDUE`. Timers must always be humanized (`23m`, `4h 12m`, `2d 3h`).
  2. **Accidental trigger prevention**: Never expose destructive or session-terminating buttons (e.g. Sign Out) as single-tap naked text links in navigation headers. Always wrap in confirmation alerts.
  3. **Clean client-facing UI vs Developer tools**: Debug and QA tooling (like server switching) must be cleanly gated behind hidden developer gestures (e.g. multi-tap logo) or dev flags rather than cluttering production staff sign-in flows.
  4. **Component reuse**: Building foundational UI components (`Card`, `StatusBadge`, `SlaBadge`, `Button`, `ConfirmModal`) rooted in centralized theme tokens ensures consistent visual hierarchy and seamless reuse across Super Admin and Branch views.
- **Applies to**: `admin-app/src/theme.ts`, `admin-app/src/components/ui/*`, `OrderManagementScreen.tsx`, `BranchDashboardScreen.tsx`, `NewOrderAlertOverlay.tsx`.

---

## Lesson 18 â Super Admin Design Cohesion & Semantic Clarity Invariants â 2026-08-15
- **Pattern**: Extending Phase 7's shared design system to Super Admin HQ screens (Tenants, CRM, Managers, Promos, Flash Deals, Notifications, Analytics).
- **Wrong assumption made**: Relying on raw object field strings without fallbacks, hardcoding red destructive buttons on safe actions (like password reset), showing technical database keys as menu subtext, and leaving sparse charts without an explicit baseline.
- **What actually mattered**: 
  1. **Data fallbacks**: Nullable database fields must always render meaningful human fallback copy (`"No minimum order"`, `"No expiry date"`, `"All Platform Brands"`) rather than broken empty prefixes like `"Min Order: Rs."`.
  2. **Color semantics**: Red must be reserved strictly for irreversible destructive actions (Delete Promo, Remove Brand, Delete Rider). Routine management actions (Reset Password, Edit Config) must use neutral or accent outline styling.
  3. **Section visual identity**: Within a dark theme, each functional area should have a distinct accent badge (Cyan for Tenants, Purple for CRM, Amber for Managers, Pink for Promos, Red for Flash Deals, Blue for FCM/Analytics) to prevent screen interchangeability.
  4. **Sparse chart design**: Bar charts with low/zero historical data need an explicit baseline, zero-pips, and explanatory context so administrators know live tracking is working.
- **Applies to**: `SuperDashboardScreen.tsx`, `TenantManagementScreen.tsx`, `ManagerManagementScreen.tsx`, `CustomerManagementScreen.tsx`, `PromoManagementScreen.tsx`, `FlashDealManagementScreen.tsx`, `NotificationCenterScreen.tsx`, `AppNavigator.tsx`.

---

## Lesson 19 â Network Resilience, Edge Cases & Empty State Design â 2026-08-15
- **Pattern**: Handling network drops, initial data loading, empty data returns, and auth lifecycle events across all screens in an operations mobile app.
- **Wrong assumption made**: Assuming that handling the happy path and having type-safe models is sufficient to prevent user confusion during transient network drops or empty data collections.
- **What actually mattered**: 
  1. **Triad of UI Feedback**: Every list/data screen must support 3 distinct non-happy states:
     - **LoadingState**: Prominent feedback during initial fetch so the screen is never blank.
     - **ErrorState**: Replaces raw stack traces with calm, humanized explanations and a clear "Try Again" / "Retry" action.
     - **EmptyState**: Visually and textually communicates when a collection is legitimately empty vs broken, with helpful context and next-step actions.
  2. **Defensive Background & Audio Teardown**: When authentication expires mid-session (HTTP 401), any foreground ringing alerts or audio players (`NewOrderAlertOverlay`) must be immediately stopped and torn down via reactive state watchers rather than relying solely on component unmount.
  3. **Stale Concurrency Protection**: In high-velocity ordering environments, multiple managers or automated systems may accept or cancel an order concurrently. Alert overlays and order lists must auto-eject stale orders gracefully without leaving the operator stranded.
- **Applies to**: `admin-app/src/components/ui/LoadingState.tsx`, `ErrorState.tsx`, `EmptyState.tsx`, `NewOrderAlertOverlay.tsx`, all screen views.

---

## Lesson 20 â Development Base URL Trapping & Brand Scoping Invariants â 2026-08-16
- **Pattern**: Dual-app deployment where backend runs in the cloud (Heroku) while mobile apps run in local development bundlers (`expo start`).
- **Wrong assumption made**: Assuming that `if (__DEV__) return 'http://' + ip + ':8000/api'` is a helpful dev convenience. When the local machine is not running a local Django backend, mobile devices automatically fail with fatal "Network Error" on every network call.
- **What actually mattered**: 
  1. **Production-First Default**: Mobile apps must ALWAYS default to the live 24/7 cloud backend URL (`https://getfoodpk-fd9b20442fcf.herokuapp.com/api`) across both `__DEV__` and production modes. Custom development URLs should be opt-in via AsyncStorage (`@getfood_custom_api_url`) or explicit environment injection.
  2. **Launch Brand Scoping**: In multi-tenant systems launching in phases, active brand filtering must be enforced at both the UI presentation layer (filtering out `is_active: false` brands) and the Super Admin analytics layer so that draft tenants do not pollute live operational statistics.
- **Applies to**: `app/src/services/api.js`, `app/src/screens/HomeScreen.tsx`, `admin-app/src/screens/placeholders/SuperDashboardScreen.tsx`, `admin-app/src/screens/placeholders/MenuManagementScreen.tsx`.

---

---

## Lesson 23 â Basket-Level Loyalty Invariants, Mock Elimination & DateTime Guarding â 2026-08-16
- **Pattern**: Managing user discounts across multi-step ordering funnels, removing offline mock code in enterprise admin dashboards, and securing promotional deal dates.
- **Wrong assumption made**: Managing loyalty points toggle state inside checkout screen component state while coupons were applied in the basket, causing total calculation desyncs and requiring duplicate price deduction recalculations.
- **What actually mattered**: 
  1. **All Discounts Consolidated in Basket**: Both Promo Code application and Loyalty Points redemption belong strictly on the Basket screen (`CartScreen.tsx`). The Checkout screen should act purely as a read-only consumer of `cart.appliedPromo` and `cart.useLoyaltyPoints`.
  2. **Redux-Driven Discount Invalidation**: Both promo discounts and loyalty point redemptions must be held in the centralized Redux state (`cartSlice.ts`). When subtotal changes, loyalty redemptions must automatically recalculate so points redeemed never exceed the remaining subtotal.
  3. **Zero Offline Mocks**: Production admin dashboards must never maintain static mock fallback arrays or `isMock` simulations. If an API call fails, the UI should render an explicit `ErrorState` or toast with a retry trigger rather than injecting fictitious data.
  4. **Strict Temporal Guards on DateTime Pickers**: Date/time picker modals for time-bound promotions must strictly enforce `minDate = new Date()`, disable previous month navigation when viewing the current month, and reject any configuration where `end_time <= start_time`.
- **Applies to**: `app/src/screens/CartScreen.tsx`, `app/src/screens/CheckoutScreen.tsx`, `app/src/store/cartSlice.ts`, `admin/src/views/ManagerManagement.tsx`, `admin-app/src/components/ui/DateTimePickerModal.tsx`, `admin-app/src/screens/placeholders/FlashDealManagementScreen.tsx`.

---

## Lesson 24 â Standalone Release APK Cold Launch Crash Prevention, Multi-ABI Packaging & Splash Navigation Guards â 2026-09-08
- **Pattern**: Standalone compiled Android APK stability, multi-architecture ABI packaging (`reactNativeArchitectures`), native gesture handler precedence, splash screen navigation race guards, and global error boundaries.
- **Wrong assumption made**: Assuming that configuring multi-architecture compilation (`arm64-v8a,armeabi-v7a,x86_64`) and manifest permissions in one app (`app/`) is sufficient without applying identical properties to the companion app (`admin-app/`), and assuming `SplashScreen` navigation timers can safely depend on reactive auth states (`isAuthenticated`).
- **What actually mattered**:
  1. Standalone production Android APKs crash immediately on startup with `UnsatisfiedLinkError` on non-arm64 hardware (32-bit devices or emulators) if `reactNativeArchitectures` only includes `arm64-v8a`. Both customer and manager `gradle.properties` must declare `reactNativeArchitectures=arm64-v8a,armeabi-v7a,x86_64`.
  2. Native Android permissions (`WAKE_LOCK`, `POST_NOTIFICATIONS`, `ACCESS_NETWORK_STATE`) must be explicitly declared in both `app.json` and `android/app/src/main/AndroidManifest.xml` to prevent fatal runtime `SecurityException` crashes on Android 13/14+.
  3. Splash screen navigation timers must use single-fire refs (`hasNavigated = useRef(false)`) independent of volatile authentication states, preventing double-timer resets (~3.8s delays) or erratic redirects to onboarding.
  4. Root `<ErrorBoundary>` components must wrap the entire component tree *outside* `<Provider store={store}>` so that store initialization errors or state rehydration faults are caught gracefully with a recovery screen instead of terminating the Android activity.
- **Applies to**: `app/index.ts`, `admin-app/index.ts`, `app/App.tsx`, `admin-app/App.tsx`, `app/src/screens/SplashScreen.tsx`, `app/src/components/ErrorBoundary.tsx`, `admin-app/src/components/ErrorBoundary.tsx`, `app/android/gradle.properties`, `admin-app/android/gradle.properties`, `app/android/app/src/main/AndroidManifest.xml`, `admin-app/android/app/src/main/AndroidManifest.xml`.

---

## Lesson 25 â Commercial QSR Storefront Architecture, Dual-Tone Brand Invariants & Zero-Login Sticky Headers â 2026-10-18
- **Pattern**: Rebuilding brand websites into high-conversion KFC-style single-page storefronts, strict brand palette adherence, zero-login commercial headers, and 1-click fulfillment synchronization.
- **Wrong assumption made**: Relying on multi-page sub-routes (`/menu.html`, `/deals.html`, `/about.html`, `/locations.html`) with dark-mode aesthetic templates, leading to fragmented cart state, high cognitive friction, and brand inconsistency with the physical brand logos.
- **What actually mattered**:
  1. **Single-Storefront QSR Pattern**: In high-velocity food delivery (KFC, McDonald's), the entire ordering journey belongs on `index.html`. Separate routes must cleanly redirect with anchor offsets to the primary storefront sections (`#menu`, `#deals`).
  2. **Authoritative Logo-Extracted Palette**: Dark templates must be ruthlessly purged in favor of the client's genuine logo colors (for Jushh!!: `--bg-canvas: #F8F9FA`, `--bg-surface: #FFFFFF`, `--jushh-orange: #EA580C`, `--jushh-maroon: #8B1D1D`, `--text-primary: #111827`, and `'Plus Jakarta Sans'`).
  3. **Zero Login In Header**: Commercial storefront headers must focus 100% on ordering conversion. Login/sign-in buttons add friction and distract from the cart bucket button.
  4. **Active Stepper & Cart Sync Invariant**: Product card action controls must dynamically toggle between `+ Add to Cart` and inline quantity steppers (`- qty +`) based on live CartDrawer state, and the sticky header bucket button must stay synchronously updated.
- **Applies to**: `/websites/jushhpk`, `/websites/cart_drawer.js`, `/websites/cart_drawer.css`, brand storefronts on Cloudflare Pages.





---

## Lesson 26  Cloudflare Multi-Account Switching & Wrangler Cache Isolation  2026-10-29
- **Pattern**: Switching Cloudflare accounts using Wrangler CLI or authenticating via API tokens (CLOUDFLARE_API_TOKEN).
- **Wrong assumption made**: Assuming that running wrangler logout or setting a new API token clears all cached target account identifiers.
- **What actually mattered**: 
  1. **Pages Cache Trapping**: Wrangler caches pages.json containing "account_id" in local cache folders (
ode_modules/.cache/wrangler/pages.json and <dir>/.wrangler/cache/pages.json).
  2. Even when authenticated to a new account, Wrangler's Pages command reads pages.json and makes requests to /accounts/<OLD_ACCOUNT_ID>/pages/projects, resulting in Authentication error [code: 10000] (403 Forbidden).
  3. When switching Cloudflare accounts, all local pages.json and wrangler-account.json cache files must be purged, and CLOUDFLARE_ACCOUNT_ID explicitly bound.
- **Applies to**: dmin/node_modules/.cache/wrangler, websites/.wrangler/cache, Cloudflare Pages deployments.


---

## Lesson 27 - Dual Cloudinary Storage Paradigms & Public ID Mirroring - 2026-10-29
- **Pattern**: Migrating Cloudinary media assets and models in Django projects using `django-cloudinary-storage` alongside static frontend catalogs.
- **Wrong assumption made**: Assuming that setting `CLOUDINARY_CLOUD_NAME` in environment variables updates all media references across the system automatically.
- **What actually mattered**:
  1. **Dual Storage Resolution**: Relative `ImageField` paths (`menu_items/...`, `restaurants/...`) call `MediaCloudinaryStorage.url()`, which dynamically formats the URL with the active cloud name. However, fields saved as full URLs (`https://res.cloudinary.com/...`) bypass storage serialization and remain hardcoded in PostgreSQL.
  2. **Namespace Mirroring**: `django-cloudinary-storage` expects assets either at the root or under the `media/` folder prefix depending on upload method. Syncing relative paths to both root `<public_id>` and `media/<public_id>` ensures zero 404s regardless of storage resolution.
  3. **Version Tag Strip**: Hardcoded version segments (`/v1792315655/`) from the old account must be stripped when migrating URLs to the new account so Cloudinary immediately serves the latest asset revision.
- **Applies to**: `backend/config/settings.py`, `backend/restaurants/serializers.py`, `backend/restaurants/management/commands/`, `websites/*/live_catalog.js`, `app/src/services/mediaAssetService.ts`.



---

## Lesson 28 — Real-Time Feed Polling without Stutter, Axios 304 Traps & Deferred Playback Buffering — 2026-11-06
- **Pattern**: Background real-time synchronization between manager mutations and consumer mobile feeds, Axios response interceptor unwrapping traps with HTTP 304, and preventing media playback disruption during state revalidation.
- **Wrong assumption made**: Assuming that relying on HTTP 304 (Not Modified) is safe with standard Axios response interceptors (`response.data || response`), and assuming background polling intervals can simply update component state immediately upon fetch completion.
- **What actually mattered**:
  1. **Axios 304 Response Unwrapping Trap**: When Axios response interceptors unwrap `response.data`, a 304 Not Modified response carries an empty or undefined `response.data`. In consumer components that unwrap payloads with `extractPostsList()`, an empty response is mistakenly treated as an empty catalog, erasing cached data. Client-side deep structural equality checks (`areReelListsEqual`) on a standard 200 JSON payload provide 100% resilient zero-re-render optimization without relying on fragile HTTP status codes.
  2. **Deferred Playback Buffering**: When a consumer is immersed in a full-screen vertical swipeable video player (`isModalOpen === true`), replacing the underlying data array mid-view can shift indices, re-mount WebViews, or abruptly terminate the active video if deleted by a manager. Buffering updates in a ref (`pendingPostsRef`) and flushing upon modal close guarantees zero video playback disruption.
  3. **Decoupled Silent Revalidation**: Background polls must never set `loading = true` or trigger parent container re-memoization. Initial cold load should use `loading = true`, while recurring focus and timer polls run silently in the background.
- **Applies to**: `app/src/components/DineInVideoFeed.tsx`, `app/src/screens/HomeScreen.tsx`, `admin-app/src/services/api.ts`, `backend/restaurants/views.py`.


---

## Lesson 29 — Multi-Tier Axios Response Interceptors, Multi-Tenant Catalog Scoping & Mode-Aware Order Lifecycles — 2026-11-07
- **Pattern**: Cross-application API integration between mobile React Native apps and Django REST Framework backends with varying response envelopes, multi-tenant permission tiers, and polymorphic fulfillment models (Delivery vs Pickup).
- **Wrong assumption made**: Assuming that because an Axios response interceptor unwraps `response.data`, every downstream caller will receive a flat object. In reality, Django REST Framework views frequently return standardized payload envelopes like `{"success": true, "message": "...", "data": {...}}`.
- **What actually mattered**:
  1. **Defensive Double-Unwrapping**: In client components, writing `const payload = res?.data?.data || res?.data || res;` guarantees resilience regardless of whether an interceptor unwrapped the outer Axios response or whether DRF nested the payload under a `"data"` key.
  2. **Endpoint Permission Scoping**: Mobile consumer applications must never query administrative list endpoints (e.g. `/api/orders/`) even if filtered by query parameters; always provide and use dedicated authenticated user endpoints (e.g. `/api/orders/my-orders/`) to prevent 403 Forbidden errors and accidental cross-user data leakage.
  3. **Multi-Tenant Branch vs Brand Catalog Rights**: Branch managers must have scoped permissions to toggle stock availability and edit pricing/descriptions for items belonging to their branch's parent restaurant. Restricting catalog management solely to global superusers causes operational paralysis for franchise/branch managers.
  4. **Polymorphic Order Fulfillment Lifecycle**: Pickup orders require a completely distinct UI lifecycle from Delivery orders: delivery fees must be strictly waived ($0.00), addresses must resolve to the store counter, order tracking steps must replace rider dispatch with kitchen readiness ("Ready for Pickup"), and 1-tap reordering must validate live branch stock availability rather than blindly creating new orders.
- **Applies to**: `app/src/screens/CheckoutScreen.tsx`, `app/src/screens/OrdersScreen.tsx`, `app/src/screens/TrackingScreen.tsx`, `admin-app/src/screens/placeholders/MenuManagementScreen.tsx`, `backend/restaurants/views.py`, `backend/orders/views.py`.


---

## Lesson 30 — Expo SDK 57 Config Schema Deprecations, `blockedPermissions` & EAS Slug/ProjectId Coupling — 2026-11-13
- **Pattern**: Preparing React Native / Expo SDK 57 apps for Google Play Store `.aab` releases and `expo-updates` OTA channels.
- **Wrong assumption made**: Assuming `"android.permissions"` in `app.json` is an exact allowlist for `AndroidManifest.xml`, and assuming changing `expo.slug` in `app.json` leaves an existing `extra.eas.projectId` functional.
- **What actually mattered**:
  1. **Auto-Merged Permissions Must Be Explicitly Blocked**: Even if omitted from `android.permissions`, Expo's CNG prebuild template injects `SYSTEM_ALERT_WINDOW`, and `expo-image-picker` injects `RECORD_AUDIO`. Both must be stripped explicitly via `android.blockedPermissions` (`["android.permission.SYSTEM_ALERT_WINDOW", "android.permission.RECORD_AUDIO"]`) and plugin flags (`microphonePermission: false`, `cameraPermission: false`) so `tools:node="remove"` prevents Play Console policy rejections.
  2. **SDK 57 Schema Removal of `splash` and `androidStatusBar`**: In Expo SDK 57, `npx expo-doctor` fails schema validation for root `splash`, `android.androidStatusBar`, and `android.androidNavigationBar`. Native splash config belongs in the `expo-splash-screen` plugin, while status/nav bar styling belongs in JS/plugins (`expo-status-bar` / `expo-navigation-bar`).
  3. **Installing `expo-updates` Alters `expo-constants` Types**: Adding `expo-updates` narrows `Constants.manifest` to `EmbeddedManifest | null` in TypeScript, exposing latent type errors (`Property 'debuggerHost' does not exist`). Always run `tsc --noEmit` after `npx expo install expo-updates`.
  4. **EAS `projectId` Is Locked to `owner` + `slug`**: Updating `app.json` `slug` (e.g., from `"yooo"` to `"getfood"`) requires removing the stale `projectId`/`owner` and running `eas init` + `eas update:configure` cleanly under the target Expo account.
- **Applies to**: `app/app.json`, `app/eas.json`, `admin-app/app.json`, `admin-app/eas.json`, `admin-app/src/services/api.ts`, `DEPLOYMENT_GUIDE.md`.


---

## Lesson 31 — Polymorphic Order Lifecycle Parity Across Manager, Customer, Backend Push & Web Admin — 2026-11-21
- **Pattern**: Implementing order-mode-aware state transitions (`DELIVERY` vs `PICKUP`/`TAKEAWAY` vs `DINE_IN`) across multiple frontend surfaces without breaking backwards compatibility or analytics invariants.
- **Wrong assumption made**: Assuming Stage 3 (`out_for_delivery`) only implies Delivery rider dispatch on the manager side while only patching the customer tracker UI, or dropping `order_type` in admin API DTO mappers (`mapApiOrder`).
- **What actually mattered**:
  1. **Zero-Migration Stage-3 Reuse with Contextual Semantics**: Keeping Stage 3 (`out_for_delivery`) and terminal (`delivered`) enum keys intact while adding `status_label` (`Order.get_contextual_status_display()`) preserves all analytics, revenue aggregations, loyalty point rules, COD cash register logic, and installed customer APKs with zero DB migrations.
  2. **Symmetric Stage Awareness in Manager & Customer Apps**: When the Customer tracker shows 4 distinct steps (`Received` -> `Preparing` -> `Ready for Pickup` -> `Picked Up`), the Manager App must transition non-delivery pickups cleanly to Stage 3 first, retain them in `Active`, suppress rider-missing warnings, and offer contextual actions (`Mark Ready for Pickup` -> `Mark Picked Up`).
  3. **Mode-Aware Cancellation & DTO Mapping Guards**: Delivery orders already out with a rider should remain cancellation-locked, whereas Ready Pickup orders require cancellation support (e.g., customer no-show) with a required reason; meanwhile admin DTO mappers (`AdminContext.mapApiOrder`) must explicitly forward `order_type`, `table_number`, and `display_order_id` or web views regress to Delivery defaults.
- **Applies to**: `backend/orders/models.py`, `backend/orders/serializers.py`, `backend/orders/views.py`, `backend/config/notification_views.py`, `admin-app/src/screens/placeholders/OrderManagementScreen.tsx`, `admin-app/src/components/ui/StatusBadge.tsx`, `app/src/screens/TrackingScreen.tsx`, `app/src/services/inAppNotificationService.ts`, `admin/src/AdminContext.tsx`, `admin/src/views/OrderManagement.tsx`.


---

## Lesson 32 — URL Shadowing, Default Pagination Limits, Partial PATCH Hygiene & Expo SDK Patch Stability — 2026-11-23
- **Pattern**: Avoiding DRF router shadowing, client-side list truncation from global `PAGE_SIZE`, partial-`PATCH` default injection, Android Fabric clipping/contrast regressions, and Expo SDK patch lock discipline.
- **Wrong assumption made**:
  1. Assuming DRF `DefaultRouter` routes registered in `restaurants/urls.py` cannot be silently shadowed by earlier `users/urls.py` paths (`admin/branches/` -> HTTP 405 on `POST`), or that leaving `PAGE_SIZE = 20` inherited by management ViewSets (`AdminBranchRiderViewSet`, `AdminBranchViewSet`) won't truncate lists in unpaginated admin UIs.
  2. Assuming a shared payload formatter (`formatCouponPayload` / `formatFlashDealPayload`) used for `POST` creation is safe to reuse on partial `PATCH` calls (`{ is_active }`) without an `isPartial` flag.
  3. Assuming `str.isdigit()` only matches ASCII digits `'0'-'9'` (`'²'.isdigit()` returns `True` in Python and crashes `int('²')` with `ValueError` HTTP 500) or that `AnonRateThrottle` subclasses without distinct `scope` attributes have isolated buckets.
  4. Assuming `removeClippedSubviews={Platform.OS === 'android'}` improves grouped card lists, that external stock poster URLs reliably render inside `<Image>`, or that active light-theme tab icons don't collide with tinted pill backgrounds.
- **What actually mattered**:
  1. **Unambiguous URL Ownership & `pagination_class = None` for Admin Pickers**: Audit `config/urls.py` include order and never leave legacy single-method views at identical URL prefixes (`admin/branches/`). Management pickers (`AdminBranchRiderViewSet`, `AdminBranchViewSet`) should declare `pagination_class = None` while client fetchers defensively unwrap `Array.isArray(data) ? data : data?.results || []`.
  2. **Strict `isPartial` Payload Guards & ASCII Input Checks**: Gate creation defaults (`valid_from`, `deal_type`, `discount_value`) behind `!isPartial`, preserve `editingItem.is_active` on edit saves, check `s.isascii() and s.isdigit()` before `int(s)` on query/body IDs, and reject `bool`/`float`/negative inputs explicitly (`isinstance(v, bool)` is a subtype of `int` in Python!).
  3. **Real Analytics Over Hardcoded Fallback Strings**: Stamp explicit lifecycle timestamps (`Order.dispatched_at`, `Order.delivered_at`) in `Order.save()` (extending `update_fields` when partial saves occur) rather than relying on mutable `updated_at`, and display honest empty states (`--` / `No reviews yet` / `No data yet`) when `count === 0`.
  4. **Android Fabric UI Contrast, Poster Extraction & Expo OTA Discipline**: Set `removeClippedSubviews={false}` on grouped section lists, derive deterministic Cloudinary frame-0 JPEGs (`/video/upload/so_0,f_jpg,q_auto,w_600/...jpg`) with dish/logo fallbacks, compute dynamic header/tab badges (`SUPER_MORE_ITEMS.length`), use explicit high-contrast pill colors (`#FFFFFF` on `#EA580C`), and exclude intentional SDK patch pins via `expo.install.exclude` in `package.json` when native binary compatibility must remain intact for `eas update` OTA pushes.
- **Applies to**: `backend/users/urls.py`, `backend/users/admin_views.py`, `backend/restaurants/views.py`, `backend/restaurants/media_service.py`, `backend/orders/models.py`, `backend/orders/views.py`, `backend/config/analytics_views.py`, `backend/config/notification_views.py`, `backend/config/throttles.py`, `admin-app/src/navigation/AppNavigator.tsx`, `admin-app/src/services/api.ts`, `admin-app/src/screens/placeholders/*`.
