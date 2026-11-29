export type ClinicRole = "PATIENT" | "DOCTOR" | "STAFF" | "ADMIN";

export function isClinicManagementRole(role: string): role is Exclude<ClinicRole, "PATIENT"> {
  return role === "DOCTOR" || role === "STAFF" || role === "ADMIN";
}

export function clinicRoleLabel(role?: ClinicRole): string {
  switch (role) {
    case "DOCTOR": return "Bác sĩ";
    case "ADMIN": return "Quản trị viên";
    case "STAFF": return "Nhân viên phòng khám";
    case "PATIENT": return "Bệnh nhân";
    default: return "Nhân viên phòng khám";
  }
}

export function sessionDisplayName(identity: SessionIdentity | null | undefined): string | undefined {
  const name = identity?.displayName?.trim();
  return name && name !== identity?.role ? name : undefined;
}

export type SessionStatus = "loading" | "authenticated" | "unauthenticated" | "locked";

export interface SessionIdentity {
  id: string;
  role: ClinicRole;
  displayName?: string;
  email?: string;
  phone?: string;
}

export interface MfaEnrollmentInfo {
  factorId: string;
  secret: string;
  qrCode: string;
  challengeId: string;
}

export interface SignInResult {
  pendingMfa?: boolean;
  challengeId?: string;
  sessionId?: string;
  enrollment?: MfaEnrollmentInfo;
}

export interface Session {
  status: SessionStatus;
  identity: SessionIdentity | null;
  sessionId?: string;
  recovery?: {
    message: string;
    pending: boolean;
    retry(): Promise<void>;
  };
  getAccessToken(): Promise<string | null>;
  signIn(email: string, password: string): Promise<SignInResult | void>;
  verifyMfa?(code: string, challengeId?: string): Promise<{ requiresLoginCode: true } | void>;
  enrollMfa?(): Promise<MfaEnrollmentInfo>;
  unlockSession?(code: string): Promise<void>;
  recordActivity?(): Promise<void>;
  updateIdentity?(patch: Partial<Pick<SessionIdentity, "displayName" | "email" | "phone">>): void;
  signOut(): Promise<void>;
  handleUnauthorized?(): Promise<void>;
}

export const unauthenticatedSession: Session = {
  status: "unauthenticated",
  identity: null,
  async getAccessToken() {
    return null;
  },
  async signIn() {},
  async signOut() {},
};
