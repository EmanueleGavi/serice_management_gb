/** Shapes returned by the backend (see backend/src/types.ts). */

export interface Customer {
  id: number;
  name: string;
  code?: string | null;
  isActive?: boolean;
}

export interface Project {
  id: number;
  name: string;
  code?: string | null;
  customerId?: number | null;
  customerName?: string | null;
  isActive?: boolean;
}

export interface ActivityType {
  id: number;
  name: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface AdminCatalog {
  customers: Customer[];
  projects: Project[];
  activityTypes: ActivityType[];
}

export interface Catalog {
  customers: Customer[];
  projects: Project[];
  activityTypes: ActivityType[];
  aiEnabled: boolean;
}

export interface Colleague {
  id: number;
  name: string;
  email: string;
}

export interface ActivityRequest {
  workDate: string;
  startTime?: string | null;
  endTime?: string | null;
  minutes?: number | null;
  customerId?: number | null;
  projectId?: number | null;
  activityTypeId?: number | null;
  location?: string | null;
  description: string;
  materials?: string | null;
  billable: boolean;
  source: "manual" | "voice";
  trip?: { destination: string; participantIds: number[] } | null;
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
  tripStatus?: string | null;
  createdAt: string;
}

export interface TripParticipant {
  userId: number;
  name: string;
  email: string;
  role: "organizer" | "participant";
  status: "pending" | "confirmed" | "rejected";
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
  status: "pending" | "confirmed" | "partially_confirmed" | "cancelled";
  organizer: Colleague;
  participants: TripParticipant[];
  myStatus: TripParticipant["status"];
  myRole: TripParticipant["role"];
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
  decisionNote?: string | null;
}

export interface AdminLeaveRecord extends LeaveRecord {
  userId: number;
  userName: string;
  userEmail: string;
}

export interface AdminUser {
  id: number;
  email: string;
  name: string | null;
  role: "employee" | "admin";
  isActive: boolean;
  lastLoginAt: string | null;
}

export interface LeaveRequest {
  leaveType: string;
  from: string;
  to: string;
  hours?: string | null;
  days?: number | null;
  reason?: string | null;
}

export interface ReportDraft {
  workDate: string | null;
  startTime: string | null;
  endTime: string | null;
  minutes: number | null;
  customerId: number | null;
  projectId: number | null;
  activityTypeId: number | null;
  location: string | null;
  description: string;
  materials: string | null;
  billable: boolean | null;
  isTrip: boolean;
  tripDestination: string | null;
  participants: Colleague[];
}

export interface Preferences {
  reminderTimes: string[];
  weekdaysOnly: boolean;
  emailReminders: boolean;
  emailConfirmations: boolean;
  pushReminders: boolean;
  timeZone: string;
}

export interface Profile {
  id: number;
  email: string;
  name: string | null;
  role: "employee" | "admin";
  preferences: Preferences;
}

/** GET /config.json: public settings of this installation. */
export interface PublicConfig {
  msalClientId: string;
  tenantId: string;
  apiScope: string;
  aiEnabled: boolean;
  pushPublicKey: string | null;
}
