"use client";

import {
  Archive,
  Bell,
  BookmarkCheck,
  Briefcase,
  CalendarCheck2,
  CalendarClock,
  CalendarX2,
  FileCheck2,
  FileX2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";
import type { NotificationType } from "@/lib/types/api";

export function NotificationIcon({
  type,
  className = "h-4 w-4",
}: {
  type: NotificationType;
  className?: string;
}) {
  switch (type) {
    case "interview_scheduled":
    case "interview_rescheduled":
      return <CalendarClock className={className} aria-hidden="true" />;
    case "interview_cancelled":
    case "interview_no_show":
      return <CalendarX2 className={className} aria-hidden="true" />;
    case "interview_completed":
      return <CalendarCheck2 className={className} aria-hidden="true" />;
    case "candidate_added":
      return <UserPlus className={className} aria-hidden="true" />;
    case "candidate_shortlisted":
      return <BookmarkCheck className={className} aria-hidden="true" />;
    case "candidate_removed_from_shortlist":
      return <UserMinus className={className} aria-hidden="true" />;
    case "candidate_status_changed":
    case "hiring_decision_recorded":
      return <UserCheck className={className} aria-hidden="true" />;
    case "resume_processing_completed":
      return <FileCheck2 className={className} aria-hidden="true" />;
    case "resume_processing_failed":
      return <FileX2 className={className} aria-hidden="true" />;
    case "job_created":
    case "job_status_changed":
      return <Briefcase className={className} aria-hidden="true" />;
    case "job_archived":
      return <Archive className={className} aria-hidden="true" />;
    case "team_member_added":
      return <Users className={className} aria-hidden="true" />;
    default:
      return <Bell className={className} aria-hidden="true" />;
  }
}
