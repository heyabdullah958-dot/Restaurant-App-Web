import { createSlice, createAsyncThunk, PayloadAction } from '@reduxjs/toolkit';
import {
  fetchCoupons,
  createCoupon,
  updateCoupon,
  deleteCoupon,
  fetchFlashDeals,
  createFlashDeal,
  updateFlashDeal,
  deleteFlashDeal,
  sanitizeErrorMessage,
  PromoCoupon,
  FlashDeal,
} from '../services/api';
import { logoutStaffThunk, setSessionExpired } from './authSlice';

export interface PromoState {
  coupons: PromoCoupon[];
  flashDeals: FlashDeal[];
  isLoading: boolean;
  isRefreshing: boolean;
  isSubmitting: boolean;
  error: string | null;
}

const initialState: PromoState = {
  coupons: [],
  flashDeals: [],
  isLoading: false,
  isRefreshing: false,
  isSubmitting: false,
  error: null,
};

export const fetchCouponsThunk = createAsyncThunk(
  'promo/fetchCoupons',
  async (params: { isRefresh?: boolean } | undefined, { rejectWithValue }) => {
    try {
      const coupons = await fetchCoupons();
      return coupons;
    } catch (err: any) {
      const msg = err?.response?.data?.detail || err?.message || 'Failed to fetch promo coupons';
      return rejectWithValue(msg);
    }
  }
);

