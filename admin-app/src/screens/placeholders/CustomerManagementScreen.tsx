import React, { useEffect, useState } from 'react';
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
  KeyboardAvoidingView,
  ScrollView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, SPACING, RADIUS, SHADOWS } from '../../theme';
import { useAppDispatch, useAppSelector } from '../../store';
import {
  fetchCustomersThunk,
  fetchCustomerDetailThunk,
  adjustLoyaltyThunk,
  setCustomerSearchQuery,
  setCustomerTypeFilter,
  clearSelectedCustomerDetail,
} from '../../store/customerSlice';
import { CustomerProfile } from '../../services/api';
import {
  Card,
  StatusBadge,
  LoadingState,
  ErrorState,
  EmptyState,
  formatHumanDateTime,
} from '../../components/ui';

const formatBrandName = (name?: string | null, slug?: string | null): string => {
  if (slug === 'dineatblue' || /dine\s*at\s*blue/i.test(name || '')) return 'Blue';
  return name || 'Brand';
};

export const CustomerManagementScreen = () => {
  const dispatch = useAppDispatch();
  const {
    customers,
    counts,
    customerType,
    selectedCustomerDetail,
    isLoading,
    isRefreshing,
    isSubmitting,
    isDetailLoading,
    error,
    detailError,
    searchQuery,
  } = useAppSelector((state) => state.customer);

  // Loyalty Adjustment Modal State
  const [modalVisible, setModalVisible] = useState(false);
  const [targetCustomer, setTargetCustomer] = useState<CustomerProfile | null>(null);
  const [pointsInput, setPointsInput] = useState('');
  const [reasonInput, setReasonInput] = useState('');
  const [loyaltyError, setLoyaltyError] = useState<string | null>(null);

  // Customer CRM Detail Modal State
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [detailCustomerPreview, setDetailCustomerPreview] = useState<CustomerProfile | null>(null);
  const [returnToDetailOnClose, setReturnToDetailOnClose] = useState(false);

  useEffect(() => {
    dispatch(fetchCustomersThunk({ customerType }));
  }, [dispatch, customerType]);

  const handleRefresh = () => {
    dispatch(fetchCustomersThunk({ search: searchQuery, customerType, isRefresh: true }));
  };

  const handleSearchSubmit = () => {
    dispatch(fetchCustomersThunk({ search: searchQuery, customerType }));
  };

  const handleSwitchCustomerTab = (nextType: 'active' | 'guests_zero') => {
    if (nextType === customerType) return;
    dispatch(setCustomerTypeFilter(nextType));
  };

  const openDetailModal = (customer: CustomerProfile) => {
    setDetailCustomerPreview(customer);
    setDetailModalVisible(true);
    dispatch(fetchCustomerDetailThunk(customer.id));
  };

  const closeDetailModal = () => {
    setDetailModalVisible(false);
    setDetailCustomerPreview(null);
    dispatch(clearSelectedCustomerDetail());
  };

  const openLoyaltyModal = (customer: CustomerProfile, fromDetail = false) => {
    if (fromDetail) {
      setDetailModalVisible(false);
      setReturnToDetailOnClose(true);
    } else {
      setReturnToDetailOnClose(false);
    }
    setTargetCustomer(customer);
    setPointsInput(String(Math.max(0, Math.floor(Number(customer.loyalty_points || 0)))));
    setReasonInput('');
    setLoyaltyError(null);
    setModalVisible(true);
  };

  const closeLoyaltyModal = () => {
    setModalVisible(false);
    setTargetCustomer(null);
    setLoyaltyError(null);
    if (returnToDetailOnClose && detailCustomerPreview) {
      setReturnToDetailOnClose(false);
      setDetailModalVisible(true);
    }
  };

  const handlePointsChange = (val: string) => {
    if (/[^0-9]/.test(val)) {
      setLoyaltyError('Only whole non-negative digits (0-9) are allowed.');
    } else {
      setLoyaltyError(null);
    }
    const sanitized = val.replace(/[^0-9]/g, '');
    setPointsInput(sanitized);
  };

  const currentNumericPoints = /^\d+$/.test(pointsInput) ? parseInt(pointsInput, 10) : 0;

  const stepPoints = (delta: number) => {
    const cur = /^\d+$/.test(pointsInput) ? parseInt(pointsInput, 10) : 0;
    const next = Math.max(0, cur + delta);
    setPointsInput(String(next));
    setLoyaltyError(null);
  };

  const handleSavePoints = async () => {
    if (!targetCustomer) return;
    const trimmedPoints = pointsInput.trim();
    if (!/^\d+$/.test(trimmedPoints)) {
      const msg = 'Loyalty points must be a valid non-negative whole integer (0 or greater).';
      setLoyaltyError(msg);
      Alert.alert('Validation Error', msg);
      return;
    }

    const newPoints = Number(trimmedPoints);
    if (!Number.isSafeInteger(newPoints) || newPoints < 0) {
      const msg = 'Loyalty points must be a safe non-negative integer.';
      setLoyaltyError(msg);
      Alert.alert('Validation Error', msg);
      return;
    }

    const trimmedReason = reasonInput.trim();
    if (!trimmedReason) {
      const msg = 'Please enter a mandatory audit reason note.';
      setLoyaltyError(msg);
      Alert.alert('Validation Error', msg);
      return;
    }

    setLoyaltyError(null);
    const savedCustomerId = targetCustomer.id;
    const savedCustomerName = targetCustomer.name || targetCustomer.username;
    const shouldReopenDetail = returnToDetailOnClose;

    try {
      await dispatch(
        adjustLoyaltyThunk({
          customerId: savedCustomerId,
          points: newPoints,
          reason: trimmedReason,
        })
      ).unwrap();

      setModalVisible(false);
      setTargetCustomer(null);
      setReturnToDetailOnClose(false);

      if (shouldReopenDetail && detailCustomerPreview) {
        setDetailCustomerPreview((prev) =>
          prev && prev.id === savedCustomerId ? { ...prev, loyalty_points: newPoints } : prev
        );
        setDetailModalVisible(true);
        dispatch(fetchCustomerDetailThunk(savedCustomerId));
      }

      Alert.alert(
        'Points Adjusted',
        `Updated ${savedCustomerName}'s balance to ${newPoints} points!`
      );
    } catch (err: any) {
      const msg = typeof err === 'string' ? err : err?.message || 'Failed to adjust points';
      setLoyaltyError(msg);
      Alert.alert('Adjustment Failed', msg);
    }
  };

  const filteredCustomers = customers.filter((c) => {
    const term = searchQuery.toLowerCase();
    return (
      c.name?.toLowerCase().includes(term) ||
      c.username?.toLowerCase().includes(term) ||
      c.phone?.toLowerCase().includes(term) ||
      c.email?.toLowerCase().includes(term)
    );
  });

  const activeDetailName =
    detailCustomerPreview?.name ||
    selectedCustomerDetail?.name ||
    selectedCustomerDetail?.username ||
    detailCustomerPreview?.username ||
    'Customer';

  const activeDetailData = selectedCustomerDetail || detailCustomerPreview;

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.superAdmin.bg} />

      {/* Header */}
      <View style={styles.header}>
        <View style={{ flex: 1, marginRight: SPACING.sm }}>
          <Text style={styles.title}>Customer CRM</Text>
          <Text style={styles.subtitle} numberOfLines={2}>
            Profiles, Spend Metrics & Loyalty Balance Control
          </Text>
        </View>
        <View style={[styles.countBadge, { flexShrink: 0 }]}>
          <Text style={styles.countBadgeText}>
            {customerType === 'guests_zero'
              ? `${counts.guests_zero || filteredCustomers.length} Empty Guests`
              : `${counts.active || filteredCustomers.length} Customers`}
          </Text>
        </View>
      </View>

      {/* Search Input */}
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search by name, phone (+92...), or email..."
          placeholderTextColor={COLORS.superAdmin.muted}
          value={searchQuery}
          onChangeText={(val) => dispatch(setCustomerSearchQuery(val))}
          onSubmitEditing={handleSearchSubmit}
        />
      </View>

      {/* Customer Segmentation Tabs (Real Customers first vs Zero-Order Anonymous Guests) */}
      <View style={styles.crmTabRow}>
        <TouchableOpacity
          style={[styles.crmTabChip, customerType === 'active' && styles.crmTabChipActive]}
          onPress={() => handleSwitchCustomerTab('active')}
          activeOpacity={0.8}
        >
          <Text style={[styles.crmTabText, customerType === 'active' && styles.crmTabTextActive]}>
            👥 Customers ({counts.active})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.crmTabChip, customerType === 'guests_zero' && styles.crmTabChipActive]}
          onPress={() => handleSwitchCustomerTab('guests_zero')}
          activeOpacity={0.8}
        >
          <Text style={[styles.crmTabText, customerType === 'guests_zero' && styles.crmTabTextActive]}>
            👤 0-Order Guests ({counts.guests_zero})
          </Text>
        </TouchableOpacity>
      </View>

      {/* Customer List */}
      {error && customers.length === 0 ? (
        <ErrorState
          title="Customer CRM Sync Notice"
          message={error}
          onRetry={handleRefresh}
          retryLabel="Retry Customer Feed"
          themeMode="super"
        />
      ) : isLoading && customers.length === 0 ? (
        <LoadingState
          message="Loading Customer Directory & Loyalty Records..."
          themeMode="super"
        />
      ) : (
        <FlatList
          data={filteredCustomers}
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
              icon={searchQuery ? '🔍' : '👥'}
              title={
                searchQuery
                  ? 'No Matching Customers'
                  : customerType === 'guests_zero'
                  ? 'No Zero-Order Guest Sessions'
                  : 'No Registered Customers Yet'
              }
              description={
                searchQuery
                  ? `No customer profiles match "${searchQuery}".`
                  : customerType === 'guests_zero'
                  ? 'Anonymous guest accounts with zero orders appear here when created.'
                  : 'Registered customers and guests with placed orders appear here.'
              }
              themeMode="super"
            />
          }
          renderItem={({ item }) => (
            <Card
              style={styles.card}
              themeMode="super"
              onPress={() => openDetailModal(item)}
            >
              <View style={styles.cardHeader}>
                <View style={styles.avatarBadge}>
                  <Text style={styles.avatarIcon}>{item.is_guest ? '👤' : '👥'}</Text>
                </View>
                <View style={styles.infoBox}>
                  <Text style={styles.customerName} numberOfLines={2}>
                    {item.name || item.username} {item.is_guest ? '(Guest)' : ''}
                  </Text>
                  <Text style={styles.customerPhone}>📞 {item.phone || 'No phone recorded'}</Text>
                  {item.email ? <Text style={styles.customerEmail}>✉️ {item.email}</Text> : null}
                </View>
                <View style={styles.pointsPill}>
                  <Text style={styles.pointsIcon}>💎</Text>
                  <Text style={styles.pointsText}>{item.loyalty_points} pts</Text>
                </View>
              </View>

              <View style={styles.statsRow}>
                <View style={styles.statItem}>
                  <Text style={styles.statLabel}>Orders Placed</Text>
                  <Text style={styles.statValue}>{item.orders_count || 0}</Text>
                </View>
                <View style={styles.statItem}>
                  <Text style={styles.statLabel}>Total Spent</Text>
                  <Text style={styles.statValue}>
                    Rs. {typeof item.total_spent === 'number' ? item.total_spent.toLocaleString() : item.total_spent || '0'}
                  </Text>
                </View>
              </View>

              <View style={styles.cardFooterRow}>
                <Text style={styles.tapHintText}>Tap card for Order History & Audit Log →</Text>
              </View>

              <TouchableOpacity
                style={styles.adjustButton}
                onPress={() => openLoyaltyModal(item, false)}
                activeOpacity={0.8}
              >
                <Text style={styles.adjustButtonText}>💎 Adjust Loyalty Points</Text>
              </TouchableOpacity>
            </Card>
          )}
        />
      )}

      {/* Customer CRM Drill-Down Detail Modal */}
      <Modal
        visible={detailModalVisible}
        animationType="slide"
        transparent
        onRequestClose={closeDetailModal}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={closeDetailModal}
          />
          <View style={styles.detailModalContent}>
            <View style={styles.modalHeaderRow}>
              <View style={{ flex: 1, marginRight: SPACING.sm }}>
                <Text style={styles.modalTitle} numberOfLines={2}>
                  {activeDetailName} {activeDetailData?.is_guest ? '(Guest)' : ''}
                </Text>
                <Text style={styles.modalSubtitle}>
                  @{activeDetailData?.username || 'customer'} · {activeDetailData?.phone || 'No phone'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={closeDetailModal}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Text style={styles.modalCloseIcon}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: SPACING.md }}
            >
              {/* Summary Card */}
              <View style={styles.detailSummaryCard}>
                <View style={styles.detailSummaryTop}>
                  <View style={{ flex: 1, marginRight: SPACING.sm }}>
                    {activeDetailData?.email ? (
                      <Text style={styles.detailInfoText}>✉️ {activeDetailData.email}</Text>
                    ) : null}
                    <Text style={styles.detailInfoText}>
                      📅 Joined: {formatHumanDateTime(selectedCustomerDetail?.date_joined || detailCustomerPreview?.created_at)}
                    </Text>
                  </View>
                  <View style={styles.pointsPill}>
                    <Text style={styles.pointsIcon}>💎</Text>
                    <Text style={styles.pointsText}>
                      {activeDetailData?.loyalty_points ?? 0} pts
                    </Text>
                  </View>
                </View>

                <View style={styles.detailMetricsRow}>
                  <View style={styles.detailMetricBox}>
                    <Text style={styles.statLabel}>Total Orders</Text>
                    <Text style={styles.statValue}>
                      {selectedCustomerDetail?.total_orders ?? detailCustomerPreview?.orders_count ?? 0}
                    </Text>
                  </View>
                  <View style={styles.detailMetricBox}>
                    <Text style={styles.statLabel}>Total Spent</Text>
                    <Text style={styles.statValue}>
                      Rs.{' '}
                      {typeof detailCustomerPreview?.total_spent === 'number'
                        ? detailCustomerPreview.total_spent.toLocaleString()
                        : detailCustomerPreview?.total_spent || '0'}
                    </Text>
                  </View>
                </View>

                {activeDetailData ? (
                  <TouchableOpacity
                    style={[styles.adjustButton, { marginTop: SPACING.sm }]}
                    onPress={() => openLoyaltyModal(activeDetailData, true)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.adjustButtonText}>💎 Adjust Points</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              {/* Detail Loading / Error */}
              {isDetailLoading ? (
                <LoadingState
                  inline
                  message="Loading Order History & Loyalty Audit Log..."
                  themeMode="super"
                />
              ) : detailError ? (
                <ErrorState
                  title="Could Not Load Customer Details"
                  message={detailError}
                  onRetry={() => {
                    if (detailCustomerPreview) {
                      dispatch(fetchCustomerDetailThunk(detailCustomerPreview.id));
                    }
                  }}
                  retryLabel="Retry Details"
                  themeMode="super"
                />
              ) : (
                <>
                  {/* Order History Section */}
                  <Text style={styles.sectionHeader}>
                    📦 Order History ({selectedCustomerDetail?.orders?.length || 0})
                  </Text>
                  {!selectedCustomerDetail?.orders || selectedCustomerDetail.orders.length === 0 ? (
                    <View style={styles.sectionEmptyBox}>
                      <Text style={styles.sectionEmptyText}>No orders placed by this customer yet.</Text>
                    </View>
                  ) : (
                    selectedCustomerDetail.orders.map((order) => (
                      <View key={String(order.id)} style={styles.historyItemCard}>
                        <View style={styles.historyItemTop}>
                          <Text style={styles.historyOrderId}>
                            {order.display_order_id || `#${order.id}`}
                          </Text>
                          <StatusBadge
                            status={order.status}
                            orderType={order.order_type}
                            label={order.status_label}
                            size="sm"
                          />
                        </View>
                        <Text style={styles.historyBrandText}>
                          🏪 {formatBrandName(order.restaurant_name)}
                          {order.branch_name ? ` · 📍 ${order.branch_name}` : ''}
                        </Text>
                        <View style={styles.historyMetaRow}>
                          <Text style={styles.historyMetaText}>
                            {String(order.order_type || 'DELIVERY').toUpperCase()} · {order.items_count ?? 0} items
                          </Text>
                          <Text style={styles.historyTotalText}>
                            Rs. {parseFloat(String(order.total || 0)).toLocaleString()}
                          </Text>
                        </View>
                        <Text style={styles.historyDateText}>
                          🕒 {formatHumanDateTime(order.created_at)}
                        </Text>
                      </View>
                    ))
                  )}

                  {/* Loyalty Adjustment Audit Log */}
                  <Text style={[styles.sectionHeader, { marginTop: SPACING.md }]}>
                    💎 Loyalty Adjustment Audit Log ({selectedCustomerDetail?.loyalty_history?.length || 0})
                  </Text>
                  {!selectedCustomerDetail?.loyalty_history ||
                  selectedCustomerDetail.loyalty_history.length === 0 ? (
                    <View style={styles.sectionEmptyBox}>
                      <Text style={styles.sectionEmptyText}>No loyalty point transactions recorded yet.</Text>
                    </View>
                  ) : (
                    selectedCustomerDetail.loyalty_history.map((log) => {
                      const rawPts = Number(log.points ?? log.points_change ?? 0);
                      const isPositive = rawPts >= 0 && log.transaction_type !== 'redeemed';
                      const displayPts =
                        log.transaction_type === 'redeemed' && rawPts > 0 ? -rawPts : rawPts;
                      return (
                        <View key={String(log.id)} style={styles.auditLogItem}>
                          <View style={styles.auditLogTop}>
                            <View
                              style={[
                                styles.auditDeltaPill,
                                isPositive ? styles.auditDeltaPositive : styles.auditDeltaNegative,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.auditDeltaText,
                                  isPositive
                                    ? styles.auditDeltaTextPositive
                                    : styles.auditDeltaTextNegative,
                                ]}
                              >
                                {displayPts > 0 ? `+${displayPts}` : String(displayPts)} pts
                              </Text>
                            </View>
                            <Text style={styles.auditTypeText}>
                              {String(log.transaction_type || 'adjustment').toUpperCase()}
                            </Text>
                          </View>
                          <Text style={styles.auditDescText}>
                            {log.description || log.reason || 'Manual balance adjustment'}
                          </Text>
                          <Text style={styles.historyDateText}>
                            🕒 {formatHumanDateTime(log.created_at || log.timestamp)}
                          </Text>
                        </View>
                      );
                    })
                  )}
                </>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Adjust Loyalty Modal */}
      <Modal
        visible={modalVisible}
        animationType="fade"
        transparent
        onRequestClose={closeLoyaltyModal}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={closeLoyaltyModal}
          />
          <View style={styles.modalContent}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.modalHeaderRow}>
                <View style={{ flex: 1, marginRight: SPACING.sm }}>
                  <Text style={styles.modalTitle}>Adjust Loyalty Balance</Text>
                  <Text style={styles.modalSubtitle}>
                    Customer: {targetCustomer?.name || targetCustomer?.username} (Current: {targetCustomer?.loyalty_points} pts)
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={closeLoyaltyModal}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Text style={styles.modalCloseIcon}>✕</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.inputLabel}>New Loyalty Points Balance</Text>
              <TextInput
                style={[styles.modalInput, loyaltyError ? styles.modalInputError : null]}
                value={pointsInput}
                onChangeText={handlePointsChange}
                keyboardType="number-pad"
                placeholder="0"
                placeholderTextColor={COLORS.superAdmin.muted}
              />

              {/* Stepper Controls */}
              <View style={styles.stepperRow}>
                {[-10, -1, 1, 10].map((delta) => {
                  const isDisabled = delta < 0 && currentNumericPoints === 0;
                  return (
                    <TouchableOpacity
                      key={String(delta)}
                      style={[
                        styles.stepperButton,
                        delta > 0 ? styles.stepperButtonAdd : styles.stepperButtonSub,
                        isDisabled && styles.stepperButtonDisabled,
                      ]}
                      onPress={() => stepPoints(delta)}
                      disabled={isDisabled}
                      activeOpacity={0.75}
                    >
                      <Text
                        style={[
                          styles.stepperButtonText,
                          isDisabled && styles.stepperButtonTextDisabled,
                        ]}
                      >
                        {delta > 0 ? `+${delta}` : String(delta)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {loyaltyError ? <Text style={styles.inlineErrorText}>{loyaltyError}</Text> : null}

              <Text style={styles.inputLabel}>Audit Reason Note (Mandatory)</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="e.g. Compensation for late delivery"
                placeholderTextColor={COLORS.superAdmin.muted}
                value={reasonInput}
                onChangeText={(val) => {
                  setReasonInput(val);
                  if (val.trim() && loyaltyError?.includes('reason')) {
                    setLoyaltyError(null);
                  }
                }}
              />

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.cancelModalButton}
                  onPress={closeLoyaltyModal}
                >
                  <Text style={styles.cancelModalText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.submitModalButton}
                  onPress={handleSavePoints}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#FFF" />
                  ) : (
                    <Text style={styles.submitModalText}>Update Points</Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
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
  countBadge: {
    backgroundColor: COLORS.superAdmin.card,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: RADIUS.round,
  },
  countBadgeText: {
    color: '#60A5FA',
    fontSize: 12,
    fontWeight: 'bold',
  },
  searchContainer: {
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.sm,
  },
  crmTabRow: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.md,
    gap: SPACING.xs,
    marginBottom: SPACING.sm,
  },
  crmTabChip: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.superAdmin.border,
    backgroundColor: COLORS.superAdmin.card,
    alignItems: 'center',
  },
  crmTabChipActive: {
    backgroundColor: COLORS.superAdmin.accent,
    borderColor: COLORS.superAdmin.accent,
  },
  crmTabText: {
    color: COLORS.superAdmin.muted,
    fontSize: 12,
    fontWeight: '700',
  },
  crmTabTextActive: {
    color: '#FFFFFF',
  },
  searchInput: {
    backgroundColor: COLORS.superAdmin.card,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    color: COLORS.superAdmin.text,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    fontSize: 14,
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
    backgroundColor: COLORS.superAdmin.card,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.md,
    ...SHADOWS.medium,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  avatarBadge: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.md,
    backgroundColor: 'rgba(139, 92, 246, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.sm,
  },
  avatarIcon: {
    fontSize: 18,
  },
  infoBox: {
    flex: 1,
    marginRight: SPACING.sm,
  },
  customerName: {
    color: COLORS.superAdmin.text,
    fontSize: 15,
    fontWeight: '700',
  },
  customerPhone: {
    color: '#A78BFA',
    fontSize: 12,
    marginTop: 2,
    fontWeight: '600',
  },
  customerEmail: {
    color: COLORS.superAdmin.muted,
    fontSize: 11,
    marginTop: 1,
  },
  pointsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    backgroundColor: 'rgba(139, 92, 246, 0.15)',
    borderColor: '#8B5CF6',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADIUS.round,
  },
  pointsIcon: {
    fontSize: 12,
    marginRight: 4,
  },
  pointsText: {
    color: '#C4B5FD',
    fontSize: 12,
    fontWeight: '700',
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: COLORS.superAdmin.bg,
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    marginBottom: SPACING.xs,
  },
  statItem: {
    alignItems: 'center',
    flex: 1,
  },
  statLabel: {
    color: COLORS.superAdmin.muted,
    fontSize: 10,
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  statValue: {
    color: COLORS.superAdmin.text,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 2,
  },
  cardFooterRow: {
    alignItems: 'flex-end',
    marginBottom: SPACING.xs,
  },
  tapHintText: {
    color: '#93C5FD',
    fontSize: 11,
    fontWeight: '600',
  },
  adjustButton: {
    backgroundColor: 'rgba(139, 92, 246, 0.15)',
    borderColor: 'rgba(139, 92, 246, 0.4)',
    borderWidth: 1,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
  },
  adjustButtonText: {
    color: '#C4B5FD',
    fontSize: 12,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'center',
    padding: SPACING.md,
  },
  modalContent: {
    backgroundColor: COLORS.superAdmin.card,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.lg,
    maxHeight: '90%',
  },
  detailModalContent: {
    backgroundColor: COLORS.superAdmin.card,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.lg,
    padding: SPACING.lg,
    maxHeight: '90%',
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: SPACING.xs,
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
  modalSubtitle: {
    color: COLORS.superAdmin.textSecondary,
    fontSize: 12,
    marginBottom: SPACING.md,
    marginTop: 2,
  },
  detailSummaryCard: {
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.md,
  },
  detailSummaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  detailInfoText: {
    color: COLORS.superAdmin.textSecondary,
    fontSize: 12,
    marginBottom: 2,
  },
  detailMetricsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  detailMetricBox: {
    flex: 1,
    backgroundColor: COLORS.superAdmin.card,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    alignItems: 'center',
  },
  sectionHeader: {
    color: COLORS.superAdmin.text,
    fontSize: 14,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  sectionEmptyBox: {
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    padding: SPACING.md,
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  sectionEmptyText: {
    color: COLORS.superAdmin.muted,
    fontSize: 12,
  },
  historyItemCard: {
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    marginBottom: SPACING.xs,
  },
  historyItemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  historyOrderId: {
    color: '#60A5FA',
    fontSize: 13,
    fontWeight: '700',
  },
  historyBrandText: {
    color: COLORS.superAdmin.text,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 3,
  },
  historyMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  historyMetaText: {
    color: COLORS.superAdmin.textSecondary,
    fontSize: 11,
  },
  historyTotalText: {
    color: '#34D399',
    fontSize: 12,
    fontWeight: '700',
  },
  historyDateText: {
    color: COLORS.superAdmin.muted,
    fontSize: 10,
    marginTop: 4,
  },
  auditLogItem: {
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    marginBottom: SPACING.xs,
  },
  auditLogTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  auditDeltaPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.round,
  },
  auditDeltaPositive: {
    backgroundColor: 'rgba(16, 185, 129, 0.18)',
  },
  auditDeltaNegative: {
    backgroundColor: 'rgba(239, 68, 68, 0.18)',
  },
  auditDeltaText: {
    fontSize: 11,
    fontWeight: '700',
  },
  auditDeltaTextPositive: {
    color: '#34D399',
  },
  auditDeltaTextNegative: {
    color: '#FCA5A5',
  },
  auditTypeText: {
    color: COLORS.superAdmin.muted,
    fontSize: 10,
    fontWeight: '700',
  },
  auditDescText: {
    color: COLORS.superAdmin.textSecondary,
    fontSize: 12,
  },
  inputLabel: {
    color: COLORS.superAdmin.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
    marginTop: SPACING.xs,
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
  modalInputError: {
    borderColor: '#F87171',
  },
  stepperRow: {
    flexDirection: 'row',
    gap: SPACING.xs,
    marginBottom: SPACING.sm,
  },
  stepperButton: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperButtonSub: {
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderColor: 'rgba(248, 113, 113, 0.45)',
  },
  stepperButtonAdd: {
    backgroundColor: 'rgba(59, 130, 246, 0.18)',
    borderColor: 'rgba(96, 165, 250, 0.45)',
  },
  stepperButtonDisabled: {
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    opacity: 0.45,
  },
  stepperButtonText: {
    color: COLORS.superAdmin.text,
    fontSize: 13,
    fontWeight: '700',
  },
  stepperButtonTextDisabled: {
    color: COLORS.superAdmin.muted,
  },
  inlineErrorText: {
    color: '#FCA5A5',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: SPACING.sm,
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
});
