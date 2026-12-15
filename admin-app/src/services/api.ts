import axios, { AxiosRequestConfig } from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { jwtDecode } from 'jwt-decode';

import { Platform } from 'react-native';
import Constants from 'expo-constants';

export const PRODUCTION_API_URL = 'https://getfoodpk-fd9b20442fcf.herokuapp.com/api';
export const CUSTOM_API_STORAGE_KEY = '@admin_custom_api_url';

export const detectLocalLanUrl = (): string => {
  try {
    const hostUri = Constants?.expoConfig?.hostUri || (Constants?.manifest as any)?.debuggerHost || (Constants as any)?.experienceUrl;
    if (hostUri) {
      const ip = hostUri.split(':')[0];
      if (ip && ip !== 'localhost' && ip !== '127.0.0.1') {
        return `http://${ip}:8000/api`;
      }
    }
    if (typeof window !== 'undefined' && window.location && window.location.hostname) {
      const host = window.location.hostname;
      if (host && host !== 'localhost' && host !== '127.0.0.1') {
        return `http://${host}:8000/api`;
      }
    }
  } catch (e) {}
  return Platform.OS === 'android' ? 'http://10.0.2.2:8000/api' : 'http://127.0.0.1:8000/api';
};

// Internal active URL state
let activeBaseUrl = process.env.EXPO_PUBLIC_API_URL || PRODUCTION_API_URL;

export const getActiveBaseUrl = (): string => {
  if (!__DEV__) return PRODUCTION_API_URL;
  return activeBaseUrl;
};

export const normalizeApiUrl = (url: string): string => {
  let cleaned = (url || '').trim();
  if (!cleaned) return PRODUCTION_API_URL;
  // Remove trailing slash
  cleaned = cleaned.replace(/\/+$/, '');
  // Ensure protocol
  if (!cleaned.startsWith('http://') && !cleaned.startsWith('https://')) {
    cleaned = `https://${cleaned}`;
  }
  // Ensure /api suffix if not already present
  if (!cleaned.endsWith('/api')) {
    cleaned = `${cleaned}/api`;
  }
  return cleaned;
};

export const getAvailablePresets = () => [
  {
    id: 'heroku_prod',
    label: '🚀 Heroku Production (24/7)',
    url: PRODUCTION_API_URL,
    description: 'Live cloud backend on Heroku with PostgreSQL & Cloudinary',
  },
  {
    id: 'local_lan',
    label: '💻 Local Dev (LAN IP)',
    url: detectLocalLanUrl(),
    description: 'Local Django server running on your development machine',
  },
  {
    id: 'emulator',
    label: '📱 Android Emulator Loopback',
    url: 'http://10.0.2.2:8000/api',
    description: 'Direct alias for host localhost inside Android Virtual Device',
  },
];

export const BASE_URL = activeBaseUrl;

// ─── Axios Setup ─────────────────────────────────────────────────────────────
export const api = axios.create({
  baseURL: activeBaseUrl,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 25000,
});

const TOKEN_KEY = 'admin_auth_token';
const REFRESH_TOKEN_KEY = 'admin_refresh_token';

// ─── Safe Storage Adapter (SecureStore for Tokens + One-Way AsyncStorage Migration) ───
const memoryStorage = new Map<string, string>();
const SENSITIVE_STORAGE_KEYS = new Set([TOKEN_KEY, REFRESH_TOKEN_KEY]);

let _secureStoreMod: any;
const getSecureStore = () => {
  if (Platform.OS === 'web') return null;
  if (_secureStoreMod !== undefined) return _secureStoreMod;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-secure-store');
    _secureStoreMod = mod && typeof mod.getItemAsync === 'function' ? mod : null;
  } catch {
    _secureStoreMod = null;
  }
  return _secureStoreMod;
};

const isValidStoredValue = (val: unknown): val is string =>
  typeof val === 'string' && val.length > 0 && val !== 'null' && val !== 'undefined';

export const safeGetItem = async (key: string): Promise<string | null> => {
  const isSensitiveNative = SENSITIVE_STORAGE_KEYS.has(key) && Platform.OS !== 'web';

  if (!isSensitiveNative) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const val = window.localStorage.getItem(key);
        if (isValidStoredValue(val)) return val;
      }
    } catch (e) {}
  }

  if (isSensitiveNative) {
    const secureStore = getSecureStore();
    if (secureStore) {
      try {
        const secVal = await secureStore.getItemAsync(key);
        if (isValidStoredValue(secVal)) {
          memoryStorage.set(key, secVal);
          return secVal;
        }
        if (secVal !== null && secVal !== undefined) {
          await secureStore.deleteItemAsync(key).catch(() => {});
        }
      } catch (err) {
        if (__DEV__) console.warn('[safeGetItem] SecureStore read failed for key:', key, err);
      }

      // Seamless one-way migration from legacy AsyncStorage -> SecureStore
      try {
        const legacyVal = await AsyncStorage.getItem(key);
        if (isValidStoredValue(legacyVal)) {
          memoryStorage.set(key, legacyVal);
          try {
            await secureStore.setItemAsync(key, legacyVal, {
              keychainAccessible: secureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
            });
          } catch (migErr) {
            if (__DEV__) console.warn('[safeGetItem] SecureStore migration failed; keeping in memory only:', migErr);
          } finally {
            await AsyncStorage.removeItem(key).catch(() => {});
          }
          return legacyVal;
        } else if (legacyVal !== null && legacyVal !== undefined) {
          await AsyncStorage.removeItem(key).catch(() => {});
        }
      } catch (err) {
        if (__DEV__) console.warn('[safeGetItem] Legacy AsyncStorage read failed for key:', key, err);
      }
    }

    const memVal = memoryStorage.get(key);
    return isValidStoredValue(memVal) ? memVal : null;
  }

  try {
    const val = await AsyncStorage.getItem(key);
    if (isValidStoredValue(val)) return val;
  } catch (e) {
    if (__DEV__) console.warn('[safeGetItem] AsyncStorage read failed for key:', key, e);
  }

  const memVal = memoryStorage.get(key);
  return isValidStoredValue(memVal) ? memVal : null;
};

