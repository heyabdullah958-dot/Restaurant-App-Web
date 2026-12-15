import { createSlice, createAsyncThunk, PayloadAction } from '@reduxjs/toolkit';
import {
  fetchCustomersDirectory,
  fetchCustomerDetail,
  adjustCustomerLoyalty,
  CustomerProfile,
  CustomerDetail,
  CustomerDirectoryCounts,
  CustomerTypeFilter,
  sanitizeErrorMessage,
} from '../services/api';
import { logoutStaffThunk, setSessionExpired } from './authSlice';

export interface CustomerState {
  customers: CustomerProfile[];
  counts: CustomerDirectoryCounts;
  customerType: CustomerTypeFilter;
  selectedCustomerDetail: CustomerDetail | null;
  isLoading: boolean;
  isRefreshing: boolean;
  isSubmitting: boolean;
  isDetailLoading: boolean;
  error: string | null;
  detailError: string | null;
  searchQuery: string;
}

const initialState: CustomerState = {
  customers: [],
  counts: { active: 0, guests_zero: 0, registered: 0, all: 0 },
  customerType: 'active',
  selectedCustomerDetail: null,
  isLoading: false,
  isRefreshing: false,
  isSubmitting: false,
  isDetailLoading: false,
  error: null,
  detailError: null,
  searchQuery: '',
};

export const fetchCustomersThunk = createAsyncThunk(
  'customer/fetchCustomers',
  async (
    params: { search?: string; customerType?: CustomerTypeFilter; isRefresh?: boolean } | undefined,
    { getState, rejectWithValue }
  ) => {
    try {
      const state = getState() as { customer: CustomerState };
      const resolvedType = params?.customerType ?? state.customer.customerType ?? 'active';
      return await fetchCustomersDirectory(params?.search, resolvedType);
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const fetchCustomerDetailThunk = createAsyncThunk(
  'customer/fetchCustomerDetail',
  async (customerId: number, { rejectWithValue }) => {
    try {
      return await fetchCustomerDetail(customerId);
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const adjustLoyaltyThunk = createAsyncThunk(
  'customer/adjustLoyalty',
  async (
    {
      customerId,
      points,
      reason,
    }: { customerId: number; points: number; reason: string },
    { rejectWithValue }
  ) => {
    try {
      const result = await adjustCustomerLoyalty(customerId, points, reason);
      return { customerId, newPoints: result.new_points };
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

const customerSlice = createSlice({
  name: 'customer',
  initialState,
  reducers: {
    setCustomerSearchQuery: (state, action: PayloadAction<string>) => {
      state.searchQuery = action.payload;
    },
    setCustomerTypeFilter: (state, action: PayloadAction<CustomerTypeFilter>) => {
      state.customerType = action.payload;
    },
    clearCustomerError: (state) => {
      state.error = null;
      state.detailError = null;
    },
    clearSelectedCustomerDetail: (state) => {
      state.selectedCustomerDetail = null;
      state.detailError = null;
      state.isDetailLoading = false;
    },
  },
  extraReducers: (builder) => {
    // Fetch Customers
    builder.addCase(fetchCustomersThunk.pending, (state, action) => {
      if (action.meta.arg?.isRefresh) {
        state.isRefreshing = true;
      } else {
        state.isLoading = true;
      }
      state.error = null;
    });
    builder.addCase(
      fetchCustomersThunk.fulfilled,
      (state, action: PayloadAction<{ results: CustomerProfile[]; counts?: CustomerDirectoryCounts }>) => {
        state.isLoading = false;
        state.isRefreshing = false;
        state.customers = action.payload.results;
        if (action.payload.counts) {
          state.counts = action.payload.counts;
        }
        state.error = null;
      }
    );
    builder.addCase(fetchCustomersThunk.rejected, (state, action) => {
      state.isLoading = false;
      state.isRefreshing = false;
      state.error = (action.payload as string) || 'Failed to load customers';
    });

    // Fetch Customer Detail (Order History + Loyalty Audit Log)
    builder.addCase(fetchCustomerDetailThunk.pending, (state) => {
      state.isDetailLoading = true;
      state.detailError = null;
    });
    builder.addCase(
      fetchCustomerDetailThunk.fulfilled,
      (state, action: PayloadAction<CustomerDetail>) => {
        state.isDetailLoading = false;
        state.selectedCustomerDetail = action.payload;
        state.detailError = null;
      }
    );
    builder.addCase(fetchCustomerDetailThunk.rejected, (state, action) => {
      state.isDetailLoading = false;
      state.detailError = (action.payload as string) || 'Failed to load customer details';
    });

    // Adjust Loyalty
    builder.addCase(adjustLoyaltyThunk.pending, (state) => {
      state.isSubmitting = true;
      state.error = null;
    });
    builder.addCase(
      adjustLoyaltyThunk.fulfilled,
      (state, action: PayloadAction<{ customerId: number; newPoints: number }>) => {
        state.isSubmitting = false;
        const index = state.customers.findIndex((c) => c.id === action.payload.customerId);
        if (index !== -1) {
          state.customers[index].loyalty_points = action.payload.newPoints;
        }
        if (state.selectedCustomerDetail?.id === action.payload.customerId) {
          state.selectedCustomerDetail.loyalty_points = action.payload.newPoints;
        }
      }
    );
    builder.addCase(adjustLoyaltyThunk.rejected, (state, action) => {
      state.isSubmitting = false;
      state.error = (action.payload as string) || 'Failed to adjust loyalty points';
    });

    // Cross-slice auth purge
    builder.addCase(logoutStaffThunk.fulfilled, () => initialState);
    builder.addCase(logoutStaffThunk.rejected, () => initialState);
    builder.addCase(setSessionExpired, () => initialState);
  },
});

export const {
  setCustomerSearchQuery,
  setCustomerTypeFilter,
  clearCustomerError,
  clearSelectedCustomerDetail,
} = customerSlice.actions;
export default customerSlice.reducer;
