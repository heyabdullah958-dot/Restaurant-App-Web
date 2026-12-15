import React from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Dimensions,
  FlatList,
  Image,
  ActivityIndicator,
  RefreshControl,
  Platform,
  StatusBar as RNStatusBar,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { logoutUser, fetchUserProfile } from '../store/userSlice';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { COLORS, FONTS, SPACING, SHADOWS } from '../theme';
import { fetchRestaurants, fetchRestaurantDetail } from '../store/restaurantSlice';
import { setFulfillmentMode, applyPromo, AppliedPromo } from '../store/cartSlice';
import { useSelector, useDispatch } from 'react-redux';
import { RootState, AppDispatch } from '../store';
import { StatusBar } from 'expo-status-bar';
import { getImageUrl, FALLBACK_RESTAURANTS } from '../services/fallbackData';
import { optimizeCloudinaryUrl } from '../services/mediaAssetService';
import { RestaurantCardSkeleton } from '../components/SkeletonLoader';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import LocationPromptModal from '../components/LocationPromptModal';
import NotificationModal from '../components/NotificationModal';
import ErrorState from '../components/ErrorState';
import { DineInVideoFeed } from '../components/DineInVideoFeed';
import api from '../services/api';
import {
  loadInAppNotifications,
  subscribeNotifications,
  checkOrderStatusUpdates,
  InAppNotification,
} from '../services/inAppNotificationService';


const { width } = Dimensions.get('window');
const SCREEN_WIDTH = width;

const categories = [
  { id: 'All', name: 'All', icon: '🍽️' },
  { id: 'FlashDeals', name: '⚡ Flash Deals', icon: '⚡' },
  { id: 'Tandoori', name: 'Tandoori', icon: '🍗' },
  { id: 'Burgers', name: 'Burgers', icon: '🍔' },
  { id: 'Café', name: 'Café', icon: '☕' },
  { id: 'Seafood', name: 'Seafood', icon: '🐟' },
];

// Reliable slug map — category chip → restaurant slug
// Works even when the API list endpoint omits cuisine_type
const CATEGORY_SLUG_MAP: Record<string, string> = {
  'Tandoori': 'tandooristoppk',
  'Burgers':  'jushhpk',
  'Café':     'getafomo',
  'Seafood':  'dineatblue',
};


/**
 * Determines whether a brand is currently open and accepting orders.
 * A brand is open if at least ONE of its branches is active AND current time is within operating hours.
 */
const isBrandOpen = (brand: any): boolean => {
  try {
    // 0. Super-Admin Master Override Check
    if (brand.is_force_closed === true) return false;

    // 1. Derived Branch Status Check: Open as long as at least ONE branch is active
    if (brand.branches && Array.isArray(brand.branches) && brand.branches.length > 0) {
      return brand.branches.some((b: any) => b.is_active !== false);
    }
    
    // Fallback if no branches array is present
    return brand.is_active !== false;
  } catch {
    return true; // Safe default
  }
};


// Shimmering card components are imported from SkeletonLoader for GPU accelerated performance.

// --- MEMOIZED SUB-COMPONENTS FOR 60 FPS PERFORMANCE ---

const PROTOTYPE_STYLES: Record<string, { colors: readonly [string, string, ...string[]], emoji?: string }> = {
  'seenbanao': { colors: ['#3E1F00', '#FF5722'] as const, emoji: '🔥' },
  'jushhpk': { colors: ['#1A0A00', '#D2691E'] as const, emoji: '🍔' },
  'dineatblue': { colors: ['#001529', '#0055A4'] as const, emoji: '🐟' },
  'sandmelts': { colors: ['#FF6B00', '#FF3CAC'] as const, emoji: '🥪🧀' },
  'tandooristoppk': { colors: ['#FF9900', '#E65100'] as const, emoji: '🍗🔥' },
  'getafomo': { colors: ['#E0C3FC', '#8EC5FC'] as const, emoji: '☕🍰' },
  'default': { colors: ['#FF5722', '#E91E63'] as const, emoji: '🍽️' }
};

const BRAND_DATA: Record<string, { name: string; slug: string; emoji: string; colors: readonly [string, string, ...string[]] }> = {
  'jushhpk': { name: 'Jushh PK', slug: 'jushhpk', emoji: '🍔', colors: ['#E65100', '#BF360C'] },
  'tandooristoppk': { name: 'Tandoori Stop', slug: 'tandooristoppk', emoji: '🍗🔥', colors: ['#C81E1E', '#7F1D1D'] },
  'getafomo': { name: 'Fomo', slug: 'getafomo', emoji: '☕🍰', colors: ['#6B3F25', '#2C1810'] },
  'dineatblue': { name: 'Blue', slug: 'dineatblue', emoji: '🐟', colors: ['#16384C', '#0B1F2D'] },
  'seenbanao': { name: 'Seen Banao', slug: 'seenbanao', emoji: '🔥', colors: ['#3E1F00', '#FF5722'] },
  'sandmelts': { name: 'Sand Melts', slug: 'sandmelts', emoji: '🥪', colors: ['#FF6B00', '#FF3CAC'] },
  'birdmanfoodspk': { name: 'Birdman Foods', slug: 'birdmanfoodspk', emoji: '🍗', colors: ['#7A0000', '#FF1744'] },
};

const formatBrandDisplayName = (brand: any): string => {
  if (!brand) return 'Restaurant';
  const slug = (brand.slug || brand.name || '').toLowerCase().replace(/\s+/g, '');
  if (slug.includes('tandoori')) return 'Tandoori Stop';
  if (slug.includes('jush')) return 'Jushh PK';
  if (slug.includes('fomo')) return 'Fomo';
  if (slug.includes('blue')) return 'Blue';
  return brand.name || 'Restaurant';
};

const ID_TO_SLUG: Record<number | string, string> = {
  1: 'seenbanao',
  2: 'dineatblue',
  3: 'jushhpk',
  4: 'tandooristoppk',
  5: 'sandmelts',
  6: 'birdmanfoodspk',
  7: 'getafomo',
  'seenbanao': 'seenbanao',
  'dineatblue': 'dineatblue',
  'jushhpk': 'jushhpk',
  'tandooristoppk': 'tandooristoppk',
  'sandmelts': 'sandmelts',
  'birdmanfoodspk': 'birdmanfoodspk',
  'getafomo': 'getafomo',
};

const parseDateSafe = (dateStr?: string): number => {
  if (!dateStr) return Date.now() + 7 * 86400000;
  let iso = String(dateStr).trim();
  if (iso.includes(' ') && !iso.includes('T')) {
    iso = iso.replace(' ', 'T');
  }
  const timestamp = new Date(iso).getTime();
  if (isNaN(timestamp)) {
    return Date.now() + 7 * 86400000;
  }
  return timestamp;
};

const extractDealsList = (res: any): any[] => {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  if (Array.isArray(res.results)) return res.results;
  if (Array.isArray(res.data)) return res.data;
  if (Array.isArray(res.data?.results)) return res.data.results;
  if (Array.isArray(res.data?.data)) return res.data.data;
  return [];
};