export const safeSetItem = async (
  key: string,
  value: string | null | undefined
): Promise<void> => {
  if (value === null || value === undefined || value === '') {
    return safeRemoveItem(key);
  }

  const strValue = typeof value === 'string' ? value : String(value);
  if (!strValue) {
    return safeRemoveItem(key);
  }

  const isSensitiveNative = SENSITIVE_STORAGE_KEYS.has(key) && Platform.OS !== 'web';
  memoryStorage.set(key, strValue);

  if (!isSensitiveNative) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, strValue);
      }
    } catch (e) {}
  }

  if (isSensitiveNative) {
    const secureStore = getSecureStore();
    if (secureStore) {
      try {
        await secureStore.setItemAsync(key, strValue, {
          keychainAccessible: secureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        });
        await AsyncStorage.removeItem(key).catch(() => {});
        return;
      } catch (err) {
        if (__DEV__) {
          console.warn('[safeSetItem] SecureStore write failed; keeping sensitive key in memoryStorage only:', err);
        }
        await AsyncStorage.removeItem(key).catch(() => {});
        return;
      }
    }
    if (__DEV__) {
      console.warn('[safeSetItem] SecureStore unavailable on native; keeping sensitive key in memoryStorage only.');
    }
    await AsyncStorage.removeItem(key).catch(() => {});
    return;
  }

  try {
    await AsyncStorage.setItem(key, strValue);
  } catch (e) {
    if (__DEV__) console.warn('[safeSetItem] AsyncStorage write failed:', e);
  }
};

export const safeRemoveItem = async (key: string): Promise<void> => {
  memoryStorage.delete(key);

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch (e) {}

  const secureStore = SENSITIVE_STORAGE_KEYS.has(key) ? getSecureStore() : null;
  if (secureStore) {
    try {
      await secureStore.deleteItemAsync(key);
    } catch (e) {
      if (__DEV__) console.warn('[safeRemoveItem] SecureStore delete failed:', e);
    }
  }

  try {
    await AsyncStorage.removeItem(key);
  } catch (e) {
    if (__DEV__) console.warn('[safeRemoveItem] AsyncStorage remove failed:', e);
  }
};

// Hydrate saved custom API URL asynchronously on module initialization (DEV only)
(async () => {
  try {
    if (!__DEV__) {
      activeBaseUrl = PRODUCTION_API_URL;
      api.defaults.baseURL = PRODUCTION_API_URL;
      await safeRemoveItem(CUSTOM_API_STORAGE_KEY).catch(() => {});
      return;
    }
    const savedUrl = await safeGetItem(CUSTOM_API_STORAGE_KEY);
    if (savedUrl) {
      activeBaseUrl = normalizeApiUrl(savedUrl);
      api.defaults.baseURL = activeBaseUrl;
    }
  } catch (e) {}
})();

export const setActiveBaseUrl = async (url: string): Promise<string> => {
  if (!__DEV__) {
    activeBaseUrl = PRODUCTION_API_URL;
    api.defaults.baseURL = PRODUCTION_API_URL;
    await safeRemoveItem(CUSTOM_API_STORAGE_KEY).catch(() => {});
    return PRODUCTION_API_URL;
  }
  const normalized = normalizeApiUrl(url);
  activeBaseUrl = normalized;
  api.defaults.baseURL = normalized;
  await safeSetItem(CUSTOM_API_STORAGE_KEY, normalized);
  return normalized;
};

export const resetBaseUrlToDefault = async (): Promise<string> => {
  activeBaseUrl = PRODUCTION_API_URL;
  api.defaults.baseURL = PRODUCTION_API_URL;
  await safeRemoveItem(CUSTOM_API_STORAGE_KEY);
  return PRODUCTION_API_URL;
};

// ─── Live API Connectivity Probe ─────────────────────────────────────────────
export interface ConnectivityTestResult {
  success: boolean;
  latencyMs: number;
  statusCode?: number;
  message: string;
  url: string;
  error?: string;
}

export const testApiConnectivity = async (targetUrl?: string): Promise<ConnectivityTestResult> => {
  const urlToTest = normalizeApiUrl(targetUrl || activeBaseUrl);
  const probeUrl = `${urlToTest}/restaurants/`;
  const startTime = Date.now();

  try {
    const response = await axios.get(probeUrl, {
      params: { all: 'true' },
      timeout: 8000,
      headers: { 'Cache-Control': 'no-cache' },
    });
    const latencyMs = Date.now() - startTime;
    return {
      success: true,
      latencyMs,
      statusCode: response.status,
      message: `Connected successfully (${latencyMs}ms)`,
      url: urlToTest,
    };
  } catch (err: any) {
    const latencyMs = Date.now() - startTime;
    const sanitizedMsg = sanitizeErrorMessage(err, urlToTest);
    return {
      success: false,
      latencyMs,
      statusCode: err?.response?.status,
      message: sanitizedMsg,
      url: urlToTest,
      error: err?.message,
    };
  }
};

// ─── Human-Friendly Error Sanitizer ──────────────────────────────────────────
export const sanitizeErrorMessage = (error: any, contextUrl?: string): string => {
  if (!error) return 'An unknown error occurred.';

  if (typeof error === 'string') return error;

  const url = contextUrl || activeBaseUrl;

  // 1. Check for specific Axios and Network errors
  const isNetworkError =
    error.message === 'Network Error' ||
    error.code === 'ERR_NETWORK' ||
    error.code === 'ECONNREFUSED' ||
    error.code === 'ENOTFOUND' ||
    (!error.response && !error.status);

  if (isNetworkError) {
    return `Unable to reach API server at ${url}.\n\nEnsure your device is connected to the internet, or verify that the server is online via Server Settings (⚙️).`;
  }

  if (error.code === 'ECONNABORTED' || error.message?.toLowerCase().includes('timeout')) {
    return `Request timed out (took > 20s). The server at ${url} took too long to respond. Please check your connection and try again.`;
  }

  // 2. HTTP Status Code Errors
  const status = error.response?.status || error.status;
  if (status === 502 || status === 503 || status === 504) {
    return `The backend service is temporarily restarting or unreachable (HTTP ${status}). Please retry in a few moments.`;
  }

  if (status === 500) {
    const serverMsg =
      (typeof error.response?.data?.error === 'string' && error.response.data.error) ||
      (typeof error.response?.data?.detail === 'string' && error.response.data.detail) ||
      (typeof error.response?.data?.message === 'string' &&
        error.response.data.message !== 'An internal server error occurred. Our team has been notified.' &&
        error.response.data.message);
    return serverMsg || `Server encountered an internal error (HTTP 500). Please try again shortly.`;
  }

  // 3. Structured DRF Response Errors
  const data = error.response?.data;
  if (data) {
    if (typeof data.detail === 'string') return data.detail;
    if (typeof data.message === 'string') return data.message;
    if (typeof data.error === 'string') return data.error;

    if (Array.isArray(data.non_field_errors) && data.non_field_errors.length > 0) {
      return data.non_field_errors.join(' ');
    }

    if (typeof data === 'object') {
      const messages: string[] = [];
      for (const [key, value] of Object.entries(data)) {
        if (Array.isArray(value)) {
          const fieldName = key.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
          messages.push(`${fieldName}: ${value.join(', ')}`);
        } else if (typeof value === 'string') {
          messages.push(`${key}: ${value}`);
        }
      }
      if (messages.length > 0) {
        return messages.join('\n');
      }
    }
  }

  return error.message || 'An error occurred during communication with the server.';
};

