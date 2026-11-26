import { createSlice, createAsyncThunk, PayloadAction } from '@reduxjs/toolkit';
import {
  fetchStaffManagers,
  createStaffManager,
  updateManager,
  deleteManager,
  changeManagerPassword,
  fetchAdminBranches,
  createBranch,
  updateBranch,
  deleteBranch,
  uploadRestaurantLogo,
  sanitizeErrorMessage,
  StaffManager,
  UpdateManagerPayload,
  BranchData,
} from '../services/api';
import { logoutStaffThunk, setSessionExpired } from './authSlice';

export interface TenantState {
  managers: StaffManager[];
  branches: BranchData[];
  branchesLoading: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  isSubmitting: boolean;
  error: string | null;
}

const initialState: TenantState = {
  managers: [],
  branches: [],
  branchesLoading: false,
  isLoading: false,
  isRefreshing: false,
  isSubmitting: false,
  error: null,
};

export const fetchManagersThunk = createAsyncThunk(
  'tenant/fetchManagers',
  async (params: { isRefresh?: boolean } | undefined, { rejectWithValue }) => {
    try {
      const managers = await fetchStaffManagers();
      return managers;
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const createManagerThunk = createAsyncThunk(
  'tenant/createManager',
  async (
    data: {
      restaurant_id: number;
      branch_id: number;
      notification_email: string;
      password?: string;
    },
    { rejectWithValue }
  ) => {
    try {
      const result = await createStaffManager(data);
      return result;
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const updateManagerThunk = createAsyncThunk(
  'tenant/updateManager',
  async (
    { managerId, data }: { managerId: number; data: UpdateManagerPayload },
    { rejectWithValue }
  ) => {
    try {
      return await updateManager(managerId, data);
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const deleteManagerThunk = createAsyncThunk(
  'tenant/deleteManager',
  async (managerId: number, { rejectWithValue }) => {
    try {
      await deleteManager(managerId);
      return managerId;
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const changeManagerPasswordThunk = createAsyncThunk(
  'tenant/changeManagerPassword',
  async (
    { managerId, password }: { managerId: number; password: string },
    { rejectWithValue }
  ) => {
    try {
      const result = await changeManagerPassword(managerId, password);
      return { managerId, result };
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const fetchAdminBranchesThunk = createAsyncThunk(
  'tenant/fetchAdminBranches',
  async (restaurantId: number | undefined, { rejectWithValue }) => {
    try {
      return await fetchAdminBranches(restaurantId);
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const createBranchThunk = createAsyncThunk(
  'tenant/createBranch',
  async (data: Partial<BranchData>, { rejectWithValue }) => {
    try {
      return await createBranch(data);
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const updateBranchThunk = createAsyncThunk(
  'tenant/updateBranch',
  async ({ id, data }: { id: number; data: Partial<BranchData> }, { rejectWithValue }) => {
    try {
      return await updateBranch(id, data);
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const deleteBranchThunk = createAsyncThunk(
  'tenant/deleteBranch',
  async (id: number, { rejectWithValue }) => {
    try {
      await deleteBranch(id);
      return id;
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

export const uploadRestaurantLogoThunk = createAsyncThunk(
  'tenant/uploadRestaurantLogo',
  async ({ restaurantId, formData }: { restaurantId: number; formData: FormData }, { rejectWithValue }) => {
    try {
      return await uploadRestaurantLogo(restaurantId, formData);
    } catch (err: any) {
      return rejectWithValue(sanitizeErrorMessage(err));
    }
  }
);

const tenantSlice = createSlice({
  name: 'tenant',
  initialState,
  reducers: {
    clearTenantError: (state) => {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    // Fetch Managers
    builder.addCase(fetchManagersThunk.pending, (state, action) => {
      if (action.meta.arg?.isRefresh) {
        state.isRefreshing = true;
      } else if (state.managers.length === 0) {
        state.isLoading = true;
      }
      state.error = null;
    });
    builder.addCase(
      fetchManagersThunk.fulfilled,
      (state, action: PayloadAction<StaffManager[]>) => {
        state.isLoading = false;
        state.isRefreshing = false;
        state.managers = action.payload;
        state.error = null;
      }
    );
    builder.addCase(fetchManagersThunk.rejected, (state, action) => {
      state.isLoading = false;
      state.isRefreshing = false;
      state.error = (action.payload as string) || 'Failed to load staff managers';
    });

    // Create Manager
    builder.addCase(createManagerThunk.pending, (state) => {
      state.isSubmitting = true;
      state.error = null;
    });
    builder.addCase(createManagerThunk.fulfilled, (state) => {
      state.isSubmitting = false;
    });
    builder.addCase(createManagerThunk.rejected, (state, action) => {
      state.isSubmitting = false;
      state.error = (action.payload as string) || 'Failed to create manager account';
    });

    // Update Manager
    builder.addCase(updateManagerThunk.pending, (state) => {
      state.isSubmitting = true;
      state.error = null;
    });
    builder.addCase(updateManagerThunk.fulfilled, (state, action: PayloadAction<StaffManager>) => {
      state.isSubmitting = false;
      const idx = state.managers.findIndex((m) => m.id === action.payload.id);
      if (idx !== -1) {
        state.managers[idx] = { ...state.managers[idx], ...action.payload };
      }
    });
    builder.addCase(updateManagerThunk.rejected, (state, action) => {
      state.isSubmitting = false;
      state.error = (action.payload as string) || 'Failed to update manager account';
    });

    // Delete Manager
    builder.addCase(deleteManagerThunk.pending, (state) => {
      state.isSubmitting = true;
      state.error = null;
    });
    builder.addCase(deleteManagerThunk.fulfilled, (state, action: PayloadAction<number>) => {
      state.isSubmitting = false;
      state.managers = state.managers.filter((m) => m.id !== action.payload);
    });
    builder.addCase(deleteManagerThunk.rejected, (state, action) => {
      state.isSubmitting = false;
      state.error = (action.payload as string) || 'Failed to delete manager account';
    });

    // Change Password
    builder.addCase(changeManagerPasswordThunk.pending, (state) => {
      state.isSubmitting = true;
      state.error = null;
    });
    builder.addCase(changeManagerPasswordThunk.fulfilled, (state) => {
      state.isSubmitting = false;
    });
    builder.addCase(changeManagerPasswordThunk.rejected, (state, action) => {
      state.isSubmitting = false;
      state.error = (action.payload as string) || 'Failed to change password';
    });

    // Branches
    builder.addCase(fetchAdminBranchesThunk.pending, (state) => {
      state.branchesLoading = true;
      state.error = null;
    });
    builder.addCase(fetchAdminBranchesThunk.fulfilled, (state, action: PayloadAction<BranchData[]>) => {
      state.branchesLoading = false;
      state.branches = action.payload;
    });
    builder.addCase(fetchAdminBranchesThunk.rejected, (state, action) => {
      state.branchesLoading = false;
      state.error = (action.payload as string) || 'Failed to fetch branches';
    });

    builder.addCase(createBranchThunk.pending, (state) => {
      state.isSubmitting = true;
      state.error = null;
    });
    builder.addCase(createBranchThunk.fulfilled, (state, action: PayloadAction<BranchData>) => {
      state.isSubmitting = false;
      state.branches.push(action.payload);
    });
    builder.addCase(createBranchThunk.rejected, (state, action) => {
      state.isSubmitting = false;
      state.error = (action.payload as string) || 'Failed to create branch';
    });

    builder.addCase(updateBranchThunk.pending, (state) => {
      state.isSubmitting = true;
      state.error = null;
    });
    builder.addCase(updateBranchThunk.fulfilled, (state, action: PayloadAction<BranchData>) => {
      state.isSubmitting = false;
      const idx = state.branches.findIndex((b) => b.id === action.payload.id);
      if (idx !== -1) {
        state.branches[idx] = { ...state.branches[idx], ...action.payload };
      }
    });
    builder.addCase(updateBranchThunk.rejected, (state, action) => {
      state.isSubmitting = false;
      state.error = (action.payload as string) || 'Failed to update branch';
    });

    builder.addCase(deleteBranchThunk.pending, (state) => {
      state.isSubmitting = true;
      state.error = null;
    });
    builder.addCase(deleteBranchThunk.fulfilled, (state, action: PayloadAction<number>) => {
      state.isSubmitting = false;
      state.branches = state.branches.filter((b) => b.id !== action.payload);
    });
    builder.addCase(deleteBranchThunk.rejected, (state, action) => {
      state.isSubmitting = false;
      state.error = (action.payload as string) || 'Failed to delete branch';
    });

    builder.addCase(uploadRestaurantLogoThunk.pending, (state) => {
      state.isSubmitting = true;
      state.error = null;
    });
    builder.addCase(uploadRestaurantLogoThunk.fulfilled, (state) => {
      state.isSubmitting = false;
    });
    builder.addCase(uploadRestaurantLogoThunk.rejected, (state, action) => {
      state.isSubmitting = false;
      state.error = (action.payload as string) || 'Failed to upload restaurant logo';
    });

    // Cross-slice auth purge
    builder.addCase(logoutStaffThunk.fulfilled, () => initialState);
    builder.addCase(logoutStaffThunk.rejected, () => initialState);
    builder.addCase(setSessionExpired, () => initialState);
  },
});

export const { clearTenantError } = tenantSlice.actions;
export default tenantSlice.reducer;
