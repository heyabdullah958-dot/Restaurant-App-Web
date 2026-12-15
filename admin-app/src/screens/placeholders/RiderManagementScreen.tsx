import React, { useState, useEffect, useCallback, useMemo } from 'react';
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
  Linking,
  Platform,
  ScrollView,
  KeyboardAvoidingView,
  Keyboard,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { COLORS, SPACING, RADIUS, SHADOWS } from '../../theme';
import { useAppDispatch, useAppSelector } from '../../store';
import {
  fetchRidersThunk,
  createRiderThunk,
  updateRiderThunk,
  deleteRiderThunk,
  setSearchQuery,
  setStatusFilter,
} from '../../store/riderSlice';
import { BranchRider, fetchRestaurants, fetchBranches } from '../../services/api';
import { StatusBadge, LoadingState, ErrorState, EmptyState } from '../../components/ui';

const formatBrandName = (name?: string, slug?: string): string => {
  if (slug === 'dineatblue' || /dine\s*at\s*blue/i.test(name || '')) return 'Blue';
  return name || 'Brand';
};

const matchesRiderBrand = (r: BranchRider, brandKey: string, restName?: string): boolean => {
  if (brandKey === 'ALL') return true;
  if (String(r.restaurant_id) === String(brandKey)) return true;
  if (restName && r.restaurant_name) {
    return (
      formatBrandName(r.restaurant_name, r.restaurant_slug).toLowerCase() ===
      formatBrandName(restName).toLowerCase()
    );
  }
  return false;
};

const normalizePkPhoneInput = (raw?: string | null): string => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('92') && digits.length >= 12) {
    return `0${digits.slice(2, 12)}`.slice(0, 11);
  }
  return digits.slice(0, 11);
};

