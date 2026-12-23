"use client";

import * as React from "react";
import { Building2, Calendar, Mail, ShieldCheck } from "lucide-react";
import {
  Avatar,
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  PageHeader,
} from "@/components/ui";
import { useAuth } from "@/lib/auth/auth-context";
import {
  formatDateTime,
  formatRoleLabel,
  getDisplayNameFromEmail,
} from "@/lib/utils";

export default function ProfilePage() {
  const { user } = useAuth();
  if (!user) return null;

  const displayName = getDisplayNameFromEmail(user.email);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Organization"
        title="My Profile"
        description="Read-only view of your authenticated HireLens account and organization membership."
      />

      <Card className="max-w-2xl">
        <CardHeader>
          <div className="flex items-center gap-3.5">
            <Avatar value={user.email} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>{displayName}</CardTitle>
                <Badge
                  size="sm"
                  variant={user.role === "admin" ? "brand" : "neutral"}
                >
                  {formatRoleLabel(user.role)}
                </Badge>
              </div>
              <CardDescription className="truncate">{user.email}</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <dl className="divide-y divide-border-subtle/80 text-sm">
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
              <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
                <Mail className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
                Work email
              </dt>
              <dd className="break-all font-medium text-text-primary">
                {user.email}
              </dd>
            </div>
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
              <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
                <ShieldCheck className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
                Role
              </dt>
              <dd className="font-medium text-text-primary">
                {formatRoleLabel(user.role)}
              </dd>
            </div>
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
              <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
                <Building2 className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
                Organization ID
              </dt>
              <dd className="break-all font-mono text-xs text-text-body">
                {user.org_id}
              </dd>
            </div>
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
              <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
                <Calendar className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
                Member since
              </dt>
              <dd className="font-medium text-text-primary">
                {formatDateTime(user.created_at)}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
