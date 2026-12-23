"use client";

import * as React from "react";
import { ShieldAlert, UserPlus } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  FormField,
  Input,
  PageHeader,
  Select,
} from "@/components/ui";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { usersApi } from "@/lib/api/services";
import { useAuth } from "@/lib/auth/auth-context";
import type { UserRead, UserRole } from "@/lib/types/api";
import { formatDateTime, formatRoleLabel } from "@/lib/utils";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function TeamSettingsPage() {
  const { user } = useAuth();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [role, setRole] = React.useState<UserRole>("recruiter");
  const [error, setError] = React.useState<string | null>(null);
  const [createdUser, setCreatedUser] = React.useState<UserRead | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  if (user && user.role !== "admin") {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Administration"
          title="Team Settings"
          description="Organization user provisioning requires admin access."
        />
        <EmptyState
          icon={<ShieldAlert className="h-5 w-5" aria-hidden="true" />}
          title="Admin permissions required"
          description="Only organization administrators can add new recruiter or admin accounts."
        />
      </div>
    );
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setCreatedUser(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await usersApi.create({
        email: trimmedEmail,
        password,
        role,
      });
      setCreatedUser(created);
      setEmail("");
      setPassword("");
      setRole("recruiter");
    } catch (err) {
      setError(getReadableErrorMessage(err, "Unable to create team member."));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Team Settings"
        description="Provision new recruiter or admin accounts inside your organization."
      />

      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>Add team member</CardTitle>
          <CardDescription>
            New accounts are automatically scoped to your organization.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {createdUser ? (
            <Alert variant="success" title="Team member created">
              <p>
                <strong>{createdUser.email}</strong> added as{" "}
                <Badge variant="brand" className="ml-1">
                  {formatRoleLabel(createdUser.role)}
                </Badge>
              </p>
              <p className="mt-1 text-xs opacity-80">
                Created {formatDateTime(createdUser.created_at)}
              </p>
            </Alert>
          ) : null}

          {error ? (
            <Alert variant="danger" onDismiss={() => setError(null)}>
              {error}
            </Alert>
          ) : null}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <FormField label="Work email" htmlFor="team-email" required>
              <Input
                id="team-email"
                type="email"
                autoComplete="email"
                placeholder="recruiter@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isSubmitting}
              />
            </FormField>

            <FormField
              label="Temporary password"
              htmlFor="team-password"
              required
              hint="Minimum 8 characters."
            >
              <Input
                id="team-password"
                type="password"
                autoComplete="new-password"
                placeholder="Create a temporary password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isSubmitting}
              />
            </FormField>

            <FormField label="Role" htmlFor="team-role" required>
              <Select
                id="team-role"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                disabled={isSubmitting}
              >
                <option value="recruiter">Recruiter</option>
                <option value="admin">Admin</option>
              </Select>
            </FormField>

            <Button
              type="submit"
              isLoading={isSubmitting}
              leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
            >
              {isSubmitting ? "Creating account..." : "Add team member"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
