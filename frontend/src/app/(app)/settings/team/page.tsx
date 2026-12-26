"use client";

import * as React from "react";
import {
  Mail,
  MailPlus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  EmptyState,
  FormField,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from "@/components/ui";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { usersApi } from "@/lib/api/services";
import { useAuth } from "@/lib/auth/auth-context";
import type {
  TeamInvitationRead,
  UserRead,
  UserRole,
} from "@/lib/types/api";
import { formatDateTime, formatRoleLabel } from "@/lib/utils";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getInvitationStatus(inv: TeamInvitationRead): {
  label: string;
  variant: "brand" | "success" | "warning" | "danger" | "neutral";
  isPending: boolean;
} {
  if (inv.accepted_at) return { label: "Accepted", variant: "success", isPending: false };
  if (inv.rejected_at) return { label: "Declined", variant: "neutral", isPending: false };
  if (inv.revoked_at) return { label: "Revoked", variant: "danger", isPending: false };
  if (new Date(inv.expires_at).getTime() <= Date.now()) {
    return { label: "Expired", variant: "warning", isPending: false };
  }
  return { label: "Pending", variant: "brand", isPending: true };
}

export default function TeamSettingsPage() {
  const { user } = useAuth();

  // Direct create form
  const [firstName, setFirstName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [role, setRole] = React.useState<UserRole>("recruiter");
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [createdUser, setCreatedUser] = React.useState<UserRead | null>(null);
  const [isCreating, setIsCreating] = React.useState(false);

  // Invitation form
  const [inviteFirstName, setInviteFirstName] = React.useState("");
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteRole, setInviteRole] = React.useState<UserRole>("recruiter");
  const [inviteError, setInviteError] = React.useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = React.useState<string | null>(null);
  const [isInviting, setIsInviting] = React.useState(false);

  // Members list state
  const [members, setMembers] = React.useState<UserRead[]>([]);
  const [memberSearchInput, setMemberSearchInput] = React.useState("");
  const [memberSearch, setMemberSearch] = React.useState("");
  const [memberRoleFilter, setMemberRoleFilter] = React.useState<string>("all");
  const [memberStatusFilter, setMemberStatusFilter] = React.useState<string>("all");
  const [membersLoading, setMembersLoading] = React.useState(true);
  const [membersError, setMembersError] = React.useState<string | null>(null);

  // Invitations list state
  const [invitations, setInvitations] = React.useState<TeamInvitationRead[]>([]);
  const [invitationsLoading, setInvitationsLoading] = React.useState(true);
  const [invitationsError, setInvitationsError] = React.useState<string | null>(null);

  // Action feedback & dialogs
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = React.useState<string | null>(null);
  const [busyUserId, setBusyUserId] = React.useState<string | null>(null);
  const [busyInviteId, setBusyInviteId] = React.useState<string | null>(null);
  const [memberToRemove, setMemberToRemove] = React.useState<UserRead | null>(null);
  const [memberToToggle, setMemberToToggle] = React.useState<UserRead | null>(null);
  const [inviteToRevoke, setInviteToRevoke] = React.useState<TeamInvitationRead | null>(null);

  const isAdmin = user?.role === "admin";

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = memberSearchInput.trim();
      setMemberSearch((prev) => (prev === next ? prev : next));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [memberSearchInput]);

  const loadMembers = React.useCallback(async (signal?: AbortSignal) => {
    if (!isAdmin) return;
    setMembersLoading(true);
    setMembersError(null);
    try {
      const response = await usersApi.list(
        {
          page: 1,
          page_size: 100,
          search: memberSearch || undefined,
          role:
            memberRoleFilter === "admin" || memberRoleFilter === "recruiter"
              ? memberRoleFilter
              : undefined,
          is_active:
            memberStatusFilter === "active"
              ? true
              : memberStatusFilter === "inactive"
                ? false
                : undefined,
        },
        signal
      );
      if (signal?.aborted) return;
      setMembers(response.items);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (signal?.aborted) return;
      setMembersError(getReadableErrorMessage(err, "Unable to load team members."));
    } finally {
      if (!signal?.aborted) setMembersLoading(false);
    }
  }, [isAdmin, memberSearch, memberRoleFilter, memberStatusFilter]);

  const loadInvitations = React.useCallback(async (signal?: AbortSignal) => {
    if (!isAdmin) return;
    setInvitationsLoading(true);
    setInvitationsError(null);
    try {
      const response = await usersApi.listInvitations(
        { page: 1, page_size: 50 },
        signal
      );
      if (signal?.aborted) return;
      setInvitations(response.items);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (signal?.aborted) return;
      setInvitationsError(getReadableErrorMessage(err, "Unable to load invitations."));
    } finally {
      if (!signal?.aborted) setInvitationsLoading(false);
    }
  }, [isAdmin]);

  React.useEffect(() => {
    if (!isAdmin) return;
    const controller = new AbortController();
    void loadMembers(controller.signal);
    return () => controller.abort();
  }, [isAdmin, loadMembers]);

  React.useEffect(() => {
    if (!isAdmin) return;
    const controller = new AbortController();
    void loadInvitations(controller.signal);
    return () => controller.abort();
  }, [isAdmin, loadInvitations]);

  if (user && user.role !== "admin") {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Organization"
          title="Team Management"
          description="Only organization admins can manage team members and invitations."
        />
        <EmptyState
          icon={<ShieldAlert className="h-5 w-5" aria-hidden="true" />}
          title="Admin access required"
          description="Ask an organization admin to add, invite, or manage recruiter and admin accounts."
        />
      </div>
    );
  }

  async function handleCreateSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);
    setCreatedUser(null);

    const trimmedFirstName = firstName.trim();
    const trimmedEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setCreateError("Enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setCreateError("Password must be at least 8 characters.");
      return;
    }

    setIsCreating(true);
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
      await loadMembers();
    } catch (err) {
      setCreateError(getReadableErrorMessage(err, "Unable to add team member."));
    } finally {
      setIsCreating(false);
    }
  }

  async function handleInviteSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInviteError(null);
    setInviteSuccess(null);

    const trimmedFirstName = inviteFirstName.trim();
    const trimmedEmail = inviteEmail.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setInviteError("Enter a valid email address.");
      return;
    }

    setIsInviting(true);
    try {
      const created = await usersApi.createInvitation({
        ...(trimmedFirstName ? { first_name: trimmedFirstName } : {}),
        email: trimmedEmail,
        role: inviteRole,
      });
      setInviteSuccess(`Invitation sent to ${created.email}.`);
      setInviteFirstName("");
      setInviteEmail("");
      setInviteRole("recruiter");
      await loadInvitations();
    } catch (err) {
      setInviteError(getReadableErrorMessage(err, "Unable to send invitation."));
    } finally {
      setIsInviting(false);
    }
  }

  async function handleRoleChange(target: UserRead, newRole: UserRole) {
    if (target.role === newRole) return;
    setActionError(null);
    setActionSuccess(null);
    setBusyUserId(target.id);
    try {
      const updated = await usersApi.update(target.id, { role: newRole });
      setMembers((prev) =>
        prev.map((member) => (member.id === updated.id ? updated : member))
      );
      setActionSuccess(
        `Updated ${updated.first_name || updated.email} to ${formatRoleLabel(updated.role)}.`
      );
    } catch (err) {
      setActionError(getReadableErrorMessage(err, "Unable to update member role."));
    } finally {
      setBusyUserId(null);
    }
  }

  async function confirmToggleActive() {
    if (!memberToToggle) return;
    const target = memberToToggle;
    const nextActive = target.is_active === false;
    setActionError(null);
    setActionSuccess(null);
    setBusyUserId(target.id);
    try {
      const updated = await usersApi.update(target.id, { is_active: nextActive });
      setMembers((prev) =>
        prev.map((member) => (member.id === updated.id ? updated : member))
      );
      setActionSuccess(
        nextActive
          ? `${updated.first_name || updated.email} reactivated.`
          : `${updated.first_name || updated.email} deactivated and signed out.`
      );
      setMemberToToggle(null);
    } catch (err) {
      setActionError(getReadableErrorMessage(err, "Unable to update member status."));
    } finally {
      setBusyUserId(null);
    }
  }

  async function confirmRemoveMember() {
    if (!memberToRemove) return;
    const target = memberToRemove;
    setActionError(null);
    setActionSuccess(null);
    setBusyUserId(target.id);
    try {
      await usersApi.remove(target.id);
      setMembers((prev) => prev.filter((member) => member.id !== target.id));
      setActionSuccess(`${target.first_name || target.email} removed from your team.`);
      setMemberToRemove(null);
    } catch (err) {
      setActionError(getReadableErrorMessage(err, "Unable to remove team member."));
    } finally {
      setBusyUserId(null);
    }
  }

  async function confirmRevokeInvite() {
    if (!inviteToRevoke) return;
    const target = inviteToRevoke;
    setActionError(null);
    setActionSuccess(null);
    setBusyInviteId(target.id);
    try {
      await usersApi.revokeInvitation(target.id);
      setActionSuccess(`Invitation for ${target.email} revoked.`);
      setInviteToRevoke(null);
      await loadInvitations();
    } catch (err) {
      setActionError(getReadableErrorMessage(err, "Unable to revoke invitation."));
    } finally {
      setBusyInviteId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Organization"
        title="Team Management"
        description="Manage organization members, roles, account access, and invitations."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void loadMembers();
              void loadInvitations();
            }}
            leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            Refresh
          </Button>
        }
      />

      {actionSuccess ? (
        <Alert variant="success" onDismiss={() => setActionSuccess(null)}>
          {actionSuccess}
        </Alert>
      ) : null}

      {actionError ? (
        <Alert variant="danger" onDismiss={() => setActionError(null)}>
          {actionError}
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Team members</CardTitle>
          <CardDescription>
            Change roles, deactivate access, or remove members from your organization.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField label="Search" htmlFor="team-member-search">
              <Input
                id="team-member-search"
                name="member_search"
                type="search"
                placeholder="Search by name or email"
                value={memberSearchInput}
                onChange={(e) => setMemberSearchInput(e.target.value)}
              />
            </FormField>

            <FormField label="Role filter" htmlFor="team-member-role-filter">
              <Select
                id="team-member-role-filter"
                name="member_role_filter"
                value={memberRoleFilter}
                onChange={(e) => setMemberRoleFilter(e.target.value)}
              >
                <option value="all">All roles</option>
                <option value="admin">Admin</option>
                <option value="recruiter">Recruiter</option>
              </Select>
            </FormField>

            <FormField label="Status filter" htmlFor="team-member-status-filter">
              <Select
                id="team-member-status-filter"
                name="member_status_filter"
                value={memberStatusFilter}
                onChange={(e) => setMemberStatusFilter(e.target.value)}
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Deactivated</option>
              </Select>
            </FormField>
          </div>

          {membersError ? (
            <Alert variant="danger" onDismiss={() => setMembersError(null)}>
              {membersError}
            </Alert>
          ) : null}

          {membersLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : members.length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" aria-hidden="true" />}
              title="No matching team members"
              description="Try adjusting your search or filter criteria."
            />
          ) : (
            <TableContainer>
              <TableScroll>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Member</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Joined</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {members.map((member) => {
                      const isSelf = member.id === user?.id;
                      const isActive = member.is_active !== false;
                      const isBusy = busyUserId === member.id;
                      return (
                        <TableRow key={member.id}>
                          <TableCell>
                            <div className="font-medium text-text-primary">
                              {member.first_name || member.email}
                              {isSelf ? (
                                <Badge variant="neutral" className="ml-2">
                                  You
                                </Badge>
                              ) : null}
                            </div>
                            <div className="text-xs text-text-secondary">
                              {member.email}
                            </div>
                          </TableCell>
                          <TableCell>
                            {isSelf ? (
                              <Badge variant="brand">
                                {formatRoleLabel(member.role)}
                              </Badge>
                            ) : (
                              <Select
                                id={`member-role-${member.id}`}
                                name={`member_role_${member.id}`}
                                aria-label={`Role for ${member.email}`}
                                value={member.role}
                                disabled={isBusy}
                                onChange={(e) =>
                                  void handleRoleChange(
                                    member,
                                    e.target.value as UserRole
                                  )
                                }
                              >
                                <option value="recruiter">Recruiter</option>
                                <option value="admin">Admin</option>
                              </Select>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge variant={isActive ? "success" : "danger"}>
                              {isActive ? "Active" : "Deactivated"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-sm text-text-secondary">
                            {formatDateTime(member.created_at)}
                          </TableCell>
                          <TableCell className="text-right">
                            {isSelf ? (
                              <span className="text-xs text-text-muted">—</span>
                            ) : (
                              <div className="inline-flex items-center gap-2">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={isBusy}
                                  onClick={() => setMemberToToggle(member)}
                                  leftIcon={
                                    isActive ? (
                                      <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                                    ) : (
                                      <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                    )
                                  }
                                >
                                  {isActive ? "Deactivate" : "Reactivate"}
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={isBusy}
                                  onClick={() => setMemberToRemove(member)}
                                  leftIcon={
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  }
                                >
                                  Remove
                                </Button>
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableScroll>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Invite by email</CardTitle>
            <CardDescription>
              Send a secure single-use invitation link valid for 7 days.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {inviteSuccess ? (
              <Alert variant="success" onDismiss={() => setInviteSuccess(null)}>
                {inviteSuccess}
              </Alert>
            ) : null}

            {inviteError ? (
              <Alert variant="danger" onDismiss={() => setInviteError(null)}>
                {inviteError}
              </Alert>
            ) : null}

            <form onSubmit={handleInviteSubmit} noValidate className="space-y-4">
              <FormField label="First name" htmlFor="invite-first-name">
                <Input
                  id="invite-first-name"
                  name="invite_first_name"
                  type="text"
                  autoComplete="given-name"
                  placeholder="Priya"
                  maxLength={100}
                  value={inviteFirstName}
                  onChange={(e) => setInviteFirstName(e.target.value)}
                  disabled={isInviting}
                />
              </FormField>

              <FormField label="Work email" htmlFor="invite-email" required>
                <Input
                  id="invite-email"
                  name="invite_email"
                  type="email"
                  autoComplete="email"
                  placeholder="colleague@company.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  disabled={isInviting}
                />
              </FormField>

              <FormField label="Role" htmlFor="invite-role" required>
                <Select
                  id="invite-role"
                  name="invite_role"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as UserRole)}
                  disabled={isInviting}
                >
                  <option value="recruiter">Recruiter</option>
                  <option value="admin">Admin</option>
                </Select>
              </FormField>

              <Button
                type="submit"
                isLoading={isInviting}
                leftIcon={<MailPlus className="h-4 w-4" aria-hidden="true" />}
              >
                {isInviting ? "Sending invitation..." : "Send invitation"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Add team member</CardTitle>
            <CardDescription>
              Create an account directly with a temporary password.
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

            {createError ? (
              <Alert variant="danger" onDismiss={() => setCreateError(null)}>
                {createError}
              </Alert>
            ) : null}

            <form onSubmit={handleCreateSubmit} noValidate className="space-y-4">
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
                  disabled={isCreating}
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
                  disabled={isCreating}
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
                  disabled={isCreating}
                />
              </FormField>

              <FormField label="Role" htmlFor="team-role" required>
                <Select
                  id="team-role"
                  name="role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  disabled={isCreating}
                >
                  <option value="recruiter">Recruiter</option>
                  <option value="admin">Admin</option>
                </Select>
              </FormField>

              <Button
                type="submit"
                isLoading={isCreating}
                leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
              >
                {isCreating ? "Adding member..." : "Add team member"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Invitations</CardTitle>
          <CardDescription>
            Track pending, accepted, declined, revoked, and expired invitations.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {invitationsError ? (
            <Alert variant="danger" onDismiss={() => setInvitationsError(null)}>
              {invitationsError}
            </Alert>
          ) : null}

          {invitationsLoading ? (
            <Skeleton className="h-12 w-full" />
          ) : invitations.length === 0 ? (
            <EmptyState
              icon={<Mail className="h-5 w-5" aria-hidden="true" />}
              title="No invitations sent yet"
              description="Invite colleagues by email to join your organization."
            />
          ) : (
            <TableContainer>
              <TableScroll>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Invitee</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Expires</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invitations.map((inv) => {
                      const statusInfo = getInvitationStatus(inv);
                      return (
                        <TableRow key={inv.id}>
                          <TableCell>
                            <div className="font-medium text-text-primary">
                              {inv.first_name || inv.email}
                            </div>
                            <div className="text-xs text-text-secondary">
                              {inv.email}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="brand">
                              {formatRoleLabel(inv.role)}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge variant={statusInfo.variant}>
                              {statusInfo.label}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-sm text-text-secondary">
                            {formatDateTime(inv.expires_at)}
                          </TableCell>
                          <TableCell className="text-right">
                            {statusInfo.isPending ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busyInviteId === inv.id}
                                onClick={() => setInviteToRevoke(inv)}
                              >
                                Revoke
                              </Button>
                            ) : (
                              <span className="text-xs text-text-muted">—</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableScroll>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={memberToToggle !== null}
        onCancel={() => setMemberToToggle(null)}
        title={
          memberToToggle?.is_active === false
            ? "Reactivate team member?"
            : "Deactivate team member?"
        }
        description={
          memberToToggle?.is_active === false
            ? `${memberToToggle?.first_name || memberToToggle?.email} will be able to sign in again.`
            : `${memberToToggle?.first_name || memberToToggle?.email} will be immediately signed out and blocked from signing in until reactivated.`
        }
        confirmLabel={
          memberToToggle?.is_active === false ? "Reactivate" : "Deactivate"
        }
        variant={memberToToggle?.is_active === false ? "primary" : "danger"}
        isLoading={busyUserId === memberToToggle?.id}
        onConfirm={() => void confirmToggleActive()}
      />

      <ConfirmDialog
        open={memberToRemove !== null}
        onCancel={() => setMemberToRemove(null)}
        title="Remove team member?"
        description={`This permanently removes ${memberToRemove?.first_name || memberToRemove?.email} from your organization.`}
        confirmLabel="Remove member"
        variant="danger"
        isLoading={busyUserId === memberToRemove?.id}
        onConfirm={() => void confirmRemoveMember()}
      />

      <ConfirmDialog
        open={inviteToRevoke !== null}
        onCancel={() => setInviteToRevoke(null)}
        title="Revoke invitation?"
        description={`The invitation link sent to ${inviteToRevoke?.email} will stop working immediately.`}
        confirmLabel="Revoke invitation"
        variant="danger"
        isLoading={busyInviteId === inviteToRevoke?.id}
        onConfirm={() => void confirmRevokeInvite()}
      />
    </div>
  );
}
