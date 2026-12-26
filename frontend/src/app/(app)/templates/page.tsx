"use client";

import * as React from "react";
import Link from "next/link";
import {
  Briefcase,
  Copy,
  Eye,
  FileText,
  LayoutTemplate,
  Mail,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { TemplateFormDialog } from "@/components/templates/template-form-dialog";
import { TemplatePreviewDialog } from "@/components/templates/template-preview-dialog";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  PageHeader,
  Pagination,
  Skeleton,
  StatCard,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
  useToast,
} from "@/components/ui";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { templatesApi } from "@/lib/api/services";
import { INTERVIEW_ROUND_LABELS } from "@/lib/interviews/labels";
import {
  getInterviewTemplateMetadata,
  getJobTemplateMetadata,
  TEMPLATE_CATEGORY_BADGE_VARIANT,
  TEMPLATE_CATEGORY_LABELS,
} from "@/lib/templates/labels";
import type {
  TemplateCategory,
  TemplateListResponse,
  TemplateRead,
} from "@/lib/types/api";
import { cn, formatDate } from "@/lib/utils";

type CategoryTab = "all" | TemplateCategory;

const CATEGORY_TABS: Array<{ id: CategoryTab; label: string }> = [
  { id: "all", label: "All templates" },
  { id: "job_description", label: "Job Descriptions" },
  { id: "email", label: "Email" },
  { id: "interview", label: "Interview" },
];

interface CategoryCounts {
  total: number | null;
  job_description: number | null;
  email: number | null;
  interview: number | null;
}

const EMPTY_COUNTS: CategoryCounts = {
  total: null,
  job_description: null,
  email: null,
  interview: null,
};

function renderTemplateMetaSummary(template: TemplateRead): string | null {
  if (template.category === "email") {
    const count = template.placeholders.length;
    return count > 0
      ? `${count} placeholder${count === 1 ? "" : "s"}`
      : "No placeholders";
  }
  if (template.category === "job_description") {
    const meta = getJobTemplateMetadata(template.metadata);
    const parts: string[] = [];
    if (meta.department) parts.push(meta.department);
    if (meta.requiredSkills.length > 0) {
      parts.push(
        `${meta.requiredSkills.length} default skill${meta.requiredSkills.length === 1 ? "" : "s"}`
      );
    }
    return parts.length > 0 ? parts.join(" · ") : null;
  }
  if (template.category === "interview") {
    const meta = getInterviewTemplateMetadata(template.metadata);
    const parts: string[] = [];
    if (meta.interviewRound) {
      parts.push(INTERVIEW_ROUND_LABELS[meta.interviewRound]);
    }
    if (meta.durationMinutes !== null) {
      parts.push(`${meta.durationMinutes} min`);
    }
    return parts.length > 0 ? parts.join(" · ") : null;
  }
  return null;
}

