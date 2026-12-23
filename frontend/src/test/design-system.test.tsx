import * as React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  ErrorState,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
  Textarea,
  Tooltip,
} from "@/components/ui";

describe("Design system UI components", () => {
  it("renders Button loading and disabled states accessibly", () => {
    render(
      <Button isLoading variant="danger" size="sm">
        Delete
      </Button>
    );
    const btn = screen.getByRole("button", { name: "Delete" });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute("aria-busy", "true");
  });

  it("supports Input, Textarea, and Select error states", () => {
    render(
      <div>
        <Input aria-label="Email" hasError />
        <Textarea aria-label="Notes" hasError />
        <Select aria-label="Status" hasError defaultValue="open">
          <option value="open">Open</option>
        </Select>
      </div>
    );
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Notes")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Status")).toHaveAttribute("aria-invalid", "true");
  });

  it("renders Checkbox with label and description and toggles state", async () => {
    const user = userEvent.setup();
    render(
      <Checkbox
        label="Compare candidate"
        description="Include in side-by-side matrix"
      />
    );
    const checkbox = screen.getByRole("checkbox", { name: /compare candidate/i });
    expect(checkbox).not.toBeChecked();
    await user.click(checkbox);
    expect(checkbox).toBeChecked();
  });

  it("renders Badge sizes and Card interactive variant", () => {
    render(
      <Card interactive>
        <CardHeader>
          <CardTitle>Pipeline summary</CardTitle>
        </CardHeader>
        <CardContent>
          <Badge variant="success" size="sm" dot>
            Healthy
          </Badge>
        </CardContent>
      </Card>
    );
    expect(screen.getByText("Pipeline summary")).toBeInTheDocument();
    expect(screen.getByText("Healthy")).toBeInTheDocument();
  });

  it("renders Table primitives cleanly", () => {
    render(
      <TableContainer>
        <TableScroll>
          <Table>
            <TableHeader>
              <TableRow interactive={false}>
                <TableHead>Candidate</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell>Ada Lovelace</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </TableScroll>
      </TableContainer>
    );
    expect(
      screen.getByRole("columnheader", { name: "Candidate" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("cell", { name: "Ada Lovelace" })
    ).toBeInTheDocument();
  });

  it("renders ErrorState with retry action", async () => {
    const onRetry = vi.fn();
    const user = userEvent.setup();
    render(
      <ErrorState
        title="Could not load jobs"
        description="The API returned an unexpected error."
        onRetry={onRetry}
      />
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load jobs");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("shows Tooltip on focus/hover and dismisses with Escape", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Score reflects evaluated signals only.">
        <button type="button">Score info</button>
      </Tooltip>
    );

    const trigger = screen.getByRole("button", { name: "Score info" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    await user.hover(trigger);
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      "Score reflects evaluated signals only."
    );
    expect(trigger).toHaveAttribute("aria-describedby");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});
