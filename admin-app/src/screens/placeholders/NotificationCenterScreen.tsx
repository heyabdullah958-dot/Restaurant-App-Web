import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, SPACING, RADIUS, SHADOWS } from '../../theme';
import { sendPushBroadcast, fetchNotificationHistory, fetchRestaurants } from '../../services/api';
import { Card, EmptyState } from '../../components/ui';

interface DispatchLogItem {
  id: string;
  title: string;
  body: string;
  targetRaw: string;
  targetLabel?: string;
  recipientCount?: number;
  deliveryMode?: string;
  time: string;
}

const formatBrandName = (name?: string, slug?: string): string => {
  if (slug === 'dineatblue' || /dine\s*at\s*blue/i.test(name || '')) return 'Blue';
  return name || 'Brand';
};

const formatLogTime = (input?: string | Date | null): string => {
  if (!input) return '';
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const NotificationCenterScreen = () => {
  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [brandsLoading, setBrandsLoading] = useState(true);
  const [brandsError, setBrandsError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [selectedTarget, setSelectedTarget] = useState<'all' | number>('all');
  const [isSending, setIsSending] = useState(false);
  const [recentDispatches, setRecentDispatches] = useState<DispatchLogItem[]>([]);

  const loadInitialData = useCallback(async () => {
    setBrandsLoading(true);
    setBrandsError(null);
    try {
      const res = await fetchRestaurants();
      const list = Array.isArray(res) ? res : res?.results || [];
      setRestaurants(
        list.map((r: any) => ({ ...r, name: formatBrandName(r.name, r.slug) }))
      );
    } catch (err: any) {
      setBrandsError(err?.userFriendlyMessage || err?.message || 'Failed to load active brands.');
    } finally {
      setBrandsLoading(false);
    }

    try {
      const hist = await fetchNotificationHistory(15);
      if (Array.isArray(hist)) {
        const mapped: DispatchLogItem[] = hist
          .filter((h: any) => h.title && h.body && !String(h.target || '').startsWith('order_'))
          .map((h: any) => ({
            id: String(h.id),
            title: String(h.title),
            body: String(h.body),
            targetRaw: String(h.target || 'all'),
            targetLabel: h.target_label ? formatBrandName(String(h.target_label)) : undefined,
            recipientCount:
              typeof h.recipient_count === 'number' ? h.recipient_count : undefined,
            deliveryMode: h.delivery_mode ? String(h.delivery_mode) : undefined,
            time: formatLogTime(h.timestamp),
          }));
        setRecentDispatches(mapped);
      }
    } catch {
      // History endpoint failure is non-fatal
    }
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  const resolveAudienceLabel = (log: DispatchLogItem): string => {
    if (log.targetLabel) return log.targetLabel;
    if (log.targetRaw === 'all') return 'All Platform Users';
    const matched = restaurants.find((r) => String(r.id) === String(log.targetRaw));
    if (matched) return matched.name;
    return formatBrandName(log.targetRaw);
  };

  const handleSendBroadcast = () => {
    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();
    if (trimmedTitle.length < 2) {
      Alert.alert('Validation Error', 'Notification title must be at least 2 characters.');
      return;
    }
    if (trimmedBody.length < 5) {
      Alert.alert('Validation Error', 'Notification message body must be at least 5 characters.');
      return;
    }
    if (
      selectedTarget !== 'all' &&
      !restaurants.some((r) => Number(r.id) === Number(selectedTarget))
    ) {
      Alert.alert('Validation Error', 'Please select a valid target audience.');
      return;
    }

    const targetLabel =
      selectedTarget === 'all'
        ? 'All Platform Users'
        : restaurants.find((r) => r.id === selectedTarget)?.name || 'Selected Restaurant';

    Alert.alert(
      'Confirm Push Dispatch',
      `Are you sure you want to broadcast this push notification to: ${targetLabel}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: '🚀 Dispatch Push Now',
          onPress: async () => {
            setIsSending(true);
            try {
              const res = await sendPushBroadcast({
                title: trimmedTitle,
                body: trimmedBody,
                target: selectedTarget,
              });

              const resolvedTargetLabel = res?.target_label
                ? formatBrandName(String(res.target_label))
                : targetLabel;
              const recipientCount =
                typeof res?.recipient_count === 'number' ? res.recipient_count : undefined;
              const deliveryMode = res?.delivery_mode ? String(res.delivery_mode) : undefined;

              const newLog: DispatchLogItem = {
                id: String(Date.now()),
                title: trimmedTitle,
                body: trimmedBody,
                targetRaw: String(selectedTarget),
                targetLabel: resolvedTargetLabel,
                recipientCount,
                deliveryMode,
                time: formatLogTime(new Date()),
              };

              setRecentDispatches((prev) => [newLog, ...prev]);

              const modeLabel =
                deliveryMode === 'fcm_and_in_app'
                  ? 'FCM Push + In-App Feed'
                  : 'In-App Notification Feed';
              const countLine =
                recipientCount !== undefined ? `\nTargeted Recipients: ${recipientCount}` : '';

              Alert.alert(
                'Push Broadcast Sent',
                `${res?.message || 'Broadcast dispatched successfully!'}\nAudience: ${resolvedTargetLabel}${countLine}\nMode: ${modeLabel}`
              );
              setTitle('');
              setBody('');
              setSelectedTarget('all');
            } catch (err: any) {
              const msg =
                err?.userFriendlyMessage ||
                err?.response?.data?.error ||
                err?.response?.data?.detail ||
                err?.message ||
                'Failed to send push broadcast';
              Alert.alert('Dispatch Notice', msg);
            } finally {
              setIsSending(false);
            }
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.superAdmin.bg} />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.title}>FCM Push Center</Text>
            <Text style={styles.subtitle}>Targeted Push Notifications & Customer Broadcasts</Text>
          </View>

          {/* Composer Card */}
          <Card style={styles.card} themeMode="super">
            <Text style={styles.cardTitle}>📣 Compose Push Broadcast</Text>

            <Text style={styles.inputLabel}>Notification Title</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. 🔥 Weekend Special 20% OFF!"
              placeholderTextColor={COLORS.superAdmin.muted}
              value={title}
              onChangeText={setTitle}
              maxLength={100}
            />

            <Text style={styles.inputLabel}>Message Body</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="Order your favorite Turkish Doner, BBQ Platter, or Seafood tonight!"
              placeholderTextColor={COLORS.superAdmin.muted}
              value={body}
              onChangeText={setBody}
              multiline
              numberOfLines={4}
              maxLength={500}
            />

            <Text style={styles.inputLabel}>Target Audience</Text>
            {brandsLoading && restaurants.length === 0 ? (
              <ActivityIndicator size="small" color={COLORS.superAdmin.accent} style={{ marginVertical: 10 }} />
            ) : brandsError && restaurants.length === 0 ? (
              <View style={styles.brandsErrorBox}>
                <Text style={styles.brandsErrorText}>{brandsError}</Text>
                <TouchableOpacity style={styles.retryBtn} onPress={loadInitialData}>
                  <Text style={styles.retryBtnText}>Retry Brands</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            <View style={styles.targetContainer}>
              <TouchableOpacity
                style={[
                  styles.targetOption,
                  selectedTarget === 'all' && styles.targetOptionActive,
                ]}
                onPress={() => setSelectedTarget('all')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.targetOptionText,
                    selectedTarget === 'all' && styles.targetOptionTextActive,
                  ]}
                >
                  🌐 All Platform Users
                </Text>
              </TouchableOpacity>

              {restaurants.map((r) => (
                <TouchableOpacity
                  key={r.id}
                  style={[
                    styles.targetOption,
                    selectedTarget === r.id && styles.targetOptionActive,
                  ]}
                  onPress={() => setSelectedTarget(r.id)}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.targetOptionText,
                      selectedTarget === r.id && styles.targetOptionTextActive,
                    ]}
                  >
                    🍽️ {r.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity
              style={[styles.sendButton, isSending && { opacity: 0.7 }]}
              onPress={handleSendBroadcast}
              disabled={isSending}
              activeOpacity={0.8}
            >
              {isSending ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <Text style={styles.sendButtonText}>🚀 Dispatch Push Notification</Text>
              )}
            </TouchableOpacity>
          </Card>

          {/* Dispatch Log Card */}
          <Card style={styles.card} themeMode="super">
            <Text style={styles.cardTitle}>📋 Recent Dispatch Session Log</Text>
            {recentDispatches.length === 0 ? (
              <EmptyState
                icon="📣"
                title="No Broadcasts Sent This Session"
                description="Push notifications and marketing broadcasts dispatched during this session will appear here."
                themeMode="super"
              />
            ) : (
              recentDispatches.map((log) => (
                <View key={log.id} style={styles.logItem}>
                  <View style={styles.logHeader}>
                    <Text style={[styles.logTitle, { flex: 1, marginRight: 8 }]} numberOfLines={2}>
                      {log.title}
                    </Text>
                    <Text style={styles.logTime}>{log.time}</Text>
                  </View>
                  <Text style={styles.logBody}>{log.body}</Text>
                  <View style={styles.logMetaRow}>
                    <Text style={styles.logTarget}>
                      Audience: {resolveAudienceLabel(log)}
                    </Text>
                    {typeof log.recipientCount === 'number' ? (
                      <View style={styles.logCountPill}>
                        <Text style={styles.logCountText}>
                          {log.recipientCount} recipients
                        </Text>
                      </View>
                    ) : null}
                    {log.deliveryMode ? (
                      <View style={styles.logModePill}>
                        <Text style={styles.logModeText}>
                          {log.deliveryMode === 'fcm_and_in_app' ? 'FCM + In-App' : 'In-App'}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              ))
            )}
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.superAdmin.bg,
  },
  content: {
    padding: SPACING.md,
    paddingBottom: 100,
  },
  header: {
    marginBottom: SPACING.lg,
  },
  title: {
    color: COLORS.superAdmin.text,
    fontSize: 22,
    fontWeight: '700',
  },
  subtitle: {
    color: COLORS.superAdmin.muted,
    fontSize: 12,
    marginTop: 2,
  },
  card: {
    marginBottom: SPACING.md,
  },
  cardTitle: {
    color: COLORS.superAdmin.text,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: SPACING.md,
  },
  inputLabel: {
    color: COLORS.superAdmin.muted,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
    marginTop: 4,
  },
  input: {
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
  textArea: {
    height: 90,
    textAlignVertical: 'top',
  },
  targetContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: SPACING.lg,
  },
  targetOption: {
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
  },
  targetOptionActive: {
    backgroundColor: COLORS.superAdmin.accent,
    borderColor: COLORS.superAdmin.accent,
  },
  targetOptionText: {
    color: COLORS.superAdmin.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  targetOptionTextActive: {
    color: '#FFF',
  },
  sendButton: {
    backgroundColor: '#10B981',
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    ...SHADOWS.medium,
  },
  sendButtonText: {
    color: '#FFF',
    fontSize: 15,
    fontWeight: 'bold',
  },
  emptyLogText: {
    color: COLORS.superAdmin.muted,
    fontSize: 13,
    fontStyle: 'italic',
    textAlign: 'center',
    marginVertical: SPACING.md,
  },
  logItem: {
    backgroundColor: COLORS.superAdmin.bg,
    borderColor: COLORS.superAdmin.border,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  logHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  logTitle: {
    color: COLORS.superAdmin.text,
    fontSize: 13,
    fontWeight: 'bold',
  },
  logTime: {
    color: COLORS.superAdmin.muted,
    fontSize: 10,
  },
  logBody: {
    color: COLORS.superAdmin.muted,
    fontSize: 12,
    marginBottom: 4,
  },
  logTarget: {
    color: COLORS.superAdmin.accent,
    fontSize: 11,
    fontWeight: '600',
  },
  logMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  logCountPill: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.xs,
  },
  logCountText: {
    color: '#10B981',
    fontSize: 10,
    fontWeight: '700',
  },
  logModePill: {
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.xs,
  },
  logModeText: {
    color: '#60A5FA',
    fontSize: 10,
    fontWeight: '700',
  },
  brandsErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderColor: COLORS.danger,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  brandsErrorText: {
    color: '#FCA5A5',
    fontSize: 12,
    flex: 1,
    marginRight: SPACING.sm,
  },
  retryBtn: {
    backgroundColor: COLORS.superAdmin.primary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.xs,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
});
