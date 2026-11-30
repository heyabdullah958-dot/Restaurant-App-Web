import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Image,
  Dimensions,
  Platform,
  Modal,
  FlatList,
  StatusBar,
  AppState,
  AppStateStatus,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { WebView } from 'react-native-webview';
import { useDispatch } from 'react-redux';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { AppDispatch } from '../store';
import { addItemToCart } from '../store/cartSlice';
import api from '../services/api';
import { optimizeCloudinaryVideoUrl } from '../services/mediaAssetService';
import { COLORS, SHADOWS, SPACING } from '../theme';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('screen');

// 9:16 card proportions for the home screen carousel
const PREVIEW_WIDTH = 142;
const PREVIEW_HEIGHT = Math.round(PREVIEW_WIDTH * (16 / 9)); // ~252px

export interface DineInFeedPost {
  id: number;
  restaurant: number;
  restaurant_name: string;
  restaurant_slug?: string;
  restaurant_logo?: string | null;
  branch?: number | null;
  branch_name?: string;
  title: string;
  caption: string;
  media_type: 'VIDEO' | 'IMAGE';
  media_url: string;
  cloudinary_public_id?: string;
  thumbnail_url?: string;
  linked_menu_item?: number | null;
  linked_item_details?: {
    id: number;
    name: string;
    price: number;
    image: string | null;
    is_available: boolean;
    category_name: string;
  } | null;
  is_active: boolean;
  created_at: string;
}

interface DineInVideoFeedProps {
  fulfillmentMode: string;
  onSelectRestaurant?: (slug: string) => void;
  refreshTrigger?: number;
}

const BRAND_SLUG_MAP: Record<string, string> = {
  'jushhpk': 'jushhpk',
  'jush pk': 'jushhpk',
  'tandooristoppk': 'tandooristoppk',
  'tandoori stop': 'tandooristoppk',
  'getafomo': 'getafomo',
  'get a fomo': 'getafomo',
  'fomo': 'getafomo',
  'dineatblue': 'dineatblue',
  'blue': 'dineatblue',
};

