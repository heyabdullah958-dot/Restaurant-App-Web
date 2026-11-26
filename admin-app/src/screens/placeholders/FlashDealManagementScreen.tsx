import React, { useEffect, useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  FlatList,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  RefreshControl,
  Alert,
  Switch,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, SPACING, RADIUS, SHADOWS } from '../../theme';
import { useAppDispatch, useAppSelector } from '../../store';
import {
  fetchFlashDealsThunk,
  createFlashDealThunk,
  updateFlashDealThunk,
  deleteFlashDealThunk,
} from '../../store/promoSlice';
import { FlashDeal, api, fetchRestaurants, sanitizeErrorMessage } from '../../services/api';
import {
  Card,
  ConfirmModal,
  formatHumanDateTime,
  LoadingState,
  ErrorState,
  EmptyState,
  DateTimePickerModal,
} from '../../components/ui';

const formatBrandName = (name?: string | null, slug?: string | null): string => {
  if (slug === 'dineatblue' || /dine\s*at\s*blue/i.test(name || '')) return 'Blue';
  return name || 'Brand';
};

const DAYS_OF_WEEK = [
  { key: 'MON', label: 'Mon' },
  { key: 'TUE', label: 'Tue' },
  { key: 'WED', label: 'Wed' },
  { key: 'THU', label: 'Thu' },
  { key: 'FRI', label: 'Fri' },
  { key: 'SAT', label: 'Sat' },
  { key: 'SUN', label: 'Sun' },
];

const TIME_OPTIONS = [
  '00:00', '01:00', '02:00', '03:00', '04:00', '05:00',
  '06:00', '07:00', '08:00', '09:00', '10:00', '11:00',
  '12:00', '13:00', '14:00', '15:00', '16:00', '17:00',
  '18:00', '19:00', '20:00', '21:00', '22:00', '23:00',
];

const formatTimeLabel = (timeStr: string) => {
  if (!timeStr) return '';
  const [hStr, mStr] = timeStr.split(':');
  const h = parseInt(hStr, 10);
  const m = mStr || '00';
  const ampm = h >= 12 ? 'PM' : 'AM';
  const displayH = h % 12 === 0 ? 12 : h % 12;
  return `${displayH}:${m} ${ampm}`;
};

const getDealStatus = (deal: FlashDeal) => {
  if (!deal.is_active) {
    return { label: 'DISABLED', bg: 'rgba(148, 163, 184, 0.15)', text: '#CBD5E1', border: '#64748B', icon: '⚪' };
  }
  if (deal.is_currently_active !== undefined) {
    if (deal.is_currently_active) {
      return { label: 'LIVE NOW', bg: 'rgba(34, 197, 94, 0.15)', text: '#4ADE80', border: '#22C55E', icon: '🟢' };
    }
    if (deal.timing_type === 'RECURRING_DAILY') {
      return { label: 'SCHEDULED (Daily)', bg: 'rgba(245, 158, 11, 0.15)', text: '#FBBF24', border: '#F59E0B', icon: '🌙' };
    }
  }
  const now = new Date();
  const start = deal.start_time ? new Date(deal.start_time) : now;
  const end = deal.end_time ? new Date(deal.end_time) : new Date(now.getTime() + 86400000);

  if (end < now) {
    return { label: 'EXPIRED', bg: 'rgba(239, 68, 68, 0.18)', text: '#FCA5A5', border: '#F87171', icon: '🔴' };
  }
  if (start > now) {
    return { label: 'SCHEDULED', bg: 'rgba(245, 158, 11, 0.15)', text: '#FBBF24', border: '#F59E0B', icon: '🟡' };
  }
  return { label: 'LIVE NOW', bg: 'rgba(34, 197, 94, 0.15)', text: '#4ADE80', border: '#22C55E', icon: '🟢' };
};

const STEPS = [
  { step: 1, title: 'Target', icon: '🎯' },
  { step: 2, title: 'Menu', icon: '🍔' },
  { step: 3, title: 'Discount', icon: '💰' },
  { step: 4, title: 'Timing', icon: '⏰' },
  { step: 5, title: 'Preview', icon: '👁️' },
];