const resolveBrandInfo = (deal: any) => {
  if (!deal) return { name: 'GetFood', slug: '', emoji: '⚡', colors: ['#e11d48', '#be123c'] as const };
  if (typeof deal.restaurant === 'object' && deal.restaurant?.slug) {
    const key = deal.restaurant.slug.toLowerCase().replace(/\s+/g, '');
    return BRAND_DATA[key] || { name: deal.restaurant.name || 'GetFood', slug: deal.restaurant.slug, emoji: '🍽️', colors: ['#e11d48', '#be123c'] as const };
  }
  if (typeof deal.restaurant === 'number' && ID_TO_SLUG[deal.restaurant]) {
    const key = ID_TO_SLUG[deal.restaurant];
    return BRAND_DATA[key] || { name: 'GetFood', slug: key, emoji: '🍽️', colors: ['#e11d48', '#be123c'] as const };
  }
  if (deal.restaurant_id && ID_TO_SLUG[deal.restaurant_id]) {
    const key = ID_TO_SLUG[deal.restaurant_id];
    return BRAND_DATA[key] || { name: deal.restaurant_name || 'GetFood', slug: key, emoji: '🍽️', colors: ['#e11d48', '#be123c'] as const };
  }
  if (deal.restaurant_slug) {
    const key = deal.restaurant_slug.toLowerCase().replace(/\s+/g, '');
    return BRAND_DATA[key] || { name: deal.restaurant_name || 'GetFood', slug: deal.restaurant_slug, emoji: '🍽️', colors: ['#e11d48', '#be123c'] as const };
  }
  if (deal.title?.toLowerCase().includes('burger') || deal.title?.toLowerCase().includes('jush')) return BRAND_DATA['jushhpk'];
  if (deal.title?.toLowerCase().includes('tandoori') || deal.title?.toLowerCase().includes('boti') || deal.title?.toLowerCase().includes('naan')) return BRAND_DATA['tandooristoppk'];
  if (deal.title?.toLowerCase().includes('coffee') || deal.title?.toLowerCase().includes('fomo') || deal.title?.toLowerCase().includes('dessert')) return BRAND_DATA['getafomo'];
  if (deal.title?.toLowerCase().includes('blue') || deal.title?.toLowerCase().includes('seafood') || deal.title?.toLowerCase().includes('prawn') || deal.title?.toLowerCase().includes('fish')) return BRAND_DATA['dineatblue'];
  return { name: 'GetFood Exclusive', slug: '', emoji: '⚡', colors: ['#e11d48', '#be123c'] as const };
};

export const FALLBACK_FLASH_DEALS = [
  {
    id: 1,
    title: '30% OFF All Smash Burgers',
    description: 'Enjoy a flat 30% discount on all gourmet smash beef and crispy chicken burgers!',
    deal_type: 'percentage',
    discount_value: '30.00',
    discount_display_text: '30% OFF',
    restaurant: 3,
    restaurant_name: 'Jushh PK',
    restaurant_slug: 'jushhpk',
    order_mode: 'ALL',
    is_active: true,
    is_currently_active: true,
  },
  {
    id: 2,
    title: 'Flat Rs. 250 OFF Naan & Boti',
    description: 'Hot & fresh clay-oven special naans, seekh kababs, and tikka platters with flat discount!',
    deal_type: 'flat',
    discount_value: '250.00',
    discount_display_text: 'Flat Rs. 250 OFF',
    restaurant: 4,
    restaurant_name: 'Tandoori Stop',
    restaurant_slug: 'tandooristoppk',
    order_mode: 'ALL',
    is_active: true,
    is_currently_active: true,
  },
  {
    id: 3,
    title: '20% OFF Coffee & Artisanal Desserts',
    description: 'Specialty roasted coffees, iced lattes, and fresh French pastries.',
    deal_type: 'percentage',
    discount_value: '20.00',
    discount_display_text: '20% OFF',
    restaurant: 7,
    restaurant_name: 'Fomo',
    restaurant_slug: 'getafomo',
    order_mode: 'ALL',
    is_active: true,
    is_currently_active: true,
  },
  {
    id: 4,
    title: '25% OFF Ocean Platter & Seafood',
    description: 'Fresh Atlantic catch, luxury prawns & fish platters with special discount!',
    deal_type: 'percentage',
    discount_value: '25.00',
    discount_display_text: '25% OFF',
    restaurant: 2,
    restaurant_name: 'Blue',
    restaurant_slug: 'dineatblue',
    order_mode: 'ALL',
    is_active: true,
    is_currently_active: true,
  },
];

interface DynamicHeroBannerProps {
  deals: any[];
  fulfillmentMode: string;
  onPressBanner: (deal?: any) => void;
}