export const FALLBACK_DINE_IN_POSTS: DineInFeedPost[] = [
  {
    id: 6,
    restaurant: 3,
    restaurant_name: "Jushh PK",
    restaurant_slug: "jushhpk",
    restaurant_logo: "https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/jushhpk/logo.jpg",
    branch: null,
    branch_name: "Johar Town",
    title: "Full Dubai Shawaya with Fragrant Rice",
    caption: "Slow rotisserie grilled whole chicken basted with authentic Gulf spices over spiced Mandi rice.",
    media_type: "VIDEO",
    media_url: "https://res.cloudinary.com/qodsfm34/video/upload/v1793799324/foodsphere/reels/reel_6.mp4",
    thumbnail_url: "https://res.cloudinary.com/qodsfm34/image/upload/menu_items/full_dubai_shawaya.jpg",
    linked_menu_item: 41,
    linked_item_details: {
      id: 41,
      name: "Half Dubai Shawaya",
      price: 1400.0,
      image: "https://res.cloudinary.com/qodsfm34/image/upload/menu_items/full_dubai_shawaya.jpg",
      is_available: true,
      category_name: "TURKISH SPECIALS",
    },
    is_active: true,
    created_at: "2026-10-29T01:00:48.020440+05:00",
  },
  {
    id: 5,
    restaurant: 3,
    restaurant_name: "Jushh PK",
    restaurant_slug: "jushhpk",
    restaurant_logo: "https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/jushhpk/logo.jpg",
    branch: null,
    branch_name: "DHA Phase 1",
    title: "Loaded Chicken Doner Feast Box",
    caption: "Thinly shaved spiced chicken doner piled high over golden fries and garlic mayo.",
    media_type: "VIDEO",
    media_url: "https://res.cloudinary.com/qodsfm34/video/upload/v1793799321/foodsphere/reels/reel_5.mp4",
    thumbnail_url: "https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/jushhpk/chicken_doner_fries.jpg",
    linked_menu_item: 37,
    linked_item_details: {
      id: 37,
      name: "Chicken Doner Fries",
      price: 600.0,
      image: "https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/jushhpk/chicken_doner_fries.jpg",
      is_available: true,
      category_name: "APPETIZER",
    },
    is_active: true,
    created_at: "2026-10-29T01:00:48.014589+05:00",
  },
  {
    id: 4,
    restaurant: 4,
    restaurant_name: "Tandoori Stop",
    restaurant_slug: "tandooristoppk",
    restaurant_logo: "https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/tandooristop/logo.png",
    branch: null,
    branch_name: "Johar Town",
    title: "Smoky Charcoal BBQ Platter",
    caption: "Charcoal-kissed Malai Tikka & Seekh Kebabs served sizzling on iron platters.",
    media_type: "VIDEO",
    media_url: "https://res.cloudinary.com/qodsfm34/video/upload/v1793799319/foodsphere/reels/reel_4.mp4",
    thumbnail_url: "https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/tandooristop/tandoori_chicken_single.jpg",
    linked_menu_item: 70,
    linked_item_details: {
      id: 70,
      name: "Tandoori Chicken Bone (Single)",
      price: 1150.0,
      image: "https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/tandooristop/tandoori_chicken_single.jpg",
      is_available: true,
      category_name: "TANDOORI CHICKEN",
    },
    is_active: true,
    created_at: "2026-10-29T01:00:48.006725+05:00",
  },
  {
    id: 3,
    restaurant: 4,
    restaurant_name: "Tandoori Stop",
    restaurant_slug: "tandooristoppk",
    restaurant_logo: "https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/tandooristop/logo.png",
    branch: null,
    branch_name: "Lake City",
    title: "Clay Oven Melting Cheese Naan Pull",
    caption: "Direct from our Johar Town live clay ovens! Stuffed with 100% mozzarella and grilled tikka boti.",
    media_type: "VIDEO",
    media_url: "https://res.cloudinary.com/qodsfm34/video/upload/v1793799317/foodsphere/reels/reel_3.mp4",
    thumbnail_url: "https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/tandooristop/cheese_naan.jpg",
    linked_menu_item: 70,
    linked_item_details: {
      id: 70,
      name: "Clay Oven Cheese Naan",
      price: 450.0,
      image: "https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/tandooristop/cheese_naan.jpg",
      is_available: true,
      category_name: "ROTI & NAAN",
    },
    is_active: true,
    created_at: "2026-10-29T01:00:48.002909+05:00",
  },
  {
    id: 2,
    restaurant: 2,
    restaurant_name: "Blue",
    restaurant_slug: "dineatblue",
    restaurant_logo: "https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/dineatblue/logo.png",
    branch: null,
    branch_name: "Gulberg III",
    title: "Golden Kunafa Prawns Sizzle",
    caption: "Crispy shredded pastry wrapped around succulent king prawns with house spicy emulsion.",
    media_type: "VIDEO",
    media_url: "https://res.cloudinary.com/qodsfm34/video/upload/v1793799316/foodsphere/reels/reel_2.mp4",
    thumbnail_url: "https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/dineatblue/kunafa_prawns.png",
    linked_menu_item: null,
    linked_item_details: {
      id: 201,
      name: "Kunafa Prawns (3 pcs)",
      price: 1850.0,
      image: "https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/dineatblue/kunafa_prawns.png",
      is_available: true,
      category_name: "APPETIZERS",
    },
    is_active: true,
    created_at: "2026-10-29T01:00:47.992844+05:00",
  },
  {
    id: 1,
    restaurant: 2,
    restaurant_name: "Blue",
    restaurant_slug: "dineatblue",
    restaurant_logo: "https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/dineatblue/logo.png",
    branch: null,
    branch_name: "Gulberg III",
    title: "Luxury Coastal Steam Seafood Platter",
    caption: "Fresh Atlantic catch, jumbo prawns & calamari steamed to perfection. Live table-side presentation.",
    media_type: "VIDEO",
    media_url: "https://res.cloudinary.com/qodsfm34/video/upload/v1793799315/foodsphere/reels/reel_1.mp4",
    thumbnail_url: "https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/dineatblue/blue_seafood_platter.png",
    linked_menu_item: null,
    linked_item_details: {
      id: 200,
      name: "Blue Seafood Platter (Steamed)",
      price: 4950.0,
      image: "https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/dineatblue/blue_seafood_platter.png",
      is_available: true,
      category_name: "MAIN PLATTERS",
    },
    is_active: true,
    created_at: "2026-10-29T01:00:47.985964+05:00",
  },
];

const resolveBrandSlug = (post: DineInFeedPost): string => {
  if (post.restaurant_slug) return post.restaurant_slug;
  const normalized = (post.restaurant_name || '').toLowerCase().trim();
  for (const [key, slug] of Object.entries(BRAND_SLUG_MAP)) {
    if (normalized.includes(key) || key.includes(normalized)) return slug;
  }
  return 'jushhpk';
};

