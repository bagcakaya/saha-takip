import { ONESIGNAL_CONFIG } from '../constants/oneSignalConfig';
import { DeviceService } from './deviceService';
import {
  normalizeTab,
  detectTabFromNotification,
  extractTabAndFilterFromUrl,
} from '../utils/navigationUtils';
import { isUserAdmin } from '../types/auth';

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    OneSignalDeferred?: any[];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    OneSignal?: any;
  }
}

export interface EnvironmentDetails {
  isSupported: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isStandalone: boolean;
  platform: 'ios' | 'android' | 'desktop';
}

export function detectEnvironment(): EnvironmentDetails {
  if (typeof window === 'undefined') {
    return {
      isSupported: false,
      isIOS: false,
      isAndroid: false,
      isStandalone: false,
      platform: 'desktop',
    };
  }
  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua) && !(window as any).MSStream;
  const isAndroid = /Android/.test(ua);
  const platform: 'ios' | 'android' | 'desktop' = isIOS ? 'ios' : isAndroid ? 'android' : 'desktop';
  const isStandalone =
    (window.navigator as any).standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches ||
    document.referrer.includes('android-app://');
  const isSupported = typeof Notification !== 'undefined' && 'serviceWorker' in navigator;
  return { isSupported, isIOS, isAndroid, isStandalone, platform };
}

export interface SubscriptionDetails {
  isSupported: boolean;
  permission: NotificationPermission | 'unsupported';
  isSubscribed: boolean;
  subscriptionId: string | null;
  userId: string | null;
  isStandalone: boolean;
  platform: 'ios' | 'android' | 'desktop';
  serviceWorkerActive: boolean;
  lastHealedAt?: string | null;
  deviceId?: string;
  deviceName?: string;
}

