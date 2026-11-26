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
  ScrollView,
  Switch,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, RADIUS } from '../../theme';
import { useAppDispatch, useAppSelector } from '../../store';
import {
  fetchManagersThunk,
  createManagerThunk,
  updateManagerThunk,
  deleteManagerThunk,
  changeManagerPasswordThunk,
} from '../../store/tenantSlice';
import {
  fetchRestaurants,
  fetchAdminBranches,
  StaffManager,
  BranchData,
  UpdateManagerPayload,
  sanitizeErrorMessage,
} from '../../services/api';
import { Card, ConfirmModal, LoadingState, ErrorState, EmptyState } from '../../components/ui';

const formatBrandName = (name?: string | null, slug?: string | null): string => {
  if (slug === 'dineatblue' || /dine\s*at\s*blue/i.test(name || '')) return 'Blue';
  return name || 'Brand';
};

export const ManagerManagementScreen = () => {
  const dispatch = useAppDispatch();
  const { managers, isLoading, isRefreshing, isSubmitting, error } = useAppSelector(
    (state) => state.tenant
  );
  const currentUser = useAppSelector((state) => state.auth.user);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [restaurantsError, setRestaurantsError] = useState<string | null>(null);

  // Create Manager Modal State
  const [createModalVisible, setCreateModalVisible] = useState(false);
  const [selectedRestId, setSelectedRestId] = useState<number>(0);
  const [selectedBranchId, setSelectedBranchId] = useState<number>(0);
  const [createBranches, setCreateBranches] = useState<BranchData[]>([]);
  const [createBranchesLoading, setCreateBranchesLoading] = useState(false);
  const [createBranchesError, setCreateBranchesError] = useState<string | null>(null);
  const [notificationEmail, setNotificationEmail] = useState('');
  const [customPassword, setCustomPassword] = useState('');
  const [showCreatePassword, setShowCreatePassword] = useState(false);

  // Edit Manager Modal State
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editTargetManager, setEditTargetManager] = useState<StaffManager | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRestId, setEditRestId] = useState<number>(0);
  const [editBranchId, setEditBranchId] = useState<number | null>(null);
  const [editIsActive, setEditIsActive] = useState(true);
  const [editBranches, setEditBranches] = useState<BranchData[]>([]);
  const [editBranchesLoading, setEditBranchesLoading] = useState(false);
  const [editBranchesError, setEditBranchesError] = useState<string | null>(null);

  // Password Reset Modal State
  const [resetModalVisible, setResetModalVisible] = useState(false);
  const [resetTargetManager, setResetTargetManager] = useState<StaffManager | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);

  // Credentials Output Modal State
  const [credentialsModalVisible, setCredentialsModalVisible] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<{
    username: string;
    password?: string;
    restaurant: string;
    branch: string;
  } | null>(null);

  // Confirm Modals State (Disable/Enable, Delete, 409 Conflict -> Disable Instead)
  const [toggleTarget, setToggleTarget] = useState<StaffManager | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StaffManager | null>(null);
  const [conflictDisableTarget, setConflictDisableTarget] = useState<{
    manager: StaffManager;
    message: string;
  } | null>(null);

  const loadRestaurantsList = useCallback(async () => {
    setRestaurantsError(null);
    try {
      const res = await fetchRestaurants();
      const list = Array.isArray(res) ? res : res?.results || [];
      const normalized = list.map((r: any) => ({
        ...r,
        name: formatBrandName(r.name, r.slug),
      }));
      setRestaurants(normalized);
      if (normalized.length > 0) {
        setSelectedRestId((prev) => (prev && normalized.some((r: any) => r.id === prev) ? prev : normalized[0].id));
      }
    } catch (err: any) {
      setRestaurantsError(sanitizeErrorMessage(err));
    }
  }, []);

  const loadBranchesForCreate = useCallback(async (restId: number) => {
    if (!restId) {
      setCreateBranches([]);
      setSelectedBranchId(0);
      return;
    }
    setCreateBranchesLoading(true);
    setCreateBranchesError(null);
    try {
      const bList = await fetchAdminBranches(restId);
      setCreateBranches(bList);
      if (bList.length > 0) {
        setSelectedBranchId((prev) => (prev && bList.some((b) => b.id === prev) ? prev : bList[0].id));
      } else {
        setSelectedBranchId(0);
      }
    } catch (err: any) {
      setCreateBranches([]);
      setSelectedBranchId(0);
      setCreateBranchesError(sanitizeErrorMessage(err));
    } finally {
      setCreateBranchesLoading(false);
    }
  }, []);

  const loadBranchesForEdit = useCallback(async (restId: number, preferredBranchId?: number | null) => {
    if (!restId) {
      setEditBranches([]);
      return;
    }
    setEditBranchesLoading(true);
    setEditBranchesError(null);
    try {
      const bList = await fetchAdminBranches(restId);
      setEditBranches(bList);
      if (preferredBranchId !== undefined) {
        setEditBranchId(preferredBranchId);
      }
    } catch (err: any) {
      setEditBranches([]);
      setEditBranchesError(sanitizeErrorMessage(err));
    } finally {
      setEditBranchesLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      dispatch(fetchManagersThunk());
      loadRestaurantsList();
    }, [dispatch, loadRestaurantsList])
  );

  // Load branches when selected restaurant changes in Create modal
  useEffect(() => {
    if (selectedRestId) {
      loadBranchesForCreate(selectedRestId);
    }
  }, [selectedRestId, loadBranchesForCreate]);

  const handleRefresh = () => {
    dispatch(fetchManagersThunk({ isRefresh: true }));
    loadRestaurantsList();
    if (selectedRestId) loadBranchesForCreate(selectedRestId);
  };

  const handleOpenCreateModal = () => {
    setNotificationEmail('');
    setCustomPassword('');
    setShowCreatePassword(false);
    setCreateModalVisible(true);
    loadRestaurantsList();
    if (selectedRestId) loadBranchesForCreate(selectedRestId);
  };

  const handleCreateManager = async () => {
    if (!selectedRestId || !selectedBranchId || !notificationEmail.trim()) {
      Alert.alert('Validation Error', 'Please select restaurant, branch, and enter notification email.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(notificationEmail.trim())) {
      Alert.alert('Validation Error', 'Please enter a valid email address.');
      return;
    }

    if (customPassword.trim() && customPassword.trim().length < 8) {
      Alert.alert('Validation Error', 'Password must be at least 8 characters long.');
      return;
    }

    try {
      const res = await dispatch(
        createManagerThunk({
          restaurant_id: selectedRestId,
          branch_id: selectedBranchId,
          notification_email: notificationEmail.trim(),
          password: customPassword.trim() || undefined,
        })
      ).unwrap();

      setCreateModalVisible(false);
      setCreatedCredentials({
        username: res.username,
        password: res.password,
        restaurant: formatBrandName(res.restaurant),
        branch: res.branch,
      });
      setCredentialsModalVisible(true);
      dispatch(fetchManagersThunk({ isRefresh: true }));
    } catch (err: any) {
      Alert.alert('Creation Failed', typeof err === 'string' ? err : err?.message || 'Failed to create manager');
    }
  };

  const handleOpenEditModal = (manager: StaffManager) => {
    setEditTargetManager(manager);
    setEditUsername(manager.username || '');
    setEditEmail(manager.email || manager.notification_email || '');
    setEditRestId(manager.restaurant_id);
    setEditBranchId(manager.branch_id ?? null);
    setEditIsActive(manager.is_active !== false);
    setEditModalVisible(true);
    loadRestaurantsList();
    loadBranchesForEdit(manager.restaurant_id, manager.branch_id ?? null);
  };

  const handleEditBrandChange = (restId: number) => {
    setEditRestId(restId);
    setEditBranchId(null);
    loadBranchesForEdit(restId, null);
  };

  const handleSaveEditManager = async () => {
    if (!editTargetManager) return;
    const trimmedUsername = editUsername.trim();
    const trimmedEmail = editEmail.trim();

    if (!trimmedUsername) {
      Alert.alert('Validation Error', 'Username cannot be empty.');
      return;
    }
    if (trimmedEmail) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(trimmedEmail)) {
        Alert.alert('Validation Error', 'Please enter a valid email address.');
        return;
      }
    }
    if (!editRestId) {
      Alert.alert('Validation Error', 'Please select a restaurant brand.');
      return;
    }

    const isSelf = currentUser?.id === editTargetManager.id;
    const payload: UpdateManagerPayload = {
      username: trimmedUsername,
      email: trimmedEmail,
      notification_email: trimmedEmail,
      restaurant_id: editRestId,
      branch_id: editBranchId,
      is_active: isSelf ? true : editIsActive,
    };

    try {
      await dispatch(
        updateManagerThunk({
          managerId: editTargetManager.id,
          data: payload,
        })
      ).unwrap();
      setEditModalVisible(false);
      setEditTargetManager(null);
      dispatch(fetchManagersThunk({ isRefresh: true }));
      Alert.alert('Updated', `Manager '${trimmedUsername}' updated successfully!`);
    } catch (err: any) {
      Alert.alert('Update Failed', typeof err === 'string' ? err : err?.message || 'Failed to update manager');
    }
  };

  const handleRequestToggleActive = (manager: StaffManager) => {
    if (currentUser?.id === manager.id) {
      Alert.alert('Action Blocked', 'You cannot disable your own active admin account.');
      return;
    }
    setToggleTarget(manager);
  };

  const handleConfirmToggleActive = async () => {
    if (!toggleTarget) return;
    const nextActive = toggleTarget.is_active === false;
    const username = toggleTarget.username;
    try {
      await dispatch(
        updateManagerThunk({
          managerId: toggleTarget.id,
          data: { is_active: nextActive },
        })
      ).unwrap();
      setToggleTarget(null);
      Alert.alert(
        nextActive ? 'Account Enabled' : 'Account Disabled',
        `Manager '${username}' is now ${nextActive ? 'active' : 'disabled'}.`
      );
    } catch (err: any) {
      Alert.alert('Status Change Failed', typeof err === 'string' ? err : err?.message || 'Failed to update status');
    }
  };

  const handleRequestDelete = (manager: StaffManager) => {
    if (currentUser?.id === manager.id) {
      Alert.alert('Action Blocked', 'You cannot delete your own active admin account.');
      return;
    }
    setDeleteTarget(manager);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    try {
      await dispatch(deleteManagerThunk(target.id)).unwrap();
      setDeleteTarget(null);
      Alert.alert('Deleted', `Manager '${target.username}' deleted successfully.`);
    } catch (err: any) {
      const msg =
        typeof err === 'string'
          ? err
          : err?.response?.data?.error || err?.message || 'Failed to delete manager';
      const is409 =
        err?.response?.status === 409 ||
        /linked financial|cannot be deleted|financial or audit|disable the account instead/i.test(msg);

      setDeleteTarget(null);
      if (is409) {
        setConflictDisableTarget({
          manager: target,
          message: msg,
        });
      } else {
        Alert.alert('Delete Failed', msg);
      }
    }
  };

  const handleConfirmConflictDisable = async () => {
    if (!conflictDisableTarget) return;
    const target = conflictDisableTarget.manager;
    try {
      await dispatch(
        updateManagerThunk({
          managerId: target.id,
          data: { is_active: false },
        })
      ).unwrap();
      setConflictDisableTarget(null);
      Alert.alert(
        'Account Disabled',
        `Manager '${target.username}' has been disabled and its active sessions revoked.`
      );
    } catch (err: any) {
      Alert.alert('Disable Failed', typeof err === 'string' ? err : err?.message || 'Could not disable manager.');
    }
  };

  const handleOpenResetModal = (manager: StaffManager) => {
    setResetTargetManager(manager);
    setNewPassword('');
    setShowResetPassword(false);
    setResetModalVisible(true);
  };

  const handleConfirmPasswordReset = async () => {
    if (!resetTargetManager) return;
    if (!newPassword.trim()) {
      Alert.alert('Validation Error', 'Please enter a new password.');
      return;
    }

    if (newPassword.trim().length < 8) {
      Alert.alert('Validation Error', 'New password must be at least 8 characters long.');
      return;
    }

    try {
      await dispatch(
        changeManagerPasswordThunk({
          managerId: resetTargetManager.id,
          password: newPassword.trim(),
        })
      ).unwrap();

      Alert.alert('Success', `Password for '${resetTargetManager.username}' updated successfully!`);
      setResetModalVisible(false);
      setResetTargetManager(null);
    } catch (err: any) {
      Alert.alert('Reset Failed', typeof err === 'string' ? err : err?.message || 'Failed to reset password');
    }
  };

  const filteredManagers = managers.filter((m) => {
    const term = searchQuery.toLowerCase();
    return (
      m.username?.toLowerCase().includes(term) ||
      m.restaurant_name?.toLowerCase().includes(term) ||
      m.branch_name?.toLowerCase().includes(term) ||
      m.notification_email?.toLowerCase().includes(term) ||
      m.email?.toLowerCase().includes(term)
    );
  });

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.superAdmin.bg} />

      {/* Header */}
      <View style={styles.header}>
        <View style={{ flex: 1, marginRight: SPACING.sm }}>
          <Text style={styles.title}>Manager Accounts</Text>
          <Text style={styles.subtitle} numberOfLines={2}>
            Branch Manager Provisioning & Access Control
          </Text>
        </View>
        <TouchableOpacity style={[styles.addButton, { flexShrink: 0 }]} onPress={handleOpenCreateModal}>
          <Text style={styles.addButtonText}>+ Provision Account</Text>
        </TouchableOpacity>
      </View>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search by username, brand, branch, email..."
          placeholderTextColor={COLORS.superAdmin.muted}
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
      </View>

      {/* Roster List */}
      {error && managers.length === 0 ? (
        <ErrorState
          title="Staff Roster Sync Notice"
          message={error}
          onRetry={handleRefresh}
          retryLabel="Retry Staff Feed"
          themeMode="super"
        />
      ) : isLoading && managers.length === 0 ? (
        <LoadingState
          message="Loading Staff Managers..."
          themeMode="super"
        />
      ) : (
        <FlatList
          data={filteredManagers}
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
              icon={searchQuery ? '🔍' : '🔐'}
              title={searchQuery ? 'No Matching Managers' : 'No Managers Registered'}
              description={
                searchQuery
                  ? `No branch managers match "${searchQuery}".`
                  : 'No branch managers have been registered yet. Tap "+ Provision Account" to grant branch access.'
              }
              themeMode="super"
            />
          }
          renderItem={({ item }) => {
            const isBrandMgr = item.branch_id === null || item.role === 'brand_manager';
            const branchDisplay = isBrandMgr
              ? 'Brand-Wide (All Branches)'
              : item.branch_name || 'Assigned Branch';
            const brandDisplay = formatBrandName(item.restaurant_name);
            const isActive = item.is_active !== false;
            const isSelf = currentUser?.id === item.id;

            return (
              <Card style={styles.card} themeMode="super">
                <View style={styles.cardHeader}>
                  <View style={styles.avatarBadge}>
                    <Text style={styles.avatarIcon}>🔐</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.userInfo}
                    onPress={() =>
                      Alert.alert(
                        'Manager Account Details',
                        `Username: ${item.username}\nBrand: ${brandDisplay}\nBranch: ${branchDisplay}\nRole: ${
                          isBrandMgr ? 'Brand Manager' : 'Branch Manager'
                        }\nStatus: ${isActive ? 'Active' : 'Disabled'}\nEmail: ${
                          item.notification_email || item.email || 'N/A'
                        }`
                      )
                    }
                    activeOpacity={0.7}
                  >
                    <Text style={styles.userName} numberOfLines={2}>
                      {item.username}
                    </Text>
                    <Text style={styles.userSub} numberOfLines={2}>
                      {brandDisplay} • {branchDisplay}
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.badgesWrapRow}>
                  <View style={[styles.roleBadge, isBrandMgr && styles.roleBadgeBrand]}>
                    <Text style={[styles.roleBadgeText, isBrandMgr && styles.roleBadgeTextBrand]}>
                      {isBrandMgr ? 'BRAND MGR' : 'BRANCH MGR'}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.accountStatusPill,
                      isActive ? styles.accountStatusActive : styles.accountStatusDisabled,
                    ]}
                  >
                    <Text
                      style={[
                        styles.accountStatusText,
                        isActive ? styles.accountStatusTextActive : styles.accountStatusTextDisabled,
                      ]}
                    >
                      {isActive ? '● ACTIVE' : '○ DISABLED'}
                    </Text>
                  </View>

                  {isSelf ? (
                    <View style={styles.selfBadge}>
                      <Text style={styles.selfBadgeText}>CURRENT SESSION</Text>
                    </View>
                  ) : null}
                </View>

                <View style={styles.detailsBox}>
                  <Text style={styles.detailText}>
                    📧 Email: {item.notification_email || item.email || 'Not set'}
                  </Text>
                  <View style={styles.passwordStatusRow}>
                    <Text style={styles.detailLabel}>Security:</Text>
                    <View
                      style={[
                        styles.statusBadge,
                        item.must_change_password
                          ? styles.statusBadgeWarning
                          : styles.statusBadgeSuccess,
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusBadgeText,
                          item.must_change_password
                            ? styles.statusTextWarning
                            : styles.statusTextSuccess,
                        ]}
                      >
                        {item.must_change_password
                          ? '⚠️ Password Reset Pending'
                          : '🔒 Password Active & Set'}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.actionRow}>
                  <TouchableOpacity
                    style={styles.editButton}
                    onPress={() => handleOpenEditModal(item)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.editButtonText}>✏️ Edit</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.resetButton}
                    onPress={() => handleOpenResetModal(item)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.resetButtonText}>🔑 Reset</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      isActive ? styles.disableButton : styles.enableButton,
                      isSelf && styles.actionDisabled,
                    ]}
                    onPress={() => handleRequestToggleActive(item)}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={
                        isActive ? styles.disableButtonText : styles.enableButtonText
                      }
                    >
                      {isActive ? '⏸ Disable' : '▶ Enable'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.deleteButton, isSelf && styles.actionDisabled]}
                    onPress={() => handleRequestDelete(item)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.deleteButtonText}>🗑️ Delete</Text>
                  </TouchableOpacity>
                </View>
              </Card>
            );
          }}
        />
      )}

      {/* Create Manager Modal */}
      <Modal
        visible={createModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setCreateModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setCreateModalVisible(false)}
          />
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <View style={{ flex: 1, marginRight: SPACING.sm }}>
                <Text style={styles.modalTitle}>Provision Branch Manager Account</Text>
                <Text style={styles.modalSubtitle}>
                  Generates formatted username manager_&#123;slug&#125;_&#123;branch&#125;
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setCreateModalVisible(false)}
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
              <Text style={styles.inputLabel}>Select Restaurant Brand</Text>
              {restaurantsError ? (
                <View style={styles.inlineAlertRow}>
                  <Text style={styles.inlineAlertText}>{restaurantsError}</Text>
                  <TouchableOpacity style={styles.retryChip} onPress={loadRestaurantsList}>
                    <Text style={styles.retryChipText}>Retry</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
              <View style={styles.pickerContainer}>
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

              <Text style={styles.inputLabel}>Select Branch</Text>
              {createBranchesLoading ? (
                <ActivityIndicator color={COLORS.superAdmin.accent} size="small" style={{ marginVertical: 8 }} />
              ) : createBranchesError ? (
                <View style={styles.inlineAlertRow}>
                  <Text style={styles.inlineAlertText}>{createBranchesError}</Text>
                  <TouchableOpacity
                    style={styles.retryChip}
                    onPress={() => loadBranchesForCreate(selectedRestId)}
                  >
                    <Text style={styles.retryChipText}>Retry</Text>
                  </TouchableOpacity>
                </View>
              ) : createBranches.length === 0 ? (
                <Text style={styles.emptyBranchNote}>
                  No branches found for this brand. Create a branch in Brand Registry first.
                </Text>
              ) : (
                <View style={styles.pickerContainer}>
                  {createBranches.map((b) => (
                    <TouchableOpacity
                      key={b.id}
                      style={[
                        styles.pickerOption,
                        selectedBranchId === b.id && styles.pickerOptionActive,
                      ]}
                      onPress={() => setSelectedBranchId(b.id)}
                    >
                      <Text
                        style={[
                          styles.pickerOptionText,
                          selectedBranchId === b.id && styles.pickerOptionTextActive,
                        ]}
                      >
                        {b.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <Text style={styles.inputLabel}>Notification Email</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="manager@getfoodpk.com"
                placeholderTextColor={COLORS.superAdmin.muted}
                value={notificationEmail}
                onChangeText={setNotificationEmail}
                keyboardType="email-address"
                autoCapitalize="none"
              />

              <Text style={styles.inputLabel}>Custom Password (Optional, min 8 chars)</Text>
              <View style={styles.passwordInputWrap}>
                <TextInput
                  style={styles.passwordInputField}
                  placeholder="Leave blank to auto-generate (or min 8 chars)"
                  placeholderTextColor={COLORS.superAdmin.muted}
                  value={customPassword}
                  onChangeText={setCustomPassword}
                  secureTextEntry={!showCreatePassword}
                />
                <TouchableOpacity
                  style={styles.eyeBtn}
                  onPress={() => setShowCreatePassword((v) => !v)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons
                    name={showCreatePassword ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color={COLORS.superAdmin.textSecondary}
                  />
                </TouchableOpacity>
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.cancelModalButton}
                  onPress={() => setCreateModalVisible(false)}
                >
                  <Text style={styles.cancelModalText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.submitModalButton}
                  onPress={handleCreateManager}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#FFF" />
                  ) : (
                    <Text style={styles.submitModalText}>Provision Account</Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Edit Manager Modal */}
      <Modal
        visible={editModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setEditModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setEditModalVisible(false)}
          />
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <View style={{ flex: 1, marginRight: SPACING.sm }}>
                <Text style={styles.modalTitle}>Edit Manager Account</Text>
                <Text style={styles.modalSubtitle}>
                  Update credentials, brand/branch scope, or access status
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setEditModalVisible(false)}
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
              <Text style={styles.inputLabel}>Username *</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="manager_brand_branch"
                placeholderTextColor={COLORS.superAdmin.muted}
                value={editUsername}
                onChangeText={setEditUsername}
                autoCapitalize="none"
              />

              <Text style={styles.inputLabel}>Notification / Account Email</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="manager@getfoodpk.com"
                placeholderTextColor={COLORS.superAdmin.muted}
                value={editEmail}
                onChangeText={setEditEmail}
                keyboardType="email-address"
                autoCapitalize="none"
              />

              <Text style={styles.inputLabel}>Assigned Restaurant Brand</Text>
              <View style={styles.pickerContainer}>
                {restaurants.map((r) => (
                  <TouchableOpacity
                    key={r.id}
                    style={[
                      styles.pickerOption,
                      editRestId === r.id && styles.pickerOptionActive,
                    ]}
                    onPress={() => handleEditBrandChange(r.id)}
                  >
                    <Text
                      style={[
                        styles.pickerOptionText,
                        editRestId === r.id && styles.pickerOptionTextActive,
                      ]}
                    >
                      {formatBrandName(r.name, r.slug)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.inputLabel}>Assigned Branch Scope</Text>
              {editBranchesLoading ? (
                <ActivityIndicator color={COLORS.superAdmin.accent} size="small" style={{ marginVertical: 8 }} />
              ) : editBranchesError ? (
                <View style={styles.inlineAlertRow}>
                  <Text style={styles.inlineAlertText}>{editBranchesError}</Text>
                  <TouchableOpacity
                    style={styles.retryChip}
                    onPress={() => loadBranchesForEdit(editRestId)}
                  >
                    <Text style={styles.retryChipText}>Retry</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.pickerContainer}>
                  <TouchableOpacity
                    style={[
                      styles.pickerOption,
                      editBranchId === null && styles.pickerOptionActive,
                    ]}
                    onPress={() => setEditBranchId(null)}
                  >
                    <Text
                      style={[
                        styles.pickerOptionText,
                        editBranchId === null && styles.pickerOptionTextActive,
                      ]}
                    >
                      Brand-Wide (All Branches)
                    </Text>
                  </TouchableOpacity>
                  {editBranches.map((b) => (
                    <TouchableOpacity
                      key={b.id}
                      style={[
                        styles.pickerOption,
                        editBranchId === b.id && styles.pickerOptionActive,
                      ]}
                      onPress={() => setEditBranchId(b.id)}
                    >
                      <Text
                        style={[
                          styles.pickerOptionText,
                          editBranchId === b.id && styles.pickerOptionTextActive,
                        ]}
                      >
                        {b.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <View style={styles.switchRowBox}>
                <View style={{ flex: 1, marginRight: SPACING.sm }}>
                  <Text style={styles.switchRowTitle}>Account Active</Text>
                  <Text style={styles.switchRowSub}>
                    {currentUser?.id === editTargetManager?.id
                      ? 'Your active session cannot be disabled.'
                      : 'Disabling revokes active login tokens immediately.'}
                  </Text>
                </View>
                <Switch
                  value={currentUser?.id === editTargetManager?.id ? true : editIsActive}
                  onValueChange={(v) => {
                    if (currentUser?.id !== editTargetManager?.id) {
                      setEditIsActive(v);
                    }
                  }}
                  disabled={currentUser?.id === editTargetManager?.id}
                  trackColor={{ false: '#334155', true: '#10B981' }}
                  thumbColor="#FFF"
                />
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.cancelModalButton}
                  onPress={() => setEditModalVisible(false)}
                >
                  <Text style={styles.cancelModalText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.submitModalButton}
                  onPress={handleSaveEditManager}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#FFF" />
                  ) : (
                    <Text style={styles.submitModalText}>Save Changes</Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        visible={resetModalVisible}
        animationType="fade"
        transparent
        onRequestClose={() => setResetModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setResetModalVisible(false)}
          />
          <View style={styles.modalCard}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.modalHeaderRow}>
                <View style={{ flex: 1, marginRight: SPACING.sm }}>
                  <Text style={styles.modalTitle}>Reset Manager Password</Text>
                  <Text style={styles.modalSubtitle}>
                    User: {resetTargetManager?.username} ({formatBrandName(resetTargetManager?.restaurant_name)})
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setResetModalVisible(false)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Text style={styles.modalCloseIcon}>✕</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.inputLabel}>New Password (min 8 characters)</Text>
              <View style={styles.passwordInputWrap}>
                <TextInput
                  style={styles.passwordInputField}
                  placeholder="Enter new secure password (min 8 chars)"
                  placeholderTextColor={COLORS.superAdmin.muted}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  secureTextEntry={!showResetPassword}
                />
                <TouchableOpacity
                  style={styles.eyeBtn}
                  onPress={() => setShowResetPassword((v) => !v)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons
                    name={showResetPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color={COLORS.superAdmin.textSecondary}
                  />
                </TouchableOpacity>
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.cancelModalButton}
                  onPress={() => setResetModalVisible(false)}
                >
                  <Text style={styles.cancelModalText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.submitModalButton}
                  onPress={handleConfirmPasswordReset}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#FFF" />
                  ) : (
                    <Text style={styles.submitModalText}>Update Password</Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Credentials Output Modal */}
      <Modal
        visible={credentialsModalVisible}
        animationType="fade"
        transparent
        onRequestClose={() => setCredentialsModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setCredentialsModalVisible(false)}
          />
          <View style={styles.modalCard}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.modalHeaderRow}>
                <View style={{ flex: 1, marginRight: SPACING.sm }}>
                  <Text style={styles.modalTitle}>🎉 Account Provisioned!</Text>
                  <Text style={styles.modalSubtitle}>
                    Save these login credentials — the password will not be shown again.
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setCredentialsModalVisible(false)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Text style={styles.modalCloseIcon}>✕</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.credBox}>
                <Text style={styles.credText}>
                  Username: <Text style={styles.credValue}>{createdCredentials?.username}</Text>
                </Text>
                <Text style={styles.credText}>
                  Password: <Text style={styles.credValue}>{createdCredentials?.password}</Text>
                </Text>
                <Text style={styles.credText}>
                  Brand: <Text style={styles.credValue}>{createdCredentials?.restaurant}</Text>
                </Text>
                <Text style={styles.credText}>
                  Branch: <Text style={styles.credValue}>{createdCredentials?.branch}</Text>
                </Text>
              </View>

              <TouchableOpacity
                style={[styles.submitModalButton, { width: '100%', alignItems: 'center' }]}
                onPress={() => setCredentialsModalVisible(false)}
              >
                <Text style={styles.submitModalText}>Done & Dismiss</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Confirm Disable / Enable Modal */}
      <ConfirmModal
        visible={toggleTarget !== null}
        title={
          toggleTarget?.is_active === false ? 'Enable Manager Account?' : 'Disable Manager Account?'
        }
        message={
          toggleTarget
            ? toggleTarget.is_active === false
              ? `Restore login access for '${toggleTarget.username}'?`
              : `Disable '${toggleTarget.username}'? All active refresh tokens will be revoked immediately.`
            : ''
        }
        icon={toggleTarget?.is_active === false ? '▶' : '⏸'}
        confirmLabel={toggleTarget?.is_active === false ? 'Enable Account' : 'Disable Account'}
        cancelLabel="Cancel"
        isDestructive={toggleTarget?.is_active !== false}
        isLoading={isSubmitting}
        onConfirm={handleConfirmToggleActive}
        onCancel={() => {
          if (!isSubmitting) setToggleTarget(null);
        }}
      />

      {/* Confirm Delete Modal */}
      <ConfirmModal
        visible={deleteTarget !== null}
        title="Delete Manager Account?"
        message={
          deleteTarget
            ? `Are you sure you want to permanently delete '${deleteTarget.username}'? Accounts linked to financial or audit records cannot be deleted.`
            : ''
        }
        icon="🗑️"
        confirmLabel="Delete Manager"
        cancelLabel="Cancel"
        isDestructive
        isLoading={isSubmitting}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!isSubmitting) setDeleteTarget(null);
        }}
      />

      {/* 409 Conflict -> Graceful Disable Prompt */}
      <ConfirmModal
        visible={conflictDisableTarget !== null}
        title="Cannot Delete — Linked Records"
        message={
          conflictDisableTarget
            ? `${conflictDisableTarget.message}\n\nWould you like to disable '${conflictDisableTarget.manager.username}' instead?`
            : ''
        }
        icon="🔒"
        confirmLabel="Disable Instead"
        cancelLabel="Keep Active"
        isDestructive
        isLoading={isSubmitting}
        onConfirm={handleConfirmConflictDisable}
        onCancel={() => {
          if (!isSubmitting) setConflictDisableTarget(null);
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
    alignItems: 'flex-start',
    marginBottom: SPACING.xs,
  },
  avatarBadge: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.md,
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.sm,
    marginTop: 2,
  },
  avatarIcon: {
    fontSize: 18,
  },
  userInfo: {
    flex: 1,
    flexShrink: 1,
  },
  userName: {
    color: COLORS.superAdmin.text,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  userSub: {
    color: '#FBBF24',
    fontSize: 12,
    marginTop: 2,
    fontWeight: '600',
  },
  badgesWrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: SPACING.sm,
  },
  roleBadge: {
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    borderColor: '#F59E0B',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.round,
  },
  roleBadgeBrand: {
    backgroundColor: 'rgba(59, 130, 246, 0.16)',
    borderColor: '#60A5FA',
  },
  roleBadgeText: {
    color: '#FBBF24',
    fontSize: 10,
    fontWeight: '700',
  },
  roleBadgeTextBrand: {
    color: '#93C5FD',
  },
  accountStatusPill: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.round,
  },
  accountStatusActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderColor: '#10B981',
  },
  accountStatusDisabled: {
    backgroundColor: 'rgba(239, 68, 68, 0.16)',
    borderColor: '#F87171',
  },
  accountStatusText: {
    fontSize: 10,
    fontWeight: '700',
  },
  accountStatusTextActive: {
    color: '#34D399',
  },
  accountStatusTextDisabled: {
    color: '#FCA5A5',
  },
  selfBadge: {
    backgroundColor: 'rgba(168, 85, 247, 0.18)',
    borderColor: '#C084FC',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.round,
  },
  selfBadgeText: {
    color: '#E9D5FF',
    fontSize: 10,
    fontWeight: '700',
  },
  detailsBox: {
    backgroundColor: COLORS.superAdmin.bg,
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    marginBottom: SPACING.sm,
  },
  detailText: {
    color: COLORS.superAdmin.textSecondary,
    fontSize: 12,
    marginVertical: 2,
  },
  passwordStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    gap: 6,
  },
  detailLabel: {
    color: COLORS.superAdmin.muted,
    fontSize: 12,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.round,
  },
  statusBadgeWarning: {
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
  },
  statusBadgeSuccess: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  statusTextWarning: {
    color: '#FBBF24',
  },
  statusTextSuccess: {
    color: '#34D399',
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: SPACING.xs,
  },
  editButton: {
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
    borderColor: 'rgba(96, 165, 250, 0.45)',
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
  },
  editButtonText: {
    color: '#93C5FD',
    fontSize: 12,
    fontWeight: '700',
  },
  resetButton: {
    backgroundColor: 'rgba(59, 130, 246, 0.12)',
    borderColor: 'rgba(59, 130, 246, 0.3)',
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
  },
  resetButtonText: {
    color: '#60A5FA',
    fontSize: 12,
    fontWeight: '700',
  },
  disableButton: {
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    borderColor: 'rgba(251, 191, 36, 0.45)',
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
  },
  disableButtonText: {
    color: '#FCD34D',
    fontSize: 12,
    fontWeight: '700',
  },
  enableButton: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderColor: 'rgba(52, 211, 153, 0.45)',
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
  },
  enableButtonText: {
    color: '#34D399',
    fontSize: 12,
    fontWeight: '700',
  },
  deleteButton: {
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderColor: 'rgba(248, 113, 113, 0.45)',
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
  },
  deleteButtonText: {
    color: '#FCA5A5',
    fontSize: 12,
    fontWeight: '700',
  },
  actionDisabled: {
    opacity: 0.4,
  },
  inlineAlertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
    gap: SPACING.sm,
  },
  inlineAlertText: {
    color: '#FCA5A5',
    fontSize: 12,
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
  emptyBranchNote: {
    color: '#FCD34D',
    fontSize: 12,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderColor: 'rgba(245, 158, 11, 0.35)',
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  passwordInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    marginBottom: SPACING.sm,
  },
  passwordInputField: {
    flex: 1,
    color: COLORS.superAdmin.text,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    fontSize: 14,
  },
  eyeBtn: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  switchRowBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    marginTop: SPACING.xs,
    marginBottom: SPACING.sm,
  },
  switchRowTitle: {
    color: COLORS.superAdmin.text,
    fontSize: 13,
    fontWeight: '700',
  },
  switchRowSub: {
    color: COLORS.superAdmin.muted,
    fontSize: 11,
    marginTop: 2,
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
    alignItems: 'flex-start',
    marginBottom: SPACING.sm,
  },
  modalCloseIcon: {
    color: COLORS.superAdmin.muted,
    fontSize: 18,
    fontWeight: 'bold',
    padding: 4,
  },
  modalContent: {
    backgroundColor: COLORS.superAdmin.card,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.lg,
  },
  modalTitle: {
    color: COLORS.superAdmin.text,
    fontSize: 18,
    fontWeight: 'bold',
  },
  modalSubtitle: {
    color: COLORS.superAdmin.muted,
    fontSize: 12,
    marginBottom: SPACING.md,
    marginTop: 2,
  },
  inputLabel: {
    color: COLORS.superAdmin.muted,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
    marginTop: 4,
  },
  pickerContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: SPACING.sm,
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
    color: COLORS.superAdmin.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  pickerOptionTextActive: {
    color: '#FFF',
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
    color: COLORS.superAdmin.muted,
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
  credBox: {
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    padding: SPACING.md,
    marginVertical: SPACING.md,
  },
  credText: {
    color: COLORS.superAdmin.muted,
    fontSize: 13,
    marginVertical: 4,
  },
  credValue: {
    color: COLORS.superAdmin.accent,
    fontWeight: 'bold',
  },
});
