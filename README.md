# Mobile Shopping App (Expo + Supabase)

A full-stack React Native (Expo SDK 52+) mobile e-commerce application built with `expo-router`, TypeScript, and Supabase for a university Mobile Development course project.

## Tech Stack

- **Frontend:** React Native, Expo SDK 52+, `expo-router`, TypeScript, `react-hook-form`
- **Backend:** Supabase (Authentication, PostgreSQL + RLS + RPC, Realtime, Storage, Edge Functions)
- **Device & Native APIs:** `expo-camera`, `expo-location`, `react-native-maps`, `expo-image-picker`, `expo-notifications`, `@react-native-community/netinfo`, `@react-native-async-storage/async-storage`

## Implemented Features (20/20)

1. **Email & Password Authentication:** Login, registration, session persistence, and logout via Supabase Auth.
2. **Protected Route Navigation:** Automatic auth-state redirects between `(auth)` and `(tabs)` stacks.
3. **User Profile Management:** View and update full name, phone number, and default delivery address.
4. **Product Catalog Grid:** 2-column responsive product grid with stock badges and fallback images.
5. **Category Filtering:** Horizontal category filter chips fetched dynamically from PostgreSQL.
6. **Debounced Search & Sorting:** 400ms debounced keyword search plus sorting by newest, price low-to-high, and price high-to-low.
7. **Pagination & Pull-to-Refresh:** 10-item infinite scroll pagination and pull-to-refresh gesture support.
8. **Product Details Gallery:** Swipeable horizontal image gallery with pagination indicators and live stock status.
9. **Persistent Shopping Cart:** Add/remove items, adjust quantities, live tab badge count, and subtotal calculation.
10. **Atomic Order Placement:** Server-side `place_order` PostgreSQL RPC that validates stock, creates orders/items, decrements inventory, and clears the cart atomically.
11. **Checkout & Payment Validation:** Pre-filled delivery address with Cash on Delivery and validated Card simulation (16-digit number, future `MM/YY`, 3-digit CVV; card details are never stored).
12. **Order History:** Chronological list of past orders with itemized breakdowns and color-coded status badges (`Pending`, `Shipped`, `Delivered`).
13. **Real-Time Order Status Updates:** Live `postgres_changes` subscription updating order status badges immediately without refreshing.
14. **Wishlist / Favorites:** Optimistic heart toggles across catalog, product details, and dedicated Wishlist tab with rollback on error.
15. **Ratings & Customer Reviews:** 1–5 star review submission/editing and aggregated average rating summary per product.
16. **Profile Avatar Upload:** Camera and photo library integration uploading square-cropped avatars to Supabase Storage (`avatars` bucket).
17. **Push Notifications on Shipment:** Expo push token registration and `order-shipped` Edge Function triggered via Database Webhook when an order becomes `shipped`.
18. **Barcode & QR Product Scanner:** Live camera scanner (`qr` and `ean13`) with duplicate-scan lock that looks up matching products by barcode.
19. **Store Locator & Distance Sorting:** Interactive map markers (`react-native-maps`) and branch list sorted nearest-first via the Haversine formula.
20. **Dark Mode & Offline Handling:** Persistent Light/Dark theme toggle (`AsyncStorage`) plus a global offline banner (`NetInfo`) that disables checkout while disconnected.

## Prerequisites

- Node.js 18+
- Expo Go app on your iOS/Android device (or an Android Emulator / iOS Simulator)
- A [Supabase](https://supabase.com) project

## 1. Install Dependencies

```bash
npm install
npx expo install @supabase/supabase-js @react-native-async-storage/async-storage react-native-url-polyfill expo-image-picker expo-camera expo-location react-native-maps expo-notifications @react-native-community/netinfo @expo/vector-icons react-hook-form
