import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import napolcomSeal from "../assets/napolcom.png";

import { ArrowRight, Bot, CheckSquare, Diamond, Home, Plus } from "lucide-react";

import { RegionalAccessModal } from "@/components/regional-access-modal";
import OfficialMatrixGate from "@/components/OfficialMatrixGate";

import OfficialMatrixPortal from "@/components/OfficialMatrixPortal";
import IntelligentReviewPortal from "@/components/intelligent-review/IntelligentReviewPortal";
import { cn } from "@/lib/utils";

const rows = [
  {
    id: "draft-upload",
    icon: Plus,
    area: "Regional Draft Upload",
    data: "Self-check of CSOP drafts — nothing is saved",
    caps: true,
    cta: true,
  },
  {
    id: "official-matrix",
    icon: CheckSquare,
    area: "Official Matrix Tab",
    data: "Final, human-validated records",
    caps: false,
    cta: true,
  },
  {
    id: "data-review",
    icon: Bot,
    area: "Intelligent Data Review Tab",
    data: "AI previews, cross-references, draft summaries",
    caps: false,
    cta: true,
  },
];

function Seal() {
  return (
    <img
      src={napolcomSeal}
      alt="Pambansang Komisyon ng Pulisya seal"
      fetchPriority="high"
      className="h-32 w-32 rounded-full shadow-[0_0_40px_oklch(0.8_0.16_85/0.6)]"
    />
  );
}