export const createCouponThunk = createAsyncThunk(
  'promo/createCoupon',
  async (data: Partial<PromoCoupon>, { rejectWithValue }) => {
    try {
      return await createCoupon(data);
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const updateCouponThunk = createAsyncThunk(
  'promo/updateCoupon',
  async (
    { id, data }: { id: number; data: Partial<PromoCoupon> },
    { rejectWithValue }
  ) => {
    try {
      return await updateCoupon(id, data);
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const deleteCouponThunk = createAsyncThunk(
  'promo/deleteCoupon',
  async (id: number, { rejectWithValue }) => {
    try {
      await deleteCoupon(id);
      return id;
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const fetchFlashDealsThunk = createAsyncThunk(
  'promo/fetchFlashDeals',
  async (params: { isRefresh?: boolean } | undefined, { rejectWithValue }) => {
    try {
      const flashDeals = await fetchFlashDeals();
      return flashDeals;
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const createFlashDealThunk = createAsyncThunk(
  'promo/createFlashDeal',
  async (data: Partial<FlashDeal>, { rejectWithValue }) => {
    try {
      return await createFlashDeal(data);
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const updateFlashDealThunk = createAsyncThunk(
  'promo/updateFlashDeal',
  async (
    { id, data }: { id: number; data: Partial<FlashDeal> },
    { rejectWithValue }
  ) => {
    try {
      return await updateFlashDeal(id, data);
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const deleteFlashDealThunk = createAsyncThunk(
  'promo/deleteFlashDeal',
  async (id: number, { rejectWithValue }) => {
    try {
      await deleteFlashDeal(id);
      return id;
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

const promoSlice = createSlice({
  name: 'promo',
  initialState,
  reducers: {
    clearPromoError: (state) => {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    // Fetch Coupons
    builder.addCase(fetchCouponsThunk.pending, (state, action) => {
      if (action.meta.arg?.isRefresh) {
        state.isRefreshing = true;
      } else if (state.coupons.length === 0) {
        state.isLoading = true;
      }
      state.error = null;
    });
    builder.addCase(fetchCouponsThunk.fulfilled, (state, action: PayloadAction<PromoCoupon[]>) => {
      state.isLoading = false;
      state.isRefreshing = false;
      state.coupons = action.payload;
    });
    builder.addCase(fetchCouponsThunk.rejected, (state, action) => {
      state.isLoading = false;
      state.isRefreshing = false;
      state.error = (action.payload as string) || 'Failed to load coupons';
    });

    // Create Coupon
    builder.addCase(createCouponThunk.pending, (state) => {
      state.isSubmitting = true;
      state.error = null;
    });
    builder.addCase(createCouponThunk.fulfilled, (state, action: PayloadAction<PromoCoupon>) => {
      state.isSubmitting = false;
      state.coupons.unshift(action.payload);
    });
    builder.addCase(createCouponThunk.rejected, (state, action) => {
      state.isSubmitting = false;
      state.error = (action.payload as string) || 'Failed to create promo coupon';
    });

    // Update Coupon (with optimistic toggle feedback & revert on failure)
    builder.addCase(updateCouponThunk.pending, (state, action) => {
      state.isSubmitting = true;
      state.error = null;
      const { id, data } = action.meta.arg;
      if (data.is_active !== undefined) {
        const index = state.coupons.findIndex((c) => c.id === id);
        if (index !== -1) {
          state.coupons[index].is_active = data.is_active;
        }
      }
    });
    builder.addCase(updateCouponThunk.fulfilled, (state, action: PayloadAction<PromoCoupon>) => {
      state.isSubmitting = false;
      const index = state.coupons.findIndex((c) => c.id === action.payload.id);
      if (index !== -1) {
        state.coupons[index] = action.payload;
      }
    });
    builder.addCase(updateCouponThunk.rejected, (state, action) => {
      state.isSubmitting = false;
      state.error = (action.payload as string) || 'Failed to update promo coupon';
      const { id, data } = action.meta.arg;
      if (data.is_active !== undefined) {
        const index = state.coupons.findIndex((c) => c.id === id);
        if (index !== -1) {
          state.coupons[index].is_active = !data.is_active;
        }
      }
    });

    // Delete Coupon
    builder.addCase(deleteCouponThunk.pending, (state) => {
      state.isSubmitting = true;
      state.error = null;
    });
    builder.addCase(deleteCouponThunk.fulfilled, (state, action: PayloadAction<number>) => {
      state.isSubmitting = false;
      state.coupons = state.coupons.filter((c) => c.id !== action.payload);
    });
    builder.addCase(deleteCouponThunk.rejected, (state, action) => {
      state.isSubmitting = false;
      state.error = (action.payload as string) || 'Failed to delete promo coupon';
    });

    // Fetch Flash Deals
    builder.addCase(fetchFlashDealsThunk.pending, (state, action) => {
      if (action.meta.arg?.isRefresh) {
        state.isRefreshing = true;
      } else if (state.flashDeals.length === 0) {
        state.isLoading = true;
      }
      state.error = null;
    });
    builder.addCase(fetchFlashDealsThunk.fulfilled, (state, action: PayloadAction<FlashDeal[]>) => {
      state.isLoading = false;
      state.isRefreshing = false;
      state.flashDeals = action.payload;
    });
    builder.addCase(fetchFlashDealsThunk.rejected, (state, action) => {
      state.isLoading = false;
      state.isRefreshing = false;
      state.error = (action.payload as string) || 'Failed to load flash deals';
    });

    // Create Flash Deal
    builder.addCase(createFlashDealThunk.pending, (state) => {
      state.isSubmitting = true;
      state.error = null;
    });
    builder.addCase(createFlashDealThunk.fulfilled, (state, action: PayloadAction<FlashDeal>) => {
      state.isSubmitting = false;
      state.flashDeals.unshift(action.payload);
    });
    builder.addCase(createFlashDealThunk.rejected, (state, action) => {
      state.isSubmitting = false;
      state.error = (action.payload as string) || 'Failed to create flash deal';
    });

    // Update Flash Deal
    builder.addCase(updateFlashDealThunk.pending, (state) => {
      state.isSubmitting = true;
      state.error = null;
    });
    builder.addCase(updateFlashDealThunk.fulfilled, (state, action: PayloadAction<FlashDeal>) => {
      state.isSubmitting = false;
      const index = state.flashDeals.findIndex((f) => f.id === action.payload.id);
      if (index !== -1) {
        state.flashDeals[index] = action.payload;
      }
    });
    builder.addCase(updateFlashDealThunk.rejected, (state, action) => {
      state.isSubmitting = false;
      state.error = (action.payload as string) || 'Failed to update flash deal';
    });

    // Delete Flash Deal
    builder.addCase(deleteFlashDealThunk.pending, (state) => {
      state.isSubmitting = true;
      state.error = null;
    });
    builder.addCase(deleteFlashDealThunk.fulfilled, (state, action: PayloadAction<number>) => {
      state.isSubmitting = false;
      state.flashDeals = state.flashDeals.filter((f) => f.id !== action.payload);
    });
    builder.addCase(deleteFlashDealThunk.rejected, (state, action) => {
      state.isSubmitting = false;
      state.error = (action.payload as string) || 'Failed to delete flash deal';
    });

    // Cross-slice auth purge
    builder.addCase(logoutStaffThunk.fulfilled, () => initialState);
    builder.addCase(logoutStaffThunk.rejected, () => initialState);
    builder.addCase(setSessionExpired, () => initialState);
  },
});

export const { clearPromoError } = promoSlice.actions;
export default promoSlice.reducer;
