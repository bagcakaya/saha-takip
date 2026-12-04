import { AttendanceRecord, ShiftDefinition, ShiftAssignment, LeaveRequest } from '../types/storage';
import { StorageService } from './storageService';
import { NotificationService } from './notificationService';
import { FastActionAgent } from './fastActionAgent';
import { OneSignalService } from './oneSignalService';

export interface ShiftReminderCheckParams {
  attendanceRecords: AttendanceRecord[];
  shifts: ShiftDefinition[];
  shiftAssignments: ShiftAssignment[];
  leaveRequests?: LeaveRequest[];
  companyCode: string;
  currentUser?: { id: string; role?: string; name?: string; companyCode?: string };
  onUpdateRecord?: (record: AttendanceRecord) => void;
  onShowToast?: (toast: { key: string; title: string; body: string; tab?: any }) => void;
}

const LOCAL_DEDUP_PREFIX = '@shift_checkout_alert_';
const LOCAL_CHECKIN_DEDUP_PREFIX = '@shift_checkin_alert_';

type DedupAlertType = '5m' | '10m' | 'staff' | 'admin' | '20m';
type CheckinDedupAlertType = '15m';

const inFlightAlertKeys = new Set<string>();
const inFlightArmKeys = new Set<string>();
const CLOUD_ARMED_PREFIX = '@shift_cloud_armed_';

function normalizeShiftTimeKey(timeStr?: string, fallback: string = '0900'): string {
  if (!timeStr) return fallback;
  const cleaned = timeStr.replace(/[^0-9]/g, '');
  return cleaned || fallback;
}

function getLocalDedupKey(dateStr: string, userId: string, type: DedupAlertType, endTimeKey?: string): string {
  const suffix = endTimeKey ? `_${endTimeKey}` : '';
  return `${LOCAL_DEDUP_PREFIX}${dateStr}${suffix}_${userId}_${type}`;
}

function hasSentLocalAlert(dateStr: string, userId: string, type: DedupAlertType, endTimeKey?: string): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(getLocalDedupKey(dateStr, userId, type, endTimeKey)) === '1';
  } catch {
    return false;
  }
}

function markSentLocalAlert(dateStr: string, userId: string, type: DedupAlertType, endTimeKey?: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(getLocalDedupKey(dateStr, userId, type, endTimeKey), '1');
  } catch {}
}

function getLocalCheckinDedupKey(
  dateStr: string,
  userId: string,
  type: CheckinDedupAlertType,
  startTimeKey?: string
): string {
  const suffix = startTimeKey ? `_${startTimeKey}` : '';
  return `${LOCAL_CHECKIN_DEDUP_PREFIX}${dateStr}${suffix}_${userId}_${type}`;
}

function hasSentLocalCheckinAlert(
  dateStr: string,
  userId: string,
  type: CheckinDedupAlertType,
  startTimeKey?: string
): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(getLocalCheckinDedupKey(dateStr, userId, type, startTimeKey)) === '1';
  } catch {
    return false;
  }
}

function markSentLocalCheckinAlert(
  dateStr: string,
  userId: string,
  type: CheckinDedupAlertType,
  startTimeKey?: string
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(getLocalCheckinDedupKey(dateStr, userId, type, startTimeKey), '1');
  } catch {}
}

function isUserCheckedInOrExcused(
  records: AttendanceRecord[],
  leaveRequests: LeaveRequest[],
  userId: string,
  dateStr: string,
  shiftStartMs: number,
  shiftStartMinutes: number
): boolean {
  // 1. Check attendance records (checked in today, pending check-in approval, completed for current shift, or marked on_leave)
  if (Array.isArray(records) && records.length > 0) {
    const hasCheckIn = records.some((r) => {
      if (!r || r.userId !== userId) return false;
      if (r.checkInApprovalStatus === 'rejected') return false;

      const isSameDate =
        r.date === dateStr ||
        (r.checkInTime && Number(r.checkInTime) >= shiftStartMs - 4 * 60 * 60 * 1000);
      if (!isSameDate) return false;

      // If this record was already completed (checked out) BEFORE the current shift window even started,
      // do not count it as checked-in for the new/updated shift.
      if (
        r.status === 'completed' &&
        r.checkOutTime &&
        Number(r.checkOutTime) > 0 &&
        Number(r.checkOutTime) < shiftStartMs - 15 * 60 * 1000
      ) {
        return false;
      }

      if (r.checkInTime && Number(r.checkInTime) > 0) return true;
      if (
        r.status === 'checked_in' ||
        r.status === 'pending_checkin_approval' ||
        r.status === 'completed' ||
        r.status === 'pending_checkout_approval' ||
        r.status === 'on_leave'
      ) {
        return true;
      }
      return false;
    });
    if (hasCheckIn) return true;
  }

  // 2. Check approved leave requests covering today's shift start
  if (Array.isArray(leaveRequests) && leaveRequests.length > 0) {
    const hasApprovedLeave = leaveRequests.some((req) => {
      if (!req || req.userId !== userId || req.status !== 'approved') return false;
      if (req.leaveType === 'daily') {
        const start = req.date;
        const end = req.endDate || req.date;
        if (start && dateStr >= start && dateStr <= end) return true;
      } else if (req.leaveType === 'hourly' && req.date === dateStr && req.startTime && req.endTime) {
        const [sh, sm] = req.startTime.split(':').map(Number);
        const [eh, em] = req.endTime.split(':').map(Number);
        if (!isNaN(sh) && !isNaN(sm) && !isNaN(eh) && !isNaN(em)) {
          const leaveStartMin = sh * 60 + sm;
          const leaveEndMin = eh * 60 + em;
          if (shiftStartMinutes >= leaveStartMin && shiftStartMinutes < leaveEndMin) {
            return true;
          }
        }
      }
      return false;
    });
    if (hasApprovedLeave) return true;
  }

  return false;
}

/**
 * Evaluates whether a shift-assigned staff member has already checked out (or is excused on approved leave)
 * for today's shift:
 * - If the user has an approved daily/hourly leave covering shift end (or `on_leave` attendance record) -> excused (`hasCheckedOutOrExcused: true`).
 * - If the user has an open attendance record (`checked_in` or `pending_checkin_approval`, no `checkOutTime`, not rejected)
 *   newer than any earlier checkout -> NOT checked out (`hasCheckedOutOrExcused: false`, `activeRecord` returned).
 * - If the user has a completed / pending-checkout record for this shift (`checkOutTime >= shiftStartMs - 15m`)
 *   and no newer open check-in -> ALREADY checked out (`hasCheckedOutOrExcused: true`).
 * - Otherwise (assigned shift active today, not on leave, and has not checked out) -> NOT checked out (`hasCheckedOutOrExcused: false`).
 */