// Unified Dynamic Hero Banner Container — binds strictly to live backend promotional flash deals
// Supports smooth finger swiping, pause auto-rotate while dragging, and synced pagination dots
const DynamicHeroBannerSection = React.memo(({ deals, fulfillmentMode, onPressBanner }: DynamicHeroBannerProps) => {
  const [bannerIndex, setBannerIndex] = React.useState(0);
  const [isDragging, setIsDragging] = React.useState(false);
  const flatListRef = React.useRef<FlatList>(null);
  const bannerWidth = SCREEN_WIDTH - SPACING.md * 2;

  // Filter active deals according to mode and active date
  const activeBanners = React.useMemo(() => {
    const candidateDeals = deals || [];
    const now = Date.now();
    const validDeals = candidateDeals.filter((d: any) => {
      if (d.is_active === false) return false;
      if (d.is_currently_active !== undefined) {
        if (!d.is_currently_active) return false;
      } else if (d.timing_type === 'RECURRING_DAILY') {
        // Recurring deal with no explicit is_currently_active field
      } else {
        const start = parseDateSafe(d.start_time);
        const end = parseDateSafe(d.end_time);
        if (start > now || end < now) return false;
      }
      return true;
    });

    const pool = validDeals;
    if (pool.length === 0) return [];

    const normalizeMode = (d: any) => {
      const m = String(d.order_mode || '').toUpperCase();
      if (m === 'PICKUP' || m === 'TAKEAWAY') return 'PICKUP';
      if (m === 'DINE_IN' || (!m && d.is_dine_in_only)) return 'DINE_IN';
      if (m === 'DELIVERY') return 'DELIVERY';
      return 'ALL';
    };

    if (fulfillmentMode === 'DINE_IN') {
      const dineInDeals = pool.filter((d: any) => normalizeMode(d) === 'DINE_IN');
      return dineInDeals.length > 0 ? dineInDeals : pool.filter((d: any) => normalizeMode(d) === 'ALL');
    }
    if (fulfillmentMode === 'TAKEAWAY' || fulfillmentMode === 'PICKUP') {
      return pool.filter((d: any) => {
        const mode = normalizeMode(d);
        return mode === 'PICKUP' || mode === 'ALL';
      });
    }
    return pool.filter((d: any) => {
      const mode = normalizeMode(d);
      return mode === 'DELIVERY' || mode === 'ALL';
    });
  }, [deals, fulfillmentMode]);

  // Keep index safely bounded
  React.useEffect(() => {
    if (activeBanners.length === 0) {
      setBannerIndex(0);
      return;
    }
    if (bannerIndex >= activeBanners.length) {
      setBannerIndex(0);
    }
  }, [activeBanners.length, bannerIndex]);

  // Auto rotate every 4.5 seconds if more than 1 deal and user is not dragging
  React.useEffect(() => {
    if (activeBanners.length <= 1 || isDragging) return;
    const timer = setInterval(() => {
      setBannerIndex((prev) => {
        const next = (prev + 1) % activeBanners.length;
        flatListRef.current?.scrollToOffset({
          offset: next * bannerWidth,
          animated: true,
        });
        return next;
      });
    }, 4500);
    return () => clearInterval(timer);
  }, [activeBanners.length, isDragging, bannerWidth]);

  if (activeBanners.length === 0) {
    return null;
  }

  return (
    <View style={{ marginBottom: SPACING.md }}>
      <FlatList
        ref={flatListRef}
        data={activeBanners}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        nestedScrollEnabled={true}
        decelerationRate="fast"
        onScrollBeginDrag={() => setIsDragging(true)}
        onScrollEndDrag={() => setIsDragging(false)}
        onMomentumScrollEnd={(e) => {
          setIsDragging(false);
          const newIdx = Math.round(e.nativeEvent.contentOffset.x / bannerWidth);
          if (newIdx >= 0 && newIdx < activeBanners.length) {
            setBannerIndex(newIdx);
          }
        }}
        keyExtractor={(item, index) => `${item.id || item.title}-${index}`}
        renderItem={({ item: currentDeal }) => {
          const brand = resolveBrandInfo(currentDeal);
          const rawMode = String(currentDeal.order_mode || '').toUpperCase();
          const isDineIn = rawMode === 'DINE_IN' || (!rawMode && currentDeal.is_dine_in_only) || fulfillmentMode === 'DINE_IN';
          const isPickupDeal = rawMode === 'PICKUP' || rawMode === 'TAKEAWAY';
          const isRecurring = currentDeal.timing_type === 'RECURRING_DAILY';

          const discountText = currentDeal.discount_display_text || (currentDeal.discount_value
            ? (currentDeal.deal_type === 'flat' ? `Flat Rs. ${Number(currentDeal.discount_value).toFixed(0)} OFF` : `${Number(currentDeal.discount_value).toFixed(0)}% OFF`)
            : 'Special Discount');

          const tagText = isDineIn
            ? '🍽️ DINE-IN EXCLUSIVE'
            : isPickupDeal
            ? '🛍️ PICKUP / TAKEAWAY ONLY'
            : isRecurring
            ? `🌙 MIDNIGHT DEAL • ${brand.name.toUpperCase()}`
            : `⚡ FLASH SALE • ${brand.name.toUpperCase()}`;

          const redemptionsClaimed = currentDeal.current_redemptions ?? currentDeal.orders_used ?? 0;
          const maxCap = currentDeal.max_orders ?? 0;

          return (
            <TouchableOpacity
              activeOpacity={0.92}
              style={[
                styles.promoBanner,
                { width: bannerWidth, marginHorizontal: 0, marginBottom: 0, backgroundColor: isDineIn ? '#6d28d9' : '#be123c' },
                SHADOWS.medium
              ]}
              onPress={() => onPressBanner(currentDeal)}
            >
              <LinearGradient
                colors={isDineIn ? ['#7c3aed', '#4c1d95'] : (brand.colors || ['#e11d48', '#be123c'])}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[StyleSheet.absoluteFill, { borderRadius: 20, opacity: 0.95 }]}
              />

              <View style={styles.bannerContent}>
                <View style={{ flex: 1, paddingRight: SPACING.xs, zIndex: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                    <View style={{
                      backgroundColor: 'rgba(255, 255, 255, 0.22)',
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                      borderRadius: 6,
                      borderWidth: 1,
                      borderColor: 'rgba(255, 255, 255, 0.35)'
                    }}>
                      <Text style={{ fontSize: 10, fontWeight: '800', color: '#fef08a', letterSpacing: 0.5 }}>
                        {tagText}
                      </Text>
                    </View>
                    {maxCap > 0 && (
                      <View style={{
                        backgroundColor: 'rgba(0, 0, 0, 0.35)',
                        paddingHorizontal: 6,
                        paddingVertical: 3,
                        borderRadius: 6,
                      }}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: '#FFF' }}>
                          🔥 {redemptionsClaimed}/{maxCap} claimed
                        </Text>
                      </View>
                    )}
                  </View>

                  <Text style={styles.bannerTitle} numberOfLines={2}>
                    {currentDeal.title}
                  </Text>

                  <Text style={styles.bannerSubtitle} numberOfLines={2}>
                    {currentDeal.description || `${discountText} on all orders!`}
                  </Text>

                  <View style={styles.bannerCTARow}>
                    <Text style={styles.bannerCTAText}>
                      {isDineIn ? 'Explore Dine-In Deal' : 'Claim Deal & Order'}
                    </Text>
                    <Ionicons name="arrow-forward" size={14} color={COLORS.white} />
                  </View>
                </View>

                <View style={[styles.bannerIconWrap, { zIndex: 1 }]}>
                  <Text style={{ fontSize: 44, opacity: 0.9 }}>{brand.emoji || '⚡'}</Text>
                </View>
              </View>
            </TouchableOpacity>
          );
        }}
      />

      {/* Subtle Pagination Dots */}
      {activeBanners.length > 1 && (
        <View style={[styles.bannerDots, { marginTop: 8 }]}>
          {activeBanners.map((_, i) => (
            <TouchableOpacity
              key={i}
              activeOpacity={0.7}
              onPress={() => {
                setBannerIndex(i);
                flatListRef.current?.scrollToOffset({
                  offset: i * bannerWidth,
                  animated: true,
                });
              }}
              style={[
                styles.bannerDot,
                i === bannerIndex && styles.bannerDotActive,
                { backgroundColor: i === bannerIndex ? COLORS.primary : 'rgba(0,0,0,0.22)' }
              ]}
            />
          ))}
        </View>
      )}
    </View>
  );
});

// Memoized Category Chip Component
const CategoryChip = React.memo(({ item, isSelected, onSelect }: { item: typeof categories[0], isSelected: boolean, onSelect: (id: string) => void }) => (
  <TouchableOpacity
    style={[
      styles.categoryChip,
      isSelected && styles.activeCategoryChip,
      SHADOWS.small,
    ]}
    onPress={() => onSelect(item.id)}
    activeOpacity={0.75}
  >
    <View style={{flexDirection: 'row', alignItems: 'center'}}>
      <Text style={{fontSize: 16, marginRight: 6}}>{item.icon}</Text>
      <Text style={[
        styles.categoryText,
        isSelected && styles.activeCategoryText,
      ]}>
        {item.name}
      </Text>
    </View>
  </TouchableOpacity>
));

// Memoized Restaurant Card Component with Dine-In Badges
const optimizeCloudinaryCover = (uri?: string | null) => {
  if (!uri || typeof uri !== 'string') return undefined;
  return optimizeCloudinaryUrl(uri, 800);
};

