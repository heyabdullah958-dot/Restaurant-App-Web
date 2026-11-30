import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Platform,
  Linking,
  Dimensions,
  StatusBar,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import * as Location from 'expo-location';
import { useDispatch, useSelector } from 'react-redux';
import { RootState, AppDispatch } from '../store';
import { fetchRestaurants } from '../store/restaurantSlice';
import { COLORS, SHADOWS } from '../theme';
import { Ionicons } from '@expo/vector-icons';
import { LEAFLET_CSS, LEAFLET_JS } from '../assets/LeafletAssets';
import { getBrandLogo } from '../services/mediaAssetService';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

const BRAND_STYLE_MAP: Record<string, { emoji: string; accentColor: string }> = {
  jushhpk: { emoji: '🍔', accentColor: '#FF6B00' },
  getafomo: { emoji: '☕', accentColor: '#8E44AD' },
  tandooristoppk: { emoji: '🍗', accentColor: '#C81E1E' },
  dineatblue: { emoji: '🐟', accentColor: '#0055A4' },
  sandmelts: { emoji: '🥪', accentColor: '#F59E0B' },
  seenbanao: { emoji: '🍢', accentColor: '#10B981' },
  birdmanfoodspk: { emoji: '🍗', accentColor: '#DC2626' },
};

const BRAND_FILTER_CARDS = [
  {
    slug: 'jushhpk',
    title: 'Jushh PK',
    tagline: 'Burgers & Doner',
    emoji: '🍔',
    borderColor: '#FF6B00',
    iconBg: '#FFEDD5',
  },
  {
    slug: 'getafomo',
    title: 'Fomo',
    tagline: 'Trendy Café',
    emoji: '☕',
    borderColor: '#8E44AD',
    iconBg: '#F3E8FF',
  },
  {
    slug: 'tandooristoppk',
    title: 'Tandoori Stop',
    tagline: 'BBQ & Naan',
    emoji: '🍗',
    borderColor: '#C81E1E',
    iconBg: '#FEE2E2',
  },
  {
    slug: 'dineatblue',
    title: 'Blue',
    tagline: 'Seafood & Mains',
    emoji: '🐟',
    borderColor: '#0055A4',
    iconBg: '#E0F2FE',
  },
] as const;

export interface BranchLocation {
  id: string;
  numericBranchId?: number;
  brandSlug: string;
  brandName: string;
  branchName: string;
  address: string;
  phone: string;
  lat: number;
  lng: number;
  emoji: string;
  accentColor: string;
  opensAt: string;
  closesAt: string;
  isOpen: boolean;
  logoUrl?: string;
}

