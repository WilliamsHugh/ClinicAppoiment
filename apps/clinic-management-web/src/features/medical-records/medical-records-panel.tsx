"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  UserCheck,
} from "lucide-react";
import { EmptyState, ErrorState, PermissionDeniedState } from "../../components/states";
import { Alert, Badge, Button, ConfirmModal, Input, Modal, Skeleton } from "../../components/ui";
import { Pagination } from "../../components/pagination";
import { PageHeader } from "../../components/page-header";
import { ApiClientError } from "../../lib/api/client";
import { useSessionApiClient } from "../../lib/data/browser-data";
import { sessionScopeKey } from "../../lib/data/session-reads";
import { formatUpdatedTime } from "../../lib/data/refresh";
import { useSession } from "../../lib/session/session-context";
import type { Session } from "../../lib/session/session";
import { formatVietnamDateTime } from "../../lib/formatting/date-time";
import { AppointmentSelector, type AppointmentOption } from "./appointment-selector";
import { PrescriptionForm, type PrescriptionItem, type PrescriptionItemErrors } from "./prescription-form";
import { maskInsuranceNumber } from "../users/patient-lookup-drawer";
import styles from "./medical-records-panel.module.css";

export interface MedicalRecordItem {
  id: string;
  appointmentId: string;
  patientId: string;
  doctorId: string;
  symptoms?: string;
  diagnosis?: string;
  notes?: string;
  treatmentPlan?: string;
  prescription: PrescriptionItem[];
  status: "DRAFT" | "FINAL";
  version?: number;
  createdAt: string;
  appointmentCompletion?: "NOT_REQUESTED" | "PENDING" | "COMPLETED";
}

export interface PatientDetails {
  id: string;
  userId?: string;
  fullName?: string;
  dateOfBirth?: string;
  gender?: string;
  phone?: string;
  insuranceNumber?: string;
  emergencyContact?: string;
}

interface RecordForm {
  symptoms: string;
  diagnosis: string;
  notes: string;
  treatmentPlan: string;
  prescription: PrescriptionItem[];
}

interface Page<T> {
  items: T[];
  total?: number;
}

type ClinicalBody = Pick<RecordForm, "symptoms" | "diagnosis" | "notes" | "treatmentPlan" | "prescription">;
type ClinicalScope = {
  appointmentId: string;
  patientId: string;
  accessMode: "CURRENT_ENCOUNTER" | "AUTHORED_HISTORY";
  recordId?: string;
};
type ClinicalGrant = ClinicalScope & { id: string; expiresAt: number };
type ClinicalChallenge = { challengeId: string } & (
  | { purpose: "OPEN_CLINICAL_RECORDS"; scope: ClinicalScope; recordToLoad?: string }
  | { purpose: "FINALIZE_MEDICAL_RECORD"; contextId: string; expectedVersion: number; body: ClinicalBody }
);

const pageSize = 20;
// The Gateway can spend 8s verifying the session before a 20s upstream request.
const clinicalRequestOptions = { timeoutMs: 30_000 };
const emptyForm = (): RecordForm => ({
  symptoms: "", diagnosis: "", notes: "", treatmentPlan: "",
  prescription: [{ medicineName: "", dosage: "", frequency: "", duration: "" }],
});

function formFrom(record: MedicalRecordItem): RecordForm {
  return {
    symptoms: record.symptoms ?? "", diagnosis: record.diagnosis ?? "",
    notes: record.notes ?? "", treatmentPlan: record.treatmentPlan ?? "",
    prescription: record.prescription?.length ? record.prescription : emptyForm().prescription,
  };
}

function recordSummary(record: MedicalRecordItem): MedicalRecordItem {
  const { id, appointmentId, patientId, doctorId, status, version, createdAt, appointmentCompletion } = record;
  return { id, appointmentId, patientId, doctorId, status, version, createdAt, appointmentCompletion, prescription: [] };
}

function patientName(_patientId: string, name?: string | null): string {
  return name?.trim() || "Bệnh nhân ca khám";
}

function apiError(caught: unknown, message: string): ApiClientError {
  return caught instanceof ApiClientError ? caught : new ApiClientError(message, 0, "UNKNOWN_ERROR");
}

export function MedicalRecordsPanel() {
  const session = useSession();
  return <MedicalRecordsPanelWorkspace key={sessionScopeKey(session)} session={session} />;
}