function evaluateUserCheckoutStatus(
  records: AttendanceRecord[],
  leaveRequests: LeaveRequest[],
  userId: string,
  dateStr: string,
  shiftStartMs: number,
  shiftEndMs: number,
  shiftEndMinutes: number
): {
  hasCheckedOutOrExcused: boolean;
  hasActiveCheckIn: boolean;
  activeRecord?: AttendanceRecord;
} {
  // 1. Approved leave check (daily leave or hourly leave covering shift end)
  if (Array.isArray(leaveRequests) && leaveRequests.length > 0) {
    const hasApprovedLeave = leaveRequests.some((req) => {
      if (!req || req.userId !== userId || req.status !== 'approved') return false;
      if (req.leaveType === 'daily') {
        const start = req.date;
        const end = req.endDate || req.date;
        if (start && dateStr >= start && dateStr <= end) return true;
      } else if (req.leaveType === 'hourly' && req.date === dateStr && req.startTime && req.endTime) {
        const [sh, sm] = req.startTime.split(':').map(Number);
        const [eh, em] = req.endTime.split(':').map(Number);
        if (!isNaN(sh) && !isNaN(sm) && !isNaN(eh) && !isNaN(em)) {
          const leaveStartMin = sh * 60 + sm;
          const leaveEndMin = eh * 60 + em;
          if (shiftEndMinutes > leaveStartMin && shiftEndMinutes <= leaveEndMin) {
            return true;
          }
        }
      }
      return false;
    });
    if (hasApprovedLeave) {
      return { hasCheckedOutOrExcused: true, hasActiveCheckIn: false };
    }
  }

  if (!Array.isArray(records) || records.length === 0) {
    return { hasCheckedOutOrExcused: false, hasActiveCheckIn: false };
  }

  // On-leave attendance record check
  const hasOnLeaveRecord = records.some(
    (r) => r && r.userId === userId && r.date === dateStr && r.status === 'on_leave'
  );
  if (hasOnLeaveRecord) {
    return { hasCheckedOutOrExcused: true, hasActiveCheckIn: false };
  }

  // Filter attendance records relevant to today / current shift window (handles UTC vs local date & overnight shifts)
  const relevantRecords = records
    .filter((r) => {
      if (!r || r.userId !== userId) return false;
      if (r.checkInApprovalStatus === 'rejected') return false;
      if (r.status === 'on_leave') return false;

      const checkInTs = Number(r.checkInTime || 0);
      const inShiftTimeRange =
        checkInTs > 0 &&
        checkInTs >= shiftStartMs - 6 * 60 * 60 * 1000 &&
        checkInTs <= shiftEndMs + 6 * 60 * 60 * 1000;

      return r.date === dateStr || inShiftTimeRange;
    })
    .sort((a, b) => Number(b.checkInTime || 0) - Number(a.checkInTime || 0));

  if (relevantRecords.length === 0) {
    return { hasCheckedOutOrExcused: false, hasActiveCheckIn: false };
  }

  // Latest checkout timestamp among relevant records
  let latestCheckOutTs = 0;
  for (const r of relevantRecords) {
    const outTs = Number(r.checkOutTime || 0);
    if (outTs > latestCheckOutTs) {
      latestCheckOutTs = outTs;
    }
  }

  // Check if there is a currently open check-in session (either approved or pending manager approval)
  const activeRecord = relevantRecords.find((r) => {
    const inTs = Number(r.checkInTime || 0);
    if (inTs <= 0) return false;
    if (r.checkOutTime && Number(r.checkOutTime) > 0) return false;
    if (r.status === 'completed' || r.status === 'pending_checkout_approval') return false;
    if (r.checkOutApprovalStatus === 'approved' || r.checkOutApprovalStatus === 'pending') return false;
    if (latestCheckOutTs > inTs) return false;
    return r.status === 'checked_in' || r.status === 'pending_checkin_approval';
  });

  if (activeRecord) {
    return {
      hasCheckedOutOrExcused: false,
      hasActiveCheckIn: true,
      activeRecord,
    };
  }

  // No open check-in session -> check if user completed/submitted checkout for this shift
  const hasCheckedOutForShift = relevantRecords.some((r) => {
    const outTs = Number(r.checkOutTime || 0);
    // Ignore old completed records that finished before the current shift window started
    if (outTs > 0 && outTs < shiftStartMs - 15 * 60 * 1000) {
      return false;
    }
    if (outTs > 0) return true;
    if (r.status === 'completed' || r.status === 'pending_checkout_approval') return true;
    if (r.checkOutApprovalStatus === 'approved' || r.checkOutApprovalStatus === 'pending') return true;
    return false;
  });

  return {
    hasCheckedOutOrExcused: hasCheckedOutForShift,
    hasActiveCheckIn: false,
  };
}

