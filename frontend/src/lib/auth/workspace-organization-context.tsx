"use client";

import * as React from "react";
import { authApi } from "@/lib/api/services";

interface WorkspaceOrganizationContextValue {
  provided: boolean;
  organizationName: string | null;
  isOrganizationLoading: boolean;
}

const DEFAULT_VALUE: WorkspaceOrganizationContextValue = {
  provided: false,
  organizationName: null,
  isOrganizationLoading: false,
};

const WorkspaceOrganizationContext =
  React.createContext<WorkspaceOrganizationContextValue>(DEFAULT_VALUE);

export function WorkspaceOrganizationProvider({
  userId,
  orgId,
  children,
}: {
  userId: string;
  orgId: string;
  children: React.ReactNode;
}) {
  const [organizationName, setOrganizationName] = React.useState<string | null>(
    null
  );
  const [isOrganizationLoading, setIsOrganizationLoading] =
    React.useState(true);

  React.useEffect(() => {
    const controller = new AbortController();
    setIsOrganizationLoading(true);
    setOrganizationName(null);

    authApi
      .account(controller.signal)
      .then((account) => {
        if (controller.signal.aborted) return;
        const name = account?.organization?.name?.trim() ?? "";
        setOrganizationName(name || null);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setOrganizationName(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsOrganizationLoading(false);
        }
      });

    return () => controller.abort();
  }, [userId, orgId]);

  const value = React.useMemo<WorkspaceOrganizationContextValue>(
    () => ({
      provided: true,
      organizationName,
      isOrganizationLoading,
    }),
    [organizationName, isOrganizationLoading]
  );

  return (
    <WorkspaceOrganizationContext.Provider value={value}>
      {children}
    </WorkspaceOrganizationContext.Provider>
  );
}

export function useWorkspaceOrganization(): WorkspaceOrganizationContextValue {
  return React.useContext(WorkspaceOrganizationContext);
}