function MedicalRecordsPanelWorkspace({ session }: { session: Session }) {
  const client = useSessionApiClient(session);
  const isDoctor = session.status === "authenticated" && session.identity?.role === "DOCTOR";
  const [appointments, setAppointments] = useState<AppointmentOption[]>([]);
  const [appointmentPage, setAppointmentPage] = useState(1);
  const [hasMoreAppointments, setHasMoreAppointments] = useState(false);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<ApiClientError | null>(null);
  const [records, setRecords] = useState<MedicalRecordItem[]>([]);
  const [recordPage, setRecordPage] = useState(1);
  const [recordTotal, setRecordTotal] = useState(0);
  const [recordsLoading, setRecordsLoading] = useState(true);
  const [recordsUpdatedAt, setRecordsUpdatedAt] = useState(0);
  const recordsRequest = useRef(0);
  const [recordsError, setRecordsError] = useState<ApiClientError | null>(null);
  const [selection, setSelection] = useState<{ appointmentId: string; record?: MedicalRecordItem; recordId?: string }>({ appointmentId: "" });
  const [selectedAppointment, setSelectedAppointment] = useState<AppointmentOption | null>(null);
  const [record, setRecord] = useState<MedicalRecordItem | null>(null);
  const [readGrant, setReadGrant] = useState<ClinicalGrant | null>(null);
  const selectionVersion = useRef(0);
  const [selectionLoading, setSelectionLoading] = useState(false);
  const [selectionError, setSelectionError] = useState<ApiClientError | null>(null);
  const [selectionRetry, setSelectionRetry] = useState(0);
  const [patientProfile, setPatientProfile] = useState<PatientDetails | null>(null);
  const [patientLoading, setPatientLoading] = useState(false);
  const [patientError, setPatientError] = useState(false);
  const [form, setForm] = useState<RecordForm>(emptyForm);
  const [dirty, setDirty] = useState(false);
  const [pendingSelection, setPendingSelection] = useState<typeof selection | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitInFlight = useRef(false);
  const draftIdempotencyKeyRef = useRef<string>("");
  const finalizeIdempotencyKeyRef = useRef<string>("");
  const [confirmFinal, setConfirmFinal] = useState(false);
  const [lastAttemptedStatus, setLastAttemptedStatus] = useState<"DRAFT" | "FINAL">("DRAFT");
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [serverError, setServerError] = useState<ApiClientError | null>(null);
  const [prescriptionErrors, setPrescriptionErrors] = useState<Record<number, PrescriptionItemErrors>>({});
  const [clinicalChallenge, setClinicalChallenge] = useState<ClinicalChallenge | null>(null);
  const [clinicalCode, setClinicalCode] = useState("");
  const openRecordButtonRef = useRef<HTMLButtonElement>(null);
  const [clinicalBusy, setClinicalBusy] = useState(false);
  const [clinicalError, setClinicalError] = useState<string | null>(null);
  const [historyRecords, setHistoryRecords] = useState<MedicalRecordItem[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const finalized = record?.status === "FINAL";
  const selectedAppointmentId = selection.appointmentId || record?.appointmentId || "";
  const selectedPatientId = record?.patientId || selectedAppointment?.patientId;
  const activeGrant = readGrant && readGrant.expiresAt > Date.now() &&
    readGrant.appointmentId === selectedAppointmentId && readGrant.patientId === selectedPatientId
    ? readGrant : null;
  const canEditEncounter = activeGrant?.accessMode === "CURRENT_ENCOUNTER" && selectedAppointment?.status === "CHECKED_IN" && !finalized;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const appointmentId = params.get("appointmentId") || "";
    const recordId = params.get("recordId") || undefined;
    if (appointmentId || recordId) setSelection({ appointmentId, recordId });
  }, []);

  const loadAppointments = useCallback(async (page = 1) => {
    setLoading(true);
    setFetchError(null);
    try {
      const result = await client.get<Page<AppointmentOption>>("/api/v1/appointments", {
        query: { status: "CHECKED_IN", page, limit: pageSize, include: "names" },
      });
      const items = result.data.items || [];
      setAppointments((previous) => page === 1 ? items : [...previous, ...items.filter((item) => !previous.some((a) => a.id === item.id))]);
      setAppointmentPage(page);
      setHasMoreAppointments(typeof result.data.total === "number" ? page * pageSize < result.data.total : items.length === pageSize);
    } catch (caught) {
      setFetchError(apiError(caught, "Không thể tải danh sách lịch hẹn."));
    } finally {
      setLoading(false);
    }
  }, [client]);

  const loadRecords = useCallback(async () => {
    const version = ++recordsRequest.current;
    setRecordsLoading(true);
    setRecordsError(null);
    try {
      const result = await client.get<Page<MedicalRecordItem>>("/api/v1/medical-records", {
        query: { page: recordPage, limit: pageSize, scope: "authored", view: "summary" },
      });
      if (recordsRequest.current !== version) return;
      setRecords((result.data.items || []).map(recordSummary));
      setRecordsUpdatedAt(Date.now());
      setRecordTotal(result.data.total ?? result.data.items.length);
    } catch (caught) {
      if (recordsRequest.current === version) setRecordsError(apiError(caught, "Không thể tải danh sách hồ sơ khám."));
    } finally {
      if (recordsRequest.current === version) setRecordsLoading(false);
    }
  }, [client, recordPage]);

  useEffect(() => { if (isDoctor) void loadAppointments(); }, [isDoctor, loadAppointments]);
  useEffect(() => {
    if (isDoctor) void loadRecords();
    return () => { recordsRequest.current += 1; };
  }, [isDoctor, loadRecords]);

  const closeClinicalAccess = useCallback(() => {
    selectionVersion.current += 1;
    setReadGrant(null);
    setRecord((previous) => previous ? recordSummary(previous) : null);
    setSelectedAppointment((previous) => previous ? { ...previous, reason: undefined } : null);
    setPatientProfile(null);
    setPatientLoading(false);
    setPatientError(false);
    setHistoryRecords(null);
    setHistoryLoading(false);
    setForm(emptyForm());
    setDirty(false);
    setConfirmFinal(false);
    setClinicalChallenge(null);
    setClinicalCode("");
    setClinicalBusy(false);
  }, []);

  useEffect(() => {
    if (!readGrant) return;
    const expire = () => {
      if (Date.now() < readGrant.expiresAt) return;
      closeClinicalAccess();
      setClinicalError("Quyền đọc hồ sơ đã hết hạn. Vui lòng xác minh lại.");
    };
    const timer = setTimeout(expire, Math.max(0, readGrant.expiresAt - Date.now()));
    document.addEventListener("visibilitychange", expire);
    window.addEventListener("focus", expire);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
      window.removeEventListener("focus", expire);
    };
  }, [closeClinicalAccess, readGrant]);

  useEffect(() => {
    if (!isDoctor) return;
    selectionVersion.current += 1;
    setReadGrant(null);
    setHistoryRecords(null);
    setHistoryLoading(false);
    setClinicalChallenge(null);
    setClinicalBusy(false);
    setClinicalError(null);
    if (!selection.appointmentId && !selection.recordId && !selection.record) {
      setRecord(null);
      setSelectedAppointment(null);
      setSelectionLoading(false);
      setSelectionError(null);
      return;
    }
    let active = true;
    const controller = new AbortController();
    setSelectionLoading(true);
    setSelectionError(null);
    setPatientProfile(null);
    setPatientError(false);
    setSelectedAppointment(null);
    setRecord(null);
    setForm(emptyForm());
    setDirty(false);
    setSuccessMessage(null);
    setServerError(null);
    setPrescriptionErrors({});
    setHistoryRecords(null);
    setHistoryError(null);
    const load = async () => {
      try {
        let selectedRecord = selection.record ?? null;
        if (selection.recordId) {
          const result = await client.get<MedicalRecordItem>(`/api/v1/medical-records/${encodeURIComponent(selection.recordId)}`, { ...clinicalRequestOptions, query: { view: "summary" }, signal: controller.signal });
          selectedRecord = result.data;
        } else if (!selectedRecord) {
          const result = await client.get<Page<MedicalRecordItem>>("/api/v1/medical-records", {
            query: { appointmentId: selection.appointmentId, scope: "authored", view: "summary", page: 1, limit: 1 }, signal: controller.signal,
          });
          // Keep the appointment boundary even if an older provider ignores the filter.
          selectedRecord = result.data.items.find((item) => item.appointmentId === selection.appointmentId) ?? null;
        }
        if (!active) return;
        const appointmentId = selectedRecord?.appointmentId || selection.appointmentId;
        setRecord(selectedRecord ? recordSummary(selectedRecord) : null);
        const localAppointment = appointments.find((a) => a.id === appointmentId);
        let appointment = localAppointment;
        if (!appointment) {
          try {
            const result = await client.get<AppointmentOption>(`/api/v1/appointments/${encodeURIComponent(appointmentId)}`, { query: { view: "summary", include: "names" }, signal: controller.signal });
            appointment = result.data;
          } catch (caught) {
            if (!selectedRecord) throw caught;
          }
        }
        if (!active) return;
        if (appointment && appointment.id === appointmentId) {
          const { id, patientId, doctorId, scheduledStartAt, status, patientName, patientSummary } = appointment;
          setSelectedAppointment({ id, patientId, doctorId, scheduledStartAt, status, patientName, patientSummary });
        }
      } catch (caught) {
        if (active) setSelectionError(apiError(caught, "Không thể tải hồ sơ của ca đã chọn. Vui lòng thử lại."));
      } finally {
        if (active) setSelectionLoading(false);
      }
    };
    void load();
    return () => { active = false; selectionVersion.current += 1; controller.abort(); };
    // Pagination and background refresh must never replace an open draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, isDoctor, selection, selectionRetry]);

  const applySelection = (next: typeof selection) => {
    draftIdempotencyKeyRef.current = "";
    finalizeIdempotencyKeyRef.current = "";
    closeClinicalAccess();
    setSelectionLoading(Boolean(next.appointmentId || next.recordId || next.record));
    setSelection(next);
  };

  const changeSelection = (next: typeof selection) => {
    if (submitting) return;
    if (dirty) { setPendingSelection(next); return; }
    applySelection(next);
  };

  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);

  const updateForm = (patch: Partial<RecordForm>) => {
    setForm((previous) => ({ ...previous, ...patch }));
    setDirty(true);
    setSuccessMessage(null);
  };

  const validate = () => {
    const errors: Record<number, PrescriptionItemErrors> = {};
    form.prescription.forEach((item, index) => {
      if (Object.values(item).some((value) => value.trim())) {
        const row: PrescriptionItemErrors = {};
        if (!item.medicineName.trim()) row.medicineName = "Thiếu tên thuốc";
        if (!item.dosage.trim()) row.dosage = "Thiếu liều lượng";
        if (!item.frequency.trim()) row.frequency = "Thiếu tần suất";
        if (!item.duration.trim()) row.duration = "Thiếu thời gian";
        if (Object.keys(row).length) errors[index] = row;
      }
    });
    setPrescriptionErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const clinicalBody = (): ClinicalBody => ({
    symptoms: form.symptoms.trim(), diagnosis: form.diagnosis.trim(),
    notes: form.notes.trim(), treatmentPlan: form.treatmentPlan.trim(),
    prescription: form.prescription.filter((item) => item.medicineName.trim()),
  });

  const beginChallenge = async (purpose: ClinicalChallenge["purpose"], context: Record<string, unknown>): Promise<string> => {
    const factors = await client.get<{ items: Array<{ factorId: string; type: string; status: string }> }>("/api/v1/auth/mfa/factors", clinicalRequestOptions);
    const factor = factors.data.items.find((item) => item.type === "totp" && item.status === "verified");
    if (!factor) throw new Error("Mở Hồ sơ cá nhân → Bảo mật và phiên đăng nhập để thiết lập TOTP.");
    const challenge = await client.post<{ challengeId: string }>("/api/v1/auth/mfa/challenges", {
      ...clinicalRequestOptions,
      body: { factorId: factor.factorId, purpose, context },
    });
    return challenge.data.challengeId;
  };

  const canOpenEncounter = selectedAppointment?.status === "CHECKED_IN" && !finalized;
  const startClinicalOperation = async (purpose: ClinicalChallenge["purpose"]) => {
    if (!selectedAppointmentId || !selectedPatientId || clinicalBusy || selectionLoading) return;
    if (purpose === "FINALIZE_MEDICAL_RECORD" && !canEditEncounter) return;
    const version = selectionVersion.current;
    setClinicalBusy(true);
    setClinicalError(null);
    try {
      if (purpose === "OPEN_CLINICAL_RECORDS") {
        if (!canOpenEncounter && !record) return;
        const scope: ClinicalScope = {
          appointmentId: selectedAppointmentId,
          patientId: selectedPatientId,
          accessMode: canOpenEncounter ? "CURRENT_ENCOUNTER" : "AUTHORED_HISTORY",
          ...(!canOpenEncounter && record ? { recordId: record.id } : {}),
        };
        const challengeId = await beginChallenge(purpose, scope);
        if (version !== selectionVersion.current) return;
        setClinicalChallenge({ challengeId, purpose, scope, recordToLoad: record?.id });
      } else {
        const body = clinicalBody();
        const expectedVersion = record?.version ?? (record ? 1 : 0);
        const context = await client.post<{ contextId: string; contentDigest: string }>("/api/v1/medical-records/finalization-contexts", {
          body: { appointmentId: selectedAppointmentId, ...(record ? { recordId: record.id } : {}), expectedVersion, record: body },
        });
        if (version !== selectionVersion.current) return;
        const challengeContext = { contextId: context.data.contextId, contentDigest: context.data.contentDigest,
          ...(record ? { recordId: record.id } : {}) };
        const challengeId = await beginChallenge(purpose, challengeContext);
        if (version !== selectionVersion.current) return;
        setClinicalChallenge({ challengeId, purpose, contextId: context.data.contextId, expectedVersion, body });
      }
      setClinicalCode("");
      setConfirmFinal(false);
    } catch (caught) {
      if (version === selectionVersion.current) {
        setClinicalError(caught instanceof Error ? caught.message : "Không thể bắt đầu xác minh TOTP.");
        setConfirmFinal(false);
      }
    } finally {
      if (version === selectionVersion.current) setClinicalBusy(false);
    }
  };

  const loadPatientProfile = async (grant: ClinicalGrant, version: number) => {
    setPatientLoading(true);
    setPatientError(false);
    try {
      const result = await client.get<PatientDetails>(`/api/v1/patients/${encodeURIComponent(grant.patientId)}`, {
        ...clinicalRequestOptions, query: { appointmentId: grant.appointmentId }, headers: { "X-Clinical-Grant": grant.id },
      });
      if (version !== selectionVersion.current || grant.expiresAt <= Date.now()) return;
      if (result.data.id !== grant.patientId) throw new Error("Patient scope mismatch");
      setPatientProfile(result.data);
    } catch (caught) {
      if (version !== selectionVersion.current || grant.expiresAt <= Date.now()) return;
      if (caught instanceof ApiClientError && (caught.status === 401 || caught.status === 403)) {
        closeClinicalAccess();
        setClinicalError("Quyền đọc ca khám không còn hiệu lực. Vui lòng xác minh lại.");
      } else {
        setPatientError(true);
      }
    } finally {
      if (version === selectionVersion.current) setPatientLoading(false);
    }
  };

  const verifyClinicalCode = async () => {
    const challenge = clinicalChallenge;
    if (!challenge || clinicalBusy || !/^\d{6}$/.test(clinicalCode)) return;
    const version = selectionVersion.current;
    setClinicalBusy(true);
    setClinicalError(null);
    try {
      const verified = await client.post<{ authorization?: { proofId: string } }>("/api/v1/auth/mfa/verify", {
        ...clinicalRequestOptions,
        body: { challengeId: challenge.challengeId, code: clinicalCode },
      });
      if (version !== selectionVersion.current) return;
      const proofId = verified.data.authorization?.proofId;
      if (!proofId) throw new Error("Máy chủ chưa cấp bằng chứng xác minh. Vui lòng thử lại.");
      setClinicalChallenge(null);
      if (challenge.purpose === "FINALIZE_MEDICAL_RECORD") {
        await executeSubmit("FINAL", { proofId, contextId: challenge.contextId, expectedVersion: challenge.expectedVersion, body: challenge.body });
        return;
      }

      const { scope, recordToLoad } = challenge;
      const response = await client.post<{ id?: string; grantId?: string; expiresAt: string }>("/api/v1/medical-records/access-grants", {
        ...clinicalRequestOptions,
        body: { verificationProofId: proofId, ...scope },
      });
      if (version !== selectionVersion.current) return;
      const grantId = response.data.grantId || response.data.id;
      const expiresAt = Date.parse(response.data.expiresAt);
      if (!grantId || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        throw new Error("Quyền đọc hồ sơ không còn hiệu lực.");
      }
      const grant: ClinicalGrant = { ...scope, id: grantId, expiresAt };
      const headers = { "X-Clinical-Grant": grant.id };
      const [appointment, detail] = await Promise.all([
        scope.accessMode === "CURRENT_ENCOUNTER"
          ? client.get<AppointmentOption>(`/api/v1/appointments/${encodeURIComponent(scope.appointmentId)}`, {
            ...clinicalRequestOptions, query: { view: "detail", include: "names" }, headers,
          }).then((result) => result.data)
          : null,
        recordToLoad
          ? client.get<MedicalRecordItem>(`/api/v1/medical-records/${encodeURIComponent(recordToLoad)}`, { ...clinicalRequestOptions, headers })
            .then((result) => result.data)
          : null,
      ]);
      if (version !== selectionVersion.current) return;
      if (expiresAt <= Date.now()) throw new Error("Quyền đọc hồ sơ đã hết hạn.");
      if ((scope.accessMode === "CURRENT_ENCOUNTER" && (!appointment || appointment.id !== scope.appointmentId ||
            appointment.patientId !== scope.patientId || appointment.status !== "CHECKED_IN")) ||
          (recordToLoad && (!detail || detail.id !== recordToLoad || detail.appointmentId !== scope.appointmentId ||
            detail.patientId !== scope.patientId))) {
        throw new Error("Dữ liệu trả về không thuộc ca khám đã xác minh.");
      }
      if (appointment) setSelectedAppointment(appointment);
      if (detail) {
        setRecord(detail);
        setForm(formFrom(detail));
      }
      setReadGrant(grant);
      if (grant.accessMode === "CURRENT_ENCOUNTER") void loadPatientProfile(grant, version);
    } catch (caught) {
      if (version === selectionVersion.current) setClinicalError(caught instanceof Error ? caught.message : "Không thể xác minh quyền đọc hồ sơ.");
    } finally {
      if (version === selectionVersion.current) { setClinicalBusy(false); setClinicalCode(""); }
    }
  };

  const loadHistory = async () => {
    const grant = activeGrant;
    if (grant?.accessMode !== "CURRENT_ENCOUNTER" || historyLoading || grant.expiresAt <= Date.now()) return;
    const version = selectionVersion.current;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const history = await client.get<Page<MedicalRecordItem>>("/api/v1/medical-records", {
        ...clinicalRequestOptions,
        query: { scope: "patient-history", view: "detail", patientId: grant.patientId, page: 1, limit: pageSize },
        headers: { "X-Clinical-Grant": grant.id },
      });
      if (version === selectionVersion.current && grant.expiresAt > Date.now()) setHistoryRecords(history.data.items);
    } catch (caught) {
      if (version !== selectionVersion.current || grant.expiresAt <= Date.now()) return;
      if (caught instanceof ApiClientError && (caught.status === 401 || caught.status === 403)) {
        closeClinicalAccess();
        setClinicalError("Quyền đọc ca khám không còn hiệu lực. Vui lòng xác minh lại.");
      } else {
        setHistoryError(caught instanceof Error ? caught.message : "Không thể tải tiền sử bệnh án.");
      }
    } finally {
      if (version === selectionVersion.current) setHistoryLoading(false);
    }
  };

  const canSave = canEditEncounter && !submitting && !selectionLoading && !selectionError;

  const handleResolveConflict = async () => {
    if (!record?.id || !canEditEncounter) return;
    const version = selectionVersion.current;
    setSubmitting(true);
    setServerError(null);
    try {
      const result = await client.get<MedicalRecordItem>(`/api/v1/medical-records/${encodeURIComponent(record.id)}`, {
        query: { view: "summary" },
      });
      if (version !== selectionVersion.current) return;
      if (result.data.id !== record.id) throw new Error("Dữ liệu trả về không thuộc hồ sơ đã chọn.");
      setRecord((prev) => prev ? { ...prev, version: result.data.version ?? ((prev.version ?? 1) + 1) } : prev);
      draftIdempotencyKeyRef.current = "";
      setSuccessMessage("Đã đồng bộ phiên bản mới nhất từ máy chủ. Dữ liệu bạn vừa nhập vẫn được giữ nguyên, bạn có thể bấm lưu nháp ngay bây giờ.");
    } catch (caught) {
      if (version === selectionVersion.current) {
        setServerError(apiError(caught, "Không thể tải phiên bản mới từ máy chủ. Vui lòng thử lại."));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const executeSubmit = async (status: "DRAFT" | "FINAL", authorization?: { proofId: string; contextId: string; expectedVersion: number; body: ClinicalBody }) => {
    if (status === "FINAL" && !authorization) return;
    if (submitInFlight.current || finalized || selectionError || selectionLoading || !selectedAppointmentId) return;
    if (!canEditEncounter || !activeGrant || activeGrant.expiresAt <= Date.now()) return;
    const version = selectionVersion.current;
    submitInFlight.current = true;
    setConfirmFinal(false);
    setSubmitting(true);
    setServerError(null);
    setSuccessMessage(null);
    setLastAttemptedStatus(status);
    try {
      let idempotencyKey = status === "FINAL" ? finalizeIdempotencyKeyRef.current : draftIdempotencyKeyRef.current;
      if (!idempotencyKey) {
        idempotencyKey = `${status.toLowerCase()}-${selectedAppointmentId}-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
        if (status === "FINAL") {
          finalizeIdempotencyKeyRef.current = idempotencyKey;
        } else {
          draftIdempotencyKeyRef.current = idempotencyKey;
        }
      }

      const expectedVersion = authorization?.expectedVersion ?? (record ? (record.version ?? 1) : undefined);
      const submittedBody = {
        ...(authorization?.body ?? clinicalBody()),
        status,
        ...(expectedVersion !== undefined ? { expectedVersion } : {}),
        ...(authorization ? { verificationProofId: authorization.proofId, contextId: authorization.contextId } : {}),
      };

      const headers: Record<string, string> = {
        "Idempotency-Key": idempotencyKey,
        ...(status === "DRAFT" ? { "X-Clinical-Grant": activeGrant.id } : {}),
      };

      const result = record
        ? await client.patch<Partial<MedicalRecordItem>>(`/api/v1/medical-records/${encodeURIComponent(record.id)}`, { body: submittedBody, headers })
        : await client.post<Partial<MedicalRecordItem>>("/api/v1/medical-records", {
          body: { appointmentId: selectedAppointmentId, patientId: selectedAppointment!.patientId, doctorId: selectedAppointment!.doctorId, ...submittedBody },
          headers,
        });
      // Older responses may omit unchanged fields; never erase the submitted draft.
      const saved = {
        ...record, appointmentId: selectedAppointmentId,
        patientId: record?.patientId || selectedAppointment!.patientId,
        doctorId: record?.doctorId || selectedAppointment!.doctorId,
        createdAt: record?.createdAt || "", ...clinicalBody(), status, ...result.data,
      };
      if (!saved.id) throw new ApiClientError("Máy chủ chưa trả mã hồ sơ. Hãy tải lại ca trước khi lưu tiếp.", 502, "UPSTREAM_INVALID_RESPONSE");

      if (status === "FINAL") {
        closeClinicalAccess();
        finalizeIdempotencyKeyRef.current = "";
      } else {
        draftIdempotencyKeyRef.current = "";
      }

      const confirmed = { ...saved, id: saved.id };
      const mayShowBody = status === "DRAFT" && version === selectionVersion.current && activeGrant.expiresAt > Date.now();
      setRecord(mayShowBody ? confirmed : recordSummary(confirmed));
      setForm(mayShowBody ? formFrom(confirmed) : emptyForm());
      setDirty(false);
      setSuccessMessage(saved.status === "FINAL"
        ? `Hồ sơ bệnh án đã hoàn tất. ${saved.appointmentCompletion === "COMPLETED" ? "Ca khám đã hoàn thành." : saved.appointmentCompletion === "PENDING" ? "Đang đồng bộ trạng thái lịch hẹn." : "Trạng thái hoàn thành lịch hẹn chưa được xác nhận."}`
        : "Đã lưu tạm hồ sơ khám bệnh thành công. Bạn có thể tiếp tục chỉnh sửa.");
      void loadRecords();
    } catch (caught) {
      if (caught instanceof ApiClientError && [401, 403].includes(caught.status)) {
        closeClinicalAccess();
        setClinicalError("Quyền mở hồ sơ không còn hiệu lực. Vui lòng xác minh lại.");
        return;
      }
      setServerError(apiError(caught, "Không thể lưu hồ sơ khám bệnh. Dữ liệu đã nhập được giữ nguyên, vui lòng thử lại."));
    } finally {
      submitInFlight.current = false;
      setSubmitting(false);
    }
  };

  // Autosave draft every 30s when dirty && canSave && !submitting && !finalized && Boolean(record)
  useEffect(() => {
    if (!dirty || !canSave || !record) return;
    const timer = setTimeout(() => {
      if (validate()) {
        void executeSubmit("DRAFT");
      }
    }, 30000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, canSave, record, activeGrant]);

  if (session.status !== "loading" && !isDoctor) {
    return <PermissionDeniedState title="Không có quyền truy cập hồ sơ khám" message="Chỉ bác sĩ được phân công mới có quyền lập và quản lý bệnh án khám bệnh. Quản trị viên và nhân viên phòng khám không có quyền truy cập hồ sơ lâm sàng." action={{ label: "Về trang chủ", href: "/" }} />;
  }

  const sessionLoading = session.status === "loading";
  const hasSelection = Boolean(selection.appointmentId || selection.recordId || selection.record);
  const displayedAppointments = selectedAppointment && !appointments.some((a) => a.id === selectedAppointment.id)
    ? [selectedAppointment, ...appointments] : appointments;
  const knownPatientNames = useMemo(() => {
    const map: Record<string, string> = {};
    for (const appt of displayedAppointments) {
      const resolved = appt.patientName?.trim() || appt.patientSummary?.fullName?.trim();
      if (resolved) map[appt.patientId] = resolved;
    }
    return map;
  }, [displayedAppointments]);

  const checkedInCount = useMemo(
    () => displayedAppointments.filter((a) => a.status === "CHECKED_IN").length,
    [displayedAppointments]
  );

  return (
    <section className="page-stack">
      <PageHeader pathname="/medical-records" role={session.identity?.role} />
      <div className={styles.workspace}>
        <aside className={styles.index} aria-label="Chọn ca và hồ sơ">
          <section className={styles.panel} aria-labelledby="picker-heading">
            <div className={styles.panelHeader}>
              <div className={styles.panelTitleGroup}>
                <span className={styles.panelIconBox} aria-hidden="true">
                  <UserCheck size={17} />
                </span>
                <div>
                  <h2 id="picker-heading" className={styles.panelTitle}>Chọn ca khám</h2>
                  <p className={styles.panelSubtitle}>Ca đã tiếp nhận được phân công cho bạn</p>
                </div>
              </div>
              <span className={styles.countPill}>{checkedInCount} ca chờ</span>
            </div>
            {sessionLoading || (loading && !appointments.length) ? (
              <div className={styles.fieldGroup} aria-busy="true" aria-label="Đang tải ca khám"><span className={styles.fieldLabel}>Lịch hẹn đã tiếp nhận</span><Skeleton height={44} width="100%" /></div>
            ) : (
              <AppointmentSelector appointments={displayedAppointments} selectedAppointmentId={selectedAppointmentId} disabled={submitting || loading} patientNames={knownPatientNames} onSelect={(appointmentId) => changeSelection({ appointmentId })} />
            )}
            {fetchError && <ErrorState message={fetchError.message} requestId={fetchError.requestId} onRetry={() => void loadAppointments(hasMoreAppointments ? appointmentPage + 1 : 1)} />}
            {hasMoreAppointments && <Button variant="secondary" size="sm" loading={loading} disabled={submitting} onClick={() => void loadAppointments(appointmentPage + 1)}>Tải thêm ca đã tiếp nhận</Button>}
          </section>

          <section className={styles.panel} aria-labelledby="history-heading">
            <div className={styles.panelHeader}>
              <div className={styles.panelTitleGroup}>
                <span className={styles.panelIconBox} aria-hidden="true">
                  <ClipboardList size={17} />
                </span>
                <div>
                  <h2 id="history-heading" className={styles.panelTitle}>Hồ sơ bệnh án gần đây</h2>
                  <p className={styles.panelSubtitle}>Hồ sơ trong phạm vi được phép xem</p>
                </div>
              </div>
              <Button variant="secondary" size="sm" disabled={sessionLoading} loading={recordsLoading && !sessionLoading} onClick={() => void loadRecords()}>
                <RefreshCw size={13} aria-hidden="true" />
                <span>Làm mới</span>
              </Button>
            </div>
            {recordsLoading && records.length > 0 && <p className={styles.fieldHelp} role="status">Đang làm mới… Đang tải dữ liệu hồ sơ mới nhất. Đang hiển thị kết quả từ lần tải trước.</p>}
            {recordsError && recordsUpdatedAt > 0 && records.length > 0 && <p role="status" className={styles.fieldHelp}>Đang hiển thị kết quả lúc {formatUpdatedTime(recordsUpdatedAt)}.</p>}
            {recordsError && <ErrorState message={recordsError.message} requestId={recordsError.requestId} onRetry={() => void loadRecords()} />}
            <div className={styles.historyList} aria-busy={sessionLoading || recordsLoading}>
              {(sessionLoading || recordsLoading) && !records.length ? [0, 1].map((row) => (
                <div key={row} className={styles.recordCard} aria-hidden="true">
                  <div className={styles.recordHeader}>
                    <div className={styles.recordPatientRow}>
                      <Skeleton height={36} width={36} borderRadius="50%" />
                      <div>
                        <Skeleton height={16} width={92} />
                        <Skeleton height={12} width={76} className={styles.recordMeta} />
                      </div>
                    </div>
                    <Skeleton height={20} width={76} />
                  </div>
                  <Skeleton height={32} width={136} className={styles.recordActionBtn} />
                </div>
              )) : !records.length && !recordsError ? (
                <EmptyState title="Chưa có hồ sơ khám bệnh nào" message="Các kết quả khám sau khi bác sĩ lập sẽ xuất hiện tại đây." action={{ label: "Tải lại danh sách", onClick: () => void loadRecords() }} />
              ) : records.map((item) => {
                const resolvedName = patientName(item.patientId, knownPatientNames[item.patientId]);
                const initials = resolvedName
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(-2)
                  .map((w) => w[0]?.toUpperCase() ?? "")
                  .join("") || "BN";
                const isSelected = record?.id === item.id;
                return (
                  <article
                    key={item.id}
                    className={`${styles.recordCard} ${
                      item.status === "FINAL" ? styles.recordCardFinal : styles.recordCardPending
                    } ${isSelected ? styles.recordCardActive : ""}`}
                    aria-current={isSelected ? "true" : undefined}
                  >
                    <div className={styles.recordHeader}>
                      <div className={styles.recordPatientRow}>
                        <span className={styles.recordAvatar} aria-hidden="true">{initials}</span>
                        <div>
                          <h3 className={styles.recordDiagnosis}>{resolvedName}</h3>
                          <p className={styles.recordMeta}>
                            <Clock size={12} aria-hidden="true" />
                            <span>Ngày tạo hồ sơ {formatVietnamDateTime(item.createdAt)}</span>
                          </p>
                        </div>
                      </div>
                      <Badge variant={item.status === "FINAL" ? "success" : "warning"}>
                        {item.status === "FINAL" ? "Đã hoàn tất" : "Đang cập nhật"}
                      </Badge>
                    </div>
                    <Button
                      variant={isSelected ? "primary" : "secondary"}
                      size="sm"
                      disabled={submitting}
                      className={styles.recordActionBtn}
                      onClick={() => changeSelection({ appointmentId: item.appointmentId, record: item })}
                    >
                      {item.status === "FINAL" ? "Xem chi tiết hồ sơ" : "Tiếp tục chỉnh sửa"}
                    </Button>
                  </article>
                );
              })}
            </div>
            {recordTotal > pageSize && <Pagination page={recordPage} limit={pageSize} total={recordTotal} disabled={recordsLoading || submitting} onPageChange={(page) => { setRecords([]); setRecordsLoading(true); setRecordPage(page); }} />}
          </section>
        </aside>

        <section className={styles.panel} aria-labelledby="form-heading">
          <div className={styles.panelHeader}>
            <div className={styles.panelTitleGroup}>
              <span className={styles.panelIconBox} aria-hidden="true">
                <Stethoscope size={18} />
              </span>
              <div>
                <h2 id="form-heading" className={styles.panelTitle}>Ca đang khám</h2>
                <p className={styles.panelSubtitle}>Ghi nhận kết quả khám và đơn thuốc của ca đã chọn</p>
              </div>
            </div>
            {hasSelection && <Button variant="secondary" size="sm" disabled={submitting} onClick={() => changeSelection({ appointmentId: "" })}>Lập hồ sơ ca khám mới</Button>}
          </div>
          {!hasSelection ? (
            <div className={styles.selectionPrompt}>
              <div className={styles.emptyEncounterHero}>
                <span className={styles.emptyEncounterIcon} aria-hidden="true">
                  <FileText size={24} />
                </span>
                <h3 className={styles.prescriptionTitle}>Chọn ca để bắt đầu</h3>
                <p className={styles.fieldHelp}>
                  Chọn lịch hẹn đã tiếp nhận ở cột bên trái hoặc mở một hồ sơ bệnh án gần đây để bắt đầu ghi nhận kết quả lâm sàng.
                </p>
              </div>

              <div className={styles.workflowGuideGrid} aria-label="Quy trình lập hồ sơ bệnh án">
                <div className={styles.workflowStepCard}>
                  <span className={styles.workflowStepNum}>Bước 01</span>
                  <strong>Chọn bệnh nhân tiếp nhận</strong>
                  <p>Chọn ca khám đã làm thủ tục tại quầy hoặc chọn hồ sơ cần cập nhật.</p>
                </div>
                <div className={styles.workflowStepCard}>
                  <span className={styles.workflowStepNum}>Bước 02</span>
                  <strong>Khám lâm sàng &amp; Kê đơn</strong>
                  <p>Ghi nhận triệu chứng, chẩn đoán, phác đồ điều trị và danh mục thuốc.</p>
                </div>
                <div className={styles.workflowStepCard}>
                  <span className={styles.workflowStepNum}>Bước 03</span>
                  <strong>Xác thực TOTP &amp; Hoàn tất</strong>
                  <p>Lưu tạm trong quá trình khám hoặc xác thực TOTP 6 số để khóa hồ sơ.</p>
                </div>
              </div>
            </div>
          ) : selectionLoading ? (
            <div className={styles.formGrid} aria-busy="true" aria-label="Đang tải hồ sơ ca đã chọn"><Skeleton height={80} width="100%" /><Skeleton height={120} width="100%" /></div>
          ) : selectionError ? <ErrorState message={selectionError.message} requestId={selectionError.requestId} onRetry={() => setSelectionRetry((value) => value + 1)} /> :
          !activeGrant && !canOpenEncounter && !record ? (
            <EmptyState title="Ca khám chưa thể mở" message="Chỉ mở ca đã tiếp nhận. Bệnh án đã hoàn tất có thể xem lại từ danh sách hồ sơ." />
          ) : !activeGrant ? (
            <div className={styles.totpGateCard}>
              <span className={styles.totpGateIcon} aria-hidden="true">
                <ShieldCheck size={24} />
              </span>
              <h3 className={styles.prescriptionTitle}>Xác minh để mở hồ sơ</h3>
              <p className={styles.fieldHelp}>
                Nhập mã TOTP 6 số để mở nội dung lâm sàng của ca khám hoặc hồ sơ đã chọn.
              </p>
              {successMessage && <Alert variant="success" title="Đã lưu hồ sơ">{successMessage}</Alert>}
              {clinicalError && !clinicalChallenge && <Alert variant="danger" title="Không thể mở hồ sơ">{clinicalError}</Alert>}
              <Button ref={openRecordButtonRef} variant="primary" disabled={clinicalBusy} loading={clinicalBusy} onClick={() => void startClinicalOperation("OPEN_CLINICAL_RECORDS")}>
                <ShieldCheck size={16} aria-hidden="true" />
                <span>Xác minh TOTP để mở hồ sơ</span>
              </Button>
            </div>
          ) : (
            <div className={styles.formGrid}>
              <div className={styles.recordHeader}>
                <h3 className={styles.prescriptionTitle}>
                  {finalized ? "Bệnh án đã hoàn tất · Chỉ đọc" : record ? "Cập nhật kết quả khám bệnh" : "Lập hồ sơ khám bệnh mới"}
                </h3>
                <Badge variant={finalized ? "success" : "warning"}>
                  {finalized ? "Đã hoàn tất" : record ? "Đang cập nhật" : "Hồ sơ mới"}
                </Badge>
              </div>
              {selectedPatientId && <div className={styles.patientCard} aria-label="Thông tin bệnh nhân ca khám">
                <div className={styles.patientCardHeader}>
                  <h3 className={styles.patientName}>{patientName(selectedPatientId, patientProfile?.fullName || knownPatientNames[selectedPatientId])}</h3>
                  {selectedAppointment && (
                    <Badge variant={selectedAppointment.status === "CHECKED_IN" ? "info" : "neutral"}>
                      {selectedAppointment.status === "CHECKED_IN" ? "Đã tiếp nhận" : selectedAppointment.status}
                    </Badge>
                  )}
                </div>
                {selectedAppointment && (
                  <p className={styles.fieldHelp}>
                    <Calendar size={13} aria-hidden="true" style={{ verticalAlign: "text-bottom", marginRight: 5 }} />
                    Giờ hẹn khám: {formatVietnamDateTime(selectedAppointment.scheduledStartAt)}
                  </p>
                )}
                {patientLoading && !patientProfile ? <div aria-busy="true" aria-label="Đang tải thông tin bệnh nhân"><Skeleton height={20} width="60%" /></div> : <div className={styles.patientGrid}>{patientProfile?.gender && <div className={styles.patientItem}><span className={styles.patientItemLabel}>Giới tính</span><span className={styles.patientItemValue}>{patientProfile.gender}</span></div>}{patientProfile?.phone && <div className={styles.patientItem}><span className={styles.patientItemLabel}>Số điện thoại</span><span className={styles.patientItemValue}>{patientProfile.phone}</span></div>}{patientProfile?.insuranceNumber && <div className={styles.patientItem}><span className={styles.patientItemLabel}>Số BHYT</span><span className={styles.patientItemValue}>{maskInsuranceNumber(patientProfile.insuranceNumber)}</span></div>}</div>}
                {patientError && <p className={styles.fieldHelp}>Chưa tải được thông tin bệnh nhân.</p>}
                {selectedAppointment?.reason && <p className={styles.fieldHelp}>Lý do khám: {selectedAppointment.reason}</p>}
              </div>}
              {successMessage && <Alert variant="success" title="Đã lưu hồ sơ">{successMessage}</Alert>}
              {serverError && (
                <Alert variant="danger" title={serverError.status === 409 ? "Hồ sơ có xung đột phiên bản" : "Không thể lưu hồ sơ"}>
                  <p>{serverError.message} Dữ liệu đã nhập được giữ nguyên.</p>
                  {serverError.status === 409 ? (
                    <div className={styles.fieldGroup} style={{ marginTop: "0.5rem" }}>
                      <p className={styles.fieldHelp}>Phiên bản trên máy chủ đã thay đổi. Bạn có thể làm mới phiên bản máy chủ để lưu tiếp mà không làm mất nội dung vừa nhập.</p>
                      <Button variant="secondary" size="sm" disabled={submitting} onClick={() => void handleResolveConflict()}>
                        Đồng bộ phiên bản máy chủ & thử lưu lại
                      </Button>
                    </div>
                  ) : (
                    <Button variant="secondary" size="sm" disabled={submitting} onClick={() => lastAttemptedStatus === "FINAL" ? setConfirmFinal(true) : void executeSubmit("DRAFT")}>Thử lại thao tác</Button>
                  )}
                </Alert>
              )}
              {clinicalError && !clinicalChallenge && <Alert variant="danger" title="Không thể xác minh TOTP">{clinicalError}</Alert>}
              {activeGrant.accessMode === "CURRENT_ENCOUNTER" && <section className={styles.fieldGroup} aria-labelledby="patient-history-heading">
                <div className={styles.recordHeader}><h3 id="patient-history-heading" className={styles.prescriptionTitle}>Tiền sử bệnh án của bệnh nhân</h3><Button type="button" variant="secondary" size="sm" disabled={submitting || clinicalBusy} loading={historyLoading} onClick={() => void loadHistory()}>Xem tiền sử bệnh án</Button></div>
                {historyError && <Alert variant="danger" title="Không thể tải tiền sử">{historyError}</Alert>}
                {historyLoading && <Skeleton height={80} width="100%" />}
                {historyRecords && !historyLoading && (historyRecords.length ? <div className={styles.historyList}>{historyRecords.map((item) => <article className={styles.recordCard} key={item.id}><p className={styles.recordMeta}>{formatVietnamDateTime(item.createdAt)} · {item.status === "FINAL" ? "Đã hoàn tất" : "Đang cập nhật"}</p><p className={styles.historyDiagnosis}>{item.diagnosis || "Chưa có chẩn đoán"}</p>{item.notes && <p className={styles.fieldHelp}>Ghi chú: {item.notes}</p>}{item.treatmentPlan && <p className={styles.fieldHelp}>Điều trị: {item.treatmentPlan}</p>}{item.prescription?.length > 0 && <ul>{item.prescription.map((medicine, index) => <li key={`${item.id}-${index}`}>{medicine.medicineName} · {medicine.dosage} · {medicine.frequency} · {medicine.duration}</li>)}</ul>}</article>)}</div> : <p className={styles.fieldHelp}>Chưa có bệnh án trước đó trong phạm vi được phép xem.</p>)}
              </section>}
              {finalized && (
                <div className={styles.finalizedBanner}>
                  <p className={styles.finalizedTitle}>
                    <CheckCircle2 size={16} aria-hidden="true" style={{ verticalAlign: "text-bottom", marginRight: 6 }} />
                    Hồ sơ bệnh án đã hoàn tất
                  </p>
                  <p className={styles.finalizedDesc}>
                    Nội dung ở chế độ chỉ đọc. {record?.appointmentCompletion === "COMPLETED" || selectedAppointment?.status === "COMPLETED" ? "Ca khám đã hoàn thành." : record?.appointmentCompletion === "PENDING" ? "Đang đồng bộ trạng thái lịch hẹn." : "Trạng thái hoàn thành lịch hẹn chưa được xác nhận."}
                  </p>
                </div>
              )}
              <form className={styles.formGrid} onSubmit={(event) => { event.preventDefault(); if (canSave && validate()) { setLastAttemptedStatus("FINAL"); setConfirmFinal(true); } }}>
                <div className={styles.clinicalFieldsGrid}>
                  {([
                    ["symptoms", "symptoms-input", "Triệu chứng lâm sàng", "Mô tả triệu chứng bệnh nhân phản ánh"],
                    ["diagnosis", "diagnosis-input", "Chẩn đoán sơ bộ / xác định", "Nhập chẩn đoán lâm sàng"],
                    ["treatmentPlan", "treatment-input", "Kế hoạch điều trị", "Nhập phác đồ và hướng điều trị"],
                    ["notes", "notes-input", "Ghi chú bác sĩ & Lời dặn", "Ghi chú và dặn dò tái khám"],
                  ] as const).map(([field, id, label, placeholder]) => (
                    <div key={field} className={styles.fieldGroup}>
                      <label htmlFor={id} className={styles.fieldLabel}>{label}</label>
                      <textarea
                        id={id}
                        className={styles.textarea}
                        rows={3}
                        placeholder={placeholder}
                        value={form[field]}
                        disabled={submitting}
                        readOnly={!canEditEncounter}
                        onChange={(event) => updateForm({ [field]: event.target.value })}
                      />
                    </div>
                  ))}
                </div>
                <PrescriptionForm items={form.prescription} errors={prescriptionErrors} disabled={submitting} readOnly={!canEditEncounter} onChange={(prescription) => updateForm({ prescription })} />
                {Object.keys(prescriptionErrors).length > 0 && <Alert variant="warning" title="Dữ liệu chưa hoàn thiện">Điền đủ tên thuốc, liều lượng, tần suất và thời gian ở các hàng đã nhập.</Alert>}
                <div className={styles.formActions}>
                  {finalized ? (
                    <Badge variant="success">HỒ SƠ ĐÃ HOÀN TẤT</Badge>
                  ) : canEditEncounter ? (
                    <>
                      <span className={styles.fieldHelp}>
                        {dirty ? "Có thay đổi chưa lưu" : record ? "Đã lưu tạm hồ sơ" : "Chưa lưu hồ sơ"}
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={!canSave}
                        loading={submitting && lastAttemptedStatus === "DRAFT"}
                        onClick={() => { if (validate()) void executeSubmit("DRAFT"); }}
                      >
                        Lưu tạm hồ sơ
                      </Button>
                      <Button
                        type="submit"
                        disabled={!canSave}
                        loading={submitting && lastAttemptedStatus === "FINAL"}
                      >
                        Hoàn tất bệnh án
                      </Button>
                    </>
                  ) : null}
                </div>
              </form>
            </div>
          )}
        </section>
      </div>
      <ConfirmModal isOpen={confirmFinal} onClose={() => setConfirmFinal(false)} onConfirm={() => void startClinicalOperation("FINALIZE_MEDICAL_RECORD")} title="Xác nhận hoàn tất bệnh án" message="Sau khi hoàn tất bệnh án, nội dung khám và đơn thuốc sẽ chuyển sang chế độ chỉ đọc. Trạng thái hoàn thành lịch hẹn cần được hệ thống xác nhận riêng. Bạn có chắc chắn muốn hoàn tất hồ sơ này?" confirmLabel="Xác nhận hoàn tất" cancelLabel="Quay lại kiểm tra" variant="primary" loading={clinicalBusy} />
      <Modal isOpen={clinicalChallenge !== null} returnFocusRef={clinicalChallenge?.purpose === "OPEN_CLINICAL_RECORDS" ? openRecordButtonRef : undefined} onClose={() => { if (!clinicalBusy) { setClinicalChallenge(null); setClinicalCode(""); } }} title={clinicalChallenge?.purpose === "FINALIZE_MEDICAL_RECORD" ? "Xác minh TOTP để chốt bệnh án" : "Xác minh TOTP để mở hồ sơ"} footer={<><Button variant="secondary" disabled={clinicalBusy} onClick={() => setClinicalChallenge(null)}>Hủy</Button><Button disabled={clinicalBusy || !/^\d{6}$/.test(clinicalCode)} loading={clinicalBusy} onClick={() => void verifyClinicalCode()}>Xác minh</Button></>}>
        <p className={styles.fieldHelp}>Nhập mã 6 số hiện tại từ ứng dụng xác thực. Yêu cầu xác minh hết hạn sau 5 phút.</p>
        <Input label="Mã TOTP 6 số" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={clinicalCode} onChange={(event) => setClinicalCode(event.target.value.replace(/\D/g, ""))} />
        {clinicalError && <Alert variant="danger" title="Không thể xác minh">{clinicalError}</Alert>}
      </Modal>
      <ConfirmModal isOpen={pendingSelection !== null} onClose={() => setPendingSelection(null)} onConfirm={() => { if (pendingSelection) applySelection(pendingSelection); setPendingSelection(null); }} title="Đổi ca khi chưa lưu?" message="Nội dung chưa lưu của ca hiện tại sẽ bị bỏ. Chọn quay lại để lưu nháp trước khi đổi ca." confirmLabel="Bỏ thay đổi và đổi ca" cancelLabel="Quay lại hồ sơ" variant="danger" />
    </section>
  );
}
