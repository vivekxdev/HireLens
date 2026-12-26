"use client";

import * as React from "react";
import { Alert, Button, Dialog, FormField, Input } from "@/components/ui";
import { ApiError, getReadableErrorMessage } from "@/lib/api/errors";
import { candidatesApi } from "@/lib/api/services";
import type { CandidateDetail } from "@/lib/types/api";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface CandidateFormDialogProps {
  open: boolean;
  mode: "create" | "edit";
  candidate?: CandidateDetail | null;
  onClose: () => void;
  onSaved: (candidate: CandidateDetail) => void;
}

export function CandidateFormDialog({
  open,
  mode,
  candidate,
  onClose,
  onSaved,
}: CandidateFormDialogProps) {
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);

  React.useEffect(() => {
    if (!open) return;
    setError(null);
    if (mode === "edit" && candidate) {
      setFullName(candidate.full_name ?? "");
      setEmail(candidate.email ?? "");
      setPhone(candidate.phone ?? "");
    } else {
      setFullName("");
      setEmail("");
      setPhone("");
    }
  }, [open, mode, candidate]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    setError(null);

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedPhone = phone.trim();

    if (mode === "create" && !trimmedName && !trimmedEmail && !trimmedPhone) {
      setError("Enter at least one of full name, email, or phone.");
      return;
    }
    if (trimmedEmail && !EMAIL_PATTERN.test(trimmedEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    if (trimmedName.length > 255) {
      setError("Full name must be 255 characters or fewer.");
      return;
    }
    if (trimmedEmail.length > 320) {
      setError("Email address must be 320 characters or fewer.");
      return;
    }
    if (trimmedPhone.length > 50) {
      setError("Phone number must be 50 characters or fewer.");
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const payload = {
        full_name: trimmedName || null,
        email: trimmedEmail || null,
        phone: trimmedPhone || null,
      };
      const saved =
        mode === "edit" && candidate
          ? await candidatesApi.update(candidate.id, payload)
          : await candidatesApi.create(payload);
      onSaved(saved);
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError(
          "A candidate with this email already exists in your organization."
        );
      } else {
        setError(
          getReadableErrorMessage(
            err,
            mode === "edit"
              ? "Unable to update candidate."
              : "Unable to create candidate."
          )
        );
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      disableClose={isSubmitting}
      title={mode === "edit" ? "Edit candidate" : "Add candidate"}
      description={
        mode === "edit"
          ? "Update contact details for this candidate."
          : "Create a candidate record directly in your organization talent pool."
      }
      size="sm"
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="candidate-form-dialog-form"
            isLoading={isSubmitting}
          >
            {isSubmitting
              ? mode === "edit"
                ? "Saving..."
                : "Creating..."
              : mode === "edit"
                ? "Save changes"
                : "Add candidate"}
          </Button>
        </>
      }
    >
      <form
        id="candidate-form-dialog-form"
        onSubmit={handleSubmit}
        noValidate
        className="space-y-4"
      >
        {error ? (
          <Alert variant="danger" onDismiss={() => setError(null)}>
            {error}
          </Alert>
        ) : null}

        <FormField label="Full name" htmlFor="candidate-form-full-name">
          <Input
            id="candidate-form-full-name"
            name="full_name"
            type="text"
            maxLength={255}
            placeholder="Meera Nair"
            value={fullName}
            onChange={(e) => {
              setFullName(e.target.value);
              if (error) setError(null);
            }}
            disabled={isSubmitting}
          />
        </FormField>

        <FormField label="Email address" htmlFor="candidate-form-email">
          <Input
            id="candidate-form-email"
            name="email"
            type="email"
            maxLength={320}
            placeholder="meera@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error) setError(null);
            }}
            disabled={isSubmitting}
          />
        </FormField>

        <FormField label="Phone number" htmlFor="candidate-form-phone">
          <Input
            id="candidate-form-phone"
            name="phone"
            type="tel"
            maxLength={50}
            placeholder="+1-555-0100"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              if (error) setError(null);
            }}
            disabled={isSubmitting}
          />
        </FormField>
      </form>
    </Dialog>
  );
}
