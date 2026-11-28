import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { RegionalAccessModal } from "@/components/regional-access-modal";

function openGateway() {
  const onOpenChange = vi.fn();
  render(<RegionalAccessModal open onOpenChange={onOpenChange} />);
  return onOpenChange;
}

function enterGateway(email: string) {
  openGateway();
  fireEvent.change(screen.getByLabelText("Regional Office Email Address"), {
    target: { value: email },
  });
  fireEvent.click(screen.getByRole("button", { name: /Proceed to Self-Check/i }));
}

describe("Regional Office Access Gateway", () => {
  it("shows the header, subtitle and email field with the official placeholder", () => {
    openGateway();

    expect(
      screen.getByRole("heading", { name: /Regional Office Access Gateway/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Please enter your official regional email address/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Regional Office Email Address")).toHaveAttribute(
      "placeholder",
      "e.g., region1@napolcom.gov.ph or r1.cpcs@napolcom.gov.ph",
    );
  });

  it("keeps the gateway open when no email is entered", () => {
    openGateway();
    fireEvent.click(screen.getByRole("button", { name: /Proceed to Self-Check/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Regional Office Email Address is required.",
    );
    expect(screen.queryByRole("heading", { name: /Sub-Panel A/i })).not.toBeInTheDocument();
  });

  it("rejects a malformed address instead of opening Sub-Panel A", () => {
    openGateway();
    fireEvent.change(screen.getByLabelText("Regional Office Email Address"), {
      target: { value: "region1@" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Proceed to Self-Check/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/Enter a valid email address/);
    expect(screen.queryByRole("heading", { name: /Sub-Panel A/i })).not.toBeInTheDocument();
  });

  it("transitions the modal body into Sub-Panel A for a valid address", () => {
    enterGateway("r1.cpcs@napolcom.gov.ph");

    expect(
      screen.getByRole("heading", { name: /Sub-Panel A: Regional Draft Self-Check/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Verified:/)).toBeInTheDocument();
    expect(screen.getByText("r1.cpcs@napolcom.gov.ph")).toBeInTheDocument();
    expect(screen.queryByLabelText("Regional Office Email Address")).not.toBeInTheDocument();
  });

  it("blocks the self-check until region, period and all four items are set", () => {
    enterGateway("region1@napolcom.gov.ph");
    fireEvent.click(screen.getByRole("button", { name: /Run Self-Check/i }));

    expect(screen.getByText("Select your regional office.")).toBeInTheDocument();
    expect(screen.getByText("Choose the reporting month.")).toBeInTheDocument();
    expect(
      screen.getByText("Confirm all four checklist items before running the self-check."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("passes the self-check once every requirement is met", () => {
    enterGateway("region1@napolcom.gov.ph");
    fireEvent.change(screen.getByLabelText("Regional Office"), {
      target: { value: "Region I – Ilocos" },
    });
    fireEvent.change(screen.getByLabelText("Reporting Period"), { target: { value: "2026-10" } });
    for (const item of screen.getAllByRole("checkbox")) fireEvent.click(item);

    fireEvent.click(screen.getByRole("button", { name: /Run Self-Check/i }));

    expect(screen.getByRole("status")).toHaveTextContent(
      /Self-check passed — 4 of 4 items confirmed/,
    );
  });

  it("Cancel closes the gateway", () => {
    const onOpenChange = openGateway();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