const escapeHtmlAttr = (val: string): string =>
  String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const sanitizeCloudinaryMediaUrl = (url?: string): string => {
  const cleaned = String(url || '').trim();
  if (cleaned.startsWith('https://res.cloudinary.com/')) {
    return escapeHtmlAttr(cleaned);
  }
  return '';
};

const buildReelHtml = (videoStreamUrl: string, posterUrl?: string) => {
  const safeVideo = sanitizeCloudinaryMediaUrl(videoStreamUrl);
  const safePoster = sanitizeCloudinaryMediaUrl(posterUrl);
  return `
<!DOCTYPE html>
<html>
  <head>
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: 100%; height: 100%; background: transparent; overflow: hidden; display: flex; align-items: center; justify-content: center; position: relative; }
      video { width: 100%; height: 100%; object-fit: cover; }
      #tapArea { position: absolute; top: 0; left: 0; width: 100%; height: 100%; z-index: 5; }
      #iconWrap {
        position: absolute;
        width: 72px;
        height: 72px;
        border-radius: 36px;
        background: rgba(0, 0, 0, 0.65);
        display: none;
        align-items: center;
        justify-content: center;
        z-index: 10;
        pointer-events: none;
        border: 2px solid rgba(255, 255, 255, 0.7);
        box-shadow: 0 4px 20px rgba(0,0,0,0.5);
      }
    </style>
  </head>
  <body>
    <div id="tapArea"></div>
    <video
      id="vPlayer"
      src="${safeVideo}"
      poster="${safePoster}"
      loop
      playsinline
      webkit-playsinline
      preload="auto"
    ></video>
    <div id="iconWrap">
      <svg id="playSvg" width="34" height="34" viewBox="0 0 24 24" fill="#FFFFFF"><path d="M8 5v14l11-7z"/></svg>
      <svg id="pauseSvg" width="34" height="34" viewBox="0 0 24 24" fill="#FFFFFF" style="display:none;"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
    </div>
    <script>
      var vid = document.getElementById('vPlayer');
      var icon = document.getElementById('iconWrap');
      var playSvg = document.getElementById('playSvg');
      var pauseSvg = document.getElementById('pauseSvg');
      var tapArea = document.getElementById('tapArea');
      var iconTimer = null;

      function showFeedback(isPaused) {
        if (iconTimer) clearTimeout(iconTimer);
        if (isPaused) {
          playSvg.style.display = 'block';
          pauseSvg.style.display = 'none';
          icon.style.display = 'flex';
        } else {
          playSvg.style.display = 'none';
          pauseSvg.style.display = 'block';
          icon.style.display = 'flex';
          iconTimer = setTimeout(function() {
            if (!vid.paused) icon.style.display = 'none';
          }, 400);
        }
      }

      tapArea.addEventListener('click', function() {
        if (vid.paused) {
          vid.play().then(function() { showFeedback(false); }).catch(function() {});
        } else {
          vid.pause();
          showFeedback(true);
        }
      });

      window.setPlayback = function(play, muted) {
        if (!vid) return;
        if (play) {
          vid.muted = Boolean(muted);
          var p = vid.play();
          if (p !== undefined) {
            p.catch(function(err) {
              vid.muted = true;
              vid.play().catch(function() {});
            });
          }
        } else {
          vid.muted = true; // Instantly silence hardware audio mixer with 0ms buffer leak
          vid.pause();
        }
      };
    </script>
  </body>
</html>
`;
};

interface ReelSlideProps {
  item: DineInFeedPost;
  index: number;
  isActive: boolean;
  isWithinWindow: boolean;
  isMuted: boolean;
  isItemAdded: boolean;
  containerHeight: number;
  onAddToCart: (post: DineInFeedPost) => void;
  onExploreStorefront: (post: DineInFeedPost) => void;
}

