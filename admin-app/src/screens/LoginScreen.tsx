import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  Linking,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, RADIUS, SHADOWS } from '../theme';
import { useAppDispatch, useAppSelector } from '../store';
import {
  loginStaffThunk,
  logoutStaffThunk,
  clearAuthError,
  completeFirstPasswordChange,
} from '../store/authSlice';
import {
  changeOwnPassword,
  getActiveBaseUrl,
  loginStaff,
  setStoredTokens,
  sanitizeErrorMessage,
} from '../services/api';
import { ServerConfigModal } from '../components/ServerConfigModal';

export const LoginScreen = () => {
  const dispatch = useAppDispatch();
  const { isLoading, error, user } = useAppSelector((state) => state.auth);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [showServerModal, setShowServerModal] = useState(false);
  const [activeServer, setActiveServer] = useState<string>(getActiveBaseUrl());

  // Password change state for first-time login
  const [showPasswordChange, setShowPasswordChange] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordChangeLoading, setPasswordChangeLoading] = useState(false);
  const [passwordChangeError, setPasswordChangeError] = useState<string | null>(null);
  const [passwordChangeSuccess, setPasswordChangeSuccess] = useState(false);

  const [logoTapCount, setLogoTapCount] = useState(0);

  const isPasswordChangeRequired = showPasswordChange || Boolean(user?.mustChangePassword);
  const needsManualCurrentPassword = isPasswordChangeRequired && !password;

  const handleLogoPress = () => {
    if (__DEV__) {
      const nextCount = logoTapCount + 1;
      setLogoTapCount(nextCount);
      if (nextCount >= 3) {
        setLogoTapCount(0);
        setShowServerModal(true);
      }
    }
  };

  const handleLogin = async () => {
    if (!username.trim()) {
      setValidationError('Please enter your staff username or email.');
      return;
    }
    if (!password.trim()) {
      setValidationError('Please enter your password.');
      return;
    }
    setValidationError(null);
    dispatch(clearAuthError());
    const resultAction = await dispatch(loginStaffThunk({ username: username.trim(), password }));

    if (loginStaffThunk.fulfilled.match(resultAction)) {
      if (resultAction.payload.user.mustChangePassword) {
        setCurrentPassword(password);
        setPasswordChangeError(null);
        setShowPasswordChange(true);
      }
    }
  };

  const handleChangePassword = async () => {
    const oldPass = (password || currentPassword).trim();
    if (!oldPass) {
      setPasswordChangeError('Please enter your current password.');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      setPasswordChangeError('New password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordChangeError('Passwords do not match');
      return;
    }

    setPasswordChangeLoading(true);
    setPasswordChangeError(null);
    try {
      await changeOwnPassword(oldPass, newPassword);
      let freshToken: string | undefined;
      let freshRefresh: string | undefined;
      const accountUsername = user?.username || username.trim();
      if (accountUsername) {
        try {
          const refreshedLogin = await loginStaff(accountUsername, newPassword);
          freshToken = refreshedLogin.access;
          freshRefresh = refreshedLogin.refresh;
          await setStoredTokens(freshToken, freshRefresh);
        } catch {
          // Password already updated on backend; complete transition with current token
        }
      }
      setPasswordChangeSuccess(true);
      setShowPasswordChange(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      dispatch(completeFirstPasswordChange({ token: freshToken, refreshToken: freshRefresh }));
    } catch (err: any) {
      setPasswordChangeError(
        err?.userFriendlyMessage ||
          err?.response?.data?.error ||
          sanitizeErrorMessage(err) ||
          'Failed to update password'
      );
    } finally {
      setPasswordChangeLoading(false);
    }
  };

  const handleSwitchAccount = async () => {
    setShowPasswordChange(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordChangeError(null);
    await dispatch(logoutStaffThunk());
  };

  const displayedError = validationError || error;

  const isNetworkError = displayedError && (
    displayedError.toLowerCase().includes('unable to reach') ||
    displayedError.toLowerCase().includes('network') ||
    displayedError.toLowerCase().includes('timed out') ||
    displayedError.toLowerCase().includes('offline')
  );

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar barStyle="light-content" backgroundColor={COLORS.superAdmin.bg} />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.brandContainer}>
          <TouchableOpacity
            onPress={handleLogoPress}
            activeOpacity={0.9}
            style={styles.logoTouchArea}
          >
            <LinearGradient
              colors={['#2563EB', '#EA580C']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.logoBadge}
            >
              <Text style={styles.logoText}>GF</Text>
            </LinearGradient>
          </TouchableOpacity>
          <Text style={styles.appTitle}>GetFood Partner</Text>
          <Text style={styles.appSubtitle}>Branch Operations & HQ Command</Text>
        </View>

        {!isPasswordChangeRequired ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Staff Sign In</Text>

            {displayedError ? (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText}>{displayedError}</Text>
                {__DEV__ && isNetworkError ? (
                  <TouchableOpacity
                    style={styles.errorActionButton}
                    onPress={() => setShowServerModal(true)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.errorActionText}>⚙️ Configure API Server</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Username</Text>
              <TextInput
                style={styles.input}
                value={username}
                onChangeText={(text) => {
                  setUsername(text);
                  if (validationError) setValidationError(null);
                }}
                placeholder="Enter username (e.g. admin or manager_*)"
                placeholderTextColor={COLORS.neutral400}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Password</Text>
              <View style={styles.passwordWrapper}>
                <TextInput
                  style={styles.passwordInput}
                  value={password}
                  onChangeText={(text) => {
                    setPassword(text);
                    if (validationError) setValidationError(null);
                  }}
                  placeholder="Enter password"
                  placeholderTextColor={COLORS.neutral400}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <TouchableOpacity
                  style={styles.eyeToggleBtn}
                  onPress={() => setShowPassword((prev) => !prev)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                >
                  <Ionicons
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color={COLORS.superAdmin.muted}
                  />
                </TouchableOpacity>
              </View>
            </View>

            <TouchableOpacity
              style={[styles.button, isLoading && styles.buttonDisabled]}
              onPress={handleLogin}
              disabled={isLoading}
              activeOpacity={0.8}
            >
              {isLoading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.buttonText}>Sign In</Text>
              )}
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Change Password Required</Text>
            <Text style={styles.cardSubText}>
              First time login detected. Please set a new password to continue.
            </Text>

            {passwordChangeError ? (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText}>{passwordChangeError}</Text>
              </View>
            ) : null}

            {needsManualCurrentPassword ? (
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Current Password</Text>
                <View style={styles.passwordWrapper}>
                  <TextInput
                    style={styles.passwordInput}
                    value={currentPassword}
                    onChangeText={setCurrentPassword}
                    placeholder="Enter temporary password"
                    placeholderTextColor={COLORS.neutral400}
                    secureTextEntry={!showCurrentPassword}
                    autoCapitalize="none"
                  />
                  <TouchableOpacity
                    style={styles.eyeToggleBtn}
                    onPress={() => setShowCurrentPassword((prev) => !prev)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityLabel={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                  >
                    <Ionicons
                      name={showCurrentPassword ? 'eye-off-outline' : 'eye-outline'}
                      size={20}
                      color={COLORS.superAdmin.muted}
                    />
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}

            <View style={styles.inputGroup}>
              <Text style={styles.label}>New Password</Text>
              <View style={styles.passwordWrapper}>
                <TextInput
                  style={styles.passwordInput}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  placeholder="Enter new password (min 6 chars)"
                  placeholderTextColor={COLORS.neutral400}
                  secureTextEntry={!showNewPassword}
                  autoCapitalize="none"
                />
                <TouchableOpacity
                  style={styles.eyeToggleBtn}
                  onPress={() => setShowNewPassword((prev) => !prev)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  accessibilityLabel={showNewPassword ? 'Hide new password' : 'Show new password'}
                >
                  <Ionicons
                    name={showNewPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color={COLORS.superAdmin.muted}
                  />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Confirm New Password</Text>
              <View style={styles.passwordWrapper}>
                <TextInput
                  style={styles.passwordInput}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  placeholder="Re-enter new password"
                  placeholderTextColor={COLORS.neutral400}
                  secureTextEntry={!showConfirmPassword}
                  autoCapitalize="none"
                />
                <TouchableOpacity
                  style={styles.eyeToggleBtn}
                  onPress={() => setShowConfirmPassword((prev) => !prev)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  accessibilityLabel={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                >
                  <Ionicons
                    name={showConfirmPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color={COLORS.superAdmin.muted}
                  />
                </TouchableOpacity>
              </View>
            </View>

            <TouchableOpacity
              style={[styles.button, passwordChangeLoading && styles.buttonDisabled]}
              onPress={handleChangePassword}
              disabled={passwordChangeLoading}
              activeOpacity={0.8}
            >
              {passwordChangeLoading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.buttonText}>Update Password & Continue</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.switchAccountBtn}
              onPress={handleSwitchAccount}
              disabled={passwordChangeLoading}
              activeOpacity={0.7}
            >
              <Text style={styles.switchAccountText}>Sign out &amp; switch account</Text>
            </TouchableOpacity>
          </View>
        )}

        <TouchableOpacity
          style={styles.privacyLinkBtn}
          onPress={() => {
            Linking.openURL('https://admin.getfoodpk.com/privacy-policy').catch(() => {});
          }}
          activeOpacity={0.7}
          accessibilityRole="link"
          accessibilityLabel="Open GetFood Privacy Policy"
        >
          <Text style={styles.privacyLinkText}>Privacy Policy</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Interactive Server Configuration Modal - DEV ONLY */}
      {__DEV__ && showServerModal && (
        <ServerConfigModal
          visible={showServerModal}
          onClose={() => setShowServerModal(false)}
          onServerChanged={(newUrl) => {
            setActiveServer(newUrl);
            dispatch(clearAuthError());
          }}
        />
      )}
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.superAdmin.bg,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  brandContainer: {
    alignItems: 'center',
    marginBottom: SPACING.xl,
  },
  logoTouchArea: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoBadge: {
    width: 72,
    height: 72,
    borderRadius: RADIUS.xl,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.md,
    ...SHADOWS.coloredSuper,
  },
  logoText: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: 'bold',
  },
  appTitle: {
    color: COLORS.superAdmin.text,
    fontSize: 26,
    fontWeight: 'bold',
  },
  appSubtitle: {
    color: COLORS.superAdmin.muted,
    fontSize: 14,
    marginTop: 4,
  },
  card: {
    backgroundColor: COLORS.superAdmin.card,
    borderRadius: RADIUS.lg,
    padding: SPACING.xl,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    ...SHADOWS.large,
  },
  cardTitle: {
    color: COLORS.superAdmin.text,
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: SPACING.md,
  },
  cardSubText: {
    color: COLORS.superAdmin.muted,
    fontSize: 13,
    marginBottom: SPACING.md,
  },
  errorContainer: {
    backgroundColor: 'rgba(255, 71, 87, 0.15)',
    borderColor: COLORS.danger,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    marginBottom: SPACING.md,
  },
  errorText: {
    color: '#FF6B6B',
    fontSize: 13,
  },
  inputGroup: {
    marginBottom: SPACING.md,
  },
  label: {
    color: COLORS.superAdmin.muted,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    backgroundColor: COLORS.superAdmin.bg,
    color: COLORS.superAdmin.text,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 2,
    fontSize: 15,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
  },
  passwordWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.superAdmin.bg,
    borderRadius: RADIUS.sm,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
  },
  passwordInput: {
    flex: 1,
    color: COLORS.superAdmin.text,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 2,
    fontSize: 15,
  },
  eyeToggleBtn: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    justifyContent: 'center',
    alignItems: 'center',
  },
  button: {
    backgroundColor: COLORS.superAdmin.primary,
    borderRadius: RADIUS.sm,
    paddingVertical: SPACING.md,
    alignItems: 'center',
    marginTop: SPACING.sm,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  switchAccountBtn: {
    marginTop: SPACING.md,
    alignItems: 'center',
    paddingVertical: SPACING.xs,
  },
  switchAccountText: {
    color: COLORS.superAdmin.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  topBar: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 50 : 20,
    right: SPACING.md,
    zIndex: 10,
  },
  settingsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.superAdmin.card,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    paddingHorizontal: SPACING.sm + 4,
    paddingVertical: SPACING.xs + 2,
    borderRadius: RADIUS.round,
    ...SHADOWS.small,
  },
  settingsIcon: {
    fontSize: 13,
    marginRight: 4,
  },
  settingsText: {
    color: COLORS.superAdmin.text,
    fontSize: 12,
    fontWeight: '600',
  },
  errorActionButton: {
    marginTop: SPACING.xs + 2,
    backgroundColor: 'rgba(255, 71, 87, 0.25)',
    paddingVertical: 6,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.xs,
    alignSelf: 'flex-start',
  },
  errorActionText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
  },
  serverIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  serverDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.success,
    marginRight: 6,
  },
  serverIndicatorText: {
    color: COLORS.neutral400,
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  privacyLinkBtn: {
    marginTop: SPACING.lg,
    alignItems: 'center',
    paddingVertical: SPACING.xs,
  },
  privacyLinkText: {
    color: COLORS.superAdmin.muted,
    fontSize: 12,
    textDecorationLine: 'underline',
  },
});
