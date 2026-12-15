import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  FlatList,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  TextInput,
  RefreshControl,
  LayoutAnimation,
  Platform,
  UIManager,
  Alert,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { COLORS, SPACING, RADIUS, SHADOWS, TYPOGRAPHY } from '../../theme';
import { useAppDispatch, useAppSelector } from '../../store';
import { fetchOrdersThunk, updateOrderStatusThunk } from '../../store/orderSlice';
import {
  AdminOrder,
  fetchRiders,
  fetchRestaurants,
  assignRiderToOrder,
  BranchRider,
} from '../../services/api';
import { Card, StatusBadge, SlaBadge, Button, LoadingState, ErrorState, EmptyState } from '../../components/ui';

if (
  Platform.OS === 'android' &&
  UIManager.setLayoutAnimationEnabledExperimental &&
  !(globalThis as any).nativeFabricUIManager
) {
  try {
    UIManager.setLayoutAnimationEnabledExperimental(true);
  } catch (e) {}
}

const formatBrandName = (name?: string, slug?: string): string => {
  if (slug === 'dineatblue' || /dine\s*at\s*blue/i.test(name || '')) return 'Blue';
  if (slug === 'getafomo' || /get\s*a\s*fomo/i.test(name || '')) return 'Fomo';
  return name || 'Brand';
};

const getCleanSpecialNotes = (specialNotes?: string | null, selectedOptions?: any[]): string => {
  const raw = (specialNotes || '').trim();
  if (!raw) return '';
  if (Array.isArray(selectedOptions) && selectedOptions.length > 0) {
    const legacyFormatted = selectedOptions
      .map((opt: any) => `${opt?.name || 'Option'} (+Rs. ${opt?.price_modifier || 0})`)
      .join(', ')
      .trim();
    if (raw === legacyFormatted) return '';
    // Also check normalized comparison if formatting differs slightly
    const normRaw = raw.replace(/\s+/g, ' ').toLowerCase();
    const normLegacy = legacyFormatted.replace(/\s+/g, ' ').toLowerCase();
    if (normRaw === normLegacy) return '';
  }
  return raw;
};