// ─── Token Management ────────────────────────────────────────────────────────

export const getStoredToken = async (): Promise<string | null> => {
  return await safeGetItem(TOKEN_KEY);
};

export const getStoredRefreshToken = async (): Promise<string | null> => {
  return await safeGetItem(REFRESH_TOKEN_KEY);
};

export const setStoredTokens = async (access: string, refresh?: string): Promise<void> => {
  await safeSetItem(TOKEN_KEY, access);
  if (refresh) {
    await safeSetItem(REFRESH_TOKEN_KEY, refresh);
  }
};

export const clearStoredTokens = async (): Promise<void> => {
  delete api.defaults.headers.common.Authorization;
  await safeRemoveItem(TOKEN_KEY);
  await safeRemoveItem(REFRESH_TOKEN_KEY);
};

let isRefreshing = false;
let failedQueue: Array<{ resolve: (token: string) => void; reject: (error: any) => void }> = [];

let sessionExpiredHandler: (() => void) | null = null;

export const setSessionExpiredHandler = (handler: () => void) => {
  sessionExpiredHandler = handler;
};

const processQueue = (error: any, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else if (token) {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

// Request Interceptor: Ensure dynamic baseURL and attach Auth Token
api.interceptors.request.use(
  async (config) => {
    // Dynamically assign activeBaseUrl so runtime changes take effect immediately
    config.baseURL = activeBaseUrl;

    const isAuthPath = config.url?.includes('/auth/');
    if (!isAuthPath) {
      const token = await getStoredToken();
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    }
    // Ensure FormData multipart boundaries are set natively by XMLHttpRequest / React Native
    const isFormData =
      config.data instanceof FormData ||
      (config.data && typeof (config.data as any).append === 'function') ||
      Boolean((config.data as any)?._parts);

    if (isFormData && config.headers) {
      if (typeof (config.headers as any).delete === 'function') {
        (config.headers as any).delete('Content-Type');
        (config.headers as any).delete('content-type');
      } else {
        delete config.headers['Content-Type'];
        delete config.headers['content-type'];
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response Interceptor: Token Rotation, Network Retry & Sanitized Errors
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config as AxiosRequestConfig & { _retry?: boolean; _retryCount?: number };
    const isAuthPath = originalRequest?.url?.includes('/auth/');

    // 1. Automatic single-retry for idempotent GET requests on transient network timeout/drop
    const isGet = originalRequest?.method?.toLowerCase() === 'get';
    const isTransientNetwork =
      !error.response &&
      (error.code === 'ECONNABORTED' || error.message === 'Network Error' || error.code === 'ERR_NETWORK');

    if (isGet && isTransientNetwork && (!originalRequest._retryCount || originalRequest._retryCount < 1)) {
      originalRequest._retryCount = (originalRequest._retryCount || 0) + 1;
      await new Promise((resolve) => setTimeout(resolve, 1000));
      originalRequest.baseURL = activeBaseUrl;
      return api(originalRequest);
    }

    // 2. HTTP 401 Interception & Token Rotation
    if (error.response?.status === 401 && !originalRequest._retry && !isAuthPath) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then((token) => {
          if (originalRequest.headers) {
            originalRequest.headers.Authorization = `Bearer ${token}`;
          }
          originalRequest.baseURL = activeBaseUrl;
          return api(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      const refresh = await getStoredRefreshToken();
      if (!refresh) {
        isRefreshing = false;
        await clearStoredTokens();
        if (sessionExpiredHandler && !isAuthPath) {
          sessionExpiredHandler();
        }
        return Promise.reject(new Error('Session expired. Please log in again.'));
      }

      try {
        const response = await axios.post(`${activeBaseUrl}/auth/refresh/`, { refresh }, { timeout: 15000 });
        const newAccess = response.data.access;
        const newRefresh = response.data.refresh || refresh; // ROTATE_REFRESH_TOKENS=True

        await setStoredTokens(newAccess, newRefresh);
        api.defaults.headers.common.Authorization = `Bearer ${newAccess}`;

        processQueue(null, newAccess);
        isRefreshing = false;

        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${newAccess}`;
        }
        originalRequest.baseURL = activeBaseUrl;
        return api(originalRequest);
      } catch (refreshErr) {
        processQueue(refreshErr, null);
        isRefreshing = false;
        await clearStoredTokens();
        if (sessionExpiredHandler && !isAuthPath) {
          sessionExpiredHandler();
        }
        return Promise.reject(new Error('Session expired. Please log in again.'));
      }
    }

    // Attach sanitized message to error object for seamless UI consumption
    error.userFriendlyMessage = sanitizeErrorMessage(error, activeBaseUrl);
    return Promise.reject(error);
  }
);

// ─── JWT Decode Helper ───────────────────────────────────────────────────────

export interface JWTPayload {
  user_id: number;
  username?: string;
  is_staff?: boolean;
  is_superuser?: boolean;
  must_change_password?: boolean;
  restaurant_id?: number | null;
  branch_id?: number | null;
  exp: number;
}

export const decodeToken = (token: string): JWTPayload | null => {
  try {
    return jwtDecode<JWTPayload>(token);
  } catch (err) {
    if (__DEV__) console.error('Failed to decode token:', err);
    return null;
  }
};

// ─── Auth API Calls ──────────────────────────────────────────────────────────

export interface LoginResponse {
  access: string;
  refresh: string;
}

export const loginStaff = async (username: string, password: string): Promise<LoginResponse> => {
  const response = await api.post<LoginResponse>('/auth/login/', { username, password });
  return response.data;
};

export const logoutStaff = async (refresh: string): Promise<void> => {
  try {
    await api.post('/auth/logout/', { refresh });
  } catch (err) {
    if (__DEV__) console.warn('Logout API call failed, proceeding to clear local tokens', err);
  } finally {
    await clearStoredTokens();
  }
};

export const refreshStaffToken = async (refresh: string): Promise<{ access: string; refresh?: string }> => {
  const response = await api.post<{ access: string; refresh?: string }>('/auth/refresh/', { refresh });
  return response.data;
};

export const changeOwnPassword = async (oldPassword: string, newPassword: string): Promise<any> => {
  const response = await api.post('/users/change-password/', {
    old_password: oldPassword,
    new_password: newPassword,
  });
  return response.data;
};

export const getUserProfile = async (): Promise<any> => {
  const response = await api.get('/users/profile/');
  return response.data;
};

// ─── ORDERS & RESTAURANTS ────────────────────────────────────────────────────

export interface AdminOrder {
  id: number;
  display_order_id: string | null;
  restaurant: number;
  restaurant_name: string;
  branch_id: number | null;
  branch_name: string | null;
  rider: { id: number; name: string; phone: string; status: string; branch: number } | null;
  rider_id: number | null;
  guest_name: string;
  guest_phone: string;
  order_type: 'DELIVERY' | 'TAKEAWAY' | 'DINE_IN' | 'PICKUP';
  table_number: string | null;
  status: 'received' | 'preparing' | 'out_for_delivery' | 'delivered' | 'cancelled';
  payment_method: 'cod' | 'stripe' | 'payfast';
  delivery_address: string;
  delivery_lat: number | null;
  delivery_lng: number | null;
  subtotal: string;
  delivery_fee: string;
  discount: string;
  total: string;
  special_instructions: string | null;
  items: {
    id: number;
    menu_item: number;
    menu_item_name: string;
    quantity: number;
    unit_price: string;
    total_price: string;
    special_notes: string | null;
    selected_options: any[];
  }[];
  created_at: string;
  updated_at: string;
  dispatched_at?: string | null;
  delivered_at?: string | null;
  cancellation_reason?: string | null;
}

export interface FetchOrdersParams {
  page_size?: number;
  page?: number;
  status?: string;
  order_type?: string;
  search?: string;
  restaurant_id?: number | string;
  branch_id?: number | string;
  include_inactive?: boolean;
}

export const fetchOrders = async (
  params?: FetchOrdersParams
): Promise<{ results: AdminOrder[]; count: number }> => {
  const cleanParams: Record<string, any> = {
    page_size: params?.page_size ?? 100,
  };
  if (params?.page !== undefined) cleanParams.page = params.page;
  if (params?.status && params.status !== 'ALL') cleanParams.status = params.status;
  if (params?.order_type && params.order_type !== 'ALL') cleanParams.order_type = params.order_type;
  if (params?.search && params.search.trim()) cleanParams.search = params.search.trim();
  if (params?.restaurant_id && params.restaurant_id !== 'ALL') {
    cleanParams.restaurant_id = params.restaurant_id;
  }
  if (params?.branch_id && params.branch_id !== 'ALL') {
    cleanParams.branch_id = params.branch_id;
  }
  if (params?.include_inactive) {
    cleanParams.include_inactive = 'true';
  }

  const response = await api.get('/orders/', { params: cleanParams });
  if (Array.isArray(response.data)) {
    return { results: response.data, count: response.data.length };
  }
  return {
    results: response.data?.results || [],
    count: response.data?.count ?? (response.data?.results?.length || 0),
  };
};

export const updateOrderStatus = async (
  orderId: number,
  status: string,
  cancellationReason?: string
): Promise<AdminOrder> => {
  const response = await api.patch(`/orders/${orderId}/`, {
    status,
    ...(cancellationReason ? { cancellation_reason: cancellationReason } : {}),
  });
  return response.data;
};

export const getFullImageUrl = (path: string | null | undefined): string => {
  if (!path) return '';
  const trimmed = String(path).trim();
  if (!trimmed) return '';
  if (/^(https?:|data:|blob:|file:)/i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }
  const origin = getActiveBaseUrl().replace(/\/api\/?$/, '');
  const cleanPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${origin}${cleanPath}`;
};

export const fetchRestaurants = async (includeHidden = false): Promise<{ results: any[]; count: number }> => {
  const response = await api.get('/restaurants/', { params: { all: 'true' } });
  const rawList = Array.isArray(response.data) ? response.data : (response.data?.results || []);
  const filtered = includeHidden ? rawList : rawList.filter((r: any) => r.is_active !== false);
  return { results: filtered, count: filtered.length };
};

export interface BranchData {
  id: number;
  restaurant: number;
  restaurant_id?: number;
  restaurant_name?: string;
  name: string;
  address: string;
  phone: string;
  latitude?: number | null;
  longitude?: number | null;
  is_active: boolean;
  opening_time?: string | null;
  closing_time?: string | null;
}

export const fetchBranches = async (restaurantId?: number): Promise<any> => {
  const params = restaurantId ? { restaurant_id: restaurantId } : { all: 'true' };
  const response = await api.get('/branches/', { params });
  return response.data;
};

export const fetchAdminBranches = async (restaurantId?: number): Promise<BranchData[]> => {
  const params = restaurantId ? { restaurant_id: restaurantId } : undefined;
  const response = await api.get('/admin/branches/', { params });
  return Array.isArray(response.data)
    ? response.data
    : (response.data?.results || response.data?.data || []);
};

export const createBranch = async (data: Partial<BranchData>): Promise<BranchData> => {
  const response = await api.post('/admin/branches/', data);
  return response.data;
};

export const updateBranch = async (id: number, data: Partial<BranchData>): Promise<BranchData> => {
  const response = await api.patch(`/admin/branches/${id}/`, data);
  return response.data;
};

export const deleteBranch = async (id: number): Promise<void> => {
  await api.delete(`/admin/branches/${id}/`);
};

// ─── MENU & CATALOG ─────────────────────────────────────────────────────────

export interface MenuItemData {
  id: number;
  category: number;
  name: string;
  description: string;
  price: string;
  image: string | null;
  image_url: string | null;
  is_available: boolean;
  is_featured: boolean;
  preparation_time?: number;
  options?: any;
}

export interface MenuCategoryData {
  id: number;
  restaurant: number;
  name: string;
  icon: string | null;
  order: number;
  is_active: boolean;
  items: MenuItemData[];
}

export const fetchRestaurantMenu = async (slugOrId: string | number, branchId?: number) => {
  const params: any = {};
  if (branchId) params.branch_id = branchId;
  const response = await api.get(`/restaurants/${slugOrId}/menu/`, { params });
  return response.data; // { success: true, data: MenuCategoryData[] } or array
};

export const toggleBranchItemAvailability = async (
  branchId: number | null | undefined,
  menuItemId: number,
  isAvailable: boolean
) => {
  const payload: any = {
    menu_item_id: menuItemId,
    is_available: isAvailable,
  };
  if (branchId) {
    payload.branch_id = branchId;
  }
  const response = await api.post('/restaurants/branch-item-availability/', payload);
  return response.data;
};

export const createMenuCategory = async (data: { restaurant: number; name: string }) => {
  const response = await api.post('/admin/menu-categories/', data);
  return response.data;
};

export const updateMenuCategory = async (id: number, data: Partial<{ name: string; is_active: boolean }>) => {
  const response = await api.patch(`/admin/menu-categories/${id}/`, data);
  return response.data;
};

export const deleteMenuCategory = async (id: number) => {
  const response = await api.delete(`/admin/menu-categories/${id}/`);
  return response.data;
};

const isFormDataPayload = (data: any): boolean =>
  data instanceof FormData ||
  Boolean(data && typeof data.append === 'function') ||
  Boolean(data?._parts);

const buildMultipartConfig = (data: any, timeoutMs = 60000): AxiosRequestConfig | undefined => {
  if (!isFormDataPayload(data)) return undefined;
  return {
    timeout: timeoutMs,
    transformRequest: (d) => d,
  };
};

export const createMenuItem = async (data: FormData | any) => {
  const response = await api.post('/admin/menu-items/', data, buildMultipartConfig(data, 60000));
  return response.data;
};

export const updateMenuItem = async (id: number, data: FormData | any) => {
  const response = await api.patch(`/admin/menu-items/${id}/`, data, buildMultipartConfig(data, 60000));
  return response.data;
};

export const deleteMenuItem = async (id: number) => {
  const response = await api.delete(`/admin/menu-items/${id}/`);
  return response.data;
};

// ─── RIDERS ───────────────────────────────────────────────────────────────────

export interface BranchRider {
  id: number;
  branch: number;
  branch_name?: string;
  restaurant_id?: number;
  restaurant_name?: string;
  restaurant_slug?: string;
  is_cross_branch?: boolean;
  is_cross_brand?: boolean;
  name: string;
  phone: string;
  vehicle_type: 'BIKE' | 'CAR' | 'SCOOTER' | 'BICYCLE';
  status: 'AVAILABLE' | 'ON_DELIVERY' | 'OFFLINE';
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export const fetchRiders = async (params?: {
  branch_id?: number;
  restaurant_id?: number;
  status?: string;
  is_active?: boolean;
  allow_global?: boolean;
  include_inactive?: boolean;
}): Promise<BranchRider[]> => {
  const queryParams: Record<string, any> = { ...(params || {}) };
  if (params?.include_inactive) {
    queryParams.include_inactive = 'true';
  } else {
    delete queryParams.include_inactive;
  }
  const response = await api.get('/admin/riders/', { params: queryParams });
  return Array.isArray(response.data) ? response.data : (response.data?.results || []);
};

export const createRider = async (data: Partial<BranchRider>): Promise<BranchRider> => {
  const response = await api.post('/admin/riders/', data);
  return response.data;
};

export const updateRider = async (id: number, data: Partial<BranchRider>): Promise<BranchRider> => {
  const response = await api.patch(`/admin/riders/${id}/`, data);
  return response.data;
};

export const deleteRider = async (id: number): Promise<void> => {
  await api.delete(`/admin/riders/${id}/`);
};

export const assignRiderToOrder = async (
  orderId: number | string,
  riderId: number | null,
  options?: { allow_cross_branch?: boolean; is_hq_override?: boolean }
): Promise<any> => {
  const response = await api.post(`/orders/${orderId}/assign-rider/`, {
    rider_id: riderId,
    allow_cross_branch: options?.allow_cross_branch ?? true,
    is_hq_override: options?.is_hq_override,
  });
  return response.data;
};

// ─── ANALYTICS, TENANTS & MANAGERS ─────────────────────────────────────────

export interface PlatformAnalyticsData {
  summary: {
    orders_today: number;
    revenue_today: number;
    orders_7d: number;
    revenue_7d: number;
    orders_30d: number;
    revenue_30d: number;
    orders_all_time: number;
    revenue_all_time: number;
    total_customers: number;
    total_guests: number;
    total_loyalty_points: number;
    total_restaurants: number;
  };
  daily_trend: { date: string; orders: number; revenue: number }[];
  restaurant_breakdown: {
    id: number;
    name: string;
    slug: string;
    orders_30d: number;
    revenue_30d: number;
    orders_all_time: number;
    revenue_all_time: number;
    avg_order: number;
  }[];
  status_breakdown: Record<string, number>;
}

export interface StaffManager {
  id: number;
  username: string;
  email: string;
  must_change_password: boolean;
  restaurant_name: string;
  restaurant_id: number;
  branch_name: string;
  branch_id: number | null;
  notification_email: string;
  is_active?: boolean;
  role?: string;
}

export interface BranchAnalyticsData {
  id: number;
  name: string;
  address: string;
  phone: string;
  is_active: boolean;
  orders_30d: number;
  revenue_30d: number;
  revenue_share_pct: number;
  manager_username: string;
  active_riders_count: number;
}

export interface RestaurantAnalyticsData {
  restaurant: { id: number; name: string; slug: string };
  summary: {
    orders_today: number;
    orders_7d: number;
    orders_30d: number;
    revenue_30d: number;
    avg_order: number;
    verified_rating?: number | null;
    verified_reviews_count?: number;
    avg_delivery_minutes?: number | null;
    delivered_delivery_count?: number;
  };
  verified_rating?: number | null;
  verified_reviews_count?: number;
  avg_delivery_minutes?: number | null;
  delivered_delivery_count?: number;
  daily_trend: { date: string; orders: number; revenue: number }[];
  branches: BranchAnalyticsData[];
}

export const fetchPlatformAnalytics = async (): Promise<PlatformAnalyticsData> => {
  const response = await api.get('/analytics/platform/');
  return response.data;
};

export const fetchRestaurantAnalytics = async (restaurantId: number): Promise<RestaurantAnalyticsData> => {
  const response = await api.get(`/analytics/restaurant/${restaurantId}/`);
  return response.data;
};

export const createTenantRestaurant = async (data: FormData | any): Promise<any> => {
  const response = await api.post('/admin/restaurants/', data, buildMultipartConfig(data, 60000));
  return response.data;
};

export const updateTenantRestaurant = async (id: number, data: FormData | any): Promise<any> => {
  const response = await api.patch(`/admin/restaurants/${id}/`, data, buildMultipartConfig(data, 60000));
  return response.data;
};

export const uploadRestaurantLogo = async (restaurantId: number, formData: FormData): Promise<any> => {
  const response = await api.patch(
    `/admin/restaurants/${restaurantId}/`,
    formData,
    buildMultipartConfig(formData, 60000)
  );
  return response.data;
};

export const deleteTenantRestaurant = async (id: number): Promise<void> => {
  await api.delete(`/admin/restaurants/${id}/`);
};

export const fetchStaffManagers = async (): Promise<StaffManager[]> => {
  const response = await api.get('/admin/managers/');
  return Array.isArray(response.data) ? response.data : (response.data?.results || []);
};

export const createStaffManager = async (data: {
  restaurant_id: number;
  branch_id: number;
  notification_email: string;
  password?: string;
}): Promise<any> => {
  const response = await api.post('/admin/managers/create/', data);
  return response.data;
};

export interface UpdateManagerPayload {
  username?: string;
  email?: string;
  notification_email?: string;
  restaurant_id?: number;
  branch_id?: number | null;
  is_active?: boolean;
}

export const updateManager = async (
  managerId: number,
  data: UpdateManagerPayload
): Promise<StaffManager> => {
  const response = await api.patch(`/admin/managers/${managerId}/`, data);
  return response.data;
};

export const deleteManager = async (managerId: number): Promise<void> => {
  await api.delete(`/admin/managers/${managerId}/`);
};

export const changeManagerPassword = async (managerId: number, password: string): Promise<any> => {
  const response = await api.post(`/admin/managers/${managerId}/change-password/`, { password });
  return response.data;
};

// ─── CRM, PROMOS, FLASH DEALS & NOTIFICATIONS ─────────────────────────

export interface CustomerProfile {
  id: number;
  username: string;
  name: string;
  email: string;
  phone: string;
  loyalty_points: number;
  is_guest: boolean;
  orders_count?: number;
  total_spent?: number | string;
  created_at?: string;
}

export interface CustomerOrderSummary {
  id: number;
  display_order_id: string | null;
  restaurant_name: string;
  branch_name: string | null;
  status: string;
  status_label?: string;
  order_type: string;
  total: string | number;
  items_count?: number;
  created_at: string;
}

export interface CustomerLoyaltyLogItem {
  id: number;
  points: number;
  transaction_type: 'earned' | 'redeemed' | string;
  description: string;
  created_at: string;
  points_change?: number;
  old_points?: number;
  new_points?: number;
  reason?: string;
  adjusted_by?: string;
  timestamp?: string;
}

export interface CustomerDetail extends CustomerProfile {
  date_joined?: string;
  total_orders?: number;
  orders: CustomerOrderSummary[];
  loyalty_history: CustomerLoyaltyLogItem[];
}

export interface PromoCoupon {
  id: number;
  code: string;
  discount_type: 'flat' | 'percentage' | 'FLAT' | 'PERCENTAGE';
  discount_value: string | number;
  min_subtotal?: string | number;
  min_order_amount?: string | number;
  max_discount?: string | number | null;
  max_discount_amount?: string | number | null;
  usage_limit?: number | null;
  max_uses?: number | null;
  per_user_limit?: number | null;
  valid_from?: string;
  valid_to?: string;
  valid_until?: string;
  is_active: boolean;
  restaurant?: number | null;
  restaurant_name?: string | null;
  branch?: number | null;
  branch_name?: string | null;
  used_count?: number;
  times_used?: number;
}

export interface FlashDeal {
  id: number;
  title: string;
  description?: string;
  deal_type?: 'percentage' | 'flat' | 'bogo' | 'combo';
  discount_value?: number | string;
  discount_percentage?: number;
  max_discount?: number | null;
  min_subtotal?: number;
  restaurant?: number | null;
  restaurant_name?: string | null;
  restaurant_slug?: string | null;
  branch?: number | null;
  branch_name?: string | null;
  order_mode?: 'ALL' | 'DELIVERY' | 'PICKUP' | 'DINE_IN';
  item_scope_type?: 'ENTIRE_MENU' | 'CATEGORY' | 'SPECIFIC_ITEMS';
  categories?: number[];
  categories_details?: Array<{ id: number; name: string }>;
  menu_items?: number[];
  menu_items_details?: Array<{ id: number; name: string; price: number; category_name?: string }>;
  timing_type?: 'ONE_TIME' | 'RECURRING_DAILY';
  start_time?: string;
  end_time?: string;
  daily_start_time?: string | null;
  daily_end_time?: string | null;
  active_days?: string[];
  valid_from?: string | null;
  valid_until?: string | null;
  timezone?: string;
  max_orders?: number;
  orders_used?: number;
  current_redemptions?: number;
  redemptions_left?: number | null;
  redemption_reset_frequency?: 'DAILY' | 'LIFETIME';
  priority?: number;
  is_active: boolean;
  is_currently_active?: boolean;
  is_dine_in_only?: boolean;
  image?: string;
  image_url?: string | null;
  discount_display_text?: string;
  window_ends_at?: string | null;
}

export type CustomerTypeFilter = 'active' | 'guests_zero' | 'registered' | 'all';

export interface CustomerDirectoryCounts {
  active: number;
  guests_zero: number;
  registered: number;
  all: number;
}

export const fetchCustomers = async (
  search?: string,
  customerType?: CustomerTypeFilter
): Promise<CustomerProfile[]> => {
  const params: any = {};
  if (search) params.search = search;
  if (customerType) params.customer_type = customerType;
  const response = await api.get('/admin/customers/', { params });
  return Array.isArray(response.data) ? response.data : (response.data?.results || []);
};

export const fetchCustomersDirectory = async (
  search?: string,
  customerType: CustomerTypeFilter = 'active'
): Promise<{ results: CustomerProfile[]; counts?: CustomerDirectoryCounts }> => {
  const params: any = { customer_type: customerType };
  if (search) params.search = search;
  const response = await api.get('/admin/customers/', { params });
  if (Array.isArray(response.data)) {
    return { results: response.data };
  }
  return {
    results: response.data?.results || [],
    counts: response.data?.counts,
  };
};

export const fetchCustomerDetail = async (customerId: number): Promise<CustomerDetail> => {
  const response = await api.get(`/admin/customers/${customerId}/`);
  return response.data;
};

export const adjustCustomerLoyalty = async (
  customerId: number,
  points: number,
  reason: string
): Promise<{ old_points: number; new_points: number }> => {
  const response = await api.patch(`/admin/customers/${customerId}/loyalty/`, {
    loyalty_points: points,
    reason,
  });
  return response.data;
};

export const fetchCoupons = async (): Promise<PromoCoupon[]> => {
  const response = await api.get('/coupons/');
  return Array.isArray(response.data) ? response.data : (response.data?.results || []);
};

const createClientValidationError = (message: string): Error => {
  const err: any = new Error(message);
  err.isValidationError = true;
  err.status = 400;
  return err;
};

const parseIsoDateField = (raw: string, defaultTimeSuffix: string): string => {
  const trimmed = String(raw).trim();
  const parsed = trimmed.includes('T')
    ? new Date(trimmed)
    : new Date(`${trimmed}T${defaultTimeSuffix}`);
  if (Number.isNaN(parsed.getTime())) {
    throw createClientValidationError('Invalid date format. Please use YYYY-MM-DD.');
  }
  return parsed.toISOString();
};

const formatCouponPayload = (data: Partial<PromoCoupon>, isPartial = false) => {
  const payload: any = {};
  if (data.code !== undefined) payload.code = data.code.trim().toUpperCase();
  if (data.discount_type !== undefined) payload.discount_type = data.discount_type.toLowerCase();
  if (data.discount_value !== undefined) payload.discount_value = parseFloat(String(data.discount_value)) || 0;
  if (data.min_subtotal !== undefined || data.min_order_amount !== undefined) {
    const rawMin = data.min_subtotal !== undefined ? data.min_subtotal : data.min_order_amount;
    payload.min_subtotal = parseFloat(String(rawMin)) || 0;
  }
  if (data.max_discount !== undefined || data.max_discount_amount !== undefined) {
    const rawMax = data.max_discount !== undefined ? data.max_discount : data.max_discount_amount;
    if (rawMax === null || rawMax === '') {
      payload.max_discount = null;
    } else {
      const parsedMax = parseFloat(String(rawMax));
      payload.max_discount = Number.isFinite(parsedMax) ? parsedMax : null;
    }
  }
  if (data.usage_limit !== undefined || data.max_uses !== undefined) {
    const rawUsage = data.usage_limit !== undefined ? data.usage_limit : data.max_uses;
    if (rawUsage === null || rawUsage === undefined || String(rawUsage).trim() === '') {
      payload.usage_limit = 0;
    } else {
      const parsedUsage = Number(String(rawUsage).trim());
      if (!Number.isInteger(parsedUsage) || parsedUsage < 0) {
        throw createClientValidationError('Usage limit must be a non-negative integer (use 0 for unlimited).');
      }
      payload.usage_limit = parsedUsage;
    }
  }
  if (data.per_user_limit !== undefined) {
    if (data.per_user_limit === null || String(data.per_user_limit).trim() === '') {
      payload.per_user_limit = 1;
    } else {
      const parsedPerUser = Number(String(data.per_user_limit).trim());
      if (!Number.isInteger(parsedPerUser) || parsedPerUser < 1) {
        throw createClientValidationError('Per-user limit must be a whole number of at least 1.');
      }
      payload.per_user_limit = parsedPerUser;
    }
  }
  if (data.valid_from !== undefined) {
    if (data.valid_from && String(data.valid_from).trim()) {
      payload.valid_from = parseIsoDateField(String(data.valid_from), '00:00:00+05:00');
    } else if (!isPartial) {
      payload.valid_from = new Date(Date.now() - 60000).toISOString();
    } else {
      payload.valid_from = null;
    }
  } else if (!isPartial) {
    payload.valid_from = new Date(Date.now() - 60000).toISOString();
  }
  if (data.valid_to !== undefined || data.valid_until !== undefined) {
    const rawTo = data.valid_to !== undefined ? data.valid_to : data.valid_until;
    if (rawTo && String(rawTo).trim()) {
      payload.valid_to = parseIsoDateField(String(rawTo), '23:59:59+05:00');
    } else if (!isPartial) {
      payload.valid_to = new Date(Date.now() + 30 * 86400000).toISOString();
    } else {
      payload.valid_to = null;
    }
  } else if (!isPartial) {
    payload.valid_to = new Date(Date.now() + 30 * 86400000).toISOString();
  }
  if (data.is_active !== undefined) payload.is_active = data.is_active;
  if (data.restaurant !== undefined) payload.restaurant = data.restaurant || null;
  if (data.branch !== undefined) payload.branch = data.branch || null;
  return payload;
};

export const createCoupon = async (data: Partial<PromoCoupon>): Promise<PromoCoupon> => {
  const formattedData = formatCouponPayload(data, false);
  const response = await api.post('/coupons/', formattedData);
  return response.data;
};

export const updateCoupon = async (id: number, data: Partial<PromoCoupon>): Promise<PromoCoupon> => {
  const formattedData = formatCouponPayload(data, true);
  const response = await api.patch(`/coupons/${id}/`, formattedData);
  return response.data;
};

export const deleteCoupon = async (id: number): Promise<void> => {
  await api.delete(`/coupons/${id}/`);
};

export const fetchFlashDeals = async (): Promise<FlashDeal[]> => {
  const response = await api.get('/flash-deals/');
  return Array.isArray(response.data) ? response.data : (response.data?.results || []);
};

const formatFlashDealPayload = (data: Partial<FlashDeal>, isPartial = false) => {
  const payload: any = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) {
      payload[key] = value;
    }
  }
  if (data.title !== undefined) payload.title = data.title.trim();
  if (data.description !== undefined) payload.description = data.description.trim();

  if (!isPartial || data.deal_type !== undefined) {
    payload.deal_type = data.deal_type || 'percentage';
  }
  if (!isPartial || data.discount_value !== undefined || data.discount_percentage !== undefined) {
    const val = data.discount_value !== undefined
      ? data.discount_value
      : (data.discount_percentage !== undefined ? data.discount_percentage : 0);
    payload.discount_value = parseFloat(String(val)) || 0;
  }
  delete payload.discount_percentage;

  if (data.max_discount !== undefined) {
    if (data.max_discount === null || String(data.max_discount).trim() === '') {
      payload.max_discount = null;
    } else {
      const parsedMax = parseFloat(String(data.max_discount));
      payload.max_discount = Number.isFinite(parsedMax) ? parsedMax : null;
    }
  }
  if (data.min_subtotal !== undefined) {
    const parsedMin = parseFloat(String(data.min_subtotal));
    payload.min_subtotal = Number.isFinite(parsedMin) ? parsedMin : 0;
  }
  if (data.start_time !== undefined) {
    if (data.start_time && String(data.start_time).trim()) {
      payload.start_time = parseIsoDateField(String(data.start_time), '00:00:00Z');
    } else {
      payload.start_time = null;
    }
  }
  if (data.end_time !== undefined) {
    if (data.end_time && String(data.end_time).trim()) {
      payload.end_time = parseIsoDateField(String(data.end_time), '23:59:59Z');
    } else {
      payload.end_time = null;
    }
  }
  if (data.is_active !== undefined) payload.is_active = data.is_active;
  return payload;
};

export const createFlashDeal = async (data: Partial<FlashDeal>): Promise<FlashDeal> => {
  const formattedData = formatFlashDealPayload(data, false);
  const response = await api.post('/flash-deals/', formattedData);
  return response.data;
};

export const updateFlashDeal = async (id: number, data: Partial<FlashDeal>): Promise<FlashDeal> => {
  const formattedData = formatFlashDealPayload(data, true);
  const response = await api.patch(`/flash-deals/${id}/`, formattedData);
  return response.data;
};

export const deleteFlashDeal = async (id: number): Promise<void> => {
  await api.delete(`/flash-deals/${id}/`);
};

export const sendPushBroadcast = async (payload: {
  title: string;
  body: string;
  target: 'all' | number;
}): Promise<any> => {
  const response = await api.post('/admin/notifications/send/', payload);
  return response.data;
};

export const fetchNotificationHistory = async (limit = 20): Promise<any[]> => {
  const response = await api.get('/admin/notifications/history/', { params: { limit } });
  const results = Array.isArray(response.data) ? response.data : (response.data?.results || []);
  return results;
};

export interface CustomerReview {
  id: number;
  restaurant: number;
  restaurant_name: string;
  order: number | null;
  user: number | null;
  user_name: string;
  rating: number;
  comment: string;
  created_at: string;
}

export const fetchReviews = async (params?: {
  restaurant_id?: number | string;
  restaurant_slug?: string;
}): Promise<CustomerReview[]> => {
  const response = await api.get('/admin/reviews/', { params });
  return Array.isArray(response.data) ? response.data : (response.data?.results || []);
};

// ─── Dine-In Video Posts & Highlights ───────────────────────────────────────

export interface DineInMediaPost {
  id: number;
  restaurant: number;
  restaurant_name: string;
  restaurant_logo?: string | null;
  branch?: number | null;
  branch_name?: string;
  title: string;
  caption: string;
  media_type: 'VIDEO' | 'IMAGE';
  media_url: string;
  cloudinary_public_id?: string;
  thumbnail_url?: string;
  linked_menu_item?: number | null;
  linked_item_details?: {
    id: number;
    name: string;
    price: number;
    image: string | null;
    is_available: boolean;
    category_name: string;
  } | null;
  is_active: boolean;
  created_by?: number | null;
  created_at: string;
  active_count_for_restaurant: number;
  max_quota: number;
}

export const fetchDineInPosts = async (params?: {
  restaurant_id?: number | string;
  branch_id?: number | string;
  include_inactive?: boolean;
  _t?: number;
}): Promise<DineInMediaPost[]> => {
  const mergedParams = { ...params, _t: Date.now() };
  const response = await api.get('/dine-in-posts/', { params: mergedParams });
  return Array.isArray(response.data) ? response.data : (response.data?.results || []);
};

export const createDineInPost = async (
  data: FormData | Record<string, any>,
  onProgress?: (percent: number) => void
): Promise<DineInMediaPost> => {
  const isForm =
    data instanceof FormData ||
    (data && typeof (data as any).append === 'function') ||
    Boolean((data as any)?._parts);

  const config: AxiosRequestConfig = {
    timeout: isForm ? 180000 : 25000,
    onUploadProgress: (progressEvent) => {
      if (progressEvent.total && onProgress) {
        const percent = Math.min(
          99,
          Math.max(1, Math.round((progressEvent.loaded * 100) / progressEvent.total))
        );
        onProgress(percent);
      }
    },
  };
  if (isForm) {
    config.transformRequest = (d) => d;
  }
  const response = await api.post('/dine-in-posts/', data, config);
  if (onProgress) {
    onProgress(100);
  }
  return response.data;
};

export const updateDineInPost = async (
  id: number,
  data: FormData | Record<string, any>,
  onProgress?: (percent: number) => void
): Promise<DineInMediaPost> => {
  const isForm =
    data instanceof FormData ||
    (data && typeof (data as any).append === 'function') ||
    Boolean((data as any)?._parts);

  const config: AxiosRequestConfig = {
    params: { include_inactive: true },
    timeout: isForm ? 180000 : 25000,
    onUploadProgress: (progressEvent) => {
      if (progressEvent.total && onProgress) {
        const percent = Math.min(
          99,
          Math.max(1, Math.round((progressEvent.loaded * 100) / progressEvent.total))
        );
        onProgress(percent);
      }
    },
  };
  if (isForm) {
    config.transformRequest = (d) => d;
  }
  const response = await api.patch(`/dine-in-posts/${id}/`, data, config);
  if (onProgress) {
    onProgress(100);
  }
  return response.data;
};

export const deleteDineInPost = async (id: number): Promise<void> => {
  await api.delete(`/dine-in-posts/${id}/`, { params: { include_inactive: true } });
};






