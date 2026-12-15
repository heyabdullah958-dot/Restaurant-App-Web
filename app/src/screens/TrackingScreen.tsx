import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  Animated,
  Easing,
  Dimensions,
  Linking,
  TextInput,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSelector, useDispatch } from 'react-redux';
import { useRoute, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api, { safeGetItem } from '../services/api';
import { addInAppNotification } from '../services/inAppNotificationService';
import { RootState, AppDispatch } from '../store';
import { fetchOrderDetails, fetchGuestOrderStatus, fetchOrderTrack, clearCurrentOrder, markOrderReviewed } from '../store/orderSlice';
import { COLORS, SPACING, SHADOWS, FONTS } from '../theme';
import { SkeletonBox, TrackingStatusSkeleton } from '../components/SkeletonLoader';

const { width } = Dimensions.get('window');

const DELIVERY_STEPS = [
  { key: 'received', label: 'Received', icon: 'receipt-outline', desc: 'We have received your order' },
  { key: 'preparing', label: 'Preparing', icon: 'restaurant-outline', desc: 'Kitchen is preparing your fresh meal' },
  { key: 'out_for_delivery', label: 'Out for Delivery', icon: 'bicycle-outline', desc: 'Rider is carrying your hot meal' },
  { key: 'delivered', label: 'Delivered', icon: 'home-outline', desc: 'Order delivered. Bon appétit!' },
];

const PICKUP_STEPS = [
  { key: 'received', label: 'Received', icon: 'receipt-outline', desc: 'We have received your order' },
  { key: 'preparing', label: 'Preparing', icon: 'restaurant-outline', desc: 'Kitchen is preparing your order' },
  { key: 'out_for_delivery', label: 'Ready for Pickup', icon: 'bag-check-outline', desc: 'Packed and waiting at the counter' },
  { key: 'delivered', label: 'Picked Up', icon: 'checkmark-circle-outline', desc: 'Order collected. Enjoy your meal!' },
];

const normalizeOrderKey = (val: any): string =>
  String(val ?? '').replace(/^#/, '').trim().toLowerCase();

const orderMatchesTarget = (order: any, targetId: number | string | null | undefined): boolean => {
  if (!order || targetId === null || targetId === undefined || targetId === '') return false;
  const target = normalizeOrderKey(targetId);
  if (!target) return false;
  if (normalizeOrderKey(order.id) === target) return true;
  if (order.display_order_id && normalizeOrderKey(order.display_order_id) === target) return true;
  return false;
};

const getCleanSpecialNotes = (specialNotes?: string, selectedOptions?: any[]): string => {
  const raw = (specialNotes || '').trim();
  if (!raw) return '';
  if (Array.isArray(selectedOptions) && selectedOptions.length > 0) {
    const legacyFormatted = selectedOptions
      .map((opt: any) => `${opt?.name || 'Option'} (+Rs. ${opt?.price_modifier || 0})`)
      .join(', ')
      .trim();
    const normRaw = raw.replace(/\s+/g, ' ').toLowerCase();
    const normLegacy = legacyFormatted.replace(/\s+/g, ' ').toLowerCase();
    if (normRaw === normLegacy) return '';
  }
  return raw;
};

export default function TrackingScreen() {
  const dispatch = useDispatch<AppDispatch>();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();

  // Retrieve orderId from navigation params or default to activeOrder from store
  const { activeOrder, currentOrder, myOrders, loading, error } = useSelector((state: RootState) => state.order);
  const { restaurants } = useSelector((state: RootState) => state.restaurant);
  
  const initialOrderId = route.params?.orderId || route.params?.id || activeOrder?.id;
  const initialToken = route.params?.trackingToken || route.params?.token || route.params?.tracking_token;
  const passedInitialOrder = route.params?.initialOrder || null;

  const [effectiveOrderId, setEffectiveOrderId] = useState<number | string | null>(
    initialOrderId || passedInitialOrder?.id || null
  );
  const [effectiveToken, setEffectiveToken] = useState<string | null>(
    initialToken || passedInitialOrder?.tracking_token || null
  );
  const [isResolvingCredentials, setIsResolvingCredentials] = useState<boolean>(
    () => !Boolean(initialOrderId || initialToken || passedInitialOrder)
  );
  const [isInitialFetching, setIsInitialFetching] = useState<boolean>(false);

  // Review prompt state
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState<string>('');
  const [hasSubmittedReview, setHasSubmittedReview] = useState<boolean>(false);
  const [isSubmittingReview, setIsSubmittingReview] = useState<boolean>(false);

  // Strict per-order monotonic step & status tracking refs (prevents cross-order state leaks)
  const maxStepByOrderRef = React.useRef<Record<string, number>>({});
  const lastTrackedStatusByOrderRef = React.useRef<Record<string, string>>({});

  const cachedListOrder = useMemo(() => {
    if (!effectiveOrderId || !Array.isArray(myOrders)) return null;
    return myOrders.find((o: any) => orderMatchesTarget(o, effectiveOrderId)) || null;
  }, [myOrders, effectiveOrderId]);

  // Seed from live currentOrder, Redux order cache, or passed params so Track Order opens without skeleton stall
  const trackedOrder = useMemo(() => {
    if (currentOrder) {
      if (effectiveOrderId) {
        if (orderMatchesTarget(currentOrder, effectiveOrderId)) return currentOrder;
      } else if (effectiveToken) {
        return currentOrder;
      }
    }
    if (cachedListOrder) return cachedListOrder;
    if (passedInitialOrder) {
      if (!effectiveOrderId || orderMatchesTarget(passedInitialOrder, effectiveOrderId)) {
        return passedInitialOrder;
      }
    }
    return null;
  }, [currentOrder, cachedListOrder, passedInitialOrder, effectiveOrderId, effectiveToken]);

  // Robust async credential resolver across SecureStore/AsyncStorage keys & route params
  useEffect(() => {
    let isMounted = true;
    async function resolveCredentials() {
      if (!route.params?.orderId && !route.params?.id && !route.params?.initialOrder && !activeOrder?.id) {
        setIsResolvingCredentials(true);
      }
      const explicitId: any = route.params?.orderId || route.params?.id || null;
      let targetId: any = explicitId || activeOrder?.id || null;
      let targetToken: string | null = route.params?.trackingToken || route.params?.token || route.params?.tracking_token || null;

      try {
        const asyncKeys = explicitId
          ? ['@getfood_active_guest_order']
          : ['@getfood_active_guest_order', 'foodsphere_guest_active_order_id'];

        const [results, initialOrderToken, secureGuestToken] = await Promise.all([
          AsyncStorage.multiGet(asyncKeys),
          targetId && !targetToken ? safeGetItem(`order_token_${targetId}`) : Promise.resolve(null),
          !explicitId && !targetToken ? safeGetItem('guest_tracking_token') : Promise.resolve(null),
        ]);

        const storageMap: Record<string, string | null> = {};
        results.forEach(([key, val]: [string, string | null]) => { storageMap[key] = val; });

        if (targetId && !targetToken && initialOrderToken) {
          targetToken = initialOrderToken;
        }

        if (explicitId) {
          // Only reuse stored guest token if it actually belongs to this explicit targetId
          const raw = storageMap['@getfood_active_guest_order'];
          if (raw && !targetToken) {
            try {
              const parsed = JSON.parse(raw);
              if (orderMatchesTarget({ id: parsed?.orderId || parsed?.id, display_order_id: parsed?.displayOrderId }, explicitId)) {
                const matchedId = parsed?.orderId || parsed?.id;
                const matchedDisplayId = parsed?.displayOrderId;
                targetToken =
                  (matchedId ? await safeGetItem(`order_token_${matchedId}`) : null) ||
                  (matchedDisplayId ? await safeGetItem(`order_token_${matchedDisplayId}`) : null) ||
                  parsed?.trackingToken ||
                  parsed?.tracking_token ||
                  null;
              }
            } catch (e) {}
          }
        } else {
          if (!targetId || !targetToken) {
            const raw = storageMap['@getfood_active_guest_order'];
            if (raw) {
              try {
                const parsed = JSON.parse(raw);
                if (!targetId && (parsed?.orderId || parsed?.id)) {
                  targetId = parsed.orderId || parsed.id;
                }
                if (!targetToken && (parsed?.trackingToken || parsed?.tracking_token)) {
                  targetToken = parsed.trackingToken || parsed.tracking_token;
                }
              } catch (e) {}
            }
          }
          if (!targetId && storageMap['foodsphere_guest_active_order_id']) {
            targetId = storageMap['foodsphere_guest_active_order_id'];
          }
          if (targetId && !targetToken) {
            targetToken = await safeGetItem(`order_token_${targetId}`);
          }
          if (!targetToken && secureGuestToken) {
            targetToken = secureGuestToken;
          }
        }
      } catch (e) {}

      if (isMounted) {
        setEffectiveOrderId(targetId || null);
        setEffectiveToken(targetToken || null);
        setIsResolvingCredentials(false);
      }
    }

    resolveCredentials();
    return () => { isMounted = false; };
  }, [route.params?.orderId, route.params?.id, route.params?.trackingToken, route.params?.token, route.params?.tracking_token, activeOrder?.id]);

  // Reset & hydrate review state strictly for the active target order
  useEffect(() => {
    setHasSubmittedReview(false);
    setReviewRating(5);
    setReviewComment('');

    const keysToCheck = [
      trackedOrder?.id ? `reviewed_order_${trackedOrder.id}` : '',
      trackedOrder?.display_order_id ? `reviewed_order_${trackedOrder.display_order_id}` : '',
      effectiveOrderId ? `reviewed_order_${effectiveOrderId}` : '',
    ].filter(Boolean);

    if (keysToCheck.length > 0) {
      AsyncStorage.multiGet(Array.from(new Set(keysToCheck)))
        .then((pairs) => {
          if (pairs.some(([, val]) => val === 'true')) {
            setHasSubmittedReview(true);
          }
        })
        .catch(() => {});
    }
  }, [trackedOrder?.id, trackedOrder?.display_order_id, effectiveOrderId]);

  const isOrderReviewed = Boolean(
    trackedOrder?.has_reviewed ||
      cachedListOrder?.has_reviewed ||
      hasSubmittedReview
  );
  const displayedReviewRating = Number(
    trackedOrder?.review_rating || cachedListOrder?.review_rating || reviewRating || 5
  );

  const handleSubmitReview = async () => {
    const targetOrderId = trackedOrder?.id || effectiveOrderId;
    if (!targetOrderId || !trackedOrder) return;
    setIsSubmittingReview(true);
    try {
      const restId = trackedOrder.restaurant?.id || trackedOrder.restaurant;
      await api.post(`/restaurants/${restId}/reviews/`, {
        order: targetOrderId,
        rating: reviewRating,
        comment: reviewComment.trim(),
        restaurant: restId,
      });
      await AsyncStorage.setItem(`reviewed_order_${targetOrderId}`, 'true');
      if (trackedOrder.display_order_id) {
        await AsyncStorage.setItem(`reviewed_order_${trackedOrder.display_order_id}`, 'true');
      }
      setHasSubmittedReview(true);
      dispatch(
        markOrderReviewed({
          orderId: targetOrderId,
          displayOrderId: trackedOrder.display_order_id,
          rating: reviewRating,
          comment: reviewComment.trim(),
        })
      );
      Alert.alert('Review Submitted', 'Thank you for your feedback!');
    } catch (e: any) {
      let errMsg = 'Unable to submit review right now. Please try again.';
      const d = e.response?.data;
      if (d) {
        errMsg = d.restaurant?.[0] || d.order?.[0] || d.detail || d.non_field_errors?.[0] || errMsg;
      }
      if (typeof errMsg === 'string' && errMsg.toLowerCase().includes('already reviewed')) {
        await AsyncStorage.setItem(`reviewed_order_${targetOrderId}`, 'true');
        if (trackedOrder.display_order_id) {
          await AsyncStorage.setItem(`reviewed_order_${trackedOrder.display_order_id}`, 'true');
        }
        setHasSubmittedReview(true);
        dispatch(
          markOrderReviewed({
            orderId: targetOrderId,
            displayOrderId: trackedOrder.display_order_id,
            rating: reviewRating,
          })
        );
        return;
      }
      if (e.response?.status === 401) {
        errMsg = 'Please sign in to submit a review for your meal.';
      }
      Alert.alert('Review Error', String(errMsg));
    } finally {
      setIsSubmittingReview(false);
    }
  };

  // Determine current active step strictly scoped to trackedOrder.id
  const activeStep = useMemo(() => {
    if (!trackedOrder) return 0;
    const orderKey = String(trackedOrder.id || effectiveOrderId || '');
    const status = trackedOrder.status?.toLowerCase();
    if (status === 'cancelled') {
      if (orderKey) maxStepByOrderRef.current[orderKey] = -1;
      return -1;
    }
    let step = 0;
    if (status === 'received' || status === 'pending' || status === 'accepted') step = 0;
    else if (status === 'preparing') step = 1;
    else if (status === 'out_for_delivery' || status === 'out for delivery') step = 2;
    else if (status === 'delivered') step = 4; // All 4 steps completed

    const prevMax = maxStepByOrderRef.current[orderKey] ?? 0;
    if (step > prevMax) {
      maxStepByOrderRef.current[orderKey] = step;
    }
    return maxStepByOrderRef.current[orderKey] ?? step;
  }, [trackedOrder, effectiveOrderId]);

  // Animation Values
  const pulseAnim = React.useRef(new Animated.Value(1)).current;
  const driveAnim = React.useRef(new Animated.Value(0)).current;
  const bounceAnim = React.useRef(new Animated.Value(0)).current;
  const steamAnim = React.useRef(new Animated.Value(0)).current;

  // Animation Side Effects
  useEffect(() => {
    // 1. Radar Pulse (for Received / Pending)
    if (activeStep === 0) {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.3,
            duration: 1200,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 1200,
            useNativeDriver: true,
          }),
        ])
      ).start();
    }

    // 2. Chef Pot Steam & Bounce (for Preparing)
    if (activeStep === 1) {
      Animated.loop(
        Animated.parallel([
          Animated.sequence([
            Animated.timing(steamAnim, {
              toValue: 1,
              duration: 1500,
              useNativeDriver: true,
            }),
            Animated.timing(steamAnim, {
              toValue: 0,
              duration: 0,
              useNativeDriver: true,
            }),
          ]),
          Animated.sequence([
            Animated.timing(bounceAnim, {
              toValue: -8,
              duration: 400,
              easing: Easing.quad,
              useNativeDriver: true,
            }),
            Animated.timing(bounceAnim, {
              toValue: 0,
              duration: 400,
              easing: Easing.quad,
              useNativeDriver: true,
            }),
          ])
        ])
      ).start();
    }

    // 3. Scooter Drive (for Out for Delivery - continuously visible smooth cruise)
    if (activeStep === 2) {
      Animated.loop(
        Animated.sequence([
          Animated.timing(driveAnim, {
            toValue: 1,
            duration: 1800,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(driveAnim, {
            toValue: 0,
            duration: 1800,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ])
      ).start();
    }

    // 4. Success Pop (for Delivered)
    if (activeStep === 4) {
      bounceAnim.setValue(0);
      Animated.spring(bounceAnim, {
        toValue: 1,
        friction: 4,
        tension: 40,
        useNativeDriver: true,
      }).start();
    }

    return () => {
      pulseAnim.setValue(1);
      driveAnim.setValue(0);
      bounceAnim.setValue(0);
      steamAnim.setValue(0);
    };
  }, [activeStep]);

  const isPickup = trackedOrder?.order_type === 'PICKUP' || trackedOrder?.order_type === 'TAKEAWAY';
  const currentSteps = isPickup ? PICKUP_STEPS : DELIVERY_STEPS;

  const renderStatusAnimation = () => {
    // 0. CANCELLED STAGE
    if (activeStep === -1) {
      return (
        <View style={[styles.animCard, { borderColor: COLORS.danger, borderWidth: 1, backgroundColor: '#fff5f5' }]}>
          <View style={[styles.animIconBg, { backgroundColor: '#fee2e2' }]}>
            <Ionicons name="close-circle" size={40} color={COLORS.danger} />
          </View>
          <Text style={[styles.animTitle, { color: COLORS.danger }]}>Order Cancelled</Text>
          <Text style={[styles.animDesc, { color: COLORS.dark, fontWeight: '500' }]}>
            {trackedOrder?.cancellation_reason 
              ? `Reason: ${trackedOrder.cancellation_reason}` 
              : 'This order was cancelled by the branch manager or system.'}
          </Text>
        </View>
      );
    }

    // 1. RECEIVED STAGE
    if (activeStep === 0) {
      return (
        <View style={styles.animCard}>
          <View style={styles.radarContainer}>
            <Animated.View style={[styles.radarRing, { transform: [{ scale: pulseAnim }] }]} />
            <Animated.View style={[styles.radarRingOuter, { transform: [{ scale: Animated.multiply(pulseAnim, 1.2) }] }]} />
            <View style={styles.animIconBg}>
              <Ionicons name="receipt-outline" size={40} color={COLORS.primary} />
            </View>
          </View>
          <Text style={styles.animTitle}>Order Accepted!</Text>
          <Text style={styles.animDesc}>The kitchen is reviewing your order details...</Text>
        </View>
      );
    }

    // 2. PREPARING STAGE
    if (activeStep === 1) {
      const steamY = steamAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [0, -25],
      });
      const steamOpacity = steamAnim.interpolate({
        inputRange: [0, 0.5, 1],
        outputRange: [0, 0.8, 0],
      });

      return (
        <View style={styles.animCard}>
          <View style={styles.preparingContainer}>
            {/* Animated Steam */}
            <Animated.View style={[styles.steamLine, { transform: [{ translateY: steamY }], opacity: steamOpacity, left: '42%' }]} />
            <Animated.View style={[styles.steamLine, { transform: [{ translateY: steamY }], opacity: steamOpacity, left: '50%' }]} />
            <Animated.View style={[styles.steamLine, { transform: [{ translateY: steamY }], opacity: steamOpacity, left: '58%' }]} />

            <Animated.View style={[styles.animIconBg, { transform: [{ translateY: bounceAnim }] }]}>
              <Ionicons name="restaurant-outline" size={40} color={COLORS.primary} />
            </Animated.View>
          </View>
          <Text style={styles.animTitle}>Kitchen is Cooking!</Text>
          <Text style={styles.animDesc}>Chef is preparing your fresh meal with top secret ingredients...</Text>
        </View>
      );
    }

    // 3. OUT FOR DELIVERY / READY FOR PICKUP
    if (activeStep === 2) {
      if (isPickup) {
        return (
          <View style={styles.animCard}>
            <View style={[styles.animIconBg, { backgroundColor: '#FEF3C7' }]}>
              <Ionicons name="bag-check" size={40} color="#D97706" />
            </View>
            <Text style={[styles.animTitle, { color: '#B45309' }]}>Order Ready for Pickup!</Text>
            <Text style={styles.animDesc}>Your meal is freshly packed and waiting for you at the counter.</Text>
          </View>
        );
      }

      const driveX = driveAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [-24, 24],
      });
      const bobY = driveAnim.interpolate({
        inputRange: [0, 0.25, 0.5, 0.75, 1],
        outputRange: [0, -3, 0, -2, 0],
      });

      return (
        <View style={styles.animCard}>
          <View style={styles.roadContainer}>
            <Animated.View style={[styles.riderHeroWrap, { transform: [{ translateX: driveX }, { translateY: bobY }] }]}>
              <View style={styles.speedStreaks}>
                <View style={[styles.speedStreak, { width: 16 }]} />
                <View style={[styles.speedStreak, { width: 10 }]} />
                <View style={[styles.speedStreak, { width: 14 }]} />
              </View>
              <View style={styles.riderHeroCircle}>
                <Ionicons name="bicycle" size={32} color={COLORS.primary} />
              </View>
            </Animated.View>
            <View style={styles.roadLine} />
            <View style={styles.roadDashesContainer}>
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <View key={i} style={styles.roadDash} />
              ))}
            </View>
          </View>
          <Text style={styles.animTitle}>Rider is on the Way!</Text>
          <Text style={styles.animDesc}>Rider is speeding through traffic to deliver your food piping hot...</Text>
        </View>
      );
    }

    // 4. DELIVERED STAGE (SUCCESS STAGE)
    if (activeStep === 4) {
      const successScale = bounceAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [0.3, 1],
      });

      return (
        <View style={styles.animCard}>
          <Animated.View style={[styles.animIconBg, { backgroundColor: COLORS.success, transform: [{ scale: successScale }] }]}>
            <Ionicons name="checkmark" size={32} color={COLORS.white} />
          </Animated.View>
          <Text style={[styles.animTitle, { color: COLORS.success }]}>
            {isPickup ? 'Order Picked Up!' : 'Order Delivered!'}
          </Text>
          <Text style={styles.animDesc}>
            {isPickup ? 'Thank you for collecting your order. Enjoy your fresh meal!' : 'Bon appétit! We hope you love your delicious meal.'}
          </Text>
        </View>
      );
    }

    return null;
  };

  const fetchLiveTrack = React.useCallback(async () => {
    if (isResolvingCredentials) return;
    if (effectiveOrderId || effectiveToken) {
      if (!trackedOrder) setIsInitialFetching(true);
      try {
        await dispatch(fetchOrderTrack({ 
          orderId: effectiveOrderId ? (isNaN(Number(effectiveOrderId)) ? (effectiveOrderId as any) : Number(effectiveOrderId)) : undefined, 
          token: effectiveToken || undefined 
        }));
      } finally {
        setIsInitialFetching(false);
      }
    }
  }, [dispatch, isResolvingCredentials, effectiveOrderId, effectiveToken, trackedOrder]);

  // Fetch order details on mount or ID/token resolution
  useEffect(() => {
    if (!isResolvingCredentials && (effectiveOrderId || effectiveToken)) {
      fetchLiveTrack();
    }

    return () => {
      dispatch(clearCurrentOrder());
    };
  }, [isResolvingCredentials, effectiveOrderId, effectiveToken, dispatch]);

  // Set up polling (refreshes order status every 8 seconds while active, retaining instant manual pull-to-refresh)
  useEffect(() => {
    const status = trackedOrder?.status?.toLowerCase();
    if (isResolvingCredentials || (!effectiveOrderId && !effectiveToken) || status === 'delivered' || status === 'cancelled') {
      return;
    }

    const interval = setInterval(() => {
      fetchLiveTrack();
    }, 8000);

    return () => clearInterval(interval);
  }, [fetchLiveTrack, isResolvingCredentials, effectiveOrderId, effectiveToken, trackedOrder?.status]);

  const onRefresh = React.useCallback(() => {
    fetchLiveTrack();
  }, [fetchLiveTrack]);

  // Look up restaurant name from trackedOrder or restaurant list
  const restaurantName = useMemo(() => {
    if (!trackedOrder) {
      return cachedListOrder?.restaurant_name || 'Restaurant';
    }
    const restId = trackedOrder.restaurant?.id || trackedOrder.restaurant;
    const restObj = restaurants.find((r) => r.id === restId);
    return restObj?.name || trackedOrder.restaurant_name || trackedOrder.restaurant?.name || 'Restaurant';
  }, [trackedOrder, cachedListOrder, restaurants]);

  // Resolve real pickup branch name, address & phone (NEVER customer home address on Pickup)
  const pickupOutletInfo = useMemo(() => {
    if (!trackedOrder) return { branchName: '', branchAddress: '', branchPhone: '' };
    const restId = trackedOrder.restaurant?.id || trackedOrder.restaurant;
    const restObj = restaurants.find((r) => r.id === restId);
    const branchId = trackedOrder.branch_id || trackedOrder.branch?.id || (typeof trackedOrder.branch === 'number' ? trackedOrder.branch : null);
    const branchNameRaw = trackedOrder.branch_name || trackedOrder.branch?.name || '';
    const matchedBranch = Array.isArray(restObj?.branches)
      ? restObj.branches.find(
          (b: any) =>
            (branchId && Number(b.id) === Number(branchId)) ||
            (branchNameRaw && b.name?.toLowerCase() === branchNameRaw.toLowerCase())
        )
      : null;

    const branchName = branchNameRaw || matchedBranch?.name || '';
    const branchAddress =
      trackedOrder.branch_address ||
      trackedOrder.branch?.address ||
      matchedBranch?.address ||
      (branchName ? `${branchName} Branch — ${restaurantName}` : `${restaurantName} Outlet`);
    const branchPhone = trackedOrder.branch_phone || trackedOrder.branch?.phone || matchedBranch?.phone || '';

    return { branchName, branchAddress, branchPhone };
  }, [trackedOrder, restaurants, restaurantName]);

  // Trigger top in-app toast notification on status transitions (strictly keyed per orderId + status)
  useEffect(() => {
    if (!trackedOrder || !trackedOrder.status) return;
    const orderIdNum = Number(trackedOrder.id || 0);
    if (!orderIdNum) return;
    const orderKey = String(orderIdNum);
    const status = trackedOrder.status.toLowerCase();
    const prevStatus = lastTrackedStatusByOrderRef.current[orderKey];
    const orderLabel = trackedOrder.display_order_id || `#${orderIdNum}`;
    const brandName = restaurantName || 'Restaurant';
    const orderIsPickup = trackedOrder.order_type === 'PICKUP' || trackedOrder.order_type === 'TAKEAWAY';

    if (prevStatus && prevStatus !== status) {
      if (status === 'preparing') {
        addInAppNotification({
          title: '👨‍🍳 Kitchen is Cooking!',
          body: `Your order ${orderLabel} from ${brandName} is now being prepared in the kitchen.`,
          type: 'ORDER_STATUS',
          order_id: orderIdNum,
          status_key: status,
          restaurant_name: brandName,
        });
      } else if (status === 'out_for_delivery' || status === 'out for delivery') {
        addInAppNotification({
          title: orderIsPickup ? '🛍️ Order Ready for Pickup!' : '🛵 Your Order is On Its Way!',
          body: orderIsPickup
            ? `Order ${orderLabel} from ${brandName} is packed and waiting at the counter.`
            : `Great news! Order ${orderLabel} from ${brandName} has been handed over to our rider. Tap to track!`,
          type: 'ORDER_STATUS',
          order_id: orderIdNum,
          status_key: 'out_for_delivery',
          restaurant_name: brandName,
        });
      } else if (status === 'delivered') {
        addInAppNotification({
          title: orderIsPickup ? '🛍️ Order Picked Up!' : '🎉 Order Delivered!',
          body: orderIsPickup
            ? `Order ${orderLabel} from ${brandName} has been collected. Enjoy your meal!`
            : `Order ${orderLabel} from ${brandName} was delivered successfully. Enjoy your meal!`,
          type: 'ORDER_STATUS',
          order_id: orderIdNum,
          status_key: status,
          restaurant_name: brandName,
        });
      } else if (status === 'cancelled') {
        addInAppNotification({
          title: '❌ Order Cancelled',
          body: `Order ${orderLabel} from ${brandName} has been cancelled.`,
          type: 'ORDER_STATUS',
          order_id: orderIdNum,
          status_key: status,
          restaurant_name: brandName,
        });
      }
    }
    lastTrackedStatusByOrderRef.current[orderKey] = status;
  }, [trackedOrder?.status, trackedOrder?.id, trackedOrder?.order_type, restaurantName]);

  // Calculate dynamic ETA based on status
  const etaText = useMemo(() => {
    switch (trackedOrder?.status?.toLowerCase()) {
      case 'pending':
        return 'Awaiting Confirmation...';
      case 'received':
        return isPickup ? '20 - 25 mins' : '35 - 45 mins';
      case 'preparing':
        return isPickup ? '10 - 15 mins' : '25 - 35 mins';
      case 'out_for_delivery':
      case 'out for delivery':
        return isPickup ? 'Ready for Pickup 🛍️' : '10 - 15 mins';
      case 'delivered':
        return isPickup ? 'Picked Up 🎉' : 'Delivered 🎉';
      case 'cancelled':
        return 'Cancelled';
      default:
        return isPickup ? '15 - 25 mins' : '30 - 45 mins';
    }
  }, [trackedOrder?.status, isPickup]);

  // Format order date
  const formatDate = (dateStr: string) => {
    if (!dateStr) return '';
    try {
      const date = new Date(dateStr);
      return date.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return dateStr;
    }
  };

  const sanitizedError = useMemo(() => {
    if (!error) return null;
    if (typeof error === 'string' && (error.includes('<html') || error.includes('<!doctype') || error.includes('<h1'))) {
      return 'Order tracking details are currently unavailable. Please refresh or check Order History.';
    }
    return error;
  }, [error]);

  if ((isResolvingCredentials && !trackedOrder) || (!trackedOrder && !sanitizedError && (isInitialFetching || loading || Boolean(effectiveOrderId || effectiveToken)))) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity activeOpacity={0.75} onPress={() => navigation.goBack()} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color={COLORS.dark} />
          </TouchableOpacity>
          <View style={styles.headerTitleContainer}>
             <SkeletonBox width={150} height={24} borderRadius={6} style={{ marginBottom: 4 }} />
             <SkeletonBox width={100} height={16} borderRadius={6} />
          </View>
          <View style={{ width: 40 }} />
        </View>
        <View style={{ padding: 16 }}>
          <TrackingStatusSkeleton />
          <SkeletonBox width="100%" height={120} borderRadius={12} style={{ marginTop: 16 }} />
          <SkeletonBox width="100%" height={250} borderRadius={12} style={{ marginTop: 16 }} />
        </View>
      </SafeAreaView>
    );
  }

  if ((sanitizedError && !trackedOrder) || (!effectiveOrderId && !effectiveToken && !trackedOrder)) {
    return (
      <SafeAreaView style={styles.emptyContainer}>
        <Ionicons name="alert-circle-outline" size={80} color={COLORS.danger} />
        <Text style={styles.errorTitle}>Order Tracking Unavailable</Text>
        <Text style={styles.errorSubtitle}>
          {sanitizedError || "We couldn't find a valid active order to track."}
        </Text>
        <TouchableOpacity activeOpacity={0.75}
          style={styles.actionBtn}
          onPress={() => {
            try {
              navigation.navigate('Main', { screen: 'Orders' });
            } catch (e) {
              try {
                navigation.navigate('Orders');
              } catch (err) {
                navigation.goBack();
              }
            }
          }}
        >
          <Text style={styles.actionBtnText}>Go to Order History</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const rawHeaderOrderId = trackedOrder?.display_order_id || route.params?.displayOrderId || effectiveOrderId;
  const headerOrderLabel = rawHeaderOrderId
    ? (String(rawHeaderOrderId).startsWith('#') || /^[A-Za-z]+-/.test(String(rawHeaderOrderId))
        ? String(rawHeaderOrderId)
        : `#${rawHeaderOrderId}`)
    : '';

  const computedItemsSum = (trackedOrder?.items || []).reduce(
    (sum: number, it: any) =>
      sum + parseFloat(it.total_price || (parseFloat(it.unit_price || 0) * (it.quantity || 1)) || 0),
    0
  );
  const itemsSubtotalNum =
    trackedOrder?.items_subtotal !== undefined && trackedOrder?.items_subtotal !== null
      ? parseFloat(trackedOrder.items_subtotal)
      : computedItemsSum;
  const deliveryFeeNum = parseFloat(trackedOrder?.delivery_fee || 0);
  const totalNum = parseFloat(trackedOrder?.total || 0);
  const loyaltyDiscountNum =
    trackedOrder?.loyalty_discount !== undefined && trackedOrder?.loyalty_discount !== null
      ? parseFloat(trackedOrder.loyalty_discount)
      : 0;
  const couponDiscountNum =
    trackedOrder?.coupon_discount !== undefined && trackedOrder?.coupon_discount !== null
      ? parseFloat(trackedOrder.coupon_discount)
      : Math.max(0, itemsSubtotalNum + deliveryFeeNum - totalNum - loyaltyDiscountNum);
  const flashDiscountNum =
    trackedOrder?.flash_discount !== undefined && trackedOrder?.flash_discount !== null
      ? parseFloat(trackedOrder.flash_discount)
      : Math.max(0, parseFloat(trackedOrder?.subtotal || 0) - itemsSubtotalNum);

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity activeOpacity={0.75} onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.dark} />
        </TouchableOpacity>
        <View style={styles.headerTitleContainer}>
          <Text style={styles.headerTitle}>Order Tracking</Text>
          <Text style={styles.headerSubtitle}>Order {headerOrderLabel}</Text>
        </View>
        <TouchableOpacity activeOpacity={0.75} onPress={onRefresh} style={styles.refreshButton}>
          <Ionicons name="refresh-outline" size={22} color={COLORS.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={onRefresh} colors={[COLORS.primary]} />
        }
      >
        {/* Restaurant banner */}
        <View style={styles.restaurantBanner}>
          <View>
            <Text style={styles.bannerSub}>Order from</Text>
            <Text style={styles.bannerTitle}>{restaurantName}</Text>
          </View>
          <View style={styles.badgeContainer}>
            <Text style={styles.badgeText}>
              {isPickup ? 'PAY AT COUNTER' : (trackedOrder?.payment_method?.toUpperCase() || 'COD')}
            </Text>
          </View>
        </View>

        {/* ETA Card */}
        <View style={styles.mapCard}>
          <View style={styles.mapHeader}>
            <View>
              <Text style={styles.etaLabel}>
                {trackedOrder?.status?.toLowerCase() === 'pending' ? 'STATUS' : isPickup ? 'ESTIMATED PICKUP' : 'ESTIMATED DELIVERY'}
              </Text>
              <Text style={styles.etaTime}>{etaText}</Text>
            </View>
            <Ionicons name="time-outline" size={32} color={COLORS.primary} />
          </View>
        </View>

        {/* Status Animation */}
        {renderStatusAnimation()}

        {/* Rider Contact Card — Only visible for Delivery orders when Out For Delivery or Delivered */}
        {!isPickup && trackedOrder?.rider && (trackedOrder.status?.toLowerCase() === 'out_for_delivery' || trackedOrder.status?.toLowerCase() === 'out for delivery' || trackedOrder.status?.toLowerCase() === 'delivered') && (
          <View style={styles.riderCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
              <View style={styles.riderAvatar}>
                <Ionicons name="person" size={22} color={COLORS.primary} />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={styles.riderTitle}>🛵 Delivery Rider Assigned</Text>
                <Text style={styles.riderName}>{trackedOrder.rider.name || 'Assigned Rider'}</Text>
              </View>
            </View>
            {trackedOrder.rider.phone ? (
              <View style={styles.riderButtons}>
                <TouchableOpacity
                  style={styles.riderCallBtn}
                  onPress={() => Linking.openURL(`tel:${trackedOrder.rider.phone}`)}
                >
                  <Ionicons name="call" size={16} color="#ffffff" />
                  <Text style={styles.riderBtnText}>Call Rider</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.riderWABtn}
                  onPress={() => Linking.openURL(`https://wa.me/${trackedOrder.rider.phone.replace(/^0/, '92').replace(/\+/g, '')}`)}
                >
                  <Ionicons name="logo-whatsapp" size={16} color="#ffffff" />
                  <Text style={styles.riderBtnText}>WhatsApp</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        )}

        {/* Stepper Card */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Order Status</Text>
          
          <View style={styles.stepperContainer}>
            {currentSteps.map((step, index) => {
              const isCompleted = index < activeStep;
              const isActive = index === activeStep;
              const isFuture = index > activeStep;

              return (
                <View key={step.key} style={styles.stepRow}>
                  {/* Left Column: Icon and connecting line */}
                  <View style={styles.stepVisualContainer}>
                    <View
                      style={[
                        styles.stepIconWrapper,
                        isCompleted && styles.stepIconCompleted,
                        isActive && styles.stepIconActive,
                        isFuture && styles.stepIconFuture,
                      ]}
                    >
                      <Ionicons
                        name={step.icon as any}
                        size={20}
                        color={
                          isCompleted || isActive ? COLORS.white : COLORS.gray
                        }
                      />
                    </View>
                    {index < currentSteps.length - 1 && (
                      <View
                        style={[
                          styles.stepConnectorLine,
                          isCompleted && styles.lineCompleted,
                        ]}
                      />
                    )}
                  </View>

                  {/* Right Column: Status Text details */}
                  <View style={styles.stepInfoContainer}>
                    <Text
                      style={[
                        styles.stepLabel,
                        isActive && styles.stepLabelActive,
                        isFuture && styles.stepLabelFuture,
                      ]}
                    >
                      {step.label}
                    </Text>
                    <Text style={styles.stepDesc}>{step.desc}</Text>
                    {isActive && (
                      <View style={styles.liveIndicatorContainer}>
                        <View style={styles.liveDot} />
                        <Text style={styles.liveText}>In Progress</Text>
                      </View>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        </View>

        {/* Delivery or Pickup Outlet Details */}
        {trackedOrder && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{isPickup ? 'Pickup Outlet Information' : 'Delivery Information'}</Text>
            {isPickup ? (
              <>
                {pickupOutletInfo.branchName ? (
                  <View style={styles.infoRow}>
                    <Ionicons name="storefront-outline" size={20} color={COLORS.primary} />
                    <Text style={[styles.infoValueText, { fontWeight: 'bold', color: COLORS.primary }]}>
                      {restaurantName} — {pickupOutletInfo.branchName} Branch
                    </Text>
                  </View>
                ) : null}
                <View style={[styles.infoRow, pickupOutletInfo.branchName ? { marginTop: SPACING.sm } : undefined]}>
                  <Ionicons name="location-outline" size={20} color={COLORS.gray} />
                  <Text style={styles.infoValueText}>{pickupOutletInfo.branchAddress}</Text>
                </View>
                {pickupOutletInfo.branchPhone ? (
                  <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => Linking.openURL(`tel:${pickupOutletInfo.branchPhone}`)}
                    style={[styles.infoRow, { marginTop: SPACING.sm }]}
                  >
                    <Ionicons name="call-outline" size={20} color={COLORS.primary} />
                    <Text style={[styles.infoValueText, { color: COLORS.primary, fontWeight: '600' }]}>
                      Outlet Phone: {pickupOutletInfo.branchPhone}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </>
            ) : (
              <>
                <View style={styles.infoRow}>
                  <Ionicons name="location-outline" size={20} color={COLORS.gray} />
                  <Text style={styles.infoValueText}>{trackedOrder?.delivery_address}</Text>
                </View>
                {pickupOutletInfo.branchName ? (
                  <View style={[styles.infoRow, { marginTop: SPACING.sm }]}>
                    <Ionicons name="storefront-outline" size={20} color={COLORS.primary} />
                    <Text style={[styles.infoValueText, { fontWeight: 'bold', color: COLORS.primary }]}>
                      Branch: {pickupOutletInfo.branchName}
                    </Text>
                  </View>
                ) : null}
              </>
            )}
            {trackedOrder?.special_instructions ? (
              <View style={[styles.infoRow, { marginTop: SPACING.sm }]}>
                <Ionicons name="chatbox-ellipses-outline" size={20} color={COLORS.gray} />
                <Text style={styles.infoValueText}>
                  Note: {trackedOrder.special_instructions}
                </Text>
              </View>
            ) : null}
            <View style={[styles.infoRow, { marginTop: SPACING.sm }]}>
              <Ionicons name="time-outline" size={20} color={COLORS.gray} />
              <Text style={styles.infoValueText}>
                Placed on: {formatDate(trackedOrder?.created_at)}
              </Text>
            </View>
          </View>
        )}

        {/* Order Review Prompt Card */}
        {trackedOrder?.status?.toLowerCase() === 'delivered' && (
          <View style={[styles.card, { backgroundColor: '#f0fdf4', borderColor: '#bbf7d0', borderWidth: 1 }]}>
            <Text style={[styles.cardTitle, { color: '#166534', borderBottomColor: '#bbf7d0' }]}>
              ⭐ Rate Your Meal Experience
            </Text>
            {isOrderReviewed ? (
              <View style={{ alignItems: 'center', paddingVertical: 12 }}>
                <Ionicons name="checkmark-circle" size={36} color="#166534" />
                <View style={{ flexDirection: 'row', gap: 4, marginTop: 6 }}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Ionicons
                      key={star}
                      name={star <= displayedReviewRating ? 'star' : 'star-outline'}
                      size={18}
                      color={star <= displayedReviewRating ? '#f59e0b' : '#94a3b8'}
                    />
                  ))}
                </View>
                <Text style={{ fontSize: 14, fontWeight: 'bold', color: '#166534', marginTop: 6 }}>
                  Thank you for your review!
                </Text>
                <Text style={{ fontSize: 12, color: '#15803d', textAlign: 'center', marginTop: 2 }}>
                  Your feedback helps us continuously improve our food quality and service.
                </Text>
              </View>
            ) : (
              <View>
                <Text style={{ fontSize: 13, color: '#166534', marginBottom: 10 }}>
                  {isPickup
                    ? `How was your food and pickup experience from ${restaurantName}?`
                    : `How was your food and delivery from ${restaurantName}?`}
                </Text>
                <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 12, marginBottom: 14 }}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <TouchableOpacity key={star} onPress={() => setReviewRating(star)}>
                      <Ionicons
                        name={star <= reviewRating ? "star" : "star-outline"}
                        size={32}
                        color={star <= reviewRating ? "#f59e0b" : "#94a3b8"}
                      />
                    </TouchableOpacity>
                  ))}
                </View>
                <TextInput
                  style={{ backgroundColor: '#ffffff', borderRadius: 10, padding: 10, borderWidth: 1, borderColor: '#cbd5e1', fontSize: 13, minHeight: 60, color: COLORS.dark }}
                  placeholder={isPickup ? "Write a comment about your food quality or counter pickup experience..." : "Write a comment about your food quality or delivery experience..."}
                  placeholderTextColor="#94a3b8"
                  multiline
                  numberOfLines={2}
                  value={reviewComment}
                  onChangeText={setReviewComment}
                />
                <TouchableOpacity
                  activeOpacity={0.8}
                  disabled={isSubmittingReview}
                  onPress={handleSubmitReview}
                  style={{
                    backgroundColor: '#166534',
                    paddingVertical: 12,
                    borderRadius: 10,
                    alignItems: 'center',
                    marginTop: 10,
                  }}
                >
                  {isSubmittingReview ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text style={{ color: '#ffffff', fontWeight: 'bold', fontSize: 14 }}>Submit Review</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        {/* Order Items */}
        {trackedOrder && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Order Summary</Text>
            {trackedOrder?.items?.map((item: any, idx: number) => {
              const cleanNote = getCleanSpecialNotes(item.special_notes, item.selected_options);
              return (
                <View key={item.id || idx} style={styles.itemRow}>
                  <Text style={styles.itemQuantity}>{item.quantity}x</Text>
                  <View style={styles.itemNameContainer}>
                    <Text style={styles.itemName}>{item.menu_item_name || 'Menu Item'}</Text>
                    {item.selected_options && Array.isArray(item.selected_options) && item.selected_options.length > 0 && (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 3, marginBottom: 2 }}>
                        {item.selected_options.map((opt: any, oIdx: number) => (
                          <View key={oIdx} style={{ backgroundColor: '#F1F5F9', borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1, borderWidth: 1, borderColor: '#E2E8F0' }}>
                            <Text style={{ fontSize: 10, color: '#475569', fontWeight: '600' }}>
                              +{opt.name} {Number(opt.price_modifier || 0) > 0 ? `(Rs. ${Number(opt.price_modifier).toFixed(0)})` : ''}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )}
                    {cleanNote ? (
                      <Text style={styles.itemNotes}>📝 "{cleanNote}"</Text>
                    ) : null}
                  </View>
                  <Text style={styles.itemPrice}>
                    Rs. {parseFloat(item.total_price || (parseFloat(item.unit_price || 0) * item.quantity) || 0).toFixed(2)}
                  </Text>
                </View>
              );
            })}

            <View style={styles.divider} />

            <View style={styles.priceSummaryRow}>
              <Text style={styles.priceSummaryLabel}>Subtotal</Text>
              <Text style={styles.priceSummaryVal}>
                Rs. {itemsSubtotalNum.toFixed(2)}
              </Text>
            </View>
            <View style={styles.priceSummaryRow}>
              <Text style={styles.priceSummaryLabel}>{isPickup ? 'Pickup Fee' : 'Delivery Fee'}</Text>
              <Text style={[styles.priceSummaryVal, isPickup && deliveryFeeNum === 0 ? { color: COLORS.success, fontWeight: '700' } : undefined]}>
                {isPickup && deliveryFeeNum === 0 ? 'Free' : `Rs. ${deliveryFeeNum.toFixed(2)}`}
              </Text>
            </View>
            {couponDiscountNum > 0.009 && (
              <View style={styles.priceSummaryRow}>
                <Text style={styles.priceSummaryLabel}>Promo Discount</Text>
                <Text style={[styles.priceSummaryVal, styles.discountText]}>
                  -Rs. {couponDiscountNum.toFixed(2)}
                </Text>
              </View>
            )}
            {loyaltyDiscountNum > 0.009 && (
              <View style={styles.priceSummaryRow}>
                <Text style={styles.priceSummaryLabel}>
                  Loyalty Discount ({Math.round(loyaltyDiscountNum)} pts)
                </Text>
                <Text style={[styles.priceSummaryVal, styles.discountText]}>
                  -Rs. {loyaltyDiscountNum.toFixed(2)}
                </Text>
              </View>
            )}
            {flashDiscountNum > 0.009 && (
              <View style={{
                backgroundColor: '#F0FDF4',
                borderRadius: 8,
                paddingHorizontal: 10,
                paddingVertical: 6,
                marginTop: 4,
                marginBottom: 4,
                borderWidth: 1,
                borderColor: '#BBF7D0',
              }}>
                <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#15803D' }}>
                  ⚡ Includes Rs. {flashDiscountNum.toFixed(2)} Flash Deal menu savings
                </Text>
              </View>
            )}
            <View style={[styles.priceSummaryRow, { marginTop: SPACING.sm }]}>
              <Text style={styles.totalSummaryLabel}>Total</Text>
              <Text style={styles.totalSummaryVal}>
                Rs. {totalNum.toFixed(2)}
              </Text>
            </View>
          </View>
        )}

        {/* Close Button / Go to History */}
        <TouchableOpacity activeOpacity={0.75}
          style={styles.doneBtn}
          onPress={() => navigation.navigate('Main')}
        >
          <Text style={styles.doneBtnText}>Back to Home</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.light,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.light,
  },
  loadingText: {
    marginTop: SPACING.md,
    ...FONTS.body,
    color: COLORS.gray,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xl,
    backgroundColor: COLORS.light,
  },
  errorTitle: {
    ...FONTS.title,
    marginTop: SPACING.md,
    color: COLORS.dark,
  },
  errorSubtitle: {
    ...FONTS.body,
    color: COLORS.gray,
    textAlign: 'center',
    marginVertical: SPACING.md,
    lineHeight: 20,
  },
  actionBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.xl,
    borderRadius: 8,
    ...SHADOWS.small,
  },
  actionBtnText: {
    color: COLORS.white,
    fontWeight: 'bold',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  backButton: {
    padding: SPACING.xs,
  },
  headerTitleContainer: {
    alignItems: 'center',
  },
  headerTitle: {
    ...FONTS.subtitle,
    fontSize: 16,
  },
  headerSubtitle: {
    ...FONTS.caption,
    fontWeight: 'bold',
  },
  refreshButton: {
    padding: SPACING.xs,
  },
  scrollContent: {
    padding: SPACING.md,
  },
  restaurantBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.lightGray,
    padding: SPACING.md,
    borderRadius: 12,
    marginBottom: SPACING.md,
    ...SHADOWS.small,
  },
  bannerSub: {
    ...FONTS.caption,
    color: COLORS.gray,
  },
  bannerTitle: {
    ...FONTS.title,
    color: COLORS.dark,
    fontSize: 18,
    marginTop: 2,
  },
  badgeContainer: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: 6,
  },
  badgeText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: 'bold',
  },
  card: {
    backgroundColor: COLORS.cardBackground,
    borderRadius: 12,
    padding: SPACING.md,
    marginBottom: SPACING.md,
    ...SHADOWS.small,
  },
  cardTitle: {
    ...FONTS.subtitle,
    fontSize: 15,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
    paddingBottom: SPACING.xs,
    marginBottom: SPACING.md,
  },
  stepperContainer: {
    paddingLeft: SPACING.sm,
  },
  stepRow: {
    flexDirection: 'row',
    minHeight: 70,
  },
  stepVisualContainer: {
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  stepIconWrapper: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1,
  },
  stepIconCompleted: {
    backgroundColor: COLORS.success,
  },
  stepIconActive: {
    backgroundColor: COLORS.primary,
  },
  stepIconFuture: {
    backgroundColor: COLORS.lightGray,
  },
  stepConnectorLine: {
    width: 2,
    flex: 1,
    backgroundColor: COLORS.lightGray,
    marginVertical: 2,
  },
  lineCompleted: {
    backgroundColor: COLORS.success,
  },
  stepInfoContainer: {
    flex: 1,
    paddingTop: 4,
  },
  stepLabel: {
    ...FONTS.body,
    fontWeight: 'bold',
    color: COLORS.dark,
  },
  stepLabelActive: {
    color: COLORS.primary,
  },
  stepLabelFuture: {
    color: COLORS.gray,
  },
  stepDesc: {
    ...FONTS.caption,
    marginTop: 2,
  },
  liveIndicatorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: SPACING.xs,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.primary,
    marginRight: 6,
  },
  liveText: {
    fontSize: 11,
    color: COLORS.primary,
    fontWeight: '600',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  infoValueText: {
    ...FONTS.body,
    marginLeft: SPACING.sm,
    flex: 1,
    color: COLORS.dark,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: SPACING.sm,
  },
  itemQuantity: {
    ...FONTS.body,
    fontWeight: 'bold',
    color: COLORS.primary,
    marginRight: SPACING.sm,
  },
  itemNameContainer: {
    flex: 1,
  },
  itemName: {
    ...FONTS.body,
    fontWeight: '500',
  },
  itemNotes: {
    ...FONTS.caption,
    color: COLORS.secondary,
    marginTop: 2,
  },
  itemPrice: {
    ...FONTS.body,
    fontWeight: '600',
    color: COLORS.dark,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.lightGray,
    marginVertical: SPACING.md,
  },
  priceSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  priceSummaryLabel: {
    ...FONTS.body,
    color: COLORS.gray,
  },
  priceSummaryVal: {
    ...FONTS.body,
    fontWeight: '500',
  },
  discountText: {
    color: COLORS.success,
  },
  totalSummaryLabel: {
    ...FONTS.subtitle,
    fontSize: 16,
    fontWeight: 'bold',
  },
  totalSummaryVal: {
    ...FONTS.subtitle,
    fontSize: 18,
    color: COLORS.primary,
    fontWeight: 'bold',
  },
  doneBtn: {
    backgroundColor: COLORS.primary,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: SPACING.md,
    borderRadius: 12,
    marginTop: SPACING.sm,
    marginBottom: SPACING.xl,
    ...SHADOWS.small,
  },
  doneBtnText: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: 'bold',
  },
  animCard: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: SPACING.lg,
    alignItems: 'center',
    marginBottom: SPACING.md,
    ...SHADOWS.small,
  },
  animTitle: {
    ...FONTS.title,
    fontSize: 18,
    color: COLORS.dark,
    marginTop: SPACING.md,
    textAlign: 'center',
    fontWeight: 'bold',
  },
  animDesc: {
    ...FONTS.caption,
    fontSize: 13,
    color: COLORS.gray,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
    paddingHorizontal: SPACING.md,
  },
  radarContainer: {
    width: 90,
    height: 90,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  radarRing: {
    position: 'absolute',
    width: 90,
    height: 90,
    borderRadius: 45,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 87, 34, 0.25)',
    backgroundColor: 'rgba(255, 87, 34, 0.04)',
  },
  radarRingOuter: {
    position: 'absolute',
    width: 90,
    height: 90,
    borderRadius: 45,
    borderWidth: 1,
    borderColor: 'rgba(255, 87, 34, 0.12)',
  },
  animIconBg: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(255, 87, 34, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  preparingContainer: {
    width: 80,
    height: 80,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  steamLine: {
    position: 'absolute',
    top: 5,
    width: 2,
    height: 10,
    backgroundColor: COLORS.primary,
    borderRadius: 1,
  },
  roadContainer: {
    width: '100%',
    height: 82,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginTop: SPACING.xs,
    marginBottom: SPACING.xs,
  },
  riderHeroWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
    zIndex: 3,
  },
  speedStreaks: {
    alignItems: 'flex-end',
    gap: 4,
    marginRight: 6,
  },
  speedStreak: {
    height: 2.5,
    borderRadius: 2,
    backgroundColor: '#FDBA74',
  },
  riderHeroCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#FFF7ED',
    borderWidth: 2,
    borderColor: '#FDBA74',
    alignItems: 'center',
    justifyContent: 'center',
  },
  riderContainer: {
    position: 'absolute',
    left: 0,
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 3,
  },
  exhaustPuff: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.lightGray,
    marginLeft: 4,
    opacity: 0.6,
  },
  roadLine: {
    height: 3,
    backgroundColor: COLORS.lightGray,
    width: '100%',
    position: 'absolute',
    bottom: 6,
  },
  roadDashesContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    position: 'absolute',
    bottom: 0,
    paddingHorizontal: SPACING.sm,
  },
  roadDash: {
    width: 14,
    height: 2,
    backgroundColor: COLORS.lightGray,
    opacity: 0.4,
  },
  mapCard: {
    backgroundColor: COLORS.cardBackground,
    borderRadius: 12,
    padding: SPACING.md,
    marginBottom: SPACING.md,
    ...SHADOWS.small,
  },
  mapHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  etaLabel: {
    ...FONTS.caption,
    color: COLORS.gray,
    letterSpacing: 0.8,
  },
  etaTime: {
    ...FONTS.title,
    color: COLORS.primary,
    fontSize: 20,
    marginTop: 2,
  },
  mapContainer: {
    height: 180,
    backgroundColor: '#EAEDF1',
    borderRadius: 8,
    position: 'relative',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.lightGray,
    marginTop: SPACING.xs,
  },
  mapGridLineH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: '#DCDFE4',
  },
  mapGridLineV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: '#DCDFE4',
  },
  roadOverlayH: {
    position: 'absolute',
    height: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#BDC3C7',
    borderRadius: 6,
    opacity: 0.8,
  },
  roadOverlayV: {
    position: 'absolute',
    width: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#BDC3C7',
    borderRadius: 6,
    opacity: 0.8,
  },
  mapMarker: {
    position: 'absolute',
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.small,
    borderWidth: 1,
    borderColor: COLORS.lightGray,
    zIndex: 2,
    marginLeft: -16,
    marginTop: -16,
  },
  restaurantMarkerPos: {
    left: '15%',
    top: '25%',
  },
  homeMarkerPos: {
    left: '80%',
    top: '75%',
  },
  mapMarkerRider: {
    position: 'absolute',
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.medium,
    zIndex: 3,
    marginLeft: -16,
    marginTop: -16,
    borderWidth: 1.5,
    borderColor: COLORS.white,
  },
  mapMarkerIcon: {
    fontSize: 15,
  },
  mapMarkerIconRider: {
    fontSize: 16,
  },
  mapMarkerLabel: {
    position: 'absolute',
    top: 34,
    backgroundColor: 'rgba(0,0,0,0.7)',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
    alignItems: 'center',
    minWidth: 45,
  },
  mapMarkerLabelText: {
    color: COLORS.white,
    fontSize: 8,
    fontWeight: 'bold',
  },
  riderMarkerLabel: {
    position: 'absolute',
    bottom: 34,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    alignItems: 'center',
    minWidth: 40,
  },
  riderMarkerLabelText: {
    color: COLORS.white,
    fontSize: 8,
    fontWeight: 'bold',
  },
  mapPlaceholder: {
    height: 200,
    backgroundColor: 'rgba(255,87,34,0.04)',
    borderRadius: 16,
    margin: SPACING.md,
    borderWidth: 1,
    borderColor: 'rgba(255,87,34,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    borderStyle: 'dashed',
  },
  mapPlaceholderInner: {
    alignItems: 'center',
  },
  mapIconRing: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(255,87,34,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.sm,
  },
  mapPlaceholderTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: COLORS.dark,
  },
  mapPlaceholderSub: {
    fontSize: 11,
    color: COLORS.gray,
    marginTop: 2,
  },
  mapRoute: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: SPACING.md,
    gap: 4,
  },
  mapRouteDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.success,
  },
  mapRouteLine: {
    height: 2,
    width: 60,
    backgroundColor: COLORS.lightGray,
  },
  riderCard: {
    backgroundColor: '#1e293b',
    borderRadius: 16,
    padding: 16,
    marginBottom: SPACING.md,
    ...SHADOWS.small,
  },
  riderAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,87,34,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  riderTitle: {
    color: '#94a3b8',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 2,
  },
  riderName: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  riderButtons: {
    flexDirection: 'row',
    gap: 12,
  },
  riderCallBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#2563eb',
    borderRadius: 10,
    paddingVertical: 10,
  },
  riderWABtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#25D366',
    borderRadius: 10,
    paddingVertical: 10,
  },
  riderBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: 'bold',
  },
});