// First-party verified branch fallback locations synced with backend seed_branches.py (4 Active Brands, 8 Branches)
const REAL_BRANCH_LOCATIONS: BranchLocation[] = [
  // Jushh PK Branches
  {
    id: 'jush-dha-1',
    numericBranchId: 4,
    brandSlug: 'jushhpk',
    brandName: 'Jushh PK',
    branchName: 'DHA Phase 1 Branch',
    address: 'F9JW+R3G, Sector H Dha Phase 1, Lahore, Pakistan',
    phone: '03257217221',
    lat: 31.4745,
    lng: 74.3855,
    emoji: '🍔',
    accentColor: '#FF6B00',
    opensAt: '11:00 AM',
    closesAt: '03:00 AM',
    isOpen: true,
  },
  {
    id: 'jush-johar-town',
    numericBranchId: 5,
    brandSlug: 'jushhpk',
    brandName: 'Jushh PK',
    branchName: 'Johar Town Branch',
    address: 'Block R2, 256 / A, Near Shaukat Khanum Hospital Rd, Phase 2 Johar Town, Lahore',
    phone: '03269946142',
    lat: 31.469,
    lng: 74.2917,
    emoji: '🍔',
    accentColor: '#FF6B00',
    opensAt: '11:00 AM',
    closesAt: '03:00 AM',
    isOpen: true,
  },
  {
    id: 'jush-lake-city',
    numericBranchId: 6,
    brandSlug: 'jushhpk',
    brandName: 'Jushh PK',
    branchName: 'Lake City Branch',
    address: 'C 4-6 plaza Number, business bay, M1, Block M 1 Lake City, Lahore',
    phone: '03244441735',
    lat: 31.365,
    lng: 74.248,
    emoji: '🍔',
    accentColor: '#FF6B00',
    opensAt: '11:00 AM',
    closesAt: '03:00 AM',
    isOpen: true,
  },
  // Fomo Branches
  {
    id: 'fomo-gulberg-3',
    numericBranchId: 7,
    brandSlug: 'getafomo',
    brandName: 'Fomo',
    branchName: 'Gulberg III Branch',
    address: '65, Block D1 Gulberg III, Lahore, Pakistan',
    phone: '03212784841',
    lat: 31.515,
    lng: 74.345,
    emoji: '☕',
    accentColor: '#8E44AD',
    opensAt: '10:00 AM',
    closesAt: '01:00 AM',
    isOpen: true,
  },
  // Tandoori Stop Branches
  {
    id: 'tandoori-johar-town',
    numericBranchId: 2,
    brandSlug: 'tandooristoppk',
    brandName: 'Tandoori Stop',
    branchName: 'Johar Town Branch',
    address: 'PIA Road, Hakim Chowk, Johar Town, Lahore',
    phone: '0327-4945947',
    lat: 31.4547,
    lng: 74.2837,
    emoji: '🍗',
    accentColor: '#C81E1E',
    opensAt: '12:00 PM',
    closesAt: '02:00 AM',
    isOpen: true,
  },
  {
    id: 'tandoori-lake-city',
    numericBranchId: 1,
    brandSlug: 'tandooristoppk',
    brandName: 'Tandoori Stop',
    branchName: 'Lake City Branch',
    address: 'Sector M7 Lake City, Lahore',
    phone: '0324-4441735',
    lat: 31.352166,
    lng: 74.252932,
    emoji: '🍗',
    accentColor: '#C81E1E',
    opensAt: '12:00 PM',
    closesAt: '02:00 AM',
    isOpen: true,
  },
  {
    id: 'tandoori-baghbanpura',
    numericBranchId: 3,
    brandSlug: 'tandooristoppk',
    brandName: 'Tandoori Stop',
    branchName: 'Baghbanpura Branch',
    address: 'Ghass Mandi Stop, Baghbanpura, Lahore',
    phone: '0326-6811177',
    lat: 31.580822,
    lng: 74.373292,
    emoji: '🍗',
    accentColor: '#C81E1E',
    opensAt: '12:00 PM',
    closesAt: '02:00 AM',
    isOpen: true,
  },
  // Blue Branches
  {
    id: 'blue-gulberg-3',
    numericBranchId: 8,
    brandSlug: 'dineatblue',
    brandName: 'Blue',
    branchName: 'Gulberg III Main Outlet',
    address: '94-B/2, MM Alam Road, Gulberg III, Lahore',
    phone: '0321-8484111',
    lat: 31.5135,
    lng: 74.3512,
    emoji: '🐟',
    accentColor: '#0055A4',
    opensAt: '12:00 PM',
    closesAt: '01:00 AM',
    isOpen: true,
  },
];

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) *
      Math.cos(lat2 * (Math.PI / 180)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function formatOperatingHours(opensAt?: string, closesAt?: string): string {
  if (!opensAt || !closesAt) return 'Open 24 Hours';
  const o = opensAt.trim();
  const c = closesAt.trim();
  if (o.startsWith('00:00') && (c.startsWith('23:59') || c.startsWith('23:58'))) {
    return 'Open 24 Hours';
  }
  const to12h = (timeStr: string) => {
    const parts = timeStr.split(':');
    if (parts.length < 2) return timeStr;
    let hours = parseInt(parts[0], 10);
    const mins = parts[1];
    if (isNaN(hours)) return timeStr;
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    if (hours === 0) hours = 12;
    return `${hours}:${mins} ${ampm}`;
  };
  const openFormatted = o.includes('AM') || o.includes('PM') ? o : to12h(o);
  const closeFormatted = c.includes('AM') || c.includes('PM') ? c : to12h(c);
  return `${openFormatted} - ${closeFormatted}`;
}

function serializeForWebView(value: unknown): string {
  return JSON.stringify(value)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
    .replace(/<\//g, '<\\/');
}

// Persistent, state-free HTML shell — dynamic branch/user/filter updates flow solely via injectJavaScript
function buildLeafletMapShellHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, shrink-to-fit=no" />
  <style>${LEAFLET_CSS}</style>
  <style>
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body {
      margin: 0; padding: 0; width: 100%; height: 100%;
      min-width: 100%; min-height: 100%;
      overflow: hidden; background: #EBF0F5;
      user-select: none; -webkit-user-select: none;
    }
    #map {
      position: absolute;
      top: 0; left: 0; right: 0; bottom: 0;
      width: 100%; height: 100%;
      min-width: 100%; min-height: 100%;
      z-index: 1; background: #EBF0F5;
    }
    .leaflet-top.leaflet-right {
      top: 236px;
      right: 10px;
    }
    .leaflet-control-zoom a {
      width: 34px !important;
      height: 34px !important;
      line-height: 34px !important;
      font-size: 18px !important;
      font-weight: 700 !important;
      color: #0F172A !important;
      border-radius: 10px !important;
    }
    .leaflet-bar {
      border: none !important;
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.14) !important;
      border-radius: 10px !important;
      overflow: hidden;
    }
    .user-gps-dot {
      background: #3B82F6;
      border: 3px solid #FFFFFF;
      border-radius: 50%;
      box-shadow: 0 0 0 10px rgba(59, 130, 246, 0.3);
      width: 18px;
      height: 18px;
      animation: gf-pulse 2s infinite;
    }
    @keyframes gf-pulse {
      0% { box-shadow: 0 0 0 0px rgba(59, 130, 246, 0.5); }
      70% { box-shadow: 0 0 0 15px rgba(59, 130, 246, 0); }
      100% { box-shadow: 0 0 0 0px rgba(59, 130, 246, 0); }
    }
    .gf-pin-container {
      background: transparent;
      border: none;
      cursor: pointer;
    }
    .gf-pin-badge {
      position: relative;
      background: #FFFFFF;
      border: 2px solid #E94124;
      border-radius: 22px;
      padding: 3px 9px 3px 3px;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.24);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      white-space: nowrap;
      transform: translate(-50%, -100%);
      transition: transform 0.16s ease, background-color 0.16s ease;
    }
    .gf-pin-badge.is-selected {
      transform: translate(-50%, -106%) scale(1.06);
      box-shadow: 0 6px 18px rgba(15, 23, 42, 0.32);
    }
    .gf-pin-logo {
      width: 24px;
      height: 24px;
      border-radius: 12px;
      background: #FFFFFF;
      object-fit: cover;
      display: block;
      border: 1px solid rgba(0, 0, 0, 0.08);
      flex-shrink: 0;
    }
    .gf-pin-emoji {
      font-size: 14px;
      line-height: 24px;
      width: 24px;
      text-align: center;
      display: inline-block;
      flex-shrink: 0;
    }
    .gf-pin-title {
      font-size: 11px;
      font-weight: 800;
      color: #0F172A;
      max-width: 112px;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .gf-pin-pointer {
      position: absolute;
      bottom: -6px;
      left: 50%;
      transform: translateX(-50%) rotate(45deg);
      width: 9px;
      height: 9px;
      background: #FFFFFF;
      border-right: 2px solid #E94124;
      border-bottom: 2px solid #E94124;
    }
    .leaflet-popup-content-wrapper {
      border-radius: 16px;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.22);
      padding: 0;
      overflow: hidden;
    }
    .leaflet-popup-content {
      margin: 0;
      width: 244px !important;
    }
    .popup-card {
      padding: 13px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .popup-header {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 3px;
    }
    .popup-brand {
      font-size: 10.5px;
      font-weight: 800;
      color: #E94124;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .popup-title {
      font-size: 14px;
      font-weight: 800;
      color: #0F172A;
      margin-bottom: 4px;
    }
    .popup-address {
      font-size: 11px;
      color: #64748B;
      line-height: 1.35;
      margin-bottom: 10px;
    }
    .popup-actions {
      display: flex;
      gap: 6px;
    }
    .popup-btn-directions {
      flex: 1;
      background: #F1F5F9;
      color: #0F172A;
      font-weight: 800;
      font-size: 11.5px;
      text-align: center;
      padding: 9px 6px;
      border-radius: 10px;
      border: 1px solid #E2E8F0;
      cursor: pointer;
    }
    .popup-btn-order {
      flex: 1.1;
      background: #E94124;
      color: #FFFFFF;
      font-weight: 800;
      font-size: 11.5px;
      text-align: center;
      padding: 9px 6px;
      border-radius: 10px;
      border: none;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>${LEAFLET_JS}</script>
  <script>
    (function() {
      function postToRN(payload) {
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify(payload));
        }
      }

      function postLog(msg) {
        postToRN({ action: 'LOG', log: String(msg || '') });
      }

      window.onerror = function(message, source, lineno) {
        postLog('JS Error: ' + message + ' at line ' + lineno);
        return true;
      };

      function esc(val) {
        return String(val == null ? '' : val)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function safeColor(val) {
        var s = String(val || '').trim();
        return /^#[0-9A-Fa-f]{3,8}$/.test(s) ? s : '#E94124';
      }

      function safeUrl(val) {
        var s = String(val || '').trim();
        return /^https?:\\/\\//i.test(s) ? s : '';
      }

      function getShortTitle(b) {
        var name = String(b.branchName || '')
          .replace(/Main Outlet/gi, 'Gulberg III')
          .replace(/\\s*Branch\\s*/gi, '')
          .trim();
        return name || String(b.brandName || 'Outlet');
      }

      // Image fallback handler in capture phase avoids inline HTML event strings
      document.addEventListener('error', function(ev) {
        var img = ev.target;
        if (img && img.tagName === 'IMG' && img.classList && img.classList.contains('gf-pin-logo')) {
          img.style.display = 'none';
          if (img.nextElementSibling) {
            img.nextElementSibling.style.display = 'inline-block';
          }
        }
      }, true);

      // Popup button delegation
      document.addEventListener('click', function(ev) {
        var target = ev.target && ev.target.closest ? ev.target.closest('[data-gf-action]') : null;
        if (!target) return;
        ev.preventDefault();
        ev.stopPropagation();
        var act = target.getAttribute('data-gf-action');
        if (act === 'DIRECTIONS') {
          var lat = parseFloat(target.getAttribute('data-lat'));
          var lng = parseFloat(target.getAttribute('data-lng'));
          if (isFinite(lat) && isFinite(lng)) {
            postToRN({
              action: 'DIRECTIONS',
              lat: lat,
              lng: lng,
              label: target.getAttribute('data-label') || ''
            });
          }
        } else if (act === 'ORDER') {
          var rawNumId = parseInt(target.getAttribute('data-numeric-id') || '', 10);
          postToRN({
            action: 'ORDER_FROM_BRANCH',
            branchId: target.getAttribute('data-id') || '',
            numericBranchId: isFinite(rawNumId) ? rawNumId : null,
            branchName: target.getAttribute('data-branch-name') || '',
            brandSlug: target.getAttribute('data-slug') || ''
          });
        }
      });

      var TILE_PROVIDERS = [
        {
          name: 'Esri World Street Map',
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
          options: { maxZoom: 19, crossOrigin: false }
        },
        {
          name: 'OpenStreetMap',
          url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          options: { maxZoom: 19, crossOrigin: false }
        },
        {
          name: 'Esri World Topo Map',
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
          options: { maxZoom: 19, crossOrigin: false }
        }
      ];

      var map = null;
      var branchesLayer = null;
      var userMarker = null;
      var markerMetaMap = {};
      var currentSelectedId = null;
      var currentBottomPadPx = 340;
      var initAttempts = 0;

      var activeTileLayer = null;
      var currentTileTier = 0;
      var tileErrorCount = 0;
      var tileSuccessCount = 0;
      var tileWatchdogTimer = null;

      function attachTileTier(tierIndex) {
        if (!map || tierIndex >= TILE_PROVIDERS.length) return;
        if (tileWatchdogTimer) {
          clearTimeout(tileWatchdogTimer);
          tileWatchdogTimer = null;
        }
        if (activeTileLayer && map.hasLayer(activeTileLayer)) {
          map.removeLayer(activeTileLayer);
        }
        currentTileTier = tierIndex;
        tileErrorCount = 0;
        tileSuccessCount = 0;

        var provider = TILE_PROVIDERS[tierIndex];
        var layer = L.tileLayer(provider.url, provider.options);

        layer.on('tileload', function() {
          tileSuccessCount++;
          if (tileWatchdogTimer) {
            clearTimeout(tileWatchdogTimer);
            tileWatchdogTimer = null;
          }
        });

        layer.on('tileerror', function() {
          tileErrorCount++;
          if (
            tileSuccessCount === 0 &&
            tileErrorCount >= 3 &&
            currentTileTier === tierIndex &&
            tierIndex + 1 < TILE_PROVIDERS.length
          ) {
            postLog(provider.name + ' tile errors (' + tileErrorCount + '), falling back to ' + TILE_PROVIDERS[tierIndex + 1].name);
            attachTileTier(tierIndex + 1);
          }
        });

        activeTileLayer = layer.addTo(map);

        if (tierIndex + 1 < TILE_PROVIDERS.length) {
          tileWatchdogTimer = setTimeout(function() {
            if (tileSuccessCount === 0 && currentTileTier === tierIndex) {
              postLog(provider.name + ' 6s tile watchdog triggered, falling back to ' + TILE_PROVIDERS[tierIndex + 1].name);
              attachTileTier(tierIndex + 1);
            }
          }, 6000);
        }
      }

      function computeRenderPositions(branches) {
        var clusters = [];
        for (var i = 0; i < branches.length; i++) {
          var lat = Number(branches[i].lat);
          var lng = Number(branches[i].lng);
          var foundIdx = -1;
          for (var c = 0; c < clusters.length; c++) {
            if (Math.abs(lat - clusters[c].lat) <= 0.0002 && Math.abs(lng - clusters[c].lng) <= 0.0002) {
              foundIdx = c;
              break;
            }
          }
          if (foundIdx === -1) {
            clusters.push({ lat: lat, lng: lng, items: [i] });
          } else {
            clusters[foundIdx].items.push(i);
          }
        }

        var positions = [];
        for (var cIdx = 0; cIdx < clusters.length; cIdx++) {
          var items = clusters[cIdx].items;
          var count = items.length;
          for (var k = 0; k < count; k++) {
            var idx = items[k];
            var rawLat = Number(branches[idx].lat);
            var rawLng = Number(branches[idx].lng);
            var offsetLng = count > 1 ? rawLng + (k - (count - 1) / 2) * 0.0014 : rawLng;
            positions[idx] = { lat: rawLat, lng: offsetLng };
          }
        }
        return positions;
      }

      function buildPinHtml(b, isSelected) {
        var color = safeColor(b.accentColor);
        var logoSrc = safeUrl(b.logoUrl);
        var logoHtml = logoSrc
          ? '<img class="gf-pin-logo" src="' + esc(logoSrc) + '" alt="' + esc(b.brandName) + '" /><span class="gf-pin-emoji" style="display:none;">' + esc(b.emoji || '🍽️') + '</span>'
          : '<span class="gf-pin-emoji">' + esc(b.emoji || '🍽️') + '</span>';
        var badgeStyle = isSelected
          ? 'background:' + color + ';border-color:' + color + ';'
          : 'background:#FFFFFF;border-color:' + color + ';';
        var titleStyle = isSelected ? 'color:#FFFFFF;' : 'color:#0F172A;';
        var ptrStyle = isSelected
          ? 'background:' + color + ';border-right-color:' + color + ';border-bottom-color:' + color + ';'
          : 'background:#FFFFFF;border-right-color:' + color + ';border-bottom-color:' + color + ';';

        return '<div class="gf-pin-badge' + (isSelected ? ' is-selected' : '') + '" style="' + badgeStyle + '">' +
          logoHtml +
          '<span class="gf-pin-title" style="' + titleStyle + '">' + esc(getShortTitle(b)) + '</span>' +
          '<div class="gf-pin-pointer" style="' + ptrStyle + '"></div>' +
        '</div>';
      }

      function createPinIcon(b, isSelected) {
        return L.divIcon({
          className: 'gf-pin-container',
          html: buildPinHtml(b, isSelected),
          iconSize: [0, 0],
          iconAnchor: [0, 6]
        });
      }

      function applyPinVisualState(selectedId) {
        currentSelectedId = selectedId || null;
        for (var id in markerMetaMap) {
          if (!Object.prototype.hasOwnProperty.call(markerMetaMap, id)) continue;
          var meta = markerMetaMap[id];
          var isSel = id === currentSelectedId;
          if (meta.isSelected === isSel) continue;
          meta.isSelected = isSel;
          meta.marker.setZIndexOffset(isSel ? 1000 : 0);
          var el = meta.marker.getElement();
          if (el) {
            var color = safeColor(meta.branch.accentColor);
            var badge = el.querySelector('.gf-pin-badge');
            var title = el.querySelector('.gf-pin-title');
            var ptr = el.querySelector('.gf-pin-pointer');
            if (badge) {
              if (isSel) badge.classList.add('is-selected');
              else badge.classList.remove('is-selected');
              badge.style.backgroundColor = isSel ? color : '#FFFFFF';
              badge.style.borderColor = color;
            }
            if (title) {
              title.style.color = isSel ? '#FFFFFF' : '#0F172A';
            }
            if (ptr) {
              ptr.style.backgroundColor = isSel ? color : '#FFFFFF';
              ptr.style.borderRightColor = color;
              ptr.style.borderBottomColor = color;
            }
          } else {
            meta.marker.setIcon(createPinIcon(meta.branch, isSel));
          }
        }
      }

      function getSafeBottomPad(bottomPadPx) {
        var bPad = typeof bottomPadPx === 'number' && isFinite(bottomPadPx) ? bottomPadPx : currentBottomPadPx;
        var mapH = map && map.getSize && map.getSize().y ? map.getSize().y : window.innerHeight || 800;
        var maxSafe = Math.max(0, mapH - 180 - 60);
        return Math.min(Math.max(0, bPad), maxSafe);
      }

      function flyToOffset(lat, lng, zoom, bottomPadPx) {
        if (!map || !isFinite(lat) || !isFinite(lng)) return;
        var z = zoom || 15;
        var bPad = getSafeBottomPad(bottomPadPx);
        var pt = map.project([lat, lng], z);
        var offsetY = (bPad - 175) / 2;
        var shiftedCenter = map.unproject(L.point(pt.x, pt.y + offsetY), z);
        map.flyTo(shiftedCenter, z, { duration: 0.7 });
      }

      function fitBranchesAboveSheet(points, bottomPadPx) {
        if (!map || !points || points.length === 0) return;
        var bPad = getSafeBottomPad(bottomPadPx);
        if (points.length === 1) {
          flyToOffset(points[0][0], points[0][1], 15, bPad);
          return;
        }
        var bounds = L.latLngBounds(points);
        if (bounds.isValid()) {
          map.fitBounds(bounds, {
            paddingTopLeft: [28, 180],
            paddingBottomRight: [28, bPad],
            maxZoom: 15,
            animate: true
          });
        }
      }

      window.__GF_MAP__ = {
        setBranches: function(branches, selectedId, bottomPadPx, shouldFit) {
          if (!map || !branchesLayer) return;
          if (typeof bottomPadPx === 'number' && isFinite(bottomPadPx)) {
            currentBottomPadPx = bottomPadPx;
          }
          currentSelectedId = selectedId || null;
          branchesLayer.clearLayers();
          markerMetaMap = {};

          var list = Array.isArray(branches) ? branches : [];
          var positions = computeRenderPositions(list);
          var fitPoints = [];

          for (var i = 0; i < list.length; i++) {
            var b = list[i];
            var pos = positions[i];
            if (!pos || !isFinite(pos.lat) || !isFinite(pos.lng)) continue;

            var isSel = b.id === currentSelectedId;
            var color = safeColor(b.accentColor);
            var marker = L.marker([pos.lat, pos.lng], {
              icon: createPinIcon(b, isSel),
              zIndexOffset: isSel ? 1000 : 0
            });

            var popupHtml = '<div class="popup-card">' +
              '<div class="popup-header"><span class="popup-brand" style="color:' + color + ';">' + esc(b.brandName) + '</span></div>' +
              '<div class="popup-title">' + esc(b.branchName) + '</div>' +
              '<div class="popup-address">' + esc(b.address) + '</div>' +
              '<div class="popup-actions">' +
                '<button type="button" class="popup-btn-directions" data-gf-action="DIRECTIONS" data-lat="' + Number(b.lat) + '" data-lng="' + Number(b.lng) + '" data-label="' + esc((b.brandName || '') + ' - ' + (b.branchName || '')) + '">🧭 Directions</button>' +
                '<button type="button" class="popup-btn-order" data-gf-action="ORDER" data-id="' + esc(b.id) + '" data-numeric-id="' + (b.numericBranchId != null ? Number(b.numericBranchId) : '') + '" data-branch-name="' + esc(b.branchName || '') + '" data-slug="' + esc(b.brandSlug) + '">🛵 Order Now</button>' +
              '</div>' +
            '</div>';

            marker.bindPopup(popupHtml, { closeButton: false, offset: L.point(0, -18) });

            (function(branchObj, renderPos, mkr) {
              mkr.on('click', function() {
                applyPinVisualState(branchObj.id);
                flyToOffset(renderPos.lat, renderPos.lng, 15, currentBottomPadPx);
                mkr.openPopup();
                postToRN({ action: 'SELECT_BRANCH', branchId: branchObj.id });
              });
            })(b, pos, marker);

            marker.addTo(branchesLayer);
            markerMetaMap[b.id] = {
              marker: marker,
              renderLat: pos.lat,
              renderLng: pos.lng,
              branch: b,
              isSelected: isSel
            };
            fitPoints.push([pos.lat, pos.lng]);
          }

          if (shouldFit && fitPoints.length > 0) {
            fitBranchesAboveSheet(fitPoints, currentBottomPadPx);
          }
        },

        setSelectedBranch: function(branchId, lat, lng, bottomPadPx, openPopup) {
          if (!map) return;
          if (typeof bottomPadPx === 'number' && isFinite(bottomPadPx)) {
            currentBottomPadPx = bottomPadPx;
          }
          applyPinVisualState(branchId);
          var meta = branchId ? markerMetaMap[branchId] : null;
          var targetLat = meta ? meta.renderLat : Number(lat);
          var targetLng = meta ? meta.renderLng : Number(lng);
          if (isFinite(targetLat) && isFinite(targetLng)) {
            flyToOffset(targetLat, targetLng, 15, currentBottomPadPx);
          }
          if (openPopup && meta && meta.marker) {
            meta.marker.openPopup();
          }
        },

        setUserLocation: function(lat, lng, shouldCenter, bottomPadPx) {
          if (!map || !isFinite(Number(lat)) || !isFinite(Number(lng))) return;
          var pos = [Number(lat), Number(lng)];
          if (userMarker) {
            userMarker.setLatLng(pos);
          } else {
            userMarker = L.marker(pos, {
              icon: L.divIcon({
                className: 'user-gps-container',
                html: '<div class="user-gps-dot"></div>',
                iconSize: [18, 18],
                iconAnchor: [9, 9]
              }),
              zIndexOffset: 500
            }).addTo(map);
          }
          if (shouldCenter) {
            flyToOffset(pos[0], pos[1], 14, bottomPadPx);
          }
        },

        recenter: function(lat, lng, hasRealGps, branches, bottomPadPx) {
          if (!map) return;
          if (typeof bottomPadPx === 'number' && isFinite(bottomPadPx)) {
            currentBottomPadPx = bottomPadPx;
          }
          if (hasRealGps && isFinite(Number(lat)) && isFinite(Number(lng))) {
            flyToOffset(Number(lat), Number(lng), 14, currentBottomPadPx);
            return;
          }
          var list = Array.isArray(branches) ? branches : [];
          if (list.length > 0) {
            var pts = [];
            for (var i = 0; i < list.length; i++) {
              var meta = markerMetaMap[list[i].id];
              var pLat = meta ? meta.renderLat : Number(list[i].lat);
              var pLng = meta ? meta.renderLng : Number(list[i].lng);
              if (isFinite(pLat) && isFinite(pLng)) {
                pts.push([pLat, pLng]);
              }
            }
            if (pts.length > 0) {
              fitBranchesAboveSheet(pts, currentBottomPadPx);
              return;
            }
          }
          flyToOffset(31.485, 74.325, 12, currentBottomPadPx);
        },

        invalidate: function() {
          if (map) {
            map.invalidateSize({ pan: false });
          }
        }
      };

      function initMap() {
        if (window.mapInitialized) return;
        if (typeof L === 'undefined') {
          initAttempts++;
          if (initAttempts < 30) {
            setTimeout(initMap, 250);
          } else {
            postLog('Leaflet L failed to load after retries');
          }
          return;
        }

        var container = document.getElementById('map');
        if (!container || container.offsetWidth === 0 || container.offsetHeight === 0) {
          initAttempts++;
          if (initAttempts < 30) {
            setTimeout(initMap, 250);
          }
          return;
        }

        window.mapInitialized = true;

        try {
          map = L.map('map', {
            zoomControl: false,
            attributionControl: false,
            fadeAnimation: false,
            zoomAnimation: true
          }).setView([31.485, 74.325], 12);

          L.control.zoom({ position: 'topright' }).addTo(map);
          branchesLayer = L.layerGroup().addTo(map);
          attachTileTier(0);

          function forceResize() {
            if (map) map.invalidateSize({ pan: false });
          }
          setTimeout(forceResize, 100);
          setTimeout(forceResize, 350);
          setTimeout(forceResize, 900);
          setTimeout(forceResize, 1800);

          setTimeout(function() {
            forceResize();
            postToRN({ action: 'MAP_READY' });
          }, 150);

          postLog('Persistent Leaflet map shell initialized');
        } catch (err) {
          window.mapInitialized = false;
          postLog('InitMap Error: ' + (err && err.message ? err.message : err));
        }
      }

      if (document.readyState === 'complete' || document.readyState === 'interactive') {
        initMap();
      } else {
        document.addEventListener('DOMContentLoaded', initMap);
        window.addEventListener('load', initMap);
      }
    })();
  </script>
</body>
</html>`;
}

export default function MapScreen({ navigation }: { navigation: any }) {
  const dispatch = useDispatch<AppDispatch>();
  const [userLocation, setUserLocation] = useState<Location.LocationObject | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedBrandFilter, setSelectedBrandFilter] = useState<string>('all');
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const [isBottomSheetExpanded, setIsBottomSheetExpanded] = useState<boolean>(false);
  const [mapReady, setMapReady] = useState<boolean>(false);

  const { restaurants } = useSelector((state: RootState) => state.restaurant);
  const webViewRef = useRef<WebView>(null);
  const selectedBranchIdRef = useRef<string | null>(null);
  const isBottomSheetExpandedRef = useRef<boolean>(false);

  useEffect(() => {
    selectedBranchIdRef.current = selectedBranchId;
  }, [selectedBranchId]);

  useEffect(() => {
    isBottomSheetExpandedRef.current = isBottomSheetExpanded;
  }, [isBottomSheetExpanded]);

  useEffect(() => {
    if (!restaurants || restaurants.length === 0) {
      dispatch(fetchRestaurants());
    }

    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status === 'granted') {
          const loc = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          });
          setUserLocation(loc);
        }
      } catch (error) {
        if (__DEV__) console.warn('Location request error:', error);
      }
    })();
  }, [dispatch]);

  useFocusEffect(
    React.useCallback(() => {
      StatusBar.setBarStyle('dark-content', true);
      if (Platform.OS === 'android') {
        StatusBar.setBackgroundColor(COLORS.light, true);
        StatusBar.setTranslucent(false);
      }
    }, [])
  );

  const userLat = userLocation?.coords?.latitude || 31.469;
  const userLng = userLocation?.coords?.longitude || 74.2917;

  // Merge active API branches with verified first-party coordinate fallbacks
  const liveBranches: BranchLocation[] = useMemo(() => {
    const activeRestaurants = (restaurants || []).filter((r: any) => r && r.is_active !== false);
    if (activeRestaurants.length > 0) {
      const dynamicList: BranchLocation[] = [];
      activeRestaurants.forEach((r: any) => {
        const brandStyle = BRAND_STYLE_MAP[r.slug] || { emoji: '🍽️', accentColor: COLORS.primary };
        if (r.branches && Array.isArray(r.branches) && r.branches.length > 0) {
          r.branches.forEach((b: any) => {
            if (b.is_active === false) return;
            const bNameLower = (b.name || '').toLowerCase().trim();
            const fallbackMatch = REAL_BRANCH_LOCATIONS.find(
              (fb) =>
                fb.brandSlug === r.slug &&
                (fb.branchName.toLowerCase().includes(bNameLower) ||
                  bNameLower.includes(fb.branchName.replace(/\s*branch/gi, '').toLowerCase().trim()))
            );
            const rawLat = b.latitude != null ? Number(b.latitude) : NaN;
            const rawLng = b.longitude != null ? Number(b.longitude) : NaN;
            const lat = Number.isFinite(rawLat) && rawLat !== 0 ? rawLat : fallbackMatch?.lat;
            const lng = Number.isFinite(rawLng) && rawLng !== 0 ? rawLng : fallbackMatch?.lng;
            if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
              return;
            }
            const rawBranchName = (b.name || '').trim();
            const displayBranchName =
              rawBranchName.includes('Branch') || rawBranchName.includes('Outlet')
                ? rawBranchName
                : `${rawBranchName} Branch`;

            dynamicList.push({
              id: `${r.slug}-${b.id}`,
              numericBranchId: Number.isFinite(Number(b.id)) ? Number(b.id) : fallbackMatch?.numericBranchId,
              brandSlug: r.slug,
              brandName: r.name,
              branchName: displayBranchName,
              address: b.address || fallbackMatch?.address || r.address || 'Lahore, Pakistan',
              phone: b.phone || fallbackMatch?.phone || r.phone || '',
              lat,
              lng,
              emoji: fallbackMatch?.emoji || brandStyle.emoji,
              accentColor: brandStyle.accentColor,
              opensAt: r.opens_at || '11:00 AM',
              closesAt: r.closes_at || '03:00 AM',
              isOpen: b.is_active !== false,
            });
          });
        }
      });
      if (dynamicList.length > 0) return dynamicList;
    }
    return REAL_BRANCH_LOCATIONS;
  }, [restaurants]);

  const hasRealUserLocation = Boolean(userLocation?.coords?.latitude && userLocation?.coords?.longitude);
  const processedBranches = useMemo(() => {
    return liveBranches.map((branch) => {
      const logoUrl = branch.logoUrl || getBrandLogo(branch.brandSlug);
      if (!hasRealUserLocation) {
        return {
          ...branch,
          logoUrl,
          distanceKm: null,
          formattedDistance: null,
        };
      }
      const dist = haversineKm(userLat, userLng, branch.lat, branch.lng);
      return {
        ...branch,
        logoUrl,
        distanceKm: dist,
        formattedDistance:
          dist < 0.05 ? null : dist < 1 ? `${Math.round(dist * 1000)} m` : `${dist.toFixed(1)} km`,
      };
    });
  }, [liveBranches, userLat, userLng, hasRealUserLocation]);

  const brandOutletCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    processedBranches.forEach((b) => {
      counts[b.brandSlug] = (counts[b.brandSlug] || 0) + 1;
    });
    return counts;
  }, [processedBranches]);

  const filteredBranches = useMemo(() => {
    return processedBranches.filter((b) => {
      const matchesBrand = selectedBrandFilter === 'all' || b.brandSlug === selectedBrandFilter;
      const q = searchQuery.toLowerCase().trim();
      const matchesQuery =
        !q ||
        b.brandName.toLowerCase().includes(q) ||
        b.branchName.toLowerCase().includes(q) ||
        b.address.toLowerCase().includes(q);
      return matchesBrand && matchesQuery;
    });
  }, [processedBranches, selectedBrandFilter, searchQuery]);

  const collapsedPadPx = useMemo(() => Math.round(SCREEN_HEIGHT * 0.42) + 24, []);
  const expandedPadPx = useMemo(() => Math.round(SCREEN_HEIGHT * 0.75) + 24, []);
  const bottomSheetPadPx = isBottomSheetExpanded ? expandedPadPx : collapsedPadPx;
  const bottomSheetPadPxRef = useRef<number>(bottomSheetPadPx);
  useEffect(() => {
    bottomSheetPadPxRef.current = bottomSheetPadPx;
  }, [bottomSheetPadPx]);

  // Persistent HTML shell and source reference — zero reloads when state changes
  const mapHtml = useMemo(() => buildLeafletMapShellHtml(), []);
  const webViewSource = useMemo(() => ({ html: mapHtml, baseUrl: 'https://getfood.pk' }), [mapHtml]);

  const runMapScript = useCallback((callBody: string) => {
    if (!webViewRef.current || Platform.OS === 'web') return;
    webViewRef.current.injectJavaScript(
      `(function(){try{if(window.__GF_MAP__){${callBody}}}catch(e){if(window.ReactNativeWebView){window.ReactNativeWebView.postMessage(JSON.stringify({action:'LOG',log:'Bridge error: '+(e&&e.message?e.message:e)}));}}})();true;`
    );
  }, []);

  const filterKey = useMemo(
    () => `${selectedBrandFilter}|${searchQuery.trim()}|${filteredBranches.map((b) => `${b.id}:${b.lat}:${b.lng}`).join(',')}`,
    [selectedBrandFilter, searchQuery, filteredBranches]
  );

  // Sync filtered branches via injectJavaScript when map becomes ready or filters/data change
  useEffect(() => {
    if (!mapReady || Platform.OS === 'web') return;
    const payload = serializeForWebView(filteredBranches);
    const sel = serializeForWebView(selectedBranchIdRef.current);
    const pad = bottomSheetPadPxRef.current;
    runMapScript(`window.__GF_MAP__.setBranches(${payload}, ${sel}, ${pad}, true);`);
  }, [mapReady, filterKey, filteredBranches, runMapScript]);

  // Sync user GPS dot smoothly without refitting all branches
  useEffect(() => {
    if (!mapReady || !hasRealUserLocation || Platform.OS === 'web') return;
    runMapScript(
      `window.__GF_MAP__.setUserLocation(${userLat}, ${userLng}, false, ${bottomSheetPadPxRef.current});`
    );
  }, [mapReady, hasRealUserLocation, userLat, userLng, runMapScript]);

  const openDirections = useCallback((coords: { lat: number; lng: number }) => {
    const url = `https://www.google.com/maps/dir/?api=1&destination=${coords.lat},${coords.lng}`;
    Linking.openURL(url).catch((err) => {
      if (__DEV__) console.warn('Could not open Google Maps directions:', err);
    });
  }, []);

  const focusOnBranch = useCallback(
    (branch: BranchLocation) => {
      setSelectedBranchId(branch.id);
      setIsBottomSheetExpanded(false);
      if (mapReady && Platform.OS !== 'web') {
        runMapScript(
          `window.__GF_MAP__.setSelectedBranch(${serializeForWebView(branch.id)}, ${branch.lat}, ${branch.lng}, ${collapsedPadPx}, true);`
        );
      }
    },
    [mapReady, collapsedPadPx, runMapScript]
  );

  const recenterUserLocation = useCallback(() => {
    if (!mapReady || Platform.OS === 'web') return;
    const payload = serializeForWebView(filteredBranches);
    runMapScript(
      `window.__GF_MAP__.recenter(${userLat}, ${userLng}, ${hasRealUserLocation ? 'true' : 'false'}, ${payload}, ${collapsedPadPx});`
    );
  }, [mapReady, filteredBranches, userLat, userLng, hasRealUserLocation, collapsedPadPx, runMapScript]);

  const makePhoneCall = (phoneNumber: string) => {
    if (!phoneNumber) return;
    const cleanPhone = phoneNumber.replace(/[^0-9+]/g, '');
    Linking.openURL(`tel:${cleanPhone}`).catch((err) => {
      if (__DEV__) console.warn('Could not open phone dialer:', err);
    });
  };

  const handleWebViewMessage = useCallback(
    (event: WebViewMessageEvent) => {
      try {
        const data = JSON.parse(event.nativeEvent.data);
        if (data.action === 'MAP_READY') {
          setMapReady(true);
          runMapScript('window.__GF_MAP__.invalidate();');
        } else if (data.action === 'SELECT_BRANCH' && data.branchId) {
          setSelectedBranchId(data.branchId);
          if (isBottomSheetExpandedRef.current) {
            setIsBottomSheetExpanded(false);
          }
        } else if (data.action === 'ORDER_FROM_BRANCH' && data.brandSlug) {
          const parsedNumeric = Number(data.numericBranchId);
          const suffixMatch = typeof data.branchId === 'string' ? data.branchId.match(/-(\d+)$/) : null;
          const resolvedBranchId = Number.isFinite(parsedNumeric) && parsedNumeric > 0
            ? parsedNumeric
            : suffixMatch
              ? Number(suffixMatch[1])
              : undefined;
          navigation.navigate('Restaurant', {
            slug: data.brandSlug,
            branchId: resolvedBranchId,
            branchName: data.branchName || undefined,
          });
        } else if (data.action === 'DIRECTIONS' && Number.isFinite(Number(data.lat)) && Number.isFinite(Number(data.lng))) {
          openDirections({ lat: Number(data.lat), lng: Number(data.lng) });
        } else if (data.action === 'LOG') {
          if (__DEV__) console.log('[WebView Map LOG]', data.log);
        }
      } catch (e) {
        if (__DEV__) console.warn('Map WebView message parse error:', e);
      }
    },
    [navigation, openDirections, runMapScript]
  );

  return (
    <View style={styles.container}>
      {Platform.OS === 'web' ? (
        <View style={[styles.map, styles.webFallbackContainer]}>
          <Ionicons name="map-outline" size={44} color={COLORS.primary} />
          <Text style={styles.webFallbackTitle}>Interactive Map runs on Android & iOS</Text>
          <Text style={styles.webFallbackSub}>Browse active restaurant outlets below.</Text>
        </View>
      ) : (
        <WebView
          ref={webViewRef}
          originWhitelist={['https://*', 'about:blank']}
          source={webViewSource}
          javaScriptEnabled={true}
          domStorageEnabled={true}
          allowFileAccess={false}
          allowUniversalAccessFromFileURLs={false}
          androidLayerType="hardware"
          mixedContentMode="never"
          scrollEnabled={false}
          bounces={false}
          scalesPageToFit={false}
          setSupportMultipleWindows={false}
          onShouldStartLoadWithRequest={(req) =>
            req.url === 'about:blank' || req.url.startsWith('https://getfood.pk')
          }
          style={styles.map}
          containerStyle={styles.webViewContainer}
          onMessage={handleWebViewMessage}
          onLoadEnd={() => {
            setTimeout(() => {
              runMapScript('window.__GF_MAP__.invalidate();');
            }, 150);
          }}
        />
      )}

      {/* Floating Header & Brand Filter Cards */}
      <SafeAreaView style={styles.floatingTopContainer} pointerEvents="box-none">
        <View style={styles.searchHeaderCard}>
          <View style={styles.searchRow}>
            <Ionicons name="search" size={18} color={COLORS.gray} />
            <TextInput
              placeholder="Search Johar Town, DHA, Lake City, Gulberg..."
              placeholderTextColor={COLORS.gray}
              value={searchQuery}
              onChangeText={setSearchQuery}
              style={styles.searchInput}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <Ionicons name="close-circle" size={18} color={COLORS.gray} />
              </TouchableOpacity>
            )}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.brandHeroScroll}>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setSelectedBrandFilter('all')}
              style={[
                styles.brandHeroCard,
                selectedBrandFilter === 'all' && styles.brandHeroCardActive,
                { borderColor: '#007AFF' },
              ]}
            >
              <View style={[styles.brandHeroIconCircle, { backgroundColor: '#E0F2FE' }]}>
                <Text style={{ fontSize: 16 }}>🌟</Text>
              </View>
              <View>
                <Text style={styles.brandHeroTitle}>All Brands</Text>
                <Text style={styles.brandHeroSub}>
                  {processedBranches.length} {processedBranches.length === 1 ? 'Active Outlet' : 'Active Outlets'}
                </Text>
              </View>
            </TouchableOpacity>

            {BRAND_FILTER_CARDS.map((card) => {
              const count = brandOutletCounts[card.slug] ?? 0;
              const outletLabel = `${count} ${count === 1 ? 'Outlet' : 'Outlets'} · ${card.tagline}`;
              return (
                <TouchableOpacity
                  key={card.slug}
                  activeOpacity={0.85}
                  onPress={() => setSelectedBrandFilter(card.slug)}
                  style={[
                    styles.brandHeroCard,
                    selectedBrandFilter === card.slug && styles.brandHeroCardActive,
                    { borderColor: card.borderColor },
                  ]}
                >
                  <View style={[styles.brandHeroIconCircle, { backgroundColor: card.iconBg }]}>
                    <Text style={{ fontSize: 16 }}>{card.emoji}</Text>
                  </View>
                  <View>
                    <Text style={styles.brandHeroTitle}>{card.title}</Text>
                    <Text style={styles.brandHeroSub}>{outletLabel}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </SafeAreaView>

      {/* Floating Recenter GPS Button */}
      <TouchableOpacity
        style={styles.recenterBtn}
        onPress={recenterUserLocation}
        activeOpacity={0.8}
      >
        <Ionicons name="navigate-circle" size={26} color={COLORS.primary} />
      </TouchableOpacity>

      {/* Bottom Sheet Branch Drawer */}
      <View style={[styles.bottomSheet, isBottomSheetExpanded && styles.bottomSheetExpanded]}>
        <TouchableOpacity
          activeOpacity={0.9}
          onPress={() => setIsBottomSheetExpanded(!isBottomSheetExpanded)}
          style={styles.sheetHeader}
        >
          <View style={styles.sheetHandle} />
        </TouchableOpacity>

        <ScrollView style={styles.branchList} showsVerticalScrollIndicator={false}>
          {filteredBranches.map((branch) => {
            const isSelected = selectedBranchId === branch.id;
            return (
              <View
                key={branch.id}
                style={[styles.branchCard, isSelected && styles.branchCardSelected]}
              >
                <View style={styles.cardHeaderRow}>
                  <View style={styles.brandBadge}>
                    <Text style={styles.brandEmoji}>{branch.emoji}</Text>
                    <Text style={styles.brandNameText}>{branch.brandName}</Text>
                  </View>
                  {branch.formattedDistance ? (
                    <View style={styles.distanceBadge}>
                      <Ionicons name="location-outline" size={12} color={COLORS.primary} />
                      <Text style={styles.distanceText}>{branch.formattedDistance}</Text>
                    </View>
                  ) : null}
                </View>

                <Text style={styles.branchTitle}>{branch.branchName}</Text>
                <Text style={styles.branchAddress}>{branch.address}</Text>

                <View style={styles.metaRow}>
                  <View style={styles.statusBadge}>
                    <View style={styles.greenDot} />
                    <Text style={styles.statusText}>
                      Open Now · {formatOperatingHours(branch.opensAt, branch.closesAt)}
                    </Text>
                  </View>
                  {branch.phone ? (
                    <TouchableOpacity
                      onPress={() => makePhoneCall(branch.phone)}
                      style={styles.phoneBadge}
                    >
                      <Ionicons name="call" size={12} color="#059669" />
                      <Text style={styles.phoneText}>{branch.phone}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                <View style={styles.cardActions}>
                  <TouchableOpacity
                    style={styles.showMapBtn}
                    onPress={() => focusOnBranch(branch)}
                  >
                    <Ionicons name="map-outline" size={14} color={COLORS.primary} />
                    <Text style={styles.showMapBtnText}>Show Map</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.directionsBtn}
                    onPress={() => openDirections(branch)}
                    accessibilityLabel={`Get directions to ${branch.brandName} ${branch.branchName}`}
                  >
                    <Ionicons name="navigate-outline" size={14} color="#0F172A" />
                    <Text style={styles.directionsBtnText}>Directions</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.orderNowBtn}
                    onPress={() => navigation.navigate('Restaurant', {
                      slug: branch.brandSlug,
                      branchId: branch.numericBranchId,
                      branchName: branch.branchName,
                    })}
                  >
                    <Ionicons name="cart" size={14} color={COLORS.white} />
                    <Text style={styles.orderNowBtnText}>Order Now</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}

          {filteredBranches.length === 0 && (
            <View style={styles.emptyContainer}>
              <Ionicons name="alert-circle-outline" size={36} color={COLORS.gray} />
              <Text style={styles.emptyText}>No restaurant branches found nearby.</Text>
            </View>
          )}

          <View style={{ height: 40 }} />
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.light,
  },
  map: {
    flex: 1,
  },
  webViewContainer: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  webFallbackContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: SCREEN_HEIGHT * 0.3,
    paddingHorizontal: 24,
  },
  webFallbackTitle: {
    marginTop: 10,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.dark,
    textAlign: 'center',
  },
  webFallbackSub: {
    marginTop: 4,
    fontSize: 12,
    color: COLORS.gray,
    textAlign: 'center',
  },
  floatingTopContainer: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 10 : 30,
    left: 14,
    right: 14,
    zIndex: 10,
  },
  searchHeaderCard: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 12,
    ...SHADOWS.medium,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.dark,
    padding: 0,
  },
  brandHeroScroll: {
    marginTop: 10,
    flexDirection: 'row',
  },
  brandHeroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginRight: 10,
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  brandHeroCardActive: {
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  brandHeroIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandHeroTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
  },
  brandHeroSub: {
    fontSize: 10,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 1,
  },
  recenterBtn: {
    position: 'absolute',
    right: 16,
    top: Platform.OS === 'ios' ? 168 : 186,
    backgroundColor: COLORS.white,
    borderRadius: 30,
    padding: 8,
    ...SHADOWS.medium,
    zIndex: 9,
  },
  bottomSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: SCREEN_HEIGHT * 0.42,
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    ...SHADOWS.large,
    zIndex: 15,
  },
  bottomSheetExpanded: {
    height: SCREEN_HEIGHT * 0.75,
  },
  sheetHeader: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 6,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    marginBottom: 10,
  },
  branchList: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  branchCard: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
    ...SHADOWS.small,
  },
  branchCardSelected: {
    borderColor: COLORS.primary,
    borderWidth: 2,
    backgroundColor: '#FFF7ED',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  brandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  brandEmoji: {
    fontSize: 12,
  },
  brandNameText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.dark,
    textTransform: 'uppercase',
  },
  distanceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  distanceText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.primary,
  },
  branchTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.dark,
    marginBottom: 4,
  },
  branchAddress: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 16,
    marginBottom: 8,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    flexWrap: 'wrap',
    gap: 6,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  greenDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981',
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },
  phoneBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  phoneText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#059669',
  },
  cardActions: {
    flexDirection: 'row',
    gap: 8,
  },
  showMapBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 10,
    paddingVertical: 8,
  },
  showMapBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  directionsBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    paddingVertical: 8,
  },
  directionsBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  orderNowBtn: {
    flex: 1.15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingVertical: 8,
  },
  orderNowBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.white,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 30,
  },
  emptyText: {
    fontSize: 13,
    color: COLORS.gray,
    fontWeight: '600',
    marginTop: 8,
  },
});
