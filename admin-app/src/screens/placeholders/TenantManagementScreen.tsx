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
  Image,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, RADIUS } from '../../theme';
import { useAppDispatch, useAppSelector } from '../../store';
import {
  fetchAdminBranchesThunk,
  createBranchThunk,
  updateBranchThunk,
  deleteBranchThunk,
  uploadRestaurantLogoThunk,
} from '../../store/tenantSlice';
import {
  fetchRestaurants,
  createTenantRestaurant,
  updateTenantRestaurant,
  deleteTenantRestaurant,
  BranchData,
  getFullImageUrl,
  sanitizeErrorMessage,
} from '../../services/api';
import {
  Card,
  ConfirmModal,
  formatHumanTime,
  LoadingState,
  ErrorState,
  EmptyState,
} from '../../components/ui';

const formatBrandName = (name?: string | null, slug?: string | null): string => {
  if (slug === 'dineatblue' || /dine\s*at\s*blue/i.test(name || '')) return 'Blue';
  return name || 'Brand';
};

const TIME_HH_MM_REGEX = /^([01]?\d|2[0-3]):[0-5]\d$/;

const normalizeTimeToHHMMSS = (val: string): string => {
  const [h, m] = val.trim().split(':');
  return `${h.padStart(2, '0')}:${m}:00`;
};