const ReelSlide: React.FC<ReelSlideProps> = React.memo(({
  item,
  index,
  isActive,
  isWithinWindow,
  isMuted,
  isItemAdded,
  containerHeight,
  onAddToCart,
  onExploreStorefront,
}) => {
  const webViewRef = useRef<WebView>(null);
  const hasLinkedItem = Boolean(item.linked_item_details);
  const videoStreamUrl = optimizeCloudinaryVideoUrl(item.media_url, 540, 960);
  const staticHtml = useMemo(
    () => buildReelHtml(videoStreamUrl, item.thumbnail_url),
    [videoStreamUrl, item.thumbnail_url]
  );

  // Synchronize playback state seamlessly via injectJavaScript without page reloads
  useEffect(() => {
    if (isWithinWindow && webViewRef.current) {
      const script = `if (window.setPlayback) { window.setPlayback(${isActive ? 'true' : 'false'}, ${isMuted ? 'true' : 'false'}); }; true;`;
      webViewRef.current.injectJavaScript(script);
    }
  }, [isActive, isMuted, isWithinWindow]);

  const handleWebViewLoaded = useCallback(() => {
    if (isWithinWindow && webViewRef.current) {
      const script = `if (window.setPlayback) { window.setPlayback(${isActive ? 'true' : 'false'}, ${isMuted ? 'true' : 'false'}); }; true;`;
      webViewRef.current.injectJavaScript(script);
    }
  }, [isActive, isMuted, isWithinWindow]);

  return (
    <View style={[styles.fullScreenReelPage, { height: containerHeight }]}>
      {/* 1. Underlying Food Poster / Media Image (Guarantees Frame-1 visual continuity & zero black flash) */}
      {item.thumbnail_url ? (
        <Image
          source={{ uri: item.thumbnail_url }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />
      ) : (
        <LinearGradient
          colors={['#1F2937', '#111827', '#0F172A']}
          style={StyleSheet.absoluteFill}
        />
      )}

      {/* 2. Hardware-accelerated HTML5 Video Player (Mounted within active 3-slide window only) */}
      {isWithinWindow && item.media_type === 'VIDEO' ? (
        <WebView
          ref={webViewRef}
          source={{
            baseUrl: 'https://res.cloudinary.com',
            html: staticHtml,
          }}
          allowsInlineMediaPlayback={true}
          mediaPlaybackRequiresUserAction={false}
          javaScriptEnabled={true}
          domStorageEnabled={true}
          allowFileAccess={false}
          allowUniversalAccessFromFileURLs={false}
          setSupportMultipleWindows={false}
          mixedContentMode="never"
          originWhitelist={['https://res.cloudinary.com', 'about:blank']}
          onShouldStartLoadWithRequest={(req) =>
            req.url === 'about:blank' || req.url.startsWith('https://res.cloudinary.com/')
          }
          androidLayerType="hardware"
          containerStyle={{ backgroundColor: 'transparent' }}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'transparent' }]}
          onLoadEnd={handleWebViewLoaded}
        />
      ) : null}

      {/* 3. Vignette Overlays for Crisp Legibility */}
      <LinearGradient
        colors={['rgba(0,0,0,0.65)', 'transparent', 'rgba(0,0,0,0.85)']}
        locations={[0, 0.35, 0.85]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      {/* 4. Bottom Info & 1-Tap Cart Actions */}
      <SafeAreaView style={styles.modalBottomArea} edges={['bottom']}>
        {/* Brand Pill */}
        <View style={styles.modalBrandRow}>
          {item.restaurant_logo ? (
            <Image source={{ uri: item.restaurant_logo }} style={styles.modalBrandLogo} />
          ) : (
            <View style={styles.modalBrandLogoFallback}>
              <Text style={{ fontSize: 14 }}>🍽️</Text>
            </View>
          )}
          <View style={{ marginLeft: 8 }}>
            <Text style={styles.modalBrandName}>{item.restaurant_name}</Text>
            <Text style={styles.modalBranchName}>
              {item.branch_name || 'Signature Experience'}
            </Text>
          </View>
        </View>

        {/* Reel Title & Caption */}
        <Text style={styles.modalReelTitle}>{item.title}</Text>
        {item.caption ? (
          <Text style={styles.modalReelCaption} numberOfLines={2}>
            {item.caption}
          </Text>
        ) : null}

        {/* Linked Dish 1-Tap Cart Card */}
        {hasLinkedItem && item.linked_item_details && (
          <View style={styles.modalDishCard}>
            {item.linked_item_details.image && (
              <Image
                source={{ uri: item.linked_item_details.image }}
                style={styles.modalDishImg}
              />
            )}
            <View style={{ flex: 1, paddingHorizontal: 10 }}>
              <Text style={styles.modalDishName} numberOfLines={1}>
                {item.linked_item_details.name}
              </Text>
              <Text style={styles.modalDishPrice}>
                Rs. {Number(item.linked_item_details.price).toLocaleString()}
              </Text>
            </View>
            <TouchableOpacity
              activeOpacity={0.85}
              style={[
                styles.modalAddToCartBtn,
                isItemAdded && { backgroundColor: '#10B981' },
              ]}
              onPress={() => onAddToCart(item)}
            >
              <Ionicons
                name={isItemAdded ? 'checkmark-circle' : 'cart-outline'}
                size={16}
                color="#FFFFFF"
              />
              <Text style={styles.modalAddToCartText}>
                {isItemAdded ? 'Added' : 'Add +'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Full-Width "Explore Menu / Order Now" CTA */}
        <TouchableOpacity
          activeOpacity={0.9}
          style={styles.modalOrderNowCTA}
          onPress={() => onExploreStorefront(item)}
        >
          <LinearGradient
            colors={['#E11D48', '#BE123C']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.modalOrderNowGradient}
          >
            <Text style={styles.modalOrderNowText}>
              Explore Menu / Order Now
            </Text>
            <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
          </LinearGradient>
        </TouchableOpacity>
      </SafeAreaView>
    </View>
  );
});

export const extractPostsList = (res: any): DineInFeedPost[] => {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  if (Array.isArray(res.data)) return res.data;
  if (Array.isArray(res.results)) return res.results;
  if (Array.isArray(res.data?.results)) return res.data.results;
  if (Array.isArray(res.data?.data)) return res.data.data;
  return [];
};

export const areReelListsEqual = (a: DineInFeedPost[], b: DineInFeedPost[]): boolean => {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const itemA = a[i];
    const itemB = b[i];
    if (
      itemA.id !== itemB.id ||
      itemA.is_active !== itemB.is_active ||
      itemA.title !== itemB.title ||
      itemA.media_url !== itemB.media_url ||
      itemA.thumbnail_url !== itemB.thumbnail_url ||
      itemA.restaurant !== itemB.restaurant ||
      itemA.linked_item_details?.id !== itemB.linked_item_details?.id ||
      itemA.linked_item_details?.price !== itemB.linked_item_details?.price ||
      itemA.linked_item_details?.is_available !== itemB.linked_item_details?.is_available
    ) {
      return false;
    }
  }
  return true;
};