export const ShiftReminderService = {
  /**
   * Returns today's date in local YYYY-MM-DD format based on system clock
   */
  getTodayDateString(): string {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  },

  /**
   * Determines if a staff member has an assigned shift that is scheduled for today.
   * STRICT: Returns null if no shift assignment or today (or overnight shift start day) is not in daysOfWeek.
   */
  getAssignedShiftForToday(
    userId: string,
    shifts: ShiftDefinition[],
    shiftAssignments: ShiftAssignment[]
  ): { assignment: ShiftAssignment; shift: ShiftDefinition } | null {
    if (!userId || !shiftAssignments || shiftAssignments.length === 0) return null;

    const assignment = shiftAssignments.find((a) => a.userId === userId);
    if (!assignment) return null;

    const shift = (shifts && shifts.find((s) => s.id === assignment.shiftId)) || {
      id: assignment.shiftId,
      companyCode: assignment.companyCode,
      name: assignment.shiftName,
      startTime: assignment.startTime,
      endTime: assignment.endTime,
      daysOfWeek: [1, 2, 3, 4, 5, 6],
      createdAt: 0,
      updatedAt: 0,
    };

    const now = new Date();
    // Day check: 1 = Pazartesi ... 7 = Pazar
    let checkDay = now.getDay();
    if (checkDay === 0) checkDay = 7;

    // Overnight shift check (e.g. 22:00 -> 06:00 evaluated at 06:05 AM belongs to previous day's shift)
    const startStr = shift.startTime || assignment.startTime;
    const endStr = shift.endTime || assignment.endTime;
    if (startStr && endStr && startStr.includes(':') && endStr.includes(':')) {
      const [sh, sm] = startStr.split(':').map(Number);
      const [eh, em] = endStr.split(':').map(Number);
      if (!isNaN(sh) && !isNaN(sm) && !isNaN(eh) && !isNaN(em)) {
        const startMin = sh * 60 + sm;
        const endMin = eh * 60 + em;
        const curMin = now.getHours() * 60 + now.getMinutes();
        if (endMin <= startMin && curMin < startMin) {
          checkDay = checkDay === 1 ? 7 : checkDay - 1;
        }
      }
    }

    if (shift.daysOfWeek && shift.daysOfWeek.length > 0 && !shift.daysOfWeek.includes(checkDay)) {
      return null; // Today is not an active workday for this shift
    }

    return { assignment, shift };
  },

  /**
   * Calculates exact shift start and +15m check-in reminder threshold for today:
   * - shiftStartMs: Exact shift start time
   * - targetCheckIn15mMs: 15 minutes after shift start (+15m) -> Check-in reminder to staff
   * - shiftEndMs: Exact shift end time
   */
  calculateShiftStartTimestamps(
    shift: ShiftDefinition,
    assignment?: ShiftAssignment
  ): {
    shiftStartMs: number;
    targetCheckIn15mMs: number;
    shiftEndMs: number;
    shiftStartMinutes: number;
  } | null {
    const startTimeStr = shift.startTime || assignment?.startTime;
    if (!startTimeStr || !startTimeStr.includes(':')) return null;

    const endTimeStr = shift.endTime || assignment?.endTime || '18:00';
    const [startH, startM] = startTimeStr.split(':').map(Number);
    const [endH, endM] = endTimeStr.split(':').map(Number);

    if (isNaN(startH) || isNaN(startM)) return null;

    const now = new Date();
    const shiftStartDate = new Date();
    shiftStartDate.setHours(startH, startM, 0, 0);

    const shiftEndDate = new Date();
    const safeEndH = isNaN(endH) ? 18 : endH;
    const safeEndM = isNaN(endM) ? 0 : endM;
    shiftEndDate.setHours(safeEndH, safeEndM, 0, 0);

    const startTotalMin = startH * 60 + startM;
    const endTotalMin = safeEndH * 60 + safeEndM;

    // Cross-midnight / overnight shift handling (e.g. 22:00 to 06:00)
    if (endTotalMin <= startTotalMin) {
      const currentTotalMin = now.getHours() * 60 + now.getMinutes();
      if (currentTotalMin < startTotalMin) {
        shiftStartDate.setDate(shiftStartDate.getDate() - 1);
      } else {
        shiftEndDate.setDate(shiftEndDate.getDate() + 1);
      }
    }

    const shiftStartMs = shiftStartDate.getTime();
    const targetCheckIn15mMs = shiftStartMs + 15 * 60 * 1000; // Vardiya başlangıcından 15 dk sonra personele hatırlatma
    const shiftEndMs = shiftEndDate.getTime();

    return {
      shiftStartMs,
      targetCheckIn15mMs,
      shiftEndMs,
      shiftStartMinutes: startTotalMin,
    };
  },

  /**
   * Calculates exact shift end and staff reminder thresholds for today:
   * - shiftStartMs: Exact shift start time
   * - shiftEndMs: Exact shift end time
   * - target5mMs: 5 minutes after shift end time (+5m) -> 1st reminder to staff
   * - target10mMs: 10 minutes after shift end time (+10m) -> 2nd reminder to staff
   */
  calculateShiftTimestamps(
    shift: ShiftDefinition,
    assignment?: ShiftAssignment
  ): {
    shiftStartMs: number;
    shiftEndMs: number;
    target5mMs: number;
    target10mMs: number;
    targetStaffMs: number;
    targetAdminMs: number;
    target20mMs: number;
    shiftEndMinutes: number;
  } | null {
    const endTimeStr = shift.endTime || assignment?.endTime;
    if (!endTimeStr || !endTimeStr.includes(':')) return null;

    const startTimeStr = shift.startTime || assignment?.startTime || '08:30';

    const [endH, endM] = endTimeStr.split(':').map(Number);
    const [startH, startM] = startTimeStr.split(':').map(Number);

    if (isNaN(endH) || isNaN(endM)) return null;

    const safeStartH = isNaN(startH) ? 8 : startH;
    const safeStartM = isNaN(startM) ? 30 : startM;

    const now = new Date();
    const shiftStartDate = new Date();
    shiftStartDate.setHours(safeStartH, safeStartM, 0, 0);

    const shiftEndDate = new Date();
    shiftEndDate.setHours(endH, endM, 0, 0);

    // Cross-midnight / overnight shift handling (e.g. 22:00 to 06:00)
    const startTotalMin = safeStartH * 60 + safeStartM;
    const endTotalMin = endH * 60 + endM;
    if (endTotalMin <= startTotalMin) {
      const currentTotalMin = now.getHours() * 60 + now.getMinutes();
      if (currentTotalMin >= startTotalMin) {
        shiftEndDate.setDate(shiftEndDate.getDate() + 1);
      } else {
        shiftStartDate.setDate(shiftStartDate.getDate() - 1);
      }
    }

    const shiftStartMs = shiftStartDate.getTime();
    const shiftEndMs = shiftEndDate.getTime();
    const target5mMs = shiftEndMs + 5 * 60 * 1000; // Vardiya bitiminden 5 dk sonra personele 1. bildirim
    const target10mMs = shiftEndMs + 10 * 60 * 1000; // Vardiya bitiminden 10 dk sonra personele 2. bildirim
    const target20mMs = shiftEndMs + 20 * 60 * 1000;

    return {
      shiftStartMs,
      shiftEndMs,
      target5mMs,
      target10mMs,
      targetStaffMs: target5mMs,
      targetAdminMs: target10mMs,
      target20mMs,
      shiftEndMinutes: endTotalMin,
    };
  },

  /**
   * ÇİFT KATMANLI VARDİYA ÇIKIŞ GÜVENCESİ (ONESIGNAL BULUT ZAMANLAMASI):
   * - Personel işe giriş yaptığında (veya açık mesaisi varken) vardiya bitişinden +5 dk ve +10 dk sonrası için
   *   OneSignal bulutuna zamanlı (send_after) bildirim kurar.
   * - Böylece akşam mesai bitiminde yerel sunucu (OFIS PC) kapatılsa / uyku moduna girse ve hiçbir tarayıcı açık
   *   olmasa dahi kilitli telefona +5 dk ve +10 dk çıkış hatırlatmaları %100 ulaşır!
   * - Personel zamanında çıkış yaptığında hem istemci (cancelShiftCheckoutReminders) hem de sunucu (server.js)
   *   bu zamanlanmış bildirim ID'lerini OneSignal üzerinden anında siler (yanlış bildirim asla gitmez).
   * - Yöneticiye ASLA gecikme bildirimi zamanlanmaz; yalnızca vardiya tanımlı ilgili personele zamanlanır.
   */
  async scheduleShiftCheckoutReminders(params: {
    record: AttendanceRecord;
    shift: ShiftDefinition;
    assignment?: ShiftAssignment;
    companyCode: string;
  }): Promise<{
    shift5mId?: string;
    shiftStaffId?: string;
    shiftAdminId?: string;
    shift10mId?: string;
    shift20mId?: string;
  }> {
    const { record, shift, assignment, companyCode } = params;
    if (
      !record ||
      !record.userId ||
      record.checkOutTime ||
      record.status === 'completed' ||
      record.status === 'pending_checkout_approval' ||
      record.checkInApprovalStatus === 'rejected'
    ) {
      return {};
    }

    const timestamps = this.calculateShiftTimestamps(shift, assignment);
    if (!timestamps) return {};

    const now = Date.now();
    const { target5mMs, target10mMs } = timestamps;
    const shiftEndStr = shift.endTime || assignment?.endTime || '18:00';
    const cleanEndKey = normalizeShiftTimeKey(shiftEndStr, '1800');
    const dateStr = record.date || this.getTodayDateString();
    const comp = (companyCode || record.companyCode || 'POLATLAR').trim().toUpperCase();

    let shift5mId: string | undefined;
    let shift10mId: string | undefined;

    if (target5mMs - now > 20000) {
      try {
        const res5m = await OneSignalService.sendPushNotification({
          title: '🔔 Vardiya Çıkış Hatırlatması (5. Dakika)',
          message: `Saat ${shiftEndStr} vardiyanız 5 dakika önce sona erdi ancak henüz işten çıkış yapmadınız. Lütfen işten çıkış işleminizi yapmayı unutmayın!`,
          targetMode: 'custom',
          targetUserIds: [record.userId],
          companyCode: comp,
          url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
          sendAfter: new Date(target5mMs).toISOString(),
          collapseId: `shift_5m_${dateStr}_${cleanEndKey}_${record.userId}`,
          multiChannelGuarantee: true,
        });
        const id5 = res5m?.data?.id;
        if (id5 && id5 !== 'deduped' && id5 !== 'dispatched' && id5 !== 'tenant_isolated') {
          shift5mId = String(id5);
        }
      } catch (err) {
        console.warn('[ShiftReminder] +5dk bulut yedek zamanlama hatası:', err);
      }
    }

    if (target10mMs - now > 20000) {
      try {
        const res10m = await OneSignalService.sendPushNotification({
          title: '⚠️ Vardiya Çıkış Uyarısı (10. Dakika)',
          message: `Saat ${shiftEndStr} vardiyanız 10 dakika önce sona erdi ve hala işten çıkış yapmadınız! Lütfen işten çıkış işleminizi gerçekleştiriniz.`,
          targetMode: 'custom',
          targetUserIds: [record.userId],
          companyCode: comp,
          url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
          sendAfter: new Date(target10mMs).toISOString(),
          collapseId: `shift_10m_${dateStr}_${cleanEndKey}_${record.userId}`,
          multiChannelGuarantee: true,
        });
        const id10 = res10m?.data?.id;
        if (id10 && id10 !== 'deduped' && id10 !== 'dispatched' && id10 !== 'tenant_isolated') {
          shift10mId = String(id10);
        }
      } catch (err) {
        console.warn('[ShiftReminder] +10dk bulut yedek zamanlama hatası:', err);
      }
    }

    if (typeof localStorage !== 'undefined' && (shift5mId || shift10mId)) {
      try {
        localStorage.setItem(`${CLOUD_ARMED_PREFIX}${record.id}_${cleanEndKey}`, '1');
      } catch {}
    }

    return {
      shift5mId,
      shiftStaffId: shift5mId,
      shiftAdminId: undefined,
      shift10mId,
      shift20mId: undefined,
    };
  },

  /**
   * Bugün zaten işe giriş yapmış (açık mesaisi süren) vardiya personeli için henüz OneSignal bulut
   * çıkış yedekleri (+5dk / +10dk) kurulmamışsa (veya vardiya saati güncellenmişse) tek seferlik kurar.
   */
  async ensureActiveShiftBackupsArmed(params: {
    attendanceRecords: AttendanceRecord[];
    shifts: ShiftDefinition[];
    shiftAssignments: ShiftAssignment[];
    leaveRequests?: LeaveRequest[];
    companyCode: string;
    onUpdateRecord?: (record: AttendanceRecord) => void;
  }): Promise<void> {
    const {
      attendanceRecords = [],
      shifts,
      shiftAssignments,
      leaveRequests = [],
      companyCode,
      onUpdateRecord,
    } = params;
    if (!shiftAssignments || shiftAssignments.length === 0 || !onUpdateRecord) return;

    const todayStr = this.getTodayDateString();
    const now = Date.now();
    const comp = (companyCode || 'POLATLAR').trim().toUpperCase();

    for (const assignment of shiftAssignments) {
      if (!assignment || !assignment.userId) continue;
      const assigned = this.getAssignedShiftForToday(assignment.userId, shifts, shiftAssignments);
      if (!assigned) continue;

      const { shift } = assigned;
      const timestamps = this.calculateShiftTimestamps(shift, assignment);
      if (!timestamps) continue;

      const { shiftStartMs, shiftEndMs, target5mMs, shiftEndMinutes } = timestamps;
      if (now >= target5mMs - 30000) continue; // Vardiya bitişine 30sn'den az kaldıysa canlı kontrol devralır

      const status = evaluateUserCheckoutStatus(
        attendanceRecords,
        leaveRequests,
        assignment.userId,
        todayStr,
        shiftStartMs,
        shiftEndMs,
        shiftEndMinutes
      );
      if (!status.hasActiveCheckIn || !status.activeRecord) continue;

      const rec = status.activeRecord;
      if (rec.shiftCheckout5mNotificationId || rec.shiftCheckout10mNotificationId) continue;

      const shiftEndStr = shift.endTime || assignment.endTime || '18:00';
      const cleanEndKey = normalizeShiftTimeKey(shiftEndStr, '1800');
      const armKey = `${rec.id}_${cleanEndKey}`;
      if (inFlightArmKeys.has(armKey)) continue;

      if (typeof localStorage !== 'undefined') {
        try {
          if (localStorage.getItem(`${CLOUD_ARMED_PREFIX}${armKey}`) === '1') continue;
        } catch {}
      }

      inFlightArmKeys.add(armKey);
      try {
        const freshAll = await StorageService.getAttendanceRecords();
        const freshRec = Array.isArray(freshAll) ? freshAll.find((r) => r && r.id === rec.id) : null;
        if (!freshRec || freshRec.checkOutTime || freshRec.status === 'completed') continue;
        if (freshRec.shiftCheckout5mNotificationId || freshRec.shiftCheckout10mNotificationId) {
          if (typeof localStorage !== 'undefined') {
            try {
              localStorage.setItem(`${CLOUD_ARMED_PREFIX}${armKey}`, '1');
            } catch {}
          }
          continue;
        }

        const scheduled = await this.scheduleShiftCheckoutReminders({
          record: freshRec,
          shift,
          assignment,
          companyCode: freshRec.companyCode || assignment.companyCode || comp,
        });

        if (scheduled.shift5mId || scheduled.shift10mId) {
          onUpdateRecord({
            ...freshRec,
            shiftCheckout5mNotificationId: scheduled.shift5mId,
            shiftCheckoutStaffNotificationId: scheduled.shift5mId,
            shiftCheckout10mNotificationId: scheduled.shift10mId,
          });
        }
      } catch {
        // ignore transient network error; next cycle will retry
      } finally {
        inFlightArmKeys.delete(armKey);
      }
    }
  },

  /**
   * Blocks local check-in alert key when staff checks in (for the specific shift start key if known)
   */
  cancelShiftCheckinReminders(
    userId: string,
    dateStr?: string,
    _companyCode?: string,
    shiftStartTime?: string
  ): void {
    if (!userId) return;
    const targetDate = dateStr || this.getTodayDateString();
    if (shiftStartTime) {
      const cleanStartKey = normalizeShiftTimeKey(shiftStartTime, '0900');
      markSentLocalCheckinAlert(targetDate, userId, '15m', cleanStartKey);
    }
  },

  /**
   * Clears checkout alert dedup keys when a staff member starts a new check-in session on the same day
   * so +5m and +10m checkout reminders are freshly armed for the new active session.
   */
  resetCheckoutAlertsForUser(userId: string, dateStr?: string, companyCode?: string): void {
    if (!userId) return;
    const targetDate = dateStr || this.getTodayDateString();
    if (typeof localStorage !== 'undefined') {
      try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (!k) continue;
          if (k.startsWith(LOCAL_DEDUP_PREFIX) && k.includes(targetDate) && k.includes(userId)) {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach((k) => localStorage.removeItem(k));
      } catch {}
    }

    NotificationService.clearShiftDedupCache('checkout');
    OneSignalService.clearShiftPushDedupCache('checkout');
    StorageService.clearShiftAlertLogsForUsers([userId], targetDate, companyCode, 'checkout_').catch(() => {});
  },

  /**
   * Clears local and cloud check-in/check-out alert dedup keys for given users
   * (e.g. when shift time is updated, shift is reassigned, or attendance record is deleted)
   */
  resetShiftAlertsForUsers(userIds: string[], dateStr?: string, companyCode?: string): void {
    if (!Array.isArray(userIds) || userIds.length === 0) return;
    const targetDate = dateStr || this.getTodayDateString();
    if (typeof localStorage !== 'undefined') {
      try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (!k) continue;
          if (
            k.startsWith(CLOUD_ARMED_PREFIX) ||
            ((k.startsWith(LOCAL_CHECKIN_DEDUP_PREFIX) || k.startsWith(LOCAL_DEDUP_PREFIX)) &&
              (!dateStr || k.includes(targetDate)) &&
              userIds.some((uid) => uid && k.includes(uid)))
          ) {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach((k) => localStorage.removeItem(k));
      } catch {}
    }

    NotificationService.clearShiftDedupCache('all');
    OneSignalService.clearShiftPushDedupCache('all');
    StorageService.clearShiftAlertLogsForUsers(userIds, dateStr, companyCode).catch(() => {});
  },

  /**
   * Cancels any scheduled OneSignal checkout notifications immediately + via persistent queue when staff checks out
   */
  cancelShiftCheckoutReminders(
    record: AttendanceRecord,
    companyCode?: string,
    shiftEndTime?: string
  ): void {
    const comp = (companyCode || record.companyCode || 'POLATLAR').toUpperCase();
    const dateStr = record.date || this.getTodayDateString();

    const idsToCancel = new Set<string>();
    const collect = (raw?: string) => {
      if (!raw) return;
      String(raw)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((id) => idsToCancel.add(id));
    };

    collect(record.shiftCheckout5mNotificationId);
    collect(record.shiftCheckoutStaffNotificationId);
    collect(record.shiftCheckoutAdminNotificationId);
    collect(record.shiftCheckout10mNotificationId);
    collect(record.shiftCheckout20mNotificationId);

    if (idsToCancel.size > 0) {
      const joinedIds = Array.from(idsToCancel).join(',');
      OneSignalService.cancelNotification(joinedIds).catch(() => {});
      FastActionAgent.enqueueCancelNotification(joinedIds, comp);
    }

    if (record.userId && shiftEndTime) {
      const cleanEndKey = normalizeShiftTimeKey(shiftEndTime, '1800');
      markSentLocalAlert(dateStr, record.userId, '5m', cleanEndKey);
      markSentLocalAlert(dateStr, record.userId, '10m', cleanEndKey);
      markSentLocalAlert(dateStr, record.userId, 'staff', cleanEndKey);
    }
  },

  /**
   * VARDİYA BAŞLANGIÇ (İŞE GİRİŞ) HATIRLATICISI (+15. DAKİKA):
   * - Vardiya başlangıcından 15 dakika geçtikten sonra (+15dk .. +45dk penceresinde) canlı veritabanı kontrolü yapılır.
   * - Kullanıcı bugün işe giriş yapmışsa (onaylı veya yönetici onayı bekleyen) ya da onaylı izni varsa BİLDİRİM GİTMEZ.
   * - Hala giriş yapmadıysa SADECE ilgili kullanıcıya OneSignal çok kanallı donanım bildirimi gönderilir
   *   (Yöneticiye ASLA gitmez) ve ancak OneSignal gönderimi başarılı olduktan sonra bulut Slot 23 kaydı mühürlenir.
   */
  async checkShiftCheckinReminders(params: ShiftReminderCheckParams): Promise<void> {
    const {
      attendanceRecords,
      shifts,
      shiftAssignments,
      leaveRequests = [],
      companyCode,
      currentUser,
      onShowToast,
    } = params;

    if (!shiftAssignments || shiftAssignments.length === 0) {
      return;
    }

    const todayStr = this.getTodayDateString();
    const now = Date.now();
    const comp = (companyCode || 'POLATLAR').toUpperCase();

    let freshCloudRecords: AttendanceRecord[] | null = null;
    let freshCloudLeaves: LeaveRequest[] | null = null;
    let freshAlertLogs: Record<string, number> | null = null;

    for (const assignment of shiftAssignments) {
      if (!assignment || !assignment.userId) continue;

      const assignComp = (assignment.companyCode || comp).trim().toUpperCase();
      if (assignComp !== comp) continue;

      // 1. Bugün aktif vardiyası tanımlı mı kontrol et
      const assigned = this.getAssignedShiftForToday(assignment.userId, shifts, shiftAssignments);
      if (!assigned) continue;

      const { shift } = assigned;
      const startTimestamps = this.calculateShiftStartTimestamps(shift, assignment);
      if (!startTimestamps) continue;

      const { shiftStartMs, targetCheckIn15mMs, shiftEndMs, shiftStartMinutes } = startTimestamps;

      // Vardiya başlangıcının üzerinden henüz 15 dakika geçmediyse bekle
      if (now < targetCheckIn15mMs) continue;

      // +15dk vardiya giriş hatırlatması +15. dakika ile +45. dakika arasında çalışır (Saatler sonra ASLA tetiklenmez!)
      if (now >= shiftEndMs || now - shiftStartMs > 45 * 60 * 1000) continue;

      const shiftStartStr = shift.startTime || assignment.startTime || '09:00';
      const cleanStartKey = normalizeShiftTimeKey(shiftStartStr, '0900');
      const cloudAlertKey = `checkin_15m_${todayStr}_${cleanStartKey}_${assignment.userId}`;
      const isMe = currentUser?.id === assignment.userId;

      if (
        hasSentLocalCheckinAlert(todayStr, assignment.userId, '15m', cleanStartKey) ||
        inFlightAlertKeys.has(cloudAlertKey)
      ) {
        continue;
      }

      // Önce mevcut bellek kayıtlarından kontrol et (Giriş yapmışsa veya onaylı izinliyse bildirim gitmez)
      if (
        isUserCheckedInOrExcused(
          attendanceRecords || [],
          leaveRequests,
          assignment.userId,
          todayStr,
          shiftStartMs,
          shiftStartMinutes
        )
      ) {
        continue;
      }

      const staffCompany = (assignment.companyCode || shift.companyCode || comp).trim().toUpperCase();
      inFlightAlertKeys.add(cloudAlertKey);

      try {
        const appUrl =
          typeof window !== 'undefined' && window.location.origin
            ? window.location.origin
            : 'https://saha-takip-beige.vercel.app';
        const title = '🔔 Vardiya Giriş Hatırlatması (15. Dakika)';
        const message = `Saat ${shiftStartStr} vardiyanız 15 dakika önce başladı ancak henüz işe giriş yapmadınız. Lütfen işe giriş işleminizi yapmayı unutmayın!`;

        // CANLI VERİTABANI DOĞRULAMASI:
        try {
          if (!freshCloudRecords) {
            freshCloudRecords = await StorageService.getAttendanceRecords();
          }
          if (!freshCloudLeaves) {
            freshCloudLeaves = await StorageService.getLeaveRequests(staffCompany);
          }
          if (!freshAlertLogs) {
            freshAlertLogs = await StorageService.getShiftAlertLogs(staffCompany);
          }

          if (
            isUserCheckedInOrExcused(
              freshCloudRecords && freshCloudRecords.length > 0 ? freshCloudRecords : attendanceRecords || [],
              freshCloudLeaves && freshCloudLeaves.length > 0 ? freshCloudLeaves : leaveRequests,
              assignment.userId,
              todayStr,
              shiftStartMs,
              shiftStartMinutes
            )
          ) {
            markSentLocalCheckinAlert(todayStr, assignment.userId, '15m', cleanStartKey);
            continue;
          }

          // Sunucu (shiftWatchdog) OneSignal bildirimini zaten gönderdiyse mükerrer push atma;
          // ancak ilgili personelin ekranı açıksa uygulama içi toast/ses uyarısını 1 kez göster!
          if (freshAlertLogs && freshAlertLogs[cloudAlertKey]) {
            markSentLocalCheckinAlert(todayStr, assignment.userId, '15m', cleanStartKey);
            if (isMe) {
              NotificationService.playChime();
              NotificationService.sendNotification(title, message, `${appUrl}/?tab=staff_tracking`, {
                tag: cloudAlertKey,
                skipIfVisible: false,
              });
              if (onShowToast) {
                onShowToast({
                  key: cloudAlertKey,
                  title,
                  body: message,
                  tab: 'staff_tracking',
                });
              }
            }
            continue;
          }
        } catch {
          // Canlı sunucu doğrulaması yapılamadıysa yanlış bildirim göndermemek için bu döngüyü atla
          continue;
        }

        // KRİTİK DÜZELTME: ÖNCE OneSignal donanım push bildirimini gönder, ANCAK başarılı olduktan sonra Slot 23'ü mühürle!
        // Böylece arka plandaki bir tarayıcı sekmesi push atmadan Slot 23'ü mühürleyip sunucu bildirimini ASLA yutamaz!
        const pushRes = await OneSignalService.sendPushNotification({
          title,
          message,
          targetMode: 'custom',
          targetUserIds: [assignment.userId],
          companyCode: staffCompany,
          url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
          collapseId: `shift_in_15m_${todayStr}_${cleanStartKey}_${assignment.userId}`,
          multiChannelGuarantee: true,
        });

        if (pushRes.success) {
          markSentLocalCheckinAlert(todayStr, assignment.userId, '15m', cleanStartKey);
          if (freshAlertLogs) {
            freshAlertLogs[cloudAlertKey] = now;
          }
          await StorageService.markShiftAlertSent(cloudAlertKey, staffCompany);
        }

        if (isMe) {
          markSentLocalCheckinAlert(todayStr, assignment.userId, '15m', cleanStartKey);
          NotificationService.playChime();
          NotificationService.sendNotification(title, message, `${appUrl}/?tab=staff_tracking`, {
            tag: cloudAlertKey,
            skipIfVisible: false,
          });
          if (onShowToast) {
            onShowToast({
              key: cloudAlertKey,
              title,
              body: message,
              tab: 'staff_tracking',
            });
          }
        }
      } finally {
        inFlightAlertKeys.delete(cloudAlertKey);
      }
    }
  },

  /**
   * VARDİYA BİTİŞ (İŞTEN ÇIKIŞ) HATIRLATICISI (+5. VE +10. DAKİKA):
   * - Yöneticiye (Admin) ASLA bildirim gönderilmez!
   * - Bugün aktif vardiyası olan ve onaylı izni bulunmayan personel, vardiya saati bittiği halde HALA çıkış yapmamışsa:
   *   1) +5. dakikada (target5mMs) 1. çıkış hatırlatma bildirimi (OneSignal donanım push + uygulama içi uyarı) gönderilir.
   *   2) +10. dakikada (target10mMs) hala çıkış yapmadıysa 2. çıkış uyarı bildirimi gönderilir.
   */
  async checkShiftCheckoutReminders(params: ShiftReminderCheckParams): Promise<void> {
    const {
      attendanceRecords = [],
      shifts,
      shiftAssignments,
      leaveRequests = [],
      companyCode,
      currentUser,
      onUpdateRecord,
      onShowToast,
    } = params;

    if (!shiftAssignments || shiftAssignments.length === 0) {
      return;
    }

    const todayStr = this.getTodayDateString();
    const now = Date.now();
    const comp = (companyCode || 'POLATLAR').toUpperCase();

    let freshCloudRecords: AttendanceRecord[] | null = null;
    let freshCloudLeaves: LeaveRequest[] | null = null;
    let freshAlertLogs: Record<string, number> | null = null;

    for (const assignment of shiftAssignments) {
      if (!assignment || !assignment.userId) continue;

      const assignComp = (assignment.companyCode || comp).trim().toUpperCase();
      if (assignComp !== comp) continue;

      // 1. Bugün aktif vardiyası tanımlı mı kontrol et
      const assigned = this.getAssignedShiftForToday(assignment.userId, shifts, shiftAssignments);
      if (!assigned) continue;

      const { shift } = assigned;
      const timestamps = this.calculateShiftTimestamps(shift, assignment);
      if (!timestamps) continue;

      const { shiftStartMs, shiftEndMs, target5mMs, target10mMs, shiftEndMinutes } = timestamps;

      // Vardiya bitişinin üzerinden henüz 5 dakika geçmediyse kontrol etmeye gerek yok
      if (now < target5mMs) continue;

      // Vardiya bitişi üzerinden 40 dakikadan fazla geçtiyse eski kontrolleri es geç
      if (now - shiftEndMs > 40 * 60 * 1000) continue;

      const shiftEndStr = shift.endTime || assignment.endTime || '18:00';
      const cleanEndKey = normalizeShiftTimeKey(shiftEndStr, '1800');
      const isMe = currentUser?.id === assignment.userId;

      const is5mLocalSent = hasSentLocalAlert(todayStr, assignment.userId, '5m', cleanEndKey);
      const is10mLocalSent = hasSentLocalAlert(todayStr, assignment.userId, '10m', cleanEndKey);

      const needs5m = !is5mLocalSent && now >= target5mMs && now < target10mMs;
      const needs10m = !is10mLocalSent && now >= target10mMs;

      if (!needs5m && !needs10m) continue;

      const cloudKey5m = `checkout_5m_${todayStr}_${cleanEndKey}_${assignment.userId}`;
      const cloudKey10m = `checkout_10m_${todayStr}_${cleanEndKey}_${assignment.userId}`;
      const inFlightKey = needs10m ? cloudKey10m : cloudKey5m;
      if (inFlightAlertKeys.has(inFlightKey)) continue;

      const memStatus = evaluateUserCheckoutStatus(
        attendanceRecords,
        leaveRequests,
        assignment.userId,
        todayStr,
        shiftStartMs,
        shiftEndMs,
        shiftEndMinutes
      );
      if (memStatus.hasCheckedOutOrExcused) {
        continue;
      }

      const staffCompany = (
        memStatus.activeRecord?.companyCode ||
        assignment.companyCode ||
        shift.companyCode ||
        comp
      )
        .trim()
        .toUpperCase();

      inFlightAlertKeys.add(inFlightKey);

      try {
        const appUrl =
          typeof window !== 'undefined' && window.location.origin
            ? window.location.origin
            : 'https://saha-takip-beige.vercel.app';
        const title5m = '🔔 Vardiya Çıkış Hatırlatması (5. Dakika)';
        const msg5m = `Saat ${shiftEndStr} vardiyanız 5 dakika önce sona erdi ancak henüz işten çıkış yapmadınız. Lütfen işten çıkış işleminizi yapmayı unutmayın!`;
        const title10m = '⚠️ Vardiya Çıkış Uyarısı (10. Dakika)';
        const msg10m = `Saat ${shiftEndStr} vardiyanız 10 dakika önce sona erdi ve hala işten çıkış yapmadınız! Lütfen işten çıkış işleminizi gerçekleştiriniz.`;

        let activeRecord = memStatus.activeRecord;
        try {
          if (!freshCloudRecords) {
            freshCloudRecords = await StorageService.getAttendanceRecords();
          }
          if (!freshCloudLeaves) {
            freshCloudLeaves = await StorageService.getLeaveRequests(staffCompany);
          }
          if (!freshAlertLogs) {
            freshAlertLogs = await StorageService.getShiftAlertLogs(staffCompany);
          }

          const liveStatus = evaluateUserCheckoutStatus(
            freshCloudRecords && freshCloudRecords.length > 0 ? freshCloudRecords : attendanceRecords,
            freshCloudLeaves && freshCloudLeaves.length > 0 ? freshCloudLeaves : leaveRequests,
            assignment.userId,
            todayStr,
            shiftStartMs,
            shiftEndMs,
            shiftEndMinutes
          );

          if (liveStatus.hasCheckedOutOrExcused) {
            continue;
          }

          activeRecord = liveStatus.activeRecord || activeRecord;

          if (freshAlertLogs) {
            if (needs5m && freshAlertLogs[cloudKey5m]) {
              markSentLocalAlert(todayStr, assignment.userId, '5m', cleanEndKey);
              markSentLocalAlert(todayStr, assignment.userId, 'staff', cleanEndKey);
              if (isMe) {
                NotificationService.playChime();
                NotificationService.sendNotification(title5m, msg5m, `${appUrl}/?tab=staff_tracking`, {
                  tag: cloudKey5m,
                  skipIfVisible: false,
                });
                if (onShowToast) {
                  onShowToast({ key: cloudKey5m, title: title5m, body: msg5m, tab: 'staff_tracking' });
                }
              }
              continue;
            }
            if (needs10m && freshAlertLogs[cloudKey10m]) {
              markSentLocalAlert(todayStr, assignment.userId, '10m', cleanEndKey);
              if (isMe) {
                NotificationService.playChime();
                NotificationService.sendNotification(title10m, msg10m, `${appUrl}/?tab=staff_tracking`, {
                  tag: cloudKey10m,
                  skipIfVisible: false,
                });
                if (onShowToast) {
                  onShowToast({ key: cloudKey10m, title: title10m, body: msg10m, tab: 'staff_tracking' });
                }
              }
              continue;
            }
          }
        } catch {
          continue;
        }

        // --- KONTROL 1: VARDİYA BİTİMİNDEN 5 DAKİKA SONRA (SADECE PERSONELE 1. BİLDİRİM) ---
        if (needs5m) {
          if (activeRecord?.shiftCheckout5mNotificationId) {
            OneSignalService.cancelNotification(activeRecord.shiftCheckout5mNotificationId).catch(() => {});
          }

          const pushRes = await OneSignalService.sendPushNotification({
            title: title5m,
            message: msg5m,
            targetMode: 'custom',
            targetUserIds: [assignment.userId],
            companyCode: staffCompany,
            url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
            collapseId: `shift_5m_${todayStr}_${cleanEndKey}_${assignment.userId}`,
            multiChannelGuarantee: true,
          });

          if (pushRes.success) {
            markSentLocalAlert(todayStr, assignment.userId, '5m', cleanEndKey);
            markSentLocalAlert(todayStr, assignment.userId, 'staff', cleanEndKey);
            if (freshAlertLogs) {
              freshAlertLogs[cloudKey5m] = now;
            }
            await StorageService.markShiftAlertSent(cloudKey5m, staffCompany);
          }

          if (isMe) {
            markSentLocalAlert(todayStr, assignment.userId, '5m', cleanEndKey);
            markSentLocalAlert(todayStr, assignment.userId, 'staff', cleanEndKey);
            NotificationService.playChime();
            NotificationService.sendNotification(title5m, msg5m, `${appUrl}/?tab=staff_tracking`, {
              tag: cloudKey5m,
              skipIfVisible: false,
            });
            if (onShowToast) {
              onShowToast({
                key: cloudKey5m,
                title: title5m,
                body: msg5m,
                tab: 'staff_tracking',
              });
            }
          }

          if (activeRecord && onUpdateRecord && pushRes.success) {
            onUpdateRecord({
              ...activeRecord,
              shiftCheckout5mNotified: true,
              shiftCheckout5mNotifiedAt: now,
              shiftCheckoutStaffNotified: true,
              shiftCheckoutStaffNotifiedAt: now,
            });
          }
        }

        // --- KONTROL 2: VARDİYA BİTİMİNDEN 10 DAKİKA SONRA (SADECE PERSONELE 2. BİLDİRİM) ---
        if (needs10m) {
          if (activeRecord?.shiftCheckout10mNotificationId) {
            OneSignalService.cancelNotification(activeRecord.shiftCheckout10mNotificationId).catch(() => {});
          }

          const pushRes = await OneSignalService.sendPushNotification({
            title: title10m,
            message: msg10m,
            targetMode: 'custom',
            targetUserIds: [assignment.userId],
            companyCode: staffCompany,
            url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
            collapseId: `shift_10m_${todayStr}_${cleanEndKey}_${assignment.userId}`,
            multiChannelGuarantee: true,
          });

          if (pushRes.success) {
            markSentLocalAlert(todayStr, assignment.userId, '5m', cleanEndKey);
            markSentLocalAlert(todayStr, assignment.userId, 'staff', cleanEndKey);
            markSentLocalAlert(todayStr, assignment.userId, '10m', cleanEndKey);
            if (freshAlertLogs) {
              freshAlertLogs[cloudKey10m] = now;
            }
            await StorageService.markShiftAlertSent(cloudKey10m, staffCompany);
          }

          if (isMe) {
            markSentLocalAlert(todayStr, assignment.userId, '5m', cleanEndKey);
            markSentLocalAlert(todayStr, assignment.userId, 'staff', cleanEndKey);
            markSentLocalAlert(todayStr, assignment.userId, '10m', cleanEndKey);
            NotificationService.playChime();
            NotificationService.sendNotification(title10m, msg10m, `${appUrl}/?tab=staff_tracking`, {
              tag: cloudKey10m,
              skipIfVisible: false,
            });
            if (onShowToast) {
              onShowToast({
                key: cloudKey10m,
                title: title10m,
                body: msg10m,
                tab: 'staff_tracking',
              });
            }
          }

          if (activeRecord && onUpdateRecord && pushRes.success) {
            onUpdateRecord({
              ...activeRecord,
              shiftCheckout5mNotified: true,
              shiftCheckoutStaffNotified: true,
              shiftCheckout10mNotified: true,
              shiftCheckout10mNotifiedAt: now,
            });
          }
        }
      } finally {
        inFlightAlertKeys.delete(inFlightKey);
      }
    }
  },
};
