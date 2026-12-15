import React, { useEffect, useState, useCallback } from 'react';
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
import { COLORS, SPACING, RADIUS } from '../../theme';
import { useAppDispatch, useAppSelector } from '../../store';
import {
  fetchCouponsThunk,
  createCouponThunk,
  updateCouponThunk,
  deleteCouponThunk,
} from '../../store/promoSlice';
import { PromoCoupon, fetchRestaurants, sanitizeErrorMessage } from '../../services/api';
import {
  Card,
  ConfirmModal,
  formatHumanDate,
  toPktIsoDate,
  getPktTodayIsoDate,
  LoadingState,
  ErrorState,
  EmptyState,
  DateTimePickerModal,
} from '../../components/ui';

const formatBrandName = (name?: string | null, slug?: string | null): string => {
  if (slug === 'dineatblue' || /dine\s*at\s*blue/i.test(name || '')) return 'Blue';
  return name || 'Brand';
};

const getDefaultExpiryDate = () => getPktTodayIsoDate(30);

const isValidIsoDate = (dateStr: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
};

export const PromoManagementScreen = () => {
  const dispatch = useAppDispatch();
  const { coupons, isLoading, isRefreshing, error } = useAppSelector((state) => state.promo);

  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [restaurantsError, setRestaurantsError] = useState<string | null>(null);

  // Create / Edit Modal State
  const [modalVisible, setModalVisible] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<PromoCoupon | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Delete Confirmation Modal State
  const [deleteTarget, setDeleteTarget] = useState<PromoCoupon | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'FLAT' | 'PERCENTAGE'>('FLAT');
  const [discountValue, setDiscountValue] = useState('100');
  const [minOrderAmount, setMinOrderAmount] = useState('500');
  const [maxDiscountAmount, setMaxDiscountAmount] = useState('');
  const [usageLimit, setUsageLimit] = useState('0');
  const [perUserLimit, setPerUserLimit] = useState('1');
  const [validUntil, setValidUntil] = useState(getDefaultExpiryDate);
  const [selectedRestId, setSelectedRestId] = useState<number | null>(null);

  const loadRestaurantsList = useCallback(async () => {
    setRestaurantsError(null);
    try {
      const res = await fetchRestaurants();
      const list = Array.isArray(res) ? res : res?.results || [];
      setRestaurants(
        list.map((r: any) => ({ ...r, name: formatBrandName(r.name, r.slug) }))
      );
    } catch (err: any) {
      setRestaurantsError(sanitizeErrorMessage(err));
    }
  }, []);

  useEffect(() => {
    dispatch(fetchCouponsThunk());
    loadRestaurantsList();
  }, [dispatch, loadRestaurantsList]);

  const handleRefresh = () => {
    dispatch(fetchCouponsThunk({ isRefresh: true }));
    loadRestaurantsList();
  };

  const handleToggleActive = async (coupon: PromoCoupon) => {
    try {
      await dispatch(
        updateCouponThunk({
          id: coupon.id,
          data: { is_active: !coupon.is_active },
        })
      ).unwrap();
    } catch (err: any) {
      Alert.alert(
        'Toggle Failed',
        typeof err === 'string' ? err : err?.message || 'Could not update coupon status.'
      );
    }
  };

  const openAddModal = () => {
    setEditingCoupon(null);
    setCode('');
    setDiscountType('FLAT');
    setDiscountValue('100');
    setMinOrderAmount('500');
    setMaxDiscountAmount('');
    setUsageLimit('0');
    setPerUserLimit('1');
    setValidUntil(getDefaultExpiryDate());
    setSelectedRestId(null);
    setFormError(null);
    setModalVisible(true);
  };

  const openEditModal = (coupon: PromoCoupon) => {
    setEditingCoupon(coupon);
    setCode(coupon.code || '');
    const normalizedType =
      String(coupon.discount_type || 'flat').toUpperCase() === 'PERCENTAGE'
        ? 'PERCENTAGE'
        : 'FLAT';
    setDiscountType(normalizedType);
    setDiscountValue(String(coupon.discount_value ?? '0'));
    const minVal = coupon.min_subtotal ?? coupon.min_order_amount ?? 0;
    setMinOrderAmount(String(minVal));
    const maxVal = coupon.max_discount ?? coupon.max_discount_amount;
    setMaxDiscountAmount(maxVal != null && Number(maxVal) > 0 ? String(maxVal) : '');
    const rawUsageLimit = coupon.usage_limit ?? coupon.max_uses ?? 0;
    setUsageLimit(String(rawUsageLimit));
    const rawPerUser = coupon.per_user_limit ?? 1;
    setPerUserLimit(String(rawPerUser));
    const rawDate = coupon.valid_to || coupon.valid_until || '';
    setValidUntil(toPktIsoDate(rawDate) || getDefaultExpiryDate());
    setSelectedRestId(coupon.restaurant ?? null);
    setFormError(null);
    setModalVisible(true);
  };

  const handleSelectDiscountType = (nextType: 'FLAT' | 'PERCENTAGE') => {
    if (nextType === discountType) return;
    setDiscountType(nextType);
    setFormError(null);
    const trimmedVal = discountValue.trim();
    const numericVal = Number(trimmedVal);
    if (nextType === 'PERCENTAGE') {
      if (!trimmedVal || trimmedVal === '100' || !Number.isFinite(numericVal) || numericVal > 90) {
        setDiscountValue('10');
      }
    } else if (!editingCoupon && (trimmedVal === '10' || !trimmedVal)) {
      setDiscountValue('100');
    }
  };

  const submitCouponPayload = async (payload: Partial<PromoCoupon>, trimmedCode: string) => {
    setIsSubmitting(true);
    try {
      if (editingCoupon) {
        await dispatch(updateCouponThunk({ id: editingCoupon.id, data: payload })).unwrap();
        Alert.alert('Success', `Coupon '${trimmedCode}' updated!`);
      } else {
        await dispatch(createCouponThunk(payload)).unwrap();
        Alert.alert('Success', `Coupon '${trimmedCode}' created!`);
      }
      setModalVisible(false);
    } catch (err: any) {
      const msg = typeof err === 'string' ? err : err?.message || 'Failed to save coupon';
      setFormError(msg);
      Alert.alert('Error', msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveCoupon = async () => {
    const trimmedCode = code.trim().toUpperCase();
    if (!trimmedCode) {
      const msg = 'Please enter a valid promo coupon code.';
      setFormError(msg);
      Alert.alert('Validation Error', msg);
      return;
    }

    const parsedDiscount = Number(discountValue.trim());
    if (!discountValue.trim() || !Number.isFinite(parsedDiscount) || parsedDiscount <= 0) {
      const msg = 'Discount value must be a positive number greater than 0.';
      setFormError(msg);
      Alert.alert('Validation Error', msg);
      return;
    }
    if (discountType === 'PERCENTAGE' && (parsedDiscount < 1 || parsedDiscount > 90)) {
      const msg = 'Percentage discount must be between 1% and 90%.';
      setFormError(msg);
      Alert.alert('Validation Error', msg);
      return;
    }

    const parsedMinOrder = minOrderAmount.trim() === '' ? 0 : Number(minOrderAmount.trim());
    if (!Number.isFinite(parsedMinOrder) || parsedMinOrder < 0) {
      const msg = 'Minimum order amount must be 0 or greater.';
      setFormError(msg);
      Alert.alert('Validation Error', msg);
      return;
    }

    let parsedMaxDiscount: number | null = null;
    if (discountType === 'PERCENTAGE' && maxDiscountAmount.trim() !== '') {
      const cap = Number(maxDiscountAmount.trim());
      if (!Number.isFinite(cap) || cap < 0) {
        const msg = 'Max discount cap must be 0 or greater.';
        setFormError(msg);
        Alert.alert('Validation Error', msg);
        return;
      }
      parsedMaxDiscount = cap;
    }

    const rawUsageStr = usageLimit.trim() === '' ? '0' : usageLimit.trim();
    if (!/^\d+$/.test(rawUsageStr)) {
      const msg = 'Total usage limit must be a non-negative whole number (0 = unlimited).';
      setFormError(msg);
      Alert.alert('Validation Error', msg);
      return;
    }
    const parsedUsageLimit = parseInt(rawUsageStr, 10);

    const rawPerUserStr = perUserLimit.trim() === '' ? '1' : perUserLimit.trim();
    if (!/^\d+$/.test(rawPerUserStr) || parseInt(rawPerUserStr, 10) < 1) {
      const msg = 'Per-user limit must be a whole number of at least 1.';
      setFormError(msg);
      Alert.alert('Validation Error', msg);
      return;
    }
    const parsedPerUserLimit = parseInt(rawPerUserStr, 10);

    const trimmedExpiry = validUntil.trim();
    if (!isValidIsoDate(trimmedExpiry)) {
      const msg = 'Expiration date must be a valid date in YYYY-MM-DD format.';
      setFormError(msg);
      Alert.alert('Validation Error', msg);
      return;
    }

    setFormError(null);

    const payload: Partial<PromoCoupon> = {
      code: trimmedCode,
      discount_type: discountType,
      discount_value: parsedDiscount,
      min_order_amount: parsedMinOrder,
      max_discount_amount: discountType === 'PERCENTAGE' ? parsedMaxDiscount : null,
      usage_limit: parsedUsageLimit,
      per_user_limit: parsedPerUserLimit,
      valid_until: trimmedExpiry,
      is_active: editingCoupon ? editingCoupon.is_active : true,
      restaurant: selectedRestId,
    };

    if (discountType === 'PERCENTAGE' && parsedDiscount > 75) {
      Alert.alert(
        'High Discount Warning',
        `You are issuing a ${parsedDiscount}% discount coupon. Discounts above 75% heavily reduce margins. Proceed?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Confirm & Save',
            style: 'destructive',
            onPress: () => {
              void submitCouponPayload(payload, trimmedCode);
            },
          },
        ]
      );
      return;
    }

    await submitCouponPayload(payload, trimmedCode);
  };

  const handleConfirmDeleteCoupon = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await dispatch(deleteCouponThunk(deleteTarget.id)).unwrap();
      setDeleteTarget(null);
    } catch (err: any) {
      Alert.alert(
        'Delete Failed',
        typeof err === 'string' ? err : err?.message || 'Failed to delete promo coupon.'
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
        <View style={{ flex: 1, marginRight: SPACING.sm }}>
          <Text style={styles.title}>Promo Code Engine</Text>
          <Text style={styles.subtitle} numberOfLines={2}>
            Discount Vouchers & Campaign Codes
          </Text>
        </View>
        <TouchableOpacity style={[styles.addButton, { flexShrink: 0 }]} onPress={openAddModal}>
          <Text style={styles.addButtonText}>+ Create Code</Text>
        </TouchableOpacity>
      </View>

      {/* Coupons List */}
      {error && coupons.length === 0 ? (
        <ErrorState
          title="Promo Engine Sync Notice"
          message={error}
          onRetry={handleRefresh}
          retryLabel="Retry Coupon Feed"
          themeMode="super"
        />
      ) : isLoading && coupons.length === 0 ? (
        <LoadingState
          message="Loading Promotional Discount Engine..."
          themeMode="super"
        />
      ) : (
        <FlatList
          data={coupons}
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
              icon="🎟️"
              title="No Promo Codes Created"
              description="Create campaign discounts, flat vouchers, or percentage deals for any or all restaurant brands."
              themeMode="super"
            />
          }
          renderItem={({ item }) => {
            const rawMin = item.min_subtotal ?? item.min_order_amount;
            const hasMinOrder = rawMin !== undefined && rawMin !== null && Number(rawMin) > 0;
            const minOrderText = hasMinOrder
              ? `Min Order: Rs. ${parseFloat(String(rawMin)).toLocaleString()}`
              : 'No minimum order';

            const rawExpiry = item.valid_to || item.valid_until;
            const hasExpiry = Boolean(rawExpiry);
            const expiryText = hasExpiry
              ? `Expires: ${formatHumanDate(rawExpiry)}`
              : 'No expiry date';

            const rawMax = item.max_discount ?? item.max_discount_amount;
            const hasMaxDisc = rawMax !== undefined && rawMax !== null && Number(rawMax) > 0;
            const maxDiscText = hasMaxDisc
              ? `Max Cap: Rs. ${parseFloat(String(rawMax)).toLocaleString()}`
              : null;

            const usedCount = Number(item.used_count ?? item.times_used ?? 0);
            const totalLimit = Number(item.usage_limit ?? item.max_uses ?? 0);
            const perUser = Number(item.per_user_limit ?? 1);
            const usageSummary =
              totalLimit > 0
                ? `${usedCount} / ${totalLimit} · ${perUser}/user`
                : `${usedCount} used · Unlimited · ${perUser}/user`;

            const isFlat = String(item.discount_type || '').toUpperCase() === 'FLAT';

            return (
              <Card style={styles.card} themeMode="super">
                <View style={styles.cardHeader}>
                  <View style={styles.codeBadge}>
                    <Text style={styles.codeIcon}>🎟️</Text>
                    <Text style={styles.codeText}>{item.code}</Text>
                  </View>

                  <View style={styles.valueBadge}>
                    <Text style={styles.valueText}>
                      {isFlat
                        ? `Rs. ${parseFloat(String(item.discount_value)).toLocaleString()} OFF`
                        : `${parseFloat(String(item.discount_value))}% OFF`}
                    </Text>
                  </View>

                  <Switch
                    value={item.is_active}
                    onValueChange={() => handleToggleActive(item)}
                    trackColor={{ false: '#334155', true: '#EC4899' }}
                    thumbColor="#FFF"
                  />
                </View>

                <View style={styles.detailsRow}>
                  <Text style={styles.detailText}>🛒 {minOrderText}</Text>
                  {maxDiscText ? <Text style={styles.detailText}>🏷️ {maxDiscText}</Text> : null}
                  <Text style={styles.detailText}>📅 {expiryText}</Text>
                  <Text style={styles.detailText}>
                    🏢 Scope: {item.restaurant_name ? formatBrandName(item.restaurant_name) : 'All Platform Brands'}
                  </Text>
                  <Text style={styles.detailText}>
                    📊 Usage: {usageSummary} ({item.is_active ? 'Active' : 'Paused'})
                  </Text>
                </View>

                <View style={styles.actionRow}>
                  <TouchableOpacity
                    style={styles.editButton}
                    onPress={() => openEditModal(item)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.editButtonText}>✏️ Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.deleteButton}
                    onPress={() => setDeleteTarget(item)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.deleteButtonText}>🗑️ Delete Coupon</Text>
                  </TouchableOpacity>
                </View>
              </Card>
            );
          }}
        />
      )}

      {/* Create / Edit Coupon Modal */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setModalVisible(false)}
          />
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>
                {editingCoupon ? 'Edit Promo Coupon' : 'Create Promo Coupon'}
              </Text>
              <TouchableOpacity
                onPress={() => setModalVisible(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Text style={styles.modalCloseIcon}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: SPACING.sm }}
            >
              {formError ? (
                <View style={styles.formErrorBanner}>
                  <Text style={styles.formErrorText}>{formError}</Text>
                </View>
              ) : null}

              <Text style={styles.inputLabel}>Coupon Code (Uppercase)</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="e.g. WELCOME500, SUMMER20"
                placeholderTextColor={COLORS.superAdmin.muted}
                value={code}
                onChangeText={(v) => setCode(v.toUpperCase())}
                autoCapitalize="characters"
              />

              <Text style={styles.inputLabel}>Discount Type</Text>
              <View style={styles.typeSelector}>
                <TouchableOpacity
                  style={[
                    styles.typeOption,
                    discountType === 'FLAT' && styles.typeOptionActive,
                  ]}
                  onPress={() => handleSelectDiscountType('FLAT')}
                >
                  <Text
                    style={[
                      styles.typeText,
                      discountType === 'FLAT' && styles.typeTextActive,
                    ]}
                  >
                    Flat Amount (Rs)
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.typeOption,
                    discountType === 'PERCENTAGE' && styles.typeOptionActive,
                  ]}
                  onPress={() => handleSelectDiscountType('PERCENTAGE')}
                >
                  <Text
                    style={[
                      styles.typeText,
                      discountType === 'PERCENTAGE' && styles.typeTextActive,
                    ]}
                  >
                    Percentage (%)
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.formRow}>
                <View style={styles.halfInput}>
                  <Text style={styles.inputLabel}>
                    {discountType === 'FLAT' ? 'Discount (Rs)' : 'Discount (1–90%)'}
                  </Text>
                  <TextInput
                    style={styles.modalInput}
                    value={discountValue}
                    onChangeText={setDiscountValue}
                    keyboardType="numeric"
                    placeholder={discountType === 'FLAT' ? '100' : '10'}
                    placeholderTextColor={COLORS.superAdmin.muted}
                  />
                </View>

                <View style={styles.halfInput}>
                  <Text style={styles.inputLabel}>Min Order (Rs)</Text>
                  <TextInput
                    style={styles.modalInput}
                    value={minOrderAmount}
                    onChangeText={setMinOrderAmount}
                    keyboardType="numeric"
                    placeholder="0"
                    placeholderTextColor={COLORS.superAdmin.muted}
                  />
                </View>
              </View>

              {discountType === 'PERCENTAGE' ? (
                <>
                  <Text style={styles.inputLabel}>Max Cap (Rs, Optional)</Text>
                  <TextInput
                    style={styles.modalInput}
                    value={maxDiscountAmount}
                    onChangeText={setMaxDiscountAmount}
                    keyboardType="numeric"
                    placeholder="Leave blank for no cap (e.g. 500)"
                    placeholderTextColor={COLORS.superAdmin.muted}
                  />
                </>
              ) : null}

              <View style={styles.formRow}>
                <View style={styles.halfInput}>
                  <Text style={styles.inputLabel}>Total Usage Limit (0 = Unlimited)</Text>
                  <TextInput
                    style={styles.modalInput}
                    value={usageLimit}
                    onChangeText={(v) => setUsageLimit(v.replace(/[^0-9]/g, ''))}
                    keyboardType="number-pad"
                    placeholder="0"
                    placeholderTextColor={COLORS.superAdmin.muted}
                  />
                </View>

                <View style={styles.halfInput}>
                  <Text style={styles.inputLabel}>Per-User Limit (Min 1)</Text>
                  <TextInput
                    style={styles.modalInput}
                    value={perUserLimit}
                    onChangeText={(v) => setPerUserLimit(v.replace(/[^0-9]/g, ''))}
                    keyboardType="number-pad"
                    placeholder="1"
                    placeholderTextColor={COLORS.superAdmin.muted}
                  />
                </View>
              </View>

              <Text style={styles.inputLabel}>Expiration Date (YYYY-MM-DD)</Text>
              <TouchableOpacity
                style={styles.datePickerTrigger}
                onPress={() => {
                  setModalVisible(false);
                  setShowDatePicker(true);
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.datePickerIcon}>📅</Text>
                <View style={styles.datePickerCol}>
                  <Text style={styles.datePickerHuman}>{formatHumanDate(validUntil)}</Text>
                  <Text style={styles.datePickerIso}>{validUntil}</Text>
                </View>
                <Text style={styles.datePickerEdit}>Change</Text>
              </TouchableOpacity>

              <Text style={styles.inputLabel}>Scope (Brand Restriction)</Text>
              {restaurantsError ? (
                <View style={styles.brandErrorRow}>
                  <Text style={styles.brandErrorText}>{restaurantsError}</Text>
                  <TouchableOpacity style={styles.retryChip} onPress={loadRestaurantsList}>
                    <Text style={styles.retryChipText}>Retry Brands</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
              <View style={styles.pickerContainer}>
                <TouchableOpacity
                  style={[
                    styles.pickerOption,
                    selectedRestId === null && styles.pickerOptionActive,
                  ]}
                  onPress={() => setSelectedRestId(null)}
                >
                  <Text
                    style={[
                      styles.pickerOptionText,
                      selectedRestId === null && styles.pickerOptionTextActive,
                    ]}
                  >
                    Global (All Brands)
                  </Text>
                </TouchableOpacity>
                {restaurants.map((r) => (
                  <TouchableOpacity
                    key={r.id}
                    style={[
                      styles.pickerOption,
                      selectedRestId === r.id && styles.pickerOptionActive,
                    ]}
                    onPress={() => setSelectedRestId(r.id)}
                  >
                    <Text
                      style={[
                        styles.pickerOptionText,
                        selectedRestId === r.id && styles.pickerOptionTextActive,
                      ]}
                    >
                      {formatBrandName(r.name, r.slug)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.cancelModalButton}
                  onPress={() => setModalVisible(false)}
                >
                  <Text style={styles.cancelModalText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.submitModalButton}
                  onPress={handleSaveCoupon}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#FFF" />
                  ) : (
                    <Text style={styles.submitModalText}>
                      {editingCoupon ? 'Save Changes' : 'Create Coupon'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Date Picker Modal (unstacked sibling for iOS/Android safety) */}
      <DateTimePickerModal
        visible={showDatePicker}
        onClose={() => {
          setShowDatePicker(false);
          setModalVisible(true);
        }}
        onSelect={(dateStr) => {
          setValidUntil(dateStr.slice(0, 10));
          setShowDatePicker(false);
          setModalVisible(true);
        }}
        initialDate={validUntil}
        mode="date"
        title="Set Coupon Expiration Date"
        themeMode="super"
      />

      {/* Delete Coupon Confirmation Modal */}
      <ConfirmModal
        visible={deleteTarget !== null}
        title="Delete Promo Coupon?"
        message={
          deleteTarget
            ? `Are you sure you want to permanently delete coupon '${deleteTarget.code}'?`
            : ''
        }
        icon="🗑️"
        confirmLabel="Delete Coupon"
        cancelLabel="Cancel"
        isDestructive
        isLoading={isDeleting}
        onConfirm={handleConfirmDeleteCoupon}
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
    padding: SPACING.md,
  },
  title: {
    color: COLORS.superAdmin.text,
    fontSize: 22,
    fontWeight: 'bold',
  },
  subtitle: {
    color: COLORS.superAdmin.muted,
    fontSize: 12,
    marginTop: 2,
  },
  addButton: {
    backgroundColor: COLORS.superAdmin.accent,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.md,
  },
  addButtonText: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: 'bold',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  listContent: {
    padding: SPACING.md,
    paddingBottom: 100,
  },
  card: {
    marginBottom: SPACING.md,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  codeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(236, 72, 153, 0.15)',
    borderColor: '#EC4899',
    borderWidth: 1,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: 5,
    borderRadius: RADIUS.sm,
    marginRight: SPACING.sm,
  },
  codeIcon: {
    fontSize: 14,
    marginRight: 4,
  },
  codeText: {
    color: '#F472B6',
    fontSize: 14,
    fontWeight: '700',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  valueBadge: {
    flex: 1,
  },
  valueText: {
    color: '#34D399',
    fontSize: 15,
    fontWeight: '700',
  },
  detailsRow: {
    backgroundColor: COLORS.superAdmin.bg,
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    marginBottom: SPACING.sm,
  },
  detailText: {
    color: '#CBD5E1',
    fontSize: 12,
    marginVertical: 2,
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
  },
  editButton: {
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
    borderColor: '#3B82F6',
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    borderRadius: RADIUS.xs,
  },
  editButtonText: {
    color: '#60A5FA',
    fontSize: 11,
    fontWeight: 'bold',
  },
  deleteButton: {
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderColor: COLORS.danger,
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    borderRadius: RADIUS.xs,
  },
  deleteButtonText: {
    color: '#FCA5A5',
    fontSize: 11,
    fontWeight: 'bold',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'center',
    padding: SPACING.md,
  },
  modalCard: {
    backgroundColor: COLORS.superAdmin.card,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.lg,
    maxHeight: '90%',
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  modalCloseIcon: {
    color: COLORS.superAdmin.textSecondary,
    fontSize: 18,
    fontWeight: 'bold',
    padding: 4,
  },
  modalTitle: {
    color: COLORS.superAdmin.text,
    fontSize: 18,
    fontWeight: 'bold',
  },
  formErrorBanner: {
    backgroundColor: 'rgba(239, 68, 68, 0.18)',
    borderColor: '#F87171',
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  formErrorText: {
    color: '#FCA5A5',
    fontSize: 12,
    fontWeight: '600',
  },
  inputLabel: {
    color: COLORS.superAdmin.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
  },
  modalInput: {
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    color: COLORS.superAdmin.text,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    fontSize: 14,
    marginBottom: SPACING.sm,
  },
  typeSelector: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  typeOption: {
    flex: 1,
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingVertical: SPACING.sm,
    alignItems: 'center',
  },
  typeOptionActive: {
    backgroundColor: COLORS.superAdmin.accent,
    borderColor: COLORS.superAdmin.accent,
  },
  typeText: {
    color: COLORS.superAdmin.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  typeTextActive: {
    color: '#FFF',
  },
  formRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  halfInput: {
    flex: 1,
  },
  brandErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.xs,
    gap: SPACING.sm,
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
    borderRadius: RADIUS.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
  },
  retryChipText: {
    color: '#93C5FD',
    fontSize: 11,
    fontWeight: '700',
  },
  pickerContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: SPACING.md,
  },
  pickerOption: {
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
  },
  pickerOptionActive: {
    backgroundColor: COLORS.superAdmin.accent,
    borderColor: COLORS.superAdmin.accent,
  },
  pickerOptionText: {
    color: COLORS.superAdmin.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  pickerOptionTextActive: {
    color: '#FFF',
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
    marginTop: SPACING.md,
  },
  cancelModalButton: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.superAdmin.bg,
  },
  cancelModalText: {
    color: COLORS.superAdmin.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  submitModalButton: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.superAdmin.accent,
  },
  submitModalText: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  datePickerTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  datePickerIcon: {
    fontSize: 18,
    marginRight: SPACING.sm,
  },
  datePickerCol: {
    flex: 1,
  },
  datePickerHuman: {
    color: COLORS.superAdmin.text,
    fontSize: 13,
    fontWeight: '700',
  },
  datePickerIso: {
    color: COLORS.superAdmin.muted,
    fontSize: 10,
    marginTop: 2,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  datePickerEdit: {
    color: '#60A5FA',
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.xs,
    backgroundColor: 'rgba(59, 130, 246, 0.18)',
  },
});