export const DineInVideoFeed: React.FC<DineInVideoFeedProps> = ({
  fulfillmentMode,
  onSelectRestaurant,
  refreshTrigger,
}) => {
  const dispatch = useDispatch<AppDispatch>();
  const isFocused = useIsFocused();
  const [posts, setPosts] = useState<DineInFeedPost[]>(FALLBACK_DINE_IN_POSTS);
  const [isFetched, setIsFetched] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [activeReelIndex, setActiveReelIndex] = useState<number>(0);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [addedItemMap, setAddedItemMap] = useState<Record<number, boolean>>({});
  const [containerHeight, setContainerHeight] = useState<number>(() => Dimensions.get('window').height);

  // Sync refs for uninterrupted background revalidation
  const postsRef = useRef<DineInFeedPost[]>(posts);
  const isModalOpenRef = useRef<boolean>(isModalOpen);
  const pendingPostsRef = useRef<DineInFeedPost[] | null>(null);

  useEffect(() => {
    postsRef.current = posts;
  }, [posts]);

  useEffect(() => {
    isModalOpenRef.current = isModalOpen;
  }, [isModalOpen]);

  const verticalFlatListRef = useRef<FlatList>(null);

  // TikTok-grade real-time viewability configuration (triggers mid-gesture at 60% viewport coverage)
  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 60,
    waitForInteraction: false,
  }).current;

  const onViewableItemsChanged = useRef(({ viewableItems }: any) => {
    if (viewableItems && viewableItems.length > 0) {
      const primaryItem = viewableItems[0];
      if (primaryItem.isViewable && primaryItem.index !== null && primaryItem.index !== undefined) {
        setActiveReelIndex(primaryItem.index);
      }
    }
  }).current;

  const applyPostsUpdate = useCallback((newPosts: DineInFeedPost[]) => {
    if (isModalOpenRef.current) {
      // Buffer the update so video playback is never shifted or interrupted mid-view
      pendingPostsRef.current = newPosts;
    } else {
      setPosts(newPosts);
      pendingPostsRef.current = null;
    }
  }, []);

  const silentSyncPosts = useCallback(async () => {
    try {
      const res = await api.get('/dine-in-posts/', {
        params: { _t: Date.now() },
        headers: { 'Cache-Control': 'no-cache, no-store' },
      });
      const rawList = extractPostsList(res);
      const activeList = rawList.filter((p: any) => p.is_active);

      if (Array.isArray(rawList)) {
        if (!areReelListsEqual(postsRef.current, activeList)) {
          applyPostsUpdate(activeList);
        }
      }
    } catch (err) {
      if (__DEV__) console.log('[DineInVideoFeed] Silent sync error (suppressed):', (err as any)?.message || err);
    }
  }, [applyPostsUpdate]);

  const fetchPosts = useCallback(async (isInitial = false) => {
    try {
      if (isInitial) setLoading(true);
      const res = await api.get('/dine-in-posts/', {
        params: { _t: Date.now() },
        headers: { 'Cache-Control': 'no-cache, no-store' },
      });
      const rawList = extractPostsList(res);
      const activeList = rawList.filter((p: any) => p.is_active);
      if (Array.isArray(rawList)) {
        if (!areReelListsEqual(postsRef.current, activeList)) {
          applyPostsUpdate(activeList);
        }
      }
      setIsFetched(true);
    } catch (err) {
      if (__DEV__) console.log('[DineInVideoFeed] Error fetching reels:', (err as any)?.message || err);
      setIsFetched(true);
      if (postsRef.current.length === 0) {
        setPosts(FALLBACK_DINE_IN_POSTS);
      }
    } finally {
      if (isInitial) setLoading(false);
    }
  }, [applyPostsUpdate]);

  useEffect(() => {
    fetchPosts(!isFetched);
  }, [fetchPosts, refreshTrigger]);

  // Foreground Resume Listener: immediately revalidate when app becomes active
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active') {
        silentSyncPosts();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [silentSyncPosts]);

  // 25-second silent polling interval when Home tab is actively focused
  useEffect(() => {
    if (!isFocused) return;
    const interval = setInterval(() => {
      silentSyncPosts();
    }, 25000);
    return () => clearInterval(interval);
  }, [isFocused, silentSyncPosts]);

  const handleOpenPlayer = (index: number) => {
    setActiveReelIndex(index);
    setIsModalOpen(true);
    isModalOpenRef.current = true;
    StatusBar.setBarStyle('light-content', true);
  };

  const handleClosePlayer = () => {
    setIsModalOpen(false);
    isModalOpenRef.current = false;
    StatusBar.setBarStyle('dark-content', true);
    if (Platform.OS === 'android') {
      StatusBar.setBackgroundColor(COLORS.light, true);
      StatusBar.setTranslucent(false);
    }
    // Smoothly apply buffered posts if any changes occurred while watching
    if (pendingPostsRef.current !== null) {
      setPosts(pendingPostsRef.current);
      pendingPostsRef.current = null;
    }
  };

  const handleExploreStorefront = useCallback((post: DineInFeedPost) => {
    const slug = resolveBrandSlug(post);
    setIsModalOpen(false);
    isModalOpenRef.current = false;
    if (pendingPostsRef.current !== null) {
      setPosts(pendingPostsRef.current);
      pendingPostsRef.current = null;
    }
    if (onSelectRestaurant) {
      onSelectRestaurant(slug);
    }
  }, [onSelectRestaurant]);

  const handleAddToCart = useCallback((post: DineInFeedPost) => {
    const item = post.linked_item_details;
    if (!item || !item.is_available) return;

    dispatch(
      addItemToCart({
        restaurantId: post.restaurant,
        item: {
          id: item.id,
          name: item.name,
          price: Number(item.price),
          quantity: 1,
          image: item.image || undefined,
        },
      })
    );

    setAddedItemMap((prev) => ({ ...prev, [post.id]: true }));
    setTimeout(() => {
      setAddedItemMap((prev) => ({ ...prev, [post.id]: false }));
    }, 2200);
  }, [dispatch]);

  const renderReelItem = useCallback(
    ({ item, index }: { item: DineInFeedPost; index: number }) => {
      const isWithinWindow = Math.abs(index - activeReelIndex) <= 1 && isModalOpen;
      const isCurrentlyPlaying = index === activeReelIndex && isModalOpen;
      return (
        <ReelSlide
          item={item}
          index={index}
          isActive={isCurrentlyPlaying}
          isWithinWindow={isWithinWindow}
          isMuted={isMuted}
          isItemAdded={Boolean(addedItemMap[item.id])}
          containerHeight={containerHeight}
          onAddToCart={handleAddToCart}
          onExploreStorefront={handleExploreStorefront}
        />
      );
    },
    [activeReelIndex, isModalOpen, isMuted, addedItemMap, containerHeight, handleAddToCart, handleExploreStorefront]
  );

  if (isFetched && posts.length === 0 && !loading) {
    return null;
  }

  const displayedPosts = posts;

  return (
    <View style={styles.container}>
      {/* Entry Point Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionTitle}>Crave & Watch 🔥</Text>
            <View style={styles.livePulsePill}>
              <View style={styles.livePulseDot} />
              <Text style={styles.livePulseText}>LIVE REELS</Text>
            </View>
          </View>
          <Text style={styles.sectionSubtitle}>
            Real kitchen vibes & sizzling dishes
          </Text>
        </View>
      </View>

      {/* 9:16 Horizontal Carousel */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        decelerationRate="fast"
      >
        {displayedPosts.map((post, idx) => {
          const hasLinkedItem = Boolean(post.linked_item_details);

          return (
            <TouchableOpacity
              key={post.id}
              activeOpacity={0.88}
              style={styles.previewCard}
              onPress={() => handleOpenPlayer(idx)}
            >
              {/* Card Background / Video Thumbnail */}
              <View style={styles.previewMediaWrap}>
                {post.thumbnail_url ? (
                  <Image source={{ uri: post.thumbnail_url }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                ) : (
                  <LinearGradient
                    colors={['#1F2937', '#111827', '#0F172A']}
                    style={StyleSheet.absoluteFill}
                  />
                )}

                {/* Subtle dark gradient overlay for text readability */}
                <LinearGradient
                  colors={['rgba(0,0,0,0.4)', 'transparent', 'rgba(0,0,0,0.85)']}
                  locations={[0, 0.45, 1]}
                  style={StyleSheet.absoluteFill}
                />
              </View>

              {/* Card Top: Brand Badge & REEL Pill */}
              <View style={styles.cardTopBar}>
                <View style={styles.cardBrandPill}>
                  {post.restaurant_logo ? (
                    <Image source={{ uri: post.restaurant_logo }} style={styles.cardBrandLogo} />
                  ) : (
                    <Text style={styles.cardBrandEmoji}>🍽️</Text>
                  )}
                  <Text style={styles.cardBrandText} numberOfLines={1}>
                    {post.restaurant_name}
                  </Text>
                </View>
                <View style={styles.reelTag}>
                  <Text style={styles.reelTagText}>REEL</Text>
                </View>
              </View>

              {/* Center Play Icon Indicator */}
              <View style={styles.centerPlayIcon}>
                <View style={styles.playIconBubble}>
                  <Ionicons name="play" size={16} color="#FFFFFF" style={{ marginLeft: 2 }} />
                </View>
              </View>

              {/* Card Bottom: Caption & Price Pill */}
              <View style={styles.cardBottomBar}>
                <Text style={styles.cardTitle} numberOfLines={2}>
                  {post.title}
                </Text>
                {hasLinkedItem && (
                  <View style={styles.cardPriceRow}>
                    <Text style={styles.cardPriceText}>
                      Rs. {Number(post.linked_item_details!.price).toLocaleString()}
                    </Text>
                    <Ionicons name="arrow-forward-circle" size={14} color="#FBBF24" />
                  </View>
                )}
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Full-Screen Vertical Swipeable TikTok / Reels Player Modal */}
      <Modal
        visible={isModalOpen}
        animationType="slide"
        statusBarTranslucent={true}
        onRequestClose={handleClosePlayer}
      >
        <StatusBar barStyle="light-content" backgroundColor="transparent" translucent={true} />
        <View
          style={styles.modalBackdrop}
          onLayout={(e) => {
            const h = e.nativeEvent.layout.height;
            if (h > 0 && Math.abs(h - containerHeight) > 1) {
              setContainerHeight(h);
            }
          }}
        >
          {/* Top Bar: Single Fixed Header Overlay (Zero Duplication) */}
          <SafeAreaView style={styles.modalTopBarFixed} pointerEvents="box-none">
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={handleClosePlayer}
              style={styles.modalIconBtn}
            >
              <Ionicons name="close" size={24} color="#FFFFFF" />
            </TouchableOpacity>

            <View style={styles.modalBrandBadge}>
              <Text style={styles.modalBrandBadgeText}>Crave & Watch 🔥</Text>
            </View>

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setIsMuted((prev) => !prev)}
              style={styles.modalIconBtn}
            >
              <Ionicons
                name={isMuted ? 'volume-mute' : 'volume-high'}
                size={22}
                color="#FFFFFF"
              />
            </TouchableOpacity>
          </SafeAreaView>

          <FlatList
            ref={verticalFlatListRef}
            data={displayedPosts}
            keyExtractor={(item) => String(item.id)}
            pagingEnabled={Platform.OS === 'android'}
            snapToInterval={containerHeight}
            snapToAlignment="start"
            decelerationRate="fast"
            disableIntervalMomentum={true}
            bounces={false}
            overScrollMode="never"
            showsVerticalScrollIndicator={false}
            showsHorizontalScrollIndicator={false}
            initialScrollIndex={activeReelIndex}
            onScrollToIndexFailed={() => {}}
            windowSize={3}
            initialNumToRender={2}
            maxToRenderPerBatch={2}
            removeClippedSubviews={Platform.OS === 'android'}
            viewabilityConfig={viewabilityConfig}
            onViewableItemsChanged={onViewableItemsChanged}
            getItemLayout={(_, index) => ({
              length: containerHeight,
              offset: containerHeight * index,
              index,
            })}
            renderItem={renderReelItem}
          />
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 14,
  },
  headerRow: {
    paddingHorizontal: SPACING.md,
    marginBottom: 10,
  },
  headerLeft: {
    flex: 1,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.dark,
    letterSpacing: -0.3,
  },
  livePulsePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    gap: 5,
  },
  livePulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#DC2626',
  },
  livePulseText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#DC2626',
    letterSpacing: 0.5,
  },
  sectionSubtitle: {
    fontSize: 12,
    color: COLORS.gray,
    fontWeight: '500',
    marginTop: 2,
  },
  scrollContent: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 4,
    gap: 12,
  },
  previewCard: {
    width: PREVIEW_WIDTH,
    height: PREVIEW_HEIGHT,
    borderRadius: 18,
    backgroundColor: '#0F172A',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...SHADOWS.medium,
  },
  previewMediaWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  cardTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 8,
    zIndex: 10,
  },
  cardBrandPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    borderRadius: 12,
    paddingHorizontal: 6,
    paddingVertical: 3,
    maxWidth: 95,
  },
  cardBrandLogo: {
    width: 14,
    height: 14,
    borderRadius: 7,
    marginRight: 4,
  },
  cardBrandEmoji: {
    fontSize: 10,
    marginRight: 4,
  },
  cardBrandText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  reelTag: {
    backgroundColor: 'rgba(239, 68, 68, 0.9)',
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  reelTagText: {
    fontSize: 8,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  centerPlayIcon: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5,
  },
  playIconBubble: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBottomBar: {
    padding: 10,
    zIndex: 10,
  },
  cardTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
    lineHeight: 16,
  },
  cardPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  cardPriceText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FBBF24',
  },

  // Modal Full Screen Styles
  modalBackdrop: {
    flex: 1,
    backgroundColor: '#000000',
  },
  fullScreenReelPage: {
    width: SCREEN_WIDTH,
    height: SCREEN_HEIGHT,
    backgroundColor: '#000000',
    position: 'relative',
    overflow: 'hidden',
  },
  modalTopBarFixed: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 8 : 12,
    zIndex: 100,
    elevation: 10,
  },
  modalTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 8 : 12,
    zIndex: 20,
  },
  modalIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBrandBadge: {
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  modalBrandBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  modalBottomArea: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingBottom: Platform.OS === 'ios' ? 24 : 16,
    zIndex: 30,
  },
  modalBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  modalBrandLogo: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  modalBrandLogoFallback: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#374151',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBrandName: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  modalBranchName: {
    fontSize: 11,
    color: '#E5E7EB',
    fontWeight: '500',
  },
  modalReelTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
    marginBottom: 4,
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  modalReelCaption: {
    fontSize: 13,
    color: '#D1D5DB',
    lineHeight: 18,
    marginBottom: 10,
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  modalDishCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderRadius: 14,
    padding: 8,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  modalDishImg: {
    width: 44,
    height: 44,
    borderRadius: 8,
  },
  modalDishName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  modalDishPrice: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FBBF24',
    marginTop: 2,
  },
  modalAddToCartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#BE123C',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    gap: 4,
  },
  modalAddToCartText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  modalOrderNowCTA: {
    borderRadius: 14,
    overflow: 'hidden',
    ...SHADOWS.medium,
  },
  modalOrderNowGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    gap: 8,
  },
  modalOrderNowText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
});