export default function TemplatesPage() {
  const { toast } = useToast();

  const [activeTab, setActiveTab] = React.useState<CategoryTab>("all");
  const [searchInput, setSearchInput] = React.useState("");
  const [debouncedSearch, setDebouncedSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const pageSize = 10;

  const [data, setData] = React.useState<TemplateListResponse | null>(null);
  const [counts, setCounts] = React.useState<CategoryCounts>(EMPTY_COUNTS);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isCountsLoading, setIsCountsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [refreshTick, setRefreshTick] = React.useState(0);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingTemplate, setEditingTemplate] =
    React.useState<TemplateRead | null>(null);
  const [previewTemplate, setPreviewTemplate] =
    React.useState<TemplateRead | null>(null);
  const [deletingTemplate, setDeletingTemplate] =
    React.useState<TemplateRead | null>(null);
  const [isDeleting, setIsDeleting] = React.useState(false);
  const [duplicatingId, setDuplicatingId] = React.useState<string | null>(null);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = searchInput.trim();
      setDebouncedSearch((prev) => {
        if (prev !== next) {
          setPage(1);
        }
        return next;
      });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  React.useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);

    templatesApi
      .list(
        {
          page,
          page_size: pageSize,
          category: activeTab === "all" ? undefined : activeTab,
          search: debouncedSearch || undefined,
        },
        controller.signal
      )
      .then((res) => {
        if (!controller.signal.aborted) {
          setData(res);
          setIsLoading(false);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(
          getReadableErrorMessage(
            err,
            "Unable to load templates. Please try again."
          )
        );
        setIsLoading(false);
      });

    return () => controller.abort();
  }, [activeTab, debouncedSearch, page, refreshTick]);

  React.useEffect(() => {
    const controller = new AbortController();
    setIsCountsLoading(true);

    Promise.all([
      templatesApi.list(
        { page: 1, page_size: 1, category: "job_description" },
        controller.signal
      ),
      templatesApi.list(
        { page: 1, page_size: 1, category: "email" },
        controller.signal
      ),
      templatesApi.list(
        { page: 1, page_size: 1, category: "interview" },
        controller.signal
      ),
    ])
      .then(([jdRes, emailRes, interviewRes]) => {
        if (controller.signal.aborted) return;
        setCounts({
          total: jdRes.total + emailRes.total + interviewRes.total,
          job_description: jdRes.total,
          email: emailRes.total,
          interview: interviewRes.total,
        });
        setIsCountsLoading(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setCounts(EMPTY_COUNTS);
        setIsCountsLoading(false);
      });

    return () => controller.abort();
  }, [refreshTick]);

  function triggerRefresh() {
    setRefreshTick((prev) => prev + 1);
  }

  function handleTabChange(nextTab: CategoryTab) {
    setActiveTab(nextTab);
    setPage(1);
  }

  function openCreateDialog() {
    setEditingTemplate(null);
    setFormOpen(true);
  }

  function openEditDialog(template: TemplateRead) {
    setEditingTemplate(template);
    setFormOpen(true);
  }

  async function handleDuplicate(template: TemplateRead) {
    if (duplicatingId) return;
    setDuplicatingId(template.id);
    try {
      const clone = await templatesApi.duplicate(template.id);
      toast({
        variant: "success",
        title: "Template duplicated",
        description: `Created "${clone.name}".`,
      });
      setPreviewTemplate(null);
      triggerRefresh();
    } catch (err) {
      toast({
        variant: "danger",
        title: "Could not duplicate template",
        description: getReadableErrorMessage(err, "Please try again."),
      });
    } finally {
      setDuplicatingId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingTemplate || isDeleting) return;
    setIsDeleting(true);
    try {
      await templatesApi.delete(deletingTemplate.id);
      toast({
        variant: "success",
        title: "Template deleted",
        description: `Removed "${deletingTemplate.name}".`,
      });
      setDeletingTemplate(null);
      if (data && data.items.length === 1 && page > 1) {
        setPage((prev) => prev - 1);
      } else {
        triggerRefresh();
      }
    } catch (err) {
      toast({
        variant: "danger",
        title: "Could not delete template",
        description: getReadableErrorMessage(err, "Please try again."),
      });
    } finally {
      setIsDeleting(false);
    }
  }

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const hasFilters = Boolean(debouncedSearch || activeTab !== "all");

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Insights & Tools"
        title="Templates"
        description="Manage reusable job descriptions, email drafts with safe placeholders, and interview evaluation guides."
        actions={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={triggerRefresh}
              leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
            >
              Refresh
            </Button>
            <Button
              type="button"
              onClick={openCreateDialog}
              leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
            >
              New template
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total templates"
          value={counts.total ?? "—"}
          subtext="Organization-wide library"
          icon={<LayoutTemplate className="h-4 w-4" aria-hidden="true" />}
          isLoading={isCountsLoading}
        />
        <StatCard
          label="Job descriptions"
          value={counts.job_description ?? "—"}
          subtext="Prefill new job forms"
          icon={<FileText className="h-4 w-4" aria-hidden="true" />}
          isLoading={isCountsLoading}
        />
        <StatCard
          label="Email templates"
          value={counts.email ?? "—"}
          subtext="Drafts & safe preview"
          icon={<Mail className="h-4 w-4" aria-hidden="true" />}
          isLoading={isCountsLoading}
        />
        <StatCard
          label="Interview guides"
          value={counts.interview ?? "—"}
          subtext="Apply when scheduling"
          icon={<MessageSquare className="h-4 w-4" aria-hidden="true" />}
          isLoading={isCountsLoading}
        />
      </div>

      {activeTab === "email" ? (
        <Alert variant="info" title="Drafting & preview only">
          Email templates support safe placeholder substitution for previewing
          messages. HireLens does not send emails automatically.
        </Alert>
      ) : null}

      <Card>
        <CardContent className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div
              role="tablist"
              aria-label="Template categories"
              className="inline-flex flex-wrap gap-1 rounded-[var(--radius-control)] border border-border-subtle bg-canvas p-1"
            >
              {CATEGORY_TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => handleTabChange(tab.id)}
                    className={cn(
                      "rounded-[calc(var(--radius-control)-2px)] px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                      isActive
                        ? "bg-surface text-brand-700 shadow-xs"
                        : "text-text-secondary hover:text-text-primary"
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="relative w-full lg:w-72">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
                aria-hidden="true"
              />
              <Input
                id="templates-search"
                name="search"
                type="search"
                aria-label="Search templates"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search templates..."
                className="pl-9 pr-8"
              />
              {searchInput ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    setDebouncedSearch("");
                    setPage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-text-muted hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>

          {error ? (
            <ErrorState
              title="Unable to load templates"
              description={error}
              onRetry={triggerRefresh}
            />
          ) : isLoading ? (
            <div className="space-y-3" aria-label="Loading templates">
              {[0, 1, 2, 3].map((row) => (
                <Skeleton key={row} className="h-14 w-full" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={<LayoutTemplate className="h-5 w-5" aria-hidden="true" />}
              title={
                hasFilters
                  ? "No matching templates"
                  : "No templates created yet"
              }
              description={
                hasFilters
                  ? "Try clearing your search or switching category tabs."
                  : "Create reusable templates for job descriptions, outreach emails, and interview guides."
              }
              action={
                hasFilters ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setActiveTab("all");
                      setSearchInput("");
                      setDebouncedSearch("");
                      setPage(1);
                    }}
                  >
                    Clear filters
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={openCreateDialog}
                    leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  >
                    Create template
                  </Button>
                )
              }
            />
          ) : (
            <>
              <TableContainer>
                <TableScroll>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Template</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead>Updated</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {items.map((template) => {
                        const metaSummary = renderTemplateMetaSummary(template);
                        return (
                          <TableRow key={template.id}>
                            <TableCell className="max-w-md">
                              <button
                                type="button"
                                onClick={() => setPreviewTemplate(template)}
                                className="text-left font-medium text-text-primary hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded"
                              >
                                {template.name}
                              </button>
                              {template.description ? (
                                <p className="mt-0.5 line-clamp-1 text-xs text-text-secondary">
                                  {template.description}
                                </p>
                              ) : null}
                              {metaSummary ? (
                                <p className="mt-0.5 text-xs text-text-muted">
                                  {metaSummary}
                                </p>
                              ) : null}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={
                                  TEMPLATE_CATEGORY_BADGE_VARIANT[
                                    template.category
                                  ]
                                }
                              >
                                {TEMPLATE_CATEGORY_LABELS[template.category]}
                              </Badge>
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-sm text-text-secondary">
                              <div>{formatDate(template.updated_at)}</div>
                              {template.created_by_email ? (
                                <div className="text-xs text-text-muted">
                                  {template.created_by_email}
                                </div>
                              ) : null}
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center justify-end gap-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  aria-label={`Preview ${template.name}`}
                                  onClick={() => setPreviewTemplate(template)}
                                >
                                  <Eye className="h-4 w-4" aria-hidden="true" />
                                </Button>
                                {template.category === "job_description" ? (
                                  <Link
                                    href={`/jobs/new?template=${template.id}`}
                                    aria-label={`Use ${template.name} in new job`}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-brand-700 transition-colors hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                                    title="Use in New Job"
                                  >
                                    <Briefcase
                                      className="h-4 w-4"
                                      aria-hidden="true"
                                    />
                                  </Link>
                                ) : null}
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  aria-label={`Edit ${template.name}`}
                                  onClick={() => openEditDialog(template)}
                                >
                                  <Pencil
                                    className="h-4 w-4"
                                    aria-hidden="true"
                                  />
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  aria-label={`Duplicate ${template.name}`}
                                  disabled={duplicatingId === template.id}
                                  onClick={() => void handleDuplicate(template)}
                                >
                                  <Copy
                                    className="h-4 w-4"
                                    aria-hidden="true"
                                  />
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  aria-label={`Delete ${template.name}`}
                                  className="text-danger-600 hover:bg-danger-50 hover:text-danger-700"
                                  onClick={() => setDeletingTemplate(template)}
                                >
                                  <Trash2
                                    className="h-4 w-4"
                                    aria-hidden="true"
                                  />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableScroll>
              </TableContainer>

              {data && data.total_pages > 1 ? (
                <Pagination
                  page={page}
                  pageSize={pageSize}
                  total={total}
                  totalPages={data.total_pages}
                  hasNext={data.has_next}
                  hasPrevious={data.has_previous}
                  onPageChange={setPage}
                />
              ) : (
                <p className="text-xs text-text-muted">
                  Showing {items.length} of {total} template
                  {total === 1 ? "" : "s"}
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <TemplateFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onSaved={() => triggerRefresh()}
        editingTemplate={editingTemplate}
        defaultCategory={activeTab === "all" ? "job_description" : activeTab}
      />

      <TemplatePreviewDialog
        open={Boolean(previewTemplate)}
        template={previewTemplate}
        onClose={() => setPreviewTemplate(null)}
        onEdit={(template) => openEditDialog(template)}
        onDuplicate={(template) => void handleDuplicate(template)}
        isDuplicating={
          previewTemplate ? duplicatingId === previewTemplate.id : false
        }
      />

      <ConfirmDialog
        open={Boolean(deletingTemplate)}
        title="Delete template?"
        description={
          deletingTemplate
            ? `This permanently deletes "${deletingTemplate.name}" from your organization's template library. Existing jobs and interviews are not affected.`
            : ""
        }
        confirmLabel="Delete template"
        variant="danger"
        isLoading={isDeleting}
        onCancel={() => {
          if (!isDeleting) setDeletingTemplate(null);
        }}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