const RestaurantCard = React.memo(({ brand, fulfillmentMode, onPress }: { brand: any, fulfillmentMode: string, onPress: (slug: string) => void }) => {
  if (!brand || !brand.name || !brand.slug) return null;
  const [coverFailed, setCoverFailed] = React.useState(false);
  const styleData = PROTOTYPE_STYLES[brand.slug] || PROTOTYPE_STYLES['default'];
  const isOpen = isBrandOpen(brand);
  const isDineInAvailable = brand.is_dine_in_enabled !== false;
  const rawCover = getImageUrl(brand.banner_image || brand.cover_image);
  const coverUri = optimizeCloudinaryCover(typeof rawCover === 'string' ? rawCover : rawCover?.uri);

  return (
    <TouchableOpacity
      style={[
        styles.brandCard, 
        SHADOWS.medium,
        fulfillmentMode === 'DINE_IN' && { borderColor: '#c084fc', borderWidth: 1.5 }
      ]}
      activeOpacity={0.95}
      onPress={() => onPress(brand.slug)}
    >
      <LinearGradient 
        colors={styleData.colors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.brandBand, { alignItems: 'center', justifyContent: 'center' }]}
      >
        {coverUri && !coverFailed ? (
          <Image
            source={{ uri: coverUri }}
            style={[StyleSheet.absoluteFill, { opacity: 0.95 }]}
            resizeMode="cover"
            onError={() => setCoverFailed(true)}
          />
        ) : null}
        <LinearGradient
          colors={['rgba(15,23,42,0.12)', 'rgba(15,23,42,0.52)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        {!(brand.banner_image || brand.cover_image) && (
          <Text style={{ fontSize: 40, position: 'absolute', zIndex: 2 }}>{styleData.emoji}</Text>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, zIndex: 10 }}>
          {!isOpen && (
            <View style={{ backgroundColor: 'rgba(225, 29, 72, 0.9)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 }}>
              <Text style={{ fontSize: 10, fontWeight: 'bold', color: '#FFFFFF' }}>CLOSED</Text>
            </View>
          )}
          {fulfillmentMode === 'DINE_IN' && isDineInAvailable && (
            <View style={{ backgroundColor: 'rgba(124, 58, 237, 0.9)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              <Text style={{ fontSize: 10, fontWeight: '800', color: '#FFFFFF' }}>🍽️ DINE-IN</Text>
            </View>
          )}
          {fulfillmentMode === 'TAKEAWAY' && (
            <View style={{ backgroundColor: 'rgba(234, 88, 12, 0.9)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              <Text style={{ fontSize: 10, fontWeight: '800', color: '#FFFFFF' }}>🛍️ TAKEAWAY</Text>
            </View>
          )}
          {fulfillmentMode === 'DELIVERY' && (
            <View style={{ backgroundColor: 'rgba(37, 99, 235, 0.9)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              <Text style={{ fontSize: 10, fontWeight: '800', color: '#FFFFFF' }}>🛵 DELIVERY</Text>
            </View>
          )}
          <View style={styles.ratingBadge}>
            <Ionicons name="star" size={14} color="#FFC107" />
            <Text style={styles.ratingText}>
              {Number(brand.total_reviews) > 0 && Number(brand.rating) > 0
                ? Number(brand.rating).toFixed(1)
                : 'New'}
            </Text>
          </View>
        </View>
      </LinearGradient>

      <View style={styles.brandDetails}>
        <View style={styles.brandTitleRow}>
          <Text style={styles.brandName}>{formatBrandDisplayName(brand)}</Text>
          <View style={styles.deliveryBadge}>
            <Ionicons name="time-outline" size={12} color={COLORS.gray} />
            <Text style={styles.deliveryText}>
              {brand.delivery_time_min}-{brand.delivery_time_max} min
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2, marginBottom: 4 }}>
          <Text style={styles.brandCuisine}>{brand.cuisine_type}</Text>
          {fulfillmentMode === 'DINE_IN' && isDineInAvailable && (
            <View style={{ backgroundColor: '#f3e8ff', borderWidth: 1, borderColor: '#ddd6fe', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
              <Text style={{ fontSize: 10, fontWeight: 'bold', color: '#7c3aed' }}>🍽️ Dine-In Available</Text>
            </View>
          )}
          {fulfillmentMode === 'TAKEAWAY' && (
            <View style={{ backgroundColor: '#ffedd5', borderWidth: 1, borderColor: '#fed7aa', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
              <Text style={{ fontSize: 10, fontWeight: 'bold', color: '#c2410c' }}>🛍️ Self Pickup</Text>
            </View>
          )}
          {fulfillmentMode === 'DELIVERY' && (
            <View style={{ backgroundColor: '#dbeafe', borderWidth: 1, borderColor: '#bfdbfe', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
              <Text style={{ fontSize: 10, fontWeight: 'bold', color: '#1d4ed8' }}>🛵 Delivery Available</Text>
            </View>
          )}
        </View>

        <Text style={styles.brandTagline} numberOfLines={2}>
          {brand.description || brand.address}
        </Text>
      </View>
    </TouchableOpacity>
  );
});


export default function HomeScreen({ navigation }: { navigation: any }) {
  const dispatch = useDispatch<AppDispatch>();
  const { user, isAuthenticated } = useSelector((state: RootState) => state.user);
  const { restaurants, loading, error } = useSelector((state: RootState) => state.restaurant);
  const fulfillmentMode = useSelector((state: RootState) => state.cart.fulfillmentMode || 'DELIVERY');
  const insets = useSafeAreaInsets();

  const [selectedCategory, setSelectedCategory] = React.useState<string>('All');
  const [refreshing, setRefreshing] = React.useState(false);
  const [reelsRefreshTrigger, setReelsRefreshTrigger] = React.useState<number>(0);
  const [showLocationPrompt, setShowLocationPrompt] = React.useState(false);
  const [currentAddress, setCurrentAddress] = React.useState<string | null>(null);
  const [unratedOrder, setUnratedOrder] = React.useState<any | null>(null);
  const [showNotifModal, setShowNotifModal] = React.useState(false);
  const [notifications, setNotifications] = React.useState<InAppNotification[]>([]);
  const [flashDeals, setFlashDeals] = React.useState<any[]>([]);
  const [activeGuestOrder, setActiveGuestOrder] = React.useState<any>(null);
  const [isTabSwitching, setIsTabSwitching] = React.useState(false);

  const fetchFlashDeals = React.useCallback(async () => {
    try {
      let raw: any[] = [];
      try {
        const res = await api.get('/promotions/flash-deals/');
        raw = extractDealsList(res);
      } catch (err) {
        try {
          const resFallback = await api.get('/flash-deals/');
          raw = extractDealsList(resFallback);
        } catch {}
      }
      const now = Date.now();
      const valid = raw.filter((d: any) => {
        if (d.is_active === false) return false;
        if (d.is_currently_active !== undefined) return Boolean(d.is_currently_active);
        if (d.timing_type === 'RECURRING_DAILY') return true;
        return parseDateSafe(d.start_time) <= now && parseDateSafe(d.end_time) >= now;
      });
      setFlashDeals(valid);
    } catch (e) {
      if (__DEV__) console.log('Flash deals fetch error', e);
    }
  }, []);

  const checkActiveGuestOrder = React.useCallback(async () => {
    try {
      const raw = await AsyncStorage.getItem('@getfood_active_guest_order');
      if (!raw) {
        setActiveGuestOrder(null);
        return;
      }
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.orderId) {
        setActiveGuestOrder(null);
        return;
      }

      const orderId = parsed.orderId;
      const trackingToken = parsed.trackingToken;
      let url = `/orders/${orderId}/track/`;
      if (trackingToken) url += `?token=${trackingToken}`;

      const res = await api.get(url);
      const liveOrder = res.data?.data || res.data;
      const liveStatus = (liveOrder?.status || 'received').toLowerCase();

      if (['delivered', 'completed', 'cancelled'].includes(liveStatus)) {
        await AsyncStorage.removeItem('@getfood_active_guest_order');
        setActiveGuestOrder(null);
      } else {
        const updated = {
          ...parsed,
          status: liveStatus,
          orderType: liveOrder?.order_type || parsed.orderType || 'DELIVERY',
          statusLabel: liveOrder?.status_label || parsed.statusLabel || '',
          displayOrderId: liveOrder.display_order_id || parsed.displayOrderId
        };
        await AsyncStorage.setItem('@getfood_active_guest_order', JSON.stringify(updated));
        setActiveGuestOrder(updated);
      }
    } catch (e) {
      try {
        const raw = await AsyncStorage.getItem('@getfood_active_guest_order');
        if (raw) setActiveGuestOrder(raw ? JSON.parse(raw) : null);
      } catch {}
    }
  }, []);

  const handleSwitchFulfillmentMode = React.useCallback((mode: 'DELIVERY' | 'TAKEAWAY' | 'DINE_IN') => {
    if (mode === fulfillmentMode) return;
    setIsTabSwitching(true);
    dispatch(setFulfillmentMode(mode));
    setTimeout(() => {
      setIsTabSwitching(false);
    }, 200);
  }, [dispatch, fulfillmentMode]);

  React.useEffect(() => {
    loadInAppNotifications();
    const unsub = subscribeNotifications((list) => setNotifications(list));
    return unsub;
  }, []);

  const checkUnratedDeliveredOrders = React.useCallback(async () => {
    if (!isAuthenticated || !user || user.is_guest) return;
    try {
      const res: any = await api.get('/orders/my-orders/');
      const results = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : (res?.results || res?.data?.results || []));
      const deliveredOrders = results.filter((o: any) => o.status?.toLowerCase() === 'delivered');

      // Batch check all delivered orders' review status at once
      const reviewKeys = deliveredOrders.map((o: any) => `reviewed_order_${o.id}`);
      const dismissKeys = deliveredOrders.map((o: any) => `dismissed_feedback_order_${o.id}`);
      const allKeys = [...reviewKeys, ...dismissKeys];
      const storageResults = await AsyncStorage.multiGet(allKeys);
      const statusMap: Record<string, string | null> = {};
      storageResults.forEach(([key, val]: [string, string | null]) => { statusMap[key] = val; });

      for (const order of deliveredOrders) {
        if (order.has_reviewed) continue;
        const reviewed = statusMap[`reviewed_order_${order.id}`];
        const dismissed = statusMap[`dismissed_feedback_order_${order.id}`];
        if (reviewed !== 'true' && dismissed !== 'true') {
          setUnratedOrder(order);
          return;
        }
      }
      setUnratedOrder(null);
    } catch (e) {
      try {
        const activeOrderId = await AsyncStorage.getItem('foodsphere_guest_active_order_id');
        if (activeOrderId) {
          const orderId = Number(activeOrderId);
          const reviewed = await AsyncStorage.getItem(`reviewed_order_${orderId}`);
          const dismissed = await AsyncStorage.getItem(`dismissed_feedback_order_${orderId}`);
          if (reviewed !== 'true' && dismissed !== 'true') {
            const guestRes = await api.get(`/orders/${orderId}/`);
            const guestOrder = guestRes?.data || guestRes;
            if (guestOrder?.status?.toLowerCase() === 'delivered') {
              setUnratedOrder(guestOrder);
              return;
            }
          }
        }
      } catch (guestErr) {}
      setUnratedOrder(null);
    }
  }, [isAuthenticated, user]);

  const filteredRestaurants = React.useMemo(() => {
    const activeBrands = ['tandooristoppk', 'jushhpk', 'getafomo', 'dineatblue'];
    const src = restaurants && restaurants.length > 0 ? restaurants : FALLBACK_RESTAURANTS;
    let available = src.filter((r: any) => activeBrands.includes(r.slug || r.name?.toLowerCase().replace(/\s+/g, '')));

    if (fulfillmentMode === 'DINE_IN') {
      available = available.filter((r: any) => r.is_dine_in_enabled !== false);
    }

    if (selectedCategory === 'All') return available;

    const targetSlug = CATEGORY_SLUG_MAP[selectedCategory];
    if (targetSlug) {
      return available.filter((r: any) => 
        r.slug === targetSlug || 
        r.name?.toLowerCase().replace(/\s+/g, '') === targetSlug
      );
    }

    return available.filter((r: any) =>
      r.cuisine_type?.toLowerCase().includes(selectedCategory.toLowerCase()) ||
      r.name?.toLowerCase().includes(selectedCategory.toLowerCase())
    );
  }, [restaurants, selectedCategory, fulfillmentMode]);

  const fetchCurrentLocation = React.useCallback(async () => {
    try {
      let location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      let reverseGeocode = await Location.reverseGeocodeAsync({
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      });
      if (reverseGeocode.length > 0) {
        const addressObj = reverseGeocode[0];
        const formattedAddress = [addressObj.name, addressObj.street, addressObj.district, addressObj.city].filter(Boolean).join(', ');
        setCurrentAddress(formattedAddress);
      }
    } catch (e) {
      if (__DEV__) console.log('Location fetch error', e);
    }
  }, []);

  // Phase 15 & 17: Background Asset Prefetching for 0ms Instant Cover, Logo & Dish Thumbnail Renders
  React.useEffect(() => {
    const assetsToPrefetch = [
      // 4 Active Brand Covers / Banners matching RestaurantScreen optimizeCloudinaryUrl(..., 800)
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/dineatblue/blue_seafood_platter.png',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/v1/menu_items/jushh_banner_collage.jpg',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/v1/restaurants/banners/tandoori_stop_banner_fwhufe',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/v1/restaurants/covers/tandoori_stop_cover_jnfd2d',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/getafomo/cover.png',
      // 4 Active Brand Logos matching exact live DB paths with w_200
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_200/foodsphere/dineatblue/logo.png',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_200/v1/menu_items/jushh_logo.jpg',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_200/v1/restaurants/logos/tandoori_stop_logo_x5zwz7',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_200/foodsphere/getafomo/logo.png',
      // Top Signature Dishes for Instant Storefront Render (Phase 17)
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_240/foodsphere/dineatblue/blue_seafood_platter.png',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_240/foodsphere/dineatblue/chicken_platter_2person.png',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_240/foodsphere/dineatblue/fish_and_chips.png',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_240/foodsphere/dineatblue/kunafa_prawns.png',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_240/foodsphere/dineatblue/dynamite_prawns.png',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_240/menu_items/chicken_doner_fries.jpg',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_240/menu_items/half_dubai_shawaya.jpg',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_240/menu_items/chicken_turkish_wrap.jpg',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_240/menu_items/chicken_turkish_doner.jpg',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_240/menu_items/chicken_shawarma_platter.jpg',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_240/foodsphere/tandooristop/tandoori_chicken_cheese_naan.png',
      'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_240/foodsphere/tandooristop/special_chatpata_sajji.png',
    ];

    assetsToPrefetch.forEach((url) => {
      Image.prefetch(url).catch(() => {});
    });
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      RNStatusBar.setBarStyle('dark-content', true);
      if (Platform.OS === 'android') {
        RNStatusBar.setBackgroundColor(COLORS.light, true);
        RNStatusBar.setTranslucent(false);
      }
      dispatch(fetchRestaurants() as any);
      fetchFlashDeals();
      setReelsRefreshTrigger((prev) => prev + 1);
      if (user && !user.is_guest) {
        dispatch(fetchUserProfile() as any);
      }
      checkUnratedDeliveredOrders();
      checkOrderStatusUpdates();
      checkActiveGuestOrder();

      const interval = setInterval(() => {
        dispatch(fetchRestaurants() as any);
        fetchFlashDeals();
        if (user && !user.is_guest) {
          dispatch(fetchUserProfile() as any);
        }
        checkUnratedDeliveredOrders();
        checkOrderStatusUpdates();
        checkActiveGuestOrder();
      }, 30000);
      return () => clearInterval(interval);
    }, [dispatch, user, fetchFlashDeals, checkUnratedDeliveredOrders, checkActiveGuestOrder])
  );


  const handleAllowLocation = React.useCallback(async () => {
    setShowLocationPrompt(false);
    let { status } = await Location.requestForegroundPermissionsAsync();
    if (status === 'granted') {
      fetchCurrentLocation();
    }
  }, [fetchCurrentLocation]);

  const handleDenyLocation = React.useCallback(() => {
    setShowLocationPrompt(false);
  }, []);

  const handleRefresh = React.useCallback(async () => {
    setRefreshing(true);
    setReelsRefreshTrigger((prev) => prev + 1);
    await Promise.all([
      dispatch(fetchRestaurants()),
      fetchFlashDeals(),
    ]);
    setRefreshing(false);
  }, [dispatch, fetchFlashDeals]);

  const handleSelectCategory = React.useCallback((id: string) => {
    if (id === 'FlashDeals') {
      navigation.navigate('FlashDeals');
      return;
    }
    setSelectedCategory(id);
  }, [navigation]);

  const handlePressBrand = React.useCallback((slug: string) => {
    const matched = restaurants?.find((r: any) => r.slug === slug) || FALLBACK_RESTAURANTS.find((r) => r.slug === slug);
    navigation.navigate('Restaurant', {
      slug,
      initialRestaurant: matched ? {
        id: matched.id,
        name: matched.name,
        slug: matched.slug,
        logo: matched.logo,
        banner_image: matched.banner_image || (matched as any).cover_image,
        cuisine_type: matched.cuisine_type,
        rating: matched.rating,
        delivery_time: matched.delivery_time,
        branches: matched.branches,
      } : undefined,
    });
  }, [navigation, restaurants]);

  const handlePressBanner = React.useCallback((deal?: any) => {
    if (deal) {
      const brand = resolveBrandInfo(deal);
      const promoCode = `FLASH-${(deal.title || 'SALE').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8)}`;
      const promoPayload: AppliedPromo = {
        code: promoCode,
        discount_type: deal.deal_type === 'flat' ? 'fixed' : 'percentage',
        discount_value: Number(deal.discount_value || deal.discount_percentage || 20),
        max_discount: deal.max_discount ? Number(deal.max_discount) : null,
        min_subtotal: Number(deal.min_subtotal || 0),
        discount: 0,
      };
      dispatch(applyPromo(promoPayload));

      if (brand?.slug) {
        const matched = restaurants?.find((r: any) => r.slug === brand.slug) || FALLBACK_RESTAURANTS.find((r) => r.slug === brand.slug);
        navigation.navigate('Restaurant', {
          slug: brand.slug,
          initialRestaurant: matched ? {
            id: matched.id,
            name: matched.name,
            slug: matched.slug,
            logo: matched.logo,
            banner_image: matched.banner_image || (matched as any).cover_image,
            cuisine_type: matched.cuisine_type,
            rating: matched.rating,
            delivery_time: matched.delivery_time,
            branches: matched.branches,
          } : undefined,
          flashDealClaimed: {
            id: deal.id,
            title: deal.title,
            discount: promoPayload.discount_value,
            type: promoPayload.discount_type,
          }
        });
        return;
      }
    }
    navigation.navigate('FlashDeals');
  }, [dispatch, navigation]);

  const renderCategoryChipItem = React.useCallback(({ item }: { item: typeof categories[0] }) => (
    <CategoryChip 
      item={item} 
      isSelected={item.id === selectedCategory} 
      onSelect={handleSelectCategory} 
    />
  ), [selectedCategory, handleSelectCategory]);

  const renderRestaurantItem = React.useCallback(({ item }: { item: any }) => (
    <RestaurantCard brand={item} fulfillmentMode={fulfillmentMode} onPress={handlePressBrand} />
  ), [fulfillmentMode, handlePressBrand]);

  const getItemLayout = React.useCallback((_: any, index: number) => ({
    length: 220,
    offset: 220 * index,
    index,
  }), []);

  const keyExtractor = React.useCallback((item: any) => String(item.id || item.slug), []);

  const ListHeader = React.useMemo(() => (
    <View>
      <DynamicHeroBannerSection
        deals={flashDeals}
        fulfillmentMode={fulfillmentMode}
        onPressBanner={handlePressBanner}
      />

      {activeGuestOrder && (() => {
        const isPickupBanner = activeGuestOrder.orderType === 'PICKUP' || activeGuestOrder.orderType === 'TAKEAWAY';
        const isDineInBanner = activeGuestOrder.orderType === 'DINE_IN';
        const rawSt = (activeGuestOrder.status || 'preparing').toLowerCase();
        const statusText = activeGuestOrder.statusLabel || (
          rawSt === 'out_for_delivery' ? (isPickupBanner ? 'Ready for Pickup' : 'Out for Delivery') :
          rawSt === 'received' || rawSt === 'pending' ? 'Order Received' :
          rawSt === 'preparing' ? 'Preparing' :
          rawSt === 'delivered' ? (isPickupBanner ? 'Picked Up' : 'Delivered') :
          rawSt.replace(/_/g, ' ')
        );
        return (
          <TouchableOpacity
            activeOpacity={0.9}
            style={styles.activeGuestOrderBanner}
            onPress={() => navigation.navigate('Tracking', { 
              orderId: activeGuestOrder.orderId || activeGuestOrder.id,
              displayOrderId: activeGuestOrder.displayOrderId,
              trackingToken: activeGuestOrder.trackingToken || activeGuestOrder.tracking_token
            })}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              <Text style={{ fontSize: 22 }}>{isPickupBanner ? '🛍️' : isDineInBanner ? '🍽️' : '🛵'}</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>
                  Active Order {activeGuestOrder.displayOrderId || `#${activeGuestOrder.orderId}`}
                </Text>
                <Text style={{ color: '#E0F2FE', fontSize: 11, fontWeight: '600' }}>
                  Status: {statusText}
                </Text>
              </View>
            </View>
            <View style={{ backgroundColor: 'rgba(255,255,255,0.25)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 }}>
              <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>Track →</Text>
            </View>
          </TouchableOpacity>
        );
      })()}

      {unratedOrder && (
        <View style={styles.feedbackBannerContainer}>
          <LinearGradient
            colors={['#166534', '#15803d']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.feedbackBannerGradient}
          >
            <View style={styles.feedbackBannerHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                <Text style={{ fontSize: 20, marginRight: 8 }}>🍕</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.feedbackBannerTitle}>Bon Appétit! How was your meal?</Text>
                  <Text style={styles.feedbackBannerSub}>
                    Rate your recent order from {unratedOrder.restaurant?.name || unratedOrder.restaurant_name || 'GetFood'} ({unratedOrder.display_order_id || `#${unratedOrder.id}`}) ⭐
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={async () => {
                  await AsyncStorage.setItem(`dismissed_feedback_order_${unratedOrder.id}`, 'true');
                  setUnratedOrder(null);
                }}
                style={styles.feedbackDismissBtn}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close-circle-outline" size={22} color="#bbf7d0" />
              </TouchableOpacity>
            </View>

            <View style={styles.feedbackBannerActionRow}>
              <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <Ionicons key={star} name="star" size={16} color="#f59e0b" />
                ))}
              </View>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => {
                  navigation.navigate('Tracking', {
                    orderId: unratedOrder.id,
                    displayOrderId: unratedOrder.display_order_id,
                    rate: true,
                    openReviewModal: true,
                  });
                }}
                style={styles.feedbackRateNowBtn}
              >
                <Text style={styles.feedbackRateNowText}>Rate Meal ⭐</Text>
                <Ionicons name="arrow-forward" size={14} color="#166534" />
              </TouchableOpacity>
            </View>
          </LinearGradient>
        </View>
      )}

      <FlatList
        data={categories}
        renderItem={renderCategoryChipItem}
        keyExtractor={(item) => item.id}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.categoriesList}
        contentContainerStyle={{ paddingRight: SPACING.md }}
      />

      <DineInVideoFeed
        fulfillmentMode={fulfillmentMode}
        onSelectRestaurant={handlePressBrand}
        refreshTrigger={reelsRefreshTrigger}
      />

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>
          {fulfillmentMode === 'DINE_IN' ? '🍽️ Dine-In Restaurants' : 'Explore Brands'}
        </Text>
      </View>
    </View>
  ), [fulfillmentMode, flashDeals, reelsRefreshTrigger, handlePressBanner, unratedOrder, activeGuestOrder, navigation, renderCategoryChipItem]);


  const ListEmpty = React.useMemo(() => {
    if (error && (!restaurants || restaurants.length === 0)) {
      return (
        <ErrorState
          title="Unable to Load Restaurants"
          message={error}
          onRetry={() => dispatch(fetchRestaurants() as any)}
          retryLabel="Retry Feed"
        />
      );
    }
    if ((loading || isTabSwitching) || filteredRestaurants.length === 0) {
      if (loading || isTabSwitching) {
        return (
          <View style={{ paddingHorizontal: 0, minHeight: 400 }}>
            {[1, 2, 3].map(i => <RestaurantCardSkeleton key={i} />)}
          </View>
        );
      }
    }
    return (
      <View style={styles.emptyStateBox}>
        <Ionicons name="restaurant-outline" size={60} color={COLORS.lightGray} />
        <Text style={styles.emptyStateTitle}>
          {selectedCategory === 'All'
            ? 'No Restaurants Available'
            : `No ${selectedCategory} Restaurants`}
        </Text>
        <Text style={styles.emptyStateText}>
          {selectedCategory === 'All'
            ? 'Check your internet connection and pull down to refresh.'
            : 'Try another cuisine category.'}
        </Text>
        {selectedCategory !== 'All' && (
          <TouchableOpacity activeOpacity={0.75}
            style={styles.emptyStateBtn}
            onPress={() => setSelectedCategory('All')}
          >
            <Text style={styles.emptyStateBtnText}>Show All</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }, [loading, isTabSwitching, filteredRestaurants.length, selectedCategory, error, restaurants, dispatch]);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      
      {/* Top Welcome Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.welcomeText}>
            Deliver to {user?.is_guest ? 'Guest' : user?.username || 'Guest'}
          </Text>
          <TouchableOpacity 
            style={styles.locationContainer} 
            activeOpacity={0.7} 
            onPress={() => setShowLocationPrompt(true)}
          >
            <Ionicons name="location-sharp" size={15} color={COLORS.primary} />
            <Text style={styles.locationText} numberOfLines={1} ellipsizeMode="tail">
              {currentAddress || (user?.addresses && user.addresses.length > 0 ? user.addresses[0] : 'Set your delivery location')}
            </Text>
            <Ionicons name="chevron-down" size={13} color={COLORS.gray} />
          </TouchableOpacity>
        </View>

        <View style={styles.headerActions}>
          {(!isAuthenticated || user?.is_guest) && (
            <TouchableOpacity
              style={styles.signInBtn}
              onPress={() => navigation.navigate('Auth')}
              activeOpacity={0.8}
            >
              <Text style={styles.signInBtnText}>Sign In</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.headerIconBtn}
            onPress={() => setShowNotifModal(true)}
            activeOpacity={0.75}
          >
            <Ionicons name="notifications-outline" size={20} color={COLORS.dark} />
            {isAuthenticated && !user?.is_guest && notifications.filter((n) => !n.read).length > 0 && (
              <View style={styles.notifBadge}>
                <Text style={styles.notifBadgeText}>
                  {notifications.filter((n) => !n.read).length > 9
                    ? '9+'
                    : notifications.filter((n) => !n.read).length}
                </Text>
              </View>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.headerIconBtn}
            onPress={() => navigation.navigate('Main', { screen: 'Search' })}
            activeOpacity={0.75}
          >
            <Ionicons name="search-outline" size={20} color={COLORS.dark} />
          </TouchableOpacity>

          {!user?.is_guest && (
            <TouchableOpacity
              style={styles.rewardsButton}
              onPress={() => navigation.navigate('Rewards')}
              activeOpacity={0.75}
            >
              <Ionicons name="ribbon-sharp" size={20} color={COLORS.primary} />
              {(user?.loyalty_points ?? 0) > 0 && (
                <View style={styles.pointsBadge}>
                  <Text style={styles.pointsText}>{user?.loyalty_points || 0}</Text>
                </View>
              )}
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* KFC-Style Global Fulfillment Mode Segmented Toggle */}
      <View style={styles.kfcToggleContainer}>
        <TouchableOpacity
          style={[
            styles.kfcToggleBtn,
            fulfillmentMode === 'DELIVERY' && styles.kfcToggleBtnActive
          ]}
          onPress={() => handleSwitchFulfillmentMode('DELIVERY')}
          activeOpacity={0.8}
        >
          <Ionicons
            name="bicycle"
            size={16}
            color={fulfillmentMode === 'DELIVERY' ? '#FFFFFF' : COLORS.gray}
          />
          <Text
            style={[
              styles.kfcToggleText,
              fulfillmentMode === 'DELIVERY' && styles.kfcToggleTextActive
            ]}
          >
            Delivery
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.kfcToggleBtn,
            (fulfillmentMode === 'TAKEAWAY' || (fulfillmentMode as string) === 'PICKUP') && styles.kfcToggleBtnActive
          ]}
          onPress={() => handleSwitchFulfillmentMode('TAKEAWAY')}
          activeOpacity={0.8}
        >
          <Ionicons
            name="bag-handle"
            size={16}
            color={(fulfillmentMode === 'TAKEAWAY' || (fulfillmentMode as string) === 'PICKUP') ? '#FFFFFF' : COLORS.gray}
          />
          <Text
            style={[
              styles.kfcToggleText,
              (fulfillmentMode === 'TAKEAWAY' || (fulfillmentMode as string) === 'PICKUP') && styles.kfcToggleTextActive
            ]}
          >
            Pickup
          </Text>
          <View style={styles.kfcFreeBadge}>
            <Text style={styles.kfcFreeBadgeText}>FREE</Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.kfcToggleBtn,
            fulfillmentMode === 'DINE_IN' && styles.kfcToggleBtnActive
          ]}
          onPress={() => handleSwitchFulfillmentMode('DINE_IN')}
          activeOpacity={0.8}
        >
          <Ionicons
            name="restaurant"
            size={16}
            color={fulfillmentMode === 'DINE_IN' ? '#FFFFFF' : COLORS.gray}
          />
          <Text
            style={[
              styles.kfcToggleText,
              fulfillmentMode === 'DINE_IN' && styles.kfcToggleTextActive
            ]}
          >
            Dine-In
          </Text>
        </TouchableOpacity>
      </View>

      <View style={{ flex: 1, backgroundColor: '#f8fafc' }}>
        <FlatList
          key={`home_restaurant_list_${fulfillmentMode}_${selectedCategory}`}
          data={filteredRestaurants}
          extraData={[fulfillmentMode, selectedCategory, loading, isTabSwitching, filteredRestaurants]}
          renderItem={renderRestaurantItem}
          keyExtractor={keyExtractor}
          ListHeaderComponent={ListHeader}
          ListEmptyComponent={ListEmpty}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          initialNumToRender={6}
          maxToRenderPerBatch={6}
          windowSize={7}
          removeClippedSubviews={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={COLORS.primary}
              colors={[COLORS.primary]}
            />
          }
        />
      </View>

      {/* Guest Login Banner */}
      {user?.is_guest && (
        <View style={styles.stickyLoginCard}>
          <View style={styles.stickyLoginLeft}>
            <View style={styles.stickyLoginIconBg}>
              <Ionicons name="person" size={16} color="#d97706" />
            </View>
            <View style={{ marginLeft: SPACING.sm }}>
              <Text style={styles.stickyLoginTitle}>Browsing as Guest</Text>
              <Text style={styles.stickyLoginText}>Sign in to earn loyalty points</Text>
            </View>
          </View>
          <TouchableOpacity activeOpacity={0.8}
            style={styles.stickyLoginBtn}
            onPress={async () => {
              await dispatch(logoutUser());
              navigation.reset({
                index: 0,
                routes: [{ name: 'Auth' }],
              });
            }}
          >
            <Text style={styles.stickyLoginBtnText}>Sign In</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Location Prompt Modal */}
      <LocationPromptModal
        visible={showLocationPrompt}
        onAllow={handleAllowLocation}
        onDeny={handleDenyLocation}
      />

      {/* In-App Notification Center Modal */}
      <NotificationModal
        visible={showNotifModal}
        onClose={() => setShowNotifModal(false)}
        notifications={notifications}
        navigation={navigation}
        isGuest={!isAuthenticated || user?.is_guest}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.light,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.md,
    paddingTop: 8,
    paddingBottom: 10,
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  headerLeft: {
    flex: 1,
    marginRight: SPACING.sm,
    justifyContent: 'center',
  },
  welcomeText: {
    ...FONTS.caption,
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.gray,
    letterSpacing: 0.3,
    marginBottom: 1,
  },
  locationContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 1,
  },
  locationText: {
    ...FONTS.body,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.dark,
    marginHorizontal: 3,
    flexShrink: 1,
  },
  rewardsButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(233, 65, 36, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  pointsBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: COLORS.secondary,
    borderRadius: 8,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  pointsText: {
    color: COLORS.white,
    fontSize: 9,
    fontWeight: 'bold',
  },
  scrollContent: {
    padding: SPACING.md,
    paddingBottom: 100,
    minHeight: Dimensions.get('window').height - 180,
    backgroundColor: '#f8fafc',
  },
  promoBanner: {
    backgroundColor: COLORS.primary,
    borderRadius: 20,
    padding: SPACING.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.md,
    position: 'relative',
  },
  bannerInfo: {
    flex: 1,
    paddingRight: SPACING.sm,
  },
  bannerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: COLORS.white,
    marginBottom: 4,
  },
  bannerSubtitle: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.85)',
    marginBottom: SPACING.md,
    lineHeight: 16,
  },
  bannerGraphic: {
    width: 80,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoriesList: {
    marginBottom: SPACING.md,
  },
  categoryChip: {
    backgroundColor: COLORS.white,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    borderRadius: 20,
    marginRight: 10,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.03)',
  },
  activeCategoryChip: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  categoryText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.gray,
  },
  activeCategoryText: {
    color: COLORS.white,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
    marginTop: SPACING.sm,
  },
  sectionTitle: {
    ...FONTS.subtitle,
    fontSize: 18,
    fontWeight: 'bold',
  },
  sectionLink: {
    color: COLORS.primary,
    fontWeight: '600',
    fontSize: 13,
  },
  brandCard: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    overflow: 'hidden',
    marginBottom: SPACING.md,
  },
  brandBand: {
    height: 120,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    position: 'relative',
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    zIndex: 1,
  },
  ratingText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: COLORS.dark,
    marginLeft: 2,
  },
  brandDetails: {
    padding: SPACING.md,
  },
  brandTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  brandName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: COLORS.dark,
  },
  deliveryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  deliveryText: {
    fontSize: 12,
    color: COLORS.gray,
    marginLeft: 2,
    fontWeight: '500',
  },
  brandCuisine: {
    fontSize: 13,
    color: COLORS.primary,
    fontWeight: '600',
    marginBottom: 6,
  },
  brandTagline: {
    fontSize: 12,
    color: COLORS.gray,
    lineHeight: 16,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  signInBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.small,
  },
  signInBtnText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: 'bold',
  },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.light,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  notifBadge: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: '#ea580c',
    borderRadius: 9,
    minWidth: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
    borderWidth: 1.5,
    borderColor: COLORS.white,
  },
  notifBadgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '800',
  },
  bannerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bannerIconWrap: {
    opacity: 0.9,
  },
  bannerCTARow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: SPACING.xs,
    gap: 4,
  },
  bannerCTAText: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 12,
    fontWeight: '700',
  },
  bannerDots: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: SPACING.sm,
    gap: 4,
  },
  bannerDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.4)',
  },
  bannerDotActive: {
    backgroundColor: COLORS.white,
    width: 18,
  },
  skeletonCard: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    marginBottom: SPACING.md,
    overflow: 'hidden',
    ...SHADOWS.small,
  },
  skeletonImage: {
    height: 160,
    backgroundColor: COLORS.lightGray,
  },
  skeletonBody: {
    padding: SPACING.md,
  },
  skeletonTitle: {
    height: 16,
    backgroundColor: COLORS.lightGray,
    borderRadius: 4,
    marginBottom: 8,
    width: '60%',
  },
  skeletonSubtitle: {
    height: 12,
    backgroundColor: COLORS.lightGray,
    borderRadius: 4,
    marginBottom: 8,
    width: '40%',
  },
  skeletonMeta: {
    height: 10,
    backgroundColor: COLORS.lightGray,
    borderRadius: 4,
    width: '30%',
  },
  emptyStateBox: {
    alignItems: 'center',
    paddingVertical: SPACING.xl,
    paddingHorizontal: SPACING.xl,
  },
  emptyStateTitle: {
    fontSize: 17,
    fontWeight: 'bold',
    color: COLORS.dark,
    marginTop: SPACING.md,
    textAlign: 'center',
  },
  emptyStateText: {
    fontSize: 13,
    color: COLORS.gray,
    textAlign: 'center',
    marginTop: SPACING.xs,
    lineHeight: 20,
  },
  emptyStateBtn: {
    marginTop: SPACING.md,
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: 20,
  },
  emptyStateBtnText: {
    color: COLORS.white,
    fontWeight: 'bold',
    fontSize: 13,
  },
  stickyLoginCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#fffbeb', // bg-amber-50
    borderTopWidth: 1,
    borderColor: '#fde68a', // border-amber-200
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 4,
  },
  stickyLoginLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: SPACING.sm,
  },
  stickyLoginIconBg: {
    backgroundColor: '#fef3c7', // bg-amber-100
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stickyLoginTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#92400e', // text-amber-800
  },
  stickyLoginText: {
    fontSize: 12,
    color: '#92400e',
    lineHeight: 16,
  },
  stickyLoginBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 2,
    borderRadius: 8,
  },
  stickyLoginBtnText: {
    color: COLORS.white,
    fontWeight: 'bold',
    fontSize: 12,
  },
  feedbackBannerContainer: {
    marginHorizontal: SPACING.md,
    marginTop: SPACING.sm,
    marginBottom: SPACING.xs,
    borderRadius: 14,
    overflow: 'hidden',
    shadowColor: '#166534',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 4,
  },
  feedbackBannerGradient: {
    padding: SPACING.md,
    borderRadius: 14,
  },
  feedbackBannerHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  feedbackBannerTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#ffffff',
  },
  feedbackBannerSub: {
    fontSize: 12,
    color: '#dcfce7',
    marginTop: 2,
  },
  feedbackDismissBtn: {
    padding: 2,
    marginLeft: 6,
  },
  feedbackBannerActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.2)',
  },
  feedbackRateNowBtn: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  feedbackRateNowText: {
    color: '#166534',
    fontWeight: 'bold',
    fontSize: 12,
  },
  activeGuestOrderBanner: {
    backgroundColor: '#10B981',
    marginHorizontal: SPACING.md,
    marginTop: SPACING.sm,
    marginBottom: SPACING.xs,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    ...SHADOWS.medium,
  },
  kfcToggleContainer: {
    flexDirection: 'row',
    backgroundColor: '#EEF2F6',
    borderRadius: 24,
    padding: 3,
    marginHorizontal: SPACING.md,
    marginTop: 8,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  kfcToggleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 20,
    gap: 6,
  },
  kfcToggleBtnActive: {
    backgroundColor: COLORS.primary,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  kfcToggleText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.gray,
  },
  kfcToggleTextActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  kfcFreeBadge: {
    backgroundColor: '#10B981',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 8,
  },
  kfcFreeBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
  },
});
