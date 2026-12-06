export type MatrixCellStatus =
  | 'Accepted'
  | 'Under review'
  | 'For revision'
  | 'Received'
  | 'Rejected'
  | 'Not received';

export type DecisionAction = 'Accept' | 'Return for revision' | 'Reject';

export interface MatrixRow {
  regionalOffice: string;
  q1: MatrixCellStatus;
  q2: MatrixCellStatus;
  q3: MatrixCellStatus;
  q4: MatrixCellStatus;
}

export interface ValidationCheck {
  label: string;
  passed: boolean;
}

export interface FlaggedChange {
  id: string;
  indicator: string;
  previous: number | string;
  reported: number | string;
  level: 'Low' | 'Medium' | 'High';
  reviewer: 'Pending' | 'Agreed' | 'Disputed';
}

export interface ReportRecordDetail {
  id: string;
  title: string;
  region: string;
  status: MatrixCellStatus;
  filename: string;
  receivedAt: string;
  version: string;
  originalFileUrl: string;
  sha256: string;
  senderEmail: string;
  validationChecks: ValidationCheck[];
  auditTrail: string[];
  flaggedChanges: FlaggedChange[];
}

export interface FetchReportStatusParams {
  year: string;
  region: string;
  status: string;
  selectedRegion: string;
}

export interface ReportStatusResponse {
  summary: {
    received: number;
    underReview: number;
    accepted: number;
    outstanding: number;
  };
  matrix: MatrixRow[];
  selectedRecord: ReportRecordDetail | null;
}

export interface SubmitDecisionParams {
  region: string;
  year: string;
  decision: DecisionAction;
  remarks: string;
}

const SAMPLE_MATRIX: MatrixRow[] = [
  { regionalOffice: 'NCR', q1: 'Accepted', q2: 'Accepted', q3: 'Under review', q4: 'Not received' },
  { regionalOffice: 'CAR', q1: 'Accepted', q2: 'Under review', q3: 'For revision', q4: 'Not received' },
  { regionalOffice: 'Region X', q1: 'Accepted', q2: 'Accepted', q3: 'Under review', q4: 'Not received' },
  { regionalOffice: 'Region IV-A', q1: 'Under review', q2: 'Accepted', q3: 'Accepted', q4: 'Not received' },
  { regionalOffice: 'BARMM', q1: 'For revision', q2: 'Under review', q3: 'Not received', q4: 'Not received' },
  { regionalOffice: 'NIR', q1: 'Accepted', q2: 'For revision', q3: 'Under review', q4: 'Not received' },
];

const SAMPLE_RECORDS: Record<string, ReportRecordDetail> = {
  'Region X': {
    id: 'rec-rx-2026-q3',
    title: 'Region X · CSOP Q3 2026',
    region: 'Region X',
    status: 'Under review',
    filename: 'REGION 10 -CSOP.pdf',
    receivedAt: 'Dec 2, 2026, 11:38 AM',
    version: 'Version 1 of 1',
    originalFileUrl: '#original-file',
    sha256: 'a41f8b90e21d44c7910b5e3f2d8c110a77b4c9e2',
    senderEmail: 'region10@agency.gov.ph',
    validationChecks: [
      { label: 'CSOP report', passed: true },
      { label: 'Region X', passed: true },
      { label: 'Year 2026', passed: true },
      { label: 'Sections 4 of 5 found', passed: false },
    ],
    auditTrail: [
      'Dec 2, 2026 · Uploaded via regional submission channel',
      'Dec 2, 2026 · Automated schema & report-year check completed',
    ],
    flaggedChanges: [
      { id: '1', indicator: 'Barangays with active BPATs', previous: 412, reported: 268, level: 'High', reviewer: 'Pending' },
      { id: '2', indicator: 'Community patrol activities', previous: 96, reported: 118, level: 'Medium', reviewer: 'Agreed' },
      { id: '3', indicator: 'Households reached', previous: 8420, reported: 9160, level: 'Low', reviewer: 'Pending' },
      { id: '4', indicator: 'Community safety orientations', previous: 34, reported: 29, level: 'Medium', reviewer: 'Pending' },
      { id: '5', indicator: 'Youth participants', previous: 1240, reported: 1485, level: 'Low', reviewer: 'Agreed' },
      { id: '6', indicator: 'BPAT training sessions', previous: 18, reported: 22, level: 'Low', reviewer: 'Pending' },
      { id: '7', indicator: 'Patrol visibility hours', previous: 720, reported: 684, level: 'High', reviewer: 'Pending' },
      { id: '8', indicator: 'Referral coordination meetings', previous: 12, reported: 15, level: 'Low', reviewer: 'Agreed' },
      { id: '9', indicator: 'Barangay action plans updated', previous: 76, reported: 81, level: 'Medium', reviewer: 'Pending' },
    ],
  },
};

function buildFallbackRecord(regionName: string): ReportRecordDetail {
  return (
    SAMPLE_RECORDS[regionName] ?? {
      id: `rec-${regionName.toLowerCase().replace(/\s+/g, '-')}-2026-q3`,
      title: `${regionName} · CSOP Q3 2026`,
      region: regionName,
      status: 'Under review',
      filename: `${regionName.toUpperCase().replace(/\s+/g, '_')}-CSOP.pdf`,
      receivedAt: 'Dec 2, 2026, 11:38 AM',
      version: 'Version 1 of 1',
      originalFileUrl: '#original-file',
      sha256: '7c9e2a11b04f88d356e19a04c2b8d71f33a9e4b1',
      senderEmail: `${regionName.toLowerCase().replace(/\s+/g, '')}@agency.gov.ph`,
      validationChecks: [
        { label: 'CSOP report', passed: true },
        { label: regionName, passed: true },
        { label: 'Year 2026', passed: true },
      ],
      auditTrail: ['Dec 2, 2026 · Record loaded in preview mode'],
      flaggedChanges: [],
    }
  );
}

export async function fetchReportStatus(
  params: FetchReportStatusParams
): Promise<ReportStatusResponse> {
  // Replace with your live Python endpoint when ready, e.g.:
  // const res = await fetch('/api/report-status', { ... });
  await new Promise((resolve) => setTimeout(resolve, 150));

  const filteredMatrix = SAMPLE_MATRIX.filter((row) => {
    const matchesRegion =
      params.region === 'All regions' || row.regionalOffice === params.region;
    const matchesStatus =
      params.status === 'All statuses' ||
      [row.q1, row.q2, row.q3, row.q4].includes(params.status as MatrixCellStatus);
    return matchesRegion && matchesStatus;
  });

  const activeRegion =
    filteredMatrix.find((r) => r.regionalOffice === params.selectedRegion)
      ?.regionalOffice ??
    filteredMatrix[0]?.regionalOffice ??
    null;

  return {
    summary: {
      received: 14,
      underReview: 5,
      accepted: 8,
      outstanding: 3,
    },
    matrix: filteredMatrix,
    selectedRecord: activeRegion ? buildFallbackRecord(activeRegion) : null,
  };
}

export async function submitReviewerDecision(
  params: SubmitDecisionParams
): Promise<ReportRecordDetail> {
  await new Promise((resolve) => setTimeout(resolve, 150));

  const nextStatus: MatrixCellStatus =
    params.decision === 'Accept'
      ? 'Accepted'
      : params.decision === 'Return for revision'
        ? 'For revision'
        : 'Rejected';

  const current = buildFallbackRecord(params.region);
  return {
    ...current,
    status: nextStatus,
    auditTrail: [
      ...current.auditTrail,
      `Decision "${params.decision}" (${params.year}): ${params.remarks}`,
    ],
  };
}