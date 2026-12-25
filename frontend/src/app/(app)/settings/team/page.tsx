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
  const [firstName, setFirstName] = React.useState("");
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
          eyebrow="Organization"
          title="Team Management"
          description="Only organization admins can add new team members."
        />
        <EmptyState
          icon={<ShieldAlert className="h-5 w-5" aria-hidden="true" />}
          title="Admin access required"
          description="Ask an organization admin to add new recruiter or admin accounts."
        />
      </div>
    );
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setCreatedUser(null);

    const trimmedFirstName = firstName.trim();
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
        ...(trimmedFirstName ? { first_name: trimmedFirstName } : {}),
        email: trimmedEmail,
        password,
        role,
      });
      setCreatedUser(created);
      setFirstName("");
      setEmail("");
      setPassword("");
      setRole("recruiter");
    } catch (err) {
      setError(getReadableErrorMessage(err, "Unable to add team member."));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Organization"
        title="Team Management"
        description="Add recruiters or admins to collaborate inside your organization."
      />

      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>Add team member</CardTitle>
          <CardDescription>
            New members can sign in right away with the credentials you set.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {createdUser ? (
            <Alert variant="success" title="Team member added">
              <p>
                <strong>{createdUser.first_name || createdUser.email}</strong>{" "}
                ({createdUser.email}) added as{" "}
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
            <FormField label="First name" htmlFor="team-first-name">
              <Input
                id="team-first-name"
                name="first_name"
                type="text"
                autoComplete="given-name"
                placeholder="Priya"
                maxLength={100}
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                disabled={isSubmitting}
              />
            </FormField>

            <FormField label="Work email" htmlFor="team-email" required>
              <Input
                id="team-email"
                name="email"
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
                name="password"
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
                name="role"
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
              {isSubmitting ? "Adding member..." : "Add team member"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