const buildLogoFormData = (asset: ImagePicker.ImagePickerAsset): FormData => {
  const formData = new FormData();
  const uri = asset.uri;
  const extMatch = uri.split('?')[0].split('.').pop()?.toLowerCase();
  const ext = extMatch && ['jpg', 'jpeg', 'png', 'webp'].includes(extMatch) ? extMatch : 'jpg';
  const mimeType =
    asset.mimeType || (ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg');
  const fileName = asset.fileName || `brand_logo_${Date.now()}.${ext}`;
  formData.append('logo', {
    uri,
    name: fileName,
    type: mimeType,
  } as any);
  return formData;
};

export const TenantManagementScreen = () => {
  const dispatch = useAppDispatch();
  const {
    branches,
    branchesLoading,
    isSubmitting: isTenantSubmitting,
    error: tenantError,
  } = useAppSelector((state) => state.tenant);

  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [tenantScopeFilter, setTenantScopeFilter] = useState<'active' | 'inactive'>('active');
  const [brokenLogos, setBrokenLogos] = useState<Record<number, boolean>>({});
  const [uploadingLogoId, setUploadingLogoId] = useState<number | null>(null);

  // Onboard / Edit Brand Modal State
  const [modalVisible, setModalVisible] = useState<boolean>(false);
  const [editingRestaurant, setEditingRestaurant] = useState<any | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [pickedLogoAsset, setPickedLogoAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);

  // Brand Form Fields
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [cuisineType, setCuisineType] = useState('');
  const [city, setCity] = useState('Lahore');
  const [phone, setPhone] = useState('+92 300 1234567');
  const [deliveryFee, setDeliveryFee] = useState('150');
  const [minOrderAmount, setMinOrderAmount] = useState('500');
  const [opensAt, setOpensAt] = useState('11:00');
  const [closesAt, setClosesAt] = useState('23:00');

  // Brand Confirm Modals (Force Close & Delete Brand)
  const [forceCloseTarget, setForceCloseTarget] = useState<any | null>(null);
  const [deleteBrandTarget, setDeleteBrandTarget] = useState<any | null>(null);
  const [isBrandActionLoading, setIsBrandActionLoading] = useState<boolean>(false);

  // Single Multi-Mode Branch Modal State ('list' | 'form' | 'confirm_delete')
  const [branchModalVisible, setBranchModalVisible] = useState<boolean>(false);
  const [branchBrand, setBranchBrand] = useState<any | null>(null);
  const [branchModalMode, setBranchModalMode] = useState<'list' | 'form' | 'confirm_delete'>('list');
  const [editingBranch, setEditingBranch] = useState<BranchData | null>(null);
  const [deletingBranch, setDeletingBranch] = useState<BranchData | null>(null);

  // Branch Form Fields
  const [branchName, setBranchName] = useState('');
  const [branchAddress, setBranchAddress] = useState('');
  const [branchPhone, setBranchPhone] = useState('');
  const [branchLat, setBranchLat] = useState('');
  const [branchLng, setBranchLng] = useState('');
  const [branchIsActive, setBranchIsActive] = useState(true);

  const loadData = useCallback(async (showSpinner: boolean = false) => {
    if (showSpinner) setIsLoading(true);
    setFetchError(null);
    try {
      const response = await fetchRestaurants(true);
      const list = Array.isArray(response) ? response : response?.results || [];
      setRestaurants(list);
      setBrokenLogos({});
    } catch (err: any) {
      setFetchError(sanitizeErrorMessage(err));
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData(true);
  }, [loadData]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    loadData(false);
  };

  const handleToggleActive = async (restaurant: any) => {
    const previousState = [...restaurants];
    const nextActive = !restaurant.is_active;

    setRestaurants((prev) =>
      prev.map((r) => (r.id === restaurant.id ? { ...r, is_active: nextActive } : r))
    );

    try {
      await updateTenantRestaurant(restaurant.id, { is_active: nextActive });
    } catch (err: any) {
      setRestaurants(previousState);
      Alert.alert('Update Failed', sanitizeErrorMessage(err));
    }
  };

  const handleConfirmForceClosed = async () => {
    if (!forceCloseTarget) return;
    const restaurant = forceCloseTarget;
    const nextClosed = !restaurant.is_force_closed;
    const previousState = [...restaurants];

    setIsBrandActionLoading(true);
    setRestaurants((prev) =>
      prev.map((r) => (r.id === restaurant.id ? { ...r, is_force_closed: nextClosed } : r))
    );

    try {
      await updateTenantRestaurant(restaurant.id, { is_force_closed: nextClosed });
      setForceCloseTarget(null);
    } catch (err: any) {
      setRestaurants(previousState);
      Alert.alert('Update Failed', sanitizeErrorMessage(err));
    } finally {
      setIsBrandActionLoading(false);
    }
  };

  const pickImageAsset = async (): Promise<ImagePicker.ImagePickerAsset | null> => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Permission Required',
        'Please allow photo library access in Settings to select a brand logo.'
      );
      return null;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });

    if (result.canceled || !result.assets || result.assets.length === 0) {
      return null;
    }
    return result.assets[0];
  };

  const handleUploadCardLogo = async (restaurant: any) => {
    try {
      const asset = await pickImageAsset();
      if (!asset) return;

      setUploadingLogoId(restaurant.id);
      const formData = buildLogoFormData(asset);
      await dispatch(
        uploadRestaurantLogoThunk({ restaurantId: restaurant.id, formData })
      ).unwrap();

      await loadData(false);
      Alert.alert(
        'Logo Updated',
        `Updated logo for '${formatBrandName(restaurant.name, restaurant.slug)}'.`
      );
    } catch (err: any) {
      Alert.alert('Upload Failed', typeof err === 'string' ? err : sanitizeErrorMessage(err));
    } finally {
      setUploadingLogoId(null);
    }
  };

  const handlePickModalLogo = async () => {
    try {
      const asset = await pickImageAsset();
      if (asset) {
        setPickedLogoAsset(asset);
      }
    } catch (err: any) {
      Alert.alert('Image Error', sanitizeErrorMessage(err));
    }
  };

  const openAddModal = () => {
    setEditingRestaurant(null);
    setName('');
    setSlug('');
    setCuisineType('');
    setCity('Lahore');
    setPhone('+92 300 1234567');
    setDeliveryFee('150');
    setMinOrderAmount('500');
    setOpensAt('11:00');
    setClosesAt('23:00');
    setPickedLogoAsset(null);
    setModalVisible(true);
  };

  const openEditModal = (restaurant: any) => {
    setEditingRestaurant(restaurant);
    setName(formatBrandName(restaurant.name, restaurant.slug));
    setSlug(restaurant.slug || '');
    setCuisineType(restaurant.cuisine_type || '');
    setCity(restaurant.city || 'Lahore');
    setPhone(restaurant.phone || '');
    setDeliveryFee(String(restaurant.delivery_fee ?? '150'));
    setMinOrderAmount(String(restaurant.min_order_amount ?? '500'));
    setOpensAt(restaurant.opens_at ? restaurant.opens_at.substring(0, 5) : '11:00');
    setClosesAt(restaurant.closes_at ? restaurant.closes_at.substring(0, 5) : '23:00');
    setPickedLogoAsset(null);
    setModalVisible(true);
  };

  const handleSaveBrand = async () => {
    if (!name.trim() || !cuisineType.trim()) {
      Alert.alert('Validation Error', 'Please enter brand name and cuisine type.');
      return;
    }

    const parsedFee = deliveryFee.trim() === '' ? 0 : Number(deliveryFee.trim());
    if (!Number.isFinite(parsedFee) || parsedFee < 0) {
      Alert.alert('Validation Error', 'Delivery fee must be a non-negative number (0 or greater).');
      return;
    }

    const parsedMinOrder = minOrderAmount.trim() === '' ? 0 : Number(minOrderAmount.trim());
    if (!Number.isFinite(parsedMinOrder) || parsedMinOrder < 0) {
      Alert.alert('Validation Error', 'Minimum order amount must be a non-negative number (0 or greater).');
      return;
    }

    if (!TIME_HH_MM_REGEX.test(opensAt.trim())) {
      Alert.alert('Validation Error', 'Opens At must be in 24h HH:MM format (e.g. 11:00).');
      return;
    }
    if (!TIME_HH_MM_REGEX.test(closesAt.trim())) {
      Alert.alert('Validation Error', 'Closes At must be in 24h HH:MM format (e.g. 23:00).');
      return;
    }

    const payload = {
      name: name.trim(),
      slug:
        slug.trim() ||
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, ''),
      cuisine_type: cuisineType.trim(),
      city: city.trim() || 'Lahore',
      phone: phone.trim(),
      delivery_fee: parsedFee,
      min_order_amount: parsedMinOrder,
      opens_at: normalizeTimeToHHMMSS(opensAt),
      closes_at: normalizeTimeToHHMMSS(closesAt),
      address: `${city.trim() || 'Lahore'}, Pakistan`,
    };

    setIsSubmitting(true);
    try {
      let savedId: number | undefined;
      if (editingRestaurant) {
        const updated = await updateTenantRestaurant(editingRestaurant.id, payload);
        savedId = updated?.id ?? editingRestaurant.id;
      } else {
        const created = await createTenantRestaurant(payload);
        savedId = created?.id ?? created?.data?.id;
      }

      if (pickedLogoAsset && savedId) {
        const formData = buildLogoFormData(pickedLogoAsset);
        await dispatch(
          uploadRestaurantLogoThunk({ restaurantId: savedId, formData })
        ).unwrap();
      }

      setModalVisible(false);
      setPickedLogoAsset(null);
      await loadData(false);
      Alert.alert(
        'Success',
        editingRestaurant
          ? `Brand '${name.trim()}' updated successfully!`
          : `Brand '${name.trim()}' onboarded successfully!`
      );
    } catch (err: any) {
      Alert.alert('Error', typeof err === 'string' ? err : sanitizeErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDeleteBrand = async () => {
    if (!deleteBrandTarget) return;
    const brandName = formatBrandName(deleteBrandTarget.name, deleteBrandTarget.slug);
    setIsBrandActionLoading(true);
    try {
      await deleteTenantRestaurant(deleteBrandTarget.id);
      setDeleteBrandTarget(null);
      await loadData(false);
      Alert.alert('Deleted', `Brand '${brandName}' removed.`);
    } catch (err: any) {
      Alert.alert('Error', sanitizeErrorMessage(err));
    } finally {
      setIsBrandActionLoading(false);
    }
  };

  // Branch Management Modal Handlers
  const openBranchModal = (restaurant: any) => {
    setBranchBrand(restaurant);
    setBranchModalMode('list');
    setEditingBranch(null);
    setDeletingBranch(null);
    setBranchModalVisible(true);
    dispatch(fetchAdminBranchesThunk(restaurant.id));
  };

  const closeBranchModal = () => {
    setBranchModalVisible(false);
    setBranchBrand(null);
    setBranchModalMode('list');
    setEditingBranch(null);
    setDeletingBranch(null);
  };

  const openBranchCreateForm = () => {
    setEditingBranch(null);
    setBranchName('');
    setBranchAddress('');
    setBranchPhone(branchBrand?.phone || '+92 300 0000000');
    setBranchLat('');
    setBranchLng('');
    setBranchIsActive(true);
    setBranchModalMode('form');
  };

  const openBranchEditForm = (branch: BranchData) => {
    setEditingBranch(branch);
    setBranchName(branch.name || '');
    setBranchAddress(branch.address || '');
    setBranchPhone(branch.phone || '');
    setBranchLat(branch.latitude != null ? String(branch.latitude) : '');
    setBranchLng(branch.longitude != null ? String(branch.longitude) : '');
    setBranchIsActive(branch.is_active !== false);
    setBranchModalMode('form');
  };

  const handleToggleBranchActive = async (branch: BranchData) => {
    try {
      await dispatch(
        updateBranchThunk({
          id: branch.id,
          data: { is_active: !branch.is_active },
        })
      ).unwrap();
      loadData(false);
    } catch (err: any) {
      Alert.alert('Update Failed', typeof err === 'string' ? err : sanitizeErrorMessage(err));
    }
  };

  const handleSaveBranch = async () => {
    if (!branchBrand) return;
    const tName = branchName.trim();
    const tAddress = branchAddress.trim();
    const tPhone = branchPhone.trim();

    if (!tName || !tAddress || !tPhone) {
      Alert.alert('Validation Error', 'Branch name, address, and phone number are required.');
      return;
    }

    let parsedLat: number | null = null;
    if (branchLat.trim() !== '') {
      const lat = Number(branchLat.trim());
      if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
        Alert.alert('Validation Error', 'Latitude must be between -90 and 90.');
        return;
      }
      parsedLat = Number(lat.toFixed(6));
    }

    let parsedLng: number | null = null;
    if (branchLng.trim() !== '') {
      const lng = Number(branchLng.trim());
      if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
        Alert.alert('Validation Error', 'Longitude must be between -180 and 180.');
        return;
      }
      parsedLng = Number(lng.toFixed(6));
    }

    try {
      if (editingBranch) {
        await dispatch(
          updateBranchThunk({
            id: editingBranch.id,
            data: {
              name: tName,
              address: tAddress,
              phone: tPhone,
              latitude: parsedLat,
              longitude: parsedLng,
              is_active: branchIsActive,
            },
          })
        ).unwrap();
      } else {
        await dispatch(
          createBranchThunk({
            restaurant: branchBrand.id,
            name: tName,
            address: tAddress,
            phone: tPhone,
            latitude: parsedLat,
            longitude: parsedLng,
            is_active: branchIsActive,
          })
        ).unwrap();
      }

      setBranchModalMode('list');
      setEditingBranch(null);
      await loadData(false);
      dispatch(fetchAdminBranchesThunk(branchBrand.id));
    } catch (err: any) {
      Alert.alert('Branch Save Failed', typeof err === 'string' ? err : sanitizeErrorMessage(err));
    }
  };

  const handleConfirmDeleteBranch = async () => {
    if (!deletingBranch || !branchBrand) return;
    try {
      await dispatch(deleteBranchThunk(deletingBranch.id)).unwrap();
      setDeletingBranch(null);
      setBranchModalMode('list');
      await loadData(false);
      dispatch(fetchAdminBranchesThunk(branchBrand.id));
    } catch (err: any) {
      Alert.alert('Delete Failed', typeof err === 'string' ? err : sanitizeErrorMessage(err));
    }
  };

  const activeBrandsCount = restaurants.filter((r) => r.is_active !== false).length;
  const inactiveBrandsCount = restaurants.filter((r) => r.is_active === false).length;

  const filteredRestaurants = restaurants.filter((r) => {
    const matchesScope = tenantScopeFilter === 'active' ? r.is_active !== false : r.is_active === false;
    if (!matchesScope) return false;
    const term = searchQuery.toLowerCase();
    const displayName = formatBrandName(r.name, r.slug).toLowerCase();
    return (
      displayName.includes(term) ||
      r.name?.toLowerCase().includes(term) ||
      r.slug?.toLowerCase().includes(term) ||
      r.cuisine_type?.toLowerCase().includes(term) ||
      r.city?.toLowerCase().includes(term)
    );
  });

  const existingEditLogoUrl =
    !pickedLogoAsset && editingRestaurant?.logo
      ? getFullImageUrl(editingRestaurant.logo)
      : '';
  const modalPreviewLogoUri = pickedLogoAsset?.uri || existingEditLogoUrl;

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.superAdmin.bg} />

      {/* Header */}
      <View style={styles.header}>
        <View style={{ flex: 1, marginRight: SPACING.sm }}>
          <Text style={styles.title}>Brand Registry</Text>
          <Text style={styles.subtitle} numberOfLines={2}>
            Multi-Tenant Onboarding, Logos & Branch Control
          </Text>
        </View>
        <TouchableOpacity style={[styles.addButton, { flexShrink: 0 }]} onPress={openAddModal}>
          <Text style={styles.addButtonText}>+ Onboard Brand</Text>
        </TouchableOpacity>
      </View>

      {/* Search Input */}
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search brands by name, slug, cuisine..."
          placeholderTextColor={COLORS.superAdmin.muted}
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
      </View>

      {/* Active vs Inactive/Sandbox Filter Tabs */}
      <View style={styles.tenantFilterRow}>
        <TouchableOpacity
          style={[
            styles.tenantFilterChip,
            tenantScopeFilter === 'active' && styles.tenantFilterChipActive,
          ]}
          onPress={() => setTenantScopeFilter('active')}
          activeOpacity={0.8}
        >
          <Text
            style={[
              styles.tenantFilterText,
              tenantScopeFilter === 'active' && styles.tenantFilterTextActive,
            ]}
          >
            ✅ Active Brands ({activeBrandsCount})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.tenantFilterChip,
            tenantScopeFilter === 'inactive' && styles.tenantFilterChipActive,
          ]}
          onPress={() => setTenantScopeFilter('inactive')}
          activeOpacity={0.8}
        >
          <Text
            style={[
              styles.tenantFilterText,
              tenantScopeFilter === 'inactive' && styles.tenantFilterTextActive,
            ]}
          >
            🧪 Inactive & Sandbox ({inactiveBrandsCount})
          </Text>
        </TouchableOpacity>
      </View>

      {/* Brand Roster List */}
      {fetchError && restaurants.length === 0 ? (
        <ErrorState
          title="Brand Registry Sync Notice"
          message={fetchError}
          onRetry={() => loadData(true)}
          retryLabel="Retry Brand Feed"
          themeMode="super"
        />
      ) : isLoading && restaurants.length === 0 ? (
        <LoadingState
          message="Loading Registered Brands..."
          themeMode="super"
        />
      ) : (
        <FlatList
          data={filteredRestaurants}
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
              icon={searchQuery ? '🔍' : '🏢'}
              title={
                searchQuery
                  ? 'No Matching Brands'
                  : tenantScopeFilter === 'inactive'
                  ? 'No Inactive or Sandbox Brands'
                  : 'No Active Brands Onboarded'
              }
              description={
                searchQuery
                  ? `No restaurant brands match "${searchQuery}".`
                  : tenantScopeFilter === 'inactive'
                  ? 'Disabled brands, Phase 2 tenants, and Play Review sandbox stores appear here.'
                  : 'No active restaurant brands found. Tap "+ Onboard Brand" to create the first tenant.'
              }
              themeMode="super"
            />
          }
          renderItem={({ item }) => {
            const displayName = formatBrandName(item.name, item.slug);
            const logoUrl = !brokenLogos[item.id] ? getFullImageUrl(item.logo) : '';
            const branchCount = Array.isArray(item.branches) ? item.branches.length : 0;

            return (
              <Card style={styles.card} themeMode="super">
                <View style={styles.cardHeader}>
                  <TouchableOpacity
                    style={styles.brandBadge}
                    onPress={() => handleUploadCardLogo(item)}
                    activeOpacity={0.8}
                    disabled={uploadingLogoId === item.id}
                  >
                    {uploadingLogoId === item.id ? (
                      <ActivityIndicator size="small" color="#38BDF8" />
                    ) : logoUrl ? (
                      <Image
                        source={{ uri: logoUrl }}
                        style={styles.brandLogoImage}
                        resizeMode="cover"
                        onError={() =>
                          setBrokenLogos((prev) => ({ ...prev, [item.id]: true }))
                        }
                      />
                    ) : (
                      <Ionicons name="storefront-outline" size={20} color="#38BDF8" />
                    )}
                  </TouchableOpacity>
                  <View style={styles.brandInfo}>
                    <Text style={styles.brandTitle} numberOfLines={2}>
                      {displayName}
                    </Text>
                    <Text style={styles.brandSlug} numberOfLines={2}>
                      @{item.slug} • {item.cuisine_type}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.statusPill,
                      {
                        backgroundColor: item.is_active
                          ? 'rgba(16, 185, 129, 0.15)'
                          : 'rgba(239, 68, 68, 0.18)',
                        borderColor: item.is_active ? '#34D399' : '#F87171',
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusText,
                        { color: item.is_active ? '#34D399' : '#FCA5A5' },
                      ]}
                    >
                      {item.is_active ? 'ACTIVE' : 'INACTIVE'}
                    </Text>
                  </View>
                </View>

                <View style={styles.detailsRow}>
                  <Text style={styles.detailText}>📍 {item.city || 'Lahore'}</Text>
                  <Text style={styles.detailText}>📞 {item.phone || 'N/A'}</Text>
                  <Text style={styles.detailText}>🚚 Fee: Rs.{item.delivery_fee}</Text>
                  <Text style={styles.detailText}>
                    🏬 {branchCount} {branchCount === 1 ? 'Branch' : 'Branches'}
                  </Text>
                  {item.opens_at && item.closes_at ? (
                    <Text style={styles.detailText}>
                      🕒 {formatHumanTime(item.opens_at)} - {formatHumanTime(item.closes_at)}
                    </Text>
                  ) : null}
                </View>

                {/* Toggles Row */}
                <View style={styles.toggleRow}>
                  <View style={styles.toggleItem}>
                    <Text style={styles.toggleLabel}>Active Platform Tenant</Text>
                    <Switch
                      value={item.is_active}
                      onValueChange={() => handleToggleActive(item)}
                      trackColor={{ false: '#334155', true: '#10B981' }}
                      thumbColor="#FFF"
                    />
                  </View>

                  <View style={styles.toggleItem}>
                    <Text style={styles.toggleLabel}>Force Closed</Text>
                    <Switch
                      value={item.is_force_closed}
                      onValueChange={() => setForceCloseTarget(item)}
                      trackColor={{ false: '#334155', true: '#EF4444' }}
                      thumbColor="#FFF"
                    />
                  </View>
                </View>

                {/* Action Buttons */}
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    style={styles.branchButton}
                    onPress={() => openBranchModal(item)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.branchButtonText}>📍 Branches ({branchCount})</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.logoButton}
                    onPress={() => handleUploadCardLogo(item)}
                    activeOpacity={0.8}
                    disabled={uploadingLogoId === item.id}
                  >
                    <Text style={styles.logoButtonText}>📷 Logo</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.editButton}
                    onPress={() => openEditModal(item)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.editButtonText}>✏️ Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.deleteButton}
                    onPress={() => setDeleteBrandTarget(item)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.deleteButtonText}>🗑️ Remove</Text>
                  </TouchableOpacity>
                </View>
              </Card>
            );
          }}
        />
      )}

      {/* Onboard / Edit Brand Modal */}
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
                {editingRestaurant ? 'Edit Brand Config' : 'Onboard New Restaurant Brand'}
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
              {/* Logo Picker Row */}
              <Text style={styles.inputLabel}>Brand Logo (Optional)</Text>
              <View style={styles.modalLogoRow}>
                <View style={styles.modalLogoPreviewBox}>
                  {modalPreviewLogoUri ? (
                    <Image
                      source={{ uri: modalPreviewLogoUri }}
                      style={styles.modalLogoImg}
                      resizeMode="cover"
                    />
                  ) : (
                    <Ionicons name="storefront-outline" size={26} color="#38BDF8" />
                  )}
                </View>
                <View style={{ flex: 1, gap: 6 }}>
                  <TouchableOpacity
                    style={styles.pickLogoBtn}
                    onPress={handlePickModalLogo}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.pickLogoBtnText}>
                      {modalPreviewLogoUri ? '📷 Change Logo' : '📷 Choose Logo'}
                    </Text>
                  </TouchableOpacity>
                  {pickedLogoAsset ? (
                    <TouchableOpacity onPress={() => setPickedLogoAsset(null)}>
                      <Text style={styles.clearLogoText}>Clear selected image</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>

              <Text style={styles.inputLabel}>Brand Name</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="e.g. Blue, Jushh PK..."
                placeholderTextColor={COLORS.superAdmin.muted}
                value={name}
                onChangeText={setName}
              />

              <Text style={styles.inputLabel}>Slug (Identifier)</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="e.g. dineatblue, jushhpk"
                placeholderTextColor={COLORS.superAdmin.muted}
                value={slug}
                onChangeText={setSlug}
                autoCapitalize="none"
              />

              <Text style={styles.inputLabel}>Cuisine Type</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="e.g. Desi BBQ & Handi, Fast Food..."
                placeholderTextColor={COLORS.superAdmin.muted}
                value={cuisineType}
                onChangeText={setCuisineType}
              />

              <Text style={styles.inputLabel}>City</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="e.g. Lahore"
                placeholderTextColor={COLORS.superAdmin.muted}
                value={city}
                onChangeText={setCity}
              />

              <Text style={styles.inputLabel}>Contact Phone</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="+92 300 1234567"
                placeholderTextColor={COLORS.superAdmin.muted}
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
              />

              <View style={styles.formRow}>
                <View style={styles.halfInput}>
                  <Text style={styles.inputLabel}>Delivery Fee (Rs)</Text>
                  <TextInput
                    style={styles.modalInput}
                    value={deliveryFee}
                    onChangeText={setDeliveryFee}
                    keyboardType="numeric"
                  />
                </View>
                <View style={styles.halfInput}>
                  <Text style={styles.inputLabel}>Min Order (Rs)</Text>
                  <TextInput
                    style={styles.modalInput}
                    value={minOrderAmount}
                    onChangeText={setMinOrderAmount}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              <View style={styles.formRow}>
                <View style={styles.halfInput}>
                  <Text style={styles.inputLabel}>Opens At (HH:MM)</Text>
                  <TextInput
                    style={styles.modalInput}
                    value={opensAt}
                    onChangeText={setOpensAt}
                    placeholder="11:00"
                    placeholderTextColor={COLORS.superAdmin.muted}
                  />
                </View>
                <View style={styles.halfInput}>
                  <Text style={styles.inputLabel}>Closes At (HH:MM)</Text>
                  <TextInput
                    style={styles.modalInput}
                    value={closesAt}
                    onChangeText={setClosesAt}
                    placeholder="23:00"
                    placeholderTextColor={COLORS.superAdmin.muted}
                  />
                </View>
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
                  onPress={handleSaveBrand}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#FFF" />
                  ) : (
                    <Text style={styles.submitModalText}>
                      {editingRestaurant ? 'Save Changes' : 'Onboard Brand'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Single Multi-Mode Branch Management Modal */}
      <Modal
        visible={branchModalVisible}
        animationType="slide"
        transparent
        onRequestClose={closeBranchModal}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={closeBranchModal}
          />
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <View style={{ flex: 1, marginRight: SPACING.sm }}>
                <Text style={styles.modalTitle} numberOfLines={2}>
                  {branchModalMode === 'form'
                    ? editingBranch
                      ? 'Edit Branch'
                      : 'Add Branch'
                    : branchModalMode === 'confirm_delete'
                    ? 'Delete Branch?'
                    : `${formatBrandName(branchBrand?.name, branchBrand?.slug)} — Branches`}
                </Text>
                <Text style={styles.branchModalSub}>
                  {branchModalMode === 'list'
                    ? 'Manage physical outlets, status & coordinates'
                    : formatBrandName(branchBrand?.name, branchBrand?.slug)}
                </Text>
              </View>
              <TouchableOpacity
                onPress={closeBranchModal}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Text style={styles.modalCloseIcon}>✕</Text>
              </TouchableOpacity>
            </View>

            {branchModalMode === 'list' ? (
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingBottom: SPACING.sm }}
              >
                <TouchableOpacity
                  style={styles.addBranchBtn}
                  onPress={openBranchCreateForm}
                  activeOpacity={0.85}
                >
                  <Text style={styles.addBranchBtnText}>+ Add New Branch</Text>
                </TouchableOpacity>

                {branchesLoading ? (
                  <LoadingState inline message="Loading branches..." themeMode="super" />
                ) : tenantError && branches.length === 0 ? (
                  <ErrorState
                    title="Failed to Load Branches"
                    message={tenantError}
                    onRetry={() => {
                      if (branchBrand) dispatch(fetchAdminBranchesThunk(branchBrand.id));
                    }}
                    retryLabel="Retry"
                    themeMode="super"
                  />
                ) : branches.length === 0 ? (
                  <EmptyState
                    icon="📍"
                    title="No Branches Found"
                    description="Add the first operational branch for this restaurant brand."
                    themeMode="super"
                  />
                ) : (
                  branches.map((b) => (
                    <View key={String(b.id)} style={styles.branchItemCard}>
                      <View style={styles.branchItemTop}>
                        <View style={{ flex: 1, marginRight: SPACING.sm }}>
                          <Text style={styles.branchItemName}>{b.name}</Text>
                          <Text style={styles.branchItemMeta}>📍 {b.address || 'No address'}</Text>
                          <Text style={styles.branchItemMeta}>📞 {b.phone || 'No phone'}</Text>
                          {b.latitude != null && b.longitude != null ? (
                            <Text style={styles.branchItemCoords}>
                              🌐 {b.latitude}, {b.longitude}
                            </Text>
                          ) : null}
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 6 }}>
                          <View
                            style={[
                              styles.branchStatusPill,
                              b.is_active ? styles.branchStatusActive : styles.branchStatusInactive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.branchStatusText,
                                { color: b.is_active ? '#34D399' : '#FCA5A5' },
                              ]}
                            >
                              {b.is_active ? 'ACTIVE' : 'INACTIVE'}
                            </Text>
                          </View>
                          <Switch
                            value={b.is_active}
                            onValueChange={() => handleToggleBranchActive(b)}
                            trackColor={{ false: '#334155', true: '#10B981' }}
                            thumbColor="#FFF"
                          />
                        </View>
                      </View>
                      <View style={styles.branchItemActions}>
                        <TouchableOpacity
                          style={styles.branchEditBtn}
                          onPress={() => openBranchEditForm(b)}
                        >
                          <Text style={styles.branchEditBtnText}>✏️ Edit</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.branchDeleteBtn}
                          onPress={() => {
                            setDeletingBranch(b);
                            setBranchModalMode('confirm_delete');
                          }}
                        >
                          <Text style={styles.branchDeleteBtnText}>🗑️ Delete</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))
                )}
              </ScrollView>
            ) : branchModalMode === 'form' ? (
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingBottom: SPACING.sm }}
              >
                <Text style={styles.inputLabel}>Branch Name *</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="e.g. Gulberg III Branch"
                  placeholderTextColor={COLORS.superAdmin.muted}
                  value={branchName}
                  onChangeText={setBranchName}
                />

                <Text style={styles.inputLabel}>Street Address *</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="e.g. 65, Block D1, Gulberg III, Lahore"
                  placeholderTextColor={COLORS.superAdmin.muted}
                  value={branchAddress}
                  onChangeText={setBranchAddress}
                />

                <Text style={styles.inputLabel}>Contact Phone *</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="e.g. 03212784841"
                  placeholderTextColor={COLORS.superAdmin.muted}
                  value={branchPhone}
                  onChangeText={setBranchPhone}
                  keyboardType="phone-pad"
                />

                <View style={styles.formRow}>
                  <View style={styles.halfInput}>
                    <Text style={styles.inputLabel}>Latitude (Optional)</Text>
                    <TextInput
                      style={styles.modalInput}
                      placeholder="e.g. 31.5204"
                      placeholderTextColor={COLORS.superAdmin.muted}
                      value={branchLat}
                      onChangeText={setBranchLat}
                      keyboardType="numbers-and-punctuation"
                    />
                  </View>
                  <View style={styles.halfInput}>
                    <Text style={styles.inputLabel}>Longitude (Optional)</Text>
                    <TextInput
                      style={styles.modalInput}
                      placeholder="e.g. 74.3587"
                      placeholderTextColor={COLORS.superAdmin.muted}
                      value={branchLng}
                      onChangeText={setBranchLng}
                      keyboardType="numbers-and-punctuation"
                    />
                  </View>
                </View>

                <View style={styles.toggleItem}>
                  <Text style={styles.toggleLabel}>Branch Active & Accepting Orders</Text>
                  <Switch
                    value={branchIsActive}
                    onValueChange={setBranchIsActive}
                    trackColor={{ false: '#334155', true: '#10B981' }}
                    thumbColor="#FFF"
                  />
                </View>

                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={styles.cancelModalButton}
                    onPress={() => {
                      setBranchModalMode('list');
                      setEditingBranch(null);
                    }}
                  >
                    <Text style={styles.cancelModalText}>← Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.submitModalButton}
                    onPress={handleSaveBranch}
                    disabled={isTenantSubmitting}
                  >
                    {isTenantSubmitting ? (
                      <ActivityIndicator color="#FFF" />
                    ) : (
                      <Text style={styles.submitModalText}>
                        {editingBranch ? 'Save Branch' : 'Create Branch'}
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              </ScrollView>
            ) : (
              <View style={styles.branchConfirmBox}>
                <Text style={styles.branchConfirmTitle}>
                  Permanently delete '{deletingBranch?.name}'?
                </Text>
                <Text style={styles.branchConfirmMessage}>
                  This removes the branch outlet from {formatBrandName(branchBrand?.name, branchBrand?.slug)}. Orders linked to this branch will lose active branch routing.
                </Text>
                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={styles.cancelModalButton}
                    onPress={() => {
                      setDeletingBranch(null);
                      setBranchModalMode('list');
                    }}
                    disabled={isTenantSubmitting}
                  >
                    <Text style={styles.cancelModalText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.destructiveConfirmBtn}
                    onPress={handleConfirmDeleteBranch}
                    disabled={isTenantSubmitting}
                  >
                    {isTenantSubmitting ? (
                      <ActivityIndicator color="#FFF" />
                    ) : (
                      <Text style={styles.submitModalText}>Delete Branch</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Confirm Force Close / Reopen Brand */}
      <ConfirmModal
        visible={forceCloseTarget !== null}
        title={
          forceCloseTarget?.is_force_closed
            ? 'Reopen Brand Orders?'
            : 'Force Close Brand?'
        }
        message={
          forceCloseTarget
            ? forceCloseTarget.is_force_closed
              ? `Allow customers to place orders from '${formatBrandName(forceCloseTarget.name, forceCloseTarget.slug)}' again?`
              : `Immediately block customers from ordering from '${formatBrandName(forceCloseTarget.name, forceCloseTarget.slug)}'?`
            : ''
        }
        icon={forceCloseTarget?.is_force_closed ? '✅' : '🛑'}
        confirmLabel={forceCloseTarget?.is_force_closed ? 'Reopen Brand' : 'Force Close'}
        cancelLabel="Cancel"
        isDestructive={!forceCloseTarget?.is_force_closed}
        isLoading={isBrandActionLoading}
        onConfirm={handleConfirmForceClosed}
        onCancel={() => {
          if (!isBrandActionLoading) setForceCloseTarget(null);
        }}
      />

      {/* Confirm Delete Brand */}
      <ConfirmModal
        visible={deleteBrandTarget !== null}
        title="Remove Brand Permanently?"
        message={
          deleteBrandTarget
            ? `Are you sure you want to remove '${formatBrandName(deleteBrandTarget.name, deleteBrandTarget.slug)}'? This deletes all categories and menu items permanently.`
            : ''
        }
        icon="🗑️"
        confirmLabel="Remove Permanently"
        cancelLabel="Cancel"
        isDestructive
        isLoading={isBrandActionLoading}
        onConfirm={handleConfirmDeleteBrand}
        onCancel={() => {
          if (!isBrandActionLoading) setDeleteBrandTarget(null);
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
  searchContainer: {
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.sm,
  },
  tenantFilterRow: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.md,
    gap: SPACING.xs,
    marginBottom: SPACING.sm,
  },
  tenantFilterChip: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.superAdmin.border,
    backgroundColor: COLORS.superAdmin.card,
    alignItems: 'center',
  },
  tenantFilterChipActive: {
    backgroundColor: COLORS.superAdmin.accent,
    borderColor: COLORS.superAdmin.accent,
  },
  tenantFilterText: {
    color: COLORS.superAdmin.muted,
    fontSize: 12,
    fontWeight: '700',
  },
  tenantFilterTextActive: {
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
    marginBottom: SPACING.md,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  brandBadge: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.md,
    backgroundColor: 'rgba(6, 182, 212, 0.15)',
    borderColor: 'rgba(56, 189, 248, 0.35)',
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.sm,
    overflow: 'hidden',
  },
  brandLogoImage: {
    width: '100%',
    height: '100%',
  },
  brandInfo: {
    flex: 1,
    marginRight: SPACING.xs,
  },
  brandTitle: {
    color: COLORS.superAdmin.text,
    fontSize: 16,
    fontWeight: '700',
  },
  brandSlug: {
    color: '#38BDF8',
    fontSize: 12,
    marginTop: 2,
    fontWeight: '600',
  },
  statusPill: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.round,
    flexShrink: 0,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '700',
  },
  detailsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
    backgroundColor: COLORS.superAdmin.bg,
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    marginBottom: SPACING.sm,
  },
  detailText: {
    color: COLORS.superAdmin.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  toggleRow: {
    flexDirection: 'column',
    gap: SPACING.xs,
    marginBottom: SPACING.md,
  },
  toggleItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.superAdmin.bg,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: RADIUS.sm,
    justifyContent: 'space-between',
    marginBottom: SPACING.xs,
  },
  toggleLabel: {
    color: COLORS.superAdmin.text,
    fontSize: 12,
    fontWeight: '600',
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  branchButton: {
    flexGrow: 1,
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderColor: '#10B981',
    borderWidth: 1,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
  },
  branchButtonText: {
    color: '#34D399',
    fontSize: 12,
    fontWeight: 'bold',
  },
  logoButton: {
    backgroundColor: 'rgba(6, 182, 212, 0.14)',
    borderColor: '#06B6D4',
    borderWidth: 1,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
  },
  logoButtonText: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: 'bold',
  },
  editButton: {
    flexGrow: 1,
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
    borderColor: '#3B82F6',
    borderWidth: 1,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
  },
  editButtonText: {
    color: '#60A5FA',
    fontSize: 12,
    fontWeight: 'bold',
  },
  deleteButton: {
    flexGrow: 1,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderColor: COLORS.danger,
    borderWidth: 1,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
  },
  deleteButtonText: {
    color: '#FCA5A5',
    fontSize: 12,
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
  modalTitle: {
    color: COLORS.superAdmin.text,
    fontSize: 18,
    fontWeight: 'bold',
    flex: 1,
  },
  branchModalSub: {
    color: COLORS.superAdmin.muted,
    fontSize: 12,
    marginTop: 2,
  },
  modalCloseIcon: {
    color: COLORS.superAdmin.textSecondary,
    fontSize: 18,
    fontWeight: 'bold',
    padding: 4,
  },
  modalLogoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  modalLogoPreviewBox: {
    width: 56,
    height: 56,
    borderRadius: RADIUS.md,
    backgroundColor: 'rgba(6, 182, 212, 0.15)',
    borderColor: 'rgba(56, 189, 248, 0.35)',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  modalLogoImg: {
    width: '100%',
    height: '100%',
  },
  pickLogoBtn: {
    backgroundColor: 'rgba(59, 130, 246, 0.18)',
    borderColor: '#60A5FA',
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingVertical: 8,
    paddingHorizontal: SPACING.md,
    alignSelf: 'flex-start',
  },
  pickLogoBtnText: {
    color: '#93C5FD',
    fontSize: 12,
    fontWeight: '700',
  },
  clearLogoText: {
    color: '#FCA5A5',
    fontSize: 11,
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
  formRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  halfInput: {
    flex: 1,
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
  destructiveConfirmBtn: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.danger,
  },
  submitModalText: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  addBranchBtn: {
    backgroundColor: COLORS.superAdmin.accent,
    borderRadius: RADIUS.sm,
    paddingVertical: SPACING.sm,
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  addBranchBtnText: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '700',
  },
  branchItemCard: {
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  branchItemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: SPACING.xs,
  },
  branchItemName: {
    color: COLORS.superAdmin.text,
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 2,
  },
  branchItemMeta: {
    color: COLORS.superAdmin.textSecondary,
    fontSize: 12,
    marginTop: 1,
  },
  branchItemCoords: {
    color: COLORS.superAdmin.muted,
    fontSize: 11,
    marginTop: 2,
  },
  branchStatusPill: {
    borderWidth: 1,
    borderRadius: RADIUS.round,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  branchStatusActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderColor: '#34D399',
  },
  branchStatusInactive: {
    backgroundColor: 'rgba(239, 68, 68, 0.16)',
    borderColor: '#F87171',
  },
  branchStatusText: {
    fontSize: 10,
    fontWeight: '700',
  },
  branchItemActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.superAdmin.border,
    paddingTop: SPACING.xs,
    marginTop: SPACING.xs,
  },
  branchEditBtn: {
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
    borderColor: '#60A5FA',
    borderWidth: 1,
    borderRadius: RADIUS.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 5,
  },
  branchEditBtnText: {
    color: '#93C5FD',
    fontSize: 11,
    fontWeight: '700',
  },
  branchDeleteBtn: {
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderColor: '#F87171',
    borderWidth: 1,
    borderRadius: RADIUS.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 5,
  },
  branchDeleteBtnText: {
    color: '#FCA5A5',
    fontSize: 11,
    fontWeight: '700',
  },
  branchConfirmBox: {
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    padding: SPACING.md,
  },
  branchConfirmTitle: {
    color: COLORS.superAdmin.text,
    fontSize: 15,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  branchConfirmMessage: {
    color: COLORS.superAdmin.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
});
