import React, { createContext, useContext, useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { LocationItem, TaskStatus, GeneralNote, BackupData, NoteTargetMode, ReturnWarrantyItem, ServiceItem, WorkplaceLocation, Branch, AttendanceRecord, BreakItem, AdminReminder, AdminReminderCategory, LeaveRequest, SecurityLogItem, TimedFollowUp, PersonalNote, AppointmentItem, ShiftDefinition, ShiftAssignment, JobApplication, JobApplicationStatus, StaffSalaryMonthRecord, SalaryPaymentItem, DepartmentSalaryConfig, AccountingDataPayload, AccountingTransaction, AccountingCategory, CashRegister, DailyCashBalance, CariItem, DebtReceivableRecord, FixedExpenseRecord, QuotationRecord, QuotationProduct, QuotationFooterTemplate, QuotationSettings } from '../types/storage';
import { DEFAULT_ACCOUNTING_CATEGORIES, DEFAULT_CASH_REGISTERS, DEFAULT_QUOTATION_FOOTER_TEMPLATES } from '../constants/defaultAccounting';
import { isUserAdmin, isSuperAdmin, canUserAddBranch, UserRole } from '../types/auth';
import { StorageService } from '../services/storageService';
import { DEFAULT_STANDARD_TASKS } from '../constants/defaultTasks';
import { NotificationService } from '../services/notificationService';
import { useAuth } from './AuthContext';
import { supabase } from '../services/supabaseClient';
import { OneSignalService } from '../services/oneSignalService';
import { UserService } from '../services/userService';
import { TabType } from '../components/layout/Header';
import { LocationService } from '../services/locationService';
import { DeviceService } from '../services/deviceService';
import { ServerConfigService } from '../services/serverConfigService';
import { FastActionAgent } from '../services/fastActionAgent';
import { ShiftReminderService } from '../services/shiftReminderService';
import { parseDueDateTime, checkMilestoneTrigger } from '../utils/dateUtils';
import { ApprovalShield } from '../services/approvalShield';
import { SystemLogger } from '../services/systemLogger';

interface StorageContextType {
  locations: LocationItem[];
  allLocations: LocationItem[];
  standardTasks: string[];
  notes: GeneralNote[];
  allNotes: GeneralNote[];
  returnWarrantyItems: ReturnWarrantyItem[];
  services: ServiceItem[];
  allServices: ServiceItem[];
  workplaceLocation: WorkplaceLocation | null;
  branches: Branch[];
  attendanceRecords: AttendanceRecord[];
  adminReminders: AdminReminder[];
  leaveRequests: LeaveRequest[];
  securityLogs: SecurityLogItem[];
  unreadLogsCount: number;
  lastReadTime: number;
  badgeCount: number;
  markAllAsRead: () => Promise<void>;
  markSecurityLogsAsRead: () => Promise<void>;
  deleteSecurityLog: (logId: string) => Promise<void>;
  clearAllSecurityLogs: () => Promise<void>;
  isLoading: boolean;
  activeToast: { title: string; body: string; tab?: TabType; filter?: string } | null;
  dismissToast: () => void;
  addLocation: (name: string, cariName?: string) => Promise<void>;
  deleteLocation: (id: string) => Promise<void>;
  updateTaskStatus: (locationId: string, taskId: string, status: TaskStatus) => Promise<void>;
  addCustomTaskToLocation: (locationId: string, taskName: string) => Promise<void>;
  deleteCustomTaskFromLocation: (locationId: string, taskId: string) => Promise<void>;
  addStandardTask: (taskName: string) => Promise<void>;
  deleteStandardTask: (index: number) => Promise<void>;
  resetStandardTasks: () => Promise<void>;
  updateLocationDetails: (
    locationId: string,
    address: string,
    notes: string,
    latitude?: number,
    longitude?: number,
    name?: string
  ) => Promise<void>;
  addPhotoToLocation: (locationId: string, photoDataUrl: string) => Promise<void>;
  deletePhotoFromLocation: (locationId: string, photoDataUrl: string) => Promise<void>;
  completeLocation: (id: string, completionNote?: string, completionPhotos?: string[]) => Promise<void>;
  approveLocation: (id: string) => Promise<void>;
  rejectLocation: (id: string, reason?: string) => Promise<void>;
  addNote: (
    content: string,
    reminderActive: boolean,
    reminderDate?: string,
    targetMode?: NoteTargetMode,
    targetUserIds?: string[],
    targetUserNames?: string[],
    photos?: string[],
    cariName?: string
  ) => Promise<void>;
  updateNote: (
    id: string,
    content: string,
    reminderActive: boolean,
    reminderDate?: string,
    targetMode?: NoteTargetMode,
    targetUserIds?: string[],
    targetUserNames?: string[],
    photos?: string[],
    cariName?: string
  ) => Promise<void>;
  deleteNote: (id: string) => Promise<void>;
  completeNote: (id: string, completionNote?: string, completionPhotos?: string[]) => Promise<void>;
  approveNote: (id: string) => Promise<void>;
  rejectNote: (id: string, reason?: string) => Promise<void>;
  approveMultipleNotes: (ids: string[]) => Promise<void>;
  completeMultipleNotes: (ids: string[], completionNote?: string) => Promise<void>;
  processNote: (id: string) => Promise<void>;
  unprocessNote: (id: string) => Promise<void>;
  processMultipleNotes: (ids: string[]) => Promise<void>;
  markNoteAsRead: (id: string) => Promise<void>;
  updateNoteMaterials: (id: string, usedMaterials: string) => Promise<void>;
  addAdminReminder: (data: {
    title: string;
    content: string;
    category?: AdminReminderCategory;
    isPinned?: boolean;
    photos?: string[];
    sendPush?: boolean;
  }) => Promise<void>;
  updateAdminReminder: (id: string, updates: Partial<AdminReminder>) => Promise<void>;
  deleteAdminReminder: (id: string) => Promise<void>;
  markReminderAsRead: (id: string) => Promise<void>;
  addReturnWarrantyItem: (
    item: Omit<ReturnWarrantyItem, 'id' | 'createdAt' | 'createdBy' | 'createdByName'>
  ) => Promise<void>;
  updateReturnWarrantyItem: (id: string, updates: Partial<ReturnWarrantyItem>) => Promise<void>;
  deleteReturnWarrantyItem: (id: string) => Promise<void>;
  addService: (
    service: Omit<ServiceItem, 'id' | 'createdAt' | 'createdBy' | 'createdByName'>
  ) => Promise<void>;
  updateService: (id: string, updates: Partial<ServiceItem>) => Promise<void>;
  deleteService: (id: string) => Promise<void>;
  completeService: (id: string, completionNote?: string, completionPhotos?: string[]) => Promise<void>;
  approveService: (id: string) => Promise<void>;
  rejectService: (id: string, reason?: string) => Promise<void>;
  updateWorkplaceLocation: (
    address: string,
    latitude: number,
    longitude: number,
    radiusMeters?: number,
    altLatitude?: number,
    altLongitude?: number
  ) => Promise<void>;
  addBranch: (
    branch: Omit<Branch, 'id' | 'createdAt' | 'updatedAt'> & { companyCode?: string }
  ) => Promise<Branch>;
  updateBranch: (
    id: string,
    updates: Partial<Branch> & { companyCode?: string },
    targetCompanyCode?: string
  ) => Promise<void>;
  deleteBranch: (id: string, targetCompanyCode?: string) => Promise<void>;
  assignStaffToBranch: (branchId: string, userIds: string[], targetCompanyCode?: string) => Promise<void>;
  checkInStaff: (options?: {
    allowOutside?: boolean;
    note?: string;
  }) => Promise<{
    success: boolean;
    message: string;
    distance?: number;
    requiresConfirmation?: boolean;
    confirmationType?: 'checkin' | 'checkout';
    address?: string;
    isPendingApproval?: boolean;
    isLocationDisabled?: boolean;
  }>;
  checkOutStaff: (options?: {
    allowOutside?: boolean;
    note?: string;
  }) => Promise<{
    success: boolean;
    message: string;
    distance?: number;
    requiresConfirmation?: boolean;
    confirmationType?: 'checkin' | 'checkout';
    address?: string;
    isPendingApproval?: boolean;
    isLocationDisabled?: boolean;
  }>;
  startBreak: (note?: string) => Promise<{ success: boolean; message: string }>;
  endBreak: () => Promise<{ success: boolean; message: string }>;
  endBreakForStaff: (recordId: string) => Promise<{ success: boolean; message: string }>;
  approveAttendance: (
    recordId: string,
    actionType: 'checkin' | 'checkout'
  ) => Promise<{ success: boolean; message: string }>;
  rejectAttendance: (
    recordId: string,
    actionType: 'checkin' | 'checkout',
    reason?: string
  ) => Promise<{ success: boolean; message: string }>;
  cancelAttendanceRequest: (recordId: string) => Promise<{ success: boolean; message: string }>;
  deleteAttendanceRecord: (id: string) => Promise<void>;
  updateAttendanceRecord: (id: string, updates: Partial<AttendanceRecord>) => Promise<void>;
  refreshAttendance: () => Promise<void>;
  importBackupData: (backupData: BackupData) => Promise<void>;
  requestLeave: (params: {
    leaveType: 'hourly' | 'daily';
    date: string;
    endDate?: string;
    startTime?: string;
    endTime?: string;
    durationText: string;
    reason: string;
  }) => Promise<{ success: boolean; message: string }>;
  approveLeaveRequest: (requestId: string) => Promise<{ success: boolean; message: string }>;
  rejectLeaveRequest: (requestId: string, reason?: string) => Promise<{ success: boolean; message: string }>;
  cancelLeaveRequest: (requestId: string) => Promise<{ success: boolean; message: string }>;
  deleteLeaveRequest: (requestId: string) => Promise<void>;
  cariler: string[];
  cariItems: CariItem[];
  carilerUpdatedAt: string | null;
  carilerTotal: number;
  addCariItem: (data: {
    name: string;
    address?: string;
    phone?: string;
    tcNo?: string;
    taxNo?: string;
  }) => Promise<CariItem>;
  updateCariItem: (id: string, data: Partial<Omit<CariItem, 'id' | 'createdAt'>>) => Promise<void>;
  deleteCariItem: (id: string) => Promise<void>;
  clearAllCariler: () => Promise<void>;
  loadBundledCarilerTemplate: () => Promise<number>;
  downloadCariTemplateExcel: () => void;
  importCarilerFromExcelFile: (file: File) => Promise<number>;
  exportCarilerToExcelFile: () => void;
  refreshCariler: () => Promise<void>;
  timedFollowUps: TimedFollowUp[];
  activeRingingAlarm: TimedFollowUp | null;
  addTimedFollowUp: (data: {
    cariName: string;
    description: string;
    dueDate: string;
    soundAlarm?: boolean;
    sendPush?: boolean;
  }) => Promise<void>;
  updateTimedFollowUp: (id: string, updates: Partial<TimedFollowUp>) => Promise<void>;
  deleteTimedFollowUp: (id: string) => Promise<void>;
  completeTimedFollowUp: (id: string) => Promise<void>;
  snoozeTimedFollowUp: (id: string, minutes?: number) => Promise<void>;
  dismissAlarm: () => Promise<void>;
  personalNotes: PersonalNote[];
  addPersonalNote: (initialData?: Partial<PersonalNote>) => Promise<PersonalNote>;
  updatePersonalNote: (id: string, updates: Partial<PersonalNote>) => Promise<void>;
  deletePersonalNote: (id: string) => Promise<void>;
  togglePinPersonalNote: (id: string) => Promise<void>;
  refreshPersonalNotes: () => Promise<void>;
  appointments: AppointmentItem[];
  activeRingingAppointment: AppointmentItem | null;
  addAppointment: (data: {
    cariName: string;
    isManualCari?: boolean;
    description: string;
    appointmentDate: string;
    appointmentTime: string;
    repeatMinutes: number;
    repeatLabel?: string;
    remindBeforeDue?: boolean;
  }) => Promise<AppointmentItem>;
  updateAppointment: (id: string, updates: Partial<AppointmentItem>) => Promise<void>;
  deleteAppointment: (id: string) => Promise<void>;
  completeAppointment: (id: string) => Promise<void>;
  snoozeAppointment: (id: string, minutes?: number) => Promise<void>;
  dismissAppointmentAlarm: () => void;
  triggerAppointmentTestNotification: (cariName?: string, description?: string) => Promise<void>;
  shifts: ShiftDefinition[];
  shiftAssignments: ShiftAssignment[];
  createShift: (shift: Omit<ShiftDefinition, 'id' | 'createdAt' | 'updatedAt' | 'companyCode'> & { companyCode?: string }) => Promise<ShiftDefinition>;
  updateShift: (id: string, updates: Partial<ShiftDefinition>) => Promise<void>;
  deleteShift: (id: string) => Promise<void>;
  assignUserShift: (userId: string, userName: string, shiftId: string) => Promise<void>;
  removeUserShift: (userId: string) => Promise<void>;
  updateBranchBreakMinutes: (branchId: string, maxBreakMinutes: number) => Promise<void>;
  updateWorkplaceBreakMinutes: (maxBreakMinutes: number) => Promise<void>;
  updateWorkplaceOutsideCheckInPolicy: (blockOutsideCheckIn: boolean) => Promise<void>;
  refreshShifts: () => Promise<void>;
  jobApplications: JobApplication[];
  addJobApplication: (data: Omit<JobApplication, 'id' | 'createdAt' | 'companyCode'>) => Promise<JobApplication>;
  updateJobApplication: (id: string, updates: Partial<JobApplication>) => Promise<void>;
  deleteJobApplication: (id: string) => Promise<void>;
  updateJobApplicationStatus: (id: string, status: JobApplicationStatus, statusNotes?: string) => Promise<void>;
  convertApplicationToStaff: (applicationId: string, userParams: { username: string; password?: string; name: string; role?: UserRole; branchId?: string }) => Promise<{ success: boolean; user?: any; error?: string }>;
  refreshJobApplications: () => Promise<void>;
  salaryRecords: StaffSalaryMonthRecord[];
  addSalaryPayment: (
    userId: string,
    staffName: string,
    year: number,
    month: number,
    payment: Omit<SalaryPaymentItem, 'id' | 'createdAt'>,
    agreedAmount?: number
  ) => Promise<void>;
  updateSalaryPayment: (
    monthRecordId: string,
    paymentId: string,
    updatedPayment: Partial<SalaryPaymentItem>
  ) => Promise<void>;
  deleteSalaryPayment: (monthRecordId: string, paymentId: string) => Promise<void>;
  updateMonthSalarySettings: (
    userId: string,
    staffName: string,
    year: number,
    month: number,
    agreedAmount?: number,
    notes?: string
  ) => Promise<void>;
  refreshSalaryRecords: () => Promise<void>;
  departmentSalaries: DepartmentSalaryConfig[];
  saveDepartmentSalary: (
    department: string,
    defaultMonthlySalary: number,
    startYear?: number,
    startMonth?: number
  ) => Promise<void>;
  deleteDepartmentSalary: (department: string) => Promise<void>;
  refreshDepartmentSalaries: () => Promise<void>;
  // Muhasebe (Gelir / Gider & Kasa)
  accountingData: AccountingDataPayload;
  addAccountingTransaction: (
    tx: Omit<AccountingTransaction, 'id' | 'createdAt'>
  ) => Promise<void>;
  updateAccountingTransaction: (
    tx: AccountingTransaction
  ) => Promise<void>;
  deleteAccountingTransaction: (id: string) => Promise<void>;
  addAccountingCategory: (
    cat: Omit<AccountingCategory, 'id' | 'createdAt'>
  ) => Promise<void>;
  updateAccountingCategory: (
    cat: AccountingCategory
  ) => Promise<void>;
  deleteAccountingCategory: (id: string) => Promise<void>;
  saveDailyCashBalance: (
    balance: Omit<DailyCashBalance, 'id' | 'updatedAt'>
  ) => Promise<void>;
  addCashRegister: (name: string, description?: string) => Promise<void>;
  deleteCashRegister: (id: string) => Promise<void>;
  addDebtReceivable: (
    item: Omit<DebtReceivableRecord, 'id' | 'createdAt' | 'status'> & { status?: 'pending' | 'paid' }
  ) => Promise<void>;
  updateDebtReceivable: (item: DebtReceivableRecord) => Promise<void>;
  deleteDebtReceivable: (id: string) => Promise<void>;
  toggleDebtReceivableStatus: (id: string) => Promise<void>;
  addFixedExpense: (
    item: Omit<FixedExpenseRecord, 'id' | 'createdAt' | 'status'> & { status?: 'pending' | 'paid' }
  ) => Promise<void>;
  updateFixedExpense: (item: FixedExpenseRecord) => Promise<void>;
  bulkUpdateFixedExpenses: (items: FixedExpenseRecord[]) => Promise<void>;
  deleteFixedExpense: (id: string) => Promise<void>;
  toggleFixedExpenseStatus: (id: string, monthKey?: string) => Promise<void>;
  addQuotation: (
    item: Omit<QuotationRecord, 'id' | 'createdAt'>
  ) => Promise<QuotationRecord>;
  updateQuotation: (item: QuotationRecord) => Promise<void>;
  deleteQuotation: (id: string) => Promise<void>;
  addQuotationProduct: (
    product: Omit<QuotationProduct, 'id' | 'createdAt'>
  ) => Promise<QuotationProduct>;
  updateQuotationProduct: (product: QuotationProduct) => Promise<void>;
  deleteQuotationProduct: (id: string) => Promise<void>;
  addQuotationFooterTemplate: (
    tpl: Omit<QuotationFooterTemplate, 'id' | 'createdAt'>
  ) => Promise<QuotationFooterTemplate>;
  updateQuotationFooterTemplate: (tpl: QuotationFooterTemplate) => Promise<void>;
  deleteQuotationFooterTemplate: (id: string) => Promise<void>;
  updateQuotationSettings: (settings: QuotationSettings) => Promise<void>;
  refreshAccountingData: () => Promise<void>;
}

const StorageContext = createContext<StorageContextType | undefined>(undefined);

const generateId = () => {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 9);
};

const sanitizeCompCode = (compCode?: string) => (compCode || 'POLATLAR').trim().toUpperCase();

const SEEN_NOTES_KEY = (userId: string, compCode?: string) => `@seen_notes_${sanitizeCompCode(compCode)}_${userId}`;
const SEEN_REMINDERS_KEY = (userId: string, compCode?: string) => `@seen_reminders_${sanitizeCompCode(compCode)}_${userId}`;
const SEEN_LOCATIONS_KEY = (userId: string, compCode?: string) => `@seen_locations_${sanitizeCompCode(compCode)}_${userId}`;
const SEEN_WARRANTY_REMINDERS_KEY = (userId: string, compCode?: string) => `@seen_warranty_reminders_${sanitizeCompCode(compCode)}_${userId}`;
const SEEN_COMPLETED_LOCATIONS_KEY = (userId: string, compCode?: string) => `@seen_completed_locations_${sanitizeCompCode(compCode)}_${userId}`;
const SEEN_SERVICES_KEY = (userId: string, compCode?: string) => `@seen_services_${sanitizeCompCode(compCode)}_${userId}`;
const SEEN_COMPLETED_NOTES_KEY = (userId: string, compCode?: string) => `@seen_completed_notes_${sanitizeCompCode(compCode)}_${userId}`;
const SEEN_APPROVAL_NOTES_KEY = (userId: string, compCode?: string) => `@seen_approval_notes_${sanitizeCompCode(compCode)}_${userId}`;
const SEEN_COMPLETED_SERVICES_KEY = (userId: string, compCode?: string) => `@seen_completed_services_${sanitizeCompCode(compCode)}_${userId}`;
const SEEN_APPROVAL_SERVICES_KEY = (userId: string, compCode?: string) => `@seen_approval_services_${sanitizeCompCode(compCode)}_${userId}`;
const SEEN_APPROVAL_LOCATIONS_KEY = (userId: string, compCode?: string) => `@seen_approval_locations_${sanitizeCompCode(compCode)}_${userId}`;
const SEEN_ADMIN_REMINDERS_KEY = (userId: string, compCode?: string) => `@seen_admin_reminders_${sanitizeCompCode(compCode)}_${userId}`;
const SEEN_REMINDER_READS_KEY = (userId: string, compCode?: string) => `@seen_reminder_reads_${sanitizeCompCode(compCode)}_${userId}`;
const SEEN_COMPLETED_RETURNS_KEY = (userId: string, compCode?: string) => `@seen_completed_returns_${sanitizeCompCode(compCode)}_${userId}`;
const SEEN_ATTENDANCE_EVENTS_KEY = (userId: string, compCode?: string) => `@seen_att_events_${sanitizeCompCode(compCode)}_${userId}`;
const SEEN_LEAVE_REQUESTS_KEY = (userId: string, compCode?: string) => `@seen_leave_reqs_${sanitizeCompCode(compCode)}_${userId}`;
const SEEN_INITIALIZED_KEY = (userId: string, compCode?: string) => `@seen_initialized_${sanitizeCompCode(compCode)}_${userId}`;

// Bellek içi (0ms) + LocalStorage destekli bildirim tekilleştirme havuzu.
// LocalStorage kotası dolsa dahi oturum boyunca ve yenilemelerde aynı bildirimin tekrar gelmesini %100 engeller.
const inMemorySeenSets = new Map<string, Set<string>>();

const getStoredSet = (key: string): Set<string> => {
  const mem = inMemorySeenSets.get(key);
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      const combined = new Set<string>(mem ? Array.from(mem) : []);
      if (Array.isArray(parsed)) {
        parsed.forEach((item) => combined.add(String(item)));
      }
      inMemorySeenSets.set(key, combined);
      return combined;
    }
  } catch {
    // ignore
  }
  if (mem) return new Set(mem);
  const fresh = new Set<string>();
  inMemorySeenSets.set(key, fresh);
  return fresh;
};

const saveStoredSet = (key: string, setObj: Set<string>) => {
  const arr = Array.from(setObj).slice(-2500);
  inMemorySeenSets.set(key, new Set(arr));
  try {
    localStorage.setItem(key, JSON.stringify(arr));
  } catch {
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (
          k &&
          (k.startsWith('@gorev_tamamlama_locations') ||
            k.startsWith('@gorev_tamamlama_services') ||
            k.startsWith('@gorev_tamamlama_general_notes') ||
            k.startsWith('@gorev_tamamlama_note_media_cache') ||
            k.startsWith('@gorev_tamamlama_return_warranty') ||
            k.startsWith('@saha_takip_cariler_data'))
        ) {
          localStorage.removeItem(k);
        }
      }
      localStorage.setItem(key, JSON.stringify(arr));
    } catch {
      // ignore
    }
  }
};

const seedExistingRecordsAsSeen = (
  userId: string,
  compCode: string,
  data: {
    locations?: LocationItem[] | null;
    services?: ServiceItem[] | null;
    notes?: GeneralNote[] | null;
    returns?: ReturnWarrantyItem[] | null;
    reminders?: AdminReminder[] | null;
    attendance?: AttendanceRecord[] | null;
    leaves?: LeaveRequest[] | null;
  }
) => {
  const now = Date.now();
  const locs = data.locations || [];
  const srvs = data.services || [];
  const nts = data.notes || [];
  const returns = data.returns || [];
  const reminders = data.reminders || [];
  const attendance = data.attendance || [];
  const leaves = data.leaves || [];

  if (locs.length > 0) {
    const seenLocs = getStoredSet(SEEN_LOCATIONS_KEY(userId, compCode));
    const seenCompletedLocs = getStoredSet(SEEN_COMPLETED_LOCATIONS_KEY(userId, compCode));
    const seenApprovalLocations = getStoredSet(SEEN_APPROVAL_LOCATIONS_KEY(userId, compCode));
    locs.forEach((l) => {
      seenLocs.add(l.id);
      const isComplete =
        Array.isArray(l.tasks) &&
        l.tasks.length > 0 &&
        l.tasks.every((t) => t.status === 'completed' || t.status === 'not_present');
      if (isComplete) seenCompletedLocs.add(l.id);
      if (l.status === 'pending_approval' && l.completedAt) {
        seenApprovalLocations.add(`${l.id}_pending_${l.completedAt}`);
      }
      if (l.status === 'approved' && l.approvedAt) {
        seenApprovalLocations.add(`${l.id}_approved_${l.approvedAt}`);
      }
      if (l.status === 'rejected' && l.rejectedAt) {
        seenApprovalLocations.add(`${l.id}_rejected_${l.rejectedAt}`);
      }
    });
    saveStoredSet(SEEN_LOCATIONS_KEY(userId, compCode), seenLocs);
    saveStoredSet(SEEN_COMPLETED_LOCATIONS_KEY(userId, compCode), seenCompletedLocs);
    saveStoredSet(SEEN_APPROVAL_LOCATIONS_KEY(userId, compCode), seenApprovalLocations);
  }

  if (srvs.length > 0) {
    const seenServices = getStoredSet(SEEN_SERVICES_KEY(userId, compCode));
    const seenCompletedServices = getStoredSet(SEEN_COMPLETED_SERVICES_KEY(userId, compCode));
    const seenApprovalServices = getStoredSet(SEEN_APPROVAL_SERVICES_KEY(userId, compCode));
    srvs.forEach((s) => {
      seenServices.add(s.id);
      if (s.status === 'pending_approval' && s.completedAt) {
        seenCompletedServices.add(`${s.id}_${s.completedAt}`);
      }
      if (s.status === 'approved' && s.approvedAt) {
        seenApprovalServices.add(`${s.id}_approved_${s.approvedAt}`);
      }
      if (s.status === 'rejected' && s.rejectedAt) {
        seenApprovalServices.add(`${s.id}_rejected_${s.rejectedAt}`);
      }
    });
    saveStoredSet(SEEN_SERVICES_KEY(userId, compCode), seenServices);
    saveStoredSet(SEEN_COMPLETED_SERVICES_KEY(userId, compCode), seenCompletedServices);
    saveStoredSet(SEEN_APPROVAL_SERVICES_KEY(userId, compCode), seenApprovalServices);
  }

  if (nts.length > 0) {
    const seenNotes = getStoredSet(SEEN_NOTES_KEY(userId, compCode));
    const seenReminders = getStoredSet(SEEN_REMINDERS_KEY(userId, compCode));
    const seenCompletedNotes = getStoredSet(SEEN_COMPLETED_NOTES_KEY(userId, compCode));
    const seenApprovalNotes = getStoredSet(SEEN_APPROVAL_NOTES_KEY(userId, compCode));
    nts.forEach((n) => {
      seenNotes.add(n.id);
      if (n.reminderActive && n.reminderDate) {
        const reminderTime = new Date(n.reminderDate).getTime();
        if (reminderTime <= now) seenReminders.add(n.id);
      }
      if (n.status === 'pending_approval' && n.completedAt) {
        seenCompletedNotes.add(`${n.id}_${n.completedAt}`);
      }
      if (n.status === 'approved' && n.approvedAt) {
        seenApprovalNotes.add(`${n.id}_approved_${n.approvedAt}`);
      }
      if (n.status === 'rejected' && n.rejectedAt) {
        seenApprovalNotes.add(`${n.id}_rejected_${n.rejectedAt}`);
      }
    });
    saveStoredSet(SEEN_NOTES_KEY(userId, compCode), seenNotes);
    saveStoredSet(SEEN_REMINDERS_KEY(userId, compCode), seenReminders);
    saveStoredSet(SEEN_COMPLETED_NOTES_KEY(userId, compCode), seenCompletedNotes);
    saveStoredSet(SEEN_APPROVAL_NOTES_KEY(userId, compCode), seenApprovalNotes);
  }

  if (returns.length > 0) {
    const seenWarranty = getStoredSet(SEEN_WARRANTY_REMINDERS_KEY(userId, compCode));
    const seenCompletedReturns = getStoredSet(SEEN_COMPLETED_RETURNS_KEY(userId, compCode));
    returns.forEach((r) => {
      if (r.reminderActive && r.reminderDate) {
        const reminderTime = new Date(r.reminderDate).getTime();
        if (reminderTime <= now) seenWarranty.add(r.id);
      }
      if (r.status === 'completed' && r.completedAt) {
        seenCompletedReturns.add(`${r.id}_${r.completedAt}`);
      }
    });
    saveStoredSet(SEEN_WARRANTY_REMINDERS_KEY(userId, compCode), seenWarranty);
    saveStoredSet(SEEN_COMPLETED_RETURNS_KEY(userId, compCode), seenCompletedReturns);
  }

  if (reminders.length > 0) {
    const seenAdminReminders = getStoredSet(SEEN_ADMIN_REMINDERS_KEY(userId, compCode));
    const seenReminderReads = getStoredSet(SEEN_REMINDER_READS_KEY(userId, compCode));
    reminders.forEach((r) => {
      seenAdminReminders.add(r.id);
      if (r.readBy && Array.isArray(r.readBy)) {
        r.readBy.forEach((readerId) => seenReminderReads.add(`${r.id}_${readerId}`));
      }
    });
    saveStoredSet(SEEN_ADMIN_REMINDERS_KEY(userId, compCode), seenAdminReminders);
    saveStoredSet(SEEN_REMINDER_READS_KEY(userId, compCode), seenReminderReads);
  }

  if (attendance.length > 0) {
    const seenAtt = getStoredSet(SEEN_ATTENDANCE_EVENTS_KEY(userId, compCode));
    attendance.forEach((rec) => {
      if (!rec || !rec.id) return;
      seenAtt.add(`in_${rec.id}`);
      if (rec.checkOutTime || rec.status === 'completed' || rec.status === 'pending_checkout_approval') {
        seenAtt.add(`out_${rec.id}_${rec.checkOutTime || rec.status}`);
      }
      if (Array.isArray(rec.breaks)) {
        rec.breaks.forEach((b) => {
          if (b?.id || b?.startTime) {
            seenAtt.add(`brk_start_${rec.id}_${b.id || b.startTime}`);
            if (b.endTime) {
              seenAtt.add(`brk_end_${rec.id}_${b.id || b.startTime}_${b.endTime}`);
            }
          }
        });
      }
    });
    saveStoredSet(SEEN_ATTENDANCE_EVENTS_KEY(userId, compCode), seenAtt);
  }

  if (leaves.length > 0) {
    const seenLeaves = getStoredSet(SEEN_LEAVE_REQUESTS_KEY(userId, compCode));
    leaves.forEach((lr) => {
      if (lr && lr.id) {
        seenLeaves.add(`leave_${lr.id}_${lr.status || 'pending'}`);
      }
    });
    saveStoredSet(SEEN_LEAVE_REQUESTS_KEY(userId, compCode), seenLeaves);
  }

  try {
    localStorage.setItem(SEEN_INITIALIZED_KEY(userId, compCode), 'true');
  } catch {}
};

export const StorageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, users, company, viewingCompany } = useAuth();
  const isSuper = isSuperAdmin(user);
  const activeCompCode = (
    (isSuper ? viewingCompany?.code : null) ||
    user?.companyCode ||
    company?.code ||
    'POLATLAR'
  ).trim().toUpperCase();
  const activeCompId = (isSuper ? viewingCompany?.id : null) || company?.id || (activeCompCode === 'POLATLAR' ? 1 : undefined);
  const compCode = activeCompCode;
  const isInitialSyncCompleteRef = useRef<boolean>(false);
  const sessionStartTimeRef = useRef<number>(Date.now());
  const firedInAppAlertsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    SystemLogger.setUserContext(
      user
        ? {
            ...user,
            companyCode: activeCompCode,
          }
        : null
    );
  }, [user, activeCompCode]);

  const [allLocations, setAllLocations] = useState<LocationItem[]>([]);
  const [standardTasks, setStandardTasks] = useState<string[]>([]);
  const [allNotes, setAllNotes] = useState<GeneralNote[]>([]);
  const allNotesRef = useRef<GeneralNote[]>([]);
  allNotesRef.current = allNotes;
  const recentLocalNoteEditsRef = useRef<Map<string, number>>(new Map());

  const mergeNotesPreservingReads = (fresh: GeneralNote[], current: GeneralNote[]): GeneralNote[] => {
    const currentMap = new Map(current.map((n) => [n.id, n]));
    const freshIds = new Set(fresh.map((n) => n.id));
    const now = Date.now();
    const merged = fresh.map((n) => {
      const prev = currentMap.get(n.id);
      if (!prev) return n;
      const localEditTs = recentLocalNoteEditsRef.current.get(n.id) || 0;
      const isRecentLocalEdit = now - localEditTs < 45000;
      const mergedReadBy = Array.from(new Set([...(prev.readBy || []), ...(n.readBy || [])]));
      const keepPhotos =
        n.photos && n.photos.length > 0
          ? n.photos
          : prev.photos && prev.photos.length > 0
            ? prev.photos
            : [];
      const keepCompPhotos =
        n.completionPhotos && n.completionPhotos.length > 0
          ? n.completionPhotos
          : prev.completionPhotos && prev.completionPhotos.length > 0
            ? prev.completionPhotos
            : [];
      return {
        ...n,
        status:
          isRecentLocalEdit && prev.status && prev.status !== 'pending' && n.status === 'pending'
            ? prev.status
            : n.status,
        completedAt: n.completedAt || (isRecentLocalEdit ? prev.completedAt : undefined),
        completedBy: n.completedBy || (isRecentLocalEdit ? prev.completedBy : undefined),
        completedByName: n.completedByName || (isRecentLocalEdit ? prev.completedByName : undefined),
        completionNote: n.completionNote || (isRecentLocalEdit ? prev.completionNote : undefined),
        cariName: n.cariName || prev.cariName,
        usedMaterials: n.usedMaterials || prev.usedMaterials,
        photos: keepPhotos,
        completionPhotos: keepCompPhotos,
        mediaSlotId: n.mediaSlotId || prev.mediaSlotId,
        mediaUpdatedAt: n.mediaUpdatedAt || prev.mediaUpdatedAt,
        readBy: mergedReadBy,
      };
    });
    const inFlightNew = current.filter(
      (c) => !freshIds.has(c.id) && now - (c.createdAt || 0) < 30000
    );
    return inFlightNew.length > 0 ? [...inFlightNew, ...merged] : merged;
  };
  const [returnWarrantyItems, setReturnWarrantyItems] = useState<ReturnWarrantyItem[]>([]);
  const [allServices, setAllServices] = useState<ServiceItem[]>([]);
  const allServicesRef = useRef<ServiceItem[]>([]);
  allServicesRef.current = allServices;

  const mergeServicesPreservingMedia = (fresh: ServiceItem[], current: ServiceItem[]): ServiceItem[] => {
    const currentMap = new Map(current.map((s) => [s.id, s]));
    const freshIds = new Set(fresh.map((s) => s.id));
    const now = Date.now();
    const merged = fresh.map((s) => {
      const prev = currentMap.get(s.id);
      if (!prev) return s;
      return {
        ...s,
        cariName: s.cariName || prev.cariName,
        photos: s.photos && s.photos.length > 0 ? s.photos : prev.photos || [],
        completionPhotos:
          s.completionPhotos && s.completionPhotos.length > 0
            ? s.completionPhotos
            : prev.completionPhotos || [],
      };
    });
    // Preserve any optimistic service created in the last 30s whose background upload is still in flight
    const inFlightNew = current.filter(
      (c) => !freshIds.has(c.id) && now - (c.createdAt || 0) < 30000
    );
    return inFlightNew.length > 0 ? [...inFlightNew, ...merged] : merged;
  };
  const [workplaceLocation, setWorkplaceLocation] = useState<WorkplaceLocation | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [adminReminders, setAdminReminders] = useState<AdminReminder[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [securityLogs, setSecurityLogs] = useState<SecurityLogItem[]>([]);
  const [cariler, setCariler] = useState<string[]>([]);
  const [cariItems, setCariItems] = useState<CariItem[]>([]);
  const [carilerUpdatedAt, setCarilerUpdatedAt] = useState<string | null>(null);
  const [carilerTotal, setCarilerTotal] = useState<number>(0);
  const [timedFollowUps, setTimedFollowUps] = useState<TimedFollowUp[]>([]);
  const [personalNotes, setPersonalNotes] = useState<PersonalNote[]>([]);
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [activeRingingAppointment, setActiveRingingAppointment] = useState<AppointmentItem | null>(null);
  const [shifts, setShifts] = useState<ShiftDefinition[]>([]);
  const [shiftAssignments, setShiftAssignments] = useState<ShiftAssignment[]>([]);
  const [jobApplications, setJobApplications] = useState<JobApplication[]>([]);
  const [salaryRecords, setSalaryRecords] = useState<StaffSalaryMonthRecord[]>([]);
  const [departmentSalaries, setDepartmentSalaries] = useState<DepartmentSalaryConfig[]>([]);
  const [accountingData, setAccountingData] = useState<AccountingDataPayload>({
    transactions: [],
    categories: DEFAULT_ACCOUNTING_CATEGORIES,
    cashRegisters: DEFAULT_CASH_REGISTERS,
    dailyBalances: [],
  });
  const [activeRingingAlarm, setActiveRingingAlarm] = useState<TimedFollowUp | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [dataCompanyCode, setDataCompanyCode] = useState<string>('');
  const [activeToast, setActiveToast] = useState<{
    title: string;
    body: string;
    tab?: TabType;
    filter?: string;
  } | null>(null);

  const unreadLogsCount = useMemo(() => securityLogs.filter((l) => !l.read).length, [securityLogs]);

  // 24/7 Autonomous Tenant Watchdog Heartbeat
  // Runs silently on mount and every 30 minutes to auto-heal tenant isolation & verify push service health
  useEffect(() => {
    const runWatchdog = async () => {
      try {
        const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://saha-takip-beige.vercel.app';
        await fetch(`${baseUrl}/api/tenant-watchdog`, {
          method: 'GET',
          headers: {
            'Cache-Control': 'no-cache',
            'X-Saha-Client-Token': 'saha-web-client-v2',
          },
        });
      } catch {
        // Silent background self-healing
      }
    };

    const initialTimer = setTimeout(runWatchdog, 3000);
    const intervalTimer = setInterval(runWatchdog, 30 * 60 * 1000);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(intervalTimer);
    };
  }, []);

  // Helper to strictly get admin IDs for a specific company (Prevents cross-tenant leak!)
  const getCompanyAdminIds = (targetCompCode?: string): string[] => {
    const cleanComp = (targetCompCode || user?.companyCode || compCode || 'POLATLAR').trim().toUpperCase();

    // 1. Filter currently loaded users strictly by companyCode
    let compAdmins = users
      .filter((u) => (u.companyCode || 'POLATLAR').trim().toUpperCase() === cleanComp && (u.role === 'admin' || isUserAdmin(u)))
      .map((u) => u.id);

    // 2. If not found, try cached users in localStorage
    if (compAdmins.length === 0 && typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem('@gorev_tamamlama_users_list');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            compAdmins = parsed
              .filter((u: any) => (u.companyCode || 'POLATLAR').trim().toUpperCase() === cleanComp && (u.role === 'admin' || isUserAdmin(u)))
              .map((u: any) => String(u.id));
          }
        }
      } catch {}
    }

    // 3. Fallback only if POLATLAR: ['admin-1']. For other companies like NESACOCUK, NEVER fallback to POLATLAR super admins!
    if (compAdmins.length === 0 && cleanComp === 'POLATLAR') {
      return ['admin-1'];
    }

    return compAdmins;
  };

  // Load initial data on mount + Supabase Realtime listener
  useEffect(() => {
    if (!user) {
      setAllLocations([]);
      setStandardTasks([]);
      setAllNotes([]);
      setReturnWarrantyItems([]);
      setAllServices([]);
      setWorkplaceLocation(null);
      setBranches([]);
      setAttendanceRecords([]);
      setAdminReminders([]);
      setLeaveRequests([]);
      setSecurityLogs([]);
      setCariler([]);
      setCariItems([]);
      setCarilerUpdatedAt(null);
      setCarilerTotal(0);
      setTimedFollowUps([]);
      setPersonalNotes([]);
      setAccountingData({ transactions: [], categories: DEFAULT_ACCOUNTING_CATEGORIES, cashRegisters: DEFAULT_CASH_REGISTERS, dailyBalances: [] });
      setActiveRingingAlarm(null);
      setIsLoading(false);
      setDataCompanyCode('');
      return;
    }

    const currentCompCode = activeCompCode;
    const currentCompId = activeCompId;
    const compCode = currentCompCode;
    const compId = currentCompId;

    // Immediately clear state from any previous company / session and indicate loading
    setAllLocations([]);
    setStandardTasks([]);
    setAllNotes([]);
    setReturnWarrantyItems([]);
    setAllServices([]);
    setWorkplaceLocation(null);
    setBranches([]);
    setAttendanceRecords([]);
    setAdminReminders([]);
    setLeaveRequests([]);
    setSecurityLogs([]);
    setCariler([]);
    setCarilerUpdatedAt(null);
    setCarilerTotal(0);
    setTimedFollowUps([]);
    setPersonalNotes([]);
    setShifts([]);
    setShiftAssignments([]);
    setActiveRingingAlarm(null);
    setIsLoading(true);
    setDataCompanyCode('');
    isInitialSyncCompleteRef.current = false;
    sessionStartTimeRef.current = Date.now();

    StorageService.setCompany(compCode, compId);
    FastActionAgent.start(compCode);

    let isMounted = true;
    const isPolatlar = compCode === 'POLATLAR';

    const initData = async () => {
      // 1. FAST CACHE HYDRATION (Stale-While-Revalidate: ~20ms)
      try {
        const cached = await StorageService.getCachedData();
        if (isMounted) {
          seedExistingRecordsAsSeen(user.id, compCode, {
            locations: cached.locations,
            services: cached.services,
            notes: cached.notes,
            returns: cached.returnWarranty,
            reminders: cached.adminReminders,
            attendance: cached.attendanceRecords,
            leaves: cached.leaveRequests,
          });
          if (cached.locations && cached.locations.length > 0) setAllLocations(cached.locations);
          if (cached.standardTasks && cached.standardTasks.length > 0) setStandardTasks(cached.standardTasks);
          if (cached.notes && cached.notes.length > 0) setAllNotes(cached.notes);
          if (cached.returnWarranty && cached.returnWarranty.length > 0) setReturnWarrantyItems(cached.returnWarranty);
          if (cached.services && cached.services.length > 0) setAllServices(cached.services);
          if (cached.workplaceLocation) setWorkplaceLocation(cached.workplaceLocation);
          if (cached.branches && cached.branches.length > 0) setBranches(cached.branches);
          if (cached.attendanceRecords && cached.attendanceRecords.length > 0) setAttendanceRecords(cached.attendanceRecords);
          if (cached.adminReminders && cached.adminReminders.length > 0) setAdminReminders(cached.adminReminders);
          if (cached.leaveRequests && cached.leaveRequests.length > 0) setLeaveRequests(cached.leaveRequests);
          if (cached.securityLogs && cached.securityLogs.length > 0) setSecurityLogs(cached.securityLogs);
          if (cached.timedFollowUps && cached.timedFollowUps.length > 0) setTimedFollowUps(cached.timedFollowUps);
          if (cached.carilerData && cached.carilerData.cariler && cached.carilerData.cariler.length > 0) {
            setCariler(cached.carilerData.cariler);
            setCariItems(cached.carilerData.cariItems || []);
            setCarilerUpdatedAt(cached.carilerData.updatedAt);
            setCarilerTotal(cached.carilerData.total);
          }
          // Fast cached personal notes for this user
          StorageService.getPersonalNotes(user.id).then((userCachedNotes) => {
            if (isMounted && userCachedNotes && userCachedNotes.length > 0) {
              setPersonalNotes(userCachedNotes);
            }
          }).catch(() => {});
          // Fast cached appointments for company
          StorageService.getAppointments().then((cachedAppts) => {
            if (isMounted && cachedAppts && cachedAppts.length > 0) {
              setAppointments(cachedAppts);
            }
          }).catch(() => {});
          // Fast cached shifts for company
          StorageService.getShiftData().then((sData) => {
            if (isMounted && sData) {
              if (sData.definitions && sData.definitions.length > 0) setShifts(sData.definitions);
              if (sData.assignments && sData.assignments.length > 0) setShiftAssignments(sData.assignments);
            }
          }).catch(() => {});
          // Fast cached accounting data for company (instant IndexedDB read, no cloud wait)
          StorageService.getCachedAccountingData().then((acc) => {
            if (isMounted && acc) setAccountingData(acc);
          }).catch(() => {});
          // If cached data was loaded, unlock the UI immediately
          if (
            (cached.locations && cached.locations.length > 0) ||
            (cached.notes && cached.notes.length > 0) ||
            (cached.services && cached.services.length > 0) ||
            (cached.carilerData && cached.carilerData.cariler.length > 0)
          ) {
            setIsLoading(false);
            setDataCompanyCode(compCode);
          }
        }
      } catch (cacheErr) {
        console.warn('Initial cache hydration error:', cacheErr);
      }

      // 2. NETWORK FETCH (Background synchronization)
      try {
        const [locs, tasks, nts, returns, srvs, wpLoc, branchList, attRecs, reminders, cariData, leaveReqs, secLogs, followUps, myPersonalNotes, appts, shiftData, jobApps, salaries, deptSalaries, accData] = await Promise.all([
          StorageService.getLocations(),
          StorageService.getStandardTasks(),
          StorageService.getNotes(),
          StorageService.getReturnWarrantyItems(),
          StorageService.getServices(),
          StorageService.getWorkplaceLocation(),
          StorageService.getBranches(),
          StorageService.getAttendanceRecords(),
          StorageService.getAdminReminders(),
          StorageService.getCarilerData(),
          StorageService.getLeaveRequests(),
          StorageService.getSecurityLogs(),
          StorageService.getTimedFollowUps(),
          StorageService.getPersonalNotes(user.id),
          StorageService.getAppointments(),
          StorageService.getShiftData(),
          StorageService.getJobApplications(),
          StorageService.getSalaryRecords(),
          StorageService.getDepartmentSalaries(),
          StorageService.getAccountingData(),
        ]);
        if (!isMounted) return;
        if (accData) setAccountingData(accData);

        const migratedLocs = locs.map((l) => ({
          ...l,
          createdBy: l.createdBy || 'admin-root',
          createdByName: l.createdByName || 'Sistem Yöneticisi',
        }));

        // Always seed all records present on app open into SEEN_* so opening the app never blasts popups/toasts/chimes for existing records.
        // Unread counts in "Bildirimler" (badgeCount) remain intact because badgeCount uses lastReadTime!
        seedExistingRecordsAsSeen(user.id, compCode, {
          locations: migratedLocs,
          services: srvs,
          notes: nts,
          returns,
          reminders,
          attendance: attRecs,
          leaves: leaveReqs,
        });

        setAllLocations(migratedLocs || []);
        setStandardTasks(tasks || []);
        setAllNotes((prev) => mergeNotesPreservingReads(nts || [], prev));
        setReturnWarrantyItems(returns || []);
        setAllServices((prev) => mergeServicesPreservingMedia(srvs || [], prev));
        if (wpLoc) {
          const finalWp = { ...wpLoc, radiusMeters: (!wpLoc.radiusMeters || wpLoc.radiusMeters === 10 || wpLoc.radiusMeters === 30) ? 20 : wpLoc.radiusMeters };
          setWorkplaceLocation(finalWp);
        } else {
          setWorkplaceLocation(null);
        }
        const upgradedBranches = (branchList || []).map((b) =>
          !b.radiusMeters || b.radiusMeters === 10 || b.radiusMeters === 30 ? { ...b, radiusMeters: 20 } : b
        );
        setBranches(upgradedBranches);
        setAttendanceRecords(attRecs || []);
        setAdminReminders(reminders || []);
        setLeaveRequests(leaveReqs || []);
        setSecurityLogs(secLogs || []);
        setCariler((cariData && cariData.cariler) || []);
        setCariItems((cariData && cariData.cariItems) || []);
        setCarilerUpdatedAt(cariData?.updatedAt);
        setCarilerTotal(cariData?.total || 0);
        setTimedFollowUps(followUps || []);
        setPersonalNotes(myPersonalNotes || []);
        setAppointments(appts || []);
        setShifts((shiftData && shiftData.definitions) || []);
        setShiftAssignments((shiftData && shiftData.assignments) || []);
        setJobApplications(jobApps || []);
        setSalaryRecords(salaries || []);
        setDepartmentSalaries(deptSalaries || []);
        setDataCompanyCode(compCode);
        isInitialSyncCompleteRef.current = true;
        FastActionAgent.start(compCode);
      } catch (err) {
        console.error('Veriler yüklenirken hata oluştu:', err);
      } finally {
        if (isMounted) {
          isInitialSyncCompleteRef.current = true;
          setIsLoading(false);
        }
      }
    };
    initData();

    // Realtime listeners for locations, notes, standard_tasks, return_warranty & services
    const channel = supabase
      .channel(`schema-db-changes-${compCode}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'locations' },
        async () => {
          if (!isMounted) return;
          if (isPolatlar) {
            const locs = await StorageService.getLocations();
            if (isMounted) setAllLocations(locs);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notes' },
        async () => {
          if (!isMounted) return;
          if (isPolatlar) {
            const nts = await StorageService.getNotes();
            if (isMounted) setAllNotes((prev) => mergeNotesPreservingReads(nts, prev));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'standard_tasks' },
        async (payload: any) => {
          if (!isMounted) return;
          const changedSlotId = payload?.new?.id ?? payload?.old?.id;
          if (typeof changedSlotId !== 'number') return;

          try {
            // Targeted update: Only refresh if the changed slot strictly matches our company's slot!
            if (changedSlotId === StorageService.getSlotId(6)) {
              const attRecs = await StorageService.getAttendanceRecords();
              if (isMounted) setAttendanceRecords(attRecs);
              return;
            }
            if (changedSlotId === StorageService.getSlotId(4)) {
              const nts = await StorageService.getNotes();
              if (isMounted) setAllNotes((prev) => mergeNotesPreservingReads(nts, prev));
              return;
            }
            if (changedSlotId === StorageService.getSlotId(3)) {
              const srvs = await StorageService.getServices();
              if (isMounted) setAllServices((prev) => mergeServicesPreservingMedia(srvs, prev));
              return;
            }
            if (changedSlotId === StorageService.getSlotId(11)) {
              const locs = await StorageService.getLocations();
              if (isMounted) setAllLocations(locs);
              return;
            }
            if (changedSlotId === StorageService.getSlotId(2)) {
              const returns = await StorageService.getReturnWarrantyItems();
              if (isMounted) setReturnWarrantyItems(returns);
              return;
            }
            if (changedSlotId === StorageService.getSlotId(5)) {
              const wpLoc = await StorageService.getWorkplaceLocation();
              if (isMounted) {
                if (wpLoc) {
                  const finalWp = {
                    ...wpLoc,
                    radiusMeters: !wpLoc.radiusMeters || wpLoc.radiusMeters === 10 || wpLoc.radiusMeters === 30 ? 20 : wpLoc.radiusMeters,
                  };
                  setWorkplaceLocation(finalWp);
                } else {
                  setWorkplaceLocation(null);
                }
              }
              return;
            }
            if (changedSlotId === StorageService.getSlotId(14)) {
              const branchList = await StorageService.getBranches();
              if (isMounted) {
                const upgradedBranches = (branchList || []).map((b) =>
                  !b.radiusMeters || b.radiusMeters === 10 || b.radiusMeters === 30 ? { ...b, radiusMeters: 20 } : b
                );
                setBranches(upgradedBranches);
              }
              return;
            }
            if (changedSlotId === StorageService.getSlotId(7)) {
              const reminders = await StorageService.getAdminReminders();
              if (isMounted) setAdminReminders(reminders);
              return;
            }
            if (changedSlotId === StorageService.getSlotId(10)) {
              const leaveReqs = await StorageService.getLeaveRequests();
              if (isMounted) setLeaveRequests(leaveReqs);
              return;
            }
            if (changedSlotId === StorageService.getSlotId(12)) {
              const secLogs = await StorageService.getSecurityLogs();
              if (isMounted) setSecurityLogs(secLogs);
              return;
            }
            if (changedSlotId === StorageService.getSlotId(16)) {
              const followUps = await StorageService.getTimedFollowUps();
              if (isMounted) setTimedFollowUps(followUps || []);
              return;
            }
            if (changedSlotId === StorageService.getSlotId(15)) {
              const cariData = await StorageService.getCarilerData();
              if (isMounted) {
                setCariler(cariData.cariler);
                setCariItems(cariData.cariItems || []);
                setCarilerUpdatedAt(cariData.updatedAt);
                setCarilerTotal(cariData.total);
              }
              return;
            }
            if (changedSlotId === StorageService.getSlotId(19)) {
              const apps = await StorageService.getJobApplications();
              if (isMounted) setJobApplications(apps || []);
              return;
            }
            if (changedSlotId === StorageService.getSlotId(20)) {
              const records = await StorageService.getSalaryRecords();
              if (isMounted) setSalaryRecords(records || []);
              return;
            }
            if (changedSlotId === StorageService.getSlotId(21)) {
              const accData = await StorageService.getAccountingData();
              if (isMounted && accData) setAccountingData(accData);
              return;
            }
            if (changedSlotId === StorageService.getSlotId(18)) {
              const shiftData = await StorageService.getShiftData();
              if (isMounted && shiftData) {
                setShifts(shiftData.definitions || []);
                setShiftAssignments(shiftData.assignments || []);
              }
              return;
            }
            if (changedSlotId === StorageService.getSlotId(22)) {
              const deptSalaries = await StorageService.getDepartmentSalaries();
              if (isMounted) setDepartmentSalaries(deptSalaries || []);
              return;
            }
            if (changedSlotId === StorageService.getSlotId(24)) {
              const freshAppts = await StorageService.getAppointments();
              if (isMounted) setAppointments(freshAppts || []);
              return;
            }
            if (changedSlotId === StorageService.getSlotId(1)) {
              const tasks = await StorageService.getStandardTasks();
              if (isMounted) setStandardTasks(tasks);
              return;
            }
            if (changedSlotId === 100) {
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('saha:company-directory-updated'));
              }
              return;
            }
          } catch (e) {
            console.warn('Realtime update error:', e);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'return_warranty' },
        async () => {
          if (!isMounted) return;
          if (isPolatlar) {
            const returns = await StorageService.getReturnWarrantyItems();
            if (isMounted) setReturnWarrantyItems(returns);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'services' },
        async () => {
          if (!isMounted) return;
          if (isPolatlar) {
            const srvs = await StorageService.getServices();
            if (isMounted) setAllServices((prev) => mergeServicesPreservingMedia(srvs, prev));
          }
        }
      )
      .subscribe();

    // Çevrimdışı Eşitleme Zırhı: İnternet geldiğinde, ekran açıldığında veya periyodik olarak bekleyen mesaileri eşitle
    const triggerOfflineSync = async () => {
      if (!isMounted || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
      try {
        const res = await StorageService.syncOfflineAttendance(compCode);
        if (res.synced && isMounted) {
          const latest = await StorageService.getAttendanceRecords();
          if (isMounted) setAttendanceRecords(latest);
        }
      } catch (err) {
        // ignore
      }
    };

    const refreshCloudAttendance = async () => {
      try {
        if (!isMounted) return;
        const latest = await StorageService.getAttendanceRecords();
        if (isMounted && latest) {
          const shielded = ApprovalShield.applyToAttendance(latest);
          setAttendanceRecords(shielded);
        }
      } catch {}
    };

    const refreshCloudNotes = async () => {
      try {
        if (!isMounted) return;
        const latestNotes = await StorageService.getNotes();
        if (isMounted && latestNotes) {
          setAllNotes((prev) => mergeNotesPreservingReads(latestNotes, prev));
        }
      } catch {}
    };

    const refreshCloudShifts = async () => {
      try {
        if (!isMounted) return;
        const shiftData = await StorageService.getShiftData();
        if (isMounted && shiftData) {
          setShifts(shiftData.definitions || []);
          setShiftAssignments(shiftData.assignments || []);
        }
      } catch {}
    };

    const handleOnline = () => {
      console.log('[Çevrimdışı Eşitleme] İnternet bağlantısı sağlandı, mesai ve iş emri kayıtları eşitleniyor...');
      triggerOfflineSync();
      refreshCloudAttendance();
      refreshCloudNotes();
      refreshCloudShifts();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerOfflineSync();
        refreshCloudAttendance();
        refreshCloudNotes();
        refreshCloudShifts();
      }
    };

    const handleWindowFocus = () => {
      triggerOfflineSync();
      refreshCloudAttendance();
      refreshCloudShifts();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
      window.addEventListener('focus', handleWindowFocus);
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    // Her 20 saniyede bir hafif kontrol ve bulut eşitleme (Heartbeat sync)
    const syncInterval = setInterval(() => {
      triggerOfflineSync();
      refreshCloudAttendance();
      refreshCloudShifts();
    }, 20000);

    // Yerel Sunucu (Local Mode) Canlı Kalp Atışı (Live Heartbeat Sync - her 5 saniyede bir anlık bildirim ve durum eşitleme)
    const localSyncTimer = setInterval(async () => {
      if (!isMounted || !ServerConfigService.isLocalMode()) return;
      try {
        const [freshNotes, freshLocs, freshServices, freshReturns, freshAtt, freshShifts, freshLeaves] = await Promise.all([
          StorageService.getNotes(),
          StorageService.getLocations(),
          StorageService.getServices(),
          StorageService.getReturnWarrantyItems(),
          StorageService.getAttendanceRecords(),
          StorageService.getShiftData(),
          StorageService.getLeaveRequests(),
        ]);
        if (isMounted) {
          if (freshNotes && freshNotes.length > 0) setAllNotes((prev) => mergeNotesPreservingReads(freshNotes, prev));
          if (freshLocs && freshLocs.length > 0) setAllLocations(freshLocs);
          if (freshServices && freshServices.length > 0) setAllServices((prev) => mergeServicesPreservingMedia(freshServices, prev));
          if (freshReturns && freshReturns.length > 0) setReturnWarrantyItems(freshReturns);
          if (freshAtt && freshAtt.length > 0) setAttendanceRecords(freshAtt);
          if (freshLeaves && freshLeaves.length > 0) setLeaveRequests(freshLeaves);
          if (freshShifts) {
            setShifts(freshShifts.definitions || []);
            setShiftAssignments(freshShifts.assignments || []);
          }
        }
      } catch (err) {
        // silent heartbeat
      }
    }, 5000);

    return () => {
      isMounted = false;
      FastActionAgent.stop();
      supabase.removeChannel(channel);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('focus', handleWindowFocus);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      clearInterval(syncInterval);
      clearInterval(localSyncTimer);
    };
  }, [user?.id, activeCompCode, activeCompId]);

  // Filter locations based on role:
  // Admin -> Sees ALL locations from all staff members
  // Staff (Saha Yetkilisi) -> ONLY sees locations created by himself
  const visibleLocations = useMemo(() => {
    if (!user) return [];
    if (isUserAdmin(user)) {
      return allLocations;
    }
    // Staff role: strictly only own creations
    return allLocations.filter((loc) => loc.createdBy === user.id);
  }, [allLocations, user]);

  // Filter notes based on role and target sharing:
  // Admin -> Sees ALL notes
  // Staff -> Strictly sees notes created by themselves, OR notes targeted directly to them (single/multi), OR public announcements ('all')
  const visibleNotes = useMemo(() => {
    if (!user) return [];
    if (isUserAdmin(user)) {
      return allNotes;
    }
    return allNotes.filter((n) => {
      // 1. Creator always sees own notes
      if (n.createdBy === user.id) return true;
      // 2. Public notes for all
      if (n.targetMode === 'all' || n.targetUserId === 'all') return true;
      // 3. Multi-user targeted notes
      if (n.targetMode === 'custom' && Array.isArray(n.targetUserIds) && n.targetUserIds.includes(user.id)) {
        return true;
      }
      // 4. Legacy single user target
      if (n.targetUserId === user.id) return true;
      return false;
    });
  }, [allNotes, user]);

  // Filter services based on role:
  // Admin -> Sees ALL services from all staff members
  // Staff (Saha Yetkilisi) -> ONLY sees services created by himself
  const visibleServices = useMemo(() => {
    if (!user) return [];
    if (isUserAdmin(user)) {
      return allServices;
    }
    // Staff role: strictly only own creations
    return allServices.filter(
      (srv) => srv.createdBy === user.id || (srv.createdByName && srv.createdByName === user.name)
    );
  }, [allServices, user]);

  // Helper to show a toast at most once per unique event key while inside the app
  const showUniqueToast = useCallback(
    (alertKey: string, toast: { title: string; body: string; tab?: TabType; filter?: string }) => {
      const toastLockKey = `toast:::${alertKey}`;
      if (firedInAppAlertsRef.current.has(toastLockKey)) return;
      firedInAppAlertsRef.current.add(toastLockKey);
      setActiveToast(toast);
    },
    []
  );

  // Global custom event listener for direct in-app toast triggers
  useEffect(() => {
    const handleShowToast = (e: Event) => {
      const detail = (e as CustomEvent<{ title: string; body: string; tab?: TabType; filter?: string }>).detail;
      if (detail?.title) {
        setActiveToast(detail);
      }
    };
    window.addEventListener('saha:show-toast', handleShowToast);
    return () => window.removeEventListener('saha:show-toast', handleShowToast);
  }, []);

  // Check incoming direct notes & timed reminders per user device
  useEffect(() => {
    const compCode = (user?.companyCode || 'POLATLAR').trim().toUpperCase();
    if (!user || !isInitialSyncCompleteRef.current || dataCompanyCode.toUpperCase() !== compCode || allNotes.length === 0) return;

    const notesStorageKey = SEEN_NOTES_KEY(user.id, compCode);
    const remindersStorageKey = SEEN_REMINDERS_KEY(user.id, compCode);
    const seenNotes = getStoredSet(notesStorageKey);
    const seenReminders = getStoredSet(remindersStorageKey);
    const now = Date.now();
    const minLiveTime = sessionStartTimeRef.current - 60000;
    let seenNotesChanged = false;
    let seenRemindersChanged = false;
    const newTargetedNotes: typeof allNotes = [];

    allNotes.forEach((n) => {
      // 1. Check if note is targeted to this user
      const isTargetedToMe =
        n.createdBy !== user.id &&
        (n.targetMode === 'all' ||
          n.targetUserId === 'all' ||
          (n.targetMode === 'custom' && Array.isArray(n.targetUserIds) && n.targetUserIds.includes(user.id)) ||
          n.targetUserId === user.id);

      // 2. Instant Arrival Notification for targeted note
      if (isTargetedToMe) {
        const alertKey = `note_new_${n.id}`;
        if (!seenNotes.has(n.id) && !firedInAppAlertsRef.current.has(alertKey)) {
          seenNotes.add(n.id);
          firedInAppAlertsRef.current.add(alertKey);
          seenNotesChanged = true;
          if (!n.createdAt || n.createdAt >= minLiveTime) {
            newTargetedNotes.push(n);
          }
        }
      } else if (n.createdBy === user.id) {
        if (!seenNotes.has(n.id)) {
          seenNotes.add(n.id);
          seenNotesChanged = true;
        }
      }

      // 3. Timed Reminders Check (Only trigger for the intended recipient/creator)
      if (n.reminderActive && n.reminderDate) {
        const isReminderForMe =
          (n.targetMode === 'self' && n.createdBy === user.id) ||
          isTargetedToMe ||
          (n.createdBy === user.id && (!n.targetMode || n.targetMode === 'self'));

        if (isReminderForMe) {
          const reminderTime = new Date(n.reminderDate).getTime();
          const remAlertKey = `note_rem_${n.id}_${reminderTime}`;
          if (reminderTime <= now && !seenReminders.has(n.id) && !firedInAppAlertsRef.current.has(remAlertKey)) {
            seenReminders.add(n.id);
            firedInAppAlertsRef.current.add(remAlertKey);
            seenRemindersChanged = true;

            if (reminderTime >= minLiveTime) {
              const title = '⏰ İş Emri Hatırlatıcısı';
              NotificationService.sendNotification(title, n.content, '/?tab=notes&filter=reminders', {
                tag: `note_rem_${n.id}`,
                skipIfVisible: true,
              });
              showUniqueToast(remAlertKey, { title, body: n.content, tab: 'notes', filter: 'reminders' });
            }
          }
        }
      }
    });

    if (newTargetedNotes.length === 1) {
      const n = newTargetedNotes[0];
      const sender = n.createdByName || 'Yönetici';
      const title = `📋 ${sender} Size Yeni Bir İş Emri İletti!`;
      NotificationService.sendNotification(title, n.content, '/?tab=notes&filter=pending', {
        tag: `note_new_${n.id}`,
        skipIfVisible: true,
      });
      showUniqueToast(`note_new_${n.id}`, { title, body: n.content, tab: 'notes', filter: 'pending' });
    } else if (newTargetedNotes.length > 1) {
      const batchKey = `note_batch_new_${newTargetedNotes.map((x) => x.id).sort().join('_')}`;
      const title = `📋 Size ${newTargetedNotes.length} Yeni İş Emri İletildi!`;
      const body = `${newTargetedNotes.length} adet yeni iş emri atandı.`;
      NotificationService.sendNotification(title, body, '/?tab=notes&filter=pending', {
        tag: batchKey,
        skipIfVisible: true,
      });
      showUniqueToast(batchKey, { title, body, tab: 'notes', filter: 'pending' });
    }

    if (seenNotesChanged) {
      saveStoredSet(notesStorageKey, seenNotes);
    }
    if (seenRemindersChanged) {
      saveStoredSet(remindersStorageKey, seenReminders);
    }
  }, [allNotes, user, dataCompanyCode, showUniqueToast]);

  // Check return & warranty reminders for all users (1-week auto or custom reminder)
  useEffect(() => {
    const compCode = (user?.companyCode || 'POLATLAR').trim().toUpperCase();
    if (!user || !isInitialSyncCompleteRef.current || dataCompanyCode.toUpperCase() !== compCode || returnWarrantyItems.length === 0) return;

    const storageKey = SEEN_WARRANTY_REMINDERS_KEY(user.id, compCode);
    const seenWarrantyReminders = getStoredSet(storageKey);
    let seenWarrantyChanged = false;
    const now = Date.now();
    const minLiveTime = sessionStartTimeRef.current - 60000;
    const newWarrantyAlerts: typeof returnWarrantyItems = [];

    returnWarrantyItems.forEach((item) => {
      if (
        item.reminderActive &&
        item.reminderDate &&
        item.status !== 'completed'
      ) {
        const reminderTime = new Date(item.reminderDate).getTime();
        const alertKey = `war_rem_${item.id}`;
        if (reminderTime <= now && !seenWarrantyReminders.has(item.id) && !firedInAppAlertsRef.current.has(alertKey)) {
          seenWarrantyReminders.add(item.id);
          firedInAppAlertsRef.current.add(alertKey);
          seenWarrantyChanged = true;
          if (reminderTime >= minLiveTime) {
            newWarrantyAlerts.push(item);
          }
        }
      }
    });

    if (newWarrantyAlerts.length === 1) {
      const item = newWarrantyAlerts[0];
      const typeLabel = item.type === 'warranty' ? 'Garanti' : 'İade';
      const targetName = item.cariName ? `${item.cariName} (${item.companyName})` : item.companyName;
      const title = `🛡️ ${typeLabel} Durum Takibi: ${targetName}`;
      const body = `${targetName} için gönderilen ${typeLabel.toLowerCase()} ürününün durum sorgulama tarihi geldi. Lütfen son durumunu sorgulayın.`;
      NotificationService.sendNotification(title, body, '/?tab=returns', {
        tag: `war_rem_${item.id}`,
        skipIfVisible: true,
      });
      showUniqueToast(`war_rem_${item.id}`, { title, body, tab: 'returns' });
    } else if (newWarrantyAlerts.length > 1) {
      const batchKey = `war_rem_batch_${newWarrantyAlerts.map((x) => x.id).sort().join('_')}`;
      const title = `🛡️ ${newWarrantyAlerts.length} Garanti/İade Takip Hatırlatması`;
      const body = `${newWarrantyAlerts.length} adet ürünün durum kontrol tarihi geldi.`;
      NotificationService.sendNotification(title, body, '/?tab=returns', {
        tag: batchKey,
        skipIfVisible: true,
      });
      showUniqueToast(batchKey, { title, body, tab: 'returns' });
    }

    if (seenWarrantyChanged) {
      saveStoredSet(storageKey, seenWarrantyReminders);
    }
  }, [returnWarrantyItems, user, dataCompanyCode, showUniqueToast]);

  // Check incoming return & warranty completed ("Ürün Döndü") alerts for Admin
  useEffect(() => {
    const compCode = (user?.companyCode || 'POLATLAR').trim().toUpperCase();
    if (!user || !isInitialSyncCompleteRef.current || dataCompanyCode.toUpperCase() !== compCode || returnWarrantyItems.length === 0) return;

    if (isUserAdmin(user)) {
      const storageKey = SEEN_COMPLETED_RETURNS_KEY(user.id, compCode);
      const seenCompletedReturns = getStoredSet(storageKey);
      let seenChanged = false;
      const minLiveTime = sessionStartTimeRef.current - 60000;
      const newCompletedReturns: typeof returnWarrantyItems = [];

      returnWarrantyItems.forEach((item) => {
        if (item.status === 'completed' && item.completedAt) {
          const key = `${item.id}_${item.completedAt}`;
          const alertKey = `ret_comp_${key}`;
          if (!seenCompletedReturns.has(key) && !firedInAppAlertsRef.current.has(alertKey)) {
            seenCompletedReturns.add(key);
            firedInAppAlertsRef.current.add(alertKey);
            seenChanged = true;

            if (item.completedBy !== user.id && item.completedAt >= minLiveTime) {
              newCompletedReturns.push(item);
            }
          }
        }
      });

      if (newCompletedReturns.length === 1) {
        const item = newCompletedReturns[0];
        const staff = item.completedByName || 'Yetkili';
        const typeLabel = item.type === 'warranty' ? 'Garanti' : 'İade';
        const cariText = item.cariName ? `[${item.cariName}] ` : '';
        const serialText = item.serialNumber ? ` (Seri No: ${item.serialNumber})` : '';
        const title = `📦 ${typeLabel} Ürünü Geri Döndü!`;
        const body = `${staff}, ${cariText}${item.companyName} firmasına ait ${typeLabel.toLowerCase()} ürününü "Geri Döndü" olarak işaretledi.${serialText}`;
        NotificationService.sendNotification(title, body, '/?tab=returns', {
          tag: `ret_comp_${item.id}`,
          skipIfVisible: true,
        });
        showUniqueToast(`ret_comp_${item.id}_${item.completedAt}`, { title, body, tab: 'returns' });
      } else if (newCompletedReturns.length > 1) {
        const batchKey = `ret_comp_batch_${newCompletedReturns.map((x) => x.id).sort().join('_')}`;
        const title = `📦 ${newCompletedReturns.length} Ürün Geri Döndü!`;
        const body = `${newCompletedReturns.length} adet garanti/iade ürünü "Geri Döndü" olarak işaretlendi.`;
        NotificationService.sendNotification(title, body, '/?tab=returns', {
          tag: batchKey,
          skipIfVisible: true,
        });
        showUniqueToast(batchKey, { title, body, tab: 'returns' });
      }

      if (seenChanged) {
        saveStoredSet(storageKey, seenCompletedReturns);
      }
    }
  }, [returnWarrantyItems, user, dataCompanyCode, showUniqueToast]);

  // Check incoming admin reminders / talimatlar for all personnel
  useEffect(() => {
    const compCode = (user?.companyCode || 'POLATLAR').trim().toUpperCase();
    if (!user || !isInitialSyncCompleteRef.current || dataCompanyCode.toUpperCase() !== compCode || adminReminders.length === 0) return;

    const storageKey = SEEN_ADMIN_REMINDERS_KEY(user.id, compCode);
    const seenReminders = getStoredSet(storageKey);
    let seenChanged = false;
    const minLiveTime = sessionStartTimeRef.current - 60000;
    const newRemindersList: typeof adminReminders = [];

    adminReminders.forEach((r) => {
      if (r.createdBy && r.createdBy !== user.id) {
        const alertKey = `adm_rem_${r.id}`;
        if (!seenReminders.has(r.id) && !firedInAppAlertsRef.current.has(alertKey)) {
          seenReminders.add(r.id);
          firedInAppAlertsRef.current.add(alertKey);
          seenChanged = true;
          if (!r.createdAt || r.createdAt >= minLiveTime) {
            newRemindersList.push(r);
          }
        }
      } else if (r.createdBy === user.id) {
        if (!seenReminders.has(r.id)) {
          seenReminders.add(r.id);
          seenChanged = true;
        }
      }
    });

    if (newRemindersList.length === 1) {
      const r = newRemindersList[0];
      const author = r.createdByName || 'Yönetici';
      const title = `📢 Yeni Yönetici Talimatı: ${r.title}`;
      const body = `${author}: "${r.content.slice(0, 90)}"`;
      NotificationService.sendNotification(title, body, '/?tab=reminders', {
        tag: `adm_rem_${r.id}`,
        skipIfVisible: true,
      });
      showUniqueToast(`adm_rem_${r.id}`, { title, body, tab: 'reminders' });
    } else if (newRemindersList.length > 1) {
      const batchKey = `adm_rem_batch_${newRemindersList.map((x) => x.id).sort().join('_')}`;
      const title = `📢 ${newRemindersList.length} Yeni Yönetici Talimatı`;
      const body = `${newRemindersList.length} adet yeni yönetici talimatı paylaşıldı.`;
      NotificationService.sendNotification(title, body, '/?tab=reminders', {
        tag: batchKey,
        skipIfVisible: true,
      });
      showUniqueToast(batchKey, { title, body, tab: 'reminders' });
    }

    if (seenChanged) {
      saveStoredSet(storageKey, seenReminders);
    }
  }, [adminReminders, user, dataCompanyCode, showUniqueToast]);

  // Check read receipts for reminders created by the current user
  useEffect(() => {
    const compCode = (user?.companyCode || 'POLATLAR').trim().toUpperCase();
    if (!user || !isInitialSyncCompleteRef.current || dataCompanyCode.toUpperCase() !== compCode || adminReminders.length === 0) return;

    const storageKey = SEEN_REMINDER_READS_KEY(user.id, compCode);
    const seenReads = getStoredSet(storageKey);
    let seenChanged = false;

    adminReminders.forEach((r) => {
      if (r.createdBy === user.id && r.readBy && Array.isArray(r.readBy)) {
        r.readBy.forEach((readerId) => {
          if (readerId !== user.id) {
            const readKey = `${r.id}_${readerId}`;
            const alertKey = `rem_read_${readKey}`;
            if (!seenReads.has(readKey) && !firedInAppAlertsRef.current.has(alertKey)) {
              seenReads.add(readKey);
              firedInAppAlertsRef.current.add(alertKey);
              seenChanged = true;

              const readerUser = users.find((u) => u.id === readerId);
              const readerName = readerUser?.name || readerUser?.username || 'Personel';
              const title = `👁️ Talimat Okundu: ${r.title}`;
              const body = `${readerName}, "${r.title}" talimatınızı okudu ve onayladı.`;
              NotificationService.sendNotification(title, body, '/?tab=reminders', {
                tag: alertKey,
                skipIfVisible: true,
              });
              showUniqueToast(alertKey, { title, body, tab: 'reminders' });
            }
          }
        });
      }
    });

    if (seenChanged) {
      saveStoredSet(storageKey, seenReads);
    }
  }, [adminReminders, user, users, dataCompanyCode, showUniqueToast]);

  // Check incoming locations from staff members (Admin notification)
  useEffect(() => {
    const compCode = (user?.companyCode || 'POLATLAR').trim().toUpperCase();
    if (!user || !isInitialSyncCompleteRef.current || !isUserAdmin(user) || dataCompanyCode.toUpperCase() !== compCode || allLocations.length === 0) return;

    const storageKey = SEEN_LOCATIONS_KEY(user.id, compCode);
    const seenLocs = getStoredSet(storageKey);
    let seenChanged = false;
    const minLiveTime = sessionStartTimeRef.current - 60000;
    const newLocsList: typeof allLocations = [];

    allLocations.forEach((loc) => {
      if (loc.createdBy && loc.createdBy !== user.id) {
        const alertKey = `loc_new_${loc.id}`;
        if (!seenLocs.has(loc.id) && !firedInAppAlertsRef.current.has(alertKey)) {
          seenLocs.add(loc.id);
          firedInAppAlertsRef.current.add(alertKey);
          seenChanged = true;
          if (!loc.createdAt || loc.createdAt >= minLiveTime) {
            newLocsList.push(loc);
          }
        }
      } else if (loc.createdBy === user.id) {
        if (!seenLocs.has(loc.id)) {
          seenLocs.add(loc.id);
          seenChanged = true;
        }
      }
    });

    if (newLocsList.length === 1) {
      const loc = newLocsList[0];
      const staffName = loc.createdByName || 'Saha Personeli';
      const title = '📍 Yeni Kurulum Eklendi!';
      const body = `${staffName}, "${loc.name}" için yeni bir kurulum kaydı oluşturdu.`;
      NotificationService.sendNotification(title, body, '/?tab=installations', {
        tag: `loc_new_${loc.id}`,
        skipIfVisible: true,
      });
      showUniqueToast(`loc_new_${loc.id}`, { title, body, tab: 'installations' });
    } else if (newLocsList.length > 1) {
      const batchKey = `loc_batch_new_${newLocsList.map((x) => x.id).sort().join('_')}`;
      const title = `📍 ${newLocsList.length} Yeni Kurulum Eklendi!`;
      const body = `${newLocsList.length} adet yeni kurulum kaydı eklendi.`;
      NotificationService.sendNotification(title, body, '/?tab=installations', {
        tag: batchKey,
        skipIfVisible: true,
      });
      showUniqueToast(batchKey, { title, body, tab: 'installations' });
    }

    if (seenChanged) {
      saveStoredSet(storageKey, seenLocs);
    }
  }, [allLocations, user, dataCompanyCode, showUniqueToast]);

  // Check completed locations from staff members (Admin notification)
  useEffect(() => {
    const compCode = (user?.companyCode || 'POLATLAR').trim().toUpperCase();
    if (!user || !isInitialSyncCompleteRef.current || !isUserAdmin(user) || dataCompanyCode.toUpperCase() !== compCode || allLocations.length === 0) return;

    const storageKey = SEEN_COMPLETED_LOCATIONS_KEY(user.id, compCode);
    const seenDone = getStoredSet(storageKey);
    let seenChanged = false;
    const newDoneList: typeof allLocations = [];

    allLocations.forEach((loc) => {
      const isComplete =
        loc.tasks.length > 0 &&
        loc.tasks.every((t) => t.status === 'completed' || t.status === 'not_present');

      if (isComplete) {
        const alertKey = `loc_alltasks_${loc.id}`;
        if (!seenDone.has(loc.id) && !firedInAppAlertsRef.current.has(alertKey)) {
          seenDone.add(loc.id);
          firedInAppAlertsRef.current.add(alertKey);
          seenChanged = true;
          if (loc.createdBy !== user.id) {
            newDoneList.push(loc);
          }
        }
      }
    });

    if (newDoneList.length === 1) {
      const loc = newDoneList[0];
      const staffName = loc.createdByName || 'Saha Personeli';
      const title = '✅ Kurulum Tamamlandı!';
      const body = `${staffName}, "${loc.name}" kurulumundaki tüm görevleri tamamladı.`;
      NotificationService.sendNotification(title, body, '/?tab=installations', {
        tag: `loc_alltasks_${loc.id}`,
        skipIfVisible: true,
      });
      showUniqueToast(`loc_alltasks_${loc.id}`, { title, body, tab: 'installations' });
    } else if (newDoneList.length > 1) {
      const batchKey = `loc_batch_alltasks_${newDoneList.map((x) => x.id).sort().join('_')}`;
      const title = `✅ ${newDoneList.length} Kurulum Tamamlandı!`;
      const body = `${newDoneList.length} adet kurulumdaki tüm görevler tamamlandı.`;
      NotificationService.sendNotification(title, body, '/?tab=installations', {
        tag: batchKey,
        skipIfVisible: true,
      });
      showUniqueToast(batchKey, { title, body, tab: 'installations' });
    }

    if (seenChanged) {
      saveStoredSet(storageKey, seenDone);
    }
  }, [allLocations, user, dataCompanyCode, showUniqueToast]);

  // Check incoming services from staff members (Admin notification)
  useEffect(() => {
    const compCode = (user?.companyCode || 'POLATLAR').trim().toUpperCase();
    if (!user || !isInitialSyncCompleteRef.current || !isUserAdmin(user) || dataCompanyCode.toUpperCase() !== compCode || allServices.length === 0) return;

    const storageKey = SEEN_SERVICES_KEY(user.id, compCode);
    const seenServices = getStoredSet(storageKey);
    let seenChanged = false;
    const minLiveTime = sessionStartTimeRef.current - 60000;
    const newServicesList: typeof allServices = [];

    allServices.forEach((srv) => {
      if (srv.createdBy && srv.createdBy !== user.id) {
        const alertKey = `srv_new_${srv.id}`;
        if (!seenServices.has(srv.id) && !firedInAppAlertsRef.current.has(alertKey)) {
          seenServices.add(srv.id);
          firedInAppAlertsRef.current.add(alertKey);
          seenChanged = true;
          if (!srv.createdAt || srv.createdAt >= minLiveTime) {
            newServicesList.push(srv);
          }
        }
      } else if (srv.createdBy === user.id) {
        if (!seenServices.has(srv.id)) {
          seenServices.add(srv.id);
          seenChanged = true;
        }
      }
    });

    if (newServicesList.length === 1) {
      const srv = newServicesList[0];
      const staffName = srv.createdByName || 'Saha Personeli';
      const title = '🔧 Yeni Servis Kaydı!';
      const body = `${staffName}, "${srv.companyName}" için servis kaydı ekledi.`;
      NotificationService.sendNotification(title, body, '/?tab=services', {
        tag: `srv_new_${srv.id}`,
        skipIfVisible: true,
      });
      showUniqueToast(`srv_new_${srv.id}`, { title, body, tab: 'services' });
    } else if (newServicesList.length > 1) {
      const batchKey = `srv_batch_new_${newServicesList.map((x) => x.id).sort().join('_')}`;
      const title = `🔧 ${newServicesList.length} Yeni Servis Kaydı!`;
      const body = `${newServicesList.length} adet yeni servis kaydı oluşturuldu.`;
      NotificationService.sendNotification(title, body, '/?tab=services', {
        tag: batchKey,
        skipIfVisible: true,
      });
      showUniqueToast(batchKey, { title, body, tab: 'services' });
    }

    if (seenChanged) {
      saveStoredSet(storageKey, seenServices);
    }
  }, [allServices, user, dataCompanyCode, showUniqueToast]);

  // Check incoming note completions (for Admin) & approval/rejection results (for Staff)
  useEffect(() => {
    const compCode = (user?.companyCode || 'POLATLAR').trim().toUpperCase();
    if (!user || !isInitialSyncCompleteRef.current || dataCompanyCode.toUpperCase() !== compCode || allNotes.length === 0) return;

    const minLiveTime = sessionStartTimeRef.current - 60000;

    // 1. For Admin: Alert when a staff member completes a work order (pending_approval)
    if (isUserAdmin(user)) {
      const completedStorageKey = SEEN_COMPLETED_NOTES_KEY(user.id, compCode);
      const seenCompleted = getStoredSet(completedStorageKey);
      let seenChanged = false;
      const newPendingNotes: typeof allNotes = [];

      allNotes.forEach((n) => {
        if (n.status === 'pending_approval' && n.completedAt && n.completedBy !== user.id) {
          const key = `${n.id}_${n.completedAt}`;
          const alertKey = `note_comp_${key}`;
          if (!seenCompleted.has(key) && !firedInAppAlertsRef.current.has(alertKey)) {
            seenCompleted.add(key);
            firedInAppAlertsRef.current.add(alertKey);
            seenChanged = true;
            if (n.completedAt >= minLiveTime) {
              newPendingNotes.push(n);
            }
          }
        }
      });

      if (newPendingNotes.length === 1) {
        const n = newPendingNotes[0];
        const staff = n.completedByName || 'Saha Personeli';
        const title = '📋 İş Emri Onay Bekliyor!';
        const body = `${staff}, "${n.content.slice(0, 50)}" iş emrini tamamladı.${n.completionNote ? ` Not: ${n.completionNote}` : ''}`;
        NotificationService.sendNotification(title, body, '/?tab=notes&filter=pending', {
          tag: `note_comp_${n.id}`,
          skipIfVisible: true,
        });
        showUniqueToast(`note_comp_${n.id}_${n.completedAt}`, { title, body, tab: 'notes', filter: 'pending' });
      } else if (newPendingNotes.length > 1) {
        const batchKey = `notes_batch_comp_${newPendingNotes.map((x) => x.id).sort().join('_')}`;
        const title = `📋 ${newPendingNotes.length} Yeni İş Emri Onay Bekliyor!`;
        const body = `${newPendingNotes.length} adet tamamlanan iş emri onayınızı bekliyor.`;
        NotificationService.sendNotification(title, body, '/?tab=notes&filter=pending', {
          tag: batchKey,
          skipIfVisible: true,
        });
        showUniqueToast(batchKey, { title, body, tab: 'notes', filter: 'pending' });
      }

      if (seenChanged) {
        saveStoredSet(completedStorageKey, seenCompleted);
      }
    }

    // 2. For Staff: Alert when Admin approves or rejects the staff's work order
    if (!isUserAdmin(user)) {
      const approvalStorageKey = SEEN_APPROVAL_NOTES_KEY(user.id, compCode);
      const seenApproval = getStoredSet(approvalStorageKey);
      let seenChanged = false;
      const newApproved: typeof allNotes = [];
      const newRejected: typeof allNotes = [];

      allNotes.forEach((n) => {
        const isMyTask =
          n.completedBy === user.id ||
          (Array.isArray(n.targetUserIds) && n.targetUserIds.includes(user.id)) ||
          n.targetUserId === user.id;

        if (isMyTask) {
          // Check Approved
          if (n.status === 'approved' && n.approvedAt) {
            const key = `${n.id}_approved_${n.approvedAt}`;
            const alertKey = `note_app_${key}`;
            if (!seenApproval.has(key) && !firedInAppAlertsRef.current.has(alertKey)) {
              seenApproval.add(key);
              firedInAppAlertsRef.current.add(alertKey);
              seenChanged = true;
              if (n.approvedAt >= minLiveTime) {
                newApproved.push(n);
              }
            }
          }

          // Check Rejected
          if (n.status === 'rejected' && n.rejectedAt) {
            const key = `${n.id}_rejected_${n.rejectedAt}`;
            const alertKey = `note_rej_${key}`;
            if (!seenApproval.has(key) && !firedInAppAlertsRef.current.has(alertKey)) {
              seenApproval.add(key);
              firedInAppAlertsRef.current.add(alertKey);
              seenChanged = true;
              if (n.rejectedAt >= minLiveTime) {
                newRejected.push(n);
              }
            }
          }
        }
      });

      if (newApproved.length === 1) {
        const n = newApproved[0];
        const admin = n.approvedByName || 'Yönetici';
        const title = '✅ İş Emri Onaylandı!';
        const body = `${admin}, "${n.content.slice(0, 50)}" iş emrinizi başarıyla onayladı.`;
        NotificationService.sendNotification(title, body, '/?tab=notes&filter=approved', {
          tag: `note_app_${n.id}`,
          skipIfVisible: true,
        });
        showUniqueToast(`note_app_${n.id}_${n.approvedAt}`, { title, body, tab: 'notes', filter: 'approved' });
      } else if (newApproved.length > 1) {
        const batchKey = `notes_batch_app_${newApproved.map((x) => x.id).sort().join('_')}`;
        const title = `✅ ${newApproved.length} İş Emri Onaylandı!`;
        const body = `Yönetici ${newApproved.length} adet iş emrinizi onayladı.`;
        NotificationService.sendNotification(title, body, '/?tab=notes&filter=approved', {
          tag: batchKey,
          skipIfVisible: true,
        });
        showUniqueToast(batchKey, { title, body, tab: 'notes', filter: 'approved' });
      }

      if (newRejected.length === 1) {
        const n = newRejected[0];
        const admin = n.rejectedByName || 'Yönetici';
        const title = '❌ İş Emri Reddedildi!';
        const body = `${admin}, "${n.content.slice(0, 50)}" iş emrini reddetti. Gerekçe: ${n.rejectionReason || 'Eksikler var'}`;
        NotificationService.sendNotification(title, body, '/?tab=notes&filter=rejected', {
          tag: `note_rej_${n.id}`,
          skipIfVisible: true,
        });
        showUniqueToast(`note_rej_${n.id}_${n.rejectedAt}`, { title, body, tab: 'notes', filter: 'rejected' });
      } else if (newRejected.length > 1) {
        const batchKey = `notes_batch_rej_${newRejected.map((x) => x.id).sort().join('_')}`;
        const title = `❌ ${newRejected.length} İş Emri Reddedildi!`;
        const body = `Yönetici ${newRejected.length} adet iş emrinizi reddetti.`;
        NotificationService.sendNotification(title, body, '/?tab=notes&filter=rejected', {
          tag: batchKey,
          skipIfVisible: true,
        });
        showUniqueToast(batchKey, { title, body, tab: 'notes', filter: 'rejected' });
      }

      if (seenChanged) {
        saveStoredSet(approvalStorageKey, seenApproval);
      }
    }
  }, [allNotes, user, dataCompanyCode, showUniqueToast]);


  // Check incoming location completions (for Admin) & approval/rejection results (for Staff)
  useEffect(() => {
    const compCode = (user?.companyCode || 'POLATLAR').trim().toUpperCase();
    if (!user || !isInitialSyncCompleteRef.current || dataCompanyCode.toUpperCase() !== compCode || allLocations.length === 0) return;

    const minLiveTime = sessionStartTimeRef.current - 60000;

    // 1. For Admin: Alert when a staff member completes a location (pending_approval)
    if (isUserAdmin(user)) {
      const completedStorageKey = SEEN_APPROVAL_LOCATIONS_KEY(user.id, compCode);
      const seenCompleted = getStoredSet(completedStorageKey);
      let seenChanged = false;
      const newPendingLocations: typeof allLocations = [];

      allLocations.forEach((loc) => {
        if (loc.status === 'pending_approval' && loc.completedAt && loc.completedBy !== user.id) {
          const key = `${loc.id}_pending_${loc.completedAt}`;
          const alertKey = `loc_comp_${key}`;
          if (!seenCompleted.has(key) && !firedInAppAlertsRef.current.has(alertKey)) {
            seenCompleted.add(key);
            firedInAppAlertsRef.current.add(alertKey);
            seenChanged = true;
            if (loc.completedAt >= minLiveTime) {
              newPendingLocations.push(loc);
            }
          }
        }
      });

      if (newPendingLocations.length === 1) {
        const loc = newPendingLocations[0];
        const staff = loc.completedByName || 'Saha Personeli';
        const title = '📍 Kurulum Onay Bekliyor!';
        const body = `${staff}, "${loc.name}" kurulumunu tamamladı.${loc.completionNote ? ` Not: ${loc.completionNote}` : ''}`;
        NotificationService.sendNotification(title, body, '/?tab=installations&filter=pending_approval', {
          tag: `loc_comp_${loc.id}`,
          skipIfVisible: true,
        });
        showUniqueToast(`loc_comp_${loc.id}_${loc.completedAt}`, { title, body, tab: 'installations', filter: 'pending_approval' });
      } else if (newPendingLocations.length > 1) {
        const batchKey = `loc_batch_comp_${newPendingLocations.map((x) => x.id).sort().join('_')}`;
        const title = `📍 ${newPendingLocations.length} Kurulum Onay Bekliyor!`;
        const body = `${newPendingLocations.length} adet kurulum kaydı onayınızı bekliyor.`;
        NotificationService.sendNotification(title, body, '/?tab=installations&filter=pending_approval', {
          tag: batchKey,
          skipIfVisible: true,
        });
        showUniqueToast(batchKey, { title, body, tab: 'installations', filter: 'pending_approval' });
      }

      if (seenChanged) {
        saveStoredSet(completedStorageKey, seenCompleted);
      }
    }

    // 2. For Staff: Alert when Admin approves or rejects the staff's location
    if (!isUserAdmin(user)) {
      const approvalStorageKey = SEEN_APPROVAL_LOCATIONS_KEY(user.id, compCode);
      const seenApproval = getStoredSet(approvalStorageKey);
      let seenChanged = false;
      const UpperApprovedLocs: typeof allLocations = [];
      const UpperRejectedLocs: typeof allLocations = [];

      allLocations.forEach((loc) => {
        const isMyLoc = loc.completedBy === user.id || loc.createdBy === user.id;

        if (isMyLoc) {
          // Check Approved
          if (loc.status === 'approved' && loc.approvedAt) {
            const key = `${loc.id}_approved_${loc.approvedAt}`;
            const alertKey = `loc_app_${key}`;
            if (!seenApproval.has(key) && !firedInAppAlertsRef.current.has(alertKey)) {
              seenApproval.add(key);
              firedInAppAlertsRef.current.add(alertKey);
              seenChanged = true;
              if (loc.approvedAt >= minLiveTime) {
                UpperApprovedLocs.push(loc);
              }
            }
          }

          // Check Rejected
          if (loc.status === 'rejected' && loc.rejectedAt) {
            const key = `${loc.id}_rejected_${loc.rejectedAt}`;
            const alertKey = `loc_rej_${key}`;
            if (!seenApproval.has(key) && !firedInAppAlertsRef.current.has(alertKey)) {
              seenApproval.add(key);
              firedInAppAlertsRef.current.add(alertKey);
              seenChanged = true;
              if (loc.rejectedAt >= minLiveTime) {
                UpperRejectedLocs.push(loc);
              }
            }
          }
        }
      });

      if (UpperApprovedLocs.length === 1) {
        const loc = UpperApprovedLocs[0];
        const admin = loc.approvedByName || 'Yönetici';
        const title = '✅ Kurulum Onaylandı!';
        const body = `${admin}, "${loc.name}" kurulumunuzu başarıyla onayladı.`;
        NotificationService.sendNotification(title, body, '/?tab=installations&filter=approved', {
          tag: `loc_app_${loc.id}`,
          skipIfVisible: true,
        });
        showUniqueToast(`loc_app_${loc.id}_${loc.approvedAt}`, { title, body, tab: 'installations', filter: 'approved' });
      } else if (UpperApprovedLocs.length > 1) {
        const batchKey = `loc_batch_app_${UpperApprovedLocs.map((x) => x.id).sort().join('_')}`;
        const title = `✅ ${UpperApprovedLocs.length} Kurulum Onaylandı!`;
        const body = `Yönetici ${UpperApprovedLocs.length} adet kurulum kaydınızı onayladı.`;
        NotificationService.sendNotification(title, body, '/?tab=installations&filter=approved', {
          tag: batchKey,
          skipIfVisible: true,
        });
        showUniqueToast(batchKey, { title, body, tab: 'installations', filter: 'approved' });
      }

      if (UpperRejectedLocs.length === 1) {
        const loc = UpperRejectedLocs[0];
        const admin = loc.rejectedByName || 'Yönetici';
        const title = '❌ Kurulum Reddedildi!';
        const body = `${admin}, "${loc.name}" kurulumunu reddetti. Gerekçe: ${loc.rejectionReason || 'Eksikler var'}`;
        NotificationService.sendNotification(title, body, '/?tab=installations&filter=rejected', {
          tag: `loc_rej_${loc.id}`,
          skipIfVisible: true,
        });
        showUniqueToast(`loc_rej_${loc.id}_${loc.rejectedAt}`, { title, body, tab: 'installations', filter: 'rejected' });
      } else if (UpperRejectedLocs.length > 1) {
        const batchKey = `loc_batch_rej_${UpperRejectedLocs.map((x) => x.id).sort().join('_')}`;
        const title = `❌ ${UpperRejectedLocs.length} Kurulum Reddedildi!`;
        const body = `Yönetici ${UpperRejectedLocs.length} adet kurulum kaydınızı reddetti.`;
        NotificationService.sendNotification(title, body, '/?tab=installations&filter=rejected', {
          tag: batchKey,
          skipIfVisible: true,
        });
        showUniqueToast(batchKey, { title, body, tab: 'installations', filter: 'rejected' });
      }

      if (seenChanged) {
        saveStoredSet(approvalStorageKey, seenApproval);
      }
    }
  }, [allLocations, user, dataCompanyCode, showUniqueToast]);

  // Check incoming staff attendance events (Check-in, Check-out, Break Start/End) for Admin (Live In-App Toast + Chime + OS Alert)
  useEffect(() => {
    const compCode = (user?.companyCode || 'POLATLAR').trim().toUpperCase();
    if (!user || !isInitialSyncCompleteRef.current || !isUserAdmin(user) || dataCompanyCode.toUpperCase() !== compCode || attendanceRecords.length === 0) return;

    const storageKey = SEEN_ATTENDANCE_EVENTS_KEY(user.id, compCode);
    const seenAtt = getStoredSet(storageKey);
    let seenChanged = false;
    const minLiveTime = sessionStartTimeRef.current - 90000;
    const todayStr = new Date().toISOString().split('T')[0];

    attendanceRecords.forEach((rec) => {
      if (!rec || !rec.id || rec.userId === user.id) return;
      const recComp = (rec.companyCode || compCode).trim().toUpperCase();
      if (recComp !== compCode) return;

      // 1. Yeni İşe Giriş Bildirimi
      const inKey = `in_${rec.id}`;
      if (!seenAtt.has(inKey) && !firedInAppAlertsRef.current.has(inKey)) {
        seenAtt.add(inKey);
        firedInAppAlertsRef.current.add(inKey);
        seenChanged = true;

        if (rec.date === todayStr && rec.checkInTime && rec.checkInTime >= minLiveTime) {
          const timeStr = new Date(rec.checkInTime).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
          const isPending = rec.status === 'pending_checkin_approval' || rec.checkInApprovalStatus === 'pending';
          const title = isPending ? '⚠️ Konum Dışı Mesai Başladı (Onay Bekliyor)' : '🟢 Personel İşe Giriş Yaptı';
          const body = isPending
            ? `${rec.userName}, saat ${timeStr} itibarıyla konum dışında mesaiye başladı ve onayınızı bekliyor.`
            : `${rec.userName}, saat ${timeStr} itibarıyla iş yerine giriş yaptı.`;
          NotificationService.sendNotification(title, body, '/?tab=staff_tracking', {
            tag: `att_in_${rec.id}`,
            skipIfVisible: false,
          });
          showUniqueToast(inKey, { title, body, tab: 'staff_tracking' });
        }
      }

      // 2. İşten Çıkış Bildirimi
      if (rec.checkOutTime || rec.status === 'completed' || rec.status === 'pending_checkout_approval') {
        const outKey = `out_${rec.id}_${rec.checkOutTime || rec.status}`;
        if (!seenAtt.has(outKey) && !firedInAppAlertsRef.current.has(outKey)) {
          seenAtt.add(outKey);
          firedInAppAlertsRef.current.add(outKey);
          seenChanged = true;

          if (rec.date === todayStr && (!rec.checkOutTime || rec.checkOutTime >= minLiveTime)) {
            const timeStr = rec.checkOutTime
              ? new Date(rec.checkOutTime).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
              : new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
            const isPendingOut = rec.status === 'pending_checkout_approval' || rec.checkOutApprovalStatus === 'pending';
            const title = isPendingOut ? '⚠️ Konum Dışı İşten Çıkış Onay Talebi' : '🔴 Personel İşten Çıkış Yaptı';
            const body = isPendingOut
              ? `${rec.userName}, saat ${timeStr} itibarıyla konum dışı işten çıkış onay talebi gönderdi.`
              : `${rec.userName}, saat ${timeStr} itibarıyla işten çıkış yaptı.`;
            NotificationService.sendNotification(title, body, '/?tab=staff_tracking', {
              tag: `att_out_${rec.id}`,
              skipIfVisible: false,
            });
            showUniqueToast(outKey, { title, body, tab: 'staff_tracking' });
          }
        }
      }

      // 3. Mola Başlangıç & Bitiş Bildirimleri
      if (Array.isArray(rec.breaks)) {
        rec.breaks.forEach((b) => {
          if (!b) return;
          const bId = b.id || b.startTime;
          if (!bId) return;

          const bStartKey = `brk_start_${rec.id}_${bId}`;
          if (!seenAtt.has(bStartKey) && !firedInAppAlertsRef.current.has(bStartKey)) {
            seenAtt.add(bStartKey);
            firedInAppAlertsRef.current.add(bStartKey);
            seenChanged = true;

            if (rec.date === todayStr && b.startTime && b.startTime >= minLiveTime && !b.endTime) {
              const tStr = new Date(b.startTime).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
              const title = '☕ Personel Molaya Çıktı';
              const body = `${rec.userName}, saat ${tStr} itibarıyla molaya çıktı.${b.note ? ` (${b.note})` : ''}`;
              NotificationService.sendNotification(title, body, '/?tab=staff_tracking', {
                tag: bStartKey,
                skipIfVisible: false,
              });
              showUniqueToast(bStartKey, { title, body, tab: 'staff_tracking' });
            }
          }

          if (b.endTime) {
            const bEndKey = `brk_end_${rec.id}_${bId}_${b.endTime}`;
            if (!seenAtt.has(bEndKey) && !firedInAppAlertsRef.current.has(bEndKey)) {
              seenAtt.add(bEndKey);
              firedInAppAlertsRef.current.add(bEndKey);
              seenChanged = true;

              if (rec.date === todayStr && b.endTime >= minLiveTime) {
                const tStr = new Date(b.endTime).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
                const title = '🔄 Personel Moladan Döndü';
                const body = `${rec.userName}, saat ${tStr} itibarıyla molasını tamamlayıp mesaiye döndü (${b.durationMinutes || 1} dk).`;
                NotificationService.sendNotification(title, body, '/?tab=staff_tracking', {
                  tag: bEndKey,
                  skipIfVisible: false,
                });
                showUniqueToast(bEndKey, { title, body, tab: 'staff_tracking' });
              }
            }
          }
        });
      }
    });

    if (seenChanged) {
      saveStoredSet(storageKey, seenAtt);
    }
  }, [attendanceRecords, user, dataCompanyCode, showUniqueToast]);

  // Check incoming staff leave requests for Admin (Live In-App Toast + Chime + OS Alert)
  useEffect(() => {
    const compCode = (user?.companyCode || 'POLATLAR').trim().toUpperCase();
    if (!user || !isInitialSyncCompleteRef.current || !isUserAdmin(user) || dataCompanyCode.toUpperCase() !== compCode || leaveRequests.length === 0) return;

    const storageKey = SEEN_LEAVE_REQUESTS_KEY(user.id, compCode);
    const seenLeaves = getStoredSet(storageKey);
    let seenChanged = false;
    const minLiveTime = sessionStartTimeRef.current - 90000;

    leaveRequests.forEach((lr) => {
      if (!lr || !lr.id || lr.userId === user.id) return;
      const lrKey = `leave_${lr.id}_${lr.status || 'pending'}`;
      if (!seenLeaves.has(lrKey) && !firedInAppAlertsRef.current.has(lrKey)) {
        seenLeaves.add(lrKey);
        firedInAppAlertsRef.current.add(lrKey);
        seenChanged = true;

        if (lr.status === 'pending' && (!lr.requestedAt || lr.requestedAt >= minLiveTime)) {
          const title = `📝 Yeni İzin Talebi: ${lr.userName}`;
          const body = `${lr.userName}, ${lr.durationText || ''} ${lr.leaveType === 'hourly' ? 'Saatlik' : 'Günlük'} izin talebinde bulundu. Neden: ${lr.reason || '-'}`;
          NotificationService.sendNotification(title, body, '/?tab=staff_tracking', {
            tag: `leave_req_${lr.id}`,
            skipIfVisible: false,
          });
          showUniqueToast(lrKey, { title, body, tab: 'staff_tracking' });
        }
      }
    });

    if (seenChanged) {
      saveStoredSet(storageKey, seenLeaves);
    }
  }, [leaveRequests, user, dataCompanyCode, showUniqueToast]);

  const dismissToast = () => {
    setActiveToast(null);
  };

  // Save locations helper
  const saveLocations = async (newLocations: LocationItem[]) => {
    setAllLocations(newLocations);
    await StorageService.saveLocations(newLocations);
  };

  // Save standard tasks helper
  const saveStandardTasks = async (newTasks: string[]) => {
    setStandardTasks(newTasks);
    await StorageService.saveStandardTasks(newTasks);
  };

  // Save notes helper
  const saveNotes = async (newNotes: GeneralNote[]) => {
    setAllNotes(newNotes);
    await StorageService.saveNotes(newNotes);
  };

  // Save services helper
  const saveServices = async (newServices: ServiceItem[]) => {
    setAllServices(newServices);
    await StorageService.saveServices(newServices);
  };

  // Add location with creator tracking & Admin notification
  const addLocation = async (name: string, cariName?: string) => {
    if (!name.trim()) return;
    const newLocation: LocationItem = {
      id: generateId(),
      name: name.trim(),
      cariName: cariName?.trim() || undefined,
      createdAt: Date.now(),
      createdBy: user?.id,
      createdByName: user?.name || user?.username || 'Yetkili',
      tasks: standardTasks.map((taskName) => ({
        id: generateId(),
        name: taskName,
        status: 'pending',
      })),
    };

    // Mark as seen on creator's device immediately
    if (user?.id) {
      const compCode = (user.companyCode || 'POLATLAR').trim().toUpperCase();
      const seenLocs = getStoredSet(SEEN_LOCATIONS_KEY(user.id, compCode));
      seenLocs.add(newLocation.id);
      saveStoredSet(SEEN_LOCATIONS_KEY(user.id, compCode), seenLocs);
    }

    const newLocations = [newLocation, ...allLocations];
    await saveLocations(newLocations);

    // Send hardware push notification directly to all Admins' active devices!
    if (!isUserAdmin(user)) {
      const activeComp = (user?.companyCode || compCode || 'POLATLAR').trim().toUpperCase();
      const adminIds = getCompanyAdminIds(activeComp);
      const staffName = user?.name || user?.username || 'Saha Personeli';
      OneSignalService.sendPushNotification({
        title: '📍 Yeni Kurulum Eklendi!',
        message: `${staffName}, "${newLocation.name}" için yeni bir kurulum kaydı oluşturdu.`,
        targetMode: 'admin',
        targetUserIds: adminIds,
        excludeUserIds: user?.id ? [user.id] : [],
        companyCode: activeComp,
        url: 'https://saha-takip-beige.vercel.app/?tab=installations',
        collapseId: `loc_new_${newLocation.id}`,
      }).catch((err) => console.warn('OneSignal new loc push error:', err));
    }
  };

  // Delete location (guarded: admin or creator only)
  const deleteLocation = async (id: string) => {
    const target = allLocations.find((l) => l.id === id);
    if (!target) return;
    if (!isUserAdmin(user) && target.createdBy !== user?.id) {
      alert('Yalnızca kendi eklediğiniz kurulum kayıtlarını silebilirsiniz.');
      return;
    }

    const updated = allLocations.filter((l) => l.id !== id);
    await saveLocations(updated);
  };

  // Update task status inside a location (guarded: admin or creator only)
  const updateTaskStatus = async (locationId: string, taskId: string, status: TaskStatus) => {
    const target = allLocations.find((loc) => loc.id === locationId);
    if (target && !isUserAdmin(user) && target.createdBy !== user?.id) {
      return;
    }

    const wasAlreadyComplete = Boolean(
      target &&
        target.tasks.length > 0 &&
        target.tasks.every((t) => t.status === 'completed' || t.status === 'not_present')
    );

    const newLocations = allLocations.map((loc) => {
      if (loc.id === locationId) {
        return {
          ...loc,
          tasks: loc.tasks.map((task) => {
            if (task.id === taskId) {
              return {
                ...task,
                status,
                completedAt: status === 'completed' ? new Date().toISOString() : undefined,
              };
            }
            return task;
          }),
        };
      }
      return loc;
    });
    await saveLocations(newLocations);

    const updatedTarget = newLocations.find((loc) => loc.id === locationId);
    const isNowComplete = Boolean(
      updatedTarget &&
        updatedTarget.tasks.length > 0 &&
        updatedTarget.tasks.every((t) => t.status === 'completed' || t.status === 'not_present')
    );

    // If just transitioned to complete, send hardware push notification directly to all Admins!
    if (!wasAlreadyComplete && isNowComplete && updatedTarget) {
      const staffName = user?.name || user?.username || 'Saha Personeli';
      const activeComp = (user?.companyCode || compCode || 'POLATLAR').trim().toUpperCase();
      const adminIds = getCompanyAdminIds(activeComp);

      OneSignalService.sendPushNotification({
        title: '✅ Kurulum Tamamlandı!',
        message: `${staffName}, "${updatedTarget.name}" kurulumundaki tüm görevleri başarıyla tamamladı.`,
        targetMode: 'admin',
        targetUserIds: adminIds,
        excludeUserIds: user?.id ? [user.id] : [],
        companyCode: activeComp,
        url: 'https://saha-takip-beige.vercel.app/?tab=installations',
        collapseId: `loc_alltasks_${updatedTarget.id}`,
      }).catch((err) => console.warn('OneSignal complete task push error:', err));

      if (isUserAdmin(user)) {
        showUniqueToast(`loc_alltasks_${updatedTarget.id}`, {
          title: '✅ Kurulum Tamamlandı!',
          body: `"${updatedTarget.name}" kurulumundaki tüm görevler tamamlandı.`,
          tab: 'installations',
        });
      }
    }
  };

  // Add custom task to specific location (guarded: admin or creator only)
  const addCustomTaskToLocation = async (locationId: string, taskName: string) => {
    if (!taskName.trim()) return;
    const target = allLocations.find((loc) => loc.id === locationId);
    if (target && user?.role !== 'admin' && target.createdBy !== user?.id) {
      return;
    }
    const newLocations = allLocations.map((loc) => {
      if (loc.id === locationId) {
        return {
          ...loc,
          tasks: [
            ...loc.tasks,
            {
              id: generateId(),
              name: taskName.trim(),
              status: 'pending' as TaskStatus,
            },
          ],
        };
      }
      return loc;
    });
    await saveLocations(newLocations);
  };

  // Delete custom task from specific location (guarded: admin or creator only)
  const deleteCustomTaskFromLocation = async (locationId: string, taskId: string) => {
    const target = allLocations.find((loc) => loc.id === locationId);
    if (target && user?.role !== 'admin' && target.createdBy !== user?.id) {
      return;
    }
    const newLocations = allLocations.map((loc) => {
      if (loc.id === locationId) {
        return {
          ...loc,
          tasks: loc.tasks.filter((task) => task.id !== taskId),
        };
      }
      return loc;
    });
    await saveLocations(newLocations);
  };

  // Add standard task to template
  const addStandardTask = async (taskName: string) => {
    if (!taskName.trim()) return;
    const newTasks = [...standardTasks, taskName.trim()];
    await saveStandardTasks(newTasks);
  };

  // Delete standard task from template
  const deleteStandardTask = async (index: number) => {
    const newTasks = standardTasks.filter((_, idx) => idx !== index);
    await saveStandardTasks(newTasks);
  };

  // Reset standard tasks to default template
  const resetStandardTasks = async () => {
    const isPolatlar = (user?.companyCode || 'POLATLAR').toUpperCase() === 'POLATLAR';
    await saveStandardTasks(isPolatlar ? DEFAULT_STANDARD_TASKS : []);
  };

  // Update location address, notes, and optionally name & coordinates (guarded: admin or creator only)
  const updateLocationDetails = async (
    locationId: string,
    address: string,
    notes: string,
    latitude?: number,
    longitude?: number,
    name?: string
  ) => {
    const target = allLocations.find((loc) => loc.id === locationId);
    if (target && user?.role !== 'admin' && target.createdBy !== user?.id) {
      return;
    }
    const newLocations = allLocations.map((loc) => {
      if (loc.id === locationId) {
        return {
          ...loc,
          name: name !== undefined && name.trim() ? name.trim() : loc.name,
          address: address,
          notes: notes,
          latitude: latitude !== undefined ? latitude : loc.latitude,
          longitude: longitude !== undefined ? longitude : loc.longitude,
        };
      }
      return loc;
    });
    await saveLocations(newLocations);
  };

  // Add photo to location (guarded: admin or creator only)
  const addPhotoToLocation = async (locationId: string, photoDataUrl: string) => {
    const target = allLocations.find((loc) => loc.id === locationId);
    if (target && user?.role !== 'admin' && target.createdBy !== user?.id) {
      return;
    }
    const newLocations = allLocations.map((loc) => {
      if (loc.id === locationId) {
        const currentPhotos = loc.photos || [];
        return {
          ...loc,
          photos: [...currentPhotos, photoDataUrl],
        };
      }
      return loc;
    });
    await saveLocations(newLocations);
  };

  // Delete photo from location (guarded: admin or creator only)
  const deletePhotoFromLocation = async (locationId: string, photoDataUrl: string) => {
    const target = allLocations.find((loc) => loc.id === locationId);
    if (target && user?.role !== 'admin' && target.createdBy !== user?.id) {
      return;
    }
    const newLocations = allLocations.map((loc) => {
      if (loc.id === locationId) {
        const currentPhotos = loc.photos || [];
        return {
          ...loc,
          photos: currentPhotos.filter((p) => p !== photoDataUrl),
        };
      }
      return loc;
    });
    await saveLocations(newLocations);
  };

  // Complete location checklist & submit for admin approval
  const completeLocation = async (id: string, completionNote?: string, completionPhotos?: string[]) => {
    const targetLocation = allLocations.find((l) => l.id === id);
    if (!targetLocation) return;

    const completedAt = Date.now();
    const staffName = user?.name || user?.username || 'Saha Personeli';
    const trimmedNote = completionNote?.trim() || undefined;

    const newLocations = allLocations.map((l) => {
      if (l.id === id) {
        return {
          ...l,
          status: 'pending_approval' as const,
          completedAt,
          completedBy: user?.id,
          completedByName: staffName,
          completionNote: trimmedNote,
          completionPhotos: completionPhotos !== undefined ? completionPhotos : l.completionPhotos || [],
          // Reset previous rejection if resubmitted
          rejectedAt: undefined,
          rejectedBy: undefined,
          rejectedByName: undefined,
          rejectionReason: undefined,
        };
      }
      return l;
    });

    // Mark as seen on staff device immediately
    if (user?.id) {
      const compCode = (user.companyCode || 'POLATLAR').trim().toUpperCase();
      const seenApprovals = getStoredSet(SEEN_APPROVAL_LOCATIONS_KEY(user.id, compCode));
      seenApprovals.add(`${id}_pending_${completedAt}`);
      saveStoredSet(SEEN_APPROVAL_LOCATIONS_KEY(user.id, compCode), seenApprovals);
    }

    await saveLocations(newLocations);

    // Send instant hardware push notification to Admin(s) in background
    (async () => {
      try {
        const activeComp = (user?.companyCode || compCode || 'POLATLAR').trim().toUpperCase();
        let adminIds = getCompanyAdminIds(activeComp);
        if (adminIds.length === 0) {
          try {
            const cloudUsers = await UserService.fetchUsersFromCloud();
            adminIds = cloudUsers
              .filter((u) => (u.companyCode || 'POLATLAR').trim().toUpperCase() === activeComp && (u.role === 'admin' || isUserAdmin(u)))
              .map((u) => u.id);
          } catch {
            // ignore
          }
        }
        if (adminIds.length === 0 && activeComp === 'POLATLAR') {
          adminIds = ['admin-1'];
        }

        const locSnippet = targetLocation.name.length > 50 ? `${targetLocation.name.slice(0, 50)}...` : targetLocation.name;
        const locExplanation = trimmedNote ? `\nAçıklama: ${trimmedNote}` : '';

        await OneSignalService.sendPushNotification({
          title: '📍 Kurulum Tamamlandı (Onay Bekliyor)',
          message: `${staffName}, "${locSnippet}" kurulumunu tamamladı ve onayınıza sundu.${locExplanation}`,
          targetMode: 'admin',
          targetUserIds: adminIds,
          excludeUserIds: user?.id ? [user.id] : [],
          companyCode: activeComp,
          url: 'https://saha-takip-beige.vercel.app/?tab=installations&filter=pending_approval',
          collapseId: `loc_comp_${targetLocation.id}`,
        });
      } catch (err) {
        console.warn('OneSignal completeLocation push error:', err);
      }
    })();
  };

  // Admin approves completed location
  const approveLocation = async (id: string) => {
    if (user?.role !== 'admin') {
      alert('Yalnızca yöneticiler kurulum kayıtlarını onaylayabilir.');
      return;
    }

    const targetLoc = allLocations.find((l) => l.id === id);
    if (!targetLoc || targetLoc.status === 'approved') return;

    const approvedAt = Date.now();
    const adminName = user?.name || user?.username || 'Yönetici';

    const newLocations = allLocations.map((l) => {
      if (l.id === id) {
        return {
          ...l,
          status: 'approved' as const,
          approvedAt,
          approvedBy: user?.id,
          approvedByName: adminName,
        };
      }
      return l;
    });

    if (user?.id) {
      const compCode = (user.companyCode || 'POLATLAR').trim().toUpperCase();
      const seenApprovals = getStoredSet(SEEN_APPROVAL_LOCATIONS_KEY(user.id, compCode));
      seenApprovals.add(`${id}_approved_${approvedAt}`);
      saveStoredSet(SEEN_APPROVAL_LOCATIONS_KEY(user.id, compCode), seenApprovals);
    }

    await saveLocations(newLocations);

    // Send push notification in background
    (async () => {
      try {
        const targetRecipientIds = Array.from(
          new Set(
            [targetLoc.completedBy, targetLoc.createdBy].filter(Boolean) as string[]
          )
        );

        const locSnippet = targetLoc.name.length > 50 ? `${targetLoc.name.slice(0, 50)}...` : targetLoc.name;

        if (targetRecipientIds.length > 0) {
          await OneSignalService.sendPushNotification({
            title: '✅ Kurulum Onaylandı!',
            message: `${adminName}, "${locSnippet}" kurulumunuzu onayladı.`,
            targetMode: 'custom',
            targetUserIds: targetRecipientIds,
            excludeUserIds: user?.id ? [user.id] : [],
            companyCode: (user?.companyCode || compCode || 'POLATLAR').toUpperCase(),
            url: 'https://saha-takip-beige.vercel.app/?tab=installations&filter=approved',
            collapseId: `loc_app_${id}`,
          });
        }
      } catch (err) {
        console.warn('OneSignal approveLocation push error:', err);
      }
    })();
  };

  // Admin rejects completed location with reason
  const rejectLocation = async (id: string, reason?: string) => {
    if (user?.role !== 'admin') {
      alert('Yalnızca yöneticiler kurulum kayıtlarını reddedebilir.');
      return;
    }

    const targetLoc = allLocations.find((l) => l.id === id);
    if (!targetLoc || targetLoc.status === 'rejected') return;

    const rejectedAt = Date.now();
    const adminName = user?.name || user?.username || 'Yönetici';
    const trimmedReason = reason?.trim() || 'Yönetici tarafından eksik görüldü';

    const newLocations = allLocations.map((l) => {
      if (l.id === id) {
        return {
          ...l,
          status: 'rejected' as const,
          rejectedAt,
          rejectedBy: user?.id,
          rejectedByName: adminName,
          rejectionReason: trimmedReason,
        };
      }
      return l;
    });

    if (user?.id) {
      const compCode = (user.companyCode || 'POLATLAR').trim().toUpperCase();
      const seenApprovals = getStoredSet(SEEN_APPROVAL_LOCATIONS_KEY(user.id, compCode));
      seenApprovals.add(`${id}_rejected_${rejectedAt}`);
      saveStoredSet(SEEN_APPROVAL_LOCATIONS_KEY(user.id, compCode), seenApprovals);
    }

    await saveLocations(newLocations);

    // Send push notification in background
    (async () => {
      try {
        const targetRecipientIds = Array.from(
          new Set(
            [targetLoc.completedBy, targetLoc.createdBy].filter(Boolean) as string[]
          )
        );

        const locSnippet = targetLoc.name.length > 50 ? `${targetLoc.name.slice(0, 50)}...` : targetLoc.name;

        if (targetRecipientIds.length > 0) {
          await OneSignalService.sendPushNotification({
            title: '❌ Kurulum Reddedildi!',
            message: `${adminName}, "${locSnippet}" kurulumunu reddetti. Gerekçe: ${trimmedReason}`,
            targetMode: 'custom',
            targetUserIds: targetRecipientIds,
            excludeUserIds: user?.id ? [user.id] : [],
            companyCode: (user?.companyCode || compCode || 'POLATLAR').toUpperCase(),
            url: 'https://saha-takip-beige.vercel.app/?tab=installations&filter=rejected',
            collapseId: `loc_rej_${id}`,
          });
        }
      } catch (err) {
        console.warn('OneSignal rejectLocation push error:', err);
      }
    })();
  };

  // Add general note with single/multi target user sharing and photo support
  const addNote = async (
    content: string,
    reminderActive: boolean,
    reminderDate?: string,
    targetMode: NoteTargetMode = 'self',
    targetUserIds?: string[],
    targetUserNames?: string[],
    photos?: string[],
    cariName?: string
  ) => {
    if (!content.trim()) return;
    const newNote: GeneralNote = {
      id: generateId(),
      cariName: cariName?.trim() || undefined,
      content: content.trim(),
      photos: photos || [],
      createdAt: Date.now(),
      createdBy: user?.id,
      createdByName: user?.name || user?.username || 'Yetkili',
      targetMode,
      targetUserIds: targetUserIds || [],
      targetUserNames: targetUserNames || [],
      // For backwards compatibility
      targetUserId: targetMode === 'all' ? 'all' : targetMode === 'self' ? 'self' : targetUserIds?.[0] || 'self',
      targetUserName: targetMode === 'all' ? 'Tüm Personeller' : targetMode === 'self' ? 'Sadece Kendim' : targetUserNames?.join(', ') || 'Özel',
      reminderActive,
      reminderDate: reminderActive ? reminderDate : undefined,
      notified: false,
    };

    // Mark as seen on creator's device immediately
    if (user?.id) {
      const compCode = (user.companyCode || 'POLATLAR').trim().toUpperCase();
      const seenNotes = getStoredSet(SEEN_NOTES_KEY(user.id, compCode));
      seenNotes.add(newNote.id);
      saveStoredSet(SEEN_NOTES_KEY(user.id, compCode), seenNotes);
    }

    // 1. Instant optimistic state update
    recentLocalNoteEditsRef.current.set(newNote.id, Date.now());
    const newNotes = [newNote, ...allNotesRef.current];
    allNotesRef.current = newNotes;
    setAllNotes(newNotes);

    // 2. Background atomic persistence
    StorageService.saveSingleNote(newNote).catch((err) => {
      console.warn('saveSingleNote background error:', err);
    });

    // 3. Background hardware push notification directly to active devices via OneSignal (non-blocking)
    const activeComp = (user?.companyCode || compCode || 'POLATLAR').trim().toUpperCase();
    const notifTitle = newNote.cariName
      ? `📋 ${newNote.cariName} - İş Emri (${newNote.createdByName})`
      : `📋 ${newNote.createdByName} Size Yeni Bir İş Emri İletti!`;

    const notifMsg = newNote.cariName
      ? `🏢 CARİ: ${newNote.cariName}\n📝 ${newNote.content}`
      : newNote.content;

    if (targetMode !== 'self') {
      // 1. Immediate arrival alert to targeted devices (all or custom)
      OneSignalService.sendPushNotification({
        title: notifTitle,
        message: notifMsg,
        targetMode,
        targetUserIds,
        excludeUserIds: user?.id ? [user.id] : [],
        companyCode: activeComp,
        url: 'https://saha-takip-beige.vercel.app/?tab=notes&filter=pending',
        collapseId: `note_new_${newNote.id}`,
      }).catch((err) => console.warn('OneSignal addNote push error:', err));
    } else if (!isUserAdmin(user)) {
      // If a staff member creates a work order, also notify Admins on their active devices
      const adminIds = getCompanyAdminIds(activeComp);
      OneSignalService.sendPushNotification({
        title: newNote.cariName
          ? `📋 Yeni İş Emri: ${newNote.cariName} (${newNote.createdByName})`
          : `📋 ${newNote.createdByName} Yeni Bir İş Emri Ekledi!`,
        message: notifMsg,
        targetMode: 'admin',
        targetUserIds: adminIds,
        excludeUserIds: user?.id ? [user.id] : [],
        companyCode: activeComp,
        url: 'https://saha-takip-beige.vercel.app/?tab=notes&filter=pending',
        collapseId: `note_new_${newNote.id}`,
      }).catch((err) => console.warn('OneSignal addNote admin push error:', err));
    }

    // 2. Scheduled reminder alert (OneSignal server will wake up locked phone at exact reminder time)
    // Runs for all target modes including 'self' so the creator gets their alarm!
    if (reminderActive && reminderDate) {
      const isTargetSelf = targetMode === 'self';
      const effectiveMode = isTargetSelf ? 'custom' : targetMode;
      const effectiveUserIds = isTargetSelf ? (user?.id ? [user.id] : []) : targetUserIds;

      OneSignalService.sendPushNotification({
        title: newNote.cariName ? `⏰ [${newNote.cariName}] Hatırlatıcı` : `⏰ İş Emri Hatırlatıcısı`,
        message: notifMsg,
        targetMode: effectiveMode,
        targetUserIds: effectiveUserIds,
        companyCode: activeComp,
        url: 'https://saha-takip-beige.vercel.app/?tab=notes&filter=reminders',
        sendAfter: new Date(reminderDate).toISOString(),
        collapseId: `note_rem_${newNote.id}`,
      }).catch((err) => console.warn('OneSignal addNote reminder push error:', err));
    }
  };

  // Update general note with single/multi target user sharing and photo support
  const updateNote = async (
    id: string,
    content: string,
    reminderActive: boolean,
    reminderDate?: string,
    targetMode?: NoteTargetMode,
    targetUserIds?: string[],
    targetUserNames?: string[],
    photos?: string[],
    cariName?: string
  ) => {
    if (!content.trim()) return;
    let clearedMediaSlotId: number | undefined;
    recentLocalNoteEditsRef.current.set(id, Date.now());
    const newNotes = allNotesRef.current.map((n) => {
      if (n.id === id) {
        const nextMode = targetMode !== undefined ? targetMode : n.targetMode || 'self';
        const nextIds = targetUserIds !== undefined ? targetUserIds : n.targetUserIds || [];
        const nextNames = targetUserNames !== undefined ? targetUserNames : n.targetUserNames || [];
        const nextPhotos = photos !== undefined ? photos : n.photos || [];
        const existingCompPhotos = n.completionPhotos || [];
        const allMediaCleared = nextPhotos.length === 0 && existingCompPhotos.length === 0;
        if (allMediaCleared && n.mediaSlotId) {
          clearedMediaSlotId = n.mediaSlotId;
        }

        const updated: GeneralNote = {
          ...n,
          cariName: cariName !== undefined ? (cariName.trim() || undefined) : n.cariName,
          content: content.trim(),
          reminderActive,
          reminderDate: reminderActive ? reminderDate : undefined,
          targetMode: nextMode,
          targetUserIds: nextIds,
          targetUserNames: nextNames,
          targetUserId: nextMode === 'all' ? 'all' : nextMode === 'self' ? 'self' : nextIds[0] || 'self',
          targetUserName: nextMode === 'all' ? 'Tüm Personeller' : nextMode === 'self' ? 'Sadece Kendim' : nextNames.join(', ') || 'Özel',
          photos: nextPhotos,
          ...(allMediaCleared ? { mediaSlotId: undefined, mediaUpdatedAt: undefined } : {}),
          notified: false,
        };
        return updated;
      }
      return n;
    });

    allNotesRef.current = newNotes;
    setAllNotes(newNotes);

    if (clearedMediaSlotId) {
      StorageService.clearNoteMediaShard(id, clearedMediaSlotId).catch(() => {});
    }

    const noteToSave = newNotes.find((n) => n.id === id);
    if (noteToSave) {
      StorageService.saveSingleNote(noteToSave).catch((err) => {
        console.warn('saveSingleNote update error:', err);
      });

      // Send update arrival notification to assigned personnel if not self
      if (noteToSave.targetMode !== 'self') {
        const notifTitle = noteToSave.cariName
          ? `📋 ${noteToSave.cariName} - İş Emri Güncellendi (${user?.name || user?.username || 'Yönetici'})`
          : `📋 ${user?.name || user?.username || 'Yönetici'} İş Emrini Güncelledi!`;

        const notifMsg = noteToSave.cariName
          ? `🏢 CARİ: ${noteToSave.cariName}\n📝 ${noteToSave.content}`
          : noteToSave.content;

        OneSignalService.sendPushNotification({
          title: notifTitle,
          message: notifMsg,
          targetMode: noteToSave.targetMode,
          targetUserIds: noteToSave.targetUserIds,
          excludeUserIds: user?.id ? [user.id] : [],
          companyCode: (user?.companyCode || compCode || 'POLATLAR').toUpperCase(),
          url: 'https://saha-takip-beige.vercel.app/?tab=notes&filter=pending',
          collapseId: `note_upd_${noteToSave.id}`,
        }).catch((err) => console.warn('OneSignal updateNote push error:', err));
      }

      // Update or cancel scheduled reminder push
      if (reminderActive && reminderDate) {
        const isTargetSelf = noteToSave.targetMode === 'self';
        const effectiveMode = isTargetSelf ? 'custom' : noteToSave.targetMode;
        const effectiveUserIds = isTargetSelf ? (user?.id ? [user.id] : []) : noteToSave.targetUserIds;
        const notifMsg = noteToSave.cariName
          ? `🏢 CARİ: ${noteToSave.cariName}\n📝 ${noteToSave.content}`
          : noteToSave.content;

        OneSignalService.sendPushNotification({
          title: noteToSave.cariName ? `⏰ [${noteToSave.cariName}] Hatırlatıcı` : `⏰ İş Emri Hatırlatıcısı`,
          message: notifMsg,
          targetMode: effectiveMode,
          targetUserIds: effectiveUserIds,
          companyCode: (user?.companyCode || compCode || 'POLATLAR').toUpperCase(),
          url: 'https://saha-takip-beige.vercel.app/?tab=notes&filter=reminders',
          sendAfter: new Date(reminderDate).toISOString(),
          collapseId: `note_rem_${id}`,
        }).catch((err) => console.warn('OneSignal updateNote reminder push error:', err));
      } else {
        OneSignalService.cancelNotification(`note_rem_${id}`).catch(() => {});
      }
    }
  };

  // Delete general note
  const deleteNote = async (id: string) => {
    OneSignalService.cancelNotification(`note_rem_${id}`).catch(() => {});
    const newNotes = allNotesRef.current.filter((n) => n.id !== id);
    allNotesRef.current = newNotes;
    setAllNotes(newNotes);
    try {
      await StorageService.deleteNote(id);
    } catch (err) {
      console.warn('StorageService.deleteNote error:', err);
    }
  };

  // Mark note as completed by Staff (submits to Admin for approval)
  const completeNote = async (id: string, completionNote?: string, completionPhotos?: string[]) => {
    const currentNotes = allNotesRef.current;
    const targetNote = currentNotes.find((n) => n.id === id);
    if (!targetNote) return;

    const completedAt = Date.now();
    const staffName = user?.name || user?.username || 'Saha Personeli';
    const trimmedNote = completionNote?.trim() || undefined;
    const isAdminCompleting = isUserAdmin(user);
    const nextCompletionPhotos =
      completionPhotos !== undefined ? completionPhotos : targetNote.completionPhotos || [];
    const allMediaCleared =
      nextCompletionPhotos.length === 0 && (targetNote.photos?.length || 0) === 0;
    const prevMediaSlotId = targetNote.mediaSlotId;
    recentLocalNoteEditsRef.current.set(id, Date.now());

    const updatedNote: GeneralNote = {
      ...targetNote,
      status: isAdminCompleting ? ('approved' as const) : ('pending_approval' as const),
      completedAt,
      completedBy: user?.id,
      completedByName: staffName,
      completionNote: trimmedNote,
      completionPhotos: nextCompletionPhotos,
      ...(allMediaCleared ? { mediaSlotId: undefined, mediaUpdatedAt: undefined } : {}),
      ...(isAdminCompleting
        ? {
            approvedAt: completedAt,
            approvedBy: user?.id,
            approvedByName: staffName,
          }
        : {}),
      // Reset previous rejection if resubmitted
      rejectedAt: undefined,
      rejectedBy: undefined,
      rejectedByName: undefined,
      rejectionReason: undefined,
    };

    const newNotes = currentNotes.map((n) => (n.id === id ? updatedNote : n));
    allNotesRef.current = newNotes;
    setAllNotes(newNotes);

    if (allMediaCleared && prevMediaSlotId) {
      StorageService.clearNoteMediaShard(id, prevMediaSlotId).catch(() => {});
    }

    // Mark as seen on staff device immediately
    if (user?.id) {
      const compCode = (user.companyCode || 'POLATLAR').trim().toUpperCase();
      const seenCompleted = getStoredSet(SEEN_COMPLETED_NOTES_KEY(user.id, compCode));
      seenCompleted.add(`${id}_${completedAt}`);
      saveStoredSet(SEEN_COMPLETED_NOTES_KEY(user.id, compCode), seenCompleted);
    }

    // Background atomic persistence (non-blocking)
    StorageService.saveSingleNote(updatedNote).catch((err) => {
      console.warn('saveSingleNote completeNote error:', err);
    });

    // Send instant hardware push notification to Admin(s) in background
    (async () => {
      try {
        const activeComp = (user?.companyCode || compCode || 'POLATLAR').trim().toUpperCase();
        let adminIds = getCompanyAdminIds(activeComp);
        if (adminIds.length === 0) {
          try {
            const cloudUsers = await UserService.fetchUsersFromCloud();
            adminIds = cloudUsers
              .filter((u) => (u.companyCode || 'POLATLAR').trim().toUpperCase() === activeComp && (u.role === 'admin' || isUserAdmin(u)))
              .map((u) => u.id);
          } catch {
            // ignore
          }
        }
        if (adminIds.length === 0 && activeComp === 'POLATLAR') {
          adminIds = ['admin-1'];
        }

        const noteSnippet =
          targetNote.content.length > 50 ? `${targetNote.content.slice(0, 50)}...` : targetNote.content;
        const noteExplanation = trimmedNote ? `\nAçıklama: ${trimmedNote}` : '';

        await OneSignalService.sendPushNotification({
          title: '📋 İş Emri Tamamlandı (Onay Bekliyor)',
          message: `${staffName}, "${noteSnippet}" iş emrini tamamladı.${noteExplanation}`,
          targetMode: 'admin',
          targetUserIds: adminIds,
          excludeUserIds: user?.id ? [user.id] : [],
          companyCode: activeComp,
          url: 'https://saha-takip-beige.vercel.app/?tab=notes&filter=pending',
          collapseId: `note_comp_${targetNote.id}`,
        });
      } catch (pushErr) {
        console.warn('OneSignal completeNote push error:', pushErr);
      }
    })();
  };

  // Admin approves completed work order (or directly completes a pending work order)
  const approveNote = async (id: string) => {
    if (!isUserAdmin(user)) {
      alert('Yalnızca yöneticiler iş emirlerini onaylayabilir.');
      return;
    }

    const currentNotes = allNotesRef.current;
    const targetNote = currentNotes.find((n) => n.id === id);
    if (!targetNote || targetNote.status === 'approved') return;

    const approvedAt = Date.now();
    const adminName = user?.name || user?.username || 'Yönetici';

    const updatedNote: GeneralNote = {
      ...targetNote,
      status: 'approved' as const,
      completedAt: targetNote.completedAt || approvedAt,
      completedBy: targetNote.completedBy || user?.id,
      completedByName: targetNote.completedByName || adminName,
      approvedAt,
      approvedBy: user?.id,
      approvedByName: adminName,
    };

    const newNotes = currentNotes.map((n) => (n.id === id ? updatedNote : n));
    allNotesRef.current = newNotes;
    setAllNotes(newNotes);

    // Mark as seen on admin device immediately
    if (user?.id) {
      const compCode = (user.companyCode || 'POLATLAR').trim().toUpperCase();
      const seenApprovals = getStoredSet(SEEN_APPROVAL_NOTES_KEY(user.id, compCode));
      seenApprovals.add(`${id}_approved_${approvedAt}`);
      saveStoredSet(SEEN_APPROVAL_NOTES_KEY(user.id, compCode), seenApprovals);
    }

    // Background atomic persistence (non-blocking)
    StorageService.saveSingleNote(updatedNote).catch((err) => {
      console.warn('saveSingleNote approveNote error:', err);
    });

    // Notify Staff who completed it or was targeted in background
    (async () => {
      try {
        const targetRecipientIds = Array.from(
          new Set(
            [
              targetNote.completedBy,
              ...(targetNote.targetUserIds || []),
              targetNote.targetUserId !== 'all' && targetNote.targetUserId !== 'self'
                ? targetNote.targetUserId
                : undefined,
            ].filter(Boolean) as string[]
          )
        );

        const noteSnippet =
          targetNote.content.length > 50 ? `${targetNote.content.slice(0, 50)}...` : targetNote.content;

        if (targetRecipientIds.length > 0) {
          await OneSignalService.sendPushNotification({
            title: '✅ İş Emri Onaylandı!',
            message: `${adminName}, "${noteSnippet}" iş emrinizi başarıyla onayladı.`,
            targetMode: 'custom',
            targetUserIds: targetRecipientIds,
            excludeUserIds: user?.id ? [user.id] : [],
            companyCode: (user?.companyCode || compCode || 'POLATLAR').toUpperCase(),
            url: 'https://saha-takip-beige.vercel.app/?tab=notes&filter=approved',
            collapseId: `note_app_${id}`,
          });
        }
      } catch (pushErr) {
        console.warn('OneSignal approveNote push error:', pushErr);
      }
    })();
  };

  // Admin rejects completed work order with reason
  const rejectNote = async (id: string, reason?: string) => {
    if (!isUserAdmin(user)) {
      alert('Yalnızca yöneticiler iş emirlerini reddedebilir.');
      return;
    }

    const currentNotes = allNotesRef.current;
    const targetNote = currentNotes.find((n) => n.id === id);
    if (!targetNote || targetNote.status === 'rejected') return;

    const rejectedAt = Date.now();
    const adminName = user?.name || user?.username || 'Yönetici';
    const trimmedReason = reason?.trim() || 'Yönetici tarafından eksik görüldü';

    const updatedNote: GeneralNote = {
      ...targetNote,
      status: 'rejected' as const,
      rejectedAt,
      rejectedBy: user?.id,
      rejectedByName: adminName,
      rejectionReason: trimmedReason,
    };

    const newNotes = currentNotes.map((n) => (n.id === id ? updatedNote : n));
    allNotesRef.current = newNotes;
    setAllNotes(newNotes);

    // Mark as seen on admin device immediately
    if (user?.id) {
      const compCode = (user.companyCode || 'POLATLAR').trim().toUpperCase();
      const seenApprovals = getStoredSet(SEEN_APPROVAL_NOTES_KEY(user.id, compCode));
      seenApprovals.add(`${id}_rejected_${rejectedAt}`);
      saveStoredSet(SEEN_APPROVAL_NOTES_KEY(user.id, compCode), seenApprovals);
    }

    // Background atomic persistence (non-blocking)
    StorageService.saveSingleNote(updatedNote).catch((err) => {
      console.warn('saveSingleNote rejectNote error:', err);
    });

    // Notify Staff who completed it or was targeted in background
    (async () => {
      try {
        const targetRecipientIds = Array.from(
          new Set(
            [
              targetNote.completedBy,
              ...(targetNote.targetUserIds || []),
              targetNote.targetUserId !== 'all' && targetNote.targetUserId !== 'self'
                ? targetNote.targetUserId
                : undefined,
            ].filter(Boolean) as string[]
          )
        );

        const noteSnippet =
          targetNote.content.length > 50 ? `${targetNote.content.slice(0, 50)}...` : targetNote.content;

        if (targetRecipientIds.length > 0) {
          await OneSignalService.sendPushNotification({
            title: '❌ İş Emri Reddedildi!',
            message: `${adminName}, "${noteSnippet}" iş emrini reddetti. Gerekçe: ${trimmedReason}`,
            targetMode: 'custom',
            targetUserIds: targetRecipientIds,
            excludeUserIds: user?.id ? [user.id] : [],
            companyCode: (user?.companyCode || compCode || 'POLATLAR').toUpperCase(),
            url: 'https://saha-takip-beige.vercel.app/?tab=notes&filter=rejected',
            collapseId: `note_rej_${id}`,
          });
        }
      } catch (pushErr) {
        console.warn('OneSignal rejectNote push error:', pushErr);
      }
    })();
  };

  // Bulk: Admin approves multiple work orders in one atomic batch
  const approveMultipleNotes = async (ids: string[]) => {
    if (!isUserAdmin(user)) {
      alert('Yalnızca yöneticiler iş emirlerini onaylayabilir.');
      return;
    }
    if (!ids || ids.length === 0) return;

    const currentNotes = allNotesRef.current;
    const targetSet = new Set(ids);
    const approvedAt = Date.now();
    const adminName = user?.name || user?.username || 'Yönetici';

    const updatedNotesList: GeneralNote[] = [];
    const newNotes = currentNotes.map((n) => {
      if (targetSet.has(n.id) && n.status !== 'approved') {
        const updated: GeneralNote = {
          ...n,
          status: 'approved' as const,
          completedAt: n.completedAt || approvedAt,
          completedBy: n.completedBy || user?.id,
          completedByName: n.completedByName || adminName,
          approvedAt,
          approvedBy: user?.id,
          approvedByName: adminName,
        };
        updatedNotesList.push(updated);
        return updated;
      }
      return n;
    });

    if (updatedNotesList.length === 0) return;

    allNotesRef.current = newNotes;
    setAllNotes(newNotes);

    if (user?.id) {
      const compCode = (user.companyCode || 'POLATLAR').trim().toUpperCase();
      const seenApprovals = getStoredSet(SEEN_APPROVAL_NOTES_KEY(user.id, compCode));
      updatedNotesList.forEach((n) => seenApprovals.add(`${n.id}_approved_${approvedAt}`));
      saveStoredSet(SEEN_APPROVAL_NOTES_KEY(user.id, compCode), seenApprovals);
    }

    // Background atomic batch persistence (non-blocking)
    StorageService.saveMultipleNotes(updatedNotesList).catch((err) => {
      console.warn('saveMultipleNotes approve error:', err);
    });

    // Notify all affected staff in background
    (async () => {
      try {
        const allRecipients = new Set<string>();
        updatedNotesList.forEach((n) => {
          if (n.completedBy) allRecipients.add(n.completedBy);
          if (Array.isArray(n.targetUserIds)) n.targetUserIds.forEach((uid) => allRecipients.add(uid));
          if (n.targetUserId && n.targetUserId !== 'all' && n.targetUserId !== 'self') {
            allRecipients.add(n.targetUserId);
          }
        });

        const recipientList = Array.from(allRecipients);
        if (recipientList.length > 0) {
          await OneSignalService.sendPushNotification({
            title: '✅ İş Emirleri Onaylandı!',
            message: `${adminName}, ${updatedNotesList.length} adet iş emrinizi başarıyla onayladı.`,
            targetMode: 'custom',
            targetUserIds: recipientList,
            excludeUserIds: user?.id ? [user.id] : [],
            companyCode: (user?.companyCode || compCode || 'POLATLAR').toUpperCase(),
            url: 'https://saha-takip-beige.vercel.app/?tab=notes&filter=approved',
            collapseId: `bulk_app_${approvedAt}`,
          });
        }
      } catch (pushErr) {
        console.warn('OneSignal approveMultipleNotes push error:', pushErr);
      }
    })();
  };

  // Bulk: Staff completes and submits multiple work orders for approval in one atomic batch
  const completeMultipleNotes = async (ids: string[], completionNote?: string) => {
    if (!ids || ids.length === 0) return;

    const currentNotes = allNotesRef.current;
    const targetSet = new Set(ids);
    const completedAt = Date.now();
    const staffName = user?.name || user?.username || 'Saha Personeli';
    const trimmedNote = completionNote?.trim() || undefined;

    const updatedNotesList: GeneralNote[] = [];
    const newNotes = currentNotes.map((n) => {
      if (targetSet.has(n.id) && n.status !== 'pending_approval' && n.status !== 'approved') {
        const updated: GeneralNote = {
          ...n,
          status: 'pending_approval' as const,
          completedAt,
          completedBy: user?.id,
          completedByName: staffName,
          completionNote: trimmedNote,
          rejectedAt: undefined,
          rejectedBy: undefined,
          rejectedByName: undefined,
          rejectionReason: undefined,
        };
        updatedNotesList.push(updated);
        return updated;
      }
      return n;
    });

    if (updatedNotesList.length === 0) return;

    allNotesRef.current = newNotes;
    setAllNotes(newNotes);

    if (user?.id) {
      const compCode = (user.companyCode || 'POLATLAR').trim().toUpperCase();
      const seenCompleted = getStoredSet(SEEN_COMPLETED_NOTES_KEY(user.id, compCode));
      updatedNotesList.forEach((n) => seenCompleted.add(`${n.id}_${completedAt}`));
      saveStoredSet(SEEN_COMPLETED_NOTES_KEY(user.id, compCode), seenCompleted);
    }

    // Background atomic batch persistence (non-blocking)
    StorageService.saveMultipleNotes(updatedNotesList).catch((err) => {
      console.warn('saveMultipleNotes complete error:', err);
    });

    // Notify Admins in background
    (async () => {
      try {
        const activeComp = (user?.companyCode || compCode || 'POLATLAR').trim().toUpperCase();
        let adminIds = getCompanyAdminIds(activeComp);
        if (adminIds.length === 0) {
          try {
            const cloudUsers = await UserService.fetchUsersFromCloud();
            adminIds = cloudUsers
              .filter((u) => (u.companyCode || 'POLATLAR').trim().toUpperCase() === activeComp && (u.role === 'admin' || isUserAdmin(u)))
              .map((u) => u.id);
          } catch {}
        }
        if (adminIds.length === 0 && activeComp === 'POLATLAR') adminIds = ['admin-1'];

        const noteExplanation = trimmedNote ? `\nAçıklama: ${trimmedNote}` : '';
        await OneSignalService.sendPushNotification({
          title: '📋 Toplu İş Emri Tamamlandı (Onay Bekliyor)',
          message: `${staffName}, ${updatedNotesList.length} adet iş emrini tamamladı.${noteExplanation}`,
          targetMode: 'admin',
          targetUserIds: adminIds,
          excludeUserIds: user?.id ? [user.id] : [],
          companyCode: activeComp,
          url: 'https://saha-takip-beige.vercel.app/?tab=notes&filter=pending',
          collapseId: `bulk_comp_${completedAt}`,
        });
      } catch (pushErr) {
        console.warn('OneSignal completeMultipleNotes push error:', pushErr);
      }
    })();
  };

  // Admin marks approved work order as processed into the company system (Sisteme İşlendi)
  const processNote = async (id: string) => {
    if (!isUserAdmin(user)) {
      alert('Yalnızca yöneticiler iş emirlerini sisteme işlendi olarak işaretleyebilir.');
      return;
    }

    const currentNotes = allNotesRef.current;
    const targetNote = currentNotes.find((n) => n.id === id);
    if (!targetNote || targetNote.status === 'processed') return;

    const processedAt = Date.now();
    const adminName = user?.name || user?.username || 'Yönetici';

    const updatedNote: GeneralNote = {
      ...targetNote,
      status: 'processed' as const,
      processedAt,
      processedBy: user?.id,
      processedByName: adminName,
    };

    const newNotes = currentNotes.map((n) => (n.id === id ? updatedNote : n));
    allNotesRef.current = newNotes;
    setAllNotes(newNotes);

    // Background atomic persistence
    StorageService.saveSingleNote(updatedNote).catch((err) => {
      console.warn('saveSingleNote processNote error:', err);
    });
  };

  // Revert back from processed to approved
  const unprocessNote = async (id: string) => {
    if (!isUserAdmin(user)) {
      alert('Yalnızca yöneticiler bu işlemi yapabilir.');
      return;
    }

    const currentNotes = allNotesRef.current;
    const targetNote = currentNotes.find((n) => n.id === id);
    if (!targetNote || targetNote.status !== 'processed') return;

    const updatedNote: GeneralNote = {
      ...targetNote,
      status: 'approved' as const,
      processedAt: undefined,
      processedBy: undefined,
      processedByName: undefined,
    };

    const newNotes = currentNotes.map((n) => (n.id === id ? updatedNote : n));
    allNotesRef.current = newNotes;
    setAllNotes(newNotes);

    StorageService.saveSingleNote(updatedNote).catch((err) => {
      console.warn('saveSingleNote unprocessNote error:', err);
    });
  };

  // Bulk: Admin marks multiple approved work orders as processed in one batch
  const processMultipleNotes = async (ids: string[]) => {
    if (!isUserAdmin(user)) {
      alert('Yalnızca yöneticiler iş emirlerini sisteme işlendi olarak işaretleyebilir.');
      return;
    }
    if (!ids || ids.length === 0) return;

    const currentNotes = allNotesRef.current;
    const targetSet = new Set(ids);
    const processedAt = Date.now();
    const adminName = user?.name || user?.username || 'Yönetici';

    const updatedNotesList: GeneralNote[] = [];
    const newNotes = currentNotes.map((n) => {
      if (targetSet.has(n.id) && n.status !== 'processed') {
        const updated: GeneralNote = {
          ...n,
          status: 'processed' as const,
          processedAt,
          processedBy: user?.id,
          processedByName: adminName,
        };
        updatedNotesList.push(updated);
        return updated;
      }
      return n;
    });

    allNotesRef.current = newNotes;
    setAllNotes(newNotes);

    StorageService.saveMultipleNotes(updatedNotesList).catch((err) => {
      console.warn('processMultipleNotes error:', err);
    });
  };

  // Mark work order as acknowledged/read by staff
  const markNoteAsRead = async (id: string) => {
    if (!user?.id) return;
    const currentNotes = allNotesRef.current;
    const targetNote = currentNotes.find((n) => n.id === id);
    if (!targetNote) return;

    const currentRead = targetNote.readBy || [];
    if (currentRead.includes(user.id)) return;

    recentLocalNoteEditsRef.current.set(id, Date.now());
    const updatedNote: GeneralNote = {
      ...targetNote,
      readBy: [...currentRead, user.id],
    };

    const newNotes = currentNotes.map((n) => (n.id === id ? updatedNote : n));
    allNotesRef.current = newNotes;
    setAllNotes(newNotes);

    StorageService.appendNoteReadBy(id, user.id).catch((err) => {
      console.warn('appendNoteReadBy error:', err);
    });
  };

  // Update used materials for a work order
  const updateNoteMaterials = async (id: string, usedMaterials: string) => {
    const currentNotes = allNotesRef.current;
    const targetNote = currentNotes.find((n) => n.id === id);
    if (!targetNote) return;

    const trimmed = usedMaterials.trim();
    const nextMaterials = trimmed.length > 0 ? trimmed : undefined;
    recentLocalNoteEditsRef.current.set(id, Date.now());
    const updatedNote: GeneralNote = {
      ...targetNote,
      usedMaterials: nextMaterials,
    };

    const newNotes = currentNotes.map((n) => (n.id === id ? updatedNote : n));
    allNotesRef.current = newNotes;
    setAllNotes(newNotes);

    StorageService.saveNoteMaterials(id, nextMaterials).catch((err) => {
      console.warn('saveNoteMaterials error:', err);
    });
  };

  // Admin Reminder / Directive Management
  const addAdminReminder = async (data: {
    title: string;
    content: string;
    category?: AdminReminderCategory;
    isPinned?: boolean;
    photos?: string[];
    sendPush?: boolean;
  }) => {
    if (!data.title.trim() || !data.content.trim()) return;

    const newReminder: AdminReminder = {
      id: generateId(),
      title: data.title.trim(),
      content: data.content.trim(),
      category: data.category || 'general',
      isPinned: data.isPinned || false,
      photos: data.photos || [],
      createdAt: Date.now(),
      createdBy: user?.id,
      createdByName: user?.name || user?.username || 'Yönetici',
      readBy: user?.id ? [user.id] : [],
    };

    const updated = [newReminder, ...adminReminders];
    setAdminReminders(updated);
    await StorageService.saveAdminReminders(updated);

    // Mark as seen on creator's own device immediately
    if (user?.id) {
      const compCode = (user.companyCode || 'POLATLAR').trim().toUpperCase();
      const seenReminders = getStoredSet(SEEN_ADMIN_REMINDERS_KEY(user.id, compCode));
      seenReminders.add(newReminder.id);
      saveStoredSet(SEEN_ADMIN_REMINDERS_KEY(user.id, compCode), seenReminders);
    }

    if (data.sendPush !== false) {
      const compCode = (user?.companyCode || 'POLATLAR').trim().toUpperCase();
      const creator = newReminder.createdByName || 'Yönetici';
      // Send push notification to all personnel
      OneSignalService.sendPushNotification({
        title: `📢 Yeni Yönetici Talimatı: ${newReminder.title}`,
        message: `${creator}: "${newReminder.content.slice(0, 100)}"`,
        targetMode: 'all',
        excludeUserIds: user?.id ? [user.id] : [],
        companyCode: compCode,
        url: 'https://saha-takip-beige.vercel.app/?tab=reminders',
        collapseId: `admin_rem_${newReminder.id}`,
      }).catch((err) => console.warn('OneSignal push error:', err));
    }
  };

  const updateAdminReminder = async (id: string, updates: Partial<AdminReminder>) => {
    const updated = adminReminders.map((r) =>
      r.id === id ? { ...r, ...updates, updatedAt: Date.now() } : r
    );
    setAdminReminders(updated);
    await StorageService.saveAdminReminders(updated);
  };

  const deleteAdminReminder = async (id: string) => {
    const updated = adminReminders.filter((r) => r.id !== id);
    setAdminReminders(updated);
    await StorageService.saveAdminReminders(updated);
  };

  const markReminderAsRead = async (id: string) => {
    if (!user?.id) return;
    const targetReminder = adminReminders.find((r) => r.id === id);
    if (!targetReminder) return;

    const currentRead = targetReminder.readBy || [];
    if (currentRead.includes(user.id)) return;

    const updated = adminReminders.map((r) => {
      if (r.id === id) {
        return { ...r, readBy: [...currentRead, user.id] };
      }
      return r;
    });
    setAdminReminders(updated);
    await StorageService.saveAdminReminders(updated);

    // Send read confirmation to the creator of the reminder
    if (targetReminder.createdBy && targetReminder.createdBy !== user.id) {
      const readerName = user.name || user.username || 'Bir personel';
      const compCode = (user.companyCode || 'POLATLAR').trim().toUpperCase();
      const title = `👁️ Talimat Okundu: ${targetReminder.title}`;
      const message = `${readerName}, "${targetReminder.title}" talimatınızı okudu ve onayladı.`;

      OneSignalService.sendPushNotification({
        title,
        message,
        targetMode: 'custom',
        targetUserIds: [targetReminder.createdBy],
        companyCode: compCode,
        url: 'https://saha-takip-beige.vercel.app/?tab=reminders',
        collapseId: `rem_read_${id}_${user.id}`,
      }).catch((err) => console.warn('OneSignal read push error:', err));
    }
  };

  // Add return / warranty item
  const addReturnWarrantyItem = async (
    itemData: Omit<ReturnWarrantyItem, 'id' | 'createdAt' | 'createdBy' | 'createdByName'>
  ) => {
    const newItem: ReturnWarrantyItem = {
      ...itemData,
      id: generateId(),
      createdAt: Date.now(),
      createdBy: user?.id,
      createdByName: user?.name || user?.username || 'Yetkili',
    };

    // If warranty, schedule hardware push alert via OneSignal at 20 days exact timestamp
    if (newItem.type === 'warranty' && newItem.reminderActive && newItem.reminderDate) {
      OneSignalService.sendPushNotification({
        title: `🛡️ Garanti Takibi (20 Gün): ${newItem.companyName}`,
        message: `${newItem.companyName} firmasına gönderilen garanti ürününün 20 günü doldu. Lütfen son durumunu sorgulayın.`,
        targetMode: 'all',
        companyCode: (user?.companyCode || compCode || 'POLATLAR').toUpperCase(),
        url: 'https://saha-takip-beige.vercel.app/?tab=returns',
        sendAfter: new Date(newItem.reminderDate).toISOString(),
        collapseId: `war_rem_${newItem.id}`,
      }).catch((err) => console.warn('OneSignal warranty reminder push error:', err));
    }

    const updated = [newItem, ...returnWarrantyItems];
    setReturnWarrantyItems(updated);
    await StorageService.saveReturnWarrantyItems(updated);
  };

  // Update return / warranty item
  const updateReturnWarrantyItem = async (id: string, updates: Partial<ReturnWarrantyItem>) => {
    const existingItem = returnWarrantyItems.find((item) => item.id === id);
    const isNowCompleted = updates.status === 'completed' && existingItem?.status !== 'completed';

    const finalUpdates: Partial<ReturnWarrantyItem> = { ...updates };
    if (isNowCompleted) {
      finalUpdates.completedAt = Date.now();
      finalUpdates.completedBy = user?.id;
      finalUpdates.completedByName = user?.name || user?.username || 'Yetkili';
    } else if (updates.status === 'pending' && existingItem?.status === 'completed') {
      finalUpdates.completedAt = undefined;
      finalUpdates.completedBy = undefined;
      finalUpdates.completedByName = undefined;
    }

    const updated = returnWarrantyItems.map((item) =>
      item.id === id ? { ...item, ...finalUpdates } : item
    );
    setReturnWarrantyItems(updated);
    await StorageService.saveReturnWarrantyItems(updated);

    // If marked as completed ("Ürün Döndü"), notify all Admins immediately!
    if (isNowCompleted && existingItem) {
      const compCode = (user?.companyCode || 'POLATLAR').trim().toUpperCase();

      // Mark as seen on current user's device immediately to avoid duplicate in-app toast
      if (user?.id) {
        const seenCompleted = getStoredSet(SEEN_COMPLETED_RETURNS_KEY(user.id, compCode));
        if (finalUpdates.completedAt) {
          seenCompleted.add(`${id}_${finalUpdates.completedAt}`);
          firedInAppAlertsRef.current.add(`ret_comp_${id}_${finalUpdates.completedAt}`);
        }
        saveStoredSet(SEEN_COMPLETED_RETURNS_KEY(user.id, compCode), seenCompleted);
      }

      const updaterName = user?.name || user?.username || 'Yetkili';
      const typeLabel = existingItem.type === 'warranty' ? 'Garanti' : 'İade';
      const cariText = existingItem.cariName ? `[${existingItem.cariName}] ` : '';
      const serialText = existingItem.serialNumber ? ` (Seri No: ${existingItem.serialNumber})` : '';
      const trackingText = existingItem.trackingCode ? ` (Takip No: ${existingItem.trackingCode})` : '';

      const title = `📦 ${typeLabel} Ürünü Geri Döndü!`;
      const message = `${updaterName}, ${cariText}${existingItem.companyName} firmasına gönderilen ${typeLabel.toLowerCase()} ürününü "Geri Döndü" olarak işaretledi.${serialText || trackingText}`;

      // 1. OneSignal hardware push notification directly to all Admins (non-blocking)
      OneSignalService.sendPushNotification({
        title,
        message,
        targetMode: 'admin',
        targetUserIds: getCompanyAdminIds(compCode),
        excludeUserIds: user?.id ? [user.id] : [],
        companyCode: compCode,
        url: 'https://saha-takip-beige.vercel.app/?tab=returns',
        collapseId: `ret_comp_${id}`,
      }).catch((err) => console.warn('OneSignal return completed push error:', err));

      // 2. In-App Toast for current user if admin
      if (isUserAdmin(user)) {
        showUniqueToast(`ret_comp_${id}_${finalUpdates.completedAt}`, { title, body: message, tab: 'returns' });
      }
    }
  };

  // Delete return / warranty item
  const deleteReturnWarrantyItem = async (id: string) => {
    const updated = returnWarrantyItems.filter((item) => item.id !== id);
    setReturnWarrantyItems(updated);
    await StorageService.saveReturnWarrantyItems(updated);
  };

  // Add service record (bilgilendirme amaçlı servis kaydı)
  const addService = async (
    serviceData: Omit<ServiceItem, 'id' | 'createdAt' | 'createdBy' | 'createdByName'>
  ) => {
    const createdAt = Date.now();
    const staffName = user?.name || user?.username || 'Saha Personeli';

    const newService: ServiceItem = {
      ...serviceData,
      photos: Array.isArray(serviceData.photos) ? [...serviceData.photos] : [],
      id: generateId(),
      createdAt,
      createdBy: user?.id,
      createdByName: staffName,
      status: 'approved',
    };

    // Mark as seen on creator's device immediately
    if (user?.id) {
      const compCode = (user.companyCode || 'POLATLAR').trim().toUpperCase();
      const seenServices = getStoredSet(SEEN_SERVICES_KEY(user.id, compCode));
      seenServices.add(newService.id);
      firedInAppAlertsRef.current.add(`srv_new_${newService.id}`);
      saveStoredSet(SEEN_SERVICES_KEY(user.id, compCode), seenServices);
    }

    // 1. Instant optimistic state update so ServiceCard renders photos immediately at 0ms
    const updated = [newService, ...allServicesRef.current];
    allServicesRef.current = updated;
    setAllServices(updated);

    // 2. Atomic background persistence (merges into live Slot 3 without clobbering other devices' photos)
    StorageService.saveSingleService(newService, { allowEmptyPhotos: true }).catch((err) => {
      console.warn('saveSingleService add error:', err);
    });

    // 3. Send hardware push notification directly to all Admins' active devices (non-blocking in background)
    (async () => {
      try {
        const activeComp = (user?.companyCode || 'POLATLAR').trim().toUpperCase();
        let adminIds = getCompanyAdminIds(activeComp);
        if (adminIds.length === 0) {
          try {
            const cloudUsers = await UserService.fetchUsersFromCloud();
            adminIds = cloudUsers
              .filter((u) => (u.companyCode || 'POLATLAR').trim().toUpperCase() === activeComp && (u.role === 'admin' || isUserAdmin(u)))
              .map((u) => u.id);
          } catch {
            // ignore
          }
        }
        if (adminIds.length === 0 && activeComp === 'POLATLAR') {
          adminIds = ['admin-1'];
        }

        const locText = newService.location ? ` (${newService.location})` : '';
        const cariText = newService.cariName ? `[${newService.cariName}] ` : '';

        await OneSignalService.sendPushNotification({
          title: '🔧 Yeni Servis Kaydı',
          message: `${staffName}, ${cariText}"${newService.companyName}"${locText} için yeni servis ekledi: ${newService.workDone.slice(0, 80)}`,
          targetMode: 'admin',
          targetUserIds: adminIds,
          excludeUserIds: user?.id ? [user.id] : [],
          companyCode: activeComp,
          url: 'https://saha-takip-beige.vercel.app/?tab=services',
          collapseId: `srv_new_${newService.id}`,
        });
      } catch (err) {
        console.warn('OneSignal new service push error:', err);
      }
    })();
  };

  // Update service record (guarded: admin or creator only)
  const updateService = async (id: string, updates: Partial<ServiceItem>) => {
    const currentServices = allServicesRef.current;
    const target = currentServices.find((s) => s.id === id);
    if (!target) return;
    if (!isUserAdmin(user) && target.createdBy !== user?.id) {
      alert('Bu servis kaydını düzenleme yetkiniz bulunmuyor.');
      return;
    }

    const updatedItem: ServiceItem = {
      ...target,
      ...updates,
      photos: updates.photos !== undefined ? [...updates.photos] : target.photos || [],
    };

    const updated = currentServices.map((item) => (item.id === id ? updatedItem : item));
    allServicesRef.current = updated;
    setAllServices(updated);

    StorageService.saveSingleService(updatedItem, {
      allowEmptyPhotos: updates.photos !== undefined,
    }).catch((err) => {
      console.warn('saveSingleService update error:', err);
    });
  };

  // Delete service record
  const deleteService = async (id: string) => {
    const currentServices = allServicesRef.current;
    const target = currentServices.find((s) => s.id === id);
    if (target && !isUserAdmin(user) && target.createdBy !== user?.id) {
      alert('Bu servis kaydını silme yetkiniz bulunmuyor.');
      return;
    }
    const updated = currentServices.filter((s) => s.id !== id);
    allServicesRef.current = updated;
    setAllServices(updated);
    await StorageService.deleteService(id);
  };

  const completeService = async (_id: string, _completionNote?: string, _completionPhotos?: string[]) => {};
  const approveService = async (_id: string) => {};
  const rejectService = async (_id: string, _reason?: string) => {};

  // Import backup data (merges / replaces)
  const importBackupData = async (backupData: BackupData) => {
    if (backupData.locations && Array.isArray(backupData.locations)) {
      await saveLocations(backupData.locations);
    }
    if (backupData.standardTasks && Array.isArray(backupData.standardTasks)) {
      await saveStandardTasks(backupData.standardTasks);
    }
    if (backupData.notes && Array.isArray(backupData.notes)) {
      await saveNotes(backupData.notes);
    }
    if (backupData.returnWarrantyItems && Array.isArray(backupData.returnWarrantyItems)) {
      setReturnWarrantyItems(backupData.returnWarrantyItems);
      await StorageService.saveReturnWarrantyItems(backupData.returnWarrantyItems);
    }
    if (backupData.services && Array.isArray(backupData.services)) {
      await saveServices(backupData.services);
    }
    if (backupData.workplaceLocation) {
      setWorkplaceLocation(backupData.workplaceLocation);
      await StorageService.saveWorkplaceLocation(backupData.workplaceLocation);
    }
    if (backupData.attendanceRecords && Array.isArray(backupData.attendanceRecords)) {
      setAttendanceRecords(backupData.attendanceRecords);
      await StorageService.saveAttendanceRecords(backupData.attendanceRecords, { forceOverwrite: true });
    }
  };

  // Update workplace location (Admin only)
  const updateWorkplaceLocation = async (
    address: string,
    latitude: number,
    longitude: number,
    radiusMeters = 20,
    altLatitude?: number,
    altLongitude?: number
  ) => {
    let resolvedAltLat = altLatitude;
    let resolvedAltLon = altLongitude;

    // Eğer yönetici aynı binada (3m - 65m mesafe içinde) farklı bir cihazdan (örn. iPhone vs Android veya Wi-Fi vs GPS)
    // yerinde konum güncelliyorsa, önceki koordinatı ikincil bina çapası olarak koru ki her iki cihaz türü de %100 20m içinde görünsün!
    if (
      (resolvedAltLat === undefined || resolvedAltLon === undefined) &&
      workplaceLocation?.latitude &&
      workplaceLocation?.longitude
    ) {
      const prevDist = LocationService.calculateDistance(
        latitude,
        longitude,
        workplaceLocation.latitude,
        workplaceLocation.longitude
      );
      if (prevDist >= 3 && prevDist <= 65) {
        resolvedAltLat = workplaceLocation.latitude;
        resolvedAltLon = workplaceLocation.longitude;
      } else if (workplaceLocation.altLatitude && workplaceLocation.altLongitude) {
        const prevAltDist = LocationService.calculateDistance(
          latitude,
          longitude,
          workplaceLocation.altLatitude,
          workplaceLocation.altLongitude
        );
        if (prevAltDist >= 3 && prevAltDist <= 65) {
          resolvedAltLat = workplaceLocation.altLatitude;
          resolvedAltLon = workplaceLocation.altLongitude;
        }
      }
    }

    const loc: WorkplaceLocation = {
      ...(workplaceLocation || {}),
      address: address.trim(),
      latitude,
      longitude,
      altLatitude: resolvedAltLat,
      altLongitude: resolvedAltLon,
      radiusMeters,
      updatedAt: Date.now(),
      updatedBy: user?.id,
      updatedByName: user?.name,
    };
    setWorkplaceLocation(loc);
    await StorageService.saveWorkplaceLocation(loc);
  };

  // Branch CRUD operations
  const addBranch = async (
    branchData: Omit<Branch, 'id' | 'createdAt' | 'updatedAt'> & { companyCode?: string }
  ): Promise<Branch> => {
    if (!canUserAddBranch(user)) {
      alert('Şube ekleme yetkisi sadece ve sadece POLATLAR firmasının yöneticileri olan admin ve murat kullanıcılarına aittir.');
      throw new Error('Unauthorized');
    }

    const currentCompCode = (viewingCompany?.code || company?.code || user?.companyCode || compCode || 'POLATLAR').trim().toUpperCase();
    const targetCompCode = (branchData.companyCode || currentCompCode).trim().toUpperCase();

    const newBranch: Branch = {
      id: generateId(),
      companyCode: targetCompCode,
      name: branchData.name.trim(),
      address: branchData.address.trim(),
      latitude: branchData.latitude,
      longitude: branchData.longitude,
      radiusMeters: branchData.radiusMeters || 20,
      phone: branchData.phone?.trim() || undefined,
      assignedUserIds: branchData.assignedUserIds || [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    if (targetCompCode === currentCompCode) {
      const updated = [newBranch, ...branches];
      setBranches(updated);
      await StorageService.saveBranches(updated);
      await StorageService.saveBranchesForCompany(targetCompCode, updated);
    } else {
      // Save directly to the target company's cloud slot 14
      const targetExisting = await StorageService.getBranchesForCompany(targetCompCode);
      const targetUpdated = [newBranch, ...targetExisting];
      await StorageService.saveBranchesForCompany(targetCompCode, targetUpdated);
      alert(`"${targetCompCode}" firmasına "${newBranch.name}" şubesi başarıyla eklendi ve buluta kaydedildi.`);
    }

    return newBranch;
  };

  const updateBranch = async (
    id: string,
    updates: Partial<Branch> & { companyCode?: string },
    targetCompanyCode?: string
  ) => {
    const isAdmin = isUserAdmin(user);
    if (!isAdmin && !canUserAddBranch(user)) {
      alert('Şube düzenleme yetkisi sadece yöneticilere aittir.');
      return;
    }
    const currentCompCode = (viewingCompany?.code || company?.code || user?.companyCode || compCode || 'POLATLAR').trim().toUpperCase();
    const targetBranch = branches.find((b) => b.id === id);
    const branchCompCode = (
      targetCompanyCode ||
      updates.companyCode ||
      targetBranch?.companyCode ||
      currentCompCode
    ).trim().toUpperCase();

    const enrichBranchUpdateWithAlt = (existing: Branch, patch: Partial<Branch>): Branch => {
      let nextAltLat = patch.altLatitude ?? existing.altLatitude;
      let nextAltLon = patch.altLongitude ?? existing.altLongitude;
      if (
        patch.latitude !== undefined &&
        patch.longitude !== undefined &&
        patch.altLatitude === undefined &&
        existing.latitude &&
        existing.longitude
      ) {
        const d = LocationService.calculateDistance(
          patch.latitude,
          patch.longitude,
          existing.latitude,
          existing.longitude
        );
        if (d >= 3 && d <= 65) {
          nextAltLat = existing.latitude;
          nextAltLon = existing.longitude;
        }
      }
      return {
        ...existing,
        ...patch,
        altLatitude: nextAltLat,
        altLongitude: nextAltLon,
        updatedAt: Date.now(),
      };
    };

    if (branchCompCode === currentCompCode) {
      const updated = branches.map((b) =>
        b.id === id ? enrichBranchUpdateWithAlt(b, updates) : b
      );
      setBranches(updated);
      await StorageService.saveBranches(updated);
      await StorageService.saveBranchesForCompany(branchCompCode, updated);
    } else {
      const targetExisting = await StorageService.getBranchesForCompany(branchCompCode);
      const isExistingInTarget = targetExisting.some((b) => b.id === id);
      let targetUpdated: Branch[];
      if (isExistingInTarget) {
        targetUpdated = targetExisting.map((b) =>
          b.id === id ? enrichBranchUpdateWithAlt(b, updates) : b
        );
      } else {
        targetUpdated = [
          ...targetExisting,
          { id, companyCode: branchCompCode, ...updates, updatedAt: Date.now() } as Branch,
        ];
      }
      await StorageService.saveBranchesForCompany(branchCompCode, targetUpdated);
    }
  };

  const deleteBranch = async (id: string, targetCompanyCode?: string) => {
    if (!canUserAddBranch(user)) {
      alert('Şube silme yetkisi sadece POLATLAR firmasının yöneticilerine aittir.');
      return;
    }
    const currentCompCode = (viewingCompany?.code || company?.code || user?.companyCode || compCode || 'POLATLAR').trim().toUpperCase();
    const targetBranch = branches.find((b) => b.id === id);
    const branchCompCode = (targetCompanyCode || targetBranch?.companyCode || currentCompCode).trim().toUpperCase();

    if (branchCompCode === currentCompCode) {
      const updated = branches.filter((b) => b.id !== id);
      setBranches(updated);
      await StorageService.saveBranches(updated);
      await StorageService.saveBranchesForCompany(branchCompCode, updated);
    } else {
      const targetExisting = await StorageService.getBranchesForCompany(branchCompCode);
      const targetUpdated = targetExisting.filter((b) => b.id !== id);
      await StorageService.saveBranchesForCompany(branchCompCode, targetUpdated);
    }
  };

  const assignStaffToBranch = async (branchId: string, userIds: string[], targetCompanyCode?: string) => {
    const currentCompCode = (viewingCompany?.code || company?.code || user?.companyCode || compCode || 'POLATLAR').trim().toUpperCase();
    let branchCompCode = targetCompanyCode ? targetCompanyCode.trim().toUpperCase() : currentCompCode;

    if (!targetCompanyCode) {
      const foundInCurrent = branches.find((b) => b.id === branchId);
      if (foundInCurrent?.companyCode) {
        branchCompCode = foundInCurrent.companyCode.trim().toUpperCase();
      }
    }

    if (branchCompCode === currentCompCode) {
      const updated = branches.map((b) => {
        if (b.id === branchId) {
          return { ...b, assignedUserIds: userIds, updatedAt: Date.now() };
        } else {
          return {
            ...b,
            assignedUserIds: (b.assignedUserIds || []).filter((uid) => !userIds.includes(uid)),
            updatedAt: Date.now(),
          };
        }
      });
      setBranches(updated);
      await StorageService.saveBranches(updated);
    } else {
      const targetExisting = await StorageService.getBranchesForCompany(branchCompCode);
      const targetUpdated = targetExisting.map((b) => {
        if (b.id === branchId) {
          return { ...b, assignedUserIds: userIds, updatedAt: Date.now() };
        } else {
          return {
            ...b,
            assignedUserIds: (b.assignedUserIds || []).filter((uid) => !userIds.includes(uid)),
            updatedAt: Date.now(),
          };
        }
      });
      await StorageService.saveBranchesForCompany(branchCompCode, targetUpdated);
    }
  };

  const updateBranchBreakMinutes = async (branchId: string, maxBreakMinutes: number) => {
    const updatedBranches = branches.map((b) =>
      b.id === branchId ? { ...b, maxBreakMinutes, updatedAt: Date.now() } : b
    );
    setBranches(updatedBranches);
    await StorageService.saveBranches(updatedBranches);
  };

  const updateWorkplaceBreakMinutes = async (maxBreakMinutes: number) => {
    const currentLoc = workplaceLocation || {
      address: 'Genel Merkez / İş Yeri',
      latitude: 0,
      longitude: 0,
      radiusMeters: 20,
      updatedAt: Date.now(),
    };
    const updated: WorkplaceLocation = {
      ...currentLoc,
      maxBreakMinutes,
      updatedAt: Date.now(),
      updatedBy: user?.id,
      updatedByName: user?.name,
    };
    setWorkplaceLocation(updated);
    await StorageService.saveWorkplaceLocation(updated);
  };

  const updateWorkplaceOutsideCheckInPolicy = async (blockOutsideCheckIn: boolean) => {
    const currentLoc = workplaceLocation || {
      address: 'Genel Merkez / İş Yeri',
      latitude: 0,
      longitude: 0,
      radiusMeters: 20,
      updatedAt: Date.now(),
    };
    const updated: WorkplaceLocation = {
      ...currentLoc,
      blockOutsideCheckIn,
      updatedAt: Date.now(),
      updatedBy: user?.id,
      updatedByName: user?.name,
    };
    setWorkplaceLocation(updated);
    await StorageService.saveWorkplaceLocation(updated);
  };

  const createShift = async (
    shiftData: Omit<ShiftDefinition, 'id' | 'createdAt' | 'updatedAt' | 'companyCode'> & { companyCode?: string }
  ): Promise<ShiftDefinition> => {
    const newShift: ShiftDefinition = {
      ...shiftData,
      id: generateId(),
      companyCode: shiftData.companyCode || compCode,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const updatedShifts = [...shifts, newShift];
    setShifts(updatedShifts);
    await StorageService.saveShiftData({
      definitions: updatedShifts,
      assignments: shiftAssignments,
    });
    return newShift;
  };

  const clearScheduledShiftBackupsForUsers = (targetUserIds: string[]) => {
    if (!targetUserIds || targetUserIds.length === 0) return;
    const uidSet = new Set(targetUserIds);
    setAttendanceRecords((prev) => {
      let mutated = false;
      const next = prev.map((r) => {
        if (
          r &&
          uidSet.has(r.userId) &&
          !r.checkOutTime &&
          r.status !== 'completed' &&
          (r.shiftCheckout5mNotificationId ||
            r.shiftCheckoutStaffNotificationId ||
            r.shiftCheckout10mNotificationId)
        ) {
          ShiftReminderService.cancelShiftCheckoutReminders(r, compCode);
          mutated = true;
          return {
            ...r,
            shiftCheckout5mNotificationId: undefined,
            shiftCheckoutStaffNotificationId: undefined,
            shiftCheckout10mNotificationId: undefined,
          };
        }
        return r;
      });
      if (mutated) {
        StorageService.saveAttendanceRecordsLocal(next).catch(() => {});
        FastActionAgent.enqueueAttendanceSync(compCode, next);
      }
      return mutated ? next : prev;
    });
  };

  const updateShift = async (id: string, updates: Partial<ShiftDefinition>): Promise<void> => {
    const updatedShifts = shifts.map((s) =>
      s.id === id ? { ...s, ...updates, updatedAt: Date.now() } : s
    );
    setShifts(updatedShifts);
    const affectedUserIds: string[] = [];
    const updatedAssignments = shiftAssignments.map((a) => {
      if (a.shiftId === id) {
        affectedUserIds.push(a.userId);
        return {
          ...a,
          shiftName: updates.name || a.shiftName,
          startTime: updates.startTime || a.startTime,
          endTime: updates.endTime || a.endTime,
          updatedAt: Date.now(),
        };
      }
      return a;
    });
    setShiftAssignments(updatedAssignments);
    if (affectedUserIds.length > 0) {
      clearScheduledShiftBackupsForUsers(affectedUserIds);
      ShiftReminderService.resetShiftAlertsForUsers(affectedUserIds, undefined, compCode);
    }
    await StorageService.saveShiftData({
      definitions: updatedShifts,
      assignments: updatedAssignments,
    });
  };

  const deleteShift = async (id: string): Promise<void> => {
    const removedUserIds = shiftAssignments.filter((a) => a.shiftId === id).map((a) => a.userId);
    if (removedUserIds.length > 0) {
      clearScheduledShiftBackupsForUsers(removedUserIds);
    }
    const updatedShifts = shifts.filter((s) => s.id !== id);
    const updatedAssignments = shiftAssignments.filter((a) => a.shiftId !== id);
    setShifts(updatedShifts);
    setShiftAssignments(updatedAssignments);
    await StorageService.saveShiftData({
      definitions: updatedShifts,
      assignments: updatedAssignments,
    });
  };

  const assignUserShift = async (userId: string, userName: string, shiftId: string): Promise<void> => {
    const targetShift = shifts.find((s) => s.id === shiftId);
    if (!targetShift) return;

    const existingIdx = shiftAssignments.findIndex((a) => a.userId === userId);
    let updatedAssignments = [...shiftAssignments];
    if (existingIdx >= 0) {
      updatedAssignments[existingIdx] = {
        ...updatedAssignments[existingIdx],
        shiftId: targetShift.id,
        shiftName: targetShift.name,
        startTime: targetShift.startTime,
        endTime: targetShift.endTime,
        userName: userName || updatedAssignments[existingIdx].userName,
        updatedAt: Date.now(),
        updatedBy: user?.name,
      };
    } else {
      const newAssignment: ShiftAssignment = {
        id: generateId(),
        companyCode: compCode,
        userId,
        userName,
        shiftId: targetShift.id,
        shiftName: targetShift.name,
        startTime: targetShift.startTime,
        endTime: targetShift.endTime,
        updatedAt: Date.now(),
        updatedBy: user?.name,
      };
      updatedAssignments.push(newAssignment);
    }

    setShiftAssignments(updatedAssignments);
    clearScheduledShiftBackupsForUsers([userId]);
    ShiftReminderService.resetShiftAlertsForUsers([userId], undefined, compCode);
    await StorageService.saveShiftData({
      definitions: shifts,
      assignments: updatedAssignments,
    });
  };

  const removeUserShift = async (userId: string): Promise<void> => {
    clearScheduledShiftBackupsForUsers([userId]);
    const updatedAssignments = shiftAssignments.filter((a) => a.userId !== userId);
    setShiftAssignments(updatedAssignments);
    await StorageService.saveShiftData({
      definitions: shifts,
      assignments: updatedAssignments,
    });
  };

  const refreshShifts = async (): Promise<void> => {
    const data = await StorageService.getShiftData();
    setShifts(data.definitions);
    setShiftAssignments(data.assignments);
  };

  const addJobApplication = async (
    data: Omit<JobApplication, 'id' | 'createdAt' | 'companyCode'>
  ): Promise<JobApplication> => {
    const compCode = (user?.companyCode || 'POLATLAR').toUpperCase();
    const newApp: JobApplication = {
      ...data,
      id: generateId(),
      companyCode: compCode,
      createdAt: Date.now(),
      createdBy: user?.id,
      createdByName: user?.name,
    };
    const updated = [newApp, ...jobApplications];
    setJobApplications(updated);
    await StorageService.saveJobApplications(updated);
    return newApp;
  };

  const updateJobApplication = async (id: string, updates: Partial<JobApplication>): Promise<void> => {
    const updated = jobApplications.map((app) =>
      app.id === id ? { ...app, ...updates, updatedAt: Date.now() } : app
    );
    setJobApplications(updated);
    await StorageService.saveJobApplications(updated);
  };

  const deleteJobApplication = async (id: string): Promise<void> => {
    const updated = jobApplications.filter((app) => app.id !== id);
    setJobApplications(updated);
    await StorageService.saveJobApplications(updated);
  };

  const updateJobApplicationStatus = async (
    id: string,
    status: JobApplicationStatus,
    statusNotes?: string
  ): Promise<void> => {
    const updated = jobApplications.map((app) => {
      if (app.id !== id) return app;
      return {
        ...app,
        status,
        statusNotes: statusNotes !== undefined ? statusNotes : app.statusNotes,
        updatedAt: Date.now(),
      };
    });
    setJobApplications(updated);
    await StorageService.saveJobApplications(updated);
  };

  const convertApplicationToStaff = async (
    applicationId: string,
    userParams: { username: string; password?: string; name: string; role?: UserRole; branchId?: string }
  ): Promise<{ success: boolean; user?: any; error?: string }> => {
    const compCode = (user?.companyCode || 'POLATLAR').toUpperCase();
    try {
      const res = await UserService.addUser({
        username: userParams.username,
        password: userParams.password || '1234',
        name: userParams.name,
        role: userParams.role || 'staff',
        companyCode: compCode,
      });

      if (!res.success || !res.user) {
        return { success: false, error: res.error || 'Kullanıcı hesabı oluşturulamadı.' };
      }

      const createdUser = res.user;

      if (userParams.branchId) {
        const targetBranch = branches.find((b) => b.id === userParams.branchId);
        if (targetBranch) {
          const existingIds = targetBranch.assignedUserIds || [];
          if (!existingIds.includes(createdUser.id)) {
            await assignStaffToBranch(userParams.branchId, [...existingIds, createdUser.id], compCode);
          }
        }
      }

      // Update application
      const updated = jobApplications.map((app) => {
        if (app.id !== applicationId) return app;
        return {
          ...app,
          status: 'hired' as JobApplicationStatus,
          convertedToUserId: createdUser.id,
          convertedToUsername: createdUser.username,
          convertedAt: Date.now(),
          updatedAt: Date.now(),
        };
      });
      setJobApplications(updated);
      await StorageService.saveJobApplications(updated);

      return { success: true, user: res.user };
    } catch (err: any) {
      console.error('convertApplicationToStaff error:', err);
      return { success: false, error: err?.message || 'Personele dönüştürme sırasında hata oluştu.' };
    }
  };

  const refreshJobApplications = async (): Promise<void> => {
    try {
      const apps = await StorageService.getJobApplications();
      setJobApplications(apps);
    } catch (err) {
      console.warn('refreshJobApplications error:', err);
    }
  };

  // --- SALARY & PAYROLL METHODS ---
  const addSalaryPayment = async (
    userId: string,
    staffName: string,
    year: number,
    month: number,
    payment: Omit<SalaryPaymentItem, 'id' | 'createdAt'>,
    agreedAmount?: number
  ): Promise<void> => {
    const activeCompCode = (company?.code || user?.companyCode || 'POLATLAR').trim().toUpperCase();
    const recordId = `${activeCompCode}_${userId}_${year}_${month}`;

    const newPaymentItem: SalaryPaymentItem = {
      ...payment,
      id: generateId(),
      createdAt: Date.now(),
      createdBy: user?.id,
      createdByName: user?.name,
    };

    const existingIndex = salaryRecords.findIndex(
      (r) => r.companyCode === activeCompCode && r.userId === userId && r.year === year && r.month === month
    );

    let updatedRecords: StaffSalaryMonthRecord[];

    if (existingIndex >= 0) {
      const existing = salaryRecords[existingIndex];
      const updatedMonth: StaffSalaryMonthRecord = {
        ...existing,
        staffName: staffName || existing.staffName,
        branchId: payment.branchId || existing.branchId,
        branchName: payment.branchName || existing.branchName,
        agreedAmount: agreedAmount !== undefined ? agreedAmount : existing.agreedAmount,
        payments: [...existing.payments, newPaymentItem],
        updatedAt: Date.now(),
      };
      updatedRecords = [...salaryRecords];
      updatedRecords[existingIndex] = updatedMonth;
    } else {
      const newMonth: StaffSalaryMonthRecord = {
        id: recordId,
        companyCode: activeCompCode,
        userId,
        staffName,
        branchId: payment.branchId,
        branchName: payment.branchName,
        year,
        month,
        agreedAmount,
        payments: [newPaymentItem],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      updatedRecords = [newMonth, ...salaryRecords];
    }

    setSalaryRecords(updatedRecords);
    await StorageService.saveSalaryRecords(updatedRecords);
  };

  const updateSalaryPayment = async (
    monthRecordId: string,
    paymentId: string,
    updatedPayment: Partial<SalaryPaymentItem>
  ): Promise<void> => {
    const updatedRecords = salaryRecords.map((month) => {
      if (month.id !== monthRecordId) return month;
      return {
        ...month,
        payments: month.payments.map((p) => (p.id === paymentId ? { ...p, ...updatedPayment } : p)),
        updatedAt: Date.now(),
      };
    });
    setSalaryRecords(updatedRecords);
    await StorageService.saveSalaryRecords(updatedRecords);
  };

  const deleteSalaryPayment = async (monthRecordId: string, paymentId: string): Promise<void> => {
    const updatedRecords = salaryRecords.map((month) => {
      if (month.id !== monthRecordId) return month;
      return {
        ...month,
        payments: month.payments.filter((p) => p.id !== paymentId),
        updatedAt: Date.now(),
      };
    });
    setSalaryRecords(updatedRecords);
    await StorageService.saveSalaryRecords(updatedRecords);
  };

  const updateMonthSalarySettings = async (
    userId: string,
    staffName: string,
    year: number,
    month: number,
    agreedAmount?: number,
    notes?: string
  ): Promise<void> => {
    const activeCompCode = (company?.code || user?.companyCode || 'POLATLAR').trim().toUpperCase();
    const recordId = `${activeCompCode}_${userId}_${year}_${month}`;

    const existingIndex = salaryRecords.findIndex(
      (r) => r.companyCode === activeCompCode && r.userId === userId && r.year === year && r.month === month
    );

    let updatedRecords: StaffSalaryMonthRecord[];

    if (existingIndex >= 0) {
      const existing = salaryRecords[existingIndex];
      const updatedMonth: StaffSalaryMonthRecord = {
        ...existing,
        staffName: staffName || existing.staffName,
        agreedAmount,
        notes: notes !== undefined ? notes : existing.notes,
        updatedAt: Date.now(),
      };
      updatedRecords = [...salaryRecords];
      updatedRecords[existingIndex] = updatedMonth;
    } else {
      const newMonth: StaffSalaryMonthRecord = {
        id: recordId,
        companyCode: activeCompCode,
        userId,
        staffName,
        year,
        month,
        agreedAmount,
        notes,
        payments: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      updatedRecords = [newMonth, ...salaryRecords];
    }

    setSalaryRecords(updatedRecords);
    await StorageService.saveSalaryRecords(updatedRecords);
  };

  const refreshSalaryRecords = async (): Promise<void> => {
    try {
      const records = await StorageService.getSalaryRecords();
      setSalaryRecords(records || []);
    } catch (err) {
      console.warn('refreshSalaryRecords error:', err);
    }
  };

  // --- DEPARTMENT SALARY CONFIG METHODS ---
  const saveDepartmentSalary = async (
    department: string,
    defaultMonthlySalary: number,
    startYear?: number,
    startMonth?: number
  ): Promise<void> => {
    const cleanDept = (department || '').trim();
    if (!cleanDept) return;
    const activeCompCode = (company?.code || user?.companyCode || 'POLATLAR').trim().toUpperCase();
    const id = `${activeCompCode}_${cleanDept.toLowerCase()}`;
    
    const now = new Date();
    const effectiveYear = typeof startYear === 'number' ? startYear : now.getFullYear();
    const effectiveMonth = typeof startMonth === 'number' ? startMonth : (now.getMonth() + 1);

    const existingIndex = departmentSalaries.findIndex(
      (d) =>
        (d.companyCode || '').toUpperCase() === activeCompCode &&
        d.department.trim().toLowerCase() === cleanDept.toLowerCase()
    );

    let updated: DepartmentSalaryConfig[];
    if (existingIndex >= 0) {
      updated = [...departmentSalaries];
      updated[existingIndex] = {
        ...updated[existingIndex],
        department: cleanDept,
        defaultMonthlySalary,
        startYear: effectiveYear,
        startMonth: effectiveMonth,
        updatedAt: Date.now(),
        updatedBy: user?.name,
      };
    } else {
      const newItem: DepartmentSalaryConfig = {
        id,
        companyCode: activeCompCode,
        department: cleanDept,
        defaultMonthlySalary,
        startYear: effectiveYear,
        startMonth: effectiveMonth,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        updatedBy: user?.name,
      };
      updated = [newItem, ...departmentSalaries];
    }

    setDepartmentSalaries(updated);
    await StorageService.saveDepartmentSalaries(updated);
  };

  const deleteDepartmentSalary = async (department: string): Promise<void> => {
    const cleanDept = (department || '').trim().toLowerCase();
    const activeCompCode = (company?.code || user?.companyCode || 'POLATLAR').trim().toUpperCase();
    const updated = departmentSalaries.filter(
      (d) =>
        !(
          (d.companyCode || '').toUpperCase() === activeCompCode &&
          d.department.trim().toLowerCase() === cleanDept
        )
    );
    setDepartmentSalaries(updated);
    await StorageService.saveDepartmentSalaries(updated);
  };

  const refreshDepartmentSalaries = async (): Promise<void> => {
    try {
      const configs = await StorageService.getDepartmentSalaries();
      setDepartmentSalaries(configs || []);
    } catch (err) {
      console.warn('refreshDepartmentSalaries error:', err);
    }
  };

  // --- ACCOUNTING (GELİR / GİDER & KASA) METHODS ---
  const addAccountingTransaction = async (
    tx: Omit<AccountingTransaction, 'id' | 'createdAt'>
  ): Promise<void> => {
    const newTx: AccountingTransaction = {
      ...tx,
      id: generateId(),
      createdAt: Date.now(),
      createdBy: user?.id,
      createdByName: user?.name,
    };
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      transactions: [newTx, ...(accountingData.transactions || [])],
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
    SystemLogger.info(
      'SISTEM_GENEL',
      `Muhasebe ${newTx.type === 'income' ? 'Gelir' : 'Gider'} kaydı eklendi: ${newTx.amount} ₺ (${newTx.categoryName})`,
      { id: newTx.id, date: newTx.date, description: newTx.description, categoryCode: newTx.categoryCode }
    );
  };

  const updateAccountingTransaction = async (
    tx: AccountingTransaction
  ): Promise<void> => {
    const updatedTransactions = (accountingData.transactions || []).map((t) =>
      t.id === tx.id ? tx : t
    );
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      transactions: updatedTransactions,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const deleteAccountingTransaction = async (id: string): Promise<void> => {
    const updatedTransactions = (accountingData.transactions || []).filter(
      (t) => t.id !== id
    );
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      transactions: updatedTransactions,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const addAccountingCategory = async (
    cat: Omit<AccountingCategory, 'id' | 'createdAt'>
  ): Promise<void> => {
    const newCat: AccountingCategory = {
      ...cat,
      id: generateId(),
      createdAt: Date.now(),
    };
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      categories: [...(accountingData.categories || []), newCat],
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const updateAccountingCategory = async (
    cat: AccountingCategory
  ): Promise<void> => {
    const updatedCategories = (accountingData.categories || []).map((c) =>
      c.id === cat.id ? cat : c
    );
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      categories: updatedCategories,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const deleteAccountingCategory = async (id: string): Promise<void> => {
    const updatedCategories = (accountingData.categories || []).filter(
      (c) => c.id !== id
    );
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      categories: updatedCategories,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const saveDailyCashBalance = async (
    balance: Omit<DailyCashBalance, 'id' | 'updatedAt'>
  ): Promise<void> => {
    const cash = Number(balance.cashAmount) || 0;
    const bank = Number(balance.bankAmount) || 0;
    const card = Number(balance.creditCardAmount) || 0;
    const total = cash + bank + card;

    const id = `${balance.cashRegisterName.trim().toLowerCase()}_${balance.date}`;
    const newBalanceItem: DailyCashBalance = {
      ...balance,
      id,
      cashAmount: cash,
      bankAmount: bank,
      creditCardAmount: card,
      totalAmount: total,
      updatedAt: Date.now(),
      updatedBy: user?.id,
      updatedByName: user?.name,
    };

    const existingIndex = (accountingData.dailyBalances || []).findIndex(
      (b) => b.id === id || (b.cashRegisterName.toLowerCase() === balance.cashRegisterName.toLowerCase() && b.date === balance.date)
    );

    let updatedList: DailyCashBalance[];
    if (existingIndex >= 0) {
      updatedList = [...(accountingData.dailyBalances || [])];
      updatedList[existingIndex] = newBalanceItem;
    } else {
      updatedList = [newBalanceItem, ...(accountingData.dailyBalances || [])];
    }

    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      dailyBalances: updatedList,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const addCashRegister = async (name: string, description?: string): Promise<void> => {
    const cleanName = (name || '').trim();
    if (!cleanName) return;
    const newReg: CashRegister = {
      id: generateId(),
      name: cleanName,
      description,
      isDefault: false,
    };
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      cashRegisters: [...(accountingData.cashRegisters || []), newReg],
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const deleteCashRegister = async (id: string): Promise<void> => {
    const updatedRegisters = (accountingData.cashRegisters || []).filter((r) => r.id !== id);
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      cashRegisters: updatedRegisters,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const addDebtReceivable = async (
    item: Omit<DebtReceivableRecord, 'id' | 'createdAt' | 'status'> & { status?: 'pending' | 'paid' }
  ): Promise<void> => {
    const newItem: DebtReceivableRecord = {
      ...item,
      id: generateId(),
      status: item.status || 'pending',
      createdAt: Date.now(),
      createdBy: user?.id,
      createdByName: user?.name,
    };
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      debtsReceivables: [newItem, ...(accountingData.debtsReceivables || [])],
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const updateDebtReceivable = async (item: DebtReceivableRecord): Promise<void> => {
    const updatedList = (accountingData.debtsReceivables || []).map((r) =>
      r.id === item.id ? { ...item, updatedAt: Date.now() } : r
    );
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      debtsReceivables: updatedList,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const deleteDebtReceivable = async (id: string): Promise<void> => {
    const updatedList = (accountingData.debtsReceivables || []).filter((r) => r.id !== id);
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      debtsReceivables: updatedList,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const toggleDebtReceivableStatus = async (id: string): Promise<void> => {
    const now = Date.now();
    const updatedList = (accountingData.debtsReceivables || []).map((r) => {
      if (r.id !== id) return r;
      const nextStatus: 'pending' | 'paid' = r.status === 'paid' ? 'pending' : 'paid';
      return {
        ...r,
        status: nextStatus,
        paidAt: nextStatus === 'paid' ? now : undefined,
        paidBy: nextStatus === 'paid' ? user?.id : undefined,
        paidByName: nextStatus === 'paid' ? user?.name : undefined,
        updatedAt: now,
      };
    });
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      debtsReceivables: updatedList,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const addFixedExpense = async (
    item: Omit<FixedExpenseRecord, 'id' | 'createdAt' | 'status'> & { status?: 'pending' | 'paid' }
  ): Promise<void> => {
    const newItem: FixedExpenseRecord = {
      ...item,
      id: generateId(),
      status: item.status || 'pending',
      createdAt: Date.now(),
      createdBy: user?.id,
      createdByName: user?.name,
    };
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      fixedExpenses: [newItem, ...(accountingData.fixedExpenses || [])],
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const updateFixedExpense = async (item: FixedExpenseRecord): Promise<void> => {
    const updatedList = (accountingData.fixedExpenses || []).map((r) =>
      r.id === item.id ? { ...item, updatedAt: Date.now() } : r
    );
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      fixedExpenses: updatedList,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const bulkUpdateFixedExpenses = async (items: FixedExpenseRecord[]): Promise<void> => {
    const now = Date.now();
    const mapById = new Map<string, FixedExpenseRecord>();
    items.forEach((it) => mapById.set(it.id, { ...it, updatedAt: now }));
    const updatedList = (accountingData.fixedExpenses || []).map((r) =>
      mapById.has(r.id) ? mapById.get(r.id)! : r
    );
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      fixedExpenses: updatedList,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const deleteFixedExpense = async (id: string): Promise<void> => {
    const updatedList = (accountingData.fixedExpenses || []).filter((r) => r.id !== id);
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      fixedExpenses: updatedList,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const toggleFixedExpenseStatus = async (id: string, monthKey?: string): Promise<void> => {
    const now = Date.now();
    const targetMonth = monthKey || new Date().toISOString().slice(0, 7);
    const updatedList = (accountingData.fixedExpenses || []).map((r) => {
      if (r.id !== id) return r;
      const existingMonths = Array.isArray(r.paidMonths)
        ? [...r.paidMonths]
        : r.status === 'paid'
        ? [targetMonth]
        : [];
      const isAlreadyPaidInMonth = existingMonths.includes(targetMonth);
      const nextPaidMonths = isAlreadyPaidInMonth
        ? existingMonths.filter((m) => m !== targetMonth)
        : [...existingMonths, targetMonth];
      const currentMonthStr = new Date().toISOString().slice(0, 7);
      const nextStatus: 'pending' | 'paid' = nextPaidMonths.includes(currentMonthStr) ? 'paid' : 'pending';
      return {
        ...r,
        status: nextStatus,
        paidMonths: nextPaidMonths,
        paidAt: !isAlreadyPaidInMonth ? now : r.paidAt,
        paidBy: !isAlreadyPaidInMonth ? user?.id : r.paidBy,
        paidByName: !isAlreadyPaidInMonth ? user?.name : r.paidByName,
        updatedAt: now,
      };
    });
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      fixedExpenses: updatedList,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const addQuotation = async (
    item: Omit<QuotationRecord, 'id' | 'createdAt'>
  ): Promise<QuotationRecord> => {
    const newItem: QuotationRecord = {
      ...item,
      id: generateId(),
      createdAt: Date.now(),
      createdBy: user?.id,
      createdByName: user?.name,
    };
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      quotations: [newItem, ...(accountingData.quotations || [])],
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
    return newItem;
  };

  const updateQuotation = async (item: QuotationRecord): Promise<void> => {
    const updatedList = (accountingData.quotations || []).map((q) =>
      q.id === item.id ? { ...item, updatedAt: Date.now() } : q
    );
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      quotations: updatedList,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const deleteQuotation = async (id: string): Promise<void> => {
    const updatedList = (accountingData.quotations || []).filter((q) => q.id !== id);
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      quotations: updatedList,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const addQuotationProduct = async (
    product: Omit<QuotationProduct, 'id' | 'createdAt'>
  ): Promise<QuotationProduct> => {
    const newProd: QuotationProduct = {
      ...product,
      id: generateId(),
      createdAt: Date.now(),
      createdBy: user?.id,
      createdByName: user?.name,
    };
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      quotationProducts: [newProd, ...(accountingData.quotationProducts || [])],
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
    return newProd;
  };

  const updateQuotationProduct = async (product: QuotationProduct): Promise<void> => {
    const updatedList = (accountingData.quotationProducts || []).map((p) =>
      p.id === product.id ? { ...product, updatedAt: Date.now() } : p
    );
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      quotationProducts: updatedList,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const deleteQuotationProduct = async (id: string): Promise<void> => {
    const updatedList = (accountingData.quotationProducts || []).filter((p) => p.id !== id);
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      quotationProducts: updatedList,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const addQuotationFooterTemplate = async (
    tpl: Omit<QuotationFooterTemplate, 'id' | 'createdAt'>
  ): Promise<QuotationFooterTemplate> => {
    const existingList =
      accountingData.quotationFooterTemplates && accountingData.quotationFooterTemplates.length > 0
        ? accountingData.quotationFooterTemplates
        : DEFAULT_QUOTATION_FOOTER_TEMPLATES;
    const newTpl: QuotationFooterTemplate = {
      ...tpl,
      id: generateId(),
      createdAt: Date.now(),
    };
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      quotationFooterTemplates: [...existingList, newTpl],
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
    return newTpl;
  };

  const updateQuotationFooterTemplate = async (tpl: QuotationFooterTemplate): Promise<void> => {
    const existingList =
      accountingData.quotationFooterTemplates && accountingData.quotationFooterTemplates.length > 0
        ? accountingData.quotationFooterTemplates
        : DEFAULT_QUOTATION_FOOTER_TEMPLATES;
    const updatedList = existingList.map((t) =>
      t.id === tpl.id ? { ...tpl, updatedAt: Date.now() } : t
    );
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      quotationFooterTemplates: updatedList,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const deleteQuotationFooterTemplate = async (id: string): Promise<void> => {
    const existingList =
      accountingData.quotationFooterTemplates && accountingData.quotationFooterTemplates.length > 0
        ? accountingData.quotationFooterTemplates
        : DEFAULT_QUOTATION_FOOTER_TEMPLATES;
    const updatedList = existingList.filter((t) => t.id !== id);
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      quotationFooterTemplates: updatedList,
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const updateQuotationSettings = async (settings: QuotationSettings): Promise<void> => {
    const updatedPayload: AccountingDataPayload = {
      ...accountingData,
      quotationSettings: {
        ...(accountingData.quotationSettings || {}),
        ...settings,
      },
    };
    setAccountingData(updatedPayload);
    await StorageService.saveAccountingData(updatedPayload);
  };

  const refreshAccountingData = async (): Promise<void> => {
    try {
      const data = await StorageService.getAccountingData();
      if (data) setAccountingData(data);
    } catch (err) {
      console.warn('refreshAccountingData error:', err);
    }
  };

  // Staff check-in (Within 20 meters of assigned branch = direct; Outside or other branch = requires manager confirmation & approval)
  const checkInStaff = async (options?: {
    allowOutside?: boolean;
    note?: string;
  }): Promise<{
    success: boolean;
    message: string;
    distance?: number;
    requiresConfirmation?: boolean;
    confirmationType?: 'checkin' | 'checkout';
    address?: string;
    isPendingApproval?: boolean;
    isLocationDisabled?: boolean;
  }> => {
    if (!user) {
      return { success: false, message: 'Oturum açmış kullanıcı bulunamadı.' };
    }
    const currentCompCode = (user.companyCode || dataCompanyCode || compCode || 'POLATLAR').toUpperCase();

    if (user.role !== 'admin') {
      const curDevId = DeviceService.getCurrentDeviceId();
      const devCheck = await DeviceService.verifyDeviceAccess({
        userId: user.id,
        role: user.role,
        currentDeviceId: curDevId,
        userName: user.name,
        username: user.username,
        companyCode: currentCompCode,
      });
      if (!devCheck.allowed) {
        return {
          success: false,
          message: devCheck.error || 'Bu cihaz yetkili resmi cihazınız değildir. İşe giriş engellendi.',
        };
      }
    }

    // --- VARDİYA SAATİ KONTROLÜ (Personele atanan vardiya saati haricinde mesaiye giriş yapamaz) ---
    // Yöneticiler (admin) vardiya saatlerinden ve 30m kuralından tamamen muaftır.
    if (user.role !== 'admin' && !isUserAdmin(user)) {
      const userAssignment = shiftAssignments.find((a) => a.userId === user.id);
      if (userAssignment) {
        const shift = shifts.find((s) => s.id === userAssignment.shiftId) || {
          id: userAssignment.shiftId,
          companyCode: userAssignment.companyCode,
          name: userAssignment.shiftName,
          startTime: userAssignment.startTime,
          endTime: userAssignment.endTime,
          earlyCheckInMinutes: 30,
          daysOfWeek: [1, 2, 3, 4, 5, 6],
          createdAt: 0,
          updatedAt: 0,
        };

        const now = new Date();
        // 1. Gün kontrolü: 1=Pazartesi, ..., 7=Pazar
        let currentDay = now.getDay();
        if (currentDay === 0) currentDay = 7;

        if (shift.daysOfWeek && shift.daysOfWeek.length > 0 && !shift.daysOfWeek.includes(currentDay)) {
          const dayNames: Record<number, string> = {
            1: 'Pazartesi',
            2: 'Salı',
            3: 'Çarşamba',
            4: 'Perşembe',
            5: 'Cuma',
            6: 'Cumartesi',
            7: 'Pazar',
          };
          const allowedDaysText = shift.daysOfWeek.map((d) => dayNames[d] || String(d)).join(', ');
          return {
            success: false,
            message: `Bugün atanan vardiya günleriniz arasında değildir (${shift.name} - İzin verilen günler: ${allowedDaysText}). Vardiya günleriniz haricinde mesaiye giriş yapamazsınız.`,
          };
        }

        // 2. Saat aralığı kontrolü
        const currentMinutes = now.getHours() * 60 + now.getMinutes();
        const [startH, startM] = (shift.startTime || '08:30').split(':').map(Number);
        const [endH, endM] = (shift.endTime || '17:30').split(':').map(Number);
        const shiftStartMinutes = startH * 60 + startM;
        const shiftEndMinutes = endH * 60 + endM;
        const earlyTolerance = shift.earlyCheckInMinutes !== undefined ? shift.earlyCheckInMinutes : 30;

        let allowedStart = shiftStartMinutes - earlyTolerance;

        if (shiftEndMinutes >= shiftStartMinutes) {
          // Normal gündüz mesaisi (örn: 08:30 - 17:30)
          if (allowedStart < 0) allowedStart = 0;
          const isWithin = currentMinutes >= allowedStart && currentMinutes <= shiftEndMinutes;
          if (!isWithin) {
            if (currentMinutes < allowedStart) {
              const earliestH = Math.floor(allowedStart / 60);
              const earliestM = allowedStart % 60;
              const earliestStr = `${String(earliestH).padStart(2, '0')}:${String(earliestM).padStart(2, '0')}`;
              return {
                success: false,
                message: `Atanan vardiyanız henüz başlamadı. Vardiya saatleriniz: ${shift.name} (${shift.startTime} - ${shift.endTime}). Girişe en erken saat ${earliestStr} (${earlyTolerance} dk önceden) izin verilmektedir.`,
              };
            } else {
              return {
                success: false,
                message: `Atanan vardiya saatleriniz sona erdi (${shift.name}: ${shift.startTime} - ${shift.endTime}). Vardiya saatleriniz haricinde mesaiye giriş yapamazsınız.`,
              };
            }
          }
        } else {
          // Gece vardiyası (örn: 22:00 - 06:00)
          let nightAllowedStart = allowedStart;
          if (nightAllowedStart < 0) nightAllowedStart += 1440;
          const isWithin = currentMinutes >= nightAllowedStart || currentMinutes <= shiftEndMinutes;
          if (!isWithin) {
            return {
              success: false,
              message: `Atanan vardiya saatleriniz dışındasınız (${shift.name}: ${shift.startTime} - ${shift.endTime}). Vardiya saatleriniz haricinde mesaiye giriş yapamazsınız.`,
            };
          }
        }
      }
    }

    const todayStr = ShiftReminderService.getTodayDateString();
    const existingRecord = attendanceRecords.find(
      (r) => r.userId === user.id && r.date === todayStr && (r.status === 'checked_in' || r.status === 'pending_checkin_approval')
    );

    if (existingRecord) {
      if (existingRecord.status === 'pending_checkin_approval') {
        return {
          success: false,
          message: 'Bugün için zaten yönetici onayı bekleyen bir işe giriş talebiniz bulunmaktadır.',
        };
      }
      return {
        success: false,
        message: 'Bugün için zaten aktif bir işe giriş kaydınız bulunmaktadır.',
      };
    }

    // --- YÖNETİCİ / ADMİN AYRICALIĞI: 20 METRE VE ŞUBE KURALINDAN TAMAMEN MUAFTIR (0ms Anlık Giriş) ---
    // Yönetici nerede olursa olsun "İşe Geldim" dediğinde GPS veya bulut yanıtı beklemeden anında (0ms) onaylı mesaiye başlar.
    if (user.role === 'admin') {
      const cachedAdminPos = LocationService.getCachedPosition(300000);
      const newRecord: AttendanceRecord = {
        id: generateId(),
        userId: user.id,
        userName: user.name,
        userRole: user.role,
        companyCode: compCode,
        date: todayStr,
        checkInTime: Date.now(),
        checkInLat: cachedAdminPos?.latitude || 0,
        checkInLon: cachedAdminPos?.longitude || 0,
        checkInAddress: cachedAdminPos?.address || 'Genel Yönetim',
        checkInDistance: 0,
        checkInOutside: false,
        checkInApprovalStatus: 'approved',
        status: 'checked_in',
        notes: 'Yönetici mesaisi (30m kuralından ve şubeden muaf)',
      };

      const updated = [newRecord, ...attendanceRecords];
      ApprovalShield.recordAttendance(newRecord);
      setAttendanceRecords(updated);
      const assignedForAdmin = ShiftReminderService.getAssignedShiftForToday(user.id, shifts, shiftAssignments);
      ShiftReminderService.cancelShiftCheckinReminders(
        user.id,
        todayStr,
        compCode,
        assignedForAdmin?.shift?.startTime || assignedForAdmin?.assignment?.startTime
      );
      ShiftReminderService.resetCheckoutAlertsForUser(user.id, todayStr, compCode);
      StorageService.saveAttendanceRecordsLocal(updated).catch(() => {});
      FastActionAgent.enqueueAttendanceSync(compCode, updated);

      return {
        success: true,
        distance: 0,
        message: 'Yönetici mesainiz başarıyla onaylandı (30m ve şube sınırından muaftır).',
      };
    }

    let activeBranches = branches || [];
    if (activeBranches.length === 0) {
      try {
        const freshBranches = await StorageService.getBranches();
        if (freshBranches && freshBranches.length > 0) {
          activeBranches = freshBranches;
          setBranches(freshBranches);
        }
      } catch {}
    }

    let activeWorkplaceLocation = workplaceLocation;
    if (!activeWorkplaceLocation || !activeWorkplaceLocation.latitude || !activeWorkplaceLocation.longitude) {
      try {
        const freshWp = await StorageService.getWorkplaceLocation();
        if (freshWp && freshWp.latitude && freshWp.longitude) {
          activeWorkplaceLocation = freshWp;
          setWorkplaceLocation(freshWp);
        }
      } catch {}
    }

    const hasBranches = activeBranches && activeBranches.length > 0;
    const hasWorkplace = !!(activeWorkplaceLocation && activeWorkplaceLocation.latitude && activeWorkplaceLocation.longitude);

    if (!hasBranches && !hasWorkplace) {
      return {
        success: false,
        message: 'İş yeri veya şube konumu henüz yönetici tarafından belirlenmemiş. Lütfen yöneticiniz ile iletişime geçin.',
      };
    }

    let userPos: { latitude: number; longitude: number; accuracy?: number | null; address?: string };
    try {
      userPos = await LocationService.getFastOrWarmPosition();
    } catch (err: any) {
      SystemLogger.error('GPS_KONUM', `İşe giriş sırasında konum alınamadı: ${err?.message || 'Bilinmiyor'}`, err);
      if (err?.isMockLocation) {
        return {
          success: false,
          message: err.message,
        };
      }
      const isLocDisabled = !!err?.isLocationDisabled || err?.code === 1;
      return {
        success: false,
        isLocationDisabled: isLocDisabled,
        message: err?.message || 'İşe giriş yapabilmek için konum servislerinin açık olması gerekmektedir. Lütfen cihazınızın konum servisini açın.',
      };
    }

    const registerShiftRemindersOnCheckIn = (record: AttendanceRecord) => {
      if (user) {
        const assignedForCheckIn = ShiftReminderService.getAssignedShiftForToday(user.id, shifts, shiftAssignments);
        ShiftReminderService.cancelShiftCheckinReminders(
          user.id,
          record.date || todayStr,
          compCode,
          assignedForCheckIn?.shift?.startTime || assignedForCheckIn?.assignment?.startTime
        );
        ShiftReminderService.resetCheckoutAlertsForUser(user.id, record.date || todayStr, compCode);
      }
      if (!user || user.role === 'admin' || isUserAdmin(user)) return;
      const assigned = ShiftReminderService.getAssignedShiftForToday(user.id, shifts, shiftAssignments);
      if (!assigned) return;

      ShiftReminderService.scheduleShiftCheckoutReminders({
        record,
        shift: assigned.shift,
        assignment: assigned.assignment,
        companyCode: compCode,
      }).then(({ shift5mId, shiftStaffId, shiftAdminId, shift10mId, shift20mId }) => {
        const s5 = shift5mId || shiftStaffId;
        const s10 = shift10mId;
        const aId = shiftAdminId || shift20mId;
        if (s5 || s10 || aId) {
          setAttendanceRecords((prev) => {
            const idx = prev.findIndex((r) => r.id === record.id);
            if (idx === -1) return prev;
            const updated = [...prev];
            updated[idx] = {
              ...updated[idx],
              shiftCheckout5mNotificationId: s5,
              shiftCheckoutStaffNotificationId: s5,
              shiftCheckoutAdminNotificationId: aId,
              shiftCheckout10mNotificationId: s10,
              shiftCheckout20mNotificationId: aId,
            };
            StorageService.saveAttendanceRecordsLocal(updated).catch(() => {});
            FastActionAgent.enqueueAttendanceSync(compCode, updated);
            return updated;
          });
        }
      }).catch((err) => {
        console.warn('[ShiftReminder] Check-in reminder scheduling error:', err);
      });
    };

    // --- MULTI-BRANCH LOGIC ---
    if (hasBranches) {
      const calcBranchDistance = (b: Branch) => {
        const isSameBuildingAsHq =
          activeWorkplaceLocation?.latitude &&
          activeWorkplaceLocation?.longitude &&
          LocationService.calculateDistance(b.latitude, b.longitude, activeWorkplaceLocation.latitude, activeWorkplaceLocation.longitude) <= 75;

        return LocationService.calculateWorkplaceDistance(
          userPos.latitude,
          userPos.longitude,
          {
            latitude: b.latitude,
            longitude: b.longitude,
            altLatitude: b.altLatitude || (isSameBuildingAsHq ? activeWorkplaceLocation?.altLatitude : undefined),
            altLongitude: b.altLongitude || (isSameBuildingAsHq ? activeWorkplaceLocation?.altLongitude : undefined),
            radius: b.radiusMeters || 20,
          },
          userPos.accuracy
        );
      };

      // Find user's assigned branch
      const assignedBranch = activeBranches.find(
        (b) => (b.assignedUserIds && b.assignedUserIds.includes(user.id)) || (user.branchId && b.id === user.branchId)
      );

      if (assignedBranch) {
        const distToAssigned = calcBranchDistance(assignedBranch);
        const allowedRadius = assignedBranch.radiusMeters || 20;

        // 1. If inside assigned branch's 20m radius -> Direct on-site check-in!
        if (distToAssigned <= allowedRadius) {
          const newRecord: AttendanceRecord = {
            id: generateId(),
            userId: user.id,
            userName: user.name,
            userRole: user.role,
            companyCode: compCode,
            date: todayStr,
            checkInTime: Date.now(),
            checkInLat: userPos.latitude,
            checkInLon: userPos.longitude,
            checkInAddress: userPos.address,
            checkInDistance: distToAssigned,
            checkInOutside: false,
            checkInApprovalStatus: 'approved',
            branchId: assignedBranch.id,
            branchName: assignedBranch.name,
            status: 'checked_in',
          };

          const updated = [newRecord, ...attendanceRecords];
          ApprovalShield.recordAttendance(newRecord);
          setAttendanceRecords(updated);
          StorageService.saveAttendanceRecordsLocal(updated).catch(() => {});
          FastActionAgent.enqueueAttendanceSync(compCode, updated);
          registerShiftRemindersOnCheckIn(newRecord);

          FastActionAgent.enqueuePushNotification({
            title: '🟢 Personel İşe Giriş Yaptı',
            message: `${user.name}, saat ${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })} itibarıyla ${assignedBranch.name} şubesinde mesaiye başladı. (Mesafe: ${LocationService.formatDistance(distToAssigned)})`,
            targetMode: 'admin',
            targetUserIds: getCompanyAdminIds(user.companyCode || compCode),
            excludeUserIds: [user.id],
            companyCode: (user.companyCode || compCode || 'POLATLAR').toUpperCase(),
            url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
            collapseId: `att_in_${newRecord.id}`,
          });

          return {
            success: true,
            distance: distToAssigned,
            message: `${assignedBranch.name} şubesinde işe girişiniz başarıyla onaylandı!${typeof navigator !== 'undefined' && !navigator.onLine ? ' (Çevrimdışı - Bağlantı sağlandığında eşitlenecektir)' : ` (Şubeye mesafe: ${LocationService.formatDistance(distToAssigned)})`}`,
          };
        }

        // 2. Outside assigned branch -> Check if located at another company branch within 20m
        const otherBranch = activeBranches.find((b) => {
          if (b.id === assignedBranch.id) return false;
          const d = calcBranchDistance(b);
          return d <= (b.radiusMeters || 20);
        });

        if (otherBranch) {
          // Located at another branch -> Requires Manager Approval!
          if (!options?.allowOutside) {
            return {
              success: false,
              requiresConfirmation: true,
              confirmationType: 'checkin',
              distance: distToAssigned,
              address: userPos.address,
              message: `Kendi şubeniz olan "${assignedBranch.name}" yerine "${otherBranch.name}" şubesinde bulunuyorsunuz. Başka bir şubede mesaiye başlamak için Yönetici Onayı gereklidir. Mesainiz başlatılsın ve onaya gönderilsin mi?`,
            };
          }

          const otherBranchDist = calcBranchDistance(otherBranch);

          const newRecord: AttendanceRecord = {
            id: generateId(),
            userId: user.id,
            userName: user.name,
            userRole: user.role,
            companyCode: compCode,
            date: todayStr,
            checkInTime: Date.now(),
            checkInLat: userPos.latitude,
            checkInLon: userPos.longitude,
            checkInAddress: userPos.address,
            checkInDistance: otherBranchDist,
            checkInOutside: true,
            checkInApprovalStatus: 'pending',
            branchId: otherBranch.id,
            branchName: otherBranch.name,
            assignedBranchName: assignedBranch.name,
            isOtherBranch: true,
            approvalNote: options.note,
            notes: `Farklı Şube Talebi: Asıl şubesi (${assignedBranch.name}) yerine ${otherBranch.name} şubesinde mesaiye başladı.${options.note ? ' Not: ' + options.note : ''}`,
            status: 'pending_checkin_approval',
          };

          const updated = [newRecord, ...attendanceRecords];
          ApprovalShield.recordAttendance(newRecord);
          setAttendanceRecords(updated);
          StorageService.saveAttendanceRecordsLocal(updated).catch(() => {});
          FastActionAgent.enqueueAttendanceSync(compCode, updated);
          registerShiftRemindersOnCheckIn(newRecord);

          FastActionAgent.enqueuePushNotification({
            title: '⚠️ Farklı Şubede Mesai Başladı (Onay Bekliyor)',
            message: `${user.name}, bağlı olduğu ${assignedBranch.name} yerine ${otherBranch.name} şubesinde mesaiye başladı. Onayınızı bekliyor.${options.note ? ' (Not: ' + options.note + ')' : ''}`,
            targetMode: 'admin',
            targetUserIds: getCompanyAdminIds(user.companyCode || compCode),
            excludeUserIds: [user.id],
            companyCode: (user.companyCode || compCode || 'POLATLAR').toUpperCase(),
            url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
            collapseId: `att_in_${newRecord.id}`,
          });

          return {
            success: true,
            isPendingApproval: true,
            distance: otherBranchDist,
            message: `Farklı şubede (${otherBranch.name}) mesainiz başlatıldı. Yönetici onayına iletildi.`,
          };
        }

        // 3. Outside all company branches
        if (activeWorkplaceLocation?.blockOutsideCheckIn) {
          return {
            success: false,
            distance: distToAssigned,
            message: `🔒 Firmamız kuralları gereği 20 metre alan dışında işe giriş yapılamamaktadır. Bağlı olduğunuz "${assignedBranch.name}" şubesine mesafeniz: ${LocationService.formatDistance(distToAssigned)}. Lütfen 20 metre şube alanına yaklaşınız.`,
          };
        }

        if (!options?.allowOutside) {
          return {
            success: false,
            requiresConfirmation: true,
            confirmationType: 'checkin',
            distance: distToAssigned,
            address: userPos.address,
            message: `Bağlı olduğunuz "${assignedBranch.name}" şubesinin 20 metre dışında bulunuyorsunuz (${LocationService.formatDistance(distToAssigned)}). Mesainiz başlatılsın ve yönetici onayına gönderilsin mi?`,
          };
        }

        const newRecord: AttendanceRecord = {
          id: generateId(),
          userId: user.id,
          userName: user.name,
          userRole: user.role,
          companyCode: compCode,
          date: todayStr,
          checkInTime: Date.now(),
          checkInLat: userPos.latitude,
          checkInLon: userPos.longitude,
          checkInAddress: userPos.address,
          checkInDistance: distToAssigned,
          checkInOutside: true,
          checkInApprovalStatus: 'pending',
          branchId: assignedBranch.id,
          branchName: assignedBranch.name,
          approvalNote: options.note,
          status: 'pending_checkin_approval',
        };

        const updated = [newRecord, ...attendanceRecords];
        ApprovalShield.recordAttendance(newRecord);
        setAttendanceRecords(updated);
        StorageService.saveAttendanceRecordsLocal(updated).catch(() => {});
        FastActionAgent.enqueueAttendanceSync(compCode, updated);
        registerShiftRemindersOnCheckIn(newRecord);

        FastActionAgent.enqueuePushNotification({
          title: '⚠️ Konum Dışı Mesai Başladı (Onay Bekliyor)',
          message: `${user.name}, ${assignedBranch.name} şubesinden ${LocationService.formatDistance(distToAssigned)} uzakta (20m dışı) mesaiye başladı. Onayınızı bekliyor.${options.note ? ' (Not: ' + options.note + ')' : ''}`,
          targetMode: 'admin',
          targetUserIds: getCompanyAdminIds(user.companyCode || compCode),
          excludeUserIds: [user.id],
          companyCode: (user.companyCode || compCode || 'POLATLAR').toUpperCase(),
          url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
          collapseId: `att_in_${newRecord.id}`,
        });

        return {
          success: true,
          isPendingApproval: true,
          distance: distToAssigned,
          message: `${assignedBranch.name} şubesi dışında mesainiz başlatıldı (${LocationService.formatDistance(distToAssigned)}). Yönetici onayına iletildi.`,
        };
      } else {
        // Staff has no assigned branch yet -> Check if within 20m of any branch
        const nearBranch = activeBranches.find(
          (b) => calcBranchDistance(b) <= (b.radiusMeters || 20)
        );

        if (nearBranch) {
          const nearDist = calcBranchDistance(nearBranch);
          const newRecord: AttendanceRecord = {
            id: generateId(),
            userId: user.id,
            userName: user.name,
            userRole: user.role,
            companyCode: compCode,
            date: todayStr,
            checkInTime: Date.now(),
            checkInLat: userPos.latitude,
            checkInLon: userPos.longitude,
            checkInAddress: userPos.address,
            checkInDistance: nearDist,
            checkInOutside: false,
            checkInApprovalStatus: 'approved',
            branchId: nearBranch.id,
            branchName: nearBranch.name,
            status: 'checked_in',
          };

          const updated = [newRecord, ...attendanceRecords];
          ApprovalShield.recordAttendance(newRecord);
          setAttendanceRecords(updated);
          StorageService.saveAttendanceRecordsLocal(updated).catch(() => {});
          FastActionAgent.enqueueAttendanceSync(compCode, updated);
          registerShiftRemindersOnCheckIn(newRecord);

          FastActionAgent.enqueuePushNotification({
            title: '🟢 Personel İşe Giriş Yaptı',
            message: `${user.name}, ${nearBranch.name} şubesinde mesaiye başladı. (Mesafe: ${LocationService.formatDistance(nearDist)})`,
            targetMode: 'admin',
            targetUserIds: getCompanyAdminIds(user.companyCode || compCode),
            excludeUserIds: [user.id],
            companyCode: (user.companyCode || compCode || 'POLATLAR').toUpperCase(),
            url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
            collapseId: `att_in_${newRecord.id}`,
          });

          return {
            success: true,
            distance: nearDist,
            message: `${nearBranch.name} şubesinde işe girişiniz başarıyla kaydedildi!`,
          };
        }

        // Outside all branches without assigned branch
        let closestBranch = activeBranches[0];
        let minDist = calcBranchDistance(closestBranch);
        for (let i = 1; i < activeBranches.length; i++) {
          const d = calcBranchDistance(activeBranches[i]);
          if (d < minDist) {
            minDist = d;
            closestBranch = activeBranches[i];
          }
        }

        if (activeWorkplaceLocation?.blockOutsideCheckIn) {
          return {
            success: false,
            distance: minDist,
            message: `🔒 Firmamız kuralları gereği 20 metre alan dışında işe giriş yapılamamaktadır (En yakın şube: ${closestBranch.name}, Mesafe: ${LocationService.formatDistance(minDist)}). Lütfen 20 metre şube alanına yaklaşınız.`,
          };
        }

        if (!options?.allowOutside) {
          return {
            success: false,
            requiresConfirmation: true,
            confirmationType: 'checkin',
            distance: minDist,
            address: userPos.address,
            message: `Herhangi bir şubenin 20 metre yakınında bulunmuyorsunuz (En yakın şube: ${closestBranch.name}, Mesafe: ${LocationService.formatDistance(minDist)}). Mesainiz başlatılsın ve yönetici onayına gönderilsin mi?`,
          };
        }

        const newRecord: AttendanceRecord = {
          id: generateId(),
          userId: user.id,
          userName: user.name,
          userRole: user.role,
          companyCode: compCode,
          date: todayStr,
          checkInTime: Date.now(),
          checkInLat: userPos.latitude,
          checkInLon: userPos.longitude,
          checkInAddress: userPos.address,
          checkInDistance: minDist,
          checkInOutside: true,
          checkInApprovalStatus: 'pending',
          branchId: closestBranch.id,
          branchName: closestBranch.name,
          approvalNote: options.note,
          status: 'pending_checkin_approval',
        };

        const updated = [newRecord, ...attendanceRecords];
        ApprovalShield.recordAttendance(newRecord);
        setAttendanceRecords(updated);
        StorageService.saveAttendanceRecordsLocal(updated).catch(() => {});
        FastActionAgent.enqueueAttendanceSync(compCode, updated);
        registerShiftRemindersOnCheckIn(newRecord);

        FastActionAgent.enqueuePushNotification({
          title: '⚠️ Konum Dışı Mesai Başladı (Onay Bekliyor)',
          message: `${user.name}, en yakın ${closestBranch.name} şubesinden ${LocationService.formatDistance(minDist)} uzakta (20m dışı) mesaiye başladı. Onayınızı bekliyor.${options.note ? ' (Not: ' + options.note + ')' : ''}`,
          targetMode: 'admin',
          targetUserIds: getCompanyAdminIds(user.companyCode || compCode),
          excludeUserIds: [user.id],
          companyCode: (user.companyCode || compCode || 'POLATLAR').toUpperCase(),
          url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
          collapseId: `att_in_${newRecord.id}`,
        });

        return {
          success: true,
          isPendingApproval: true,
          distance: minDist,
          message: `Şube dışında mesainiz başlatıldı (${closestBranch.name} şubesine mesafe: ${LocationService.formatDistance(minDist)}). Yönetici onayına iletildi.`,
        };
      }
    }

    // --- LEGACY SINGLE WORKPLACE FALLBACK ---
    const allowedRadius = (activeWorkplaceLocation!.radiusMeters && activeWorkplaceLocation!.radiusMeters !== 10 && activeWorkplaceLocation!.radiusMeters !== 30)
      ? activeWorkplaceLocation!.radiusMeters
      : 20;
    const distance = LocationService.calculateWorkplaceDistance(
      userPos.latitude,
      userPos.longitude,
      {
        latitude: activeWorkplaceLocation!.latitude,
        longitude: activeWorkplaceLocation!.longitude,
        altLatitude: activeWorkplaceLocation!.altLatitude,
        altLongitude: activeWorkplaceLocation!.altLongitude,
        radius: allowedRadius,
      },
      userPos.accuracy
    );

    if (distance > allowedRadius) {
      if (activeWorkplaceLocation?.blockOutsideCheckIn) {
        return {
          success: false,
          distance,
          message: `🔒 Firmamız kuralları gereği ${allowedRadius} metre alan dışında işe giriş yapılamamaktadır (İş yerine mesafeniz: ${LocationService.formatDistance(distance)}). Lütfen iş yeri alanına yaklaşınız.`,
        };
      }

      if (!options?.allowOutside) {
        return {
          success: false,
          requiresConfirmation: true,
          confirmationType: 'checkin',
          distance,
          address: userPos.address,
          message: `Konum dışında giriş yapıyorsunuz (${LocationService.formatDistance(distance)}). Mesainiz başlatılsın ve yönetici onayına gönderilsin mi?`,
        };
      }

      const newRecord: AttendanceRecord = {
        id: generateId(),
        userId: user.id,
        userName: user.name,
        userRole: user.role,
        companyCode: compCode,
        date: todayStr,
        checkInTime: Date.now(),
        checkInLat: userPos.latitude,
        checkInLon: userPos.longitude,
        checkInAddress: userPos.address,
        checkInDistance: distance,
        checkInOutside: true,
        checkInApprovalStatus: 'pending',
        approvalNote: options.note,
        status: 'pending_checkin_approval',
      };

      const updated = [newRecord, ...attendanceRecords];
      ApprovalShield.recordAttendance(newRecord);
      setAttendanceRecords(updated);
      StorageService.saveAttendanceRecordsLocal(updated).catch(() => {});
      FastActionAgent.enqueueAttendanceSync(compCode, updated);
      registerShiftRemindersOnCheckIn(newRecord);

      FastActionAgent.enqueuePushNotification({
        title: '⚠️ Konum Dışı Mesai Başladı (Onay Bekliyor)',
        message: `${user.name}, iş yerinden ${LocationService.formatDistance(distance)} uzakta (30m dışı) mesaiye başladı. Onayınızı bekliyor.${options.note ? ' (Not: ' + options.note + ')' : ''}`,
        targetMode: 'admin',
        targetUserIds: getCompanyAdminIds(user.companyCode || compCode),
        excludeUserIds: [user.id],
        companyCode: (user.companyCode || compCode || 'POLATLAR').toUpperCase(),
        url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
        collapseId: `att_in_${newRecord.id}`,
      });

      return {
        success: true,
        isPendingApproval: true,
        distance,
        message: `İş yeri konumu dışında mesainiz başlatıldı (${LocationService.formatDistance(distance)}). Yönetici onayına iletildi.`,
      };
    }

    // Inside allowed radius (Normal on-site check-in)
    const newRecord: AttendanceRecord = {
      id: generateId(),
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      companyCode: compCode,
      date: todayStr,
      checkInTime: Date.now(),
      checkInLat: userPos.latitude,
      checkInLon: userPos.longitude,
      checkInAddress: userPos.address,
      checkInDistance: distance,
      checkInOutside: false,
      checkInApprovalStatus: 'approved',
      status: 'checked_in',
    };

    const updated = [newRecord, ...attendanceRecords];
    ApprovalShield.recordAttendance(newRecord);
    setAttendanceRecords(updated);
    StorageService.saveAttendanceRecordsLocal(updated).catch(() => {});
    FastActionAgent.enqueueAttendanceSync(compCode, updated);
    registerShiftRemindersOnCheckIn(newRecord);

    FastActionAgent.enqueuePushNotification({
      title: '🟢 Personel İşe Giriş Yaptı',
      message: `${user.name}, saat ${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })} itibarıyla iş yerine giriş yaptı. (Mesafe: ${LocationService.formatDistance(distance)})`,
      targetMode: 'admin',
      targetUserIds: getCompanyAdminIds(user.companyCode || compCode),
      excludeUserIds: [user.id],
      companyCode: (user.companyCode || compCode || 'POLATLAR').toUpperCase(),
      url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
      collapseId: `att_in_${newRecord.id}`,
    });

    return {
      success: true,
      distance,
      message: `İşe girişiniz başarıyla onaylandı!${typeof navigator !== 'undefined' && !navigator.onLine ? ' (Çevrimdışı - Bağlantı sağlandığında eşitlenecektir)' : ` (İş yerine mesafe: ${LocationService.formatDistance(distance)})`}`,
    };
  };

  // Staff check-out (Within 20 meters = direct; Outside = requires manager confirmation & approval)
  const checkOutStaff = async (options?: {
    allowOutside?: boolean;
    note?: string;
  }): Promise<{
    success: boolean;
    message: string;
    distance?: number;
    requiresConfirmation?: boolean;
    confirmationType?: 'checkin' | 'checkout';
    address?: string;
    isPendingApproval?: boolean;
    isLocationDisabled?: boolean;
  }> => {
    if (!user) {
      return { success: false, message: 'Oturum açmış kullanıcı bulunamadı.' };
    }
    if (user.role !== 'admin') {
      const curDevId = DeviceService.getCurrentDeviceId();
      const devCheck = await DeviceService.verifyDeviceAccess({
        userId: user.id,
        role: user.role,
        currentDeviceId: curDevId,
        userName: user.name,
        username: user.username,
        companyCode: user.companyCode || compCode,
      });
      if (!devCheck.allowed) {
        return {
          success: false,
          message: devCheck.error || 'Bu cihaz yetkili resmi cihazınız değildir. İşten çıkış engellendi.',
        };
      }
    }

    // Find user's active check-in or pending checkout record
    const recordIndex = attendanceRecords.findIndex(
      (r) => r.userId === user.id && (r.status === 'checked_in' || r.status === 'pending_checkout_approval')
    );

    if (recordIndex === -1) {
      const hasPendingCheckin = attendanceRecords.some(
        (r) => r.userId === user.id && r.status === 'pending_checkin_approval'
      );
      if (hasPendingCheckin) {
        return {
          success: false,
          message: 'İşe giriş onay talebiniz henüz yönetici tarafından onaylanmamış.',
        };
      }
      return {
        success: false,
        message: 'Aktif bir işe giriş kaydınız bulunmuyor. Önce işe giriş yapmalısınız.',
      };
    }

    const record = attendanceRecords[recordIndex];
    const assignedOutShift = ShiftReminderService.getAssignedShiftForToday(user.id, shifts, shiftAssignments);
    const activeShiftEndTime = assignedOutShift?.shift?.endTime || assignedOutShift?.assignment?.endTime;

    if (record.status === 'pending_checkout_approval') {
      return {
        success: false,
        message: 'İşten çıkışınız için zaten yönetici onayı bekleniyor.',
      };
    }

    // --- YÖNETİCİ / ADMİN AYRICALIĞI: 20 METRE VE ŞUBE KURALINDAN TAMAMEN MUAFTIR ---
    if (user.role === 'admin') {
      const checkOutTime = Date.now();
      const durationMinutes = Math.max(1, Math.round((checkOutTime - record.checkInTime) / 60000));
      const hours = Math.floor(durationMinutes / 60);
      const mins = durationMinutes % 60;
      const durationText = hours > 0 ? `${hours} saat ${mins} dakika` : `${mins} dakika`;

      let finalBreaks = Array.isArray(record.breaks) ? [...record.breaks] : [];
      let totalBreakMinutes = record.totalBreakMinutes || 0;
      if (record.isOnBreak && finalBreaks.length > 0) {
        const lastIndex = finalBreaks.length - 1;
        const bStart = record.currentBreakStartTime || finalBreaks[lastIndex].startTime;
        const bDuration = Math.max(1, Math.round((checkOutTime - bStart) / 60000));
        finalBreaks[lastIndex] = {
          ...finalBreaks[lastIndex],
          endTime: checkOutTime,
          durationMinutes: bDuration,
        };
        totalBreakMinutes = finalBreaks.reduce((acc, b) => acc + (b.durationMinutes || 0), 0);
      }

      const cachedAdminPos = LocationService.getCachedPosition(300000);
      const adminPos: { latitude?: number; longitude?: number; address?: string } = {
        latitude: cachedAdminPos?.latitude || 0,
        longitude: cachedAdminPos?.longitude || 0,
        address: cachedAdminPos?.address || 'Genel Yönetim',
      };

      const updatedRecord: AttendanceRecord = {
        ...record,
        checkOutTime,
        checkOutLat: adminPos.latitude,
        checkOutLon: adminPos.longitude,
        checkOutAddress: adminPos.address || 'Genel Yönetim',
        checkOutDistance: 0,
        checkOutOutside: false,
        checkOutApprovalStatus: 'approved',
        status: 'completed',
        workDurationMinutes: durationMinutes,
        breaks: finalBreaks,
        isOnBreak: false,
        currentBreakStartTime: undefined,
        totalBreakMinutes,
      };

      const updatedRecords = [...attendanceRecords];
      updatedRecords[recordIndex] = updatedRecord;
      ApprovalShield.recordAttendance(updatedRecord);
      ApprovalShield.recordBreakState(updatedRecord);
      setAttendanceRecords(updatedRecords);
      StorageService.saveAttendanceRecordsLocal(updatedRecords).catch(() => {});
      FastActionAgent.enqueueAttendanceSync(compCode, updatedRecords);
      ShiftReminderService.cancelShiftCheckoutReminders(record, compCode, activeShiftEndTime);

      return {
        success: true,
        distance: 0,
        message: `Yönetici mesainiz başarıyla sonlandırıldı (${durationText}).`,
      };
    }

    let userPos;
    try {
      userPos = await LocationService.getFastOrWarmPosition();
    } catch (err: any) {
      SystemLogger.error('GPS_KONUM', `İşten çıkış sırasında konum alınamadı: ${err?.message || 'Bilinmiyor'}`, err);
      if (err?.isMockLocation) {
        return {
          success: false,
          message: err.message,
        };
      }
      const isLocDisabled = !!err?.isLocationDisabled || err?.code === 1;
      return {
        success: false,
        isLocationDisabled: isLocDisabled,
        message: err?.message || 'İşten çıkış yapabilmek için konum servislerinin açık olması gerekmektedir. Lütfen cihazınızın konum servisini açın.',
      };
    }

    let activeBranches = branches || [];
    if (activeBranches.length === 0) {
      try {
        const freshBranches = await StorageService.getBranches();
        if (freshBranches && freshBranches.length > 0) {
          activeBranches = freshBranches;
          setBranches(freshBranches);
        }
      } catch {}
    }

    let activeWorkplaceLocation = workplaceLocation;
    if (!activeWorkplaceLocation || !activeWorkplaceLocation.latitude || !activeWorkplaceLocation.longitude) {
      try {
        const freshWp = await StorageService.getWorkplaceLocation();
        if (freshWp && freshWp.latitude && freshWp.longitude) {
          activeWorkplaceLocation = freshWp;
          setWorkplaceLocation(freshWp);
        }
      } catch {}
    }

    // Determine target location to measure checkout against:
    let targetLat = activeWorkplaceLocation?.latitude;
    let targetLon = activeWorkplaceLocation?.longitude;
    let targetAltLat = activeWorkplaceLocation?.altLatitude;
    let targetAltLon = activeWorkplaceLocation?.altLongitude;
    let targetRadius = (activeWorkplaceLocation?.radiusMeters && activeWorkplaceLocation.radiusMeters !== 10 && activeWorkplaceLocation.radiusMeters !== 30) ? activeWorkplaceLocation.radiusMeters : 20;
    let targetName = 'İş yeri';

    if (record.branchId && activeBranches.length > 0) {
      const b = activeBranches.find((item) => item.id === record.branchId);
      if (b) {
        targetLat = b.latitude;
        targetLon = b.longitude;
        targetAltLat = b.altLatitude || (activeWorkplaceLocation?.latitude && activeWorkplaceLocation?.longitude && LocationService.calculateDistance(b.latitude, b.longitude, activeWorkplaceLocation.latitude, activeWorkplaceLocation.longitude) <= 75 ? activeWorkplaceLocation.altLatitude : undefined);
        targetAltLon = b.altLongitude || (activeWorkplaceLocation?.latitude && activeWorkplaceLocation?.longitude && LocationService.calculateDistance(b.latitude, b.longitude, activeWorkplaceLocation.latitude, activeWorkplaceLocation.longitude) <= 75 ? activeWorkplaceLocation.altLongitude : undefined);
        targetRadius = b.radiusMeters || 20;
        targetName = b.name;
      }
    }
    
    // Şube ID ile bulunamadıysa şube adı ile ara
    if (!targetLat && record.branchName && activeBranches.length > 0) {
      const b = activeBranches.find((item) => item.name.trim().toLowerCase() === record.branchName?.trim().toLowerCase());
      if (b) {
        targetLat = b.latitude;
        targetLon = b.longitude;
        targetAltLat = b.altLatitude || (activeWorkplaceLocation?.latitude && activeWorkplaceLocation?.longitude && LocationService.calculateDistance(b.latitude, b.longitude, activeWorkplaceLocation.latitude, activeWorkplaceLocation.longitude) <= 75 ? activeWorkplaceLocation.altLatitude : undefined);
        targetAltLon = b.altLongitude || (activeWorkplaceLocation?.latitude && activeWorkplaceLocation?.longitude && LocationService.calculateDistance(b.latitude, b.longitude, activeWorkplaceLocation.latitude, activeWorkplaceLocation.longitude) <= 75 ? activeWorkplaceLocation.altLongitude : undefined);
        targetRadius = b.radiusMeters || 20;
        targetName = b.name;
      }
    }

    if (!targetLat && activeBranches.length > 0) {
      const assignedBranch = activeBranches.find(
        (b) => (b.assignedUserIds && b.assignedUserIds.includes(user.id)) || (user.branchId && b.id === user.branchId)
      );
      if (assignedBranch) {
        targetLat = assignedBranch.latitude;
        targetLon = assignedBranch.longitude;
        targetAltLat = assignedBranch.altLatitude || (activeWorkplaceLocation?.latitude && activeWorkplaceLocation?.longitude && LocationService.calculateDistance(assignedBranch.latitude, assignedBranch.longitude, activeWorkplaceLocation.latitude, activeWorkplaceLocation.longitude) <= 75 ? activeWorkplaceLocation.altLatitude : undefined);
        targetAltLon = assignedBranch.altLongitude || (activeWorkplaceLocation?.latitude && activeWorkplaceLocation?.longitude && LocationService.calculateDistance(assignedBranch.latitude, assignedBranch.longitude, activeWorkplaceLocation.latitude, activeWorkplaceLocation.longitude) <= 75 ? activeWorkplaceLocation.altLongitude : undefined);
        targetRadius = assignedBranch.radiusMeters || 20;
        targetName = assignedBranch.name;
      }
    }

    // KUSURSUZ GÜVENCE: Eğer şube bilgisi hala yoksa ama personelin sabah giriş yaptığı koordinatlar mevcutsa,
    // personelin sabah mesaiye başladığı şube / konum koordinatlarını referans al (asla 'Şube konumu belirlenemedi' hatası verme!)
    if ((!targetLat || !targetLon) && record.checkInLat && record.checkInLon) {
      targetLat = record.checkInLat;
      targetLon = record.checkInLon;
      targetRadius = 20;
      targetName = record.branchName || 'Mesai Şubesi';
    } else if (
      targetLat &&
      targetLon &&
      (!targetAltLat || !targetAltLon) &&
      record.checkInOutside === false &&
      record.checkInLat &&
      record.checkInLon &&
      LocationService.calculateDistance(targetLat, targetLon, record.checkInLat, record.checkInLon) <= 65
    ) {
      targetAltLat = record.checkInLat;
      targetAltLon = record.checkInLon;
    }

    if (!targetLat || !targetLon) {
      return {
        success: false,
        message: 'İş yeri veya şube konumu belirlenemedi. Lütfen yöneticiniz ile iletişime geçin.',
      };
    }

    const distance = LocationService.calculateWorkplaceDistance(
      userPos.latitude,
      userPos.longitude,
      {
        latitude: targetLat,
        longitude: targetLon,
        altLatitude: targetAltLat,
        altLongitude: targetAltLon,
        radius: targetRadius,
      },
      userPos.accuracy
    );

    const allowedRadius = targetRadius;
    const checkOutTime = Date.now();
    const durationMinutes = Math.max(1, Math.round((checkOutTime - record.checkInTime) / 60000));
    const hours = Math.floor(durationMinutes / 60);
    const mins = durationMinutes % 60;
    const durationText = hours > 0 ? `${hours} saat ${mins} dakika` : `${mins} dakika`;

    // If outside 30m, require confirmation & approval
    if (distance > allowedRadius) {
      if (!options?.allowOutside) {
        return {
          success: false,
          requiresConfirmation: true,
          confirmationType: 'checkout',
          distance,
          address: userPos.address,
          message: `${targetName} şubesinin ${allowedRadius} metre dışında çıkış yapıyorsunuz (${LocationService.formatDistance(distance)}). Yönetici onayına gönderilsin mi?`,
        };
      }

      // Close any active break automatically if employee forgot to end break before checkout
      let finalBreaks = Array.isArray(record.breaks) ? [...record.breaks] : [];
      let totalBreakMinutes = record.totalBreakMinutes || 0;
      if (record.isOnBreak && finalBreaks.length > 0) {
        const lastIndex = finalBreaks.length - 1;
        const notifIdToCancel = record.currentBreakNotificationId || finalBreaks[lastIndex].scheduledNotificationId;
        if (notifIdToCancel) {
          FastActionAgent.enqueueCancelNotification(notifIdToCancel, compCode);
        }
        const bStart = record.currentBreakStartTime || finalBreaks[lastIndex].startTime;
        const bDuration = Math.max(1, Math.round((checkOutTime - bStart) / 60000));
        finalBreaks[lastIndex] = {
          ...finalBreaks[lastIndex],
          endTime: checkOutTime,
          durationMinutes: bDuration,
        };
        totalBreakMinutes = finalBreaks.reduce((acc, b) => acc + (b.durationMinutes || 0), 0);
      }

      // User confirmed -> Create pending checkout approval record
      const updatedRecord: AttendanceRecord = {
        ...record,
        checkOutTime,
        checkOutLat: userPos.latitude,
        checkOutLon: userPos.longitude,
        checkOutAddress: userPos.address,
        checkOutDistance: distance,
        checkOutOutside: true,
        checkOutApprovalStatus: 'pending',
        approvalNote: options.note || record.approvalNote,
        status: 'pending_checkout_approval',
        workDurationMinutes: durationMinutes,
        breaks: finalBreaks,
        isOnBreak: false,
        currentBreakStartTime: undefined,
        totalBreakMinutes,
      };

      const updatedRecords = [...attendanceRecords];
      updatedRecords[recordIndex] = updatedRecord;
      ApprovalShield.recordAttendance(updatedRecord);
      ApprovalShield.recordBreakState(updatedRecord);
      setAttendanceRecords(updatedRecords);
      StorageService.saveAttendanceRecordsLocal(updatedRecords).catch(() => {});
      FastActionAgent.enqueueAttendanceSync(compCode, updatedRecords);
      ShiftReminderService.cancelShiftCheckoutReminders(record, compCode, activeShiftEndTime);

      SystemLogger.warn(
        'MESAI_CIKIS',
        `${user.name}, ${targetName} konumundan ${LocationService.formatDistance(distance)} uzakta işten çıkış onay talebi gönderdi.${options.note ? ' Not: ' + options.note : ''}`
      );

      // CRITICAL: Push notification to admins
      FastActionAgent.enqueuePushNotification({
        title: '⚠️ Konum Dışı İşten Çıkış Onay Talebi',
        message: `${user.name}, ${targetName} konumundan ${LocationService.formatDistance(distance)} uzakta (${allowedRadius}m dışı) işten çıkış onay talebi gönderdi.${options.note ? ' (Not: ' + options.note + ')' : ''}`,
        targetMode: 'admin',
        targetUserIds: getCompanyAdminIds(user.companyCode || compCode),
        excludeUserIds: [user.id],
        companyCode: (user.companyCode || compCode || 'POLATLAR').toUpperCase(),
        url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
        collapseId: `att_out_${updatedRecord.id}`,
      });

      return {
        success: true,
        isPendingApproval: true,
        distance,
        message: 'Konum dışı çıkış onay talebiniz yöneticiye iletildi.',
      };
    }

    // Inside allowed radius (Normal on-site check-out)
    let finalBreaks = Array.isArray(record.breaks) ? [...record.breaks] : [];
    let totalBreakMinutes = record.totalBreakMinutes || 0;
    if (record.isOnBreak && finalBreaks.length > 0) {
      const lastIndex = finalBreaks.length - 1;
      const notifIdToCancel = record.currentBreakNotificationId || finalBreaks[lastIndex].scheduledNotificationId;
      if (notifIdToCancel) {
        FastActionAgent.enqueueCancelNotification(notifIdToCancel, compCode);
      }
      const bStart = record.currentBreakStartTime || finalBreaks[lastIndex].startTime;
      const bDuration = Math.max(1, Math.round((checkOutTime - bStart) / 60000));
      finalBreaks[lastIndex] = {
        ...finalBreaks[lastIndex],
        endTime: checkOutTime,
        durationMinutes: bDuration,
      };
      totalBreakMinutes = finalBreaks.reduce((acc, b) => acc + (b.durationMinutes || 0), 0);
    }

    const updatedRecord: AttendanceRecord = {
      ...record,
      checkOutTime,
      checkOutLat: userPos.latitude,
      checkOutLon: userPos.longitude,
      checkOutAddress: userPos.address,
      checkOutDistance: distance,
      checkOutOutside: false,
      checkOutApprovalStatus: 'approved',
      status: 'completed',
      workDurationMinutes: durationMinutes,
      breaks: finalBreaks,
      isOnBreak: false,
      currentBreakStartTime: undefined,
      totalBreakMinutes,
    };

    const updatedRecords = [...attendanceRecords];
    updatedRecords[recordIndex] = updatedRecord;

    ApprovalShield.recordAttendance(updatedRecord);
    ApprovalShield.recordBreakState(updatedRecord);
    setAttendanceRecords(updatedRecords);
    StorageService.saveAttendanceRecordsLocal(updatedRecords).catch(() => {});
    FastActionAgent.enqueueAttendanceSync(compCode, updatedRecords);
    ShiftReminderService.cancelShiftCheckoutReminders(record, compCode, activeShiftEndTime);

    SystemLogger.info('MESAI_CIKIS', `${user.name}, ${targetName} şubesinden çıkış yaptı (${durationText}).`);

    // Push notification to admins
    FastActionAgent.enqueuePushNotification({
      title: '🔴 Personel İşten Çıkış Yaptı',
      message: `${user.name}, saat ${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })} itibarıyla ${targetName} şubesinden çıkış yaptı. (Toplam Mesai: ${durationText})`,
      targetMode: 'admin',
      targetUserIds: getCompanyAdminIds(user.companyCode || compCode),
      excludeUserIds: [user.id],
      companyCode: (user.companyCode || compCode || 'POLATLAR').toUpperCase(),
      url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
      collapseId: `att_out_${updatedRecord.id}`,
    });

    return {
      success: true,
      distance,
      message: `İşten çıkışınız onaylandı!${typeof navigator !== 'undefined' && !navigator.onLine ? ' (Çevrimdışı - Bağlantı sağlandığında eşitlenecektir)' : ''} Toplam mesai süreniz: ${durationText}.`,
    };
  };

  // Staff break tracking: startBreak (0ms instant optimistic UI reflex)
  const startBreak = async (note?: string): Promise<{ success: boolean; message: string }> => {
    if (!user) {
      return { success: false, message: 'Oturum açmış kullanıcı bulunamadı.' };
    }

    const todayStr = new Date().toISOString().split('T')[0];
    // Önce aktif checked_in kaydını, yoksa onay bekleyen bugünkü kaydı ara
    let recordIndex = attendanceRecords.findIndex(
      (r) => r.userId === user.id && r.date === todayStr && r.status === 'checked_in'
    );
    if (recordIndex === -1) {
      recordIndex = attendanceRecords.findIndex(
        (r) => r.userId === user.id && r.date === todayStr && r.status === 'pending_checkin_approval'
      );
    }

    if (recordIndex === -1) {
      SystemLogger.warn('MOLA', `${user.name} molaya çıkmak istedi ancak aktif mesai kaydı bulunamadı.`);
      return { success: false, message: 'Aktif bir mesai kaydınız bulunmuyor. Önce işe giriş yapmalısınız.' };
    }

    const record = attendanceRecords[recordIndex];
    if (record.isOnBreak) {
      return { success: false, message: 'Zaten moladasınız.' };
    }

    const now = Date.now();

    // Determine break quota minutes from branch or central workplace
    let branchBreakMins: number | undefined;
    const assignedBranch = branches.find(
      (b) =>
        (b.assignedUserIds && b.assignedUserIds.includes(user.id)) ||
        (user.branchId && b.id === user.branchId)
    );
    if (assignedBranch?.maxBreakMinutes) {
      branchBreakMins = assignedBranch.maxBreakMinutes;
    }
    if (!branchBreakMins && record.branchId) {
      const b = branches.find((item) => item.id === record.branchId);
      if (b?.maxBreakMinutes) {
        branchBreakMins = b.maxBreakMinutes;
      }
    }
    if (!branchBreakMins && record.branchName) {
      const b = branches.find((item) => item.name === record.branchName);
      if (b?.maxBreakMinutes) {
        branchBreakMins = b.maxBreakMinutes;
      }
    }
    const quotaMinutes = branchBreakMins || workplaceLocation?.maxBreakMinutes || 60;
    const existingBreaks = Array.isArray(record.breaks) ? record.breaks : [];
    const alreadyUsedMinutes = existingBreaks.reduce((sum, b) => sum + (b.durationMinutes || 0), 0);
    const allowedMinutes = quotaMinutes > alreadyUsedMinutes ? (quotaMinutes - alreadyUsedMinutes) : quotaMinutes;
    const targetIsoDate = new Date(now + allowedMinutes * 60 * 1000).toISOString();

    const newBreak: BreakItem = {
      id: generateId(),
      startTime: now,
      note: note || 'Mola',
    };

    const updatedRecord: AttendanceRecord = {
      ...record,
      isOnBreak: true,
      currentBreakStartTime: now,
      breaks: [...existingBreaks, newBreak],
    };

    const updated = [...attendanceRecords];
    updated[recordIndex] = updatedRecord;

    // Zırh koruması ve anında UI güncellemesi (0ms gecikme)
    ApprovalShield.recordBreakState(updatedRecord);
    setAttendanceRecords(updated);

    // Cancel any previous scheduled break push for this user to avoid ghost alerts
    if (record.currentBreakNotificationId) {
      OneSignalService.cancelNotification(record.currentBreakNotificationId).catch(() => {});
    }

    const effectiveCompanyCode = (user.companyCode || compCode || 'POLATLAR').toUpperCase();

    // Hemen (0ms gecikmeyle, keepalive: true ile) OneSignal bulut zamanlayıcısına mola bitiş bildirimini kaydet!
    // Personel "Molaya Çık" deyip uygulamayı anında kill etse bile istek tarayıcı/OS tarafından kesilmez.
    OneSignalService.scheduleBreakOverPush({
      userId: user.id,
      userName: user.name,
      targetIsoDate,
      breakMinutes: allowedMinutes,
      companyCode: effectiveCompanyCode,
      breakId: newBreak.id,
    })
      .then((scheduledId) => {
        if (scheduledId) {
          newBreak.scheduledNotificationId = scheduledId;
          updatedRecord.currentBreakNotificationId = scheduledId;
          ApprovalShield.recordBreakState(updatedRecord);
          setAttendanceRecords((prev) =>
            prev.map((r) =>
              r.id === updatedRecord.id
                ? {
                    ...r,
                    currentBreakNotificationId: scheduledId,
                    breaks: (r.breaks || []).map((b) =>
                      b.id === newBreak.id ? { ...b, scheduledNotificationId: scheduledId } : b
                    ),
                  }
                : r
            )
          );
          StorageService.saveAttendanceRecords(updated).catch(() => {});
          FastActionAgent.enqueueAttendanceSync(compCode, updated);
        } else {
          // Anlık bağlantı sorunu varsa kuyruk üzerinden tekrar dene
          FastActionAgent.enqueueScheduleBreakPush({
            userId: user.id,
            userName: user.name,
            targetIsoDate,
            breakMinutes: allowedMinutes,
            companyCode: effectiveCompanyCode,
          });
        }
      })
      .catch(() => {
        FastActionAgent.enqueueScheduleBreakPush({
          userId: user.id,
          userName: user.name,
          targetIsoDate,
          breakMinutes: allowedMinutes,
          companyCode: effectiveCompanyCode,
        });
      });

    FastActionAgent.enqueueAttendanceSync(compCode, updated);
    StorageService.saveAttendanceRecords(updated).catch(() => {});

    SystemLogger.info(
      'MOLA',
      `${user.name}, ${record.branchName || 'Merkez'} şubesinde molaya çıktı.${note ? ` (Not: ${note})` : ''}`
    );

    // Push notification to admins about break start
    FastActionAgent.enqueuePushNotification({
      title: '☕ Personel Molaya Çıktı',
      message: `${user.name}, saat ${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })} itibarıyla molaya çıktı.${note ? ` (Not: ${note})` : ''}`,
      targetMode: 'admin',
      targetUserIds: getCompanyAdminIds(effectiveCompanyCode),
      excludeUserIds: [user.id],
      companyCode: effectiveCompanyCode,
      url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
      collapseId: `break_start_${newBreak.id}`,
    });

    return {
      success: true,
      message: 'Molaya çıkışınız kaydedildi. İyi dinlenmeler!',
    };
  };

  // Staff break tracking: endBreak (0ms instant optimistic UI reflex + Zırh Korumalı)
  const endBreak = async (): Promise<{ success: boolean; message: string }> => {
    if (!user) {
      return { success: false, message: 'Oturum açmış kullanıcı bulunamadı.' };
    }

    const todayStr = new Date().toISOString().split('T')[0];

    // 1. Öncelikle kullanıcının gerçekten molada olan (isOnBreak === true veya kapanmamış break öğesi bulunan) kayıtlarını bul
    const openBreakIndices: number[] = [];
    attendanceRecords.forEach((r, idx) => {
      if (
        r.userId === user.id &&
        (r.isOnBreak || (Array.isArray(r.breaks) && r.breaks.some((b) => !b.endTime)))
      ) {
        openBreakIndices.push(idx);
      }
    });

    if (openBreakIndices.length === 0) {
      const hasAnyActiveRecordToday = attendanceRecords.some(
        (r) => r.userId === user.id && r.date === todayStr && (r.status === 'checked_in' || r.status === 'pending_checkin_approval')
      );
      SystemLogger.warn(
        'MOLA',
        `${user.name} "Molayı Bitir" butonuna bastı ancak açık mola kaydı bulunamadı (Bugün aktif mesai: ${hasAnyActiveRecordToday ? 'Var' : 'Yok'}).`
      );
      if (!hasAnyActiveRecordToday) {
        return { success: false, message: 'Aktif bir mesai kaydınız bulunmuyor.' };
      }
      return { success: false, message: 'Aktif bir molanız bulunmuyor.' };
    }

    const now = Date.now();
    const updated = [...attendanceRecords];
    let primaryDurationMinutes = 1;

    // Kullanıcının açık kalmış tüm mola kayıtlarını tek seferde kapat ve zırha al (takılı kalma ihtimalini %100 sıfırlar)
    for (const idx of openBreakIndices) {
      const record = updated[idx];
      const startTime =
        record.currentBreakStartTime ||
        (record.breaks && record.breaks.length > 0
          ? ([...record.breaks].reverse().find((b) => !b.endTime)?.startTime || record.breaks[record.breaks.length - 1].startTime)
          : now);
      const durationMinutes = Math.max(1, Math.round((now - startTime) / (1000 * 60)));
      if (record.date === todayStr || primaryDurationMinutes === 1) {
        primaryDurationMinutes = durationMinutes;
      }

      // Cancel scheduled break-over cloud notification since break ended earlier
      const notifIdToCancel =
        record.currentBreakNotificationId ||
        (record.breaks && record.breaks.length > 0
          ? record.breaks[record.breaks.length - 1].scheduledNotificationId
          : undefined);

      if (notifIdToCancel) {
        FastActionAgent.enqueueCancelNotification(notifIdToCancel, compCode);
      }

      let existingBreaks = Array.isArray(record.breaks) ? [...record.breaks] : [];
      if (existingBreaks.length > 0) {
        let closedAny = false;
        existingBreaks = existingBreaks.map((b) => {
          if (!b.endTime) {
            closedAny = true;
            const bDur = Math.max(1, Math.round((now - (b.startTime || startTime)) / (1000 * 60)));
            return {
              ...b,
              endTime: now,
              durationMinutes: bDur,
            };
          }
          return b;
        });
        if (!closedAny) {
          const lastIndex = existingBreaks.length - 1;
          existingBreaks[lastIndex] = {
            ...existingBreaks[lastIndex],
            endTime: now,
            durationMinutes,
          };
        }
      } else {
        existingBreaks.push({
          id: generateId(),
          startTime,
          endTime: now,
          durationMinutes,
        });
      }

      const totalBreakMinutes = existingBreaks.reduce((acc, b) => acc + (b.durationMinutes || 0), 0);

      const updatedRecord: AttendanceRecord = {
        ...record,
        isOnBreak: false,
        currentBreakStartTime: undefined,
        currentBreakNotificationId: undefined,
        breaks: existingBreaks,
        totalBreakMinutes,
      };

      updated[idx] = updatedRecord;
      ApprovalShield.recordBreakState(updatedRecord);
    }

    // Optimistic instant state update (0ms UI latency!)
    setAttendanceRecords(updated);
    FastActionAgent.enqueueAttendanceSync(compCode, updated);
    StorageService.saveAttendanceRecords(updated).catch(() => {});

    SystemLogger.info(
      'MOLA',
      `${user.name} molasını tamamlayıp mesaiye döndü (Mola Süresi: ${primaryDurationMinutes} dk).`
    );

    // Push notification to admins about break end
    const breakEndComp = (user.companyCode || compCode || 'POLATLAR').toUpperCase();
    FastActionAgent.enqueuePushNotification({
      title: '🔄 Personel Moladan Döndü',
      message: `${user.name}, saat ${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })} itibarıyla molasını tamamlayıp mesaiye döndü. (Mola Süresi: ${primaryDurationMinutes} dk)`,
      targetMode: 'admin',
      targetUserIds: getCompanyAdminIds(breakEndComp),
      excludeUserIds: [user.id],
      companyCode: breakEndComp,
      url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
      collapseId: `break_end_${user.id}_${Math.floor(now / 10000)}`,
    });

    return {
      success: true,
      message: `Molanız sonlandırıldı (${primaryDurationMinutes} dakika). Mesainize başarıyla döndünüz!`,
    };
  };

  // Staff break tracking: Force end break for any staff member (Admin action)
  const endBreakForStaff = async (recordId: string): Promise<{ success: boolean; message: string }> => {
    const recordIndex = attendanceRecords.findIndex((r) => r.id === recordId);
    if (recordIndex === -1) {
      return { success: false, message: 'Mesai kaydı bulunamadı.' };
    }

    const record = attendanceRecords[recordIndex];
    const hasOpenBreak = record.isOnBreak || (Array.isArray(record.breaks) && record.breaks.some((b) => !b.endTime));
    if (!hasOpenBreak) {
      return { success: false, message: 'Bu personel şu anda molada görünmüyor.' };
    }

    const now = Date.now();
    const startTime =
      record.currentBreakStartTime ||
      (record.breaks && record.breaks.length > 0
        ? ([...record.breaks].reverse().find((b) => !b.endTime)?.startTime || record.breaks[record.breaks.length - 1].startTime)
        : now);
    const durationMinutes = Math.max(1, Math.round((now - startTime) / (1000 * 60)));

    // Cancel scheduled break-over cloud notification
    const notifIdToCancel =
      record.currentBreakNotificationId ||
      (record.breaks && record.breaks.length > 0
        ? record.breaks[record.breaks.length - 1].scheduledNotificationId
        : undefined);

    if (notifIdToCancel) {
      FastActionAgent.enqueueCancelNotification(notifIdToCancel, record.companyCode || compCode);
    }

    let existingBreaks = Array.isArray(record.breaks) ? [...record.breaks] : [];
    if (existingBreaks.length > 0) {
      let closedAny = false;
      existingBreaks = existingBreaks.map((b) => {
        if (!b.endTime) {
          closedAny = true;
          const bDur = Math.max(1, Math.round((now - (b.startTime || startTime)) / (1000 * 60)));
          return {
            ...b,
            endTime: now,
            durationMinutes: bDur,
          };
        }
        return b;
      });
      if (!closedAny) {
        const lastIndex = existingBreaks.length - 1;
        existingBreaks[lastIndex] = {
          ...existingBreaks[lastIndex],
          endTime: now,
          durationMinutes,
        };
      }
    } else {
      existingBreaks.push({
        id: generateId(),
        startTime,
        endTime: now,
        durationMinutes,
      });
    }

    const totalBreakMinutes = existingBreaks.reduce((acc, b) => acc + (b.durationMinutes || 0), 0);

    const updatedRecord: AttendanceRecord = {
      ...record,
      isOnBreak: false,
      currentBreakStartTime: undefined,
      currentBreakNotificationId: undefined,
      breaks: existingBreaks,
      totalBreakMinutes,
    };

    const updated = [...attendanceRecords];
    updated[recordIndex] = updatedRecord;

    ApprovalShield.recordBreakState(updatedRecord);
    setAttendanceRecords(updated);
    FastActionAgent.enqueueAttendanceSync(record.companyCode || compCode, updated);
    StorageService.saveAttendanceRecords(updated).catch(() => {});

    SystemLogger.info(
      'MOLA',
      `Yönetici ${user?.name || 'Admin'}, ${record.userName} personelinin molasını uzaktan sonlandırdı (${durationMinutes} dk).`
    );

    // Personele yöneticinin molayı sonlandırdığını anında OneSignal bildirimiyle ilet
    if (record.userId) {
      FastActionAgent.enqueuePushNotification({
        title: '☕ Molanız Sonlandırıldı',
        message: `Yönetici tarafından molanız sonlandırıldı (${durationMinutes} dk). Mesainize başarıyla döndürüldünüz.`,
        targetMode: 'custom',
        targetUserIds: [record.userId],
        companyCode: (record.companyCode || user?.companyCode || dataCompanyCode || 'POLATLAR').toUpperCase(),
        url: 'https://saha-takip-beige.vercel.app/?tab=attendance',
        collapseId: `break_end_${record.id}`,
      });
    }

    return {
      success: true,
      message: `${record.userName} personelinin molası başarıyla sonlandırıldı (${durationMinutes} dk). Mesaiye döndürüldü.`,
    };
  };

  const approveAttendance = async (
    recordId: string,
    actionType: 'checkin' | 'checkout'
  ): Promise<{ success: boolean; message: string }> => {
    if (!user || user.role !== 'admin') {
      return { success: false, message: 'Bu işlemi yapmaya sadece yöneticiler yetkilidir.' };
    }
    const idx = attendanceRecords.findIndex((r) => r.id === recordId);
    if (idx === -1) {
      return { success: false, message: 'İlgili katılım kaydı bulunamadı.' };
    }
    const record = attendanceRecords[idx];
    let updatedRecord: AttendanceRecord;

    if (actionType === 'checkin') {
      updatedRecord = {
        ...record,
        status: 'checked_in',
        checkInApprovalStatus: 'approved',
        checkInApprovedBy: user.name,
        checkInApprovedAt: Date.now(),
      };

      ShiftReminderService.cancelShiftCheckinReminders(
        record.userId,
        record.date,
        record.companyCode || compCode
      );
      const assigned = ShiftReminderService.getAssignedShiftForToday(record.userId, shifts, shiftAssignments);
      if (assigned) {
        ShiftReminderService.scheduleShiftCheckoutReminders({
          record: updatedRecord,
          shift: assigned.shift,
          assignment: assigned.assignment,
          companyCode: record.companyCode || compCode,
        }).then(({ shift5mId, shiftStaffId, shiftAdminId, shift10mId, shift20mId }) => {
          const s5 = shift5mId || shiftStaffId;
          const s10 = shift10mId;
          const aId = shiftAdminId || shift20mId;
          if (s5 || s10 || aId) {
            setAttendanceRecords((prev) => {
              const i = prev.findIndex((r) => r.id === updatedRecord.id);
              if (i === -1) return prev;
              const up = [...prev];
              up[i] = {
                ...up[i],
                shiftCheckout5mNotificationId: s5,
                shiftCheckoutStaffNotificationId: s5,
                shiftCheckoutAdminNotificationId: aId,
                shiftCheckout10mNotificationId: s10,
                shiftCheckout20mNotificationId: aId,
              };
              FastActionAgent.enqueueAttendanceSync(record.companyCode || compCode, up);
              return up;
            });
          }
        }).catch(() => {});
      }

      FastActionAgent.enqueuePushNotification({
        title: '✅ İşe Girişiniz Onaylandı',
        message: `Yönetici ${user.name}, konum dışı işe giriş talebinizi onayladı. İyi çalışmalar!`,
        targetMode: 'custom',
        targetUserIds: [record.userId],
        companyCode: (record.companyCode || user.companyCode || compCode || 'POLATLAR').toUpperCase(),
        url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
        collapseId: `att_app_in_${record.id}`,
      });
    } else {
      const now = Date.now();
      const checkoutTime = record.checkOutTime || now;
      const durationMinutes = Math.max(1, Math.round((checkoutTime - record.checkInTime) / 60000));
      const hours = Math.floor(durationMinutes / 60);
      const mins = durationMinutes % 60;
      const durationText = hours > 0 ? `${hours} saat ${mins} dakika` : `${mins} dakika`;

      ShiftReminderService.cancelShiftCheckoutReminders(record, record.companyCode || compCode);

      updatedRecord = {
        ...record,
        status: 'completed',
        checkOutTime: checkoutTime,
        checkOutApprovalStatus: 'approved',
        checkOutApprovedBy: user.name,
        checkOutApprovedAt: now,
        workDurationMinutes: durationMinutes,
      };

      FastActionAgent.enqueuePushNotification({
        title: '✅ İşten Çıkışınız Onaylandı',
        message: `Yönetici ${user.name}, konum dışı çıkış talebinizi onayladı. (Toplam Mesai: ${durationText})`,
        targetMode: 'custom',
        targetUserIds: [record.userId],
        companyCode: (record.companyCode || user.companyCode || compCode || 'POLATLAR').toUpperCase(),
        url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
        collapseId: `att_app_out_${record.id}`,
      });
    }

    // Zırha kaydet (Geri döndürülemez, pending'e düşemez)
    ApprovalShield.recordAttendance(updatedRecord);

    const updated = [...attendanceRecords];
    updated[idx] = updatedRecord;
    // Optimistic instant state update (0ms UI reflex)
    setAttendanceRecords(updated);
    FastActionAgent.enqueueAttendanceSync(record.companyCode || compCode, updated);
    await StorageService.saveAttendanceRecords(updated);

    SystemLogger.info(
      'MESAI_ONAY',
      `Yönetici ${user.name}, ${record.userName} personelinin ${actionType === 'checkin' ? 'işe giriş' : 'işten çıkış'} onay talebini ONAYLADI.`
    );

    return { success: true, message: 'Talep başarıyla onaylandı.' };
  };

  const rejectAttendance = async (
    recordId: string,
    actionType: 'checkin' | 'checkout',
    reason?: string
  ): Promise<{ success: boolean; message: string }> => {
    if (!user || user.role !== 'admin') {
      return { success: false, message: 'Bu işlemi yapmaya sadece yöneticiler yetkilidir.' };
    }
    const idx = attendanceRecords.findIndex((r) => r.id === recordId);
    if (idx === -1) {
      return { success: false, message: 'İlgili katılım kaydı bulunamadı.' };
    }
    const record = attendanceRecords[idx];

    if (actionType === 'checkin') {
      ApprovalShield.recordAttendanceDeleted(recordId);
      const updated = attendanceRecords.filter((r) => r.id !== recordId);
      // Optimistic instant state update (0ms UI reflex)
      setAttendanceRecords(updated);
      FastActionAgent.enqueueAttendanceSync(record.companyCode || compCode, updated);
      await StorageService.saveAttendanceRecords(updated, { deletedRecordId: recordId });

      FastActionAgent.enqueuePushNotification({
        title: '❌ İşe Giriş Talebiniz Reddedildi',
        message: `Yönetici ${user.name}, konum dışı işe giriş talebinizi onaylamadı.${reason ? ' Gerekçe: ' + reason : ''}`,
        targetMode: 'custom',
        targetUserIds: [record.userId],
        companyCode: (record.companyCode || user.companyCode || compCode || 'POLATLAR').toUpperCase(),
        url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
        collapseId: `att_rej_in_${record.id}`,
      });
    } else {
      const updatedRecord: AttendanceRecord = {
        ...record,
        status: 'checked_in',
        checkOutTime: undefined,
        checkOutLat: undefined,
        checkOutLon: undefined,
        checkOutAddress: undefined,
        checkOutDistance: undefined,
        checkOutOutside: undefined,
        checkOutApprovalStatus: 'rejected',
        workDurationMinutes: undefined,
      };
      ApprovalShield.recordAttendance(updatedRecord);
      const updated = [...attendanceRecords];
      updated[idx] = updatedRecord;
      // Optimistic instant state update (0ms UI reflex)
      setAttendanceRecords(updated);
      FastActionAgent.enqueueAttendanceSync(record.companyCode || compCode, updated);
      await StorageService.saveAttendanceRecords(updated);

      FastActionAgent.enqueuePushNotification({
        title: '❌ İşten Çıkış Talebiniz Reddedildi',
        message: `Yönetici ${user.name}, konum dışı çıkış talebinizi onaylamadı.${reason ? ' Gerekçe: ' + reason : ''}`,
        targetMode: 'custom',
        targetUserIds: [record.userId],
        companyCode: (record.companyCode || user.companyCode || compCode || 'POLATLAR').toUpperCase(),
        url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
        collapseId: `att_rej_out_${record.id}`,
      });
    }

    SystemLogger.warn(
      'MESAI_ONAY',
      `Yönetici ${user.name}, ${record.userName} personelinin ${actionType === 'checkin' ? 'işe giriş' : 'işten çıkış'} onay talebini REDDETTİ.${reason ? ' Gerekçe: ' + reason : ''}`
    );

    return { success: true, message: 'Talep reddedildi.' };
  };

  const cancelAttendanceRequest = async (
    recordId: string
  ): Promise<{ success: boolean; message: string }> => {
    if (!user) return { success: false, message: 'Kullanıcı bulunamadı.' };
    const idx = attendanceRecords.findIndex((r) => r.id === recordId && r.userId === user.id);
    if (idx === -1) {
      return { success: false, message: 'Talebiniz bulunamadı.' };
    }
    const record = attendanceRecords[idx];

    if (record.status === 'pending_checkin_approval') {
      const updated = attendanceRecords.filter((r) => r.id !== recordId);
      setAttendanceRecords(updated);
      await StorageService.saveAttendanceRecords(updated);
      return { success: true, message: 'Giriş onay talebiniz iptal edildi.' };
    } else if (record.status === 'pending_checkout_approval') {
      const updatedRecord: AttendanceRecord = {
        ...record,
        status: 'checked_in',
        checkOutTime: undefined,
        checkOutLat: undefined,
        checkOutLon: undefined,
        checkOutAddress: undefined,
        checkOutDistance: undefined,
        checkOutOutside: undefined,
        checkOutApprovalStatus: undefined,
        workDurationMinutes: undefined,
      };
      const updated = [...attendanceRecords];
      updated[idx] = updatedRecord;
      setAttendanceRecords(updated);
      await StorageService.saveAttendanceRecords(updated);
      return { success: true, message: 'Çıkış onay talebiniz iptal edildi.' };
    }
    return { success: false, message: 'İptal edilecek bekleyen talep bulunamadı.' };
  };

  const deleteAttendanceRecord = async (id: string) => {
    const targetRec = attendanceRecords.find((r) => r.id === id);
    const updated = attendanceRecords.filter((r) => r.id !== id);
    setAttendanceRecords(updated);
    if (targetRec?.userId) {
      ShiftReminderService.resetShiftAlertsForUsers(
        [targetRec.userId],
        targetRec.date,
        targetRec.companyCode || compCode
      );
    }
    await StorageService.saveAttendanceRecords(updated, { deletedRecordId: id });
  };

  const updateAttendanceRecord = async (id: string, updates: Partial<AttendanceRecord>) => {
    const updated = attendanceRecords.map((r) => (r.id === id ? { ...r, ...updates } : r));
    setAttendanceRecords(updated);
    await StorageService.saveAttendanceRecords(updated);
  };

  const refreshAttendance = useCallback(async () => {
    const [loc, recs, branchList] = await Promise.all([
      StorageService.getWorkplaceLocation(),
      StorageService.getAttendanceRecords(),
      StorageService.getBranches(),
    ]);
    if (loc) setWorkplaceLocation(loc);
    const shielded = ApprovalShield.applyToAttendance(recs);
    setAttendanceRecords(shielded);
    if (branchList && Array.isArray(branchList)) {
      setBranches(branchList);
    }
  }, []);

  const applyCariDataState = (res: {
    cariler: string[];
    cariItems?: CariItem[];
    updatedAt: string | null;
    total: number;
  }) => {
    setCariler(res.cariler || []);
    setCariItems(res.cariItems || []);
    setCarilerUpdatedAt(res.updatedAt);
    setCarilerTotal(res.total);
  };

  const addCariItem = async (data: {
    name: string;
    address?: string;
    phone?: string;
    tcNo?: string;
    taxNo?: string;
  }): Promise<CariItem> => {
    const cleanName = data.name.trim();
    if (!cleanName) {
      throw new Error('Cari ismi zorunludur.');
    }
    const cleanPhone = data.phone ? data.phone.replace(/\D/g, '') : '';
    const cleanTc = data.tcNo ? data.tcNo.replace(/\D/g, '').slice(0, 11) : '';
    const cleanTax = data.taxNo ? data.taxNo.replace(/\D/g, '').slice(0, 10) : '';
    const cleanAddress = data.address ? data.address.trim() : '';

    const now = Date.now();
    const newItem: CariItem = {
      id: generateId(),
      name: cleanName,
      address: cleanAddress,
      phone: cleanPhone,
      tcNo: cleanTc,
      taxNo: cleanTax,
      createdAt: now,
      createdBy: user?.id,
      createdByName: user?.name,
    };

    const existingFiltered = cariItems.filter(
      (i) => i.name.trim().toLocaleLowerCase('tr-TR') !== cleanName.toLocaleLowerCase('tr-TR')
    );
    const nextItems = [...existingFiltered, newItem].sort((a, b) =>
      a.name.localeCompare(b.name, 'tr')
    );
    const nextNames = nextItems.map((i) => i.name);
    const nowIso = new Date().toISOString();

    applyCariDataState({
      cariler: nextNames,
      cariItems: nextItems,
      updatedAt: nowIso,
      total: nextItems.length,
    });

    const saved = await StorageService.saveCarilerData({
      updatedAt: nowIso,
      database: `${compCode} Cariler`,
      total: nextItems.length,
      cariler: nextNames,
      cariItems: nextItems,
      isUserManaged: true,
    });
    applyCariDataState(saved);
    return newItem;
  };

  const updateCariItem = async (
    id: string,
    data: Partial<Omit<CariItem, 'id' | 'createdAt'>>
  ): Promise<void> => {
    const now = Date.now();
    const nextItems = cariItems
      .map((item) => {
        if (item.id !== id) return item;
        const nextName = data.name !== undefined ? data.name.trim() : item.name;
        return {
          ...item,
          name: nextName || item.name,
          address: data.address !== undefined ? data.address.trim() : item.address,
          phone: data.phone !== undefined ? data.phone.replace(/\D/g, '') : item.phone,
          tcNo: data.tcNo !== undefined ? data.tcNo.replace(/\D/g, '').slice(0, 11) : item.tcNo,
          taxNo: data.taxNo !== undefined ? data.taxNo.replace(/\D/g, '').slice(0, 10) : item.taxNo,
          updatedAt: now,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'tr'));

    const nextNames = nextItems.map((i) => i.name);
    const nowIso = new Date().toISOString();

    applyCariDataState({
      cariler: nextNames,
      cariItems: nextItems,
      updatedAt: nowIso,
      total: nextItems.length,
    });

    const saved = await StorageService.saveCarilerData({
      updatedAt: nowIso,
      database: `${compCode} Cariler`,
      total: nextItems.length,
      cariler: nextNames,
      cariItems: nextItems,
      isUserManaged: true,
    });
    applyCariDataState(saved);
  };

  const deleteCariItem = async (id: string): Promise<void> => {
    const nextItems = cariItems.filter((item) => item.id !== id);
    const nextNames = nextItems.map((i) => i.name);
    const nowIso = new Date().toISOString();

    applyCariDataState({
      cariler: nextNames,
      cariItems: nextItems,
      updatedAt: nowIso,
      total: nextItems.length,
    });

    const saved = await StorageService.saveCarilerData({
      updatedAt: nowIso,
      database: `${compCode} Cariler`,
      total: nextItems.length,
      cariler: nextNames,
      cariItems: nextItems,
      isUserManaged: true,
    });
    applyCariDataState(saved);
  };

  const clearAllCariler = async (): Promise<void> => {
    const nowIso = new Date().toISOString();
    applyCariDataState({
      cariler: [],
      cariItems: [],
      updatedAt: nowIso,
      total: 0,
    });
    await StorageService.saveCarilerData({
      updatedAt: nowIso,
      database: `${compCode} Cariler`,
      total: 0,
      cariler: [],
      cariItems: [],
      isUserManaged: true,
    });
  };

  const loadBundledCarilerTemplate = async (): Promise<number> => {
    const res = await StorageService.loadBundledCarilerTemplate();
    applyCariDataState(res);
    return res.total;
  };

  const downloadCariTemplateExcel = () => {
    StorageService.downloadCariTemplateExcel();
  };

  const importCarilerFromExcelFile = async (file: File): Promise<number> => {
    const res = await StorageService.importCarilerFromExcel(file);
    applyCariDataState(res);
    return res.total;
  };

  const exportCarilerToExcelFile = () => {
    StorageService.exportCarilerToExcel(cariItems.length > 0 ? cariItems : cariler);
  };

  const refreshCariler = async () => {
    const res = await StorageService.getCarilerData();
    applyCariDataState(res);
  };

  // ==========================================
  // STAFF LEAVE REQUESTS (HOURLY / DAILY)
  // ==========================================

  const requestLeave = async (params: {
    leaveType: 'hourly' | 'daily';
    date: string;
    endDate?: string;
    startTime?: string;
    endTime?: string;
    durationText: string;
    reason: string;
  }): Promise<{ success: boolean; message: string }> => {
    if (!user) {
      return { success: false, message: 'Oturum açmış kullanıcı bulunamadı.' };
    }

    const newRequest: LeaveRequest = {
      id: generateId(),
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      leaveType: params.leaveType,
      date: params.date,
      endDate: params.endDate,
      startTime: params.startTime,
      endTime: params.endTime,
      durationText: params.durationText,
      reason: params.reason,
      status: 'pending',
      requestedAt: Date.now(),
    };

    const updated = [newRequest, ...leaveRequests];
    setLeaveRequests(updated);
    await StorageService.saveLeaveRequests(updated);

    // Format date details for notification
    let details = '';
    try {
      const dateFormatted = new Date(params.date).toLocaleDateString('tr-TR');
      if (params.leaveType === 'hourly') {
        details = `${dateFormatted} saat ${params.startTime || ''}-${params.endTime || ''} (${params.durationText})`;
      } else {
        const endFormatted =
          params.endDate && params.endDate !== params.date
            ? ` - ${new Date(params.endDate).toLocaleDateString('tr-TR')}`
            : '';
        details = `${dateFormatted}${endFormatted} (${params.durationText})`;
      }
    } catch {
      details = `${params.date} (${params.durationText})`;
    }

    // Send OneSignal Push Notification to Admins (non-blocking)
    const leaveComp = (user.companyCode || compCode || 'POLATLAR').toUpperCase();
    FastActionAgent.enqueuePushNotification({
      title: `📝 Yeni İzin Talebi: ${user.name}`,
      message: `${user.name}, ${details} ${
        params.leaveType === 'hourly' ? 'Saatlik' : 'Günlük'
      } İzin talebinde bulundu. Neden: ${params.reason}`,
      targetMode: 'admin',
      targetUserIds: getCompanyAdminIds(leaveComp),
      excludeUserIds: [user.id],
      companyCode: leaveComp,
      url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
      collapseId: `leave_req_${newRequest.id}`,
    });

    return {
      success: true,
      message: 'İzin talebiniz başarıyla oluşturuldu ve yönetici onayına iletildi.',
    };
  };

  const approveLeaveRequest = async (
    requestId: string
  ): Promise<{ success: boolean; message: string }> => {
    if (!user) return { success: false, message: 'Oturum açmış kullanıcı bulunamadı.' };
    const req = leaveRequests.find((r) => r.id === requestId);
    if (!req) return { success: false, message: 'İzin talebi bulunamadı.' };

    const updatedReq: LeaveRequest = {
      ...req,
      status: 'approved' as const,
      reviewedBy: user.name,
      reviewedAt: Date.now(),
    };

    ApprovalShield.recordLeave(updatedReq);

    const updated = leaveRequests.map((r) =>
      r.id === requestId ? updatedReq : r
    );

    setLeaveRequests(updated);
    await StorageService.saveLeaveRequests(updated);

    // Notify employee via push notification (non-blocking)
    FastActionAgent.enqueuePushNotification({
      title: '✅ İzin Talebiniz Onaylandı',
      message: `Sayın ${req.userName}, ${
        req.leaveType === 'hourly' ? 'saatlik' : 'günlük'
      } izin talebiniz (${req.durationText}) onaylandı.`,
      targetUserIds: [req.userId],
      targetMode: 'custom',
      companyCode: (user?.companyCode || compCode || 'POLATLAR').toUpperCase(),
      url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
      collapseId: `leave_app_${req.id}`,
    });

    return {
      success: true,
      message: `${req.userName} kullanıcısının izin talebi onaylandı.`,
    };
  };

  const rejectLeaveRequest = async (
    requestId: string,
    reason?: string
  ): Promise<{ success: boolean; message: string }> => {
    if (!user) return { success: false, message: 'Oturum açmış kullanıcı bulunamadı.' };
    const req = leaveRequests.find((r) => r.id === requestId);
    if (!req) return { success: false, message: 'İzin talebi bulunamadı.' };

    const updatedReq: LeaveRequest = {
      ...req,
      status: 'rejected' as const,
      reviewedBy: user.name,
      reviewedAt: Date.now(),
      reviewNote: reason,
    };

    ApprovalShield.recordLeave(updatedReq);

    const updated = leaveRequests.map((r) =>
      r.id === requestId ? updatedReq : r
    );

    setLeaveRequests(updated);
    await StorageService.saveLeaveRequests(updated);

    // Notify employee via push notification (non-blocking)
    FastActionAgent.enqueuePushNotification({
      title: '❌ İzin Talebiniz Reddedildi',
      message: `Sayın ${req.userName}, ${
        req.leaveType === 'hourly' ? 'saatlik' : 'günlük'
      } izin talebiniz reddedildi.${reason ? ` Gerekçe: ${reason}` : ''}`,
      targetUserIds: [req.userId],
      targetMode: 'custom',
      companyCode: (user?.companyCode || compCode || 'POLATLAR').toUpperCase(),
      url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
      collapseId: `leave_rej_${req.id}`,
    });

    return {
      success: true,
      message: `${req.userName} kullanıcısının izin talebi reddedildi.`,
    };
  };

  const cancelLeaveRequest = async (
    requestId: string
  ): Promise<{ success: boolean; message: string }> => {
    if (!user) return { success: false, message: 'Oturum açmış kullanıcı bulunamadı.' };
    const req = leaveRequests.find((r) => r.id === requestId && (r.userId === user.id || isUserAdmin(user)));
    if (!req) return { success: false, message: 'İptal edilecek izin talebi bulunamadı.' };

    const updated = leaveRequests.filter((r) => r.id !== requestId);
    setLeaveRequests(updated);
    const targetComp = (user?.companyCode || compCode || 'POLATLAR').toUpperCase();
    await StorageService.saveLeaveRequests(updated, targetComp);

    if (req.status === 'approved' && isUserAdmin(user) && req.userId !== user.id) {
      FastActionAgent.enqueuePushNotification({
        title: 'ℹ️ İzin İptal Bilgisi',
        message: `Sayın ${req.userName}, ${req.date} tarihindeki izniniz yöneticiniz (${user.name}) tarafından kaldırılmıştır. Mesainiz aktiftir.`,
        targetUserIds: [req.userId],
        targetMode: 'custom',
        companyCode: targetComp,
        url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
        collapseId: `leave_can_${req.id}`,
      });
    }

    return {
      success: true,
      message: `${req.userName} kullanıcısının izin kaydı başarıyla kaldırıldı.`,
    };
  };

  const deleteLeaveRequest = async (requestId: string): Promise<void> => {
    const req = leaveRequests.find((r) => r.id === requestId);
    const updated = leaveRequests.filter((r) => r.id !== requestId);
    setLeaveRequests(updated);
    const targetComp = (user?.companyCode || compCode || 'POLATLAR').toUpperCase();
    await StorageService.saveLeaveRequests(updated, targetComp);

    // If was approved and canceled by admin, send push notification to user
    if (req && req.status === 'approved' && user && isUserAdmin(user) && req.userId !== user.id) {
      FastActionAgent.enqueuePushNotification({
        title: 'ℹ️ İzin İptal Bilgisi',
        message: `Sayın ${req.userName}, ${req.date} tarihindeki izniniz yöneticiniz (${user.name}) tarafından kaldırılmıştır. Mesainiz aktiftir.`,
        targetUserIds: [req.userId],
        targetMode: 'custom',
        companyCode: targetComp,
        url: 'https://saha-takip-beige.vercel.app/?tab=staff_tracking',
        collapseId: `leave_can_${req.id}`,
      });
    }
  };

  const markSecurityLogsAsRead = async (): Promise<void> => {
    const updated = securityLogs.map((l) => ({ ...l, read: true }));
    setSecurityLogs(updated);
    await StorageService.saveSecurityLogs(updated);
  };

  const deleteSecurityLog = async (logId: string): Promise<void> => {
    const updated = securityLogs.filter((l) => l.id !== logId);
    setSecurityLogs(updated);
    await StorageService.saveSecurityLogs(updated);
  };

  const clearAllSecurityLogs = async (): Promise<void> => {
    setSecurityLogs([]);
    await StorageService.saveSecurityLogs([]);
  };

  // Active alarm checker for managers (Only admins hear/see timed follow-up alarms)
  useEffect(() => {
    if (!user || !isUserAdmin(user)) {
      if (activeRingingAlarm) {
        NotificationService.stopAlarmSound();
        setActiveRingingAlarm(null);
      }
      return;
    }

    const checkAlarms = () => {
      const now = Date.now();
      let triggeredAlarm: TimedFollowUp | null = null;
      let triggerResult: ReturnType<typeof checkMilestoneTrigger> = null;

      for (const item of timedFollowUps) {
        if (item.status !== 'pending') continue;
        const res = checkMilestoneTrigger(item, now);
        if (res && res.shouldTrigger) {
          triggeredAlarm = item;
          triggerResult = res;
          break;
        }
      }

      if (triggeredAlarm && triggerResult) {
        const { milestoneKey, milestoneLabel, consumedMilestones } = triggerResult;

        if (
          !activeRingingAlarm ||
          activeRingingAlarm.id !== triggeredAlarm.id ||
          activeRingingAlarm.currentMilestoneKey !== milestoneKey
        ) {
          const isActualDue = milestoneKey === 'due' || milestoneKey === 'snooze_due';
          if (isActualDue) {
            const alarmWithMilestone: TimedFollowUp = {
              ...triggeredAlarm,
              currentMilestoneLabel: milestoneLabel,
              currentMilestoneKey: milestoneKey,
            };
            setActiveRingingAlarm(alarmWithMilestone);
          }

          if (triggeredAlarm.soundAlarm !== false) {
            if (isActualDue) {
              NotificationService.playAlarmSound({ maxDurationSec: 12 });
            } else {
              NotificationService.playChime();
            }
          }

          const title = `⏰ Süreli Takip (${milestoneLabel}): ${triggeredAlarm.cariName}`;
          const body = triggeredAlarm.description || `Cari takip hatırlatması: ${milestoneLabel}`;
          const followUpUrl = 'https://saha-takip-beige.vercel.app/?tab=timed_follow_ups';
          NotificationService.sendNotification(title, body, followUpUrl, {
            tag: `tfu_alarm_${triggeredAlarm.id}_${milestoneKey}`,
            skipIfVisible: true,
          });

          if (triggeredAlarm.sendPush !== false) {
            OneSignalService.sendPushNotification({
              title,
              message: body,
              targetMode: 'admin',
              targetUserIds: getCompanyAdminIds(user.companyCode || 'POLATLAR'),
              companyCode: user.companyCode || 'POLATLAR',
              url: followUpUrl,
              collapseId: `tfu_alarm_${triggeredAlarm.id}_${milestoneKey}`,
            }).catch(() => {});
          }

          // Persist the consumed milestone(s) immediately so that the same milestone never fires again
          const existingMilestones = triggeredAlarm.notifiedMilestones || [];
          const mergedMilestones = Array.from(new Set([...existingMilestones, ...consumedMilestones]));
          const updated = timedFollowUps.map((it) =>
            it.id === triggeredAlarm!.id
              ? {
                  ...it,
                  notifiedMilestones: mergedMilestones,
                  currentMilestoneLabel: milestoneLabel,
                  currentMilestoneKey: milestoneKey,
                  notified: milestoneKey === 'due' ? true : it.notified,
                }
              : it
          );
          setTimedFollowUps(updated);
          StorageService.saveTimedFollowUps(updated).catch(() => {});
        }
      }
    };

    checkAlarms();
    const timer = setInterval(checkAlarms, 8000);
    return () => {
      clearInterval(timer);
    };
  }, [timedFollowUps, user, activeRingingAlarm]);

  // Mola Süresi Aşım Takipçisi (Yönetici Uyarısı):
  // Mola süresi dolduğu halde (örn. 60 dk veya şube kotası bittiğinde) moladan dönmeyen personeller için
  // Yöneticiye otomatik "⚠️ Xxxxx XXXXXXX'in mola süresi doldu (X dk), henüz molayı bitirmedi!" bildirimi gönderir.
  useEffect(() => {
    if (!user || !isUserAdmin(user)) return;
    const activeComp = (user.companyCode || compCode || 'POLATLAR').trim().toUpperCase();
    if (dataCompanyCode.toUpperCase() !== activeComp) return;

    const storageKey = `@saha_takip_seen_break_overtime_${user.id}_${activeComp}`;

    const checkBreakOvertimes = () => {
      const now = Date.now();
      const todayStr = new Date().toISOString().split('T')[0];
      const seenSet = getStoredSet(storageKey);
      let seenChanged = false;
      let recordsMutated = false;

      const nextRecords = attendanceRecords.map((rec) => {
        if (!rec || rec.date !== todayStr || !rec.isOnBreak || rec.status !== 'checked_in') {
          return rec;
        }
        const recComp = (rec.companyCode || activeComp).trim().toUpperCase();
        if (recComp !== activeComp) return rec;

        const existingBreaks = Array.isArray(rec.breaks) ? rec.breaks : [];
        const openBreakIdx = existingBreaks.findIndex((b) => !b.endTime);
        const openBreak = openBreakIdx !== -1 ? existingBreaks[openBreakIdx] : existingBreaks[existingBreaks.length - 1];
        const breakStart = rec.currentBreakStartTime || openBreak?.startTime;
        if (!breakStart) return rec;

        const breakKey = openBreak?.id || `${rec.id}_${breakStart}`;
        if (seenSet.has(breakKey) || openBreak?.overtimeNotified) {
          if (!seenSet.has(breakKey)) {
            seenSet.add(breakKey);
            seenChanged = true;
          }
          return rec;
        }

        // Personelin şube veya merkez mola kotasını belirle
        let branchBreakMins: number | undefined;
        if (rec.branchId && branches.length > 0) {
          const b = branches.find((item) => item.id === rec.branchId);
          if (b?.maxBreakMinutes) branchBreakMins = b.maxBreakMinutes;
        }
        if (!branchBreakMins && rec.branchName && branches.length > 0) {
          const b = branches.find((item) => item.name === rec.branchName);
          if (b?.maxBreakMinutes) branchBreakMins = b.maxBreakMinutes;
        }
        if (!branchBreakMins && branches.length > 0) {
          const assignedB = branches.find((b) => b.assignedUserIds && b.assignedUserIds.includes(rec.userId));
          if (assignedB?.maxBreakMinutes) branchBreakMins = assignedB.maxBreakMinutes;
        }

        const quotaMinutes = branchBreakMins || workplaceLocation?.maxBreakMinutes || 60;
        const alreadyUsedMinutes = existingBreaks.reduce(
          (sum, b) => sum + (b.endTime && b.durationMinutes ? b.durationMinutes : 0),
          0
        );
        const allowedMinutes = quotaMinutes > alreadyUsedMinutes ? quotaMinutes - alreadyUsedMinutes : quotaMinutes;
        const elapsedMs = now - breakStart;

        if (elapsedMs >= allowedMinutes * 60 * 1000) {
          seenSet.add(breakKey);
          seenChanged = true;
          recordsMutated = true;

          const title = '⚠️ Personel Mola Süresi Doldu!';
          const body = `⚠️ ${rec.userName}'in mola süresi doldu (${allowedMinutes} dk), henüz molayı bitirmedi!`;
          const targetUrl = 'https://saha-takip-beige.vercel.app/?tab=staff_tracking&section=breaks';

          NotificationService.sendNotification(title, body, targetUrl, {
            tag: `break_over_adm_${breakKey}`,
            skipIfVisible: false,
          });
          setActiveToast({ title, body, tab: 'staff_tracking' });

          SystemLogger.warn('MOLA', body);

          // Eğer mola başlarken bulut bildirimi zamanlanmamışsa (veya eski mola kaydıysa), anında OneSignal üzerinden de ilet
          const uniqueSuffix = String(breakKey).replace(/[^a-zA-Z0-9]/g, '').slice(-12);
          FastActionAgent.enqueuePushNotification({
            title,
            message: body,
            targetMode: 'admin',
            excludeUserIds: [rec.userId],
            companyCode: activeComp,
            url: targetUrl,
            collapseId: `break_over_adm_${rec.userId}_${uniqueSuffix}`,
          });

          const updatedBreaks = existingBreaks.map((b, i) =>
            (openBreakIdx !== -1 ? i === openBreakIdx : i === existingBreaks.length - 1)
              ? { ...b, overtimeNotified: true }
              : b
          );

          return {
            ...rec,
            breaks: updatedBreaks,
          };
        }

        return rec;
      });

      if (seenChanged) {
        saveStoredSet(storageKey, seenSet);
      }

      if (recordsMutated) {
        setAttendanceRecords(nextRecords);
        StorageService.saveAttendanceRecords(nextRecords).catch(() => {});
      }
    };

    checkBreakOvertimes();
    const interval = setInterval(checkBreakOvertimes, 15000);
    return () => clearInterval(interval);
  }, [attendanceRecords, branches, workplaceLocation, user, compCode, dataCompanyCode]);

  const addTimedFollowUp = async (data: {
    cariName: string;
    description: string;
    dueDate: string;
    soundAlarm?: boolean;
    sendPush?: boolean;
  }) => {
    const newItemId = generateId();
    const companyCode = (user?.companyCode || 'POLATLAR').trim().toUpperCase();
    let onesignalNotificationId: string | undefined = undefined;

    // Pre-schedule cloud push notification via OneSignal send_after
    // This ensures notifications ring on locked phones even if the app is killed/closed!
    const targetDate = parseDueDateTime(data.dueDate);
    const now = Date.now();
    if (data.sendPush !== false && targetDate && targetDate.getTime() > now) {
      try {
        const pushRes = await OneSignalService.sendPushNotification({
          title: `⏰ Süreli Takip: ${data.cariName.trim()}`,
          message: data.description.trim() || 'Vakti gelen cari takip hatırlatması!',
          targetMode: 'admin',
          companyCode,
          url: 'https://saha-takip-beige.vercel.app/?tab=timed_follow_ups',
          sendAfter: targetDate.toISOString(),
          collapseId: `tfu_${newItemId}`,
        });
        if (pushRes?.data?.id) {
          onesignalNotificationId = pushRes.data.id;
        }
      } catch (err) {
        console.warn('Failed to pre-schedule OneSignal push for timed follow-up:', err);
      }
    }

    const newItem: TimedFollowUp = {
      id: newItemId,
      companyCode,
      cariName: data.cariName.trim(),
      description: data.description.trim(),
      dueDate: data.dueDate,
      status: 'pending',
      notified: false,
      soundAlarm: data.soundAlarm ?? true,
      sendPush: data.sendPush ?? true,
      onesignalNotificationId,
      createdAt: now,
      createdBy: user?.id,
      createdByName: user?.name || 'Yönetici',
    };
    const updated = [newItem, ...timedFollowUps];
    setTimedFollowUps(updated);
    await StorageService.saveTimedFollowUps(updated);
  };

  const updateTimedFollowUp = async (id: string, updates: Partial<TimedFollowUp>) => {
    const existingItem = timedFollowUps.find((item) => item.id === id);
    let newNotificationId = updates.onesignalNotificationId ?? existingItem?.onesignalNotificationId;

    // If dueDate changed and sendPush is enabled, cancel old schedule and schedule new one
    if (updates.dueDate && updates.dueDate !== existingItem?.dueDate) {
      if (existingItem?.onesignalNotificationId) {
        OneSignalService.cancelNotification(existingItem.onesignalNotificationId).catch(() => {});
        newNotificationId = undefined;
      }
      const targetDate = parseDueDateTime(updates.dueDate);
      if (
        (updates.sendPush !== false && existingItem?.sendPush !== false) &&
        targetDate &&
        targetDate.getTime() > Date.now()
      ) {
        try {
          const pushRes = await OneSignalService.sendPushNotification({
            title: `⏰ Süreli Takip: ${(updates.cariName || existingItem?.cariName || '').trim()}`,
            message: (updates.description || existingItem?.description || '').trim() || 'Vakti gelen cari takip hatırlatması!',
            targetMode: 'admin',
            companyCode: (user?.companyCode || 'POLATLAR').trim().toUpperCase(),
            url: 'https://saha-takip-beige.vercel.app/?tab=timed_follow_ups',
            sendAfter: targetDate.toISOString(),
            collapseId: `tfu_${id}`,
          });
          if (pushRes?.data?.id) {
            newNotificationId = pushRes.data.id;
          }
        } catch (err) {
          console.warn('Failed to update scheduled OneSignal push:', err);
        }
      }
    }

    const updated = timedFollowUps.map((item) => {
      if (item.id === id) {
        const res: TimedFollowUp = { ...item, ...updates, onesignalNotificationId: newNotificationId };
        if (updates.dueDate && updates.dueDate !== item.dueDate) {
          res.notified = false;
          res.snoozedUntil = undefined;
          res.notifiedMilestones = [];
          res.currentMilestoneLabel = undefined;
          res.currentMilestoneKey = undefined;
        }
        return res;
      }
      return item;
    });
    setTimedFollowUps(updated);
    await StorageService.saveTimedFollowUps(updated);
  };

  const deleteTimedFollowUp = async (id: string) => {
    if (activeRingingAlarm?.id === id) {
      NotificationService.stopAlarmSound();
      setActiveRingingAlarm(null);
    }
    const itemToDelete = timedFollowUps.find((item) => item.id === id);
    if (itemToDelete?.onesignalNotificationId) {
      OneSignalService.cancelNotification(itemToDelete.onesignalNotificationId).catch(() => {});
    }
    const updated = timedFollowUps.filter((item) => item.id !== id);
    setTimedFollowUps(updated);
    await StorageService.saveTimedFollowUps(updated);
  };

  const completeTimedFollowUp = async (id: string) => {
    if (activeRingingAlarm?.id === id) {
      NotificationService.stopAlarmSound();
      setActiveRingingAlarm(null);
    }
    const itemToComplete = timedFollowUps.find((item) => item.id === id);
    if (itemToComplete?.onesignalNotificationId) {
      OneSignalService.cancelNotification(itemToComplete.onesignalNotificationId).catch(() => {});
    }
    const updated = timedFollowUps.map((item) =>
      item.id === id
        ? {
            ...item,
            status: 'completed' as const,
            completedAt: Date.now(),
            completedByName: user?.name || 'Yönetici',
            notified: true,
          }
        : item
    );
    setTimedFollowUps(updated);
    await StorageService.saveTimedFollowUps(updated);
  };

  const snoozeTimedFollowUp = async (id: string, minutes: number = 15) => {
    NotificationService.stopAlarmSound();
    setActiveRingingAlarm(null);

    const existingItem = timedFollowUps.find((item) => item.id === id);
    if (existingItem?.onesignalNotificationId) {
      OneSignalService.cancelNotification(existingItem.onesignalNotificationId).catch(() => {});
    }

    const snoozeTargetDate = new Date(Date.now() + minutes * 60 * 1000);
    const newDueDate = snoozeTargetDate.toISOString();
    let newNotificationId: string | undefined = undefined;

    if (existingItem && existingItem.sendPush !== false) {
      try {
        const pushRes = await OneSignalService.sendPushNotification({
          title: `⏰ [Ertelendi] Süreli Takip: ${existingItem.cariName}`,
          message: existingItem.description || 'Ertelenen cari takip hatırlatması!',
          targetMode: 'admin',
          companyCode: (user?.companyCode || 'POLATLAR').trim().toUpperCase(),
          url: 'https://saha-takip-beige.vercel.app/?tab=timed_follow_ups',
          sendAfter: snoozeTargetDate.toISOString(),
          collapseId: `tfu_${id}`,
        });
        if (pushRes?.data?.id) {
          newNotificationId = pushRes.data.id;
        }
      } catch (err) {
        console.warn('Failed to schedule snoozed OneSignal push:', err);
      }
    }

    const updated = timedFollowUps.map((item) =>
      item.id === id
        ? {
            ...item,
            snoozedUntil: newDueDate,
            notified: false,
            onesignalNotificationId: newNotificationId,
          }
        : item
    );
    setTimedFollowUps(updated);
    await StorageService.saveTimedFollowUps(updated);
  };

  const dismissAlarm = async () => {
    NotificationService.stopAlarmSound();
    if (activeRingingAlarm) {
      const alarmId = activeRingingAlarm.id;
      const milestoneKey = activeRingingAlarm.currentMilestoneKey;
      setActiveRingingAlarm(null);
      const updated = timedFollowUps.map((item) => {
        if (item.id !== alarmId) return item;
        const currentMilestones = item.notifiedMilestones || [];
        const nextMilestones =
          milestoneKey && !currentMilestones.includes(milestoneKey)
            ? [...currentMilestones, milestoneKey]
            : currentMilestones;
        return {
          ...item,
          notified: milestoneKey === 'due' ? true : item.notified,
          notifiedMilestones: nextMilestones,
        };
      });
      setTimedFollowUps(updated);
      await StorageService.saveTimedFollowUps(updated);
    }
  };

  const refreshPersonalNotes = async () => {
    if (!user) return;
    try {
      const notes = await StorageService.getPersonalNotes(user.id);
      setPersonalNotes(notes);
    } catch (e) {
      console.warn('refreshPersonalNotes error:', e);
    }
  };

  const addPersonalNote = async (initialData?: Partial<PersonalNote>): Promise<PersonalNote> => {
    if (!user) throw new Error('Oturum açılmamış');
    const compCode = (user.companyCode || 'POLATLAR').trim().toUpperCase();
    const newNoteId = generateId();

    const newNote: PersonalNote = {
      id: newNoteId,
      userId: user.id,
      companyCode: compCode,
      title: initialData?.title || '',
      content: initialData?.content || '',
      color: initialData?.color || 'amber',
      isPinned: initialData?.isPinned || false,
      reminderDate: initialData?.reminderDate,
      reminderTime: initialData?.reminderTime,
      notified: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      ...initialData,
    };

    // Pre-schedule cloud push notification via OneSignal send_after
    // Delivers push even if app is killed / browser closed!
    if (newNote.reminderDate) {
      const timeStr = (newNote.reminderTime || '09:00').trim();
      const normalizedTime = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
      const targetTime = new Date(`${newNote.reminderDate}T${normalizedTime}`);
      if (!isNaN(targetTime.getTime()) && targetTime.getTime() > Date.now()) {
        try {
          const cariPrefix = newNote.cariName ? `[${newNote.cariName}] ` : '';
          const pushRes = await OneSignalService.sendPushNotification({
            title: '⏰ Kişisel Not Hatırlatıcısı',
            message: newNote.title
              ? `${cariPrefix}${newNote.title}: ${newNote.content || 'Hatırlatma vakti geldi.'}`
              : `${cariPrefix}${newNote.content || 'Kişisel notunuz için hatırlatma vakti geldi.'}`,
            targetMode: 'custom',
            targetUserIds: [user.id],
            companyCode: compCode,
            url: 'https://saha-takip-beige.vercel.app/?tab=personal_notes',
            sendAfter: targetTime.toISOString(),
            collapseId: `pnote_${newNoteId}`,
          });
          if (pushRes?.data?.id) {
            newNote.onesignalNotificationId = pushRes.data.id;
          }
        } catch (err) {
          console.warn('Failed to schedule OneSignal push for personal note:', err);
        }
      }
    }

    const updated = [newNote, ...personalNotes];
    setPersonalNotes(updated);
    StorageService.savePersonalNotes(user.id, updated).catch(console.error);
    return newNote;
  };

  const updatePersonalNote = async (id: string, updates: Partial<PersonalNote>) => {
    if (!user) return;
    const compCode = (user.companyCode || 'POLATLAR').trim().toUpperCase();
    const existing = personalNotes.find((n) => n.id === id);
    let newNotifId = updates.onesignalNotificationId ?? existing?.onesignalNotificationId;

    const dateChanged = updates.reminderDate !== undefined && updates.reminderDate !== existing?.reminderDate;
    const timeChanged = updates.reminderTime !== undefined && updates.reminderTime !== existing?.reminderTime;
    const nextDate = updates.reminderDate !== undefined ? updates.reminderDate : existing?.reminderDate;
    const nextTime = updates.reminderTime !== undefined ? updates.reminderTime : existing?.reminderTime;

    const shouldReschedule = dateChanged || timeChanged || (Boolean(nextDate) && !newNotifId);

    // 1. ANINDA GÜNCELLEME: UI ve state hiç beklemeden anında güncellensin
    const immediateProps: Partial<PersonalNote> = {
      ...updates,
      updatedAt: Date.now(),
      ...(dateChanged || timeChanged ? { notified: false } : {}),
    };

    setPersonalNotes((prev) => {
      const next = prev.map((n) => (n.id === id ? { ...n, ...immediateProps } : n));
      StorageService.savePersonalNotes(user.id, next).catch((err) => {
        console.warn('Error saving personal note updates:', err);
      });
      return next;
    });

    // 2. OneSignal bildirim zamanlamasını arka planda yönet
    if (!nextDate && existing?.onesignalNotificationId) {
      OneSignalService.cancelNotification(existing.onesignalNotificationId).catch(() => {});
      newNotifId = undefined;
    } else if (shouldReschedule && nextDate) {
      if (existing?.onesignalNotificationId) {
        OneSignalService.cancelNotification(existing.onesignalNotificationId).catch(() => {});
        newNotifId = undefined;
      }

      const timeStr = (nextTime || '09:00').trim();
      const normalizedTime = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
      const targetTime = new Date(`${nextDate}T${normalizedTime}`);
      if (!isNaN(targetTime.getTime()) && targetTime.getTime() > Date.now()) {
        const nextTitle = updates.title !== undefined ? updates.title : existing?.title;
        const nextContent = updates.content !== undefined ? updates.content : existing?.content;
        const nextCari = updates.cariName !== undefined ? updates.cariName : existing?.cariName;
        const cariPrefix = nextCari ? `[${nextCari}] ` : '';
        try {
          const pushRes = await OneSignalService.sendPushNotification({
            title: '⏰ Kişisel Not Hatırlatıcısı',
            message: nextTitle
              ? `${cariPrefix}${nextTitle}: ${nextContent || 'Hatırlatma vakti geldi.'}`
              : `${cariPrefix}${nextContent || 'Kişisel notunuz için hatırlatma vakti geldi.'}`,
            targetMode: 'custom',
            targetUserIds: [user.id],
            companyCode: compCode,
            url: 'https://saha-takip-beige.vercel.app/?tab=personal_notes',
            sendAfter: targetTime.toISOString(),
            collapseId: `pnote_${id}`,
          });
          if (pushRes?.data?.id) {
            newNotifId = pushRes.data.id;
            setPersonalNotes((prev) => {
              const next = prev.map((n) => (n.id === id ? { ...n, onesignalNotificationId: newNotifId } : n));
              StorageService.savePersonalNotes(user.id, next).catch(() => {});
              return next;
            });
          }
        } catch (err) {
          console.warn('Failed to reschedule OneSignal push for personal note:', err);
        }
      }
    }
  };

  const deletePersonalNote = async (id: string) => {
    if (!user) return;
    const target = personalNotes.find((n) => n.id === id);
    if (target?.onesignalNotificationId) {
      OneSignalService.cancelNotification(target.onesignalNotificationId).catch(() => {});
    }
    const updated = personalNotes.filter((n) => n.id !== id);
    setPersonalNotes(updated);
    await StorageService.savePersonalNotes(user.id, updated);
  };

    const togglePinPersonalNote = async (id: string) => {
    if (!user) return;
    const target = personalNotes.find((n) => n.id === id);
    if (!target) return;
    await updatePersonalNote(id, { isPinned: !target.isPinned });
  };

  // =========================================================================
  // RANDEVU & PERİYODİK BİLDİRİM MOTORU (4 KATMANLI KESİN BİLDİRİM GARANTİSİ)
  // =========================================================================
  const parseAppointmentTimestamp = (dateStr?: string, timeStr?: string): number => {
    if (!dateStr) return NaN;
    const cleanTime = (timeStr || '09:00').trim();
    const normalizedTime = cleanTime.length === 5 ? `${cleanTime}:00` : cleanTime;
    return new Date(`${dateStr}T${normalizedTime}`).getTime();
  };

  const scheduleAppointmentCloudPushes = async (
    item: AppointmentItem
  ): Promise<{ dueNotifId?: string; nextNotifId?: string }> => {
    const now = Date.now();
    const dueTs = parseAppointmentTimestamp(item.appointmentDate, item.appointmentTime);
    let dueNotifId: string | undefined;
    let nextNotifId: string | undefined;
    const targetComp = (item.companyCode || compCode || 'POLATLAR').trim().toUpperCase();

    // 1. Tam Randevu Saatinde Bulut Push Zamanla (Telefon kilitli / uygulama kapalıyken çalar)
    if (!item.dueNotified && !isNaN(dueTs) && dueTs > now + 15000) {
      try {
        const res = await OneSignalService.sendPushNotification({
          title: `🔔 RANDEVU VAKTİ: ${item.cariName || 'Randevu'}`,
          message: `📅 ${item.appointmentDate} Saat ${item.appointmentTime} randevunuzun vakti geldi!\n📝 ${item.description}`,
          targetMode: 'custom',
          targetUserIds: [item.userId],
          companyCode: targetComp,
          url: 'https://saha-takip-beige.vercel.app/?tab=home&modal=appointments',
          sendAfter: new Date(dueTs).toISOString(),
          collapseId: `appt_due_${item.id}`,
          multiChannelGuarantee: true,
        });
        if (res?.data?.id) {
          dueNotifId = res.data.id;
        }
      } catch (e) {
        console.warn('scheduleAppointmentCloudPushes due error:', e);
      }
    }

    // 2. Bir Sonraki Periyodik Hatırlatma İçin Bulut Push Zamanla
    if (
      item.repeatMinutes > 0 &&
      item.nextReminderAt &&
      item.nextReminderAt > now + 15000 &&
      (isNaN(dueTs) || Math.abs(item.nextReminderAt - dueTs) > 45000)
    ) {
      try {
        const isBeforeDue = !isNaN(dueTs) && item.nextReminderAt < dueTs;
        const remMinsToDue = !isNaN(dueTs) ? Math.max(1, Math.ceil((dueTs - item.nextReminderAt) / 60000)) : 0;
        const remTimeText =
          remMinsToDue >= 60
            ? `${Math.floor(remMinsToDue / 60)} saat ${remMinsToDue % 60 > 0 ? (remMinsToDue % 60) + ' dk' : ''}`
            : `${remMinsToDue} dk`;

        const res = await OneSignalService.sendPushNotification({
          title: isBeforeDue
            ? `⏰ Randevu Hatırlatması: ${item.cariName || 'Randevu'}`
            : `🚨 Randevu Takip Hatırlatması: ${item.cariName || 'Randevu'}`,
          message: isBeforeDue
            ? `🕒 Saat ${item.appointmentTime} randevunuza ${remTimeText} kaldı.\n📝 ${item.description}`
            : `⏰ ${item.appointmentDate} ${item.appointmentTime} randevunuz henüz tamamlanmadı.\n📝 ${item.description}`,
          targetMode: 'custom',
          targetUserIds: [item.userId],
          companyCode: targetComp,
          url: 'https://saha-takip-beige.vercel.app/?tab=home&modal=appointments',
          sendAfter: new Date(item.nextReminderAt).toISOString(),
          collapseId: `appt_rem_${item.id}`,
          multiChannelGuarantee: true,
        });
        if (res?.data?.id) {
          nextNotifId = res.data.id;
        }
      } catch (e) {
        console.warn('scheduleAppointmentCloudPushes nextReminder error:', e);
      }
    }

    return { dueNotifId, nextNotifId };
  };

  const triggerAppointmentTestNotification = async (
    cariName = 'Örnek Cari / Müşteri',
    description = 'Randevu bildirim ve ses sistemi aktif!'
  ): Promise<void> => {
    await NotificationService.requestPermission().catch(() => {});
    if (user) {
      OneSignalService.requestPermission({
        id: user.id,
        name: user.name,
        role: user.role,
      }).catch(() => {});
    }

    NotificationService.playAlarmSound({ maxDurationSec: 4 });
    const title = `🔔 Randevu Bildirimi: ${cariName}`;
    const body = `📝 ${description}`;

    await NotificationService.sendNotification(
      title,
      body,
      'https://saha-takip-beige.vercel.app/?tab=home&modal=appointments',
      {
        tag: `appt_test_${Date.now()}`,
        skipIfVisible: false,
      }
    ).catch(() => {});

    setActiveToast({
      title,
      body,
      tab: 'home',
      filter: 'appointments',
    });

    if (user) {
      const targetComp = (user.companyCode || compCode || 'POLATLAR').trim().toUpperCase();
      OneSignalService.sendPushNotification({
        title,
        message: body,
        targetMode: 'custom',
        targetUserIds: [user.id],
        companyCode: targetComp,
        url: 'https://saha-takip-beige.vercel.app/?tab=home&modal=appointments',
        collapseId: `test_appt_${Date.now()}`,
        multiChannelGuarantee: true,
      }).catch(() => {});
    }
  };

  const addAppointment = async (data: {
    cariName: string;
    isManualCari?: boolean;
    description: string;
    appointmentDate: string;
    appointmentTime: string;
    repeatMinutes: number;
    repeatLabel?: string;
    remindBeforeDue?: boolean;
  }): Promise<AppointmentItem> => {
    if (!user) throw new Error('Oturum açmış kullanıcı bulunamadı.');
    const now = Date.now();
    const id = generateId();
    const targetComp = (user.companyCode || compCode || 'POLATLAR').trim().toUpperCase();
    const dueTs = parseAppointmentTimestamp(data.appointmentDate, data.appointmentTime);
    const repeatMins = Math.max(0, Number(data.repeatMinutes) || 0);
    const remindBefore = data.remindBeforeDue !== false;

    let nextReminderAt: number | undefined;
    if (repeatMins > 0) {
      if (remindBefore || isNaN(dueTs) || dueTs <= now) {
        nextReminderAt = now + repeatMins * 60 * 1000;
      } else {
        nextReminderAt = dueTs + repeatMins * 60 * 1000;
      }
    }

    const newItem: AppointmentItem = {
      id,
      userId: user.id,
      userName: user.name || user.username,
      companyCode: targetComp,
      cariName: data.cariName.trim() || 'Genel Randevu',
      isManualCari: Boolean(data.isManualCari),
      description: data.description.trim(),
      appointmentDate: data.appointmentDate,
      appointmentTime: data.appointmentTime,
      repeatMinutes: repeatMins,
      repeatLabel: data.repeatLabel,
      remindBeforeDue: remindBefore,
      nextReminderAt,
      lastRemindedAt: now,
      dueNotified: false,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    const updatedList = [newItem, ...appointments];
    setAppointments(updatedList);
    await StorageService.saveAppointments(updatedList);

    // Anında sesli + görsel onay bildirimi ver
    NotificationService.playChime();
    const confirmTitle = `📅 Randevu Kuruldu: ${newItem.cariName}`;
    const confirmBody =
      repeatMins > 0
        ? `${newItem.appointmentDate} Saat ${newItem.appointmentTime} • ${data.repeatLabel || repeatMins + ' dk\'da bir'} bildirim gönderilecek.`
        : `${newItem.appointmentDate} Saat ${newItem.appointmentTime} • Randevu saatinde bildirim gönderilecek.`;

    NotificationService.sendNotification(
      confirmTitle,
      confirmBody,
      'https://saha-takip-beige.vercel.app/?tab=home&modal=appointments',
      {
        tag: `appt_created_${id}`,
        skipIfVisible: false,
      }
    ).catch(() => {});

    setActiveToast({
      title: confirmTitle,
      body: confirmBody,
      tab: 'home',
      filter: 'appointments',
    });

    // Arka planda OneSignal bulut zamanlayıcılarını kur
    scheduleAppointmentCloudPushes(newItem)
      .then(({ dueNotifId, nextNotifId }) => {
        if (dueNotifId || nextNotifId) {
          setAppointments((prev) => {
            const next = prev.map((a) =>
              a.id === id
                ? {
                    ...a,
                    onesignalDueNotificationId: dueNotifId || a.onesignalDueNotificationId,
                    onesignalNextNotificationId: nextNotifId || a.onesignalNextNotificationId,
                  }
                : a
            );
            StorageService.saveAppointments(next).catch(() => {});
            return next;
          });
        }
      })
      .catch(() => {});

    return newItem;
  };

  const updateAppointment = async (id: string, updates: Partial<AppointmentItem>): Promise<void> => {
    const existing = appointments.find((a) => a.id === id);
    if (!existing) return;

    if (existing.onesignalDueNotificationId) {
      OneSignalService.cancelNotification(existing.onesignalDueNotificationId).catch(() => {});
    }
    if (existing.onesignalNextNotificationId) {
      OneSignalService.cancelNotification(existing.onesignalNextNotificationId).catch(() => {});
    }

    const now = Date.now();
    const nextDate = updates.appointmentDate ?? existing.appointmentDate;
    const nextTime = updates.appointmentTime ?? existing.appointmentTime;
    const nextRepeatMins =
      updates.repeatMinutes !== undefined ? Math.max(0, Number(updates.repeatMinutes) || 0) : existing.repeatMinutes;
    const nextRemindBefore =
      updates.remindBeforeDue !== undefined ? updates.remindBeforeDue : existing.remindBeforeDue !== false;
    const dueTs = parseAppointmentTimestamp(nextDate, nextTime);
    const scheduleChanged =
      updates.appointmentDate !== undefined ||
      updates.appointmentTime !== undefined ||
      updates.repeatMinutes !== undefined ||
      updates.remindBeforeDue !== undefined;

    let nextReminderAt = updates.nextReminderAt ?? existing.nextReminderAt;
    if (scheduleChanged) {
      if (nextRepeatMins > 0) {
        if (nextRemindBefore || isNaN(dueTs) || dueTs <= now) {
          nextReminderAt = now + nextRepeatMins * 60 * 1000;
        } else {
          nextReminderAt = dueTs + nextRepeatMins * 60 * 1000;
        }
      } else {
        nextReminderAt = undefined;
      }
    }

    const mergedItem: AppointmentItem = {
      ...existing,
      ...updates,
      repeatMinutes: nextRepeatMins,
      remindBeforeDue: nextRemindBefore,
      nextReminderAt,
      dueNotified: scheduleChanged && dueTs > now ? false : (updates.dueNotified ?? existing.dueNotified),
      onesignalDueNotificationId: undefined,
      onesignalNextNotificationId: undefined,
      updatedAt: now,
    };

    const nextList = appointments.map((a) => (a.id === id ? mergedItem : a));
    setAppointments(nextList);
    await StorageService.saveAppointments(nextList);

    if (mergedItem.status === 'pending') {
      scheduleAppointmentCloudPushes(mergedItem)
        .then(({ dueNotifId, nextNotifId }) => {
          if (dueNotifId || nextNotifId) {
            setAppointments((prev) => {
              const next = prev.map((a) =>
                a.id === id
                  ? {
                      ...a,
                      onesignalDueNotificationId: dueNotifId,
                      onesignalNextNotificationId: nextNotifId,
                    }
                  : a
              );
              StorageService.saveAppointments(next).catch(() => {});
              return next;
            });
          }
        })
        .catch(() => {});
    }
  };

  const deleteAppointment = async (id: string): Promise<void> => {
    if (activeRingingAppointment?.id === id) {
      NotificationService.stopAlarmSound();
      setActiveRingingAppointment(null);
    }
    const existing = appointments.find((a) => a.id === id);
    if (existing?.onesignalDueNotificationId) {
      OneSignalService.cancelNotification(existing.onesignalDueNotificationId).catch(() => {});
    }
    if (existing?.onesignalNextNotificationId) {
      OneSignalService.cancelNotification(existing.onesignalNextNotificationId).catch(() => {});
    }
    const nextList = appointments.filter((a) => a.id !== id);
    setAppointments(nextList);
    await StorageService.saveAppointments(nextList, { deletedId: id });
  };

  const completeAppointment = async (id: string): Promise<void> => {
    if (activeRingingAppointment?.id === id) {
      NotificationService.stopAlarmSound();
      setActiveRingingAppointment(null);
    }
    const existing = appointments.find((a) => a.id === id);
    if (existing?.onesignalDueNotificationId) {
      OneSignalService.cancelNotification(existing.onesignalDueNotificationId).catch(() => {});
    }
    if (existing?.onesignalNextNotificationId) {
      OneSignalService.cancelNotification(existing.onesignalNextNotificationId).catch(() => {});
    }
    const now = Date.now();
    const nextList = appointments.map((a) =>
      a.id === id
        ? {
            ...a,
            status: 'completed' as const,
            completedAt: now,
            nextReminderAt: undefined,
            dueNotified: true,
            onesignalDueNotificationId: undefined,
            onesignalNextNotificationId: undefined,
            updatedAt: now,
          }
        : a
    );
    setAppointments(nextList);
    await StorageService.saveAppointments(nextList);
  };

  const snoozeAppointment = async (id: string, minutes = 15): Promise<void> => {
    NotificationService.stopAlarmSound();
    setActiveRingingAppointment(null);
    const existing = appointments.find((a) => a.id === id);
    if (!existing) return;
    if (existing.onesignalNextNotificationId) {
      OneSignalService.cancelNotification(existing.onesignalNextNotificationId).catch(() => {});
    }
    const now = Date.now();
    const nextRem = now + Math.max(1, minutes) * 60 * 1000;
    const updatedItem: AppointmentItem = {
      ...existing,
      nextReminderAt: nextRem,
      snoozedUntil: nextRem,
      lastRemindedAt: now,
      updatedAt: now,
    };
    const nextList = appointments.map((a) => (a.id === id ? updatedItem : a));
    setAppointments(nextList);
    await StorageService.saveAppointments(nextList);
    scheduleAppointmentCloudPushes(updatedItem).catch(() => {});
  };

  const dismissAppointmentAlarm = () => {
    NotificationService.stopAlarmSound();
    setActiveRingingAppointment(null);
  };

  // Canlı Randevu & Periyodik Hatırlatıcı Kontrolcüsü (Her 5 saniyede bir + Arka Plan Web Worker)
  useEffect(() => {
    if (!user || !appointments || appointments.length === 0) return;

    const checkAppointmentsReminders = () => {
      const now = Date.now();
      let mutated = false;
      let ringingToSet: AppointmentItem | null = null;
      const toReschedule: AppointmentItem[] = [];

      const nextList = appointments.map((item) => {
        if (!item || item.status !== 'pending' || item.userId !== user.id) {
          return item;
        }

        const dueTs = parseAppointmentTimestamp(item.appointmentDate, item.appointmentTime);
        const isDueReached = !item.dueNotified && !isNaN(dueTs) && now >= dueTs;
        const isPeriodicReached =
          item.repeatMinutes > 0 &&
          Boolean(item.nextReminderAt) &&
          now >= (item.nextReminderAt || 0);

        if (!isDueReached && !isPeriodicReached) {
          return item;
        }

        // Aynı randevu için son 40 saniye içinde zaten uyarı tetiklendiyse mükerrer çalma
        if (item.lastRemindedAt && now - item.lastRemindedAt < 40000 && !isDueReached) {
          return item;
        }

        mutated = true;
        const intervalMs = item.repeatMinutes > 0 ? item.repeatMinutes * 60 * 1000 : 0;
        let nextRemAt: number | undefined = undefined;
        if (intervalMs > 0) {
          nextRemAt = now + intervalMs;
        }

        const updatedItem: AppointmentItem = {
          ...item,
          dueNotified: isDueReached ? true : item.dueNotified,
          lastRemindedAt: now,
          nextReminderAt: nextRemAt,
          updatedAt: now,
        };

        ringingToSet = updatedItem;
        toReschedule.push(updatedItem);

        const title = isDueReached
          ? `🔔 RANDEVU VAKTİ GELDİ: ${item.cariName || 'Randevu'}`
          : `⏰ Randevu Hatırlatması: ${item.cariName || 'Randevu'}`;

        const diffMins = !isNaN(dueTs) ? Math.ceil((dueTs - now) / 60000) : 0;
        const timeInfo =
          diffMins > 0
            ? `Randevu: ${item.appointmentDate} Saat ${item.appointmentTime} (${
                diffMins >= 60
                  ? `${Math.floor(diffMins / 60)} sa ${diffMins % 60} dk kaldı`
                  : `${diffMins} dk kaldı`
              })`
            : `Randevu Zamanı: ${item.appointmentDate} Saat ${item.appointmentTime}`;

        const body = `${timeInfo}\n📝 ${item.description}`;
        const alertTag = `appt_${item.id}_${Math.floor(now / 45000)}`;

        if (isDueReached) {
          NotificationService.playAlarmSound({ maxDurationSec: 10 });
        } else {
          NotificationService.playChime();
        }

        NotificationService.sendNotification(
          title,
          body,
          'https://saha-takip-beige.vercel.app/?tab=home&modal=appointments',
          {
            tag: alertTag,
            skipIfVisible: false,
          }
        ).catch(() => {});

        setActiveToast({
          title,
          body,
          tab: 'home',
          filter: 'appointments',
        });

        // Ayrıca anlık donanım push bildirimini de tetikle (telefon kilitliyse uyandırır)
        OneSignalService.sendPushNotification({
          title,
          message: body,
          targetMode: 'custom',
          targetUserIds: [item.userId],
          companyCode: (item.companyCode || compCode || 'POLATLAR').toUpperCase(),
          url: 'https://saha-takip-beige.vercel.app/?tab=home&modal=appointments',
          collapseId: alertTag,
          multiChannelGuarantee: true,
        }).catch(() => {});

        return updatedItem;
      });

      if (mutated) {
        if (ringingToSet) {
          setActiveRingingAppointment(ringingToSet);
        }
        setAppointments(nextList);
        StorageService.saveAppointments(nextList).catch(() => {});
        for (const itemToSched of toReschedule) {
          scheduleAppointmentCloudPushes(itemToSched).catch(() => {});
        }
      }
    };

    checkAppointmentsReminders();
    const interval = setInterval(checkAppointmentsReminders, 5000);

    // Arka plan sekme kısıtlamasından etkilenmeyen Web Worker zamanlayıcısı
    let apptWorker: Worker | null = null;
    let apptWorkerUrl: string | null = null;
    if (typeof window !== 'undefined' && typeof Worker !== 'undefined' && typeof Blob !== 'undefined') {
      try {
        const blob = new Blob(['setInterval(function(){postMessage(1);},5000);'], {
          type: 'application/javascript',
        });
        apptWorkerUrl = URL.createObjectURL(blob);
        apptWorker = new Worker(apptWorkerUrl);
        apptWorker.onmessage = () => {
          checkAppointmentsReminders();
        };
      } catch {}
    }

    const onFocusOrVis = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        checkAppointmentsReminders();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onFocusOrVis);
      document.addEventListener('visibilitychange', onFocusOrVis);
    }

    return () => {
      clearInterval(interval);
      if (apptWorker) {
        try {
          apptWorker.terminate();
        } catch {}
      }
      if (apptWorkerUrl) {
        try {
          URL.revokeObjectURL(apptWorkerUrl);
        } catch {}
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onFocusOrVis);
        document.removeEventListener('visibilitychange', onFocusOrVis);
      }
    };
  }, [appointments, user?.id, compCode]);

  // Check personal notes reminders while app is open / foreground
  useEffect(() => {
    if (!user || !personalNotes || personalNotes.length === 0) return;

    const checkPersonalNotesReminders = () => {
      const now = Date.now();
      const myNotes = personalNotes.filter((n) => n && n.userId === user.id);

      for (const note of myNotes) {
        if (!note.reminderDate || note.notified) continue;
        const timeStr = note.reminderTime || '09:00';
        const target = new Date(`${note.reminderDate}T${timeStr}:00`).getTime();
        if (!isNaN(target) && target <= now) {
          const isRepeating = Boolean(
            note.reminderRepeat &&
            note.reminderRepeat !== 'none' &&
            note.reminderRepeatMinutes &&
            note.reminderRepeatMinutes > 0
          );

          if (now - target < 2 * 60 * 60 * 1000 || isRepeating) {
            NotificationService.playChime();
            const repeatTag = isRepeating ? ' (Tekrarlayan)' : '';
            const title = `⏰ Kişisel Not Hatırlatıcısı${repeatTag}`;
            const body = note.title
              ? `${note.title}: ${note.content || 'Hatırlatma vakti geldi.'}`
              : (note.content || 'Kişisel notunuz için hatırlatma vakti geldi.');
            NotificationService.sendNotification(
              title,
              body,
              'https://saha-takip-beige.vercel.app/?tab=personal_notes',
              {
                tag: `pnote_${note.id}_${note.reminderDate}_${note.reminderTime || '09:00'}`,
                skipIfVisible: true,
              }
            );

            if (isRepeating && note.reminderRepeatMinutes) {
              const intervalMs = note.reminderRepeatMinutes * 60 * 1000;
              let nextTargetTime = target + intervalMs;
              while (nextTargetTime <= now) {
                nextTargetTime += intervalMs;
              }
              const nextDateObj = new Date(nextTargetTime);
              const yyyy = nextDateObj.getFullYear();
              const mm = String(nextDateObj.getMonth() + 1).padStart(2, '0');
              const dd = String(nextDateObj.getDate()).padStart(2, '0');
              const hh = String(nextDateObj.getHours()).padStart(2, '0');
              const min = String(nextDateObj.getMinutes()).padStart(2, '0');

              updatePersonalNote(note.id, {
                reminderDate: `${yyyy}-${mm}-${dd}`,
                reminderTime: `${hh}:${min}`,
                notified: false,
              });
            } else {
              updatePersonalNote(note.id, { notified: true });
            }
          } else {
            // 2 saatten eski geçmiş hatırlatmayı tekrar kontrol etmemek için notified olarak işaretle
            updatePersonalNote(note.id, { notified: true });
          }
        }
      }
    };

    checkPersonalNotesReminders();
    const interval = setInterval(checkPersonalNotesReminders, 8000);
    return () => clearInterval(interval);
  }, [personalNotes, user?.id]);

  // --- VARDİYA GİRİŞ (+15dk) & ÇIKIŞ (+5dk / +10dk) HATIRLATICI SERVİSİ (Her 10 saniyede bir + Ekran Açıldığında kontrol) ---
  // SADECE vardiya tahsis edilen personel için canlı veritabanı doğrulamasıyla çalışır (Yöneticiye gitmez).
  useEffect(() => {
    if (!shiftAssignments || shiftAssignments.length === 0) {
      return;
    }

    const handleToast = (t: { key: string; title: string; body: string; tab?: any }) => {
      showUniqueToast(t.key, {
        title: t.title,
        body: t.body,
        tab: (t.tab as TabType) || 'staff_tracking',
      });
    };

    const handleSyncUpdatedRecord = (updatedRecord: AttendanceRecord) => {
      setAttendanceRecords((prev) => {
        const idx = prev.findIndex((r) => r.id === updatedRecord.id);
        if (idx === -1) return prev;
        const updated = [...prev];
        updated[idx] = updatedRecord;
        StorageService.saveAttendanceRecordsLocal(updated).catch(() => {});
        FastActionAgent.enqueueAttendanceSync(compCode, updated);
        return updated;
      });
    };

    const runShiftRemindersWatcher = () => {
      // 0. Açık mesaisi devam eden vardiya personeli için OneSignal bulut çıkış yedeklerini (+5dk / +10dk) silahlandır
      ShiftReminderService.ensureActiveShiftBackupsArmed({
        attendanceRecords,
        shifts,
        shiftAssignments,
        leaveRequests,
        companyCode: compCode,
        onUpdateRecord: handleSyncUpdatedRecord,
      });

      // 1. Vardiya Başlangıç (+15. dakika) İşe Giriş Hatırlatıcısı
      ShiftReminderService.checkShiftCheckinReminders({
        attendanceRecords,
        shifts,
        shiftAssignments,
        leaveRequests,
        companyCode: compCode,
        currentUser: user || undefined,
        onShowToast: handleToast,
      });

      // 2. Vardiya Bitiş (+5. ve +10. dakika) İşten Çıkış Hatırlatıcısı
      // Not: Yerel attendanceRecords boş olsa dahi çağrılır; vardiya bitiş penceresinde canlı bulut kayıtlarını doğrular!
      ShiftReminderService.checkShiftCheckoutReminders({
        attendanceRecords,
        shifts,
        shiftAssignments,
        leaveRequests,
        companyCode: compCode,
        currentUser: user || undefined,
        onShowToast: handleToast,
        onUpdateRecord: handleSyncUpdatedRecord,
      });
    };

    runShiftRemindersWatcher();
    const shiftInterval = setInterval(runShiftRemindersWatcher, 10000);

    // Arka plan sekme kısıtlamasına (browser background tab throttling) takılmayan hafif Web Worker zamanlayıcısı
    let shiftWorker: Worker | null = null;
    let shiftWorkerUrl: string | null = null;
    if (typeof window !== 'undefined' && typeof Worker !== 'undefined' && typeof Blob !== 'undefined') {
      try {
        const blob = new Blob(['setInterval(function(){postMessage(1);},10000);'], {
          type: 'application/javascript',
        });
        shiftWorkerUrl = URL.createObjectURL(blob);
        shiftWorker = new Worker(shiftWorkerUrl);
        shiftWorker.onmessage = () => {
          runShiftRemindersWatcher();
        };
      } catch {
        // Fallback to standard setInterval above
      }
    }

    const onVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        runShiftRemindersWatcher();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onVisibilityOrFocus);
      window.addEventListener('online', onVisibilityOrFocus);
      document.addEventListener('visibilitychange', onVisibilityOrFocus);
    }

    return () => {
      clearInterval(shiftInterval);
      if (shiftWorker) {
        try {
          shiftWorker.terminate();
        } catch {}
      }
      if (shiftWorkerUrl) {
        try {
          URL.revokeObjectURL(shiftWorkerUrl);
        } catch {}
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onVisibilityOrFocus);
        window.removeEventListener('online', onVisibilityOrFocus);
        document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      }
    };
  }, [attendanceRecords, shifts, shiftAssignments, leaveRequests, compCode, user, showUniqueToast]);

  // --- MOLA BİTİŞ PUSH TETİKLEYİCİ (Uygulama Kill Edilmiş Personeli Uyandırma Garantisi) ---
  // Mola süresi dolan personelin cihazı kapalı/kill edilmiş olsa bile bulut zamanlayıcıya ek olarak
  // açık olan herhangi bir yönetici veya personel oturumu üzerinden aynı collapseId ile donanım push'u tetikler.
  useEffect(() => {
    if (!attendanceRecords || attendanceRecords.length === 0) return;

    const runBreakOvertimeWatcher = () => {
      const todayStr = new Date().toISOString().split('T')[0];
      const now = Date.now();
      let hasUpdates = false;

      const updatedList = attendanceRecords.map((r) => {
        if (r.date !== todayStr || !r.isOnBreak) return r;
        const breaksList = Array.isArray(r.breaks) ? r.breaks : [];
        if (breaksList.length === 0) return r;

        const lastIdx = breaksList.length - 1;
        const openBreak = breaksList[lastIdx];
        if (!openBreak || openBreak.endTime || openBreak.overtimeNotified) return r;

        // İlgili personelin şube / merkez mola hakkını hesapla
        let branchBreakMins: number | undefined;
        const assignedBranch = branches.find(
          (b) => b.assignedUserIds && b.assignedUserIds.includes(r.userId)
        );
        if (assignedBranch?.maxBreakMinutes) {
          branchBreakMins = assignedBranch.maxBreakMinutes;
        }
        if (!branchBreakMins && r.branchId) {
          const b = branches.find((item) => item.id === r.branchId);
          if (b?.maxBreakMinutes) branchBreakMins = b.maxBreakMinutes;
        }
        if (!branchBreakMins && r.branchName) {
          const b = branches.find((item) => item.name === r.branchName);
          if (b?.maxBreakMinutes) branchBreakMins = b.maxBreakMinutes;
        }

        const quotaMinutes = branchBreakMins || workplaceLocation?.maxBreakMinutes || 60;
        const previousBreaks = breaksList.slice(0, lastIdx);
        const alreadyUsedMinutes = previousBreaks.reduce((sum, b) => sum + (b.durationMinutes || 0), 0);
        const allowedMinutes =
          quotaMinutes > alreadyUsedMinutes ? quotaMinutes - alreadyUsedMinutes : quotaMinutes;

        const startTime = openBreak.startTime || r.currentBreakStartTime || now;
        const targetEndTime = startTime + allowedMinutes * 60 * 1000;

        if (now >= targetEndTime && now - targetEndTime < 2 * 60 * 60 * 1000) {
          const notifKey = `@saha_takip_break_over_push_${r.userId}_${openBreak.id || startTime}`;
          if (typeof window !== 'undefined' && localStorage.getItem(notifKey)) {
            return r;
          }
          if (typeof window !== 'undefined') {
            try {
              localStorage.setItem(notifKey, String(now));
            } catch {}
          }

          hasUpdates = true;
          const uniqueSuffix =
            openBreak.id ||
            new Date(targetEndTime).toISOString().slice(0, 16).replace(/[^0-9]/g, '');

          // Mola başlatan personelin telefonuna (uygulama kill edilmiş olsa dahi) anında donanım push'u gönder!
          OneSignalService.sendPushNotification({
            title: '☕ Mola Süreniz Doldu!',
            message: `Mola süreniz (${allowedMinutes} dk) doldu, lütfen mesaiye dönünüz!`,
            targetMode: 'custom',
            targetUserIds: [r.userId],
            companyCode: (r.companyCode || compCode || 'POLATLAR').toUpperCase(),
            collapseId: `break_over_${r.userId}_${uniqueSuffix}`,
            url: 'https://saha-takip-beige.vercel.app/?tab=attendance',
          }).catch(() => {});

          const nextBreaks = [...breaksList];
          nextBreaks[lastIdx] = { ...openBreak, overtimeNotified: true };
          return {
            ...r,
            breaks: nextBreaks,
          };
        }

        return r;
      });

      if (hasUpdates) {
        setAttendanceRecords(updatedList);
        StorageService.saveAttendanceRecords(updatedList).catch(() => {});
        FastActionAgent.enqueueAttendanceSync(compCode, updatedList);
      }
    };

    runBreakOvertimeWatcher();
    const breakInterval = setInterval(runBreakOvertimeWatcher, 15000);
    return () => clearInterval(breakInterval);
  }, [attendanceRecords, branches, workplaceLocation, compCode]);

  const [lastReadTime, setLastReadTime] = useState<number>(() => {
    if (typeof window !== 'undefined' && user?.id) {
      const val = localStorage.getItem(`@saha_takip_last_read_time_${user.id}`);
      if (val) return Number(val);
    }
    return Date.now() - 24 * 60 * 60 * 1000;
  });

  const [clearedNotificationsTime, setClearedNotificationsTime] = useState<number>(() => {
    if (typeof window !== 'undefined' && user?.id) {
      const val = localStorage.getItem(`@saha_takip_cleared_notifications_time_${user.id}`);
      if (val) return Number(val);
    }
    return 0;
  });

  useEffect(() => {
    if (typeof window !== 'undefined' && user?.id) {
      const val = localStorage.getItem(`@saha_takip_last_read_time_${user.id}`);
      if (val) {
        setLastReadTime(Number(val));
      } else {
        setLastReadTime(Date.now() - 24 * 60 * 60 * 1000);
      }
      const clearedVal = localStorage.getItem(`@saha_takip_cleared_notifications_time_${user.id}`);
      setClearedNotificationsTime(clearedVal ? Number(clearedVal) : 0);
    }
  }, [user?.id]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleCleared = (e: Event) => {
      const customEvt = e as CustomEvent<{ time?: number }>;
      const t = customEvt?.detail?.time || Date.now();
      setClearedNotificationsTime(t);
      setLastReadTime((prev) => Math.max(prev, t));
    };
    window.addEventListener('saha:notifications-cleared', handleCleared);
    return () => window.removeEventListener('saha:notifications-cleared', handleCleared);
  }, []);

  const markAllAsRead = async (): Promise<void> => {
    const now = Date.now();
    setLastReadTime(now);
    if (user?.id) {
      try {
        localStorage.setItem(`@saha_takip_last_read_time_${user.id}`, String(now));
        localStorage.setItem('@saha_takip_last_read_time', String(now));
      } catch {
        // ignore
      }
    }
    // Clear iOS PWA App Badge & Service Worker badge
    if (typeof navigator !== 'undefined' && 'clearAppBadge' in navigator) {
      try {
        (navigator as any).clearAppBadge().catch(() => {});
      } catch {}
    }
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
      try {
        navigator.serviceWorker.controller.postMessage({
          type: 'saha:clear-badge-notifications',
          count: 0,
        });
      } catch {}
    }
    // Stop any active ringing alarm
    if (activeRingingAlarm) {
      NotificationService.stopAlarmSound();
      setActiveRingingAlarm(null);
    }
    // Mark due timed follow-ups as notified so they don't ring or stay pending notification
    const hasDueUnnotified = timedFollowUps.some((item) => {
      if (item.status !== 'pending' || item.notified) return false;
      const targetDate = parseDueDateTime(item.snoozedUntil || item.dueDate);
      const targetTime = targetDate ? targetDate.getTime() : NaN;
      return !isNaN(targetTime) && targetTime <= now;
    });

    if (hasDueUnnotified) {
      const updatedFollowUps = timedFollowUps.map((item) => {
        if (item.status === 'pending' && !item.notified) {
          const targetDate = parseDueDateTime(item.snoozedUntil || item.dueDate);
          const targetTime = targetDate ? targetDate.getTime() : NaN;
          if (!isNaN(targetTime) && targetTime <= now) {
            return { ...item, notified: true };
          }
        }
        return item;
      });
      setTimedFollowUps(updatedFollowUps);
      StorageService.saveTimedFollowUps(updatedFollowUps).catch(() => {});
    }

    // Mark security logs as read in storage and state
    const updated = securityLogs.map((l) => ({ ...l, read: true }));
    setSecurityLogs(updated);
    await StorageService.saveSecurityLogs(updated);
  };

  const badgeCount = useMemo(() => {
    if (!user) return 0;
    let count = 0;
    const effectiveIsAdmin = isUserAdmin(user);
    const cutoffTime = Math.max(lastReadTime, clearedNotificationsTime);
    const now = Date.now();
    const isUnreadTime = (ts?: number) => {
      if (!ts || isNaN(ts)) return false;
      if (ts > now + 10000) return false;
      return ts > cutoffTime;
    };

    const currentCompanyCode = (
      viewingCompany?.code ||
      company?.code ||
      user.companyCode ||
      compCode ||
      'POLATLAR'
    ).trim().toUpperCase();
    const companyUserIds = new Set(
      (users || [])
        .filter((u) => (u.companyCode || 'POLATLAR').trim().toUpperCase() === currentCompanyCode)
        .map((u) => u.id)
    );

    if (effectiveIsAdmin) {
      // 1. Security Logs
      securityLogs.forEach((l) => {
        if (l.companyCode && l.companyCode.toUpperCase() !== currentCompanyCode) return;
        const logUid = l.attemptedUserId || l.boundUserId;
        if (logUid && companyUserIds.size > 0 && !companyUserIds.has(logUid)) return;
        if (currentCompanyCode === 'POLATLAR') {
          const detectedComp = UserService.getUserCompanyCode(l.attemptedUserId, l.attemptedUsername);
          if (detectedComp && detectedComp !== 'POLATLAR') return;
        }
        if (isUnreadTime(l.timestamp)) count++;
      });

      // 2. Leave Requests
      leaveRequests.forEach((req) => {
        if (req.companyCode) {
          if (req.companyCode.toUpperCase() !== currentCompanyCode) return;
        } else if (req.userId && companyUserIds.size > 0 && !companyUserIds.has(req.userId)) {
          return;
        }
        if (currentCompanyCode !== 'POLATLAR' && (req.userName === 'Mert Agcakaya' || req.userName === 'Murat POLAT')) return;
        if (isUnreadTime(req.requestedAt)) count++;
      });

      // 3. Attendance check-in / check-out items (matching NotificationListModal 1-to-1)
      attendanceRecords.forEach((att) => {
        if (att.companyCode) {
          if (att.companyCode.toUpperCase() !== currentCompanyCode) return;
        } else if (companyUserIds.size > 0 && !companyUserIds.has(att.userId)) {
          return;
        }
        if (currentCompanyCode !== 'POLATLAR' && (att.userName === 'Mert Agcakaya' || att.userName === 'Murat POLAT' || att.userName === 'Azizcan ISIYEL')) {
          return;
        }
        if (att.checkInOutside && att.checkInApprovalStatus === 'pending' && isUnreadTime(att.checkInTime)) {
          count++;
        }
        if (att.checkOutOutside && att.checkOutApprovalStatus === 'pending' && isUnreadTime(att.checkOutTime || att.checkInTime)) {
          count++;
        }
        if ((!att.checkInOutside || att.checkInApprovalStatus === 'approved') && att.checkInTime && isUnreadTime(att.checkInTime)) {
          count++;
        }
        if (att.checkOutTime && att.status === 'completed' && (!att.checkOutOutside || att.checkOutApprovalStatus === 'approved') && isUnreadTime(att.checkOutTime)) {
          count++;
        }
      });

      // 4 & 5. Work orders (pending approval & created by others)
      allNotes.forEach((n) => {
        if (currentCompanyCode !== 'POLATLAR' && (n.createdByName === 'Murat POLAT' || n.createdByName === 'Azizcan ISIYEL' || n.createdByName === 'Mert Agcakaya')) return;
        if (n.status === 'pending_approval') {
          if (companyUserIds.size > 0 && n.createdBy && !companyUserIds.has(n.createdBy) && n.completedBy && !companyUserIds.has(n.completedBy)) return;
          if (isUnreadTime(n.completedAt || n.createdAt)) count++;
        } else if (n.createdBy !== user.id) {
          if (companyUserIds.size > 0 && n.createdBy && !companyUserIds.has(n.createdBy)) return;
          if (isUnreadTime(n.createdAt)) count++;
        }
        // 8. Active reminders due
        if (n.reminderActive && n.reminderDate) {
          const remTime = new Date(n.reminderDate).getTime();
          if (!isNaN(remTime) && remTime <= now && isUnreadTime(remTime)) {
            count++;
          }
        }
      });

      // 6. Services from staff
      allServices.forEach((s) => {
        if (companyUserIds.size > 0 && s.createdBy && !companyUserIds.has(s.createdBy)) return;
        if (currentCompanyCode !== 'POLATLAR' && (s.createdByName === 'Murat POLAT' || s.createdByName === 'Azizcan ISIYEL' || s.createdByName === 'Mert Agcakaya')) return;
        if (s.createdBy !== user.id && isUnreadTime(s.createdAt)) {
          count++;
        }
      });

      // 7. Locations from staff
      allLocations.forEach((loc) => {
        if (companyUserIds.size > 0 && loc.createdBy && !companyUserIds.has(loc.createdBy)) return;
        if (currentCompanyCode !== 'POLATLAR' && (loc.createdByName === 'Murat POLAT' || loc.createdByName === 'Azizcan ISIYEL' || loc.createdByName === 'Mert Agcakaya')) return;
        if (loc.status === 'pending_approval') {
          if (isUnreadTime(loc.completedAt || loc.createdAt)) count++;
        } else if (loc.createdBy !== user.id) {
          if (isUnreadTime(loc.createdAt)) count++;
        }
      });

      // 9. Return / Warranty completed items
      returnWarrantyItems.forEach((item) => {
        if (item.status === 'completed' && item.completedAt && isUnreadTime(item.completedAt)) {
          count++;
        }
      });

      // 10. Timed follow-ups (due or shared)
      timedFollowUps.forEach((tfu) => {
        if (tfu.status === 'pending') {
          const targetDate = parseDueDateTime(tfu.snoozedUntil || tfu.dueDate);
          const targetTime = targetDate ? targetDate.getTime() : NaN;
          const isDue = !isNaN(targetTime) && targetTime <= now;
          if (isDue) {
            if (isUnreadTime(targetTime)) count++;
          } else if (tfu.createdBy && tfu.createdBy !== user.id) {
            if (isUnreadTime(tfu.createdAt || now)) count++;
          }
        }
      });
    } else {
      // Staff
      // 1. Leave requests reviewed
      leaveRequests.forEach((req) => {
        if (req.userId === user.id && (req.status === 'approved' || req.status === 'rejected')) {
          if (isUnreadTime(req.reviewedAt || req.requestedAt)) count++;
        }
      });

      // 2. Attendance check-in / check-out reviewed (separate check-in & check-out items)
      attendanceRecords.forEach((att) => {
        if (att.userId === user.id) {
          if (att.checkInApprovalStatus === 'approved' && att.checkInOutside && isUnreadTime(att.checkInApprovedAt || att.checkInTime)) {
            count++;
          }
          if (att.checkInApprovalStatus === 'rejected' && isUnreadTime(att.checkInTime)) {
            count++;
          }
          if (att.checkOutApprovalStatus === 'approved' && att.checkOutOutside && isUnreadTime(att.checkOutApprovedAt || att.checkOutTime || att.checkInTime)) {
            count++;
          }
          if (att.checkOutApprovalStatus === 'rejected' && isUnreadTime(att.checkOutTime || att.checkInTime)) {
            count++;
          }
        }
      });

      // 3, 4, 5, 6. Notes (assigned, approved, rejected, reminders)
      allNotes.forEach((n) => {
        const isTargetedToMe =
          n.createdBy !== user.id &&
          (n.targetMode === 'all' ||
            n.targetUserId === 'all' ||
            (n.targetMode === 'custom' && Array.isArray(n.targetUserIds) && n.targetUserIds.includes(user.id)) ||
            n.targetUserId === user.id);

        if (isTargetedToMe && isUnreadTime(n.createdAt)) {
          count++;
        }
        if (
          n.status === 'approved' &&
          (n.completedBy === user.id ||
            (Array.isArray(n.targetUserIds) && n.targetUserIds.includes(user.id)) ||
            n.targetUserId === user.id) &&
          isUnreadTime(n.approvedAt || n.createdAt)
        ) {
          count++;
        }
        if (
          n.status === 'rejected' &&
          (n.completedBy === user.id ||
            (Array.isArray(n.targetUserIds) && n.targetUserIds.includes(user.id)) ||
            n.targetUserId === user.id) &&
          isUnreadTime(n.rejectedAt || n.createdAt)
        ) {
          count++;
        }
        if (n.reminderActive && n.reminderDate && (n.createdBy === user.id || isTargetedToMe)) {
          const remTime = new Date(n.reminderDate).getTime();
          if (!isNaN(remTime) && remTime <= now && isUnreadTime(remTime)) {
            count++;
          }
        }
      });

      // 7. Admin reminders
      adminReminders.forEach((r) => {
        if (isUnreadTime(r.createdAt)) count++;
      });

      // 8. Approved / Rejected Locations
      allLocations.forEach((loc) => {
        if (loc.completedBy === user.id || loc.createdBy === user.id) {
          if (loc.status === 'approved' && isUnreadTime(loc.approvedAt || loc.createdAt)) {
            count++;
          } else if (loc.status === 'rejected' && isUnreadTime(loc.rejectedAt || loc.createdAt)) {
            count++;
          }
        }
      });

      // 9. Return / Warranty completed items
      returnWarrantyItems.forEach((item) => {
        if (item.status === 'completed' && item.completedAt && (item.createdBy === user.id || item.completedBy === user.id)) {
          if (isUnreadTime(item.completedAt)) count++;
        }
      });
    }

    return count;
  }, [
    allNotes,
    allServices,
    allLocations,
    securityLogs,
    leaveRequests,
    attendanceRecords,
    adminReminders,
    returnWarrantyItems,
    timedFollowUps,
    user,
    users,
    viewingCompany,
    company,
    compCode,
    lastReadTime,
    clearedNotificationsTime,
  ]);

  // --- App Badging API & Dynamic Launcher / Favicon Badge ---
  useEffect(() => {
    // 1. W3C App Badging API (Android PWA Launcher Icon / iOS 16.4+ / Windows & Mac Desktop PWA)
    if (typeof navigator !== 'undefined') {
      try {
        if ('setAppBadge' in navigator) {
          if (badgeCount > 0) {
            (navigator as any).setAppBadge(badgeCount).catch((err: any) => {
              console.debug('setAppBadge error:', err);
            });
          } else {
            (navigator as any).clearAppBadge().catch((err: any) => {
              console.debug('clearAppBadge error:', err);
            });
          }
        }
      } catch (e) {
        console.debug('App Badging API not supported:', e);
      }

      // 2. Clear any lingering tray/pop-up badge notifications and sync icon badge only
      try {
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.ready.then(async (reg) => {
            if (reg.active) {
              reg.active.postMessage({
                type: 'saha:clear-badge-notifications',
                count: badgeCount,
              });
            }

            // Explicitly close ANY lingering or pop-up badge notifications across all tags
            if (typeof window !== 'undefined' && 'Notification' in window) {
              try {
                const activeNotifs = await reg.getNotifications();
                activeNotifs.forEach((n) => {
                  if (
                    n.tag === 'saha-takip-badge' ||
                    (n.body && n.body.includes('bekleyen bildirim')) ||
                    (n.title === 'İş Takip' && n.body && n.body.includes('bekleyen'))
                  ) {
                    n.close();
                  }
                });
              } catch (e) {
                // ignore
              }
            }
          }).catch(() => {});
        }
      } catch (e) {
        // ignore
      }
    }

    // 3. Dynamic Title Update (e.g. "(3) İş Takip Portalı")
    if (typeof document !== 'undefined') {
      try {
        const baseTitle = 'İş Takip Sistemi';
        if (badgeCount > 0) {
          document.title = `(${badgeCount}) ${baseTitle}`;
        } else {
          document.title = baseTitle;
        }
      } catch (e) {
        // ignore
      }

      // 4. Dynamic Favicon Badge for Browser Tabs
      try {
        const link = document.querySelector<HTMLLinkElement>("link[rel*='icon']");
        if (link) {
          if (badgeCount <= 0) {
            link.href = '/favicon.png?v=12';
          } else {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.src = '/favicon.png?v=12';
            img.onload = () => {
              try {
                const canvas = document.createElement('canvas');
                canvas.width = 64;
                canvas.height = 64;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;

                // Draw base icon
                ctx.drawImage(img, 0, 0, 64, 64);

                // Draw notification circle in top-right
                const radius = 18;
                const x = 46;
                const y = 18;

                ctx.beginPath();
                ctx.arc(x, y, radius, 0, 2 * Math.PI);
                ctx.fillStyle = '#ef4444'; // Red badge
                ctx.fill();
                ctx.lineWidth = 3;
                ctx.strokeStyle = '#ffffff';
                ctx.stroke();

                // Draw badge count text
                ctx.fillStyle = '#ffffff';
                ctx.font = 'bold 20px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                const text = badgeCount > 99 ? '99+' : String(badgeCount);
                ctx.fillText(text, x, y + 1);

                link.href = canvas.toDataURL('image/png');
              } catch (e) {
                // ignore
              }
            };
          }
        }
      } catch (e) {
        // ignore
      }
    }
  }, [badgeCount]);

  return (
    <StorageContext.Provider
      value={{
        locations: visibleLocations,
        allLocations,
        standardTasks,
        notes: visibleNotes,
        allNotes,
        returnWarrantyItems,
        services: visibleServices,
        allServices,
        workplaceLocation,
        branches,
        attendanceRecords,
        adminReminders,
        cariler,
        cariItems,
        carilerUpdatedAt,
        carilerTotal,
        addCariItem,
        updateCariItem,
        deleteCariItem,
        clearAllCariler,
        loadBundledCarilerTemplate,
        downloadCariTemplateExcel,
        importCarilerFromExcelFile,
        exportCarilerToExcelFile,
        refreshCariler,
        timedFollowUps,
        activeRingingAlarm,
        addTimedFollowUp,
        updateTimedFollowUp,
        deleteTimedFollowUp,
        completeTimedFollowUp,
        snoozeTimedFollowUp,
        dismissAlarm,
        personalNotes,
        addPersonalNote,
        updatePersonalNote,
        deletePersonalNote,
        togglePinPersonalNote,
        refreshPersonalNotes,
        appointments,
        activeRingingAppointment,
        addAppointment,
        updateAppointment,
        deleteAppointment,
        completeAppointment,
        snoozeAppointment,
        dismissAppointmentAlarm,
        triggerAppointmentTestNotification,
        isLoading,
        activeToast,
        dismissToast,
        addLocation,
        deleteLocation,
        updateTaskStatus,
        addCustomTaskToLocation,
        deleteCustomTaskFromLocation,
        addStandardTask,
        deleteStandardTask,
        resetStandardTasks,
        updateLocationDetails,
        addPhotoToLocation,
        deletePhotoFromLocation,
        completeLocation,
        approveLocation,
        rejectLocation,
        addNote,
        updateNote,
        deleteNote,
        completeNote,
        approveNote,
        rejectNote,
        approveMultipleNotes,
        completeMultipleNotes,
        processNote,
        unprocessNote,
        processMultipleNotes,
        markNoteAsRead,
        updateNoteMaterials,
        addAdminReminder,
        updateAdminReminder,
        deleteAdminReminder,
        markReminderAsRead,
        addReturnWarrantyItem,
        updateReturnWarrantyItem,
        deleteReturnWarrantyItem,
        addService,
        updateService,
        deleteService,
        completeService,
        approveService,
        rejectService,
        updateWorkplaceLocation,
        addBranch,
        updateBranch,
        deleteBranch,
        assignStaffToBranch,
        updateBranchBreakMinutes,
        updateWorkplaceBreakMinutes,
        updateWorkplaceOutsideCheckInPolicy,
        shifts,
        shiftAssignments,
        createShift,
        updateShift,
        deleteShift,
        assignUserShift,
        removeUserShift,
        refreshShifts,
        jobApplications,
        addJobApplication,
        updateJobApplication,
        deleteJobApplication,
        updateJobApplicationStatus,
        convertApplicationToStaff,
        refreshJobApplications,
        salaryRecords,
        addSalaryPayment,
        updateSalaryPayment,
        deleteSalaryPayment,
        updateMonthSalarySettings,
        refreshSalaryRecords,
        departmentSalaries,
        saveDepartmentSalary,
        deleteDepartmentSalary,
        refreshDepartmentSalaries,
        accountingData,
        addAccountingTransaction,
        updateAccountingTransaction,
        deleteAccountingTransaction,
        addAccountingCategory,
        updateAccountingCategory,
        deleteAccountingCategory,
        saveDailyCashBalance,
        addCashRegister,
        deleteCashRegister,
        addDebtReceivable,
        updateDebtReceivable,
        deleteDebtReceivable,
        toggleDebtReceivableStatus,
        addFixedExpense,
        updateFixedExpense,
        bulkUpdateFixedExpenses,
        deleteFixedExpense,
        toggleFixedExpenseStatus,
        addQuotation,
        updateQuotation,
        deleteQuotation,
        addQuotationProduct,
        updateQuotationProduct,
        deleteQuotationProduct,
        addQuotationFooterTemplate,
        updateQuotationFooterTemplate,
        deleteQuotationFooterTemplate,
        updateQuotationSettings,
        refreshAccountingData,
        checkInStaff,
        checkOutStaff,
        startBreak,
        endBreak,
        endBreakForStaff,
        approveAttendance,
        rejectAttendance,
        cancelAttendanceRequest,
        deleteAttendanceRecord,
        updateAttendanceRecord,
        refreshAttendance,
        importBackupData,
        leaveRequests,
        requestLeave,
        approveLeaveRequest,
        rejectLeaveRequest,
        cancelLeaveRequest,
        deleteLeaveRequest,
        securityLogs,
        unreadLogsCount,
        lastReadTime,
        badgeCount,
        markAllAsRead,
        markSecurityLogsAsRead,
        deleteSecurityLog,
        clearAllSecurityLogs,
      }}
    >
      {children}
    </StorageContext.Provider>
  );
};

export const useStorage = () => {
  const context = useContext(StorageContext);
  if (!context) {
    throw new Error('useStorage must be used within a StorageProvider');
  }
  return context;
};