export const OneSignalService = {
  initialized: false,

  isLocalHttpOrigin(): boolean {
    if (typeof window === 'undefined') return false;
    return (
      window.location.protocol === 'http:' &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1'
    );
  },

  isLiveAlertsOptedIn(): boolean {
    if (typeof window !== 'undefined' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      return true;
    }
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem('@saha_takip_live_alerts_enabled') === 'true') {
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  },

  /**
   * Initializes OneSignal Web SDK with unified worker
   */
  init(): void {
    if (typeof window === 'undefined' || this.initialized) return;

    // On plain HTTP IP origins (e.g. http://81.213.219.69:3001), OneSignal Web SDK v16 refuses to init.
    // Skip loading the external SDK script on HTTP IPs and rely on the 5-second SQL Live Heartbeat + Web Audio/Notification engine.
    if (this.isLocalHttpOrigin()) {
      this.initialized = true;
      return;
    }

    // Only initialize if App ID is provided
    if (!ONESIGNAL_CONFIG.APP_ID || ONESIGNAL_CONFIG.APP_ID === 'YOUR_ONESIGNAL_APP_ID') {
      console.log('OneSignal App ID henüz girilmedi, beklemede.');
      return;
    }

    this.initialized = true;

    // Load OneSignal SDK Script
    const script = document.createElement('script');
    script.src = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
    script.defer = true;
    document.head.appendChild(script);

    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal: any) => {
      await OneSignal.init({
        appId: ONESIGNAL_CONFIG.APP_ID,
        allowLocalhostAsSecureOrigin: ONESIGNAL_CONFIG.ALLOW_LOCAL_HOST,
        serviceWorkerParam: { scope: '/' },
        serviceWorkerPath: 'OneSignalSDKWorker.js',
      });

      // Ensure foreground push notifications are always displayed even when app is visible
      if (OneSignal.Notifications && OneSignal.Notifications.addEventListener) {
        OneSignal.Notifications.addEventListener('foregroundWillDisplay', (event: any) => {
          try {
            event?.notification?.display?.();
          } catch {}
        });

        OneSignal.Notifications.addEventListener('click', (event: any) => {
          try {
            console.log('OneSignal notification click event received:', event);
            const notification = event?.notification;
            const additionalData = notification?.additionalData || event?.result?.additionalData || {};
            const launchUrl =
              notification?.launchURL ||
              notification?.launchUrl ||
              event?.result?.url ||
              additionalData?.url ||
              additionalData?.launchURL;

            let tab = normalizeTab(additionalData?.tab);
            let filter = additionalData?.filter;

            if (!tab && launchUrl) {
              const extracted = extractTabAndFilterFromUrl(launchUrl);
              tab = extracted.tab;
              if (!filter) filter = extracted.filter;
            }

            // If tab is still missing, detect from title and body
            if (!tab) {
              const detected = detectTabFromNotification(notification?.title, notification?.body);
              tab = detected.tab;
              if (!filter && detected.filter) filter = detected.filter;
            }

            if (!tab) {
              tab = 'home';
            }

            sessionStorage.setItem('@saha_takip_pending_tab', tab);
            localStorage.setItem('@saha_takip_pending_tab', tab);
            localStorage.setItem('@saha_takip_pending_tab_time', String(Date.now()));
            if (filter) {
              sessionStorage.setItem('@saha_takip_pending_filter', filter);
              localStorage.setItem('@saha_takip_pending_filter', filter);
            }

            try {
              if (typeof BroadcastChannel !== 'undefined') {
                const bc = new BroadcastChannel('saha_takip_channel');
                bc.postMessage({ type: 'saha:navigate', tab, filter, url: launchUrl });
                setTimeout(() => bc.close(), 1000);
              }
            } catch {}

            window.dispatchEvent(
              new CustomEvent('saha:navigate', { detail: { tab, filter } })
            );
          } catch (e) {
            console.warn('OneSignal notification click error:', e);
          }
        });
      }

      // Keep push subscription persistently synced and active across token refreshes
      const pushSubObj = OneSignal?.User?.PushSubscription || OneSignal?.User?.pushSubscription;
      if (pushSubObj && pushSubObj.addEventListener) {
        pushSubObj.addEventListener('change', async (event: any) => {
          console.log('OneSignal push aboneliği güncellendi:', event);
          try {
            const currentSubId = event?.current?.id || pushSubObj.id;
            if (currentSubId) {
              localStorage.setItem('@saha_takip_last_sub_id', currentSubId);
              window.dispatchEvent(
                new CustomEvent('saha:push-subscription-changed', {
                  detail: { subscriptionId: currentSubId },
                })
              );
            }
            const storedUser = localStorage.getItem('@gorev_tamamlama_auth_user');
            if (storedUser) {
              const u = JSON.parse(storedUser);
              if (u && u.id) {
                await OneSignal.login(u.id);
                if (OneSignal.User && OneSignal.User.addTags) {
                  const compCode = (u.companyCode || localStorage.getItem('@saha_takip_company_code') || 'POLATLAR').toUpperCase();
                  await OneSignal.User.addTags({ userId: u.id, role: u.role, name: u.name, company_code: compCode });
                }
                DeviceService.syncCurrentDevice({
                  user: u,
                  pushSubscriptionId: currentSubId || null,
                  pushStatus: currentSubId ? 'connected' : 'pending',
                }).catch(() => {});
              }
            }
          } catch {
            // ignore
          }
        });
      }

      // Auto Opt-In & Identity Sync on startup if browser permission already granted
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          const pushSub = OneSignal?.User?.PushSubscription || OneSignal?.User?.pushSubscription;
          if (pushSub && typeof pushSub.optIn === 'function') {
            await pushSub.optIn();
          }
          const storedUser = localStorage.getItem('@gorev_tamamlama_auth_user');
          if (storedUser) {
            const u = JSON.parse(storedUser);
            if (u && u.id && OneSignal?.login) {
              await OneSignal.login(u.id);
              const compCode = (u.companyCode || localStorage.getItem('@saha_takip_company_code') || 'POLATLAR').toUpperCase();
              if (OneSignal.User?.addTags) {
                await OneSignal.User.addTags({ userId: u.id, role: u.role, name: u.name, company_code: compCode });
              }
              const currentSubId = pushSub?.id || pushSub?.token;
              if (currentSubId) {
                localStorage.setItem('@saha_takip_last_sub_id', currentSubId);
                localStorage.setItem(`@saha_takip_sub_${u.id}`, currentSubId);
              }
            }
          }
        }
      } catch (err) {
        console.warn('OneSignal auto opt-in notice:', err);
      }
    });
  },

  /**
   * Associates current device with the logged-in user ID and ensures opt-in
   */
  loginUser(userId: string, name: string, role: string, companyCode?: string): void {
    if (typeof window === 'undefined') return;

    const compCode = (
      companyCode ||
      localStorage.getItem('@gorev_tamamlama_active_company') ||
      localStorage.getItem('@saha_takip_company_code') ||
      'POLATLAR'
    ).toUpperCase();

    try {
      localStorage.setItem('@saha_takip_company_code', compCode);
      localStorage.setItem('@saha_takip_user_id', userId);
    } catch {}

    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal: any) => {
      try {
        if (OneSignal?.login) {
          await OneSignal.login(userId);
        }
        if (OneSignal?.User?.addTags) {
          await OneSignal.User.addTags({ name, role, userId, company_code: compCode });
        }
        // Push optIn - check both PushSubscription and pushSubscription
        const pushSub = OneSignal?.User?.PushSubscription || OneSignal?.User?.pushSubscription;
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          if (pushSub && typeof pushSub.optIn === 'function') {
            await pushSub.optIn();
          }
        }
        const currentSubId = pushSub?.id || pushSub?.token;
        if (currentSubId) {
          localStorage.setItem('@saha_takip_last_sub_id', currentSubId);
          localStorage.setItem(`@saha_takip_sub_${userId}`, currentSubId);
          localStorage.setItem(`@saha_takip_sub_${compCode}_${userId}`, currentSubId);
        }
      } catch (e) {
        console.warn('OneSignal login hatası:', e);
      }
    });
  },

  /**
   * Disassociates user from device on logout
   */
  logoutUser(): void {
    if (typeof window === 'undefined') return;

    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal: any) => {
      try {
        await OneSignal.logout();
      } catch (e) {
        console.warn('OneSignal logout hatası:', e);
      }
    });
  },

  /**
   * Automatic Self-Healing subscription check:
   * 1. Verifies and updates service worker
   * 2. Re-opts in to push subscription so sleeping tokens are re-registered
   * 3. Binds user ID login and multi-tag identity (userId, role, name, platform, standalone)
   * 4. Persists hardware subscription ID into local storage cache
   */
  async selfHealSubscription(user?: { id: string; name: string; role: string }): Promise<SubscriptionDetails> {
    if (typeof window === 'undefined') {
      return {
        isSupported: false,
        permission: 'unsupported',
        isSubscribed: false,
        subscriptionId: null,
        userId: null,
        isStandalone: false,
        platform: 'desktop',
        serviceWorkerActive: false,
      };
    }

    detectEnvironment();

    // Fast path for Local HTTP IP Origin (e.g., http://81.213.219.69:3001)
    if (this.isLocalHttpOrigin()) {
      let targetUser = user;
      if (!targetUser) {
        try {
          const stored = localStorage.getItem('@gorev_tamamlama_auth_user');
          if (stored) targetUser = JSON.parse(stored);
        } catch {
          // ignore
        }
      }
      const deviceId = DeviceService.getCurrentDeviceId();
      const sqlSubId =
        localStorage.getItem('@saha_takip_last_sub_id') ||
        `SQL-CANLI-${deviceId}`;
      try {
        localStorage.setItem('@saha_takip_live_alerts_enabled', 'true');
        localStorage.setItem('@saha_takip_last_sub_id', sqlSubId);
        localStorage.setItem('@saha_takip_last_healed', new Date().toISOString());
        if (targetUser?.id) {
          localStorage.setItem(`@saha_takip_sub_${targetUser.id}`, sqlSubId);
        }
        window.dispatchEvent(new CustomEvent('saha:notifications-enabled'));
      } catch {
        // ignore
      }
      if (targetUser?.id) {
        DeviceService.syncCurrentDevice({
          user: targetUser,
          pushSubscriptionId: sqlSubId,
          pushStatus: 'connected',
        }).catch(() => {});
      }
      return this.getSubscriptionDetails();
    }

    // 1. Service Worker Health Check & Update
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg?.update) {
          reg.update().catch(() => {});
        }
      } catch (e) {
        console.warn('SW self-heal check:', e);
      }
    }

    // 2. Firmly ensure SDK push opt-in, user identity login and hardware tags
    return new Promise((resolve) => {
      const fallbackResolve = async () => {
        const details = await this.getSubscriptionDetails();
        resolve(details);
      };

      const timer = setTimeout(fallbackResolve, 2500);

      window.OneSignalDeferred = window.OneSignalDeferred || [];
      window.OneSignalDeferred.push(async (OneSignal: any) => {
        clearTimeout(timer);
        try {
          // If browser granted permission, force push opt-in so push token doesn't sleep
          const pushSubObj = OneSignal?.User?.PushSubscription || OneSignal?.User?.pushSubscription;
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            if (pushSubObj?.optIn) {
              const optedIn = pushSubObj.optedIn;
              if (!optedIn) {
                await pushSubObj.optIn();
              }
            }
          }

          // Resolve target user identity
          let targetUser = user;
          if (!targetUser) {
            try {
              const stored = localStorage.getItem('@gorev_tamamlama_auth_user');
              if (stored) targetUser = JSON.parse(stored);
            } catch {
              // ignore
            }
          }

          const subId =
            pushSubObj?.id ||
            pushSubObj?.token ||
            localStorage.getItem('@saha_takip_last_sub_id') ||
            null;

          if (subId) {
            try {
              localStorage.setItem('@saha_takip_last_sub_id', subId);
              localStorage.setItem('@saha_takip_last_healed', new Date().toISOString());
              if (targetUser?.id) {
                localStorage.setItem(`@saha_takip_sub_${targetUser.id}`, subId);
              }
            } catch {
              // ignore
            }
          }

          if (targetUser?.id && OneSignal?.login) {
            await OneSignal.login(targetUser.id);
            const compCode = (
              (targetUser as any)?.companyCode ||
              localStorage.getItem('@saha_takip_company_code') ||
              'POLATLAR'
            ).toUpperCase();

            const cleanTags: Record<string, string> = {
              userId: targetUser.id,
              role: targetUser.role,
              company_code: compCode,
              name: targetUser.name,
              platform: '',
              standalone: '',
              lastHealed: '',
            };


            if (OneSignal?.User?.addTags) {
              await OneSignal.User.addTags(cleanTags).catch(() => {});
            }

            // Also stamp OneSignal player tags and external_user_id securely via server-side /api/send-notification
            if (subId && !String(subId).startsWith('SQL-') && ONESIGNAL_CONFIG.APP_ID) {
              fetch('/api/send-notification', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'X-Saha-Client-Token': 'saha-web-client-v2',
                },
                body: JSON.stringify({
                  action: 'sync_player',
                  playerId: subId,
                  externalUserId: targetUser.id,
                  tags: cleanTags,
                }),
              }).catch(() => {});
            }

            // Sync with central Device Registry
            DeviceService.syncCurrentDevice({
              user: targetUser,
              pushSubscriptionId: subId,
              pushStatus: subId
                ? 'connected'
                : typeof Notification !== 'undefined' && Notification.permission === 'denied'
                ? 'denied'
                : 'pending',
            }).catch(() => {});
          }

          const details = await this.getSubscriptionDetails();
          resolve(details);
        } catch (e) {
          console.warn('OneSignal selfHeal error:', e);
          fallbackResolve();
        }
      });
    });
  },

  /**
   * Retrieves current push subscription details for diagnostics
   */
  async getSubscriptionDetails(): Promise<SubscriptionDetails> {
    const env = detectEnvironment();
    const swActive =
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      !!navigator.serviceWorker.controller;
    const lastHealed =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem('@saha_takip_last_healed')
        : null;
    const deviceId = DeviceService.getCurrentDeviceId();
    const deviceName = DeviceService.getCurrentDeviceName();

    const liveOptIn = this.isLiveAlertsOptedIn();
    const effectivePermission: NotificationPermission | 'unsupported' = liveOptIn
      ? 'granted'
      : typeof Notification !== 'undefined'
      ? Notification.permission
      : 'unsupported';

    const storedSubId =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem('@saha_takip_last_sub_id') ||
          (this.isLocalHttpOrigin() && liveOptIn ? `SQL-CANLI-${deviceId}` : null)
        : null;

    const fallback: SubscriptionDetails = {
      isSupported: true,
      permission: effectivePermission,
      isSubscribed: effectivePermission === 'granted' && !!storedSubId,
      subscriptionId: storedSubId,
      userId: null,
      isStandalone: env.isStandalone,
      platform: env.platform,
      serviceWorkerActive: swActive || this.isLocalHttpOrigin(),
      lastHealedAt: lastHealed,
      deviceId,
      deviceName,
    };

    if (typeof window === 'undefined' || this.isLocalHttpOrigin()) return fallback;

    return new Promise((resolve) => {
      // Safety timeout: Never hang more than 2.5 seconds
      const timer = setTimeout(() => {
        resolve(fallback);
      }, 2500);

      const inspect = (OneSignal: any) => {
        clearTimeout(timer);
        try {
          const isSupported =
            typeof Notification !== 'undefined' && 'serviceWorker' in navigator;
          const permission =
            typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
          const pushSub =
            OneSignal?.User?.PushSubscription || OneSignal?.User?.pushSubscription;
          const subId =
            pushSub?.id ||
            pushSub?.token ||
            localStorage.getItem('@saha_takip_last_sub_id') ||
            null;
          const optedIn = pushSub?.optedIn ?? false;
          const isSubscribed = permission === 'granted' && (optedIn || !!subId);

          if (subId) {
            try {
              localStorage.setItem('@saha_takip_last_sub_id', subId);
            } catch {
              // ignore
            }
          }

          resolve({
            isSupported,
            permission,
            isSubscribed,
            subscriptionId: subId,
            userId: OneSignal?.User?.externalId || null,
            isStandalone: env.isStandalone,
            platform: env.platform,
            serviceWorkerActive:
              typeof navigator !== 'undefined' &&
              'serviceWorker' in navigator &&
              !!navigator.serviceWorker.controller,
            lastHealedAt: lastHealed,
            deviceId,
            deviceName,
          });
        } catch {
          resolve(fallback);
        }
      };

      if (window.OneSignal?.User) {
        inspect(window.OneSignal);
      } else {
        window.OneSignalDeferred = window.OneSignalDeferred || [];
        window.OneSignalDeferred.push((OneSignal: any) => {
          inspect(OneSignal);
        });
      }
    });
  },

  /**
   * Prompts user for notification permission, opts in, and firmly re-links user tags
   */
  async requestPermission(user?: { id: string; name: string; role: string }): Promise<boolean> {
    if (typeof window === 'undefined') return false;

    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('@saha_takip_live_alerts_enabled', 'true');
      }
      window.dispatchEvent(new CustomEvent('saha:notifications-enabled'));
    } catch {
      // ignore
    }

    // 1. Native browser permission check first (avoids SDK hanging on already-granted)
    let hasGranted = typeof Notification !== 'undefined' && Notification.permission === 'granted';

    if (typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
      try {
        const result = await Notification.requestPermission();
        hasGranted = result === 'granted';
      } catch (err) {
        console.warn('Native requestPermission error:', err);
      }
    }

    // Fast path for Local HTTP IP Origin (e.g., http://81.213.219.69:3001)
    if (this.isLocalHttpOrigin()) {
      await this.selfHealSubscription(user).catch(() => {});
      return true;
    }

    // 2. Firmly ensure SDK push opt-in and user credentials without hanging
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        resolve(hasGranted);
      }, 3000);

      const sync = async (OneSignal: any) => {
        clearTimeout(timer);
        try {
          // If browser permission is not yet granted, try OneSignal requestPermission if available
          if (!hasGranted && OneSignal?.Notifications?.requestPermission) {
            try {
              await OneSignal.Notifications.requestPermission();
            } catch {
              // ignore
            }
          }

          // Force opt-in to wake up push subscription
          if (OneSignal?.User?.pushSubscription?.optIn) {
            try {
              await OneSignal.User.pushSubscription.optIn();
            } catch {
              // ignore
            }
          }

          // If user info is available, firmly re-login and re-tag
          if (user && OneSignal?.login) {
            try {
              await OneSignal.login(user.id);
              if (OneSignal?.User?.addTags) {
                const compCode = ((user as any)?.companyCode || localStorage.getItem('@saha_takip_company_code') || 'POLATLAR').toUpperCase();
                await OneSignal.User.addTags({
                  name: user.name,
                  role: user.role,
                  userId: user.id,
                  company_code: compCode,
                });
              }
            } catch {
              // ignore
            }
          }

          const isGranted =
            hasGranted ||
            OneSignal?.Notifications?.permission === true ||
            (typeof Notification !== 'undefined' && Notification.permission === 'granted');

          resolve(isGranted);
        } catch (e) {
          console.warn('OneSignal requestPermission sync hatası:', e);
          resolve(hasGranted);
        }
      };

      if (window.OneSignal?.User) {
        sync(window.OneSignal);
      } else {
        window.OneSignalDeferred = window.OneSignalDeferred || [];
        window.OneSignalDeferred.push((OneSignal: any) => {
          sync(OneSignal);
        });
      }
    });
  },

  /**
   * Memory cache to debounce duplicate push requests within 45 seconds
   */
  recentPushRequests: new Map<string, number>(),

  /**
   * Clears shift push debounce entries when shift hours or attendance records are reset
   */
  clearShiftPushDedupCache(mode: 'all' | 'checkout' = 'all'): void {
    const matches = (k: string): boolean => {
      if (mode === 'checkout') {
        return k.includes('Vardiya Çıkış');
      }
      return k.includes('Vardiya Giriş') || k.includes('Vardiya Çıkış');
    };
    try {
      for (const k of Array.from(this.recentPushRequests.keys())) {
        if (matches(k)) this.recentPushRequests.delete(k);
      }
    } catch {}
    if (typeof localStorage !== 'undefined') {
      try {
        const lsKey = '@saha_recent_push_requests';
        const raw = localStorage.getItem(lsKey);
        if (raw) {
          const cache: Record<string, number> = JSON.parse(raw);
          let changed = false;
          for (const ck of Object.keys(cache)) {
            if (matches(ck)) {
              delete cache[ck];
              changed = true;
            }
          }
          if (changed) localStorage.setItem(lsKey, JSON.stringify(cache));
        }
      } catch {}
    }
  },

  /**
   * Sends a hardware push notification via OneSignal REST API directly to locked phones
   * Features: Single Canonical Dispatch, APNs collapse_id deduplication, and memory debouncing
   */
  async sendPushNotification(params: {
    title: string;
    message: string;
    targetMode?: 'all' | 'custom' | 'self' | 'admin';
    targetUserIds?: string[];
    targetSubscriptionIds?: string[];
    excludeUserIds?: string[];
    excludeSubscriptionIds?: string[];
    companyCode?: string;
    url?: string;
    sendAfter?: string;
    delaySeconds?: number;
    collapseId?: string;
    multiChannelGuarantee?: boolean;
  }): Promise<{ success: boolean; data?: any; error?: string }> {
    let {
      title,
      message,
      targetMode = 'all',
      targetUserIds = [],
      targetSubscriptionIds = [],
      excludeUserIds = [],
      excludeSubscriptionIds = [],
      companyCode,
      url,
      sendAfter,
      delaySeconds,
      collapseId: rawCollapseId,
    } = params;

    let detectedCompanyCode = companyCode;
    if (!detectedCompanyCode && typeof localStorage !== 'undefined') {
      try {
        const u = JSON.parse(localStorage.getItem('@gorev_tamamlama_auth_user') || '{}');
        if (u.companyCode) detectedCompanyCode = u.companyCode;
      } catch {}
      if (!detectedCompanyCode) {
        detectedCompanyCode = localStorage.getItem('@saha_takip_company_code') || 'POLATLAR';
      }
    }
    const targetCompanyCode = (detectedCompanyCode || 'POLATLAR').trim().toUpperCase();

    // If App ID is not configured, skip (REST API Key is managed server-side by /api/send-notification)
    if (
      !ONESIGNAL_CONFIG.APP_ID ||
      ONESIGNAL_CONFIG.APP_ID === 'YOUR_ONESIGNAL_APP_ID'
    ) {
      return { success: false, error: 'OneSignal yapılandırması eksik.' };
    }

    if (targetMode === 'self') {
      if (sendAfter) {
        // Scheduled alarm/reminder for oneself! Deliver to current user's device!
        let currentUserId: string | null = null;
        if (typeof localStorage !== 'undefined') {
          currentUserId = localStorage.getItem('@saha_takip_user_id');
          if (!currentUserId) {
            try {
              const u = JSON.parse(localStorage.getItem('@gorev_tamamlama_auth_user') || '{}');
              currentUserId = u.id || null;
            } catch {}
          }
        }
        if (currentUserId && (!targetUserIds || targetUserIds.length === 0)) {
          targetUserIds = [currentUserId];
          targetMode = 'custom';
        } else if (targetUserIds && targetUserIds.length > 0) {
          targetMode = 'custom';
        } else {
          return { success: true };
        }
      } else {
        return { success: true };
      }
    }

    const cleanIds = Array.isArray(targetUserIds)
      ? targetUserIds.map((id) => String(id).trim()).filter(Boolean)
      : [];

    const cleanSubIds = Array.isArray(targetSubscriptionIds)
      ? targetSubscriptionIds.map((id) => String(id).trim()).filter(Boolean)
      : [];

    // Robust deduplication cache (45-second window, persistent in LocalStorage across tabs & reloads)
    // Scheduled alarms (sendAfter / delaySeconds) are exempted from deduplication so alarms are never dropped!
    const isScheduled = Boolean(sendAfter || (delaySeconds && delaySeconds > 0));
    if (!isScheduled) {
      const dedupKey = `${title.trim()}__${message.trim()}__${targetMode}__${cleanIds.slice().sort().join(',')}__${targetCompanyCode}`;
      const now = Date.now();

      // 1. In-memory check
      const lastSent = this.recentPushRequests.get(dedupKey);
      if (lastSent && now - lastSent < 45000) {
        console.log('Skipping duplicate push notification within 45s debounce window:', title);
        return { success: true, data: { deduped: true } };
      }

      // 2. LocalStorage cross-tab / reload check
      if (typeof localStorage !== 'undefined') {
        try {
          const lsKey = '@saha_recent_push_requests';
          const raw = localStorage.getItem(lsKey);
          const cache: Record<string, number> = raw ? JSON.parse(raw) : {};
          if (cache[dedupKey] && now - cache[dedupKey] < 45000) {
            console.log('Skipping duplicate push notification (cross-tab 45s):', title);
            return { success: true, data: { deduped: true } };
          }
          cache[dedupKey] = now;
          // Clean old records
          for (const [k, ts] of Object.entries(cache)) {
            if (now - ts > 120000) delete cache[k];
          }
          localStorage.setItem(lsKey, JSON.stringify(cache));
        } catch {
          // ignore LS errors
        }
      }

      this.recentPushRequests.set(dedupKey, now);
      if (this.recentPushRequests.size > 100) {
        for (const [k, v] of this.recentPushRequests.entries()) {
          if (now - v > 60000) this.recentPushRequests.delete(k);
        }
      }
    }

    // Known hardware player IDs belonging to POLATLAR to prevent cross-tenant contamination
    const polatlarAdminSubs = [
      '934477f9-0222-4544-be6d-a0c7e08134e6',
      'e217bcd6-63d5-4896-a677-99fd6e2ba5fe',
      '49243a90-8287-4363-8e19-3408dded8e7d',
      '89bcd97c-28f4-4b7e-a70f-fb3748004de8',
      'c14ca5fa-c0b5-40a2-9300-9e36f5ae4d71',
    ];
    const polatlarSubs = [
      ...polatlarAdminSubs,
      '2dfc8e02-5d2f-44b1-a38d-43c0d0b46872',
      '632f4b28-30b7-4fd3-8ed3-5ba5d186dded',
      'f6404c9d-7e09-45cb-8912-b641db201343',
      'f8318d97-802a-4416-8f07-1010e61a5ca7',
    ];
    const nesaAdminSub = '875842fa-942b-4d3a-be08-72be011c1372';

    // 0ms fast device registry reader (reads localStorage immediately, refreshes in background, max 1000ms wait if empty)
    const getFastRegisteredDevices = async (comp: string) => {
      let cachedList: any[] = [];
      if (typeof localStorage !== 'undefined') {
        try {
          const storageKey =
            comp === 'POLATLAR'
              ? '@saha_takip_registered_devices'
              : `@saha_takip_registered_devices_${comp}`;
          const raw = localStorage.getItem(storageKey) || localStorage.getItem('@saha_takip_registered_devices');
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) cachedList = parsed;
          }
        } catch {}
      }
      if (cachedList.length > 0) {
        // Refresh cache in background without delaying push dispatch
        DeviceService.getRegisteredDevices(comp).catch(() => {});
        return cachedList;
      }
      try {
        const res = await Promise.race([
          DeviceService.getRegisteredDevices(comp),
          new Promise<any[]>((resolve) => setTimeout(() => resolve([]), 1000)),
        ]);
        return Array.isArray(res) ? res : [];
      } catch {
        return [];
      }
    };

    const fastRegDevices = await getFastRegisteredDevices(targetCompanyCode);

    // Collect any cached hardware player IDs for target user IDs
    const cachedSubIds: string[] = [];
    if (typeof localStorage !== 'undefined') {
      cleanIds.forEach((uid) => {
        const cached =
          localStorage.getItem(`@saha_takip_sub_${targetCompanyCode}_${uid}`) ||
          localStorage.getItem(`@saha_takip_sub_${uid}`);
        if (cached && !cleanSubIds.includes(cached)) {
          // Strictly reject POLATLAR subs if targeting another company!
          if (targetCompanyCode !== 'POLATLAR' && polatlarSubs.includes(cached)) {
            return;
          }
          if (targetCompanyCode === 'POLATLAR' && cached === nesaAdminSub) {
            return;
          }
          cachedSubIds.push(cached);
        }
      });
      // Also add current device's hardware player ID if current user is in cleanIds
      // Strictly prevent current device player ID from being targeted if current device belongs to another company!
      let myCompany = '';
      let myUid: string | null = localStorage.getItem('@saha_takip_user_id');
      try {
        const u = JSON.parse(localStorage.getItem('@gorev_tamamlama_auth_user') || '{}');
        if (u?.companyCode) myCompany = String(u.companyCode).toUpperCase();
        if (!myUid && u?.id) myUid = String(u.id);
      } catch {}
      if (!myCompany) {
        myCompany = (
          localStorage.getItem('@gorev_tamamlama_active_company') ||
          localStorage.getItem('@saha_takip_company_code') ||
          'POLATLAR'
        ).toUpperCase();
      }
      if (myCompany === targetCompanyCode) {
        const livePushSub =
          typeof window !== 'undefined'
            ? window.OneSignal?.User?.PushSubscription || window.OneSignal?.User?.pushSubscription
            : null;
        const mySub =
          livePushSub?.id ||
          livePushSub?.token ||
          localStorage.getItem('@saha_takip_last_sub_id');
        if (mySub && myUid && cleanIds.includes(myUid) && !cleanSubIds.includes(mySub) && !cachedSubIds.includes(mySub)) {
          if (targetCompanyCode !== 'POLATLAR' && polatlarSubs.includes(mySub)) {
            // Drop
          } else {
            cachedSubIds.push(mySub);
          }
        }
      }
    }

    // Also include any registered devices for these users from fastRegDevices (sorted newest lastSeen first, excluding SQL- pseudo IDs)
    if (cleanIds.length > 0 && Array.isArray(fastRegDevices)) {
      const sortedRegDevs = [...fastRegDevices].sort(
        (a, b) => new Date(b?.lastSeen || 0).getTime() - new Date(a?.lastSeen || 0).getTime()
      );
      sortedRegDevs.forEach((d) => {
        if (
          d.pushSubscriptionId &&
          !String(d.pushSubscriptionId).startsWith('SQL-') &&
          d.userId &&
          cleanIds.includes(d.userId)
        ) {
          if (targetCompanyCode !== 'POLATLAR' && polatlarSubs.includes(d.pushSubscriptionId)) {
            return;
          }
          if (targetCompanyCode === 'POLATLAR' && d.pushSubscriptionId === nesaAdminSub) {
            return;
          }
          if (!cleanSubIds.includes(d.pushSubscriptionId) && !cachedSubIds.includes(d.pushSubscriptionId)) {
            cachedSubIds.push(d.pushSubscriptionId);
          }
        }
      });
    }

    let allHardwareSubIds = Array.from(new Set([...cleanSubIds, ...cachedSubIds])).filter(
      (sub) => Boolean(sub) && !String(sub).startsWith('SQL-')
    );
    if (targetCompanyCode !== 'POLATLAR') {
      allHardwareSubIds = allHardwareSubIds.filter((sub) => !polatlarSubs.includes(sub));
    } else {
      allHardwareSubIds = allHardwareSubIds.filter((sub) => sub !== nesaAdminSub);
    }


    if (targetMode === 'custom' && cleanIds.length === 0 && allHardwareSubIds.length === 0) {
      return { success: false, error: 'Hedef kullanıcı veya cihaz belirtilmedi.' };
    }

    let targetTab: string | null = null;
    let targetFilter: string = '';

    if (url) {
      const extracted = extractTabAndFilterFromUrl(url);
      targetTab = extracted.tab;
      targetFilter = extracted.filter || '';
    }

    if (!targetTab) {
      const detected = detectTabFromNotification(title, message);
      targetTab = detected.tab;
      if (!targetFilter && detected.filter) targetFilter = detected.filter;
    }

    const canonicalUrl = new URL(url || 'https://saha-takip-beige.vercel.app', 'https://saha-takip-beige.vercel.app');
    canonicalUrl.searchParams.set('tab', targetTab);
    if (targetFilter) {
      canonicalUrl.searchParams.set('filter', targetFilter);
    }
    const targetUrl = canonicalUrl.toString();

    // Format APNs/FCM-compliant collapse_id (max 60 chars, alphanumeric + underscores)
    // Ensures iOS APNs and Android FCM collapse identical multi-channel dispatches into 1 on the lock screen,
    // while distinct events (different message or >30s apart) never overwrite each other.
    let collapseId = rawCollapseId;
    if (!collapseId) {
      const safeTitle = title.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 18);
      const safeMsg = message.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 12);
      const targetHash = (cleanIds.join('_') || targetMode).replace(/[^a-zA-Z0-9]/g, '_').slice(0, 10);
      const timeBucket = Math.floor(Date.now() / 30000).toString(36).slice(-4);
      collapseId = `st_${safeTitle}_${safeMsg}_${targetHash}_${timeBucket}`.slice(0, 58);
    } else {
      collapseId = collapseId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
    }

    const basePayload: Record<string, any> = {
      app_id: ONESIGNAL_CONFIG.APP_ID,
      headings: { en: title, tr: title },
      contents: { en: message, tr: message },
      url: targetUrl,
      companyCode: targetCompanyCode,
      data: {
        url: targetUrl,
        launchURL: targetUrl,
        tab: targetTab,
        filter: targetFilter,
        companyCode: targetCompanyCode,
      },
      chrome_web_icon: 'https://saha-takip-beige.vercel.app/icon.png',
      chrome_web_badge: 'https://saha-takip-beige.vercel.app/icon.png',
      icon: 'https://saha-takip-beige.vercel.app/icon.png',
      priority: 10,
      ttl: 259200,
      ios_sound: 'default',
      android_sound: 'default',
      android_visibility: 1, // 1 = Public on lock screen
      content_available: true, // Wakes iOS app in background
      ios_badgeType: 'Increase',
      ios_badgeCount: 1,
      collapse_id: collapseId,
      web_push_topic: collapseId,
    };

    if (sendAfter) {
      basePayload.send_after = sendAfter;
    }
    if (delaySeconds && delaySeconds > 0) {
      basePayload.delaySeconds = delaySeconds;
    }

    try {
      // 1. Target: All subscribers of this company (Strict tenant isolation + Multi-Channel active device delivery)
      if (targetMode === 'all') {
        const cleanExcludeUserIds = Array.isArray(excludeUserIds)
          ? excludeUserIds.map((id) => String(id).trim()).filter(Boolean)
          : [];
        const cleanExcludeSubIds = Array.isArray(excludeSubscriptionIds)
          ? excludeSubscriptionIds.map((s) => String(s).trim()).filter(Boolean)
          : [];
        if (!sendAfter && typeof localStorage !== 'undefined') {
          const currentDeviceSub = localStorage.getItem('@saha_takip_last_sub_id');
          if (currentDeviceSub && cleanExcludeUserIds.length > 0) {
            cleanExcludeSubIds.push(currentDeviceSub);
          }
        }

        const companyFilters: any[] = [
          { field: 'tag', key: 'company_code', relation: '=', value: targetCompanyCode },
        ];
        if (targetCompanyCode !== 'POLATLAR') {
          companyFilters.push({ field: 'tag', key: 'company_code', relation: '!=', value: 'POLATLAR' });
        } else {
          companyFilters.push({ field: 'tag', key: 'company_code', relation: '!=', value: 'NESACOCUK' });
        }
        if (cleanExcludeUserIds.length > 0) {
          cleanExcludeUserIds.forEach((exId) => {
            companyFilters.push({ field: 'tag', key: 'userId', relation: '!=', value: exId });
          });
        }

        let compUserIds: string[] = [];
        if (typeof localStorage !== 'undefined') {
          try {
            const raw = localStorage.getItem('@gorev_tamamlama_users_list');
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) {
                compUserIds = parsed
                  .filter(
                    (u: any) =>
                      (u.companyCode || 'POLATLAR').toUpperCase() === targetCompanyCode &&
                      u.id &&
                      !cleanExcludeUserIds.includes(String(u.id))
                  )
                  .map((u: any) => String(u.id));
              }
            }
          } catch {}
        }

        let registryCompanySubIds: string[] = [];
        if (Array.isArray(fastRegDevices)) {
          registryCompanySubIds = fastRegDevices
            .filter(
              (d) =>
                d.pushSubscriptionId &&
                (!d.userId || !cleanExcludeUserIds.includes(d.userId)) &&
                !cleanExcludeSubIds.includes(d.pushSubscriptionId)
            )
            .map((d) => d.pushSubscriptionId!)
            .filter(Boolean);
        }

        if (targetCompanyCode !== 'POLATLAR') {
          registryCompanySubIds = registryCompanySubIds.filter((sub) => !polatlarSubs.includes(sub));
        } else {
          registryCompanySubIds = registryCompanySubIds.filter((sub) => sub !== nesaAdminSub);
        }

        const allTasks: Promise<void>[] = [];
        const sentIds: string[] = [];

        if (registryCompanySubIds.length > 0) {
          allTasks.push(
            this._postNotification({
              ...basePayload,
              include_player_ids: Array.from(new Set(registryCompanySubIds)),
              bypassServerDedup: true,
            })
              .then((r) => {
                if (r?.id && r.id !== 'deduped') sentIds.push(r.id);
              })
              .catch(() => {})
          );
        }

        allTasks.push(
          this._postNotification({
            ...basePayload,
            filters: companyFilters,
            bypassServerDedup: true,
          })
            .then((r) => {
              if (r?.id && r.id !== 'deduped') sentIds.push(r.id);
            })
            .catch(() => {})
        );

        if (compUserIds.length > 0) {
          allTasks.push(
            this._postNotification({
              ...basePayload,
              include_aliases: { external_id: compUserIds },
              target_channel: 'push',
              bypassServerDedup: true,
            })
              .then((r) => {
                if (r?.id && r.id !== 'deduped') sentIds.push(r.id);
              })
              .catch(() => {})
          );
        }

        await Promise.all(allTasks);
        if (sentIds.length > 0) {
          const joined = Array.from(new Set(sentIds.join(',').split(',').filter(Boolean))).join(',');
          return { success: true, data: { id: joined, ids: sentIds } };
        }
        return { success: true, data: { id: 'dispatched' } };
      }

      // 2. Target: All admins of this company (Strict tenant isolation)
      if (targetMode === 'admin') {
        let adminUserIds: string[] = [];
        if (typeof localStorage !== 'undefined') {
          try {
            const raw = localStorage.getItem('@gorev_tamamlama_users_list');
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) {
                adminUserIds = parsed
                  .filter((u: any) => (u.companyCode || 'POLATLAR').toUpperCase() === targetCompanyCode && (u.role === 'admin' || isUserAdmin(u)) && u.id)
                  .map((u: any) => String(u.id));
              }
            }
          } catch {}
        }

        if (cleanIds.length > 0) {
          adminUserIds = Array.from(new Set([...adminUserIds, ...cleanIds]));
        }

        // STRICT TENANT ISOLATION: Never include POLATLAR super admins if targeting another company!
        if (targetCompanyCode !== 'POLATLAR') {
          adminUserIds = adminUserIds.filter(
            (id) => id !== 'admin-root' && id !== 'mtjsnufrp8pfa' && id !== 'mtjso6drpactx'
          );
        }

        // Fallback for POLATLAR only
        if (adminUserIds.length === 0 && targetCompanyCode === 'POLATLAR') {
          adminUserIds = ['admin-root', 'admin-1', 'mtjsnufrp8pfa'];
        } else if (targetCompanyCode === 'POLATLAR') {
          adminUserIds = Array.from(new Set([...adminUserIds, 'admin-root', 'admin-1', 'mtjsnufrp8pfa']));
        }

        // Exclude specified users (e.g. sender staff who initiated request)
        const cleanExcludeUserIds = Array.isArray(excludeUserIds)
          ? excludeUserIds.map((id) => String(id).trim()).filter(Boolean)
          : [];
        if (cleanExcludeUserIds.length > 0) {
          adminUserIds = adminUserIds.filter((id) => !cleanExcludeUserIds.includes(id));
        }

        // Strategy A: Direct Device Registry Push (0ms from fastRegDevices + known company admin subs)
        let registryAdminSubIds: string[] = [];
        if (Array.isArray(fastRegDevices)) {
          registryAdminSubIds = fastRegDevices
            .filter(
              (d) =>
                (d.userRole === 'admin' || (d.userId && adminUserIds.includes(d.userId))) &&
                d.pushSubscriptionId &&
                (!d.userId || !cleanExcludeUserIds.includes(d.userId))
            )
            .map((d) => d.pushSubscriptionId!)
            .filter(Boolean);
        }

        if (targetCompanyCode === 'POLATLAR') {
          registryAdminSubIds = Array.from(new Set([...registryAdminSubIds, ...polatlarAdminSubs, ...allHardwareSubIds]));
        } else if (targetCompanyCode === 'NESACOCUK') {
          registryAdminSubIds = Array.from(new Set([...registryAdminSubIds, nesaAdminSub, ...allHardwareSubIds]));
        } else {
          registryAdminSubIds = Array.from(new Set([...registryAdminSubIds, ...allHardwareSubIds]));
        }

        if (targetCompanyCode !== 'POLATLAR') {
          registryAdminSubIds = registryAdminSubIds.filter((sub) => !polatlarSubs.includes(sub));
        } else {
          registryAdminSubIds = registryAdminSubIds.filter((sub) => sub !== nesaAdminSub);
        }

        // Exclude specific subscription IDs and the current sender device's player ID
        const cleanExcludeSubIds = Array.isArray(excludeSubscriptionIds)
          ? excludeSubscriptionIds.map((s) => String(s).trim()).filter(Boolean)
          : [];
        const currentDeviceSub = typeof localStorage !== 'undefined' ? localStorage.getItem('@saha_takip_last_sub_id') : null;
        if (currentDeviceSub) {
          cleanExcludeSubIds.push(currentDeviceSub);
        }

        if (cleanExcludeSubIds.length > 0) {
          registryAdminSubIds = registryAdminSubIds.filter((sub) => !cleanExcludeSubIds.includes(sub));
        }

        // Multi-Channel Admin Delivery:
        // Simultaneously dispatches to (A) Device Registry Player IDs, (B) Admin Role Tag Filter, and (C) Admin External ID Aliases
        // using the exact same collapse_id so every admin device (desktop + mobile) receives the push without duplicates!
        const adminFilters: any[] = [
          { field: 'tag', key: 'company_code', relation: '=', value: targetCompanyCode },
          { field: 'tag', key: 'role', relation: '=', value: 'admin' },
        ];
        if (targetCompanyCode !== 'POLATLAR') {
          adminFilters.push({ field: 'tag', key: 'company_code', relation: '!=', value: 'POLATLAR' });
        } else {
          adminFilters.push({ field: 'tag', key: 'company_code', relation: '!=', value: 'NESACOCUK' });
        }
        if (cleanExcludeUserIds.length > 0) {
          cleanExcludeUserIds.forEach((exId) => {
            adminFilters.push({ field: 'tag', key: 'userId', relation: '!=', value: exId });
          });
        }

        const adminSentIds: string[] = [];
        const adminTasks: Promise<void>[] = [];

        if (registryAdminSubIds.length > 0) {
          adminTasks.push(
            this._postNotification({
              ...basePayload,
              include_player_ids: Array.from(new Set(registryAdminSubIds)),
              bypassServerDedup: true,
            })
              .then((r) => {
                if (r?.id && r.id !== 'deduped') adminSentIds.push(r.id);
              })
              .catch(() => {})
          );
        }

        adminTasks.push(
          this._postNotification({
            ...basePayload,
            filters: adminFilters,
            bypassServerDedup: true,
          })
            .then((r) => {
              if (r?.id && r.id !== 'deduped') adminSentIds.push(r.id);
            })
            .catch(() => {})
        );

        if (adminUserIds.length > 0) {
          adminTasks.push(
            this._postNotification({
              ...basePayload,
              include_aliases: { external_id: adminUserIds },
              target_channel: 'push',
              bypassServerDedup: true,
            })
              .then((r) => {
                if (r?.id && r.id !== 'deduped') adminSentIds.push(r.id);
              })
              .catch(() => {})
          );
        }

        await Promise.all(adminTasks);
        if (adminSentIds.length > 0) {
          const joined = Array.from(new Set(adminSentIds.join(',').split(',').filter(Boolean))).join(',');
          return { success: true, data: { id: joined, ids: adminSentIds } };
        }

        return { success: false, error: 'Yönetici bildirimi iletilemedi.' };
      }

      // 3. Target: Explicit Hardware Player IDs (e.g. specific device test or locked screen test)
      if (cleanSubIds.length > 0) {
        let validSubs = cleanSubIds;
        if (targetCompanyCode !== 'POLATLAR') {
          validSubs = validSubs.filter((sub) => !polatlarSubs.includes(sub));
        } else {
          validSubs = validSubs.filter((sub) => sub !== nesaAdminSub);
        }
        if (validSubs.length > 0) {
          try {
            const subPayload = {
              ...basePayload,
              include_player_ids: validSubs,
            };
            const subRes = await this._postNotification(subPayload);
            if (subRes && subRes.id) {
              return { success: true, data: subRes };
            }
          } catch (subErr) {
            console.warn('Direct subscription push failed, falling back to alias/tags:', subErr);
          }
        }
      }

      // 4. Target: Specific Users (Single-channel with waterfall fallback)
      if (cleanIds.length > 0) {
        // STRICT TENANT ISOLATION:
        // Filter cleanIds to ensure every user belongs to targetCompanyCode!
        let validTenantUserIds = cleanIds;
        if (typeof localStorage !== 'undefined') {
          try {
            const raw = localStorage.getItem('@gorev_tamamlama_users_list');
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) {
                validTenantUserIds = cleanIds.filter((uid) => {
                  const match = parsed.find((u: any) => u.id === uid);
                  if (match) {
                    const uComp = (match.companyCode || 'POLATLAR').toUpperCase();
                    return uComp === targetCompanyCode;
                  }
                  return true;
                });
              }
            }
          } catch {}
        }

        if (validTenantUserIds.length === 0) {
          console.warn(`Tenant isolation: All target users were filtered out because they belong to other companies.`);
          return { success: true, data: { tenantFiltered: true } };
        }

        // Build tag filter array for validTenantUserIds
        const buildUserTagFilters = (): any[] => {
          const filterArr: any[] = [];
          const hasGenericAdminId = validTenantUserIds.some((id) => id === 'admin-root' || id === 'admin-1');
          if (hasGenericAdminId) {
            filterArr.push({ field: 'tag', key: 'company_code', relation: '=', value: targetCompanyCode });
          }
          if (validTenantUserIds.length === 1) {
            filterArr.push({ field: 'tag', key: 'userId', relation: '=', value: validTenantUserIds[0] });
          } else {
            const userFilters: any[] = [];
            validTenantUserIds.forEach((id, idx) => {
              if (idx > 0) userFilters.push({ operator: 'OR' });
              userFilters.push({ field: 'tag', key: 'userId', relation: '=', value: id });
            });
            filterArr.push(userFilters);
          }
          return filterArr;
        };

        // MULTI-CHANNEL GUARANTEE FOR ALL TARGETED USER NOTIFICATIONS (Both Immediate & Scheduled):
        // Dispatches across Player IDs + User Tag + External ID with the same collapse_id so if any single channel
        // is stale or delayed, the other channels wake up the device, while FCM/APNs deduplicates them into 1 alert!
        const deliveredIds: string[] = [];

        // 1. First try proxy multi-channel endpoint in a single call
        try {
          const multiRes = await this._postNotification({
            ...basePayload,
            targetUserIds: validTenantUserIds,
            targetSubscriptionIds: allHardwareSubIds,
            multiChannelGuarantee: true,
            bypassServerDedup: true,
          });
          if (multiRes && multiRes.id && multiRes.id !== 'deduped') {
            return { success: true, data: multiRes };
          }
        } catch {
          // Fallback to parallel direct channel calls below
        }

        const tasks: Promise<void>[] = [];
        if (allHardwareSubIds.length > 0) {
          tasks.push(
            this._postNotification({
              ...basePayload,
              include_player_ids: allHardwareSubIds,
              bypassServerDedup: true,
            })
              .then((r) => {
                if (r?.id && r.id !== 'deduped') deliveredIds.push(r.id);
              })
              .catch(() => {})
          );
        }

        tasks.push(
          this._postNotification({
            ...basePayload,
            filters: buildUserTagFilters(),
            bypassServerDedup: true,
          })
            .then((r) => {
              if (r?.id && r.id !== 'deduped') deliveredIds.push(r.id);
            })
            .catch(() => {})
        );

        tasks.push(
          this._postNotification({
            ...basePayload,
            include_aliases: { external_id: validTenantUserIds },
            target_channel: 'push',
            bypassServerDedup: true,
          })
            .then((r) => {
              if (r?.id && r.id !== 'deduped') deliveredIds.push(r.id);
            })
            .catch(() => {})
        );

        await Promise.all(tasks);
        if (deliveredIds.length > 0) {
          const joined = Array.from(new Set(deliveredIds.join(',').split(',').filter(Boolean))).join(',');
          return { success: true, data: { id: joined, ids: deliveredIds } };
        }

        return { success: false, error: 'Kullanıcıya bildirim iletilemedi.' };
      }

      // 5. Fallback: Any cached hardware ID
      if (allHardwareSubIds.length > 0) {
        const subPayload = {
          ...basePayload,
          include_player_ids: allHardwareSubIds,
        };
        const subRes = await this._postNotification(subPayload);
        return { success: true, data: subRes };
      }

      return { success: false, error: 'Hedef kullanıcı veya cihaz bulunamadı.' };
    } catch (err: any) {
      console.warn('OneSignal push gönderim hatası:', err);
      return { success: false, error: err?.message || 'Bildirim iletilemedi.' };
    }

  },

  /**
   * Internal helper to post to OneSignal REST API (with serverless proxy fallback)
   */
  async _postNotification(payload: Record<string, any>): Promise<any> {
    const cleanPayload = { ...payload };
    if (cleanPayload.url) {
      delete cleanPayload.web_url;
      delete cleanPayload.app_url;
    }
    if (cleanPayload.include_aliases && cleanPayload.include_aliases.external_id && cleanPayload.include_aliases.external_id.length === 0) {
      delete cleanPayload.include_aliases;
      delete cleanPayload.target_channel;
    }
    if (cleanPayload.include_player_ids && cleanPayload.include_player_ids.length === 0) {
      delete cleanPayload.include_player_ids;
    }
    if (cleanPayload.filters && cleanPayload.filters.length === 0) {
      delete cleanPayload.filters;
    }

    // 1. Try serverless API proxy first (bypasses browser CORS & prevents unmount/kill cancellation via keepalive)
    try {
      const proxyRes = await fetch('/api/send-notification', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Saha-Client-Token': 'saha-web-client-v2',
        },
        body: JSON.stringify(cleanPayload),
        keepalive: true,
      });
      if (proxyRes.ok) {
        const data = await proxyRes.json();
        if (data?.id) {
          return data;
        }
        if (data && data.errors && (Array.isArray(data.errors) ? data.errors.length > 0 : Object.keys(data.errors).length > 0)) {
          const errMsg = Array.isArray(data.errors)
            ? data.errors.join(', ')
            : typeof data.errors === 'object'
            ? Object.values(data.errors).flat().join(', ')
            : String(data.errors);
          console.error('OneSignal API error from proxy:', data.errors);
          throw new Error(errMsg);
        }
        throw new Error(data?.error || 'OneSignal bildirim ID üretmedi.');
      } else {
        const errText = await proxyRes.text().catch(() => '');
        console.warn(`Proxy /api/send-notification returned ${proxyRes.status}:`, errText);
      }
    } catch (proxyErr) {
      console.warn('Proxy /api/send-notification unavailable or failed, falling back to direct REST:', proxyErr);
    }

    // 2. Fallback to Local SQL Server /api/send-notification proxy (or direct REST only if key present)
    try {
      const fallbackUrl =
        typeof window !== 'undefined' && window.location.hostname !== '81.213.219.69'
          ? '/api/proxy?endpoint=%2Fapi%2Fsend-notification&target=http%3A%2F%2F81.213.219.69%3A3001'
          : 'http://81.213.219.69:3001/api/send-notification';
      const response = await fetch(fallbackUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'X-Saha-Client-Token': 'saha-web-client-v2',
        },
        body: JSON.stringify(cleanPayload),
        keepalive: true,
      });
      const result = await response.json();
      if (result?.id) {
        return result;
      }
      throw new Error(result?.error || 'Sunucu bildirim vekili ID üretmedi.');
    } catch (e) {
      console.error('OneSignal fallback notification fetch failed:', e);
      throw e;
    }
  },

  /**
   * Cancels a scheduled push notification from OneSignal cloud (supports single or comma-separated IDs)
   */
  async cancelNotification(notificationId: string): Promise<boolean> {
    if (!notificationId) return false;

    // 1. Try serverless proxy DELETE first
    try {
      const res = await fetch(`/api/send-notification?id=${encodeURIComponent(notificationId)}`, {
        method: 'DELETE',
        headers: {
          'X-Saha-Client-Token': 'saha-web-client-v2',
        },
        keepalive: true,
      });
      if (res.ok) {
        return true;
      }
    } catch (e) {
      console.warn('DELETE proxy failed, trying POST cancel:', e);
    }

    // 2. Try serverless proxy POST fallback with action: cancel
    try {
      const postRes = await fetch('/api/send-notification', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Saha-Client-Token': 'saha-web-client-v2',
        },
        body: JSON.stringify({ action: 'cancel', id: notificationId }),
        keepalive: true,
      });
      if (postRes.ok) {
        return true;
      }
    } catch (e) {
      console.warn('POST cancel proxy failed:', e);
    }

    // 3. Fallback to Local SQL Server /api/send-notification proxy
    try {
      const fallbackUrl =
        typeof window !== 'undefined' && window.location.hostname !== '81.213.219.69'
          ? '/api/proxy?endpoint=%2Fapi%2Fsend-notification&target=http%3A%2F%2F81.213.219.69%3A3001'
          : 'http://81.213.219.69:3001/api/send-notification';
      const localRes = await fetch(fallbackUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Saha-Client-Token': 'saha-web-client-v2',
        },
        body: JSON.stringify({ action: 'cancel', id: notificationId }),
        keepalive: true,
      });
      if (localRes.ok) {
        return true;
      }
    } catch (localErr) {
      console.warn('Local server cancel fallback failed:', localErr);
    }

    return false;
  },

  /**
   * Schedules hardware push notifications for BOTH staff and company admins when break duration expires.
   * Delivered by OneSignal APNs/FCM directly to locked/killed phones at targetIsoDate.
   * If the staff member finishes their break before targetIsoDate, both scheduled IDs are cancelled automatically.
   */
  async scheduleBreakOverPush(params: {
    userId: string;
    userName?: string;
    targetIsoDate: string;
    breakMinutes: number;
    companyCode: string;
    breakId?: string;
  }): Promise<string | undefined> {
    try {
      // Ensure current device's subscription ID and tags are bound immediately
      const directSubs: string[] = [];
      if (typeof window !== 'undefined') {
        const pushSub =
          window.OneSignal?.User?.PushSubscription || window.OneSignal?.User?.pushSubscription;
        const liveId = pushSub?.id || pushSub?.token;
        if (liveId) {
          directSubs.push(liveId);
          try {
            localStorage.setItem('@saha_takip_last_sub_id', liveId);
            localStorage.setItem(`@saha_takip_sub_${params.userId}`, liveId);
          } catch {}
        } else if (typeof localStorage !== 'undefined') {
          const cachedSub =
            localStorage.getItem(`@saha_takip_sub_${params.userId}`) ||
            localStorage.getItem('@saha_takip_last_sub_id');
          if (cachedSub) directSubs.push(cachedSub);
        }

        try {
          if (window.OneSignal?.login) {
            window.OneSignal.login(params.userId).catch(() => {});
          }
          if (window.OneSignal?.User?.addTags) {
            window.OneSignal.User.addTags({
              userId: params.userId,
              name: params.userName || 'Personel',
              company_code: (params.companyCode || 'POLATLAR').toUpperCase(),
            }).catch(() => {});
          }
        } catch {}
      }

      const uniqueSuffix = params.breakId
        ? String(params.breakId).replace(/[^a-zA-Z0-9]/g, '').slice(-12)
        : String(Date.now()).slice(-8);

      const staffName = params.userName || 'Personel';
      const targetCompany = (params.companyCode || 'POLATLAR').toUpperCase();

      // 1. Personele gidecek mola bitiş bildirimi
      const staffPushPromise = this.sendPushNotification({
        title: '☕ Mola Süreniz Doldu!',
        message: `Mola süreniz (${params.breakMinutes} dk) doldu, lütfen mesaiye dönünüz!`,
        targetMode: 'custom',
        targetUserIds: [params.userId],
        targetSubscriptionIds: directSubs,
        sendAfter: params.targetIsoDate,
        companyCode: targetCompany,
        collapseId: `break_over_${params.userId}_${uniqueSuffix}`,
        url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking&section=breaks',
      }).catch(() => null);

      // 2. Yöneticiye gidecek mola aşım bildirimi (Personel süresinde molayı bitirirse bu ID otomatik iptal edilir)
      const adminPushPromise = this.sendPushNotification({
        title: '⚠️ Personel Mola Süresi Doldu!',
        message: `⚠️ ${staffName}'in mola süresi doldu (${params.breakMinutes} dk), henüz molayı bitirmedi!`,
        targetMode: 'admin',
        excludeUserIds: [params.userId],
        sendAfter: params.targetIsoDate,
        companyCode: targetCompany,
        collapseId: `break_over_adm_${params.userId}_${uniqueSuffix}`,
        url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking&section=breaks',
      }).catch(() => null);

      const [staffRes, adminRes] = await Promise.all([staffPushPromise, adminPushPromise]);

      const scheduledIds: string[] = [];
      if (staffRes?.success && staffRes.data?.id) {
        scheduledIds.push(staffRes.data.id);
      }
      if (adminRes?.success && adminRes.data?.id) {
        scheduledIds.push(adminRes.data.id);
      }

      if (scheduledIds.length > 0) {
        const joined = Array.from(new Set(scheduledIds.join(',').split(',').filter(Boolean))).join(',');
        return joined;
      }
    } catch (e) {
      console.warn('scheduleBreakOverPush error in web:', e);
    }
    return undefined;
  },
};