export const RiderManagementScreen = ({ route }: any) => {
  const dispatch = useAppDispatch();
  const { user, role, branchId, restaurantId } = useAppSelector((state) => state.auth);
  const { riders, isLoading, searchQuery, statusFilter, error } = useAppSelector(
    (state) => state.riders
  );

  const isSuper = role === 'super_admin';
  const { height: windowHeight } = useWindowDimensions();
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', (e) => {
      setKeyboardHeight(e.endCoordinates?.height || 0);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // Role-based theme tokens
  const themeBg = isSuper ? COLORS.superAdmin.bg : COLORS.branchManager.bg;
  const themeCard = isSuper ? COLORS.superAdmin.card : COLORS.branchManager.card;
  const themeText = isSuper ? COLORS.superAdmin.text : COLORS.branchManager.text;
  const themeMuted = isSuper ? COLORS.superAdmin.muted : COLORS.branchManager.muted;
  const themeAccent = isSuper ? COLORS.superAdmin.accent : COLORS.branchManager.primary;
  const themeBorder = isSuper ? COLORS.superAdmin.border : COLORS.branchManager.border;

  // Super Admin Brand/Branch Filter & Brand-Manager Branches
  const [brandFilter, setBrandFilter] = useState<string>('ALL');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [includeInactive, setIncludeInactive] = useState<boolean>(false);
  const [restaurantsList, setRestaurantsList] = useState<any[]>([]);
  const [managerBranches, setManagerBranches] = useState<any[]>([]);
  const [manualRefreshing, setManualRefreshing] = useState(false);

  useEffect(() => {
    if (isSuper) {
      fetchRestaurants(includeInactive)
        .then((res: any) => {
          const list = Array.isArray(res) ? res : (res?.results || []);
          const normalized = list.map((r: any) => ({ ...r, name: formatBrandName(r.name, r.slug) }));
          setRestaurantsList(normalized);
          if (brandFilter !== 'ALL' && !normalized.some((r: any) => String(r.id) === String(brandFilter))) {
            setBrandFilter('ALL');
            setBranchFilter('ALL');
          }
        })
        .catch(() => {});
    } else if (!branchId && restaurantId) {
      fetchBranches(restaurantId)
        .then((res: any) => {
          const list = Array.isArray(res) ? res : (res?.data || res?.results || []);
          setManagerBranches(list);
        })
        .catch(() => setManagerBranches([]));
    }
  }, [isSuper, branchId, restaurantId, includeInactive]);

  // Add / Edit Modal State
  const [modalVisible, setModalVisible] = useState(false);
  const [editingRider, setEditingRider] = useState<BranchRider | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [vehicleType, setVehicleType] = useState<'BIKE' | 'CAR' | 'SCOOTER' | 'BICYCLE'>('BIKE');
  const [status, setStatus] = useState<'AVAILABLE' | 'ON_DELIVERY' | 'OFFLINE'>('AVAILABLE');
  const [modalBrandId, setModalBrandId] = useState<number | null>(null);
  const [modalBranchId, setModalBranchId] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Sync brand & branch pre-selection when launched from Dispatch Modal ("Go to Rider Roster ->")
  useEffect(() => {
    const paramRestId = route?.params?.restaurantId;
    const paramBranchId = route?.params?.branchId;
    const paramNonce = route?.params?.navNonce;
    if (paramNonce === undefined && paramRestId === undefined && paramBranchId === undefined) return;

    if (isSuper) {
      if (paramRestId !== undefined && paramRestId !== null) {
        setBrandFilter(String(paramRestId));
        setModalBrandId(Number(paramRestId));
      } else {
        setBrandFilter('ALL');
      }
      if (paramBranchId !== undefined && paramBranchId !== null) {
        setBranchFilter(String(paramBranchId));
        setModalBranchId(Number(paramBranchId));
      } else {
        setBranchFilter('ALL');
      }
    } else if (!branchId && paramBranchId !== undefined && paramBranchId !== null) {
      setBranchFilter(String(paramBranchId));
      setModalBranchId(Number(paramBranchId));
    }
    dispatch(setStatusFilter('ALL'));
  }, [
    route?.params?.restaurantId,
    route?.params?.branchId,
    route?.params?.navNonce,
    isSuper,
    branchId,
    dispatch,
  ]);

  const activeBranchId = branchId || undefined;
  const scopeParams = useMemo(
    () => ({
      branch_id: activeBranchId,
      restaurant_id: !isSuper && !activeBranchId ? (restaurantId ?? undefined) : undefined,
      include_inactive: isSuper && includeInactive ? true : undefined,
    }),
    [activeBranchId, isSuper, restaurantId, includeInactive]
  );

  // Real-time synchronization when Riders screen gains focus & silent 6s live interval
  useFocusEffect(
    useCallback(() => {
      dispatch(fetchRidersThunk(scopeParams));

      const interval = setInterval(() => {
        dispatch(fetchRidersThunk({ ...scopeParams, isRefresh: true, isSilent: true }));
      }, 6000);

      return () => clearInterval(interval);
    }, [dispatch, scopeParams])
  );

  const handleRefresh = async () => {
    setManualRefreshing(true);
    try {
      await dispatch(fetchRidersThunk({ ...scopeParams, isRefresh: true })).unwrap();
    } catch {
      // handled in slice
    } finally {
      setManualRefreshing(false);
    }
  };

  const handleCallRider = async (phoneNumber: string) => {
    if (!phoneNumber) return;
    const url = `tel:${phoneNumber}`;
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
      } else {
        Alert.alert('Call Error', `Cannot dial ${phoneNumber} on this device.`);
      }
    } catch {
      Alert.alert('Call Error', `Failed to open phone dialer for ${phoneNumber}.`);
    }
  };

  const handleQuickStatusToggle = (rider: BranchRider) => {
    const nextStatus = rider.status === 'AVAILABLE' ? 'OFFLINE' : 'AVAILABLE';
    dispatch(updateRiderThunk({ id: rider.id, data: { status: nextStatus } }));
  };

  const openAddModal = () => {
    setEditingRider(null);
    setName('');
    setPhone('');
    setVehicleType('BIKE');
    setStatus('AVAILABLE');
    if (isSuper) {
      const preferredBrand =
        brandFilter !== 'ALL'
          ? restaurantsList.find((r) => String(r.id) === String(brandFilter))
          : restaurantsList[0];
      const initialBrandId = preferredBrand ? preferredBrand.id : null;
      const preferredBranches = preferredBrand?.branches || [];
      const matchingBranch =
        branchFilter !== 'ALL'
          ? preferredBranches.find((b: any) => String(b.id) === String(branchFilter))
          : null;
      const initialBranchId = matchingBranch?.id ?? preferredBranches[0]?.id ?? null;
      setModalBrandId(initialBrandId);
      setModalBranchId(initialBranchId);
    } else {
      setModalBrandId(restaurantId ?? null);
      const selectedMgrBranch =
        !branchId && branchFilter !== 'ALL'
          ? managerBranches.find((b: any) => String(b.id) === String(branchFilter))
          : null;
      setModalBranchId(branchId || selectedMgrBranch?.id || managerBranches[0]?.id || null);
    }
    setModalVisible(true);
  };

  const openEditModal = (rider: BranchRider) => {
    setEditingRider(rider);
    setName(rider.name);
    setPhone(normalizePkPhoneInput(rider.phone));
    setVehicleType(rider.vehicle_type || 'BIKE');
    setStatus(rider.status);
    setModalBranchId(rider.branch || null);
    setModalBrandId(rider.restaurant_id || null);
    setModalVisible(true);
  };

  const handleSaveRider = async () => {
    if (name.trim().length < 2) {
      Alert.alert('Validation Error', 'Rider full name must be at least 2 characters.');
      return;
    }
    const cleanedPhone = phone.replace(/\D/g, '');
    if (!/^03\d{9}$/.test(cleanedPhone)) {
      Alert.alert(
        'Invalid Phone Number',
        'Please enter a valid 11-digit Pakistani mobile number starting with 03 (e.g. 03001234567).'
      );
      return;
    }

    const targetBranch = isSuper
      ? modalBranchId || branchId
      : branchId || modalBranchId || managerBranches[0]?.id || null;
    if (!targetBranch) {
      Alert.alert('Branch Required', 'Please select a branch to assign this rider.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingRider) {
        await dispatch(
          updateRiderThunk({
            id: editingRider.id,
            data: {
              name: name.trim(),
              phone: cleanedPhone,
              vehicle_type: vehicleType,
              status,
              ...((isSuper || !branchId) && modalBranchId ? { branch: modalBranchId } : {}),
            },
          })
        ).unwrap();
      } else {
        const payload: Partial<BranchRider> = {
          name: name.trim(),
          phone: cleanedPhone,
          vehicle_type: vehicleType,
          status,
          is_active: true,
          branch: targetBranch,
        };
        await dispatch(createRiderThunk(payload)).unwrap();
      }
      setModalVisible(false);
      await dispatch(fetchRidersThunk({ ...scopeParams, isRefresh: true, isSilent: true }));
    } catch (err: any) {
      Alert.alert('Error', typeof err === 'string' ? err : 'Failed to save rider');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteRider = (rider: BranchRider) => {
    Alert.alert('Delete Rider', `Remove rider "${rider.name}" from roster?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await dispatch(deleteRiderThunk(rider.id)).unwrap();
          } catch (err: any) {
            Alert.alert('Error', typeof err === 'string' ? err : 'Failed to delete rider');
          }
        },
      },
    ]);
  };

  const brandCounts = useMemo(() => {
    const map: Record<string, number> = {};
    restaurantsList.forEach((rest) => {
      map[String(rest.id)] = riders.filter((r) => matchesRiderBrand(r, String(rest.id), rest.name)).length;
    });
    return map;
  }, [riders, restaurantsList]);

  const activeBrandObj = useMemo(
    () => restaurantsList.find((r) => String(r.id) === String(brandFilter)),
    [restaurantsList, brandFilter]
  );

  const activeBrandBranches = useMemo(() => {
    if (isSuper) {
      return Array.isArray(activeBrandObj?.branches) ? activeBrandObj.branches : [];
    }
    return !branchId ? managerBranches : [];
  }, [isSuper, activeBrandObj, branchId, managerBranches]);

  const activeFilterBranchObj = useMemo(
    () => activeBrandBranches.find((b: any) => String(b.id) === String(branchFilter)),
    [activeBrandBranches, branchFilter]
  );

  const brandScopedRiders = useMemo(() => {
    let list = riders;
    if (isSuper && brandFilter !== 'ALL') {
      list = list.filter((r) => matchesRiderBrand(r, brandFilter, activeBrandObj?.name));
    }
    if (branchFilter !== 'ALL') {
      list = list.filter((r) => String(r.branch) === String(branchFilter));
    }
    return list;
  }, [riders, isSuper, brandFilter, branchFilter, activeBrandObj]);

  const statusCounts = useMemo(
    () => ({
      ALL: brandScopedRiders.length,
      AVAILABLE: brandScopedRiders.filter((r) => r.status === 'AVAILABLE').length,
      ON_DELIVERY: brandScopedRiders.filter((r) => r.status === 'ON_DELIVERY').length,
      OFFLINE: brandScopedRiders.filter((r) => r.status === 'OFFLINE').length,
    }),
    [brandScopedRiders]
  );

  // Filter riders by search, status, and brand filter
  const filteredRiders = brandScopedRiders.filter((r) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !q ||
      r.name.toLowerCase().includes(q) ||
      r.phone.toLowerCase().includes(q) ||
      (r.branch_name && r.branch_name.toLowerCase().includes(q)) ||
      (r.restaurant_name && r.restaurant_name.toLowerCase().includes(q));
    const matchesStatus = statusFilter === 'ALL' || r.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const activeBrandLabel = isSuper
    ? brandFilter === 'ALL'
      ? 'all brands'
      : activeFilterBranchObj?.name
      ? `${activeBrandObj?.name || 'selected brand'} (${activeFilterBranchObj.name})`
      : activeBrandObj?.name || 'selected brand'
    : user?.restaurantName
    ? formatBrandName(user.restaurantName)
    : branchId
    ? 'your branch'
    : activeFilterBranchObj?.name
    ? `${activeFilterBranchObj.name}`
    : 'your brand';

  const scopePhrase = isSuper
    ? brandFilter === 'ALL'
      ? 'across all brands (HQ)'
      : `for ${activeBrandLabel} (HQ)`
    : branchId
    ? 'for your branch'
    : `for ${activeBrandLabel}`;

  const statusReadable =
    statusFilter === 'ON_DELIVERY'
      ? 'On Delivery'
      : statusFilter === 'AVAILABLE'
      ? 'Available'
      : statusFilter === 'OFFLINE'
      ? 'Offline'
      : 'All';

  const getStatusBadgeInfo = (st: string) => {
    switch (st) {
      case 'AVAILABLE':
        return { label: '🟢 Available', color: '#10B981', bg: 'rgba(16, 185, 129, 0.12)' };
      case 'ON_DELIVERY':
        return { label: '🛵 On Delivery', color: '#0284C7', bg: 'rgba(2, 132, 199, 0.12)' };
      case 'OFFLINE':
        return { label: '🛑 Offline', color: '#EF4444', bg: 'rgba(239, 68, 68, 0.12)' };
      default:
        return { label: st, color: '#64748B', bg: '#F1F5F9' };
    }
  };

  const renderRiderCard = ({ item }: { item: BranchRider }) => {
    return (
      <View style={[styles.card, { backgroundColor: themeCard, borderColor: themeBorder }]}>
        <View style={styles.cardHeader}>
          <View style={styles.avatarBox}>
            <Text style={styles.avatarIcon}>
              {item.vehicle_type === 'CAR' ? '🚗' : item.vehicle_type === 'SCOOTER' ? '🛴' : '🛵'}
            </Text>
          </View>
          <View style={styles.riderInfoCol}>
            <Text style={[styles.riderName, { color: themeText }]}>{item.name}</Text>
            <TouchableOpacity onPress={() => handleCallRider(item.phone)} activeOpacity={0.7}>
              <Text style={styles.riderPhone}>📞 {item.phone}</Text>
            </TouchableOpacity>

            {/* Prominent Brand & Branch Mapping Tag */}
            {item.restaurant_name || item.branch_name ? (
              <View style={styles.brandTagContainer}>
                {item.restaurant_name ? (
                  <Text style={styles.brandTagText}>
                    🏪 {formatBrandName(item.restaurant_name, item.restaurant_slug)}
                  </Text>
                ) : null}
                {item.branch_name ? (
                  <Text style={styles.branchTagText}>📍 {item.branch_name}</Text>
                ) : null}
              </View>
            ) : null}

            <Text style={[styles.vehicleText, { color: themeMuted }]}>
              {item.vehicle_type || 'BIKE'}
            </Text>
          </View>

          <StatusBadge status={item.status} size="sm" />
        </View>

        <View style={styles.cardActionsRow}>
          {/* Quick Toggle Available / Offline */}
          {item.status !== 'ON_DELIVERY' ? (
            <TouchableOpacity
              style={[
                styles.quickToggleBtn,
                item.status === 'AVAILABLE' ? styles.offBtn : styles.availBtn,
              ]}
              onPress={() => handleQuickStatusToggle(item)}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.quickToggleText,
                  { color: item.status === 'AVAILABLE' ? COLORS.danger : COLORS.successDark },
                ]}
              >
                {item.status === 'AVAILABLE' ? 'Set Offline' : 'Set Available'}
              </Text>
            </TouchableOpacity>
          ) : (
            <Text style={[styles.onDeliveryText, { color: themeMuted }]}>🛵 On active delivery</Text>
          )}

          <View style={styles.rightActionRow}>
            <TouchableOpacity style={styles.editBtn} onPress={() => openEditModal(item)} activeOpacity={0.7}>
              <Text style={styles.editBtnText}>✏️ Edit</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.deleteBtn} onPress={() => handleDeleteRider(item)} activeOpacity={0.7}>
              <Text style={styles.deleteBtnText}>🗑️</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: themeBg }]} edges={['left', 'right']}>
      <StatusBar barStyle={isSuper ? 'light-content' : 'dark-content'} backgroundColor={themeBg} />

      {/* Search & Add Header */}
      <View style={styles.searchBarContainer}>
        <View style={[styles.searchBox, { backgroundColor: themeCard, borderColor: themeBorder }]}>
          <Text style={styles.searchIcon}>🔍</Text>
          <TextInput
            style={[styles.searchInput, { color: themeText }]}
            placeholder="Search riders by name or phone..."
            placeholderTextColor={themeMuted}
            value={searchQuery}
            onChangeText={(text) => dispatch(setSearchQuery(text))}
          />
          {searchQuery ? (
            <TouchableOpacity onPress={() => dispatch(setSearchQuery(''))}>
              <Text style={{ color: themeMuted, fontSize: 16 }}>✕</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <TouchableOpacity style={[styles.addRiderBtn, { backgroundColor: themeAccent }]} onPress={openAddModal}>
          <Text style={styles.addRiderBtnText}>+ Rider</Text>
        </TouchableOpacity>
      </View>

      {/* Super Admin Brand Filter Chips */}
      {isSuper && restaurantsList.length > 0 ? (
        <View style={styles.brandBar}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.brandChipsScroll}
            contentContainerStyle={styles.brandChipsContainer}
          >
            <TouchableOpacity
              style={[
                styles.brandChip,
                brandFilter === 'ALL' && { backgroundColor: themeAccent, borderColor: themeAccent },
              ]}
              onPress={() => {
                setBrandFilter('ALL');
                setBranchFilter('ALL');
                dispatch(setStatusFilter('ALL'));
              }}
              activeOpacity={0.7}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.brandChipText,
                  { color: brandFilter === 'ALL' ? '#FFFFFF' : themeMuted },
                ]}
              >
                🌐 All Brands ({riders.length})
              </Text>
            </TouchableOpacity>
            {restaurantsList.map((rest) => {
              const isSelected = String(brandFilter) === String(rest.id);
              const count = brandCounts[String(rest.id)] ?? 0;
              return (
                <TouchableOpacity
                  key={rest.id}
                  style={[
                    styles.brandChip,
                    isSelected && { backgroundColor: themeAccent, borderColor: themeAccent },
                  ]}
                  onPress={() => {
                    setBrandFilter(String(rest.id));
                    setBranchFilter('ALL');
                    dispatch(setStatusFilter('ALL'));
                  }}
                  activeOpacity={0.7}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.brandChipText,
                      { color: isSelected ? '#FFFFFF' : themeMuted },
                    ]}
                  >
                    🏪 {rest.name} ({count})
                  </Text>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              style={[
                styles.brandChip,
                includeInactive && { backgroundColor: 'rgba(139, 92, 246, 0.25)', borderColor: '#8B5CF6' },
              ]}
              onPress={() => setIncludeInactive((v) => !v)}
              activeOpacity={0.7}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.brandChipText,
                  { color: includeInactive ? '#C4B5FD' : themeMuted },
                ]}
              >
                {includeInactive ? '🧪 Sandbox: On' : '🧪 Sandbox: Off'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      ) : null}

      {/* HQ Brand-Scoped Branch Filter Chips (or Brand-Level Manager Branch Chips) */}
      {(isSuper && brandFilter !== 'ALL' && activeBrandBranches.length > 0) ||
      (!isSuper && !branchId && activeBrandBranches.length > 0) ? (
        <View style={styles.brandBar}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.brandChipsScroll}
            contentContainerStyle={styles.brandChipsContainer}
          >
            <TouchableOpacity
              style={[
                styles.branchFilterChip,
                !isSuper && { borderColor: themeBorder, backgroundColor: themeCard },
                branchFilter === 'ALL' && { backgroundColor: themeAccent, borderColor: themeAccent },
              ]}
              onPress={() => setBranchFilter('ALL')}
              activeOpacity={0.7}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.branchFilterChipText,
                  { color: branchFilter === 'ALL' ? '#FFFFFF' : themeMuted },
                ]}
              >
                All Branches
              </Text>
            </TouchableOpacity>
            {activeBrandBranches.map((br: any) => {
              const isSelected = String(branchFilter) === String(br.id);
              return (
                <TouchableOpacity
                  key={br.id}
                  style={[
                    styles.branchFilterChip,
                    !isSuper && { borderColor: themeBorder, backgroundColor: themeCard },
                    isSelected && { backgroundColor: themeAccent, borderColor: themeAccent },
                  ]}
                  onPress={() => setBranchFilter(String(br.id))}
                  activeOpacity={0.7}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.branchFilterChipText,
                      { color: isSelected ? '#FFFFFF' : themeMuted },
                    ]}
                  >
                    📍 {br.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {/* Status Filter Segmented Control */}
      <View
        style={[
          styles.filterBarContainer,
          { backgroundColor: isSuper ? '#0F172A' : '#F1F5F9', borderColor: themeBorder },
        ]}
      >
        {(['ALL', 'AVAILABLE', 'ON_DELIVERY', 'OFFLINE'] as const).map((st) => {
          const isActive = statusFilter === st;
          const labelCount = statusCounts[st];
          const labelBase =
            st === 'ALL'
              ? 'ALL'
              : st === 'AVAILABLE'
              ? 'AVAILABLE'
              : st === 'ON_DELIVERY'
              ? 'ON DELIVERY'
              : 'OFFLINE';
          return (
            <TouchableOpacity
              key={st}
              style={[
                styles.filterTab,
                isActive && { backgroundColor: themeAccent, ...SHADOWS.small },
              ]}
              onPress={() => dispatch(setStatusFilter(st))}
              activeOpacity={0.7}
            >
              <Text
                style={[
                  styles.filterTabText,
                  { color: isActive ? '#FFFFFF' : themeMuted, fontWeight: isActive ? '800' : '600' },
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {labelBase} ({labelCount})
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Rider List */}
      {error && riders.length === 0 ? (
        <ErrorState
          title="Rider Roster Sync Notice"
          message={error}
          onRetry={handleRefresh}
          retryLabel="Retry Fleet Feed"
          themeMode={isSuper ? 'super' : 'branch'}
        />
      ) : isLoading && riders.length === 0 ? (
        <LoadingState
          message="Loading Riders Fleet..."
          themeMode={isSuper ? 'super' : 'branch'}
        />
      ) : (
        <FlatList
          data={filteredRiders}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderRiderCard}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={manualRefreshing}
              onRefresh={handleRefresh}
              colors={[themeAccent]}
              tintColor={themeAccent}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon={searchQuery ? '🔍' : '🛵'}
              title={
                searchQuery
                  ? 'No Matching Riders'
                  : statusFilter !== 'ALL'
                  ? `No ${statusReadable} Riders`
                  : isSuper && brandFilter !== 'ALL'
                  ? `No Riders for ${activeBrandLabel}`
                  : isSuper
                  ? 'No HQ Riders Registered'
                  : 'No Branch Riders Registered'
              }
              description={
                searchQuery
                  ? `No riders found matching "${searchQuery}" ${scopePhrase}.`
                  : statusFilter !== 'ALL'
                  ? `There are currently no ${statusReadable} riders ${scopePhrase}.`
                  : isSuper && brandFilter !== 'ALL'
                  ? `No delivery riders are assigned to ${activeBrandLabel} yet. Tap "+ Rider" to onboard fleet personnel.`
                  : isSuper
                  ? 'No delivery riders registered across HQ brands yet. Tap "+ Rider" to add one.'
                  : `No delivery riders assigned ${scopePhrase} yet. Tap "+ Rider" to onboard personnel.`
              }
              themeMode={isSuper ? 'super' : 'branch'}
            />
          }
        />
      )}

      {/* Add / Edit Rider Modal */}
      <Modal visible={modalVisible} transparent animationType="slide" onRequestClose={() => setModalVisible(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[
            styles.modalOverlay,
            Platform.OS === 'android' && keyboardHeight > 0
              ? { paddingBottom: keyboardHeight + SPACING.xs, justifyContent: 'flex-end' }
              : null,
          ]}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setModalVisible(false)}
          />
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: themeCard,
                maxHeight:
                  keyboardHeight > 0
                    ? Math.max(240, windowHeight - keyboardHeight - 40)
                    : Math.round(windowHeight * 0.88),
              },
            ]}
          >
            <View style={styles.modalHeaderRow}>
              <Text style={[styles.modalTitle, { color: themeText, marginBottom: 0, flex: 1 }]}>
                {editingRider ? 'Edit Rider Profile' : 'Add New Branch Rider'}
              </Text>
              <TouchableOpacity onPress={() => setModalVisible(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Text style={{ color: themeMuted, fontSize: 18, fontWeight: 'bold' }}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.modalBodyScroll}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: SPACING.md }}
            >
              <Text style={[styles.inputLabel, { color: themeMuted }]}>Rider Full Name *</Text>
              <TextInput
                style={[styles.modalInput, { color: themeText, borderColor: themeBorder, backgroundColor: themeBg }]}
                placeholder="e.g. Tariq Mehmood"
                placeholderTextColor={themeMuted}
                value={name}
                onChangeText={setName}
              />

              <Text style={[styles.inputLabel, { color: themeMuted }]}>Phone Number (11 Digits) *</Text>
              <TextInput
                style={[
                  styles.modalInput,
                  { color: themeText, borderColor: themeBorder, backgroundColor: themeBg, marginBottom: 4 },
                ]}
                placeholder="03XXXXXXXXX"
                placeholderTextColor={themeMuted}
                keyboardType="number-pad"
                maxLength={11}
                value={phone}
                onChangeText={(v) => setPhone(v.replace(/\D/g, '').slice(0, 11))}
              />
              <Text
                style={[
                  styles.phoneHintText,
                  {
                    color: /^03\d{9}$/.test(phone)
                      ? '#10B981'
                      : themeMuted,
                  },
                ]}
              >
                {phone.length}/11 digits · Format: 03XXXXXXXXX
              </Text>

              {/* Super Admin Brand & Branch Picker OR Brand-Level Manager Branch Picker */}
              {isSuper ? (
                <>
                  <Text style={[styles.inputLabel, { color: themeMuted }]}>Assigned Restaurant Brand *</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.modalChipsScroll}>
                    {restaurantsList.map((rest) => (
                      <TouchableOpacity
                        key={rest.id}
                        style={[
                          styles.modalChip,
                          modalBrandId === rest.id && { backgroundColor: themeAccent, borderColor: themeAccent },
                        ]}
                        onPress={() => {
                          setModalBrandId(rest.id);
                          const firstBr = rest.branches?.[0];
                          setModalBranchId(firstBr ? firstBr.id : null);
                        }}
                      >
                        <Text
                          style={[
                            styles.modalChipText,
                            { color: modalBrandId === rest.id ? '#FFFFFF' : themeText },
                          ]}
                        >
                          🏪 {rest.name}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>

                  <Text style={[styles.inputLabel, { color: themeMuted, marginTop: SPACING.xs }]}>Assigned Branch *</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.modalChipsScroll}>
                    {(() => {
                      const currentBrandObj = restaurantsList.find((r) => r.id === modalBrandId) || restaurantsList[0];
                      const branches = currentBrandObj?.branches || [];
                      if (branches.length === 0) {
                        return <Text style={{ color: themeMuted, fontSize: 11, fontStyle: 'italic' }}>No active branches found</Text>;
                      }
                      return branches.map((br: any) => (
                        <TouchableOpacity
                          key={br.id}
                          style={[
                            styles.modalChip,
                            modalBranchId === br.id && { backgroundColor: themeAccent, borderColor: themeAccent },
                          ]}
                          onPress={() => setModalBranchId(br.id)}
                        >
                          <Text
                            style={[
                              styles.modalChipText,
                              { color: modalBranchId === br.id ? '#FFFFFF' : themeText },
                            ]}
                          >
                            📍 {br.name}
                          </Text>
                        </TouchableOpacity>
                      ));
                    })()}
                  </ScrollView>
                </>
              ) : !branchId && managerBranches.length > 0 ? (
                <>
                  <Text style={[styles.inputLabel, { color: themeMuted }]}>Assigned Branch *</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.modalChipsScroll}>
                    {managerBranches.map((br: any) => (
                      <TouchableOpacity
                        key={br.id}
                        style={[
                          styles.modalChip,
                          { borderColor: themeBorder, backgroundColor: themeBg },
                          modalBranchId === br.id && { backgroundColor: themeAccent, borderColor: themeAccent },
                        ]}
                        onPress={() => setModalBranchId(br.id)}
                      >
                        <Text
                          style={[
                            styles.modalChipText,
                            { color: modalBranchId === br.id ? '#FFFFFF' : themeText },
                          ]}
                        >
                          📍 {br.name}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </>
              ) : null}

              <Text style={[styles.inputLabel, { color: themeMuted }]}>Vehicle Type</Text>
              <View style={styles.vehicleRow}>
                {(['BIKE', 'CAR', 'SCOOTER', 'BICYCLE'] as const).map((v) => (
                  <TouchableOpacity
                    key={v}
                    style={[
                      styles.vehicleChip,
                      vehicleType === v && { backgroundColor: themeAccent },
                    ]}
                    onPress={() => setVehicleType(v)}
                  >
                    <Text style={{ color: vehicleType === v ? '#FFFFFF' : themeMuted, fontSize: 11, fontWeight: 'bold' }}>
                      {v}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={[styles.inputLabel, { color: themeMuted, marginTop: SPACING.sm }]}>Rider Status</Text>
              <View style={styles.vehicleRow}>
                {(['AVAILABLE', 'OFFLINE'] as const).map((s) => (
                  <TouchableOpacity
                    key={s}
                    style={[
                      styles.vehicleChip,
                      status === s && { backgroundColor: s === 'AVAILABLE' ? '#10B981' : '#EF4444' },
                    ]}
                    onPress={() => setStatus(s)}
                  >
                    <Text style={{ color: status === s ? '#FFFFFF' : themeMuted, fontSize: 11, fontWeight: 'bold' }}>
                      {s}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setModalVisible(false)}>
                  <Text style={{ color: themeMuted }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalSaveBtn, { backgroundColor: themeAccent }]}
                  onPress={handleSaveRider}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={{ color: '#FFFFFF', fontWeight: 'bold' }}>Save Rider</Text>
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
  },
  searchBarContainer: {
    flexDirection: 'row',
    padding: SPACING.sm,
    alignItems: 'center',
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    borderWidth: 1,
    height: 42,
  },
  searchIcon: {
    fontSize: 16,
    marginRight: SPACING.xs,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
  },
  addRiderBtn: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 10,
    borderRadius: RADIUS.sm,
    marginLeft: SPACING.xs,
  },
  addRiderBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
  },
  filterBarContainer: {
    flexDirection: 'row',
    marginHorizontal: SPACING.sm,
    marginBottom: SPACING.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    padding: 3,
    gap: 4,
  },
  filterTab: {
    flex: 1,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.sm,
  },
  filterTabText: {
    fontSize: 10,
    letterSpacing: 0.2,
  },
  listContent: {
    padding: SPACING.sm,
    paddingBottom: 120,
  },
  loadingCenter: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: SPACING.sm,
    fontSize: 14,
  },
  card: {
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
    borderWidth: 1,
    ...SHADOWS.small,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  avatarBox: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.round,
    backgroundColor: 'rgba(0,0,0,0.05)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.sm,
  },
  avatarIcon: {
    fontSize: 22,
  },
  riderInfoCol: {
    flex: 1,
  },
  riderName: {
    fontSize: 15,
    fontWeight: 'bold',
  },
  riderPhone: {
    fontSize: 13,
    color: '#0284C7',
    fontWeight: '600',
    marginTop: 2,
  },
  vehicleText: {
    fontSize: 11,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.xs,
  },
  statusText: {
    fontSize: 11,
    fontWeight: 'bold',
  },
  cardActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: SPACING.xs,
    paddingTop: SPACING.xs,
    borderTopWidth: 1,
    borderTopColor: 'rgba(0,0,0,0.05)',
  },
  quickToggleBtn: {
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: 5,
    borderRadius: RADIUS.round,
  },
  availBtn: {
    backgroundColor: COLORS.successLight,
  },
  offBtn: {
    backgroundColor: COLORS.dangerLight,
  },
  quickToggleText: {
    fontSize: 11,
    fontWeight: '700',
  },
  onDeliveryText: {
    fontSize: 11,
    fontStyle: 'italic',
    fontWeight: '600',
  },
  rightActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  editBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
    borderRadius: RADIUS.xs,
    marginRight: 6,
  },
  editBtnText: {
    color: '#3B82F6',
    fontSize: 11,
    fontWeight: 'bold',
  },
  deleteBtn: {
    padding: 4,
  },
  deleteBtnText: {
    fontSize: 14,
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
    fontSize: 18,
    fontWeight: 'bold',
  },
  emptySubtitle: {
    fontSize: 13,
    textAlign: 'center',
    marginTop: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.md,
  },
  modalCard: {
    width: '100%',
    maxHeight: '90%',
    flexShrink: 1,
    borderRadius: RADIUS.lg,
    padding: SPACING.lg,
    ...SHADOWS.large,
  },
  modalBodyScroll: {
    flexShrink: 1,
  },
  phoneHintText: {
    fontSize: 11,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: SPACING.md,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
  },
  modalInput: {
    borderWidth: 1,
    borderRadius: RADIUS.xs,
    padding: SPACING.sm,
    fontSize: 14,
    marginBottom: SPACING.md,
  },
  vehicleRow: {
    flexDirection: 'row',
    marginBottom: SPACING.sm,
  },
  vehicleChip: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    borderRadius: RADIUS.xs,
    backgroundColor: 'rgba(0,0,0,0.05)',
    marginRight: 6,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    marginTop: SPACING.md,
  },
  modalCancelBtn: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    marginRight: SPACING.sm,
  },
  modalSaveBtn: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.xs,
  },
  brandBar: {
    flexShrink: 0,
    marginBottom: SPACING.xs,
  },
  brandChipsScroll: {
    flexGrow: 0,
  },
  brandChipsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    gap: 8,
  },
  brandChip: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    minHeight: 34,
    borderRadius: RADIUS.round,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  brandChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  branchFilterChip: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: RADIUS.round,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  branchFilterChipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  brandTagContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
    marginVertical: 3,
  },
  brandTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#38BDF8',
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  branchTagText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#94A3B8',
    backgroundColor: 'rgba(148, 163, 184, 0.12)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  modalChipsScroll: {
    marginBottom: SPACING.sm,
  },
  modalChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.round,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    marginRight: 6,
  },
  modalChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
});
