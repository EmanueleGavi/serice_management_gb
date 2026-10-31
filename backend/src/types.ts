/** Shapes shared with the Android app (see android/core/.../Models.kt). */

export interface Job {
  jobId: string;
  jobName: string;
  projectName?: string;
  clientName?: string;
}

export interface TimeLogRequest {
  workDate: string; // yyyy-MM-dd
  jobId: string;
  hours: string; // HH:mm
  description: string;
  billable: boolean;
  source: "manual" | "voice";
}

export interface TimeLog {
  id: string;
  workDate: string;
  jobName?: string;
  projectName?: string;
  hours: string;
  description?: string;
  billable: boolean;
  approvalStatus?: string;
}

export interface LeaveRecord {
  id: string;
  leaveType: string;
  from: string;
  to: string;
  days?: number;
  hours?: string;
  status: string;
  reason?: string;
}

export interface Preferences {
  reminderTimes: string[];
  weekdaysOnly: boolean;
  emailReminders: boolean;
  emailConfirmations: boolean;
  timeZone: string;
}

export interface Employee {
  employeeId?: string;
  recordId?: string;
  name?: string;
  email: string;
}

export const defaultPreferences = (timeZone: string): Preferences => ({
  reminderTimes: ["12:30", "17:30"],
  weekdaysOnly: true,
  emailReminders: true,
  emailConfirmations: true,
  timeZone,
});
