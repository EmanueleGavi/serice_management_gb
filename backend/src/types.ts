/** Shapes shared with the Android app (see android/core/.../Models.kt). */

export interface Customer {
  id: number;
  name: string;
  code?: string | null;
}

export interface Project {
  id: number;
  name: string;
  code?: string | null;
  customerId?: number | null;
  customerName?: string | null;
}

export interface ActivityType {
  id: number;
  name: string;
}

export interface Colleague {
  id: number;
  name: string;
  email: string;
}

export type ParticipantStatus = "pending" | "confirmed" | "rejected";
export type TripStatus = "pending" | "confirmed" | "partially_confirmed" | "cancelled";

export interface TripParticipant {
  userId: number;
  name: string;
  email: string;
  role: "organizer" | "participant";
  status: ParticipantStatus;
  respondedAt?: string | null;
  note?: string | null;
}

export interface Trip {
  id: number;
  tripDate: string;
  destination: string;
  customerName?: string | null;
  projectName?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  description?: string | null;
  status: TripStatus;
  organizer: Colleague;
  participants: TripParticipant[];
  /** Status of the calling user in this trip. */
  myStatus: ParticipantStatus;
  myRole: "organizer" | "participant";
}

export interface Activity {
  id: number;
  workDate: string;
  startTime?: string | null;
  endTime?: string | null;
  minutes: number;
  hours: string;
  customerId?: number | null;
  customerName?: string | null;
  projectId?: number | null;
  projectName?: string | null;
  activityTypeId?: number | null;
  activityTypeName?: string | null;
  location?: string | null;
  description: string;
  materials?: string | null;
  billable: boolean;
  source: string;
  tripId?: number | null;
  tripStatus?: TripStatus | null;
  createdAt: string;
}

export interface LeaveRecord {
  id: number;
  leaveType: string;
  from: string;
  to: string;
  hours?: string | null;
  days?: number | null;
  status: string;
  reason?: string | null;
  createdAt: string;
}

export interface Preferences {
  reminderTimes: string[];
  weekdaysOnly: boolean;
  emailReminders: boolean;
  emailConfirmations: boolean;
  /** Web Push reminders (PWA / browser). The Android app uses local notifications instead. */
  pushReminders: boolean;
  timeZone: string;
}

export interface UserRow {
  id: number;
  email: string;
  displayName: string | null;
  preferences: Preferences;
}

export const defaultPreferences = (timeZone: string): Preferences => ({
  reminderTimes: ["12:30", "17:30"],
  weekdaysOnly: true,
  emailReminders: true,
  emailConfirmations: true,
  pushReminders: true,
  timeZone,
});

export const formatMinutes = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
