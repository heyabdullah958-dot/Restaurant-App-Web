import React, { useState } from 'react';
import { useAdmin, computeStoreOpenStatus } from '../AdminContext';
import { AnalyticsCharts } from '../components/AnalyticsCharts';

import { 
  ShoppingBag, 
  TrendingUp, 
  Clock, 
  Layers, 
  MapPin, 
  Phone,
  CheckCircle2,
  AlertCircle,
  Camera,
  Trash2,
  Eye,
  X,
  Settings,
  Save,
  Loader2,
  Star
} from 'lucide-react';
import { fetchReviews } from '../services/api';

export const BranchDashboard: React.FC = () => {
  const { user, selectedBrandId, restaurants, orders, setView, updateRestaurantBanner, removeRestaurantBanner, updateRestaurantDetails, updateBranchDetails } = useAdmin();
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  // Edit Branch Modal state
  const [showEditModal, setShowEditModal] = useState(false);
  const [editPhone, setEditPhone] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);
  const [isSavingDetails, setIsSavingDetails] = useState(false);
  const [timeframe, setTimeframe] = useState<'today' | 'week' | 'month' | 'all'>('today');

  // Customer Reviews state
  const [reviews, setReviews] = useState<any[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(false);

  const isSuper = user?.role === 'super_admin';
  const managerRestId = isSuper ? selectedBrandId : (user?.restaurantId || selectedBrandId);
  const restaurant = restaurants.find((r) => r.id === managerRestId) || restaurants.find((r) => user?.username?.toLowerCase().includes(r.slug)) || restaurants[0];
  
  const currentBranch = restaurant && (restaurant as any).branches && (restaurant as any).branches.length > 0
    ? ((restaurant as any).branches.find((b: any) => b.id === user?.branchId) || (restaurant as any).branches[0])
    : null;

  if (!restaurant) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="text-center">
          <h2 className="text-xl font-bold text-slate-400">No Restaurant Data Available</h2>
          <p className="text-sm text-slate-500 mt-2">Unable to load restaurant details. Please check your connection or API status.</p>
        </div>
      </div>
    );
  }

  // Automatically sync modal input fields with live branch/restaurant data
  React.useEffect(() => {
    if (showEditModal) {
      const targetPhone = currentBranch ? (currentBranch.phone || restaurant.phone || '') : (restaurant.phone || '');
      const targetCity = currentBranch ? (currentBranch.address || restaurant.address || restaurant.city || '') : (restaurant.address || restaurant.city || '');
      const targetActive = currentBranch ? (currentBranch.is_active !== undefined ? currentBranch.is_active : true) : restaurant.is_active;

      setEditPhone((prev) => prev === targetPhone ? prev : targetPhone);
      setEditCity((prev) => prev === targetCity ? prev : targetCity);
      setEditIsActive((prev) => prev === targetActive ? prev : targetActive);
    }
  }, [restaurant, currentBranch, showEditModal]);


  // Fetch customer reviews for this restaurant
  React.useEffect(() => {
    if (restaurant?.id) {
      setLoadingReviews(true);
      fetchReviews({ restaurant_id: restaurant.id })
        .then((res: any) => {
          const list = Array.isArray(res) ? res : (res?.results || []);
          setReviews(list);
        })
        .catch(() => setReviews([]))
        .finally(() => setLoadingReviews(false));
    }
  }, [restaurant?.id]);


  // Filter orders for this restaurant and branch (robust casting)
  const brandOrders = orders.filter((o) => {
    const isRestaurantMatch = (
      Number(o.restaurant_id) === Number(restaurant.id) ||
      (o.restaurant_name && restaurant.name && 
       o.restaurant_name.toLowerCase().replace(/[^a-z0-9]/g, '') === restaurant.name.toLowerCase().replace(/[^a-z0-9]/g, ''))
    );
    if (!isRestaurantMatch) return false;
    if (currentBranch?.id && o.branch_id) {
      return Number(o.branch_id) === Number(currentBranch.id);
    }
    return true;
  });
  const pendingOrdersCount = brandOrders.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled').length;

  // Calculate live stats based on timeframe (Delivered-Only Revenue Accounting)
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfWeek = new Date(startOfToday);
  startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay());
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  let filteredBrandOrders = brandOrders;
  if (timeframe === 'today') {
    filteredBrandOrders = brandOrders.filter((o) => new Date(o.created_at) >= startOfToday);
  } else if (timeframe === 'week') {
    filteredBrandOrders = brandOrders.filter((o) => new Date(o.created_at) >= startOfWeek);
  } else if (timeframe === 'month') {
    filteredBrandOrders = brandOrders.filter((o) => new Date(o.created_at) >= startOfMonth);
  }

  // Strictly filter by status === 'delivered' for revenue accounting
  const liveDeliveredOrders = filteredBrandOrders.filter((o) => o.status === 'delivered');
  const liveRevenue = liveDeliveredOrders.reduce((sum, o) => sum + o.total, 0);
  const liveOrdersCount = filteredBrandOrders.length;
  
  // All time aggregates for reference in subtitles (strictly delivered)
  const allTimeDeliveredOrders = brandOrders.filter((o) => o.status === 'delivered');
  const allTimeRevenue = allTimeDeliveredOrders.reduce((sum, o) => sum + o.total, 0);
  const allTimeOrdersCount = brandOrders.length;

  const displayRevenue = liveRevenue;
  const displayOrdersCount = liveOrdersCount;


  // Decide brand color
  const getBrandColor = () => {
    switch (restaurant.slug) {
      case 'seenbanao': return '#EA580C';
      case 'dineatblue': return '#0284C7';
      case 'jushhpk': return '#DC2626';
      case 'tandooristoppk': return '#B45309';
      case 'sandmelts': return '#059669';
      case 'birdmanfoodspk': return '#9333EA';
      case 'getafomo': return '#DB2777';
      default: return '#EA580C';
    }
  };

  const getBrandLightBg = () => {
    switch (restaurant.slug) {
      case 'seenbanao': return 'bg-orange-50 dark:bg-orange-950/20 text-orange-600 border-orange-100 dark:border-orange-900/35';
      case 'dineatblue': return 'bg-sky-50 dark:bg-sky-950/20 text-sky-600 border-sky-100 dark:border-sky-900/35';
      case 'jushhpk': return 'bg-red-50 dark:bg-red-950/20 text-red-600 border-red-100 dark:border-red-900/35';
      case 'tandooristoppk': return 'bg-amber-50 dark:bg-amber-950/20 text-amber-600 border-amber-100 dark:border-amber-900/35';
      case 'sandmelts': return 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 border-emerald-100 dark:border-emerald-900/35';
      case 'birdmanfoodspk': return 'bg-purple-50 dark:bg-purple-950/20 text-purple-600 border-purple-100 dark:border-purple-900/35';
      case 'getafomo': return 'bg-pink-50 dark:bg-pink-950/20 text-pink-600 border-pink-100 dark:border-pink-900/35';
      default: return 'bg-orange-50 text-orange-600 border-orange-100';
    }
  };

  const getSalesCardTitle = () => {
    switch (timeframe) {
      case 'today': return "Today's Brand Sales";
      case 'week': return "Weekly Sales (This Week)";
      case 'month': return "Monthly Sales (This Month)";
      case 'all': return "All-Time Brand Sales";
    }
  };

  const getSalesCardStatus = () => {
    const timeframeText = timeframe === 'today' ? 'today' : timeframe === 'week' ? 'this week' : timeframe === 'month' ? 'this month' : 'all-time';
    return `Total: ${displayOrdersCount} Orders ${timeframeText} (Rs. ${Math.round(allTimeRevenue).toLocaleString()} / ${allTimeOrdersCount} All-time)`;
  };

  const formatOrderTime = (createdAt: string) => {
    const date = new Date(createdAt);
    const now = new Date();

    // Use Intl.DateTimeFormat to force timezone calculation under Asia/Karachi (PKT)
    const optionsDate: Intl.DateTimeFormatOptions = { 
      timeZone: 'Asia/Karachi', 
      year: 'numeric', 
      month: '2-digit', 
      day: '2-digit' 
    };
    
    const fmt = new Intl.DateTimeFormat('en-US', optionsDate);
    const dateStrKarachi = fmt.format(date);
    const nowStrKarachi = fmt.format(now);
    const isToday = dateStrKarachi === nowStrKarachi;

    const timeStr = date.toLocaleTimeString('en-US', {
      timeZone: 'Asia/Karachi',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });

    if (isToday) {
      return `Today, ${timeStr}`;
    } else {
      const datePart = date.toLocaleDateString('en-US', {
        timeZone: 'Asia/Karachi',
        day: '2-digit',
        month: 'short'
      });
      return `${datePart}, ${timeStr}`;
    }
  };

  const stats = [
    {
      title: 'Pending Live Orders',
      value: pendingOrdersCount,
      icon: <ShoppingBag size={20} />,
      status: pendingOrdersCount > 0 ? 'Action Needed' : 'All Clear',
    },
    {
      title: getSalesCardTitle(),
      value: `Rs. ${displayRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      icon: <TrendingUp size={20} />,
      status: getSalesCardStatus(),
    },
    {
      title: 'Avg Delivery Time',
      value: `${restaurant.delivery_time_min}-${restaurant.delivery_time_max} mins`,
      icon: <Clock size={20} />,
      status: `Fee: Rs. ${restaurant.delivery_fee}`,
    },
    {
      title: 'Overall rating score',
      value: `${restaurant.rating > 0 ? restaurant.rating.toFixed(1) : 'New'} / 5.0`,
      icon: <Layers size={20} />,
      status: `Min order: Rs. ${restaurant.min_order_amount}`,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Brand Header Banner */}
      <div className="relative rounded-2xl overflow-hidden shadow-premium bg-slate-900 border border-zinc-200/60 dark:border-slate-800 h-44">
        {restaurant.banner_url || restaurant.cover_url ? (
          <img
            src={restaurant.banner_url || restaurant.cover_url}
            alt={restaurant.name}
            className="w-full h-full object-cover opacity-60"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = 'none';
              (e.target as HTMLImageElement).nextElementSibling?.classList.remove('hidden');
            }}
          />
        ) : null}
        {/* Green gradient fallback */}
        <div
          className={`absolute inset-0 ${
            restaurant.banner_url || restaurant.cover_url ? 'hidden' : 'flex'
          } items-center justify-center`}
          style={{
            background: 'linear-gradient(135deg, #064e3b, #022c22)',
          }}
        >
          <span className="text-4xl opacity-35">🍽️</span>
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-900/30 to-transparent" />

        {/* Upload Banner Button */}
        <button
          type="button"
          onClick={() => document.getElementById(`banner-input-${restaurant.id}`)?.click()}
          className="absolute top-3 right-3 bg-slate-900/70 hover:bg-slate-900 backdrop-blur-md text-slate-200 hover:text-white p-2 rounded-xl transition-all z-10 border border-slate-700/50 shadow-lg flex items-center justify-center hover:scale-[1.04] active:scale-[0.98]"
          title="Upload Cover Banner"
        >
          <Camera size={14} />
        </button>

        {/* Remove Banner Button */}
        {restaurant.banner_url ? (
          <button
            type="button"
            onClick={() => removeRestaurantBanner(restaurant.id)}
            className="absolute top-3 right-12 bg-rose-950/70 hover:bg-rose-900 backdrop-blur-md text-rose-300 hover:text-rose-200 p-2 rounded-xl transition-all z-10 border border-rose-500/30 shadow-lg flex items-center justify-center hover:scale-[1.04] active:scale-[0.98]"
            title="Remove Cover Banner"
          >
            <Trash2 size={14} />
          </button>
        ) : null}

        {/* Preview Banner Button */}
        {restaurant.banner_url ? (
          <button
            type="button"
            onClick={() => setPreviewImage(restaurant.banner_url || null)}
            className="absolute top-3 right-[84px] bg-slate-900/70 hover:bg-slate-900 backdrop-blur-md text-slate-200 hover:text-white p-2 rounded-xl transition-all z-10 border border-slate-700/50 shadow-lg flex items-center justify-center hover:scale-[1.04] active:scale-[0.98]"
            title="Preview Cover Banner"
          >
            <Eye size={14} />
          </button>
        ) : null}

        {/* Hidden file input */}
        <input
          type="file"
          id={`banner-input-${restaurant.id}`}
          className="hidden"
          accept="image/*"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              updateRestaurantBanner(restaurant.id, file);
            }
          }}
        />
        
        {/* Banner Details Overlay */}
        <div className="absolute bottom-5 left-6 right-6 flex flex-col md:flex-row justify-between items-start md:items-end gap-4">
          <div className="flex items-center gap-4">
            <img
              src={restaurant.logo_url}
              alt={restaurant.name}
              className="w-16 h-16 rounded-2xl object-cover border-2 border-white shadow-lg bg-white"
            />
            <div>
              <h1 className="text-2xl font-extrabold text-white leading-none">{restaurant.name}</h1>
              {currentBranch ? (
                <span className="inline-flex items-center gap-1 mt-1 mb-0.5 bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
                  <MapPin size={10} />
                  {currentBranch.name} Branch
                </span>
              ) : user?.branchId ? (
                <span className="inline-flex items-center gap-1 mt-1 mb-0.5 bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
                  <MapPin size={10} />
                  Branch Manager View
                </span>
              ) : null}
              <p className="text-sm text-slate-300 font-semibold mt-1">{restaurant.cuisine_type}</p>
              <div className="flex gap-4 text-xs text-slate-400 mt-2 font-medium">
                <span className="flex items-center gap-1"><MapPin size={12} /> {currentBranch ? (currentBranch.address || currentBranch.name) : (restaurant.address || restaurant.city)}</span>
                <span className="flex items-center gap-1"><Phone size={12} /> {currentBranch ? currentBranch.phone : restaurant.phone}</span>
              </div>
            </div>
          </div>
          
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setView('menu')}
              className="bg-amber-500/20 hover:bg-amber-500/30 backdrop-blur-md text-amber-300 hover:text-amber-200 px-3.5 py-1.5 rounded-full text-xs font-extrabold border border-amber-500/40 shadow-md flex items-center gap-1.5 transition-all hover:scale-[1.03]"
            >
              <Layers size={13} />
              Stock & Menu Control
            </button>
            <button
              type="button"
              onClick={() => {
                if (currentBranch) {
                  setEditPhone(currentBranch.phone || restaurant.phone || '');
                  setEditCity(currentBranch.address || restaurant.address || restaurant.city || '');
                  setEditIsActive(currentBranch.is_active !== undefined ? currentBranch.is_active : true);
                } else {
                  setEditPhone(restaurant.phone || '');
                  setEditCity(restaurant.address || restaurant.city || '');
                  setEditIsActive(restaurant.is_active);
                }
                setShowEditModal(true);
              }}
              className="bg-slate-800/80 hover:bg-slate-800 backdrop-blur-md text-slate-200 hover:text-white px-3 py-1.5 rounded-full text-xs font-bold border border-slate-700 shadow-md flex items-center gap-1.5 transition-all hover:scale-[1.03]"
            >
              <Settings size={13} />
              Branch Settings
            </button>
            <span className={`px-3 py-1.5 rounded-full text-xs font-bold border uppercase tracking-wider ${
              (currentBranch ? currentBranch.is_active !== false : restaurant.is_active)
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                : 'bg-rose-500/20 text-rose-300 border-rose-500/30 shadow-md'
            }`}>
              {(currentBranch ? currentBranch.is_active !== false : restaurant.is_active) ? 'Branch Active' : 'Branch Offline'}
            </span>
            <span className={`px-2.5 py-1.5 rounded-full text-xs font-extrabold border uppercase tracking-wider ${
              computeStoreOpenStatus(restaurant)
                ? 'bg-blue-500/20 text-blue-300 border-blue-500/30'
                : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
            }`}>
              {restaurant.is_force_closed
                ? 'Store: Force Closed'
                : (computeStoreOpenStatus(restaurant) ? 'Store: Open Now' : 'Store: Closed')}
            </span>
          </div>
        </div>
      </div>

      {/* Timeframe Selector */}
      <div className="flex flex-col sm:flex-row justify-between items-center bg-white dark:bg-slate-900 border border-zinc-200 dark:border-slate-800/80 p-4 rounded-2xl shadow-sm gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="text-xs font-black text-zinc-700 dark:text-slate-200 uppercase tracking-wider">
            Sales Performance Timeframe
          </div>
          <span className="flex items-center gap-1.5 bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-[10px] font-extrabold px-2.5 py-0.5 rounded-full uppercase tracking-wider">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
            Auto-Sync Active (5s)
          </span>
        </div>
        <div className="inline-flex items-center gap-1 bg-zinc-100 dark:bg-slate-950 p-1 rounded-xl border border-zinc-200 dark:border-slate-800 shadow-inner max-w-full overflow-x-auto">
          {[
            { id: 'today', label: 'Today' },
            { id: 'week', label: 'Weekly' },
            { id: 'month', label: 'Monthly' },
            { id: 'all', label: 'All-Time' }
          ].map((tf) => (
            <button
              key={tf.id}
              onClick={() => setTimeframe(tf.id as any)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition-all uppercase tracking-wider whitespace-nowrap ${
                timeframe === tf.id
                  ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20 font-black'
                  : 'text-zinc-600 dark:text-slate-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-200/60 dark:hover:bg-slate-800/60'
              }`}
            >
              {tf.label}
            </button>
          ))}
        </div>
      </div>

      {/* Local stats cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
        {stats.map((stat, i) => (
          <div 
            key={i} 
            className="bg-white dark:bg-slate-800 border border-zinc-200/50 dark:border-slate-700/60 p-6 rounded-2xl flex flex-col justify-between shadow-premium transition-all-300 hover:shadow-premium-hover"
          >
            <div className="flex justify-between items-start">
              <div>
                <span className="text-xs font-bold text-zinc-400 dark:text-slate-400 uppercase tracking-wider">{stat.title}</span>
                <h3 className="text-2xl font-extrabold text-zinc-900 dark:text-white mt-1.5">{stat.value}</h3>
              </div>
              <div className={`p-3 rounded-xl border ${getBrandLightBg()}`}>{stat.icon}</div>
            </div>
            <div className="text-xs font-semibold text-zinc-500 dark:text-slate-400 mt-4 border-t border-zinc-100 dark:border-slate-700/40 pt-3 flex items-center gap-1">
              {stat.title === 'Pending Live Orders' && pendingOrdersCount > 0 ? (
                <AlertCircle size={12} className="text-orange-500 animate-pulse" />
              ) : stat.title === 'Pending Live Orders' ? (
                <CheckCircle2 size={12} className="text-emerald-500" />
              ) : null}
              {stat.status}
            </div>
          </div>
        ))}
      </div>

      {/* Analytics and Orders list */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Sales Chart */}
        <div className="md:col-span-2 bg-white dark:bg-slate-800 border border-zinc-200/50 dark:border-slate-700/60 p-6 rounded-2xl shadow-premium">
          <AnalyticsCharts brandSlug={restaurant.slug} brandColor={getBrandColor()} />
        </div>

        {/* Latest Activity / Quick Orders */}
        <div className="bg-white dark:bg-slate-800 border border-zinc-200/50 dark:border-slate-700/60 p-6 rounded-2xl shadow-premium flex flex-col justify-between">
          <div>
            <h3 className="font-bold text-zinc-900 dark:text-white text-base">Recent Feed Activity</h3>
            <p className="text-xs text-zinc-400 dark:text-slate-400">Incoming actions at this branch</p>
            
            <div className="mt-5 space-y-4">
              {[...brandOrders].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 3).map((order) => (
                <div key={order.id} className="flex justify-between items-start text-xs border-b border-zinc-100 dark:border-slate-700/40 pb-3">
                  <div>
                    <span className="font-bold text-zinc-800 dark:text-slate-200">Order {order.display_order_id || `#${order.id}`}</span>
                    <span className="block text-zinc-500 dark:text-slate-400 text-[10px] mt-0.5">{order.user_or_guest}</span>
                    <span className="block font-medium text-zinc-400 dark:text-slate-500 text-[10px] mt-1">
                      {formatOrderTime(order.created_at)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="font-bold text-zinc-800 dark:text-slate-200 block">Rs. {order.total}</span>
                    <span className={`inline-block px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide mt-1.5 border ${
                      order.status === 'delivered'
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                        : order.status === 'out_for_delivery'
                        ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20'
                        : 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20'
                    }`}>
                      {order.status === 'out_for_delivery' && (order.order_type === 'PICKUP' || order.order_type === 'TAKEAWAY')
                        ? 'ready for pickup'
                        : order.status === 'delivered' && (order.order_type === 'PICKUP' || order.order_type === 'TAKEAWAY')
                        ? 'picked up'
                        : order.status === 'delivered' && order.order_type === 'DINE_IN'
                        ? 'served'
                        : order.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                </div>
              ))}
              
              {brandOrders.length === 0 && (
                <div className="text-center py-8 text-zinc-400 dark:text-slate-500 font-medium">
                  No orders logged at this branch.
                </div>
              )}
            </div>
          </div>
          
          <button 
            onClick={() => setView('order_management')}
            className="w-full mt-4 bg-zinc-100 hover:bg-zinc-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-zinc-800 dark:text-slate-200 font-bold py-2.5 px-4 rounded-xl text-xs transition-all text-center block"
          >
            Open Live Kanban Board
          </button>
        </div>
      </div>

      {/* Customer Reviews & Feedback Card */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-zinc-200 dark:border-slate-700 p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-4 border-b border-zinc-100 dark:border-slate-700 pb-3">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-500">
              <Star size={18} />
            </div>
            <div>
              <h3 className="font-extrabold text-zinc-900 dark:text-white text-base">
                Customer Ratings & Reviews
              </h3>
              <p className="text-xs text-zinc-500 dark:text-slate-400">
                Direct feedback submitted by mobile customers
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
              ⭐ {restaurant.rating ? Number(restaurant.rating).toFixed(1) : '4.8'} / 5.0 Rating
            </span>
            <span className="text-xs font-semibold text-zinc-400">
              ({reviews.length} total reviews)
            </span>
          </div>
        </div>

        {loadingReviews ? (
          <div className="py-8 text-center text-xs text-zinc-400">
            <Loader2 className="animate-spin inline-block mr-2" size={16} />
            Loading customer reviews...
          </div>
        ) : reviews.length === 0 ? (
          <div className="py-8 text-center">
            <div className="text-2xl mb-1">💬</div>
            <div className="text-xs font-bold text-zinc-400">No customer reviews yet</div>
            <div className="text-[11px] text-zinc-500 mt-0.5">Reviews submitted after order deliveries will appear here</div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-80 overflow-y-auto pr-1">
            {reviews.map((rev) => (
              <div
                key={rev.id}
                className="p-3.5 bg-zinc-50 dark:bg-slate-900/60 border border-zinc-200/80 dark:border-slate-700/60 rounded-xl space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-xs text-zinc-900 dark:text-slate-100">
                    {rev.user_name || 'Verified Customer'}
                  </span>
                  <div className="flex items-center text-amber-400 text-xs">
                    {'★'.repeat(Math.min(Math.max(rev.rating, 1), 5))}
                    {'☆'.repeat(5 - Math.min(Math.max(rev.rating, 1), 5))}
                  </div>
                </div>
                <p className="text-xs text-zinc-600 dark:text-slate-300 italic">
                  "{rev.comment || 'Great food and fast delivery!'}"
                </p>
                <div className="flex items-center justify-between text-[10px] text-zinc-400 pt-1 border-t border-zinc-100 dark:border-slate-800">
                  {rev.order ? <span>Verified Order #{rev.order}</span> : <span>Verified Dining</span>}
                  <span>{new Date(rev.created_at).toLocaleDateString()}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Image Preview Modal */}
      {previewImage && (
        <div 
          className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-50 flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <div 
            className="relative max-w-4xl w-full max-h-[85vh] bg-slate-900 border border-slate-700/50 rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              className="absolute top-4 right-4 bg-slate-950/60 hover:bg-slate-950 text-slate-300 hover:text-white p-2 rounded-xl border border-slate-700/50 transition-colors z-50 flex items-center justify-center hover:scale-[1.04] active:scale-[0.98]"
            >
              <X size={18} />
            </button>
            <img 
              src={previewImage} 
              alt="Banner Preview" 
              className="w-full h-auto max-h-[80vh] object-contain mx-auto"
            />
          </div>
        </div>
      )}

      {/* Edit Branch Settings Modal */}
      {showEditModal && (
        <div 
          className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onClick={() => setShowEditModal(false)}
        >
          <div 
            className="bg-white dark:bg-slate-900 border border-zinc-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl relative space-y-5 animate-in fade-in zoom-in duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
                  <Settings size={18} />
                </div>
                <div>
                  <h3 className="font-extrabold text-zinc-900 dark:text-white text-base leading-tight">
                    Edit Branch Settings
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-slate-400">
                    {restaurant.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="text-zinc-400 hover:text-zinc-600 dark:text-slate-500 dark:hover:text-slate-300 p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-slate-800"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-slate-300 mb-1">
                  Contact / WhatsApp Phone
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-zinc-400">
                    <Phone size={14} />
                  </span>
                  <input
                    type="text"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    placeholder="e.g. 0327-4945947"
                    className="w-full pl-9 pr-3 py-2 text-sm bg-zinc-50 dark:bg-slate-800 border border-zinc-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-amber-500 focus:outline-none dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-slate-300 mb-1">
                  City / Location
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-zinc-400">
                    <MapPin size={14} />
                  </span>
                  <input
                    type="text"
                    value={editCity}
                    onChange={(e) => setEditCity(e.target.value)}
                    placeholder="e.g. Lahore"
                    className="w-full pl-9 pr-3 py-2 text-sm bg-zinc-50 dark:bg-slate-800 border border-zinc-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-amber-500 focus:outline-none dark:text-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between p-3.5 bg-zinc-50 dark:bg-slate-800/60 border border-zinc-200/60 dark:border-slate-700/60 rounded-xl">
                <div>
                  <div className="text-xs font-bold text-zinc-900 dark:text-white">
                    Accept Orders Status
                  </div>
                  <div className="text-[11px] text-zinc-500 dark:text-slate-400">
                    {editIsActive ? 'Branch is live & taking orders' : 'Branch is currently offline'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditIsActive(!editIsActive)}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    editIsActive ? 'bg-emerald-500' : 'bg-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      editIsActive ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-100 dark:border-slate-800 pt-4">
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="px-4 py-2 text-xs font-bold text-zinc-600 dark:text-slate-400 hover:bg-zinc-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSavingDetails}
                onClick={async () => {
                  setIsSavingDetails(true);
                  if (currentBranch) {
                    await updateBranchDetails(currentBranch.id, {
                      phone: editPhone,
                      address: editCity,
                      is_active: editIsActive,
                    });
                  } else {
                    await updateRestaurantDetails(restaurant.id, {
                      phone: editPhone,
                      city: editCity,
                      address: editCity,
                      is_active: true, // Keep restaurant active globally so toggling branch doesn't hide whole brand
                    });
                  }
                  setIsSavingDetails(false);
                  setShowEditModal(false);
                }}

                className="px-4 py-2 text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white rounded-xl shadow-md transition-all flex items-center gap-1.5"
              >
                {isSavingDetails ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