export const FlashDealManagementScreen = () => {
  const dispatch = useAppDispatch();
  const { flashDeals, isLoading, isRefreshing, error } = useAppSelector((state) => state.promo);

  const [modalVisible, setModalVisible] = useState(false);
  const [modalStep, setModalStep] = useState(1);
  const [editingDeal, setEditingDeal] = useState<FlashDeal | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Delete Confirmation State
  const [deleteTarget, setDeleteTarget] = useState<FlashDeal | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Form State
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dealType, setDealType] = useState<'percentage' | 'flat' | 'bogo'>('percentage');
  const [discountValue, setDiscountValue] = useState('25');
  const [maxDiscount, setMaxDiscount] = useState('');
  const [minSubtotal, setMinSubtotal] = useState('');

  // Scope State
  const [restaurantsList, setRestaurantsList] = useState<any[]>([]);
  const [restaurantsError, setRestaurantsError] = useState<string | null>(null);
  const [selectedBrandId, setSelectedBrandId] = useState<number | null>(null);
  const [selectedBranchId, setSelectedBranchId] = useState<number | null>(null);
  const [orderMode, setOrderMode] = useState<'ALL' | 'DELIVERY' | 'PICKUP' | 'DINE_IN'>('ALL');

  // Item Scope State
  const [itemScopeType, setItemScopeType] = useState<'ENTIRE_MENU' | 'CATEGORY' | 'SPECIFIC_ITEMS'>('ENTIRE_MENU');
  const [brandCategories, setBrandCategories] = useState<any[]>([]);
  const [brandMenuItems, setBrandMenuItems] = useState<any[]>([]);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<number[]>([]);
  const [selectedMenuItemIds, setSelectedMenuItemIds] = useState<number[]>([]);
  const [searchItemQuery, setSearchItemQuery] = useState('');
  const [isLoadingMenu, setIsLoadingMenu] = useState(false);

  // Schedule State
  const [timingType, setTimingType] = useState<'ONE_TIME' | 'RECURRING_DAILY'>('ONE_TIME');
  const [startTime, setStartTime] = useState(new Date().toISOString());
  const [endTime, setEndTime] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    d.setHours(23, 59, 59, 0);
    return d.toISOString();
  });
  const [dailyStartTime, setDailyStartTime] = useState('00:00');
  const [dailyEndTime, setDailyEndTime] = useState('06:00');
  const [activeDays, setActiveDays] = useState<string[]>(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);
  const [validFrom, setValidFrom] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [priority, setPriority] = useState('0');
  const [maxOrders, setMaxOrders] = useState('0');
  const [redemptionResetFrequency, setRedemptionResetFrequency] = useState<'DAILY' | 'LIFETIME'>('DAILY');

  const [pickerTarget, setPickerTarget] = useState<'start' | 'end' | 'valid_from' | 'valid_until' | null>(null);

  const loadRestaurants = useCallback(async () => {
    setRestaurantsError(null);
    try {
      const res = await fetchRestaurants();
      const list = Array.isArray(res) ? res : res?.results || [];
      setRestaurantsList(
        list.map((r: any) => ({ ...r, name: formatBrandName(r.name, r.slug) }))
      );
    } catch (e: any) {
      setRestaurantsError(sanitizeErrorMessage(e));
    }
  }, []);

  useEffect(() => {
    dispatch(fetchFlashDealsThunk());
    loadRestaurants();
  }, [dispatch, loadRestaurants]);

  // Load menu items & categories when brand selection changes
  useEffect(() => {
    if (selectedBrandId) {
      loadBrandMenu(selectedBrandId);
    } else {
      setBrandCategories([]);
      setBrandMenuItems([]);
    }
  }, [selectedBrandId]);

  const loadBrandMenu = async (brandId: number) => {
    setIsLoadingMenu(true);
    try {
      const res = await api.get(`/restaurants/${brandId}/menu/`);
      const cats = res.data?.data || (Array.isArray(res.data) ? res.data : res.data?.results || []);
      setBrandCategories(cats);
      const items: any[] = [];
      cats.forEach((cat: any) => {
        (cat.items || []).forEach((item: any) => {
          items.push({ ...item, category_name: cat.name });
        });
      });
      setBrandMenuItems(items);
    } catch {
      setBrandCategories([]);
      setBrandMenuItems([]);
    } finally {
      setIsLoadingMenu(false);
    }
  };

  const selectedBrandObj = useMemo(() => {
    return restaurantsList.find((r) => r.id === selectedBrandId);
  }, [restaurantsList, selectedBrandId]);

  const branchesForSelectedBrand = useMemo(() => {
    return selectedBrandObj?.branches || [];
  }, [selectedBrandObj]);

  const filteredMenuItems = useMemo(() => {
    if (!searchItemQuery.trim()) return brandMenuItems;
    const q = searchItemQuery.toLowerCase();
    return brandMenuItems.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        (item.category_name && item.category_name.toLowerCase().includes(q))
    );
  }, [brandMenuItems, searchItemQuery]);

  const handleRefresh = () => {
    dispatch(fetchFlashDealsThunk({ isRefresh: true }));
    loadRestaurants();
  };

  const handleToggleActive = async (deal: FlashDeal) => {
    try {
      await dispatch(
        updateFlashDealThunk({
          id: deal.id,
          data: { is_active: !deal.is_active },
        })
      ).unwrap();
    } catch (err: any) {
      Alert.alert(
        'Toggle Failed',
        typeof err === 'string' ? err : err?.message || 'Could not update deal status.'
      );
    }
  };

  const handleSelectBrand = (brandId: number | null) => {
    if (brandId !== selectedBrandId) {
      setSelectedBrandId(brandId);
      setSelectedBranchId(null);
      setSelectedCategoryIds([]);
      setSelectedMenuItemIds([]);
      setSearchItemQuery('');
    }
  };

  const openAddModal = () => {
    setEditingDeal(null);
    setModalStep(1);
    setTitle('');
    setDescription('');
    setDealType('percentage');
    setDiscountValue('25');
    setMaxDiscount('');
    setMinSubtotal('');
    setSelectedBrandId(null);
    setSelectedBranchId(null);
    setOrderMode('ALL');
    setItemScopeType('ENTIRE_MENU');
    setSelectedCategoryIds([]);
    setSelectedMenuItemIds([]);
    setSearchItemQuery('');
    setTimingType('ONE_TIME');
    const now = new Date();
    setStartTime(now.toISOString());
    const end = new Date();
    end.setDate(end.getDate() + 7);
    end.setHours(23, 59, 59, 0);
    setEndTime(end.toISOString());
    setDailyStartTime('00:00');
    setDailyEndTime('06:00');
    setActiveDays(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);
    setValidFrom('');
    setValidUntil('');
    setPriority('0');
    setMaxOrders('0');
    setRedemptionResetFrequency('DAILY');
    setModalVisible(true);
  };

  const openEditModal = (deal: FlashDeal) => {
    setEditingDeal(deal);
    setModalStep(1);
    setTitle(deal.title || '');
    setDescription(deal.description || '');
    setDealType((deal.deal_type as any) || 'percentage');
    setDiscountValue(String(deal.discount_value || deal.discount_percentage || '25'));
    setMaxDiscount(deal.max_discount ? String(deal.max_discount) : '');
    setMinSubtotal(deal.min_subtotal ? String(deal.min_subtotal) : '');
    setSelectedBrandId(deal.restaurant || null);
    setSelectedBranchId(deal.branch || null);
    const rawMode = (deal.order_mode || (deal.is_dine_in_only ? 'DINE_IN' : 'ALL')).toUpperCase();
    setOrderMode((rawMode === 'TAKEAWAY' ? 'PICKUP' : rawMode) as 'ALL' | 'DELIVERY' | 'PICKUP' | 'DINE_IN');
    setItemScopeType(deal.item_scope_type || 'ENTIRE_MENU');
    setSelectedCategoryIds(deal.categories || []);
    setSelectedMenuItemIds(deal.menu_items || []);
    setSearchItemQuery('');
    setTimingType(deal.timing_type || 'ONE_TIME');
    setStartTime(deal.start_time || new Date().toISOString());
    setEndTime(deal.end_time || new Date(Date.now() + 86400000 * 7).toISOString());
    setDailyStartTime(deal.daily_start_time || '00:00');
    setDailyEndTime(deal.daily_end_time || '06:00');
    setActiveDays(deal.active_days || ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);
    setValidFrom(deal.valid_from || '');
    setValidUntil(deal.valid_until || '');
    setPriority(String(deal.priority || 0));
    setMaxOrders(String(deal.max_orders || 0));
    setRedemptionResetFrequency(deal.redemption_reset_frequency || 'DAILY');
    setModalVisible(true);
  };

  const toggleCategorySelection = (catId: number) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  const toggleMenuItemSelection = (itemId: number) => {
    setSelectedMenuItemIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]
    );
  };

  const toggleDaySelection = (dayKey: string) => {
    setActiveDays((prev) =>
      prev.includes(dayKey) ? prev.filter((d) => d !== dayKey) : [...prev, dayKey]
    );
  };

  const validateNumericLimits = (): boolean => {
    if (dealType === 'percentage' && maxDiscount.trim() !== '') {
      const mDisc = Number(maxDiscount.trim());
      if (!Number.isFinite(mDisc) || mDisc < 0) {
        Alert.alert('Validation Error', 'Max discount cap must be 0 or greater.');
        return false;
      }
    }
    if (minSubtotal.trim() !== '') {
      const minSub = Number(minSubtotal.trim());
      if (!Number.isFinite(minSub) || minSub < 0) {
        Alert.alert('Validation Error', 'Min subtotal must be 0 or greater.');
        return false;
      }
    }
    if (maxOrders.trim() !== '') {
      const maxOrd = Number(maxOrders.trim());
      if (!Number.isInteger(maxOrd) || maxOrd < 0) {
        Alert.alert('Validation Error', 'Max orders cap must be a non-negative whole number.');
        return false;
      }
    }
    if (priority.trim() !== '') {
      const prio = Number(priority.trim());
      if (!Number.isInteger(prio) || prio < 0) {
        Alert.alert('Validation Error', 'Priority rank must be a non-negative whole number.');
        return false;
      }
    }
    return true;
  };

  const handleNextStep = () => {
    if (modalStep === 1) {
      if (!title.trim()) {
        Alert.alert('Validation Error', 'Please enter a campaign title.');
        return;
      }
    } else if (modalStep === 2) {
      if (itemScopeType === 'CATEGORY' && selectedCategoryIds.length === 0) {
        Alert.alert('Validation Error', 'Please select at least one menu category.');
        return;
      }
      if (itemScopeType === 'SPECIFIC_ITEMS' && selectedMenuItemIds.length === 0) {
        Alert.alert('Validation Error', 'Please select at least one menu item.');
        return;
      }
    } else if (modalStep === 3) {
      const val = Number(discountValue.trim());
      if (!discountValue.trim() || !Number.isFinite(val) || val <= 0) {
        Alert.alert('Validation Error', 'Please enter a valid positive discount value.');
        return;
      }
      if (dealType === 'percentage' && val > 100) {
        Alert.alert('Validation Error', 'Percentage discount cannot exceed 100%.');
        return;
      }
      if (!validateNumericLimits()) return;
    } else if (modalStep === 4) {
      if (timingType === 'ONE_TIME') {
        const sDate = new Date(startTime);
        const eDate = new Date(endTime);
        if (isNaN(sDate.getTime()) || isNaN(eDate.getTime())) {
          Alert.alert('Validation Error', 'Please select valid start and end dates.');
          return;
        }
        if (eDate <= sDate) {
          Alert.alert('Validation Error', 'End Time must strictly be after Start Time.');
          return;
        }
      } else {
        if (activeDays.length === 0) {
          Alert.alert('Validation Error', 'Please select at least one active day for recurring deals.');
          return;
        }
      }
      if (!validateNumericLimits()) return;
    }
    setModalStep((prev) => Math.min(5, prev + 1));
  };

  const handleSaveDeal = async () => {
    if (!title.trim() || !discountValue.trim()) {
      Alert.alert('Validation Error', 'Please enter flash deal title and discount value.');
      return;
    }

    const val = parseFloat(discountValue);
    if (!Number.isFinite(val) || val <= 0) {
      Alert.alert('Validation Error', 'Discount value must be greater than zero.');
      return;
    }
    if (dealType === 'percentage' && val > 100) {
      Alert.alert('Validation Error', 'Percentage discount cannot exceed 100%.');
      return;
    }
    if (!validateNumericLimits()) return;

    const payload: any = {
      title: title.trim(),
      description: description.trim(),
      deal_type: dealType,
      discount_value: val,
      discount_percentage: val,
      max_discount: dealType === 'percentage' && maxDiscount.trim() ? parseFloat(maxDiscount) : null,
      min_subtotal: minSubtotal.trim() ? parseFloat(minSubtotal) : 0,
      restaurant: selectedBrandId,
      branch: selectedBranchId,
      order_mode: orderMode,
      item_scope_type: itemScopeType,
      categories: itemScopeType === 'CATEGORY' ? selectedCategoryIds : [],
      menu_items: itemScopeType === 'SPECIFIC_ITEMS' ? selectedMenuItemIds : [],
      timing_type: timingType,
      start_time: timingType === 'ONE_TIME' ? startTime.trim() : null,
      end_time: timingType === 'ONE_TIME' ? endTime.trim() : null,
      daily_start_time: timingType === 'RECURRING_DAILY' ? dailyStartTime : null,
      daily_end_time: timingType === 'RECURRING_DAILY' ? dailyEndTime : null,
      active_days: timingType === 'RECURRING_DAILY' ? activeDays : [],
      valid_from: timingType === 'RECURRING_DAILY' && validFrom ? validFrom : null,
      valid_until: timingType === 'RECURRING_DAILY' && validUntil ? validUntil : null,
      max_orders: maxOrders.trim() ? parseInt(maxOrders, 10) : 0,
      redemption_reset_frequency: redemptionResetFrequency,
      priority: priority.trim() ? parseInt(priority, 10) : 0,
      is_active: editingDeal ? editingDeal.is_active : true,
    };

    setIsSubmitting(true);
    try {
      if (editingDeal) {
        await dispatch(updateFlashDealThunk({ id: editingDeal.id, data: payload })).unwrap();
        Alert.alert('Success', `Flash deal '${title}' updated!`);
      } else {
        await dispatch(createFlashDealThunk(payload)).unwrap();
        Alert.alert('Success', `Flash deal '${title}' created!`);
      }
      setModalVisible(false);
    } catch (err: any) {
      Alert.alert('Error', typeof err === 'string' ? err : err?.message || 'Failed to save flash deal');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDeleteDeal = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await dispatch(deleteFlashDealThunk(deleteTarget.id)).unwrap();
      setDeleteTarget(null);
    } catch (err: any) {
      Alert.alert(
        'Delete Failed',
        typeof err === 'string' ? err : err?.message || 'Failed to delete flash deal.'
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.superAdmin.bg} />

      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerTitleContainer}>
          <Text style={styles.title}>Flash Deals Engine</Text>
          <Text style={styles.subtitle} numberOfLines={2}>
            Multi-Tenant Specials, Item Scoping & Midnight Deals
          </Text>
        </View>
        <TouchableOpacity style={[styles.addButton, { flexShrink: 0 }]} onPress={openAddModal}>
          <Text style={styles.addButtonText}>+ Create</Text>
        </TouchableOpacity>
      </View>

      {/* Flash Deals List */}
      {error && flashDeals.length === 0 ? (
        <ErrorState
          title="Flash Deals Sync Notice"
          message={error}
          onRetry={handleRefresh}
          retryLabel="Retry Deals Feed"
          themeMode="super"
        />
      ) : isLoading && flashDeals.length === 0 ? (
        <LoadingState
          message="Loading Time-Limited Flash Deals..."
          themeMode="super"
        />
      ) : (
        <FlatList
          data={flashDeals}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              tintColor={COLORS.superAdmin.accent}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon="⚡"
              title="No Active Flash Deals"
              description="Create recurring daily specials, category promos, or brand-wide flash deals to boost orders."
              themeMode="super"
            />
          }
          renderItem={({ item }) => {
            const status = getDealStatus(item);
            const isRecurring = item.timing_type === 'RECURRING_DAILY';
            const redemptionsCount = item.current_redemptions ?? item.orders_used ?? 0;
            const maxCap = item.max_orders ?? 0;
            const percentClaimed = maxCap > 0 ? Math.min(100, Math.round((redemptionsCount / maxCap) * 100)) : 0;

            return (
              <Card style={styles.card} themeMode="super">
                {/* 1. Header Top Row: Icon + Title/Desc + Switch */}
                <View style={styles.cardTopRow}>
                  <View style={styles.badge}>
                    <Text style={styles.badgeIcon}>{isRecurring ? '🌙' : '⚡'}</Text>
                  </View>

                  <View style={styles.titleBox}>
                    <Text style={styles.dealTitle} numberOfLines={2}>
                      {item.title}
                    </Text>
                    <Text style={styles.dealDesc} numberOfLines={2}>
                      {item.description || 'Exclusive limited-time customer deal'}
                    </Text>
                  </View>

                  <View style={styles.switchWrapper}>
                    <Switch
                      value={item.is_active}
                      onValueChange={() => handleToggleActive(item)}
                      trackColor={{ false: '#334155', true: '#EF4444' }}
                      thumbColor="#FFF"
                    />
                  </View>
                </View>

                {/* 2. Scope & Status Badges */}
                <View style={styles.scopePillRow}>
                  <View style={styles.discountBadge}>
                    <Text style={styles.discountText}>
                      {item.discount_display_text || `${item.discount_value}% OFF`}
                    </Text>
                  </View>

                  <View style={[styles.statusPill, { backgroundColor: status.bg, borderColor: status.border }]}>
                    <Text style={[styles.statusPillText, { color: status.text }]}>
                      {status.icon} {status.label}
                    </Text>
                  </View>

                  <View style={styles.scopePill}>
                    <Text style={styles.scopePillText}>
                      🏪 {item.restaurant_name ? formatBrandName(item.restaurant_name, item.restaurant_slug) : 'All Brands'}
                      {item.branch_name ? ` · 📍 ${item.branch_name}` : ''}
                    </Text>
                  </View>

                  <View style={[styles.scopePill, { backgroundColor: 'rgba(59, 130, 246, 0.15)' }]}>
                    <Text style={[styles.scopePillText, { color: '#93C5FD' }]}>
                      {item.item_scope_type === 'SPECIFIC_ITEMS'
                        ? '🍔 Selected Items'
                        : item.item_scope_type === 'CATEGORY'
                        ? '📂 Category Promo'
                        : '🍽️ Entire Menu'}
                    </Text>
                  </View>

                  {item.order_mode && item.order_mode !== 'ALL' && (
                    <View style={[styles.scopePill, { backgroundColor: 'rgba(168, 85, 247, 0.15)' }]}>
                      <Text style={[styles.scopePillText, { color: '#D8B4FE' }]}>
                        {item.order_mode === 'DINE_IN'
                          ? '🍽️ Dine-In Only'
                          : item.order_mode === 'PICKUP' || (item.order_mode as string) === 'TAKEAWAY'
                          ? '🛍️ Pickup / Takeaway Only'
                          : '🛵 Delivery Only'}
                      </Text>
                    </View>
                  )}
                </View>

                {/* 3. Timing Row */}
                <View style={styles.timingRow}>
                  <Text style={styles.timingText}>
                    {isRecurring
                      ? `🌙 ${formatTimeLabel(item.daily_start_time || '00:00')} – ${formatTimeLabel(item.daily_end_time || '06:00')} (${(item.active_days || []).join(', ')})`
                      : `📅 ${formatHumanDateTime(item.start_time)} → ${formatHumanDateTime(item.end_time)}`}
                  </Text>
                </View>

                {/* 4. Budget & Stock Progress */}
                {maxCap > 0 && (
                  <View style={styles.stockProgressContainer}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                      <Text style={styles.stockText}>🔥 Claimed: {redemptionsCount} / {maxCap}</Text>
                      <Text style={styles.stockText}>{item.redemption_reset_frequency === 'DAILY' ? 'Nightly Reset' : 'Lifetime Cap'}</Text>
                    </View>
                    <View style={styles.progressBarBg}>
                      <View style={[styles.progressBarFill, { width: `${percentClaimed}%` }]} />
                    </View>
                  </View>
                )}

                {/* 5. Card Actions */}
                <View style={styles.cardActions}>
                  <TouchableOpacity style={styles.editButton} onPress={() => openEditModal(item)}>
                    <Text style={styles.editButtonText}>✏️ Edit Scopes & Times</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.deleteButton} onPress={() => setDeleteTarget(item)}>
                    <Text style={styles.deleteButtonText}>🗑️ Delete</Text>
                  </TouchableOpacity>
                </View>
              </Card>
            );
          }}
        />
      )}

      {/* 5-Step Wizard Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent onRequestClose={() => setModalVisible(false)}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setModalVisible(false)}
          />
          <View style={styles.modalContent}>
            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, marginRight: SPACING.sm }}>
                <Text style={styles.modalTitle}>
                  {editingDeal ? 'Edit Flash Deal' : 'Create Flash Deal'}
                </Text>
                <Text style={styles.modalSubtitle}>
                  Step {modalStep} of 5 — {STEPS[modalStep - 1].title}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setModalVisible(false)} style={styles.closeBtn}>
                <Text style={styles.closeIcon}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Step Navigation Indicator Tabs */}
            <View style={styles.stepIndicatorRow}>
              {STEPS.map((s) => {
                const isActive = modalStep === s.step;
                const isPassed = modalStep > s.step;
                return (
                  <TouchableOpacity
                    key={s.step}
                    style={[
                      styles.stepTab,
                      isActive && styles.stepTabActive,
                      isPassed && styles.stepTabPassed,
                    ]}
                    onPress={() => setModalStep(s.step)}
                  >
                    <Text style={[styles.stepTabIcon]}>{s.icon}</Text>
                    <Text
                      style={[
                        styles.stepTabLabel,
                        isActive && styles.stepTabLabelActive,
                        isPassed && styles.stepTabLabelPassed,
                      ]}
                      numberOfLines={1}
                    >
                      {s.title}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Step Content Container */}
            <ScrollView
              style={styles.formScroll}
              contentContainerStyle={styles.formScrollContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* STEP 1: Identity & Target Scope */}
              {modalStep === 1 && (
                <View>
                  <Text style={styles.sectionTitle}>Campaign Identity</Text>
                  <Text style={styles.label}>Deal Title *</Text>
                  <TextInput
                    style={styles.input}
                    value={title}
                    onChangeText={setTitle}
                    placeholder="e.g. Midnight Burger Special, BBQ Hour"
                    placeholderTextColor={COLORS.superAdmin.muted}
                  />

                  <Text style={styles.label}>Marketing Description</Text>
                  <TextInput
                    style={[styles.input, { height: 64, textAlignVertical: 'top' }]}
                    value={description}
                    onChangeText={setDescription}
                    placeholder="e.g. 30% off all smash burgers between 12am - 6am"
                    placeholderTextColor={COLORS.superAdmin.muted}
                    multiline
                  />

                  <Text style={[styles.sectionTitle, { marginTop: 16 }]}>Target Restaurant Brand</Text>
                  {restaurantsError ? (
                    <View style={styles.brandErrorRow}>
                      <Text style={styles.brandErrorText}>{restaurantsError}</Text>
                      <TouchableOpacity style={styles.retryChip} onPress={loadRestaurants}>
                        <Text style={styles.retryChipText}>Retry Brands</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    style={styles.chipRow}
                  >
                    <TouchableOpacity
                      style={[styles.chip, selectedBrandId === null && styles.chipActive]}
                      onPress={() => handleSelectBrand(null)}
                    >
                      <Text style={[styles.chipText, selectedBrandId === null && styles.chipTextActive]}>
                        🌐 All Brands (Global)
                      </Text>
                    </TouchableOpacity>
                    {restaurantsList.map((r) => (
                      <TouchableOpacity
                        key={r.id}
                        style={[styles.chip, selectedBrandId === r.id && styles.chipActive]}
                        onPress={() => handleSelectBrand(r.id)}
                      >
                        <Text style={[styles.chipText, selectedBrandId === r.id && styles.chipTextActive]}>
                          🏪 {formatBrandName(r.name, r.slug)}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>

                  {/* Cascading Branch Selector */}
                  {selectedBrandId && branchesForSelectedBrand.length > 0 && (
                    <>
                      <Text style={styles.label}>Target Branch</Text>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        style={styles.chipRow}
                      >
                        <TouchableOpacity
                          style={[styles.chip, selectedBranchId === null && styles.chipActive]}
                          onPress={() => setSelectedBranchId(null)}
                        >
                          <Text style={[styles.chipText, selectedBranchId === null && styles.chipTextActive]}>
                            📍 All Branches
                          </Text>
                        </TouchableOpacity>
                        {branchesForSelectedBrand.map((b: any) => (
                          <TouchableOpacity
                            key={b.id}
                            style={[styles.chip, selectedBranchId === b.id && styles.chipActive]}
                            onPress={() => setSelectedBranchId(b.id)}
                          >
                            <Text style={[styles.chipText, selectedBranchId === b.id && styles.chipTextActive]}>
                              📍 {b.name}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </>
                  )}

                  <Text style={styles.label}>Order Fulfillment Mode</Text>
                  <View style={styles.segmentedRow}>
                    {[
                      { key: 'ALL', label: 'All' },
                      { key: 'DELIVERY', label: '🛵 Delivery' },
                      { key: 'PICKUP', label: '🛍️ Pickup' },
                      { key: 'DINE_IN', label: '🍽️ Dine-In' },
                    ].map((mode) => (
                      <TouchableOpacity
                        key={mode.key}
                        style={[styles.segmentBtn, orderMode === mode.key && styles.segmentBtnActive]}
                        onPress={() => setOrderMode(mode.key as any)}
                      >
                        <Text
                          style={[styles.segmentText, orderMode === mode.key && styles.segmentTextActive]}
                          numberOfLines={1}
                        >
                          {mode.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              {/* STEP 2: Menu / Item Scoping */}
              {modalStep === 2 && (
                <View>
                  <Text style={styles.sectionTitle}>Menu / Item Scope</Text>
                  <Text style={styles.subLabel}>Choose how this flash deal applies to the restaurant's menu:</Text>

                  <View style={styles.segmentedRow}>
                    {[
                      { key: 'ENTIRE_MENU', label: 'Entire Menu' },
                      { key: 'CATEGORY', label: 'By Category' },
                      { key: 'SPECIFIC_ITEMS', label: 'Specific Items' },
                    ].map((scope) => (
                      <TouchableOpacity
                        key={scope.key}
                        style={[styles.segmentBtn, itemScopeType === scope.key && styles.segmentBtnActive]}
                        onPress={() => setItemScopeType(scope.key as any)}
                      >
                        <Text style={[styles.segmentText, itemScopeType === scope.key && styles.segmentTextActive]}>
                          {scope.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {itemScopeType === 'ENTIRE_MENU' && (
                    <View style={styles.infoBox}>
                      <Text style={styles.infoBoxText}>
                        ✨ This deal will automatically apply across all dishes and drinks in the menu.
                      </Text>
                    </View>
                  )}

                  {/* Category Picker */}
                  {itemScopeType === 'CATEGORY' && (
                    <View style={styles.scopeBox}>
                      <Text style={styles.subLabel}>Tap categories to include in this deal:</Text>
                      {isLoadingMenu ? (
                        <ActivityIndicator color={COLORS.superAdmin.accent} size="small" style={{ marginVertical: 12 }} />
                      ) : brandCategories.length === 0 ? (
                        <Text style={styles.hintText}>
                          {selectedBrandId
                            ? 'No categories found for this brand.'
                            : 'Please select a specific brand in Step 1 to load categories.'}
                        </Text>
                      ) : (
                        <View style={styles.wrapChipRow}>
                          {brandCategories.map((c) => {
                            const isSelected = selectedCategoryIds.includes(c.id);
                            return (
                              <TouchableOpacity
                                key={c.id}
                                style={[styles.multiChip, isSelected && styles.multiChipActive]}
                                onPress={() => toggleCategorySelection(c.id)}
                              >
                                <Text style={[styles.multiChipText, isSelected && styles.multiChipTextActive]}>
                                  {isSelected ? '✓ ' : ''}{c.name}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      )}
                    </View>
                  )}

                  {/* Specific Items Searchable Checklist */}
                  {itemScopeType === 'SPECIFIC_ITEMS' && (
                    <View style={styles.scopeBox}>
                      <Text style={styles.subLabel}>Search and select dishes:</Text>
                      <TextInput
                        style={styles.searchInput}
                        value={searchItemQuery}
                        onChangeText={setSearchItemQuery}
                        placeholder="🔍 Search dishes by name..."
                        placeholderTextColor={COLORS.superAdmin.muted}
                      />
                      <Text style={styles.selectedCountBadge}>
                        Selected: {selectedMenuItemIds.length} dishes
                      </Text>

                      {isLoadingMenu ? (
                        <ActivityIndicator color={COLORS.superAdmin.accent} size="small" style={{ marginVertical: 12 }} />
                      ) : brandMenuItems.length === 0 ? (
                        <Text style={styles.hintText}>
                          {selectedBrandId
                            ? 'No dishes found for this brand.'
                            : 'Please select a specific brand in Step 1 to load dishes.'}
                        </Text>
                      ) : (
                        <View style={styles.itemsListContainer}>
                          <ScrollView
                            nestedScrollEnabled
                            keyboardShouldPersistTaps="handled"
                            style={{ maxHeight: 220 }}
                            showsVerticalScrollIndicator={true}
                          >
                            {filteredMenuItems.map((dish) => {
                              const isSelected = selectedMenuItemIds.includes(dish.id);
                              return (
                                <TouchableOpacity
                                  key={dish.id}
                                  style={[styles.itemCheckRow, isSelected && styles.itemCheckRowActive]}
                                  onPress={() => toggleMenuItemSelection(dish.id)}
                                >
                                  <View style={[styles.checkbox, isSelected && styles.checkboxActive]}>
                                    {isSelected && <Text style={styles.checkMark}>✓</Text>}
                                  </View>
                                  <View style={{ flex: 1 }}>
                                    <Text style={styles.itemName}>{dish.name}</Text>
                                    <Text style={styles.itemCat}>{dish.category_name} · Rs. {dish.price}</Text>
                                  </View>
                                </TouchableOpacity>
                              );
                            })}
                          </ScrollView>
                        </View>
                      )}
                    </View>
                  )}
                </View>
              )}

              {/* STEP 3: Deal Mechanics & Budget Limits */}
              {modalStep === 3 && (
                <View>
                  <Text style={styles.sectionTitle}>Deal Mechanics & Discount</Text>

                  <Text style={styles.label}>Discount Type</Text>
                  <View style={styles.segmentedRow}>
                    {[
                      { key: 'percentage', label: '% Percentage' },
                      { key: 'flat', label: 'Flat Rs. Off' },
                      { key: 'bogo', label: 'Buy 1 Get 1' },
                    ].map((t) => (
                      <TouchableOpacity
                        key={t.key}
                        style={[styles.segmentBtn, dealType === t.key && styles.segmentBtnActive]}
                        onPress={() => setDealType(t.key as any)}
                      >
                        <Text style={[styles.segmentText, dealType === t.key && styles.segmentTextActive]}>
                          {t.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <View style={styles.rowInputs}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text style={styles.label}>{dealType === 'percentage' ? 'Discount % *' : 'Discount Amount (Rs.) *'}</Text>
                      <TextInput
                        style={styles.input}
                        value={discountValue}
                        onChangeText={setDiscountValue}
                        keyboardType="numeric"
                        placeholder="25"
                        placeholderTextColor={COLORS.superAdmin.muted}
                      />
                    </View>
                    {dealType === 'percentage' && (
                      <View style={{ flex: 1 }}>
                        <Text style={styles.label}>Max Cap (Rs.)</Text>
                        <TextInput
                          style={styles.input}
                          value={maxDiscount}
                          onChangeText={setMaxDiscount}
                          keyboardType="numeric"
                          placeholder="e.g. 500"
                          placeholderTextColor={COLORS.superAdmin.muted}
                        />
                      </View>
                    )}
                  </View>

                  <View style={styles.rowInputs}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text style={styles.label}>Min Subtotal (Rs.)</Text>
                      <TextInput
                        style={styles.input}
                        value={minSubtotal}
                        onChangeText={setMinSubtotal}
                        keyboardType="numeric"
                        placeholder="0"
                        placeholderTextColor={COLORS.superAdmin.muted}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.label}>Max Orders Cap</Text>
                      <TextInput
                        style={styles.input}
                        value={maxOrders}
                        onChangeText={(v) => setMaxOrders(v.replace(/[^0-9]/g, ''))}
                        keyboardType="number-pad"
                        placeholder="0 (Unlimited)"
                        placeholderTextColor={COLORS.superAdmin.muted}
                      />
                    </View>
                  </View>

                  {parseInt(maxOrders, 10) > 0 && (
                    <View style={{ marginTop: 12 }}>
                      <Text style={styles.label}>Cap Reset Frequency</Text>
                      <View style={styles.segmentedRow}>
                        <TouchableOpacity
                          style={[styles.segmentBtn, redemptionResetFrequency === 'DAILY' && styles.segmentBtnActive]}
                          onPress={() => setRedemptionResetFrequency('DAILY')}
                        >
                          <Text style={[styles.segmentText, redemptionResetFrequency === 'DAILY' && styles.segmentTextActive]}>
                            🌙 Nightly Reset
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.segmentBtn, redemptionResetFrequency === 'LIFETIME' && styles.segmentBtnActive]}
                          onPress={() => setRedemptionResetFrequency('LIFETIME')}
                        >
                          <Text style={[styles.segmentText, redemptionResetFrequency === 'LIFETIME' && styles.segmentTextActive]}>
                            🔒 Lifetime Total
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>
              )}

              {/* STEP 4: Timing & Recurring Schedule */}
              {modalStep === 4 && (
                <View>
                  <Text style={styles.sectionTitle}>Timing & Schedule</Text>

                  <Text style={styles.label}>Schedule Type</Text>
                  <View style={styles.segmentedRow}>
                    <TouchableOpacity
                      style={[styles.segmentBtn, timingType === 'ONE_TIME' && styles.segmentBtnActive]}
                      onPress={() => setTimingType('ONE_TIME')}
                    >
                      <Text style={[styles.segmentText, timingType === 'ONE_TIME' && styles.segmentTextActive]}>
                        📅 One-Time Window
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.segmentBtn, timingType === 'RECURRING_DAILY' && styles.segmentBtnActive]}
                      onPress={() => setTimingType('RECURRING_DAILY')}
                    >
                      <Text style={[styles.segmentText, timingType === 'RECURRING_DAILY' && styles.segmentTextActive]}>
                        🌙 Recurring Daily (Midnight)
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {timingType === 'ONE_TIME' ? (
                    <View style={{ marginTop: 10 }}>
                      <Text style={styles.label}>Start Date & Time</Text>
                      <View style={styles.dateSelectorRow}>
                        <Text style={styles.dateText}>{formatHumanDateTime(startTime)}</Text>
                        <TouchableOpacity
                          style={styles.changeDateBtn}
                          onPress={() => {
                            setModalVisible(false);
                            setPickerTarget('start');
                          }}
                        >
                          <Text style={styles.changeDateText}>Change</Text>
                        </TouchableOpacity>
                      </View>

                      <Text style={styles.label}>Expiry End Date & Time</Text>
                      <View style={styles.dateSelectorRow}>
                        <Text style={styles.dateText}>{formatHumanDateTime(endTime)}</Text>
                        <TouchableOpacity
                          style={styles.changeDateBtn}
                          onPress={() => {
                            setModalVisible(false);
                            setPickerTarget('end');
                          }}
                        >
                          <Text style={styles.changeDateText}>Change</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : (
                    <View style={{ marginTop: 10 }}>
                      <Text style={styles.label}>Daily Active Hours</Text>
                      <View style={{ marginBottom: SPACING.md }}>
                        <Text style={styles.subLabel}>Starts at:</Text>
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          keyboardShouldPersistTaps="handled"
                          style={styles.timeScroll}
                        >
                          {TIME_OPTIONS.map((t) => (
                            <TouchableOpacity
                              key={`start_${t}`}
                              style={[styles.timeChip, dailyStartTime === t && styles.timeChipActive]}
                              onPress={() => setDailyStartTime(t)}
                            >
                              <Text style={[styles.timeChipText, dailyStartTime === t && styles.timeChipTextActive]}>
                                {formatTimeLabel(t)}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </ScrollView>
                      </View>
                      <View style={{ marginBottom: SPACING.md }}>
                        <Text style={styles.subLabel}>Ends at:</Text>
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          keyboardShouldPersistTaps="handled"
                          style={styles.timeScroll}
                        >
                          {TIME_OPTIONS.map((t) => (
                            <TouchableOpacity
                              key={`end_${t}`}
                              style={[styles.timeChip, dailyEndTime === t && styles.timeChipActive]}
                              onPress={() => setDailyEndTime(t)}
                            >
                              <Text style={[styles.timeChipText, dailyEndTime === t && styles.timeChipTextActive]}>
                                {formatTimeLabel(t)}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </ScrollView>
                      </View>

                      <Text style={[styles.label, { marginTop: 14 }]}>Active Days of the Week</Text>
                      <View style={styles.presetRow}>
                        <TouchableOpacity
                          style={styles.presetBtn}
                          onPress={() => setActiveDays(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'])}
                        >
                          <Text style={styles.presetBtnText}>Every Day</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.presetBtn}
                          onPress={() => setActiveDays(['MON', 'TUE', 'WED', 'THU', 'FRI'])}
                        >
                          <Text style={styles.presetBtnText}>Weekdays</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.presetBtn}
                          onPress={() => setActiveDays(['SAT', 'SUN'])}
                        >
                          <Text style={styles.presetBtnText}>Weekends</Text>
                        </TouchableOpacity>
                      </View>

                      <View style={styles.daysRow}>
                        {DAYS_OF_WEEK.map((d) => {
                          const isDayActive = activeDays.includes(d.key);
                          return (
                            <TouchableOpacity
                              key={d.key}
                              style={[styles.dayCircle, isDayActive && styles.dayCircleActive]}
                              onPress={() => toggleDaySelection(d.key)}
                            >
                              <Text style={[styles.dayCircleText, isDayActive && styles.dayCircleTextActive]}>
                                {d.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  )}

                  <Text style={[styles.label, { marginTop: 14 }]}>Priority Rank (0 = Normal, 10 = Highest)</Text>
                  <TextInput
                    style={styles.input}
                    value={priority}
                    onChangeText={(v) => setPriority(v.replace(/[^0-9]/g, ''))}
                    keyboardType="number-pad"
                    placeholder="0"
                    placeholderTextColor={COLORS.superAdmin.muted}
                  />
                </View>
              )}

              {/* STEP 5: Live Preview & Publish */}
              {modalStep === 5 && (
                <View>
                  <Text style={styles.sectionTitle}>Customer App Live Preview</Text>

                  <View style={styles.previewCard}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={styles.previewBadge}>
                        {dealType === 'bogo'
                          ? '⚡ Buy 1 Get 1 Free'
                          : dealType === 'flat'
                          ? `⚡ Flat Rs. ${discountValue || 0} OFF`
                          : `⚡ ${discountValue || 0}% OFF${maxDiscount ? ` (Max Rs. ${maxDiscount})` : ''}`}
                      </Text>
                      <Text style={styles.previewTimer}>
                        {timingType === 'RECURRING_DAILY' ? '🌙 MIDNIGHT SPECIAL' : '⏳ ENDS IN 2h 45m'}
                      </Text>
                    </View>

                    <Text style={styles.previewTitle}>{title || 'Midnight Deal Title'}</Text>
                    <Text style={styles.previewDesc}>
                      {description || 'Exclusive promotional flash deal for customers'}
                    </Text>

                    <View style={styles.previewSummaryBox}>
                      <Text style={styles.previewSummaryText}>
                        🏪 Brand: {selectedBrandObj ? formatBrandName(selectedBrandObj.name, selectedBrandObj.slug) : 'All Brands (Global)'}
                      </Text>
                      <Text style={styles.previewSummaryText}>
                        🍽️ Scope: {itemScopeType === 'SPECIFIC_ITEMS' ? `${selectedMenuItemIds.length} Dishes` : itemScopeType === 'CATEGORY' ? `${selectedCategoryIds.length} Categories` : 'Entire Menu'}
                      </Text>
                      <Text style={styles.previewSummaryText}>
                        {orderMode === 'DINE_IN'
                          ? '🍽️ Mode: Dine-In Only'
                          : orderMode === 'PICKUP'
                          ? '🛍️ Mode: Pickup / Takeaway Only'
                          : orderMode === 'DELIVERY'
                          ? '🛵 Mode: Delivery Only'
                          : '🌐 Mode: All Orders'}
                      </Text>
                      <Text style={styles.previewSummaryText}>
                        ⏰ Timing: {timingType === 'RECURRING_DAILY' ? `${formatTimeLabel(dailyStartTime)} – ${formatTimeLabel(dailyEndTime)} (${activeDays.join(', ')})` : `${formatHumanDateTime(startTime)} → ${formatHumanDateTime(endTime)}`}
                      </Text>
                    </View>
                  </View>
                </View>
              )}
            </ScrollView>

            {/* Modal Bottom Action Buttons */}
            <View style={styles.modalButtons}>
              {modalStep > 1 ? (
                <TouchableOpacity style={styles.backButton} onPress={() => setModalStep((prev) => prev - 1)}>
                  <Text style={styles.backButtonText}>← Back</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity style={styles.cancelButton} onPress={() => setModalVisible(false)}>
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
              )}

              {modalStep < 5 ? (
                <TouchableOpacity style={styles.nextButton} onPress={handleNextStep}>
                  <Text style={styles.nextButtonText}>Next Step →</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity style={styles.saveButton} onPress={handleSaveDeal} disabled={isSubmitting}>
                  {isSubmitting ? (
                    <ActivityIndicator color="#FFF" />
                  ) : (
                    <Text style={styles.saveButtonText}>{editingDeal ? 'Update Deal' : 'Publish Deal ⚡'}</Text>
                  )}
                </TouchableOpacity>
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Date Time Picker Modal (unstacked sibling for iOS/Android safety) */}
      <DateTimePickerModal
        visible={pickerTarget !== null}
        initialDate={pickerTarget === 'start' ? startTime : endTime}
        title={pickerTarget === 'start' ? 'Select Start Time' : 'Select Expiry End Time'}
        themeMode="super"
        onSelect={(isoDate: string) => {
          if (pickerTarget === 'start') setStartTime(isoDate);
          else if (pickerTarget === 'end') setEndTime(isoDate);
          setPickerTarget(null);
          setModalVisible(true);
        }}
        onClose={() => {
          setPickerTarget(null);
          setModalVisible(true);
        }}
      />

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        visible={deleteTarget !== null}
        title="Delete Flash Deal?"
        message={
          deleteTarget
            ? `Are you sure you want to permanently delete flash deal '${deleteTarget.title}'?`
            : ''
        }
        icon="🗑️"
        confirmLabel="Delete Deal"
        cancelLabel="Cancel"
        isDestructive
        isLoading={isDeleting}
        onConfirm={handleConfirmDeleteDeal}
        onCancel={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.superAdmin.bg,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.superAdmin.border,
  },
  headerTitleContainer: {
    flex: 1,
    marginRight: SPACING.sm,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.superAdmin.text,
  },
  subtitle: {
    fontSize: 11,
    color: COLORS.superAdmin.textSecondary,
    marginTop: 2,
  },
  addButton: {
    backgroundColor: '#EF4444',
    paddingHorizontal: SPACING.md,
    paddingVertical: 7,
    borderRadius: RADIUS.md,
    ...SHADOWS.small,
  },
  addButtonText: {
    color: '#FFF',
    fontWeight: '700',
    fontSize: 12,
  },
  listContent: {
    padding: SPACING.md,
    paddingBottom: 100,
    gap: SPACING.md,
  },
  card: {
    backgroundColor: COLORS.superAdmin.card,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    gap: 8,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  badge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  badgeIcon: {
    fontSize: 18,
  },
  titleBox: {
    flex: 1,
    paddingRight: 4,
  },
  dealTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.superAdmin.text,
    lineHeight: 20,
  },
  dealDesc: {
    fontSize: 12,
    color: COLORS.superAdmin.textSecondary,
    marginTop: 2,
  },
  switchWrapper: {
    paddingTop: 2,
  },
  discountBadge: {
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  discountText: {
    color: '#FCA5A5',
    fontWeight: '800',
    fontSize: 11,
  },
  statusPill: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  scopePillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  scopePill: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  scopePillText: {
    color: '#e2e8f0',
    fontSize: 11,
    fontWeight: '600',
  },
  timingRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  timingText: {
    color: '#94a3b8',
    fontSize: 11,
  },
  stockProgressContainer: {
    backgroundColor: 'rgba(0,0,0,0.2)',
    padding: 8,
    borderRadius: 8,
  },
  stockText: {
    color: '#cbd5e1',
    fontSize: 11,
    fontWeight: '600',
  },
  progressBarBg: {
    height: 5,
    backgroundColor: '#334155',
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#EF4444',
  },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.superAdmin.border,
    paddingTop: 8,
    marginTop: 2,
  },
  editButton: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  editButtonText: {
    color: '#cbd5e1',
    fontSize: 11,
    fontWeight: '600',
  },
  deleteButton: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
  },
  deleteButtonText: {
    color: '#FCA5A5',
    fontSize: 11,
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    justifyContent: 'center',
    padding: SPACING.sm,
  },
  modalContent: {
    backgroundColor: '#1E293B',
    borderRadius: RADIUS.xl,
    maxHeight: '94%',
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: '#334155',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFF',
  },
  modalSubtitle: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 1,
  },
  closeBtn: {
    padding: 4,
  },
  closeIcon: {
    fontSize: 18,
    color: '#94A3B8',
  },
  stepIndicatorRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
    gap: 4,
  },
  stepTab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#0F172A',
  },
  stepTabActive: {
    backgroundColor: '#DC2626',
    borderColor: '#F87171',
    borderWidth: 1,
  },
  stepTabPassed: {
    backgroundColor: 'rgba(34, 197, 94, 0.15)',
  },
  stepTabIcon: {
    fontSize: 12,
  },
  stepTabLabel: {
    fontSize: 10,
    color: '#CBD5E1',
    fontWeight: '600',
    marginTop: 1,
  },
  stepTabLabelActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  stepTabLabelPassed: {
    color: '#4ADE80',
  },
  formScroll: {
    maxHeight: 400,
  },
  formScrollContent: {
    paddingVertical: 12,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#60a5fa',
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: '#94A3B8',
    marginTop: 8,
    marginBottom: 4,
  },
  subLabel: {
    fontSize: 11,
    color: '#cbd5e1',
    marginBottom: 6,
  },
  input: {
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: RADIUS.md,
    color: '#FFF',
    paddingHorizontal: SPACING.md,
    paddingVertical: Platform.OS === 'ios' ? SPACING.sm : 7,
    fontSize: 13,
  },
  rowInputs: {
    flexDirection: 'row',
  },
  chipRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  brandErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    gap: 8,
  },
  brandErrorText: {
    color: '#FCA5A5',
    fontSize: 11,
    flex: 1,
  },
  retryChip: {
    backgroundColor: 'rgba(59, 130, 246, 0.2)',
    borderColor: '#60A5FA',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  retryChipText: {
    color: '#93C5FD',
    fontSize: 11,
    fontWeight: '700',
  },
  chip: {
    backgroundColor: COLORS.superAdmin.cardElevated,
    borderColor: '#475569',
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    marginRight: 6,
  },
  chipActive: {
    backgroundColor: '#DC2626',
    borderColor: '#F87171',
  },
  chipText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '600',
  },
  chipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  segmentedRow: {
    flexDirection: 'row',
    backgroundColor: '#0F172A',
    borderRadius: 8,
    padding: 3,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
  },
  segmentBtnActive: {
    backgroundColor: '#334155',
  },
  segmentText: {
    color: '#94A3B8',
    fontSize: 10.5,
    fontWeight: '600',
  },
  segmentTextActive: {
    color: '#FFF',
    fontWeight: '700',
  },
  infoBox: {
    backgroundColor: 'rgba(59, 130, 246, 0.1)',
    borderColor: 'rgba(59, 130, 246, 0.3)',
    borderWidth: 1,
    padding: 10,
    borderRadius: 8,
    marginTop: 10,
  },
  infoBoxText: {
    color: '#93c5fd',
    fontSize: 12,
    lineHeight: 16,
  },
  scopeBox: {
    backgroundColor: '#0F172A',
    padding: 10,
    borderRadius: 8,
    marginTop: 8,
  },
  wrapChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  multiChip: {
    backgroundColor: COLORS.superAdmin.cardElevated,
    borderColor: '#475569',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
  },
  multiChipActive: {
    backgroundColor: '#DC2626',
    borderColor: '#F87171',
  },
  multiChipText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '600',
  },
  multiChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  searchInput: {
    backgroundColor: '#1E293B',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 6,
    color: '#FFF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 12,
    marginBottom: 6,
  },
  selectedCountBadge: {
    color: '#60a5fa',
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 6,
  },
  itemsListContainer: {
    backgroundColor: '#1E293B',
    borderRadius: 8,
    padding: 6,
    overflow: 'hidden',
  },
  itemCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
    gap: 8,
    borderRadius: 4,
  },
  itemCheckRowActive: {
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#475569',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxActive: {
    backgroundColor: '#EF4444',
    borderColor: '#EF4444',
  },
  checkMark: {
    color: '#FFF',
    fontSize: 10,
    fontWeight: '800',
  },
  itemName: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '600',
  },
  itemCat: {
    color: COLORS.superAdmin.muted,
    fontSize: 11,
  },
  hintText: {
    color: COLORS.superAdmin.muted,
    fontSize: 11,
    fontStyle: 'italic',
    paddingVertical: 6,
  },
  dateSelectorRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#0F172A',
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
  },
  dateText: {
    color: '#FFF',
    fontSize: 12,
  },
  changeDateBtn: {
    backgroundColor: '#334155',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  changeDateText: {
    color: '#60a5fa',
    fontSize: 11,
    fontWeight: '700',
  },
  timeScroll: {
    flexDirection: 'row',
    marginTop: 4,
  },
  timeChip: {
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    marginRight: 6,
  },
  timeChipActive: {
    backgroundColor: '#EF4444',
    borderColor: '#EF4444',
  },
  timeChipText: {
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: '600',
  },
  timeChipTextActive: {
    color: '#FFF',
  },
  presetRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 8,
  },
  presetBtn: {
    backgroundColor: '#334155',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  presetBtnText: {
    color: '#cbd5e1',
    fontSize: 10,
    fontWeight: '600',
  },
  daysRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  dayCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCircleActive: {
    backgroundColor: '#EF4444',
    borderColor: '#EF4444',
  },
  dayCircleText: {
    color: '#94a3b8',
    fontSize: 10,
    fontWeight: '700',
  },
  dayCircleTextActive: {
    color: '#FFF',
  },
  previewCard: {
    backgroundColor: '#0F172A',
    borderColor: '#EF4444',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 4,
  },
  previewBadge: {
    backgroundColor: '#EF4444',
    color: '#FFF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    fontSize: 11,
    fontWeight: '800',
    alignSelf: 'flex-start',
  },
  previewTimer: {
    color: '#fbbf24',
    fontSize: 10,
    fontWeight: '700',
  },
  previewTitle: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: '700',
    marginTop: 4,
  },
  previewDesc: {
    color: '#94a3b8',
    fontSize: 11,
    marginBottom: 6,
  },
  previewSummaryBox: {
    backgroundColor: '#1E293B',
    padding: 8,
    borderRadius: 6,
    gap: 3,
    marginTop: 4,
  },
  previewSummaryText: {
    color: '#cbd5e1',
    fontSize: 11,
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#334155',
    paddingTop: 10,
  },
  backButton: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 7,
    borderRadius: RADIUS.md,
    backgroundColor: '#334155',
  },
  backButtonText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '600',
  },
  cancelButton: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 7,
  },
  cancelButtonText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  nextButton: {
    backgroundColor: '#3B82F6',
    paddingHorizontal: SPACING.lg,
    paddingVertical: 8,
    borderRadius: RADIUS.md,
  },
  nextButtonText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '700',
  },
  saveButton: {
    backgroundColor: '#EF4444',
    paddingHorizontal: SPACING.lg,
    paddingVertical: 8,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '700',
  },
});
