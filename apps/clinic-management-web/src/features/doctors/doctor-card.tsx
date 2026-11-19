import React from "react";
import { Calendar, ChevronRight } from "lucide-react";
import type { Doctor } from "./doctor-api";
import styles from "./doctors-panel.module.css";

export interface DoctorCardProps {
  doctor: Doctor;
  specialtyName?: string;
  isSelected: boolean;
  onSelect: () => void;
}

function getDoctorInitials(name: string): string {
  const parts = name.replace(/^BS\.?\s*/i, "").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return (parts[0]?.slice(0, 2) || "BS").toUpperCase();
}

export function DoctorCard({
  doctor,
  specialtyName = "Chuyên khoa",
  isSelected,
  onSelect,
}: DoctorCardProps) {
  const initials = getDoctorInitials(doctor.displayName);

  return (
    <button
      key={doctor.id}
      type="button"
      className={`${styles.doctorCard} ${isSelected ? styles.selected : ""}`}
      onClick={onSelect}
    >
      <div className={styles.doctorCardLeft}>
        <div className={styles.doctorAvatar} aria-hidden="true">
          {initials}
        </div>
        <div className={styles.doctorCardInfo}>
          <div className={styles.doctorCardTitleRow}>
            <strong>{doctor.displayName}</strong>
            <span className={styles.specialtyPill}>{specialtyName}</span>
          </div>
          {doctor.bio ? (
            <p className={styles.doctorBioPreview}>{doctor.bio}</p>
          ) : (
            <p className={styles.doctorBioPreview}>Bác sĩ chuyên khoa tại phòng khám Health&amp;Human</p>
          )}
        </div>
      </div>

      <div className={styles.doctorCardRight}>
        {doctor.isActive ? (
          <span className={styles.statusActivePill}>
            <span className={styles.statusDotGreen} aria-hidden="true" />
            Đang hoạt động
          </span>
        ) : (
          <span className={styles.statusInactivePill}>
            Ngừng hoạt động
          </span>
        )}
        <span className={styles.viewScheduleAction} aria-hidden="true">
          <Calendar size={14} />
          <span>Xem lịch trực</span>
          <ChevronRight size={14} />
        </span>
      </div>
    </button>
  );
}
