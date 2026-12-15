import React, { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { COLORS, SPACING, RADIUS, TYPOGRAPHY } from '../../theme';
import { useAppDispatch, useAppSelector } from '../../store';
import { fetchOrdersThunk } from '../../store/orderSlice';
import {
  fetchRestaurants,
  fetchReviews,
  fetchRestaurantAnalytics,
  AdminOrder,
  RestaurantAnalyticsData,
} from '../../services/api';
import { Card, StatusBadge, SlaBadge, ErrorState, EmptyState, LoadingState } from '../../components/ui';

type Timeframe = 'today' | 'week' | 'month' | 'all';

const formatBrandName = (name?: string, slug?: string): string => {
  if (slug === 'dineatblue' || /dine\s*at\s*blue/i.test(name || '')) return 'Blue';
  if (slug === 'getafomo' || /get\s*a\s*fomo/i.test(name || '')) return 'Fomo';
  return name || 'Restaurant Workspace';
};

export const BranchDashboardScreen = ({ navigation }: any) => {
  const dispatch = useAppDispatch();
  const { restaurantId, branchId } = useAppSelector((state) => state.auth);
  const { orders, isRefreshing, error } = useAppSelector((state) => state.orders);

  // Global background polling is handled by root App.tsx (15s interval)
  const [timeframe, setTimeframe] = useState<Timeframe>('today');
  const [restaurantData, setRestaurantData] = useState<any | null>(null);
  const [branchDetail, setBranchDetail] = useState<any | null>(null);
  const [restaurantAnalytics, setRestaurantAnalytics] = useState<RestaurantAnalyticsData | null>(null);

  const [reviews, setReviews] = useState<any[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(false);
  const [metadataSettled, setMetadataSettled] = useState(false);

  const hasMountedRef = useRef(false);
  const restaurantDataRef = useRef<any | null>(null);

  const loadDashboardData = useCallback(
    async (isRefresh: boolean = false, silent: boolean = false) => {
      dispatch(fetchOrdersThunk({ isRefresh, silent }));

      const promises: Promise<any>[] = [];

      if (!restaurantDataRef.current || isRefresh) {
        promises.push(
          fetchRestaurants(true)
            .then((res) => {
              const found = (res.results || []).find((r) => Number(r.id) === Number(restaurantId));
              if (found) {
                restaurantDataRef.current = found;
                setRestaurantData(found);
                const br = (found.branches || []).find((b: any) => Number(b.id) === Number(branchId));
                setBranchDetail(br || null);
              }
            })
            .catch((err) => {
              if (__DEV__) console.warn('Failed to fetch restaurant info:', err);
            })
        );
      }

      if (restaurantId) {
        if (!silent) setLoadingReviews(true);
        promises.push(
          fetchReviews({ restaurant_id: restaurantId })
            .then((revs) => setReviews(revs))
            .catch(() => {
              if (!silent) setReviews([]);
            })
            .finally(() => {
              if (!silent) setLoadingReviews(false);
            })
        );

        promises.push(
          fetchRestaurantAnalytics(Number(restaurantId))
            .then((analyticsRes) => setRestaurantAnalytics(analyticsRes))
            .catch((err) => {
              if (__DEV__) console.warn('Failed to fetch restaurant analytics:', err);
            })
        );
      }

      await Promise.allSettled(promises);
      setMetadataSettled(true);
    },
    [dispatch, restaurantId, branchId]
  );

  useFocusEffect(
    useCallback(() => {
      const isInitialMount = !hasMountedRef.current;
      hasMountedRef.current = true;
      loadDashboardData(false, !isInitialMount);
    }, [loadDashboardData])
  );

  const handleRefresh = () => {
    loadDashboardData(true, false);
  };

  // Order counts for KPI & smart tab navigation
  const pendingOrdersCount = orders.filter(
    (o) => o.status === 'received' || o.status === 'preparing' || o.status === 'out_for_delivery'
  ).length;
  const deliveredOrdersCount = orders.filter((o) => o.status === 'delivered').length;
  const cancelledOrdersCount = orders.filter((o) => o.status === 'cancelled').length;

  const bestNonEmptyTab: 'active' | 'delivered' | 'cancelled' =
    pendingOrdersCount > 0
      ? 'active'
      : deliveredOrdersCount > 0
      ? 'delivered'
      : cancelledOrdersCount > 0
      ? 'cancelled'
      : 'active';

  // Stat 2: Sales with Timeframe filter (Delivered-Only Revenue Accounting)
  const calculateRevenue = () => {
    const now = new Date();
    let cutoff = new Date(0); // All time default

    if (timeframe === 'today') {
      cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    } else if (timeframe === 'week') {
      cutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    } else if (timeframe === 'month') {
      cutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    }

    // Strictly filter by status === 'delivered'
    const filtered = orders.filter(
      (o) => o.status === 'delivered' && new Date(o.created_at).getTime() >= cutoff.getTime()
    );

    return filtered.reduce((sum, o) => sum + (parseFloat(o.total) || 0), 0);
  };

  const revenueTotal = calculateRevenue();

  // Stat 3 & 4: Real backend-computed analytics metrics with honest empty states
  const verifiedReviewsCount = Number(
    restaurantAnalytics?.summary?.verified_reviews_count ??
      restaurantAnalytics?.verified_reviews_count ??
      reviews.length ??
      0
  );
  const verifiedRating =
    restaurantAnalytics?.summary?.verified_rating ??
    restaurantAnalytics?.verified_rating ??
    null;

  const deliveredDeliveryCount = Number(
    restaurantAnalytics?.summary?.delivered_delivery_count ??
      restaurantAnalytics?.delivered_delivery_count ??
      0
  );
  const avgDeliveryMinutes =
    restaurantAnalytics?.summary?.avg_delivery_minutes ??
    restaurantAnalytics?.avg_delivery_minutes ??
    null;

  const hasAvgDelivery =
    deliveredDeliveryCount > 0 &&
    avgDeliveryMinutes !== null &&
    avgDeliveryMinutes !== undefined &&
    Number.isFinite(Number(avgDeliveryMinutes));

  const avgDeliveryTime = hasAvgDelivery ? `${Math.round(Number(avgDeliveryMinutes))} mins` : '--';
  const avgDeliverySubText = hasAvgDelivery
    ? `${deliveredDeliveryCount} completed ${deliveredDeliveryCount === 1 ? 'delivery' : 'deliveries'}`
    : 'No data yet';

  const hasVerifiedRating =
    verifiedReviewsCount > 0 &&
    verifiedRating !== null &&
    verifiedRating !== undefined &&
    Number.isFinite(Number(verifiedRating)) &&
    Number(verifiedRating) > 0;

  const ratingDisplay = hasVerifiedRating ? `${Number(verifiedRating).toFixed(1)} / 5.0` : '--';
  const ratingSubText = hasVerifiedRating
    ? `${verifiedReviewsCount} Verified ${verifiedReviewsCount === 1 ? 'Review' : 'Reviews'}`
    : 'No reviews yet';

  const recentOrders = orders.slice(0, 5);

  if (!metadataSettled && !restaurantData) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right']}>
        <StatusBar barStyle="dark-content" backgroundColor={COLORS.branchManager.bg} />
        <LoadingState message="Loading Branch Workspace..." themeMode="branch" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <StatusBar barStyle="dark-content" backgroundColor={COLORS.branchManager.bg} />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            colors={[COLORS.branchManager.primary]}
            tintColor={COLORS.branchManager.primary}
          />
        }
      >
        {/* Branch Info Header */}
        <Card style={styles.headerCard}>
          <View style={styles.headerTop}>
            <View style={{ flex: 1 }}>
              <Text style={styles.restaurantName}>
                {formatBrandName(restaurantData?.name, restaurantData?.slug)}
              </Text>
              <Text style={styles.branchName}>
                {branchDetail?.name || restaurantAnalytics?.branches?.[0]?.name || 'Assigned Branch'}
              </Text>
            </View>
            <View style={styles.statusChip}>
              <Text style={styles.statusChipText}>● Live Branch</Text>
            </View>
          </View>

          {branchDetail?.address ? (
            <Text style={styles.headerAddress}>📍 {branchDetail.address}</Text>
          ) : null}
          {branchDetail?.phone ? (
            <Text style={styles.headerPhone}>📞 {branchDetail.phone}</Text>
          ) : null}
        </Card>

        {/* 2x2 Stat Cards Grid */}
        <View style={styles.gridContainer}>
          {/* Card 1: Pending Live Orders */}
          <Card
            style={styles.statCard}
            onPress={() =>
              navigation.navigate('OrderManagement', {
                targetTab: bestNonEmptyTab,
                navNonce: Date.now(),
              })
            }
            activeOpacity={0.8}
          >
            <View style={[styles.iconBox, { backgroundColor: COLORS.primaryTint }]}>
              <Text style={styles.statIcon}>📦</Text>
            </View>
            <Text style={styles.statValue}>{pendingOrdersCount}</Text>
            <Text style={styles.statLabel}>Pending Orders</Text>
            <Text style={styles.statSubText}>Tap to view board →</Text>
          </Card>

          {/* Card 2: Sales Revenue */}
          <Card style={styles.statCard}>
            <View style={[styles.iconBox, { backgroundColor: COLORS.successLight }]}>
              <Text style={styles.statIcon}>💰</Text>
            </View>
            <Text style={styles.statValue}>Rs. {Math.round(revenueTotal).toLocaleString()}</Text>
            <Text style={styles.statLabel}>Revenue</Text>

            {/* Timeframe selector (2x2 crisp hit-target grid) */}
            <View style={styles.timeframeRow}>
              {(['today', 'week', 'month', 'all'] as Timeframe[]).map((tf) => (
                <TouchableOpacity
                  key={tf}
                  style={[styles.tfChip, timeframe === tf && styles.tfChipActive]}
                  onPress={() => setTimeframe(tf)}
                  hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
                  activeOpacity={0.75}
                >
                  <Text
                    style={[styles.tfText, timeframe === tf && styles.tfTextActive]}
                    numberOfLines={1}
                  >
                    {tf.charAt(0).toUpperCase() + tf.slice(1)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </Card>

          {/* Card 3: Avg Delivery Time */}
          <Card style={styles.statCard}>
            <View style={[styles.iconBox, { backgroundColor: COLORS.infoLight }]}>
              <Text style={styles.statIcon}>⏱️</Text>
            </View>
            <Text style={styles.statValue}>{avgDeliveryTime}</Text>
            <Text style={styles.statLabel}>Avg Delivery Time</Text>
            <Text style={[styles.statSubText, !hasAvgDelivery && styles.statSubTextMuted]}>
              {avgDeliverySubText}
            </Text>
          </Card>

          {/* Card 4: Overall Rating */}
          <Card style={styles.statCard}>
            <View style={[styles.iconBox, { backgroundColor: COLORS.warningLight }]}>
              <Text style={styles.statIcon}>⭐</Text>
            </View>
            <Text style={styles.statValue}>{ratingDisplay}</Text>
            <Text style={styles.statLabel}>Store Rating</Text>
            <Text style={[styles.statSubText, !hasVerifiedRating && styles.statSubTextMuted]}>
              {ratingSubText}
            </Text>
          </Card>
        </View>

        {/* Recent Orders Section */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Recent Incoming Orders</Text>
          <TouchableOpacity
            onPress={() =>
              navigation.navigate('OrderManagement', {
                targetTab: bestNonEmptyTab,
                navNonce: Date.now(),
              })
            }
            activeOpacity={0.7}
          >
            <Text style={styles.seeAllText}>View All ({orders.length}) →</Text>
          </TouchableOpacity>
        </View>

        {error && orders.length === 0 ? (
          <ErrorState
            title="Dashboard Sync Notice"
            message={error}
            onRetry={handleRefresh}
            retryLabel="Refresh Dashboard"
            themeMode="branch"
          />
        ) : recentOrders.length === 0 ? (
          <EmptyState
            icon="📋"
            title="No Orders Yet"
            description="Incoming orders for your branch will appear here live with SLA tracking."
            themeMode="branch"
          />
        ) : (
          recentOrders.map((ord: AdminOrder) => {
            const targetTab =
              ord.status === 'delivered'
                ? 'delivered'
                : ord.status === 'cancelled'
                ? 'cancelled'
                : 'active';
            return (
              <Card
                key={ord.id}
                style={styles.recentOrderCard}
                onPress={() =>
                  navigation.navigate('OrderManagement', {
                    targetTab,
                    highlightOrderId: ord.id,
                    navNonce: Date.now(),
                  })
                }
                activeOpacity={0.8}
              >
              <View style={styles.recentLeft}>
                <View style={styles.recentIdRow}>
                  <Text style={styles.recentId}>
                    {ord.display_order_id || `#${ord.id}`}
                  </Text>
                  <SlaBadge createdAt={ord.created_at} status={ord.status} size="sm" />
                </View>
                <Text style={styles.recentCustomer}>👤 {ord.guest_name || 'Guest'}</Text>
                <Text style={styles.recentTime}>
                  Placed: {new Date(ord.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </Text>
              </View>

              <View style={styles.recentRight}>
                <Text style={styles.recentTotal}>Rs. {parseFloat(ord.total).toLocaleString()}</Text>
                <StatusBadge status={ord.status} orderType={ord.order_type} size="sm" />
              </View>
            </Card>
            );
          })
        )}

        {/* Customer Reviews & Feedback Section */}
        <View style={styles.reviewsSectionHeader}>
          <Text style={styles.reviewsSectionTitle}>💬 Customer Reviews & Ratings</Text>
          <View style={styles.reviewsCountPill}>
            <Text style={styles.reviewsCountPillText}>
              {reviews.length} feedback received
            </Text>
          </View>
        </View>

        {loadingReviews ? (
          <ActivityIndicator color={COLORS.branchManager.primary} style={{ marginVertical: 16 }} />
        ) : reviews.length === 0 ? (
          <Card style={styles.emptyReviewsCard}>
            <Text style={styles.emptyReviewsText}>No customer reviews yet. Reviews will appear here after delivery completion.</Text>
          </Card>
        ) : (
          reviews.slice(0, 5).map((rev) => (
            <Card key={rev.id} style={styles.reviewCard}>
              <View style={styles.reviewHeader}>
                <Text style={styles.reviewUser}>👤 {rev.user_name || 'Verified Customer'}</Text>
                <Text style={styles.reviewStars}>
                  {'⭐'.repeat(Math.min(Math.max(rev.rating, 1), 5))}
                </Text>
              </View>
              <Text style={styles.reviewComment}>
                "{rev.comment || 'Great food and delivery!'}"
              </Text>
              <View style={styles.reviewFooter}>
                <Text style={styles.reviewMeta}>
                  {rev.order ? `Order #${rev.order}` : 'Verified Dining'}
                </Text>
                <Text style={styles.reviewDate}>
                  {new Date(rev.created_at).toLocaleDateString()}
                </Text>
              </View>
            </Card>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.branchManager.bg,
  },
  scrollContent: {
    padding: SPACING.md,
    paddingBottom: 120,
  },
  headerCard: {
    marginBottom: SPACING.md,
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: SPACING.xs,
  },
  restaurantName: {
    ...TYPOGRAPHY.h2,
    color: COLORS.dark,
  },
  branchName: {
    fontSize: 14,
    color: COLORS.branchManager.primary,
    fontWeight: '700',
    marginTop: 2,
  },
  statusChip: {
    backgroundColor: COLORS.successLight,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: 4,
    borderRadius: RADIUS.round,
  },
  statusChipText: {
    color: COLORS.successDark,
    fontSize: 11,
    fontWeight: '700',
  },
  headerAddress: {
    fontSize: 12,
    color: COLORS.neutral600,
    marginTop: 4,
  },
  headerPhone: {
    fontSize: 12,
    color: COLORS.neutral600,
    marginTop: 2,
  },
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: SPACING.md,
  },
  statCard: {
    width: '48%',
    marginBottom: SPACING.md,
  },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.sm,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  statIcon: {
    fontSize: 18,
  },
  statValue: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.dark,
    marginBottom: 2,
  },
  statLabel: {
    fontSize: 12,
    color: COLORS.neutral500,
    fontWeight: '600',
  },
  statSubText: {
    fontSize: 11,
    color: COLORS.branchManager.primary,
    fontWeight: '600',
    marginTop: 4,
  },
  statSubTextMuted: {
    color: COLORS.neutral500,
  },
  timeframeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: SPACING.sm,
    justifyContent: 'space-between',
    gap: 6,
  },
  tfChip: {
    width: '47%',
    minHeight: 34,
    paddingHorizontal: 6,
    paddingVertical: 7,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.neutral100,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tfChipActive: {
    backgroundColor: COLORS.branchManager.primary,
  },
  tfText: {
    fontSize: 11,
    color: COLORS.neutral600,
    fontWeight: '700',
  },
  tfTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  sectionTitle: {
    ...TYPOGRAPHY.h3,
    color: COLORS.dark,
  },
  seeAllText: {
    fontSize: 13,
    color: COLORS.branchManager.primary,
    fontWeight: '700',
  },
  emptyCard: {
    padding: SPACING.lg,
    alignItems: 'center',
  },
  emptyText: {
    color: COLORS.neutral500,
    fontSize: 13,
  },
  recentOrderCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  recentLeft: {
    flex: 1,
  },
  recentIdRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginBottom: 2,
  },
  recentId: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.dark,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  recentCustomer: {
    fontSize: 13,
    color: COLORS.neutral700,
    fontWeight: '500',
  },
  recentTime: {
    fontSize: 11,
    color: COLORS.neutral400,
    marginTop: 2,
  },
  recentRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  recentTotal: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.branchManager.primary,
  },
  reviewsSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
    flexWrap: 'wrap',
    gap: 6,
  },
  reviewsSectionTitle: {
    ...TYPOGRAPHY.h3,
    fontSize: 16,
    color: COLORS.dark,
    flexShrink: 1,
  },
  reviewsCountPill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignSelf: 'flex-start',
  },
  reviewsCountPillText: {
    fontSize: 11,
    color: COLORS.neutral600,
    fontWeight: '700',
  },
  sectionSubtitle: {
    fontSize: 12,
    color: COLORS.neutral500,
    fontWeight: '600',
  },
  emptyReviewsCard: {
    padding: SPACING.md,
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  emptyReviewsText: {
    fontSize: 12,
    color: COLORS.neutral400,
    textAlign: 'center',
  },
  reviewCard: {
    padding: SPACING.sm + 4,
    marginBottom: SPACING.sm,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: RADIUS.md,
  },
  reviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  reviewUser: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.dark,
  },
  reviewStars: {
    fontSize: 12,
  },
  reviewComment: {
    fontSize: 12,
    color: COLORS.neutral700,
    fontStyle: 'italic',
    marginBottom: 6,
  },
  reviewFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 4,
  },
  reviewMeta: {
    fontSize: 10,
    color: COLORS.neutral400,
    fontWeight: '600',
  },
  reviewDate: {
    fontSize: 10,
    color: COLORS.neutral400,
  },
});