function Index() {
  const [active, setActive] = useState<number | null>(null);
  const [gatewayOpen, setGatewayOpen] = useState(false);
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);

  const handleRowClick = (rowId: string) => {
    if (rowId === "draft-upload") {
      setGatewayOpen(true);
    } else if (rowId === "official-matrix") {
      setMatrixOpen(true);
    } else if (rowId === "data-review") {
      setReviewOpen(true);
    }
  };

  return (
    <main className="min-h-screen bg-(image:--gradient-page) px-4 py-12 font-display text-foreground sm:px-10">
      <div className="mx-auto max-w-6xl space-y-10">
        <div className="flex justify-center">
          <Seal />
        </div>
        <h1 className="mt-8 text-center text-2xl font-extrabold uppercase leading-tight tracking-[0.2em] [text-shadow:0_3px_0_oklch(0_0_0/0.6)] sm:text-4xl">
          National Crime Prevention Program
          <br />
          (NCPP)
        </h1>
        <div className="mx-auto mt-4 h-0.5 w-64 bg-linear-to-r from-transparent via-gold to-transparent" />
        {/* Report title banner */}
        <div className="mt-8">
          <div className="relative">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-linear-to-r from-transparent via-[oklch(0.78_0.12_200/0.7)] to-transparent"
          />
          <div className="relative mx-auto w-fit max-w-full rounded-2xl border border-[oklch(0.78_0.12_200/0.45)] bg-linear-to-b from-[oklch(0.3_0.06_235)] to-[oklch(0.22_0.05_245)] px-6 py-4 shadow-[0_0_28px_-6px_oklch(0.78_0.12_200/0.55),inset_0_1px_0_oklch(1_0_0/0.08)] sm:px-10 sm:py-5">
            <h2 className="text-center text-xl font-extrabold uppercase leading-tight tracking-[0.04em] sm:text-3xl">
              <span className="text-gold [text-shadow:0_0_18px_oklch(0.82_0.14_85/0.35)]">Community Service Oriented Policing (CSOP)</span>
            </h2>
          </div>
          </div>
          <p className="mt-4 text-center text-sm font-medium tracking-wide text-foreground/80 sm:text-lg">
            Operation &amp; Monitoring Logs — Strengthening Community-Based Crime Prevention Initiatives
          </p>
        </div>
        <div className="mt-5 grid grid-cols-2 items-center gap-4 rounded-2xl bg-(image:--gradient-header) px-6 py-5 text-lg font-bold sm:text-2xl">
          <div className="flex items-center gap-4">
            <Diamond className="h-8 w-8 shrink-0 text-glow" /> Dashboard Area
          </div>
          <div className="text-right sm:pr-6">What Happens Here?</div>
        </div>

        <ul className="mt-4 space-y-4" onMouseLeave={() => setActive(null)}>
          {rows.map((r, i) => {
            const on = active === i;
            const Icon = r.icon;
            const cellClass =
              "flex w-full items-center gap-5 rounded-2xl border bg-panel px-6 py-6 transition-colors duration-300 " +
              (on ? "border-glow/60" : "border-border/20");
            const badgeClass =
              "flex h-14 w-14 shrink-0 items-center justify-center rounded-full transition-colors " +
              (on ? "bg-glow text-glow-foreground" : "bg-foreground/10 text-glow");

            return (
              <li
                key={r.area}
                tabIndex={r.cta ? -1 : 0}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className="grid cursor-pointer grid-cols-1 gap-4 outline-hidden sm:grid-cols-2"
              >
                {r.cta ? (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={
                      r.id === "draft-upload"
                        ? gatewayOpen
                        : r.id === "data-review"
                          ? reviewOpen
                          : matrixOpen
                    }
                    onClick={() => handleRowClick(r.id)}
                    className={cn(
                      cellClass,
                      "cursor-pointer text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-glow/60"
                    )}
                  >
                    <span className={badgeClass}>
                      <Icon className="h-7 w-7" />
                    </span>
                    <span className="min-w-0 flex-1 text-lg font-bold sm:text-2xl">
                      {r.area}
                    </span>
                    <ArrowRight
                      className={cn(
                        "h-6 w-6 shrink-0 transition-transform duration-300",
                        on ? "translate-x-1 text-glow" : "text-muted-foreground"
                      )}
                    />
                  </button>
                ) : (
                  <div className={cellClass}>
                    <span className={badgeClass}>
                      <Icon className="h-7 w-7" />
                    </span>
                    <span className="min-w-0 text-lg font-bold sm:text-2xl">
                      {r.area}
                    </span>
                  </div>
                )}
                <div
                  className={`flex items-center rounded-2xl border px-8 py-6 transition-all duration-300 ease-out ${
                    on
                      ? "-translate-y-1 scale-[1.04] border-glow bg-glow text-glow-foreground shadow-(--shadow-pop)"
                      : "border-border/20 bg-panel"
                  } ${
                    r.caps
                      ? "text-base uppercase tracking-wider sm:text-lg"
                      : "text-lg sm:text-xl"
                  } font-semibold`}
                >
                  {r.data}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Regional Access Modal (Draft Upload) */}
      <RegionalAccessModal open={gatewayOpen} onOpenChange={setGatewayOpen} />

      {/* Official Matrix Modal (login first, then the matrix) */}
      {matrixOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 sm:p-8">
          <div className="relative w-full max-w-6xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-800 bg-[#0B1320] shadow-2xl">
            <button
              type="button"
              onClick={() => setMatrixOpen(false)}
              className="sticky top-4 z-20 ml-auto mr-4 mt-4 flex w-fit items-center gap-2 shadow-lg rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-200 transition-colors hover:border-glow/60 hover:text-white"
              aria-label="Back to the landing page"
            >
              <Home className="h-4 w-4" />
              Home
            </button>
            <div className="p-2 pt-2 sm:p-4 sm:pt-2">
              <OfficialMatrixGate
                requireFreshSignIn
                onBack={() => setMatrixOpen(false)}
              >
                {(validator) => <OfficialMatrixPortal validator={validator} />}
              </OfficialMatrixGate>
            </div>
          </div>
        </div>
      )}

      {/* Intelligent Data Review Modal (same validator sign-in, then Analytics + Executive Review) */}
      {reviewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 sm:p-8">
          <div className="relative w-full max-w-7xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-800 bg-[#0B1320] shadow-2xl">
            <button
              type="button"
              onClick={() => setReviewOpen(false)}
              className="sticky top-4 z-20 ml-auto mr-4 mt-4 flex w-fit items-center gap-2 shadow-lg rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-200 transition-colors hover:border-glow/60 hover:text-white"
              aria-label="Back to the landing page"
            >
              <Home className="h-4 w-4" />
              Home
            </button>
            <div className="p-2 pt-2 sm:p-4 sm:pt-2">
              <OfficialMatrixGate
                requireFreshSignIn
                onBack={() => setReviewOpen(false)}
                tabLabel="Intelligent Data Review Tab"
                title="Intelligent Data Review Access"
                description="Sign in to view CSOP report analytics, executive review and Ask NCPP insights drawn from the validated regional reports."
                areaName="the Intelligent Data Review"
                allowRegional
              >
                {(validator) => <IntelligentReviewPortal validator={validator} />}
              </OfficialMatrixGate>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "NCPP — Community Service-Oriented Policing" },
      {
        name: "description",
        content:
          "Quick reference for CSOP regional dashboard areas and the data each stores.",
      },
      {
        property: "og:title",
        content: "NCPP — Community Service-Oriented Policing",
      },
      {
        property: "og:description",
        content:
          "Quick reference for CSOP regional dashboard areas and the data each stores.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});