export const OrderManagementScreen = ({ navigation, route }: any) => {
  const dispatch = useAppDispatch();
  const { orders, isLoading, isRefreshing, error } = useAppSelector((state) => state.orders);
  const { role } = useAppSelector((state) => state.auth);
  const isSuper = role === 'super_admin';

  // Role-based theme tokens
  const themeBg = isSuper ? COLORS.superAdmin.bg : COLORS.branchManager.bg;
  const themeCard = isSuper ? COLORS.superAdmin.card : COLORS.branchManager.card;
  const themeCardAlt = isSuper ? COLORS.superAdmin.bg : COLORS.neutral50;
  const themeText = isSuper ? COLORS.superAdmin.text : COLORS.branchManager.text;
  const themeSecondaryText = isSuper ? COLORS.superAdmin.textSecondary : COLORS.neutral700;
  const themeMuted = isSuper ? COLORS.superAdmin.muted : COLORS.branchManager.muted;
  const themeAccent = isSuper ? COLORS.superAdmin.accent : COLORS.branchManager.primary;
  const themeBorder = isSuper ? COLORS.superAdmin.border : COLORS.neutral200;
  const themeMode: 'super' | 'branch' = isSuper ? 'super' : 'branch';

  const [activeTab, setActiveTab] = useState<'active' | 'delivered' | 'cancelled'>('active');
  const [expandedOrderId, setExpandedOrderId] = useState<number | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null);

  // HQ Global Live Orders Monitor filters
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [brandFilter, setBrandFilter] = useState<string>('ALL');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [orderTypeFilter, setOrderTypeFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [restaurantsList, setRestaurantsList] = useState<any[]>([]);
  const [includeInactive, setIncludeInactive] = useState<boolean>(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    if (!isSuper) return;
    fetchRestaurants(includeInactive)
      .then((res) => {
        const list = res.results || [];
        setRestaurantsList(list);
        if (brandFilter !== 'ALL' && !list.some((r: any) => String(r.id) === String(brandFilter))) {
          setBrandFilter('ALL');
          setBranchFilter('ALL');
        }
      })
      .catch(() => {});
  }, [isSuper, includeInactive]);

  useEffect(() => {
    const targetTab = route?.params?.targetTab;
    const paramStatus = route?.params?.statusFilter;
    const highlightOrderId = route?.params?.highlightOrderId;

    if (targetTab === 'active' || targetTab === 'delivered' || targetTab === 'cancelled') {
      setActiveTab(targetTab);
    } else if (paramStatus) {
      if (paramStatus === 'delivered') setActiveTab('delivered');
      else if (paramStatus === 'cancelled') setActiveTab('cancelled');
      else setActiveTab('active');
    }

    if (paramStatus) {
      setStatusFilter(String(paramStatus));
    } else if (route?.params?.navNonce !== undefined) {
      setStatusFilter('ALL');
    }

    if (highlightOrderId) {
      setExpandedOrderId(Number(highlightOrderId));
    } else if (route?.params?.navNonce !== undefined) {
      setExpandedOrderId(null);
    }
  }, [
    route?.params?.targetTab,
    route?.params?.statusFilter,
    route?.params?.highlightOrderId,
    route?.params?.navNonce,
  ]);

  // Cancellation Modal State
  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [cancelTargetOrder, setCancelTargetOrder] = useState<AdminOrder | null>(null);
  const [cancellationReason, setCancellationReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Rider Dispatch Modal State
  const [dispatchModalVisible, setDispatchModalVisible] = useState(false);
  const [dispatchTargetOrder, setDispatchTargetOrder] = useState<AdminOrder | null>(null);
  const [availableRiders, setAvailableRiders] = useState<BranchRider[]>([]);
  const [selectedRiderId, setSelectedRiderId] = useState<number | null>(null);
  const [loadingRiders, setLoadingRiders] = useState(false);
  const [dispatchSubmitting, setDispatchSubmitting] = useState(false);

  const buildOrderQueryParams = useCallback(
    (extra?: { isRefresh?: boolean; silent?: boolean }) => {
      if (!isSuper) return extra;
      return {
        ...(brandFilter !== 'ALL' ? { restaurant_id: brandFilter } : {}),
        ...(branchFilter !== 'ALL' ? { branch_id: branchFilter } : {}),
        ...(orderTypeFilter !== 'ALL' ? { order_type: orderTypeFilter } : {}),
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        ...(includeInactive ? { include_inactive: true } : {}),
        ...extra,
      };
    },
    [isSuper, brandFilter, branchFilter, orderTypeFilter, debouncedSearch, includeInactive]
  );

  // Real-time synchronization on screen focus (+ quiet 15s live poll for HQ Super Admin)
  useFocusEffect(
    useCallback(() => {
      dispatch(fetchOrdersThunk(buildOrderQueryParams(orders.length > 0 ? { isRefresh: true, silent: true } : undefined)));
      if (!isSuper) return undefined;

      const interval = setInterval(() => {
        dispatch(fetchOrdersThunk(buildOrderQueryParams({ isRefresh: true, silent: true })));
      }, 15000);
      return () => clearInterval(interval);
    }, [dispatch, isSuper, buildOrderQueryParams])
  );

  const handleRefresh = () => {
    dispatch(fetchOrdersThunk(buildOrderQueryParams({ isRefresh: true })));
  };

  const toggleExpand = (orderId: number) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedOrderId(expandedOrderId === orderId ? null : orderId);
  };

  const handleAdvanceStatus = async (order: AdminOrder) => {
    const isDelivery = order.order_type === 'DELIVERY' || !order.order_type;
    const isPickup = order.order_type === 'PICKUP' || order.order_type === 'TAKEAWAY';

    if (order.status === 'preparing' && isDelivery) {
      // Intercept preparing -> out_for_delivery for delivery orders with Rider Dispatch Modal
      openDispatchModal(order);
      return;
    }

    let nextStatus = '';
    if (order.status === 'received') {
      nextStatus = 'preparing';
    } else if (order.status === 'preparing' && isPickup) {
      // 2-step pickup workflow: Preparing -> Ready for Pickup (stays in Active tab)
      nextStatus = 'out_for_delivery';
    } else if (order.status === 'preparing' && !isDelivery) {
      // DINE_IN moves from preparing directly to served/completed
      nextStatus = 'delivered';
    } else if (order.status === 'out_for_delivery') {
      // Delivery -> Delivered | Pickup -> Picked Up
      nextStatus = 'delivered';
    }

    if (!nextStatus) return;

    setActionLoadingId(order.id);
    try {
      await dispatch(updateOrderStatusThunk({ orderId: order.id, status: nextStatus })).unwrap();
    } catch (err: any) {
      const msg = typeof err === 'string' ? err : err?.message || 'Unable to update order status.';
      Alert.alert('Status Update Failed', msg);
    } finally {
      setActionLoadingId(null);
    }
  };

  const openDispatchModal = async (order: AdminOrder) => {
    setDispatchTargetOrder(order);
    setSelectedRiderId(null);
    setDispatchModalVisible(true);
    setLoadingRiders(true);

    try {
      const riders = await fetchRiders({
        branch_id: order.branch_id || undefined,
        is_active: true,
      });
      setAvailableRiders(riders);
      
      // Select first available active rider by default
      const firstAvailable = riders.find((r) => r.status === 'AVAILABLE' && r.is_active);
      if (firstAvailable) {
        setSelectedRiderId(firstAvailable.id);
      } else {
        setSelectedRiderId(null);
      }
    } catch (err) {
      if (__DEV__) console.warn('Failed to load riders for dispatch modal:', err);
    } finally {
      setLoadingRiders(false);
    }
  };

  const handleConfirmDispatch = async () => {
    if (!dispatchTargetOrder) return;
    if (!selectedRiderId) {
      Alert.alert('Rider Required', 'Please select an available delivery rider before dispatching this order.');
      return;
    }

    const targetRider = availableRiders.find((r) => r.id === selectedRiderId);
    if (!targetRider || targetRider.status !== 'AVAILABLE' || !targetRider.is_active) {
      Alert.alert('Rider Unavailable', 'The selected rider is currently offline or already on another delivery.');
      return;
    }

    setDispatchSubmitting(true);
    try {
      await assignRiderToOrder(dispatchTargetOrder.id, selectedRiderId, {
        allow_cross_branch: true,
        is_hq_override: isSuper,
      });
      setDispatchModalVisible(false);
      setDispatchTargetOrder(null);
      dispatch(fetchOrdersThunk(buildOrderQueryParams({ isRefresh: true, silent: true })));
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.response?.data?.detail || err?.message || 'Failed to dispatch order';
      Alert.alert('Dispatch Error', msg);
    } finally {
      setDispatchSubmitting(false);
    }
  };

  const openCancelModal = (order: AdminOrder) => {
    setCancelTargetOrder(order);
    setCancellationReason('');
    setCancelError(null);
    setCancelModalVisible(true);
  };

  const handleConfirmCancel = async () => {
    if (!cancelTargetOrder) return;
    if (!cancellationReason.trim()) {
      setCancelError('Cancellation reason is required');
      return;
    }

    setActionLoadingId(cancelTargetOrder.id);
    setCancelError(null);
    try {
      await dispatch(
        updateOrderStatusThunk({
          orderId: cancelTargetOrder.id,
          status: 'cancelled',
          cancellationReason: cancellationReason.trim(),
        })
      ).unwrap();
      setCancelModalVisible(false);
      setCancelTargetOrder(null);
    } catch (err: any) {
      setCancelError(typeof err === 'string' ? err : err?.message || 'Failed to cancel order');
    } finally {
      setActionLoadingId(null);
    }
  };

  const selectedBrandBranches = useMemo(() => {
    if (!isSuper || brandFilter === 'ALL') return [];
    const found = restaurantsList.find((r) => String(r.id) === String(brandFilter));
    return Array.isArray(found?.branches) ? found.branches : [];
  }, [isSuper, brandFilter, restaurantsList]);

  // Orders matching HQ scope filters (brand, branch, orderType, search) before tab split
  const scopedOrders = useMemo(() => {
    if (!isSuper) return orders;
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (brandFilter !== 'ALL' && String(o.restaurant) !== String(brandFilter)) return false;
      if (branchFilter !== 'ALL' && String(o.branch_id) !== String(branchFilter)) return false;
      if (orderTypeFilter !== 'ALL') {
        const oType = (o.order_type || 'DELIVERY').toUpperCase();
        if (orderTypeFilter === 'PICKUP') {
          if (oType !== 'PICKUP' && oType !== 'TAKEAWAY') return false;
        } else if (oType !== orderTypeFilter) {
          return false;
        }
      }
      if (q) {
        const haystack = [
          o.display_order_id,
          `#${o.id}`,
          o.guest_name,
          o.guest_phone,
          o.restaurant_name,
          o.branch_name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [orders, isSuper, brandFilter, branchFilter, orderTypeFilter, searchQuery]);

  const newOrderCount = scopedOrders.filter((o) => o.status === 'received').length;

  // Filter orders by active tab & optional sub-status filter
  const filteredOrders = scopedOrders.filter((o) => {
    if (activeTab === 'active') {
      const isAct = o.status === 'received' || o.status === 'preparing' || o.status === 'out_for_delivery';
      if (!isAct) return false;
      if (isSuper && statusFilter !== 'ALL' && statusFilter !== 'delivered' && statusFilter !== 'cancelled') {
        return o.status === statusFilter;
      }
      return true;
    }
    if (activeTab === 'delivered') return o.status === 'delivered';
    if (activeTab === 'cancelled') return o.status === 'cancelled';
    return true;
  });

  const renderOrderCard = ({ item }: { item: AdminOrder }) => {
    const isExpanded = expandedOrderId === item.id;
    const isUpdating = actionLoadingId === item.id;
    const displayId = item.display_order_id || `#${item.id}`;
    const isDelivery = !item.order_type || item.order_type === 'DELIVERY';
    const isPickup = item.order_type === 'PICKUP' || item.order_type === 'TAKEAWAY';
    const isDineIn = item.order_type === 'DINE_IN';

    return (
      <Card
        style={styles.cardContainer}
        padding={0}
        themeMode={themeMode}
        onPress={() => toggleExpand(item.id)}
      >
        <View style={styles.cardInner}>
          {/* Card Header */}
          <View style={styles.cardHeader}>
            <View style={styles.idBadgeRow}>
              <Text style={[styles.displayId, { color: themeText }]}>{displayId}</Text>
              <StatusBadge status={item.status} orderType={item.order_type} size="sm" />
            </View>

            <SlaBadge createdAt={item.created_at} status={item.status} size="sm" />
          </View>

          {/* HQ Brand & Branch Badges */}
          {isSuper && (item.restaurant_name || item.branch_name) ? (
            <View style={styles.hqSourceRow}>
              {item.restaurant_name ? (
                <View style={styles.hqBrandBadge}>
                  <Text style={styles.hqBrandBadgeText}>
                    🏪 {formatBrandName(item.restaurant_name)}
                  </Text>
                </View>
              ) : null}
              {item.branch_name ? (
                <View style={styles.hqBranchBadge}>
                  <Text style={styles.hqBranchBadgeText}>📍 {item.branch_name}</Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Customer & Type Info */}
          <View style={styles.infoRow}>
            <Text style={[styles.customerName, { color: themeText }]}>
              👤 {item.guest_name || 'Guest Customer'}
            </Text>
            <Text style={[styles.phoneText, { color: themeSecondaryText }]}>
              📞 {item.guest_phone || 'N/A'}
            </Text>
          </View>

          <View style={styles.metaRow}>
            <View style={[styles.typeBadge, isSuper && { backgroundColor: COLORS.superAdmin.bg, borderWidth: 1, borderColor: COLORS.superAdmin.border }]}>
              <Text style={[styles.typeText, { color: themeSecondaryText }]}>
                {item.order_type === 'DINE_IN'
                  ? `🍽️ DINE-IN ${item.table_number ? `(T-${item.table_number})` : ''}`
                  : (item.order_type === 'TAKEAWAY' || item.order_type === 'PICKUP')
                  ? '🛍️ PICKUP'
                  : '🛵 DELIVERY'}
              </Text>
            </View>

            <View style={[styles.paymentBadge, isSuper && { backgroundColor: COLORS.superAdmin.bg, borderWidth: 1, borderColor: COLORS.superAdmin.border }]}>
              <Text style={[styles.paymentText, { color: themeMuted }]}>
                {(item.payment_method || 'COD').toUpperCase()}
              </Text>
            </View>

            <Text style={[styles.totalPrice, { color: themeAccent }]}>
              Rs. {parseFloat(item.total).toLocaleString()}
            </Text>
          </View>

          {/* Time Stamp */}
          <Text style={[styles.timeText, { color: themeMuted }]}>
            Placed: {new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </Text>

          {/* Stage-3 Fulfillment Indicator: Assigned Rider (Delivery) or Counter Ready (Pickup) */}
          {item.status === 'out_for_delivery' && isDelivery ? (
            item.rider ? (
              <View style={[styles.riderRow, isSuper && { backgroundColor: 'rgba(59, 130, 246, 0.15)' }]}>
                <Text style={[styles.riderText, isSuper && { color: '#60A5FA' }]}>
                  🛵 Assigned: {item.rider.name} ({item.rider.phone})
                </Text>
              </View>
            ) : (
              <TouchableOpacity
                style={[styles.missingRiderRow, isSuper && { backgroundColor: 'rgba(245, 158, 11, 0.14)', borderColor: 'rgba(245, 158, 11, 0.35)' }]}
                onPress={() => openDispatchModal(item)}
                activeOpacity={0.8}
              >
                <Text style={[styles.missingRiderText, isSuper && { color: '#FBBF24' }]}>
                  ⚠️ No Rider Assigned • Tap to Assign Rider
                </Text>
              </TouchableOpacity>
            )
          ) : item.status === 'out_for_delivery' && isPickup ? (
            <View style={[styles.pickupReadyRow, isSuper && { backgroundColor: 'rgba(245, 158, 11, 0.14)', borderColor: 'rgba(245, 158, 11, 0.35)' }]}>
              <Text style={[styles.pickupReadyText, isSuper && { color: '#FCD34D' }]}>
                🛍️ Packed & waiting at counter for customer pickup
              </Text>
            </View>
          ) : null}

          {/* Expanded Items & Details */}
          {isExpanded ? (
            <View style={styles.expandedContent}>
              <View style={[styles.divider, { backgroundColor: themeBorder }]} />
              <Text style={[styles.sectionHeader, { color: themeMuted }]}>
                Order Items ({item.items?.length || 0})
              </Text>
              {item.items?.map((it, idx) => (
                <View key={it.id || idx} style={[styles.itemRowWrapper, { borderBottomColor: themeBorder }]}>
                  <View style={styles.itemRow}>
                    <Text style={[styles.itemQty, { color: themeAccent }]}>{it.quantity}x</Text>
                    <Text style={[styles.itemName, { color: themeText }]} numberOfLines={2}>
                      {it.menu_item_name}
                    </Text>
                    <Text style={[styles.itemPrice, { color: themeSecondaryText }]}>
                      Rs. {parseFloat(it.total_price).toLocaleString()}
                    </Text>
                  </View>
                  {it.selected_options && Array.isArray(it.selected_options) && it.selected_options.length > 0 ? (
                    <View style={styles.itemOptionsRow}>
                      {it.selected_options.map((opt: any, oIdx: number) => (
                        <View
                          key={oIdx}
                          style={[
                            styles.itemOptionBadge,
                            isSuper && { backgroundColor: COLORS.superAdmin.bg, borderWidth: 1, borderColor: COLORS.superAdmin.border },
                          ]}
                        >
                          <Text style={[styles.itemOptionText, { color: themeSecondaryText }]}>
                            +{typeof opt === 'object' ? opt.name : opt}
                            {Number(opt?.price_modifier || 0) > 0 ? ` (Rs. ${Number(opt.price_modifier).toFixed(0)})` : ''}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                  {(() => {
                    const cleanNote = getCleanSpecialNotes(it.special_notes, it.selected_options);
                    return cleanNote ? (
                      <Text style={[styles.itemNoteText, isSuper && { color: '#FBBF24' }]}>
                        📝 "{cleanNote}"
                      </Text>
                    ) : null;
                  })()}
                </View>
              ))}

              {item.delivery_address ? (
                <View style={[styles.addressContainer, { backgroundColor: themeCardAlt, borderColor: themeBorder }]}>
                  <Text style={[styles.addressLabel, { color: themeMuted }]}>
                    {isPickup ? 'Pickup Location:' : isDineIn ? 'Dine-In / Table:' : 'Delivery Address:'}
                  </Text>
                  <Text style={[styles.addressText, { color: themeText }]}>{item.delivery_address}</Text>
                </View>
              ) : null}

              {item.special_instructions ? (
                <View style={[styles.notesContainer, isSuper && { backgroundColor: 'rgba(245, 158, 11, 0.12)', borderColor: 'rgba(245, 158, 11, 0.35)' }]}>
                  <Text style={[styles.notesLabel, isSuper && { color: '#FBBF24' }]}>
                    Special Instructions:
                  </Text>
                  <Text style={[styles.notesText, isSuper && { color: '#FDE68A' }]}>
                    {item.special_instructions}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Action Buttons */}
          {item.status !== 'delivered' && item.status !== 'cancelled' ? (
            <View style={[styles.actionRow, { borderTopColor: themeBorder }]}>
              {isUpdating ? (
                <ActivityIndicator color={themeAccent} style={{ flex: 1, paddingVertical: 8 }} />
              ) : (
                <>
                  {item.status === 'received' && (
                    <Button
                      title="🍳 Start Preparing"
                      variant="primary"
                      size="sm"
                      themeMode={themeMode}
                      onPress={() => handleAdvanceStatus(item)}
                      style={styles.actionPrimaryBtn}
                    />
                  )}

                  {item.status === 'preparing' && (
                    isDelivery ? (
                      <Button
                        title="🛵 Dispatch Order"
                        variant="secondary"
                        size="sm"
                        themeMode={themeMode}
                        onPress={() => handleAdvanceStatus(item)}
                        style={styles.actionPrimaryBtn}
                      />
                    ) : isPickup ? (
                      <Button
                        title="🛍️ Mark Ready for Pickup"
                        variant="primary"
                        size="sm"
                        themeMode={themeMode}
                        onPress={() => handleAdvanceStatus(item)}
                        style={styles.actionPrimaryBtn}
                      />
                    ) : (
                      <Button
                        title="🍽️ Mark Served / Done"
                        variant="success"
                        size="sm"
                        themeMode={themeMode}
                        onPress={() => handleAdvanceStatus(item)}
                        style={styles.actionPrimaryBtn}
                      />
                    )
                  )}

                  {item.status === 'out_for_delivery' && (
                    <Button
                      title={isPickup ? '✅ Mark Picked Up' : '✅ Mark Delivered'}
                      variant="success"
                      size="sm"
                      themeMode={themeMode}
                      onPress={() => handleAdvanceStatus(item)}
                      style={styles.actionPrimaryBtn}
                    />
                  )}

                  {!(isDelivery && item.status === 'out_for_delivery') && (
                    <Button
                      title="Cancel"
                      variant="outline"
                      size="sm"
                      themeMode={themeMode}
                      onPress={() => openCancelModal(item)}
                      textStyle={{ color: COLORS.danger }}
                      style={[styles.actionCancelBtn, isSuper && { borderColor: 'rgba(239, 68, 68, 0.45)' }]}
                    />
                  )}
                </>
              )}
            </View>
          ) : null}
        </View>
      </Card>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: themeBg }]} edges={['left', 'right']}>
      <StatusBar
        barStyle={isSuper ? 'light-content' : 'dark-content'}
        backgroundColor={themeBg}
      />

      {/* HQ Search & Multi-Brand Filter Panel */}
      {isSuper ? (
        <View style={[styles.hqFilterPanel, { backgroundColor: themeCard, borderBottomColor: themeBorder }]}>
          <View style={[styles.hqSearchBox, { backgroundColor: themeBg, borderColor: themeBorder }]}>
            <Text style={styles.hqSearchIcon}>🔍</Text>
            <TextInput
              style={[styles.hqSearchInput, { color: themeText }]}
              placeholder="Search order ID, customer, phone, brand..."
              placeholderTextColor={themeMuted}
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {searchQuery ? (
              <TouchableOpacity
                onPress={() => setSearchQuery('')}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={{ color: themeMuted, fontSize: 16, paddingHorizontal: 4 }}>✕</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Brand Filter Chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.hqChipsScroll}
          >
            <TouchableOpacity
              style={[
                styles.hqChip,
                brandFilter === 'ALL' && { backgroundColor: themeAccent, borderColor: themeAccent },
              ]}
              onPress={() => {
                setBrandFilter('ALL');
                setBranchFilter('ALL');
              }}
            >
              <Text
                style={[
                  styles.hqChipText,
                  { color: brandFilter === 'ALL' ? '#FFFFFF' : themeSecondaryText },
                ]}
              >
                🌐 All Brands
              </Text>
            </TouchableOpacity>
            {restaurantsList.map((rest) => {
              const isSelected = String(brandFilter) === String(rest.id);
              return (
                <TouchableOpacity
                  key={rest.id}
                  style={[
                    styles.hqChip,
                    isSelected && { backgroundColor: themeAccent, borderColor: themeAccent },
                  ]}
                  onPress={() => {
                    setBrandFilter(String(rest.id));
                    setBranchFilter('ALL');
                  }}
                >
                  <Text
                    style={[
                      styles.hqChipText,
                      { color: isSelected ? '#FFFFFF' : themeSecondaryText },
                    ]}
                  >
                    🏪 {formatBrandName(rest.name, rest.slug)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Brand-Scoped Branch Filter Chips */}
          {brandFilter !== 'ALL' && selectedBrandBranches.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[styles.hqChipsScroll, { marginTop: 6 }]}
            >
              <TouchableOpacity
                style={[
                  styles.hqSubChip,
                  branchFilter === 'ALL' && styles.hqSubChipActive,
                ]}
                onPress={() => setBranchFilter('ALL')}
              >
                <Text
                  style={[
                    styles.hqSubChipText,
                    { color: branchFilter === 'ALL' ? '#FFFFFF' : themeMuted },
                  ]}
                >
                  All Branches
                </Text>
              </TouchableOpacity>
              {selectedBrandBranches.map((br: any) => {
                const isSelected = String(branchFilter) === String(br.id);
                return (
                  <TouchableOpacity
                    key={br.id}
                    style={[styles.hqSubChip, isSelected && styles.hqSubChipActive]}
                    onPress={() => setBranchFilter(String(br.id))}
                  >
                    <Text
                      style={[
                        styles.hqSubChipText,
                        { color: isSelected ? '#FFFFFF' : themeMuted },
                      ]}
                    >
                      📍 {br.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : null}

          {/* Order Type Filter Chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[styles.hqChipsScroll, { marginTop: 6 }]}
          >
            {[
              { key: 'ALL', label: 'All Types' },
              { key: 'DELIVERY', label: '🛵 Delivery' },
              { key: 'PICKUP', label: '🛍️ Pickup' },
              { key: 'DINE_IN', label: '🍽️ Dine-In' },
            ].map((ot) => {
              const isSelected = orderTypeFilter === ot.key;
              return (
                <TouchableOpacity
                  key={ot.key}
                  style={[
                    styles.hqSubChip,
                    isSelected && { backgroundColor: 'rgba(59, 130, 246, 0.25)', borderColor: themeAccent },
                  ]}
                  onPress={() => setOrderTypeFilter(ot.key)}
                >
                  <Text
                    style={[
                      styles.hqSubChipText,
                      { color: isSelected ? '#93C5FD' : themeMuted },
                    ]}
                  >
                    {ot.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              style={[
                styles.hqSubChip,
                includeInactive && { backgroundColor: 'rgba(139, 92, 246, 0.22)', borderColor: '#8B5CF6' },
              ]}
              onPress={() => setIncludeInactive((v) => !v)}
            >
              <Text
                style={[
                  styles.hqSubChipText,
                  { color: includeInactive ? '#C4B5FD' : themeMuted },
                ]}
              >
                {includeInactive ? '🧪 Sandbox: On' : '🧪 Sandbox: Off'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      ) : null}

      {/* Header Tabs */}
      <View
        style={[
          styles.tabContainer,
          { backgroundColor: themeCard, borderBottomColor: themeBorder },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.tab,
            { backgroundColor: themeCardAlt, borderColor: themeBorder },
            activeTab === 'active' && [
              styles.tabActive,
              isSuper && {
                backgroundColor: COLORS.superAdmin.tint,
                borderColor: COLORS.superAdmin.accent,
              },
            ],
          ]}
          onPress={() => {
            setActiveTab('active');
            if (statusFilter === 'delivered' || statusFilter === 'cancelled') {
              setStatusFilter('ALL');
            }
          }}
          activeOpacity={0.8}
        >
          <View style={styles.tabContentCol}>
            <View style={styles.tabTitleRow}>
              <Text
                style={[
                  styles.tabText,
                  { color: themeMuted },
                  activeTab === 'active' && [
                    styles.tabTextActive,
                    { color: themeAccent },
                  ],
                ]}
              >
                Active
              </Text>
              <View
                style={[
                  styles.countBadge,
                  isSuper && { backgroundColor: COLORS.superAdmin.border },
                  activeTab === 'active' && { backgroundColor: themeAccent },
                ]}
              >
                <Text
                  style={[
                    styles.countBadgeText,
                    isSuper && { color: themeText },
                    activeTab === 'active' && styles.countBadgeTextActive,
                  ]}
                >
                  {scopedOrders.filter((o) => o.status === 'received' || o.status === 'preparing' || o.status === 'out_for_delivery').length}
                </Text>
              </View>
            </View>
            {newOrderCount > 0 ? (
              <View style={styles.newPill}>
                <Text style={styles.newPillText}>🔥 {newOrderCount} NEW</Text>
              </View>
            ) : null}
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.tab,
            { backgroundColor: themeCardAlt, borderColor: themeBorder },
            activeTab === 'delivered' && [
              styles.tabActive,
              isSuper && {
                backgroundColor: COLORS.superAdmin.tint,
                borderColor: COLORS.superAdmin.accent,
              },
            ],
          ]}
          onPress={() => {
            setActiveTab('delivered');
            setStatusFilter('ALL');
          }}
          activeOpacity={0.8}
        >
          <View style={styles.tabTitleRow}>
            <Text
              style={[
                styles.tabText,
                { color: themeMuted },
                activeTab === 'delivered' && [
                  styles.tabTextActive,
                  { color: themeAccent },
                ],
              ]}
            >
              Completed
            </Text>
            <View
              style={[
                styles.countBadge,
                isSuper && { backgroundColor: COLORS.superAdmin.border },
                activeTab === 'delivered' && { backgroundColor: themeAccent },
              ]}
            >
              <Text
                style={[
                  styles.countBadgeText,
                  isSuper && { color: themeText },
                  activeTab === 'delivered' && styles.countBadgeTextActive,
                ]}
              >
                {scopedOrders.filter((o) => o.status === 'delivered').length}
              </Text>
            </View>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.tab,
            { backgroundColor: themeCardAlt, borderColor: themeBorder },
            activeTab === 'cancelled' && [
              styles.tabActive,
              isSuper && {
                backgroundColor: COLORS.superAdmin.tint,
                borderColor: COLORS.superAdmin.accent,
              },
            ],
          ]}
          onPress={() => {
            setActiveTab('cancelled');
            setStatusFilter('ALL');
          }}
          activeOpacity={0.8}
        >
          <View style={styles.tabTitleRow}>
            <Text
              style={[
                styles.tabText,
                { color: themeMuted },
                activeTab === 'cancelled' && [
                  styles.tabTextActive,
                  { color: themeAccent },
                ],
              ]}
            >
              Cancelled
            </Text>
            <View
              style={[
                styles.countBadge,
                isSuper && { backgroundColor: COLORS.superAdmin.border },
                activeTab === 'cancelled' && { backgroundColor: themeAccent },
              ]}
            >
              <Text
                style={[
                  styles.countBadgeText,
                  isSuper && { color: themeText },
                  activeTab === 'cancelled' && styles.countBadgeTextActive,
                ]}
              >
                {scopedOrders.filter((o) => o.status === 'cancelled').length}
              </Text>
            </View>
          </View>
        </TouchableOpacity>
      </View>

      {/* HQ Active Sub-Status Filter Row */}
      {isSuper && activeTab === 'active' ? (
        <View style={[styles.subStatusBar, { backgroundColor: themeBg, borderBottomColor: themeBorder }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hqChipsScroll}>
            {[
              { key: 'ALL', label: 'All Active' },
              { key: 'received', label: '📥 Received' },
              { key: 'preparing', label: '🍳 Preparing' },
              { key: 'out_for_delivery', label: '🛵 On Delivery' },
            ].map((st) => {
              const isSelected = statusFilter === st.key;
              return (
                <TouchableOpacity
                  key={st.key}
                  style={[
                    styles.hqSubChip,
                    isSelected && { backgroundColor: themeAccent, borderColor: themeAccent },
                  ]}
                  onPress={() => setStatusFilter(st.key)}
                >
                  <Text
                    style={[
                      styles.hqSubChipText,
                      { color: isSelected ? '#FFFFFF' : themeSecondaryText },
                    ]}
                  >
                    {st.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {/* Main Order List */}
      {error && orders.length === 0 ? (
        <ErrorState
          title="Orders Sync Failed"
          message={error}
          onRetry={() => dispatch(fetchOrdersThunk(buildOrderQueryParams({ isRefresh: true })))}
          retryLabel="Retry Live Feed"
          themeMode={themeMode}
        />
      ) : isLoading && orders.length === 0 ? (
        <LoadingState
          message="Fetching live kitchen orders..."
          themeMode={themeMode}
        />
      ) : (
        <FlatList
          data={filteredOrders}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderOrderCard}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              colors={[themeAccent]}
              tintColor={themeAccent}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon={activeTab === 'active' ? '📦' : activeTab === 'delivered' ? '✅' : '🚫'}
              title={
                statusFilter !== 'ALL' && activeTab === 'active'
                  ? `No ${statusFilter.replace(/_/g, ' ').toUpperCase()} Orders`
                  : activeTab === 'active'
                  ? 'No Active Orders'
                  : `No ${activeTab.toUpperCase()} Orders`
              }
              description={
                isSuper && (brandFilter !== 'ALL' || searchQuery.trim() || statusFilter !== 'ALL' || orderTypeFilter !== 'ALL')
                  ? 'No HQ orders match your active brand, status, or search filters.'
                  : activeTab === 'active'
                  ? 'No active orders requiring attention right now. New customer orders will ring here automatically.'
                  : `No orders found in the ${activeTab} stage.`
              }
              themeMode={themeMode}
            />
          }
        />
      )}

      {/* Rider Dispatch Modal */}
      <Modal
        visible={dispatchModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setDispatchModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setDispatchModalVisible(false)}
          />
          <View style={[styles.modalCard, { backgroundColor: themeCard, borderColor: themeBorder, borderWidth: isSuper ? 1 : 0 }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: themeText }]}>Assign Delivery Rider</Text>
                <Text style={[styles.modalSubtitle, { color: themeMuted }]}>
                  Order ID: {dispatchTargetOrder?.display_order_id || `#${dispatchTargetOrder?.id}`}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setDispatchModalVisible(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Text style={{ color: themeMuted, fontSize: 18, fontWeight: 'bold', padding: 4 }}>✕</Text>
              </TouchableOpacity>
            </View>

            {loadingRiders ? (
              <ActivityIndicator color={themeAccent} style={{ marginVertical: SPACING.md }} />
            ) : availableRiders.length === 0 ? (
              <View style={[styles.emptyRiderBox, isSuper && { backgroundColor: 'rgba(245, 158, 11, 0.14)' }]}>
                <Text style={[styles.emptyRiderText, isSuper && { color: '#FBBF24' }]}>
                  ⚠️ No available riders found for this branch.
                </Text>
                <TouchableOpacity
                  style={[styles.rosterShortcutBtn, { backgroundColor: themeAccent }]}
                  onPress={() => {
                    const targetOrder = dispatchTargetOrder;
                    setDispatchModalVisible(false);
                    if (navigation) {
                      navigation.navigate('RiderManagement', {
                        restaurantId: targetOrder?.restaurant ?? undefined,
                        branchId: targetOrder?.branch_id ?? undefined,
                        branchName: targetOrder?.branch_name ?? undefined,
                        navNonce: Date.now(),
                      });
                    }
                  }}
                >
                  <Text style={styles.rosterShortcutText}>Go to Rider Roster →</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 220, marginVertical: SPACING.xs }}>
                {availableRiders.map((r) => {
                  const isAvail = r.status === 'AVAILABLE' && r.is_active;
                  const isSelected = selectedRiderId === r.id;

                  return (
                    <TouchableOpacity
                      key={r.id}
                      disabled={!isAvail}
                      style={[
                        styles.riderOption,
                        { backgroundColor: themeCardAlt, borderColor: themeBorder },
                        isSelected && {
                          borderColor: themeAccent,
                          backgroundColor: isSuper ? COLORS.superAdmin.tint : COLORS.primaryTint,
                        },
                        !isAvail && { opacity: 0.55 },
                      ]}
                      onPress={() => isAvail && setSelectedRiderId(r.id)}
                      activeOpacity={isAvail ? 0.8 : 1}
                    >
                      <Text style={styles.radioDot}>
                        {!isAvail ? '🔒' : isSelected ? '🔘' : '⚪'}
                      </Text>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.riderOptionName, { color: !isAvail ? themeMuted : themeText }]}>
                          {r.name} {!isAvail ? `(Unavailable)` : ''}
                        </Text>
                        <Text style={[styles.riderOptionSub, { color: themeMuted }]}>
                          📞 {r.phone} | {r.vehicle_type}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.riderOptionStatus,
                          {
                            color: isAvail
                              ? COLORS.success
                              : r.status === 'ON_DELIVERY'
                              ? COLORS.warningDark
                              : COLORS.danger,
                          },
                        ]}
                      >
                        {isAvail
                          ? '🟢 Available'
                          : r.status === 'ON_DELIVERY'
                          ? '🛵 Busy (On Delivery)'
                          : '⛔ Offline'}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            <View style={styles.modalActions}>
              <Button
                title="Cancel"
                variant="outline"
                themeMode={themeMode}
                size="md"
                onPress={() => setDispatchModalVisible(false)}
                style={[styles.modalBtn, { flex: 0.85 }]}
              />
              <Button
                title="Confirm Dispatch"
                variant="primary"
                themeMode={themeMode}
                size="md"
                onPress={handleConfirmDispatch}
                isLoading={dispatchSubmitting}
                disabled={
                  !selectedRiderId ||
                  availableRiders.length === 0 ||
                  !availableRiders.some((r) => r.id === selectedRiderId && r.status === 'AVAILABLE' && r.is_active)
                }
                style={[styles.modalBtn, { flex: 1.25, paddingHorizontal: 10 }]}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Cancellation Modal */}
      <Modal
        visible={cancelModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCancelModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setCancelModalVisible(false)}
          />
          <View style={[styles.modalCard, { backgroundColor: themeCard, borderColor: themeBorder, borderWidth: isSuper ? 1 : 0 }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: themeText }]}>Cancel Order</Text>
                <Text style={[styles.modalSubtitle, { color: themeMuted }]}>
                  Order ID: {cancelTargetOrder?.display_order_id || `#${cancelTargetOrder?.id}`}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setCancelModalVisible(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Text style={{ color: themeMuted, fontSize: 18, fontWeight: 'bold', padding: 4 }}>✕</Text>
              </TouchableOpacity>
            </View>

            {cancelError ? (
              <View style={styles.modalErrorContainer}>
                <Text style={styles.modalErrorText}>{cancelError}</Text>
              </View>
            ) : null}

            <Text style={[styles.modalLabel, { color: themeText }]}>Cancellation Reason (Required):</Text>
            <TextInput
              style={[
                styles.modalInput,
                { backgroundColor: themeCardAlt, borderColor: themeBorder, color: themeText },
              ]}
              value={cancellationReason}
              onChangeText={setCancellationReason}
              placeholder="e.g. Out of stock item, Customer requested cancellation"
              placeholderTextColor={themeMuted}
              multiline
              numberOfLines={3}
            />

            <View style={styles.modalActions}>
              <Button
                title="Go Back"
                variant="outline"
                themeMode={themeMode}
                size="md"
                onPress={() => setCancelModalVisible(false)}
                style={styles.modalBtn}
              />
              <Button
                title="Confirm Cancel"
                variant="destructive"
                themeMode={themeMode}
                size="md"
                onPress={handleConfirmCancel}
                isLoading={actionLoadingId !== null}
                style={styles.modalBtn}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.branchManager.bg,
  },
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs + 2,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.neutral200,
    gap: 6,
  },
  tab: {
    flex: 1,
    paddingVertical: SPACING.xs + 4,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.md,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    minHeight: 46,
  },
  tabActive: {
    backgroundColor: COLORS.primaryTint,
    borderColor: 'rgba(234, 88, 12, 0.4)',
    borderWidth: 1.5,
  },
  tabContentCol: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  tabText: {
    color: COLORS.neutral600,
    fontSize: 12,
    fontWeight: '600',
  },
  tabTextActive: {
    color: COLORS.branchManager.primary,
    fontWeight: '700',
  },
  countBadge: {
    backgroundColor: '#E2E8F0',
    borderRadius: RADIUS.round,
    paddingHorizontal: 5,
    paddingVertical: 1,
    minWidth: 18,
    alignItems: 'center',
  },
  countBadgeActive: {
    backgroundColor: COLORS.branchManager.primary,
  },
  countBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.neutral700,
  },
  countBadgeTextActive: {
    color: '#FFFFFF',
  },
  newPill: {
    backgroundColor: COLORS.danger,
    borderRadius: RADIUS.round,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    marginTop: 2,
  },
  newPillText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
  },
  listContent: {
    padding: SPACING.md,
    paddingBottom: 110,
  },
  hqFilterPanel: {
    paddingHorizontal: SPACING.sm,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.xs + 2,
    borderBottomWidth: 1,
  },
  hqSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    height: 38,
    marginBottom: SPACING.xs + 2,
  },
  hqSearchIcon: {
    fontSize: 14,
    marginRight: 6,
  },
  hqSearchInput: {
    flex: 1,
    fontSize: 13,
    padding: 0,
  },
  hqChipsScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: SPACING.sm,
  },
  hqChip: {
    flexShrink: 0,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.round,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  hqChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  hqSubChip: {
    flexShrink: 0,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.round,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  hqSubChipActive: {
    backgroundColor: COLORS.superAdmin.primary,
    borderColor: COLORS.superAdmin.accent,
  },
  hqSubChipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  subStatusBar: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs + 2,
    borderBottomWidth: 1,
  },
  hqSourceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: SPACING.xs,
  },
  hqBrandBadge: {
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.xs,
  },
  hqBrandBadgeText: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '700',
  },
  hqBranchBadge: {
    backgroundColor: 'rgba(148, 163, 184, 0.14)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.xs,
  },
  hqBranchBadgeText: {
    color: '#CBD5E1',
    fontSize: 11,
    fontWeight: '600',
  },
  loadingCenter: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    color: COLORS.neutral500,
    marginTop: SPACING.sm,
    fontSize: 14,
  },
  cardContainer: {
    marginBottom: SPACING.md,
  },
  cardInner: {
    padding: SPACING.md,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  idBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    flex: 1,
    flexShrink: 1,
    marginRight: 6,
  },
  displayId: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.dark,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  customerName: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.dark,
  },
  phoneText: {
    fontSize: 13,
    color: COLORS.neutral600,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  typeBadge: {
    backgroundColor: COLORS.neutral100,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.xs,
    marginRight: SPACING.xs,
  },
  typeText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.neutral700,
  },
  paymentBadge: {
    backgroundColor: COLORS.neutral100,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.xs,
    marginRight: SPACING.sm,
  },
  paymentText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.neutral600,
  },
  totalPrice: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.branchManager.primary,
    marginLeft: 'auto',
  },
  timeText: {
    fontSize: 11,
    color: COLORS.neutral400,
    marginBottom: SPACING.xs,
  },
  riderRow: {
    backgroundColor: COLORS.infoLight,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: RADIUS.xs,
    marginTop: 2,
    marginBottom: SPACING.xs,
  },
  riderText: {
    fontSize: 12,
    color: COLORS.info,
    fontWeight: '600',
  },
  missingRiderRow: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: RADIUS.xs,
    marginTop: 2,
    marginBottom: SPACING.xs,
  },
  missingRiderText: {
    fontSize: 12,
    color: '#D97706',
    fontWeight: '700',
  },
  pickupReadyRow: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 5,
    borderRadius: RADIUS.xs,
    marginTop: 2,
    marginBottom: SPACING.xs,
  },
  pickupReadyText: {
    fontSize: 12,
    color: '#B45309',
    fontWeight: '700',
  },
  expandedContent: {
    marginTop: SPACING.xs,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.neutral200,
    marginVertical: SPACING.xs,
  },
  sectionHeader: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.neutral500,
    marginBottom: 4,
  },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: 3,
  },
  itemQty: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.branchManager.primary,
    width: 24,
  },
  itemName: {
    fontSize: 13,
    color: COLORS.dark,
    flex: 1,
    marginRight: SPACING.xs,
  },
  itemPrice: {
    fontSize: 13,
    color: COLORS.neutral600,
    fontWeight: '600',
  },
  itemRowWrapper: {
    paddingVertical: 3,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.neutral100,
  },
  itemOptionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginLeft: 24,
    marginTop: 2,
    marginBottom: 2,
  },
  itemOptionBadge: {
    backgroundColor: COLORS.neutral100,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: RADIUS.xs,
  },
  itemOptionText: {
    fontSize: 10,
    color: COLORS.neutral700,
    fontWeight: '600',
  },
  itemNoteText: {
    fontSize: 11,
    fontStyle: 'italic',
    color: '#B45309',
    marginLeft: 24,
    marginTop: 1,
    marginBottom: 2,
  },
  addressContainer: {
    marginTop: SPACING.xs,
    backgroundColor: COLORS.neutral50,
    padding: SPACING.xs + 2,
    borderRadius: RADIUS.xs,
    borderWidth: 1,
    borderColor: COLORS.neutral200,
  },
  addressLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.neutral500,
  },
  addressText: {
    fontSize: 12,
    color: COLORS.dark,
    marginTop: 1,
  },
  notesContainer: {
    marginTop: SPACING.xs,
    backgroundColor: '#FFFBEB',
    padding: SPACING.xs + 2,
    borderRadius: RADIUS.xs,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  notesLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#D97706',
  },
  notesText: {
    fontSize: 12,
    color: '#92400E',
    marginTop: 1,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACING.sm,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.neutral100,
    gap: SPACING.sm,
  },
  actionPrimaryBtn: {
    flex: 1,
  },
  actionCancelBtn: {
    paddingHorizontal: 12,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xxl,
  },
  emptyIcon: {
    fontSize: 48,
    marginBottom: SPACING.md,
  },
  emptyTitle: {
    ...TYPOGRAPHY.h2,
    color: COLORS.dark,
  },
  emptySubtitle: {
    fontSize: 13,
    color: COLORS.neutral500,
    textAlign: 'center',
    marginTop: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    ...SHADOWS.large,
  },
  modalTitle: {
    ...TYPOGRAPHY.h2,
    color: COLORS.dark,
  },
  modalSubtitle: {
    fontSize: 13,
    color: COLORS.neutral500,
    marginBottom: SPACING.md,
  },
  emptyRiderBox: {
    padding: SPACING.md,
    backgroundColor: '#FFFBEB',
    borderRadius: RADIUS.sm,
    marginBottom: SPACING.md,
    alignItems: 'center',
  },
  emptyRiderText: {
    color: '#B45309',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  rosterShortcutBtn: {
    marginTop: SPACING.sm,
    backgroundColor: COLORS.branchManager.primary,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 2,
    borderRadius: RADIUS.sm,
  },
  rosterShortcutText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  riderOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    borderWidth: 1.5,
    borderColor: COLORS.neutral200,
    marginBottom: 6,
    backgroundColor: COLORS.card,
  },
  riderOptionSelected: {
    borderColor: COLORS.branchManager.primary,
    backgroundColor: COLORS.primaryTint,
  },
  radioDot: {
    fontSize: 16,
    marginRight: SPACING.sm,
  },
  riderOptionName: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.dark,
  },
  riderOptionSub: {
    fontSize: 11,
    color: COLORS.neutral500,
  },
  riderOptionStatus: {
    fontSize: 11,
    fontWeight: '700',
  },
  modalErrorContainer: {
    backgroundColor: COLORS.dangerLight,
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    marginBottom: SPACING.sm,
  },
  modalErrorText: {
    color: COLORS.danger,
    fontSize: 12,
    fontWeight: '600',
  },
  modalLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.dark,
    marginBottom: 4,
  },
  modalInput: {
    backgroundColor: COLORS.neutral50,
    borderWidth: 1,
    borderColor: COLORS.neutral300,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    fontSize: 14,
    color: COLORS.dark,
    textAlignVertical: 'top',
    marginBottom: SPACING.md,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  modalBtn: {
    flex: 1,
  },
});
