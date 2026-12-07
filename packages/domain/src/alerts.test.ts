import { describe, expect, it } from 'vitest';
import {
  ALERT_TYPES,
  buildAlertDigest,
  buildEmailAlertDigest,
  defaultUserAlertPreferences,
  evaluateBudgetOverrunAlerts,
  evaluateLowPettyCashAlerts,
  evaluateOverduePayableAlerts,
  evaluateOverdueReceivableAlerts,
  evaluatePendingApprovalAlerts,
  mergeAlertPreferenceUpdates,
  validateAlertPreferenceUpdate,
  type AlertCompanyContext,
} from './alerts';

const COMPANY: AlertCompanyContext = {
  id: 'comp-1',
  code: 'ACME',
  legalName: 'Acme Constructions Pvt Ltd',
  role: 'accountant',
};

const OWNER_COMPANY: AlertCompanyContext = {
  ...COMPANY,
  role: null,
};

describe('alerts evaluators', () => {
  it('evaluates overdue_receivable and ignores paid, non-posted, future/same-day, and retention-only invoices', () => {
    const alerts = evaluateOverdueReceivableAlerts({
      company: COMPANY,
      asAtDate: '2026-11-20',
      invoices: [
        {
          id: 'inv-overdue',
          invoiceNumber: 'INV-00010',
          partyName: 'CUST-1 · Metro Rail',
          dueDate: '2026-11-10',
          projectId: 'proj-1',
          status: 'posted',
          totalPaise: 118_000,
          retentionPaise: 10_000,
          retentionReleasedPaise: 0,
          creditNotePaise: 8_000,
          receivedPaise: 50_000,
          nettedPaise: 0,
        },
        {
          // Fully collected except held retention -> outstanding is 0
          id: 'inv-paid-ret',
          invoiceNumber: 'INV-00011',
          partyName: 'CUST-1 · Metro Rail',
          dueDate: '2026-11-01',
          projectId: 'proj-1',
          status: 'posted',
          totalPaise: 100_000,
          retentionPaise: 10_000,
          retentionReleasedPaise: 0,
          creditNotePaise: 0,
          receivedPaise: 90_000,
          nettedPaise: 0,
        },
        {
          // Due today -> not overdue
          id: 'inv-due-today',
          invoiceNumber: 'INV-00012',
          partyName: 'CUST-2 · Bridge Corp',
          dueDate: '2026-11-20',
          projectId: null,
          status: 'posted',
          totalPaise: 50_000,
          retentionPaise: 0,
          retentionReleasedPaise: 0,
          creditNotePaise: 0,
          receivedPaise: 0,
          nettedPaise: 0,
        },
        {
          // Draft -> ignored
          id: 'inv-draft',
          invoiceNumber: 'INV-00013',
          partyName: 'CUST-2 · Bridge Corp',
          dueDate: '2026-11-01',
          projectId: null,
          status: 'draft',
          totalPaise: 50_000,
          retentionPaise: 0,
          retentionReleasedPaise: 0,
          creditNotePaise: 0,
          receivedPaise: 0,
          nettedPaise: 0,
        },
      ],
    });

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      alertType: 'overdue_receivable',
      severity: 'warning',
      entityId: 'inv-overdue',
      amountPaise: 50_000,
      metricLabel: '10 days overdue',
      link: '/c/comp-1/invoices/inv-overdue',
    });
    expect(alerts[0]!.message).toContain('CUST-1 · Metro Rail');
    expect(alerts[0]!.message).toContain('₹500.00');
  });

  it('evaluates overdue_payable after TDS, deductions, debit notes, payments, and nettings', () => {
    const alerts = evaluateOverduePayableAlerts({
      company: COMPANY,
      asAtDate: '2026-11-20',
      bills: [
        {
          id: 'bill-overdue',
          supplierInvoiceNumber: 'SUP/401',
          partyName: 'SUP-1 · UltraTech Cement',
          dueDate: '2026-11-15',
          status: 'posted',
          totalPaise: 100_000,
          tdsPaise: 2_000,
          deductionsPaise: 5_000,
          retentionReleasedPaise: 0,
          paidPaise: 30_000,
          debitNotePaise: 10_000,
          nettedPaise: 3_000,
        },
        {
          // Settled completely via TDS + deductions + payment -> 0 outstanding
          id: 'bill-settled',
          supplierInvoiceNumber: 'SUP/402',
          partyName: 'SUP-1 · UltraTech Cement',
          dueDate: '2026-11-01',
          status: 'posted',
          totalPaise: 100_000,
          tdsPaise: 2_000,
          deductionsPaise: 8_000,
          retentionReleasedPaise: 0,
          paidPaise: 90_000,
          debitNotePaise: 0,
          nettedPaise: 0,
        },
      ],
    });

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      alertType: 'overdue_payable',
      entityId: 'bill-overdue',
      amountPaise: 50_000,
      metricLabel: '5 days overdue',
      link: '/c/comp-1/bills/bill-overdue',
    });
  });

  it('evaluates pending_approval for actionable requests and variations while enforcing role & submitter checks', () => {
    const baseReq = {
      documentType: 'bill' as const,
      documentId: 'bill-1',
      title: 'SUP-1 · Bill 1',
      amountPaise: 250_000,
      status: 'pending' as const,
      currentStep: 0,
      steps: [{ name: 'Owner review', approverRole: 'owner' as const }],
      submittedById: 'user-submitter',
      submittedByName: 'Asha',
      submittedAt: '2026-11-19T10:00:00.000Z',
      events: [],
    };
    const variation = {
      id: 'var-1',
      projectId: 'proj-1',
      projectCode: 'PRJ-1',
      projectName: 'Tower A',
      variationNumber: 'VAR-00001',
      variationDate: '2026-11-18',
      title: 'Extra piling depth',
      amountPaise: 500_000,
      status: 'pending' as const,
    };

    const editReq = {
      id: 'er-1',
      companyId: 'comp-1',
      documentType: 'client_bill' as const,
      documentId: 'bill-9',
      documentTitle: 'SUP/009 — Steel Traders',
      requestedById: 'user-acct',
      requestedByName: 'Asha Accountant',
      requestedAt: '2026-11-18T11:00:00.000Z',
      reason: 'Update supplier GST rate correction',
      requestedChanges: 'Change line tax from 12% to 18%',
      originalSnapshot: {
        documentNumber: 'SUP/009',
        documentDate: '2026-11-18',
        amountPaise: 120_000,
        status: 'approved',
        partyName: 'Steel Traders',
        narration: 'Steel supply',
        lines: [],
      },
      status: 'pending' as const,
      decidedById: null,
      decidedByName: null,
      decidedAt: null,
      decisionComment: '',
      completedAt: null,
    };

    // Accountant cannot approve bills, edit requests, or variations
    expect(
      evaluatePendingApprovalAlerts({
        company: COMPANY,
        userId: 'user-acct',
        requests: [{ ...baseReq, id: 'req-1' }],
        editRequests: [editReq],
        variations: [variation],
      }),
    ).toHaveLength(0);

    // Owner sees pending approvals and pending edit requests
    const ownerAlerts = evaluatePendingApprovalAlerts({
      company: { ...COMPANY, role: null },
      userId: 'user-owner',
      requests: [
        { ...baseReq, id: 'req-self', submittedById: 'user-owner' },
        { ...baseReq, id: 'req-other', submittedById: 'user-submitter' },
      ],
      editRequests: [editReq, { ...editReq, id: 'er-2', status: 'approved' as const }],
      variations: [variation, { ...variation, id: 'var-2', status: 'approved' }],
    });

    expect(ownerAlerts).toHaveLength(4);
    expect(ownerAlerts.map((a) => a.entityId)).toEqual(['req-self', 'req-other', 'er-1', 'var-1']);
    expect(ownerAlerts[0]!.link).toBe('/c/comp-1/approvals');
    expect(ownerAlerts[2]!.link).toBe('/c/comp-1/approvals?tab=edit-requests');
    expect(ownerAlerts[3]!.link).toBe('/c/comp-1/projects/proj-1');
  });

  it('evaluates low_petty_cash with configurable threshold % and avoids false positives', () => {
    const funds = [
      {
        id: 'fund-low',
        name: 'Site Cash Box',
        authorizedFloatPaise: 1_000_000, // ₹10,000
        expectedBalancePaise: 150_000, // ₹1,500 = 15%
        active: true,
        projectId: 'proj-1',
        lastReconciledDate: null,
        entries: [],
      },
      {
        id: 'fund-exact',
        name: 'Exact Threshold Box',
        authorizedFloatPaise: 1_000_000, // ₹10,000
        expectedBalancePaise: 200_000, // ₹2,000 = 20%
        active: true,
        projectId: null,
        lastReconciledDate: null,
        entries: [],
      },
      {
        id: 'fund-ok',
        name: 'Healthy Box',
        authorizedFloatPaise: 1_000_000,
        expectedBalancePaise: 250_000, // 25% > 20%
        active: true,
        projectId: null,
        lastReconciledDate: null,
        entries: [],
      },
      {
        id: 'fund-inactive',
        name: 'Closed Box',
        authorizedFloatPaise: 1_000_000,
        expectedBalancePaise: 0,
        active: false,
        projectId: null,
        lastReconciledDate: null,
        entries: [],
      },
    ];

    const at20 = evaluateLowPettyCashAlerts({
      company: COMPANY,
      funds,
      lowPettyCashPercent: 20,
    });
    expect(at20.map((a) => a.entityId)).toEqual(['fund-low', 'fund-exact']);
    expect(at20[0]!.metricLabel).toBe('15% of float');
    expect(at20[0]!.link).toBe('/c/comp-1/petty-cash/fund-low');

    // Lower threshold to 10%: neither 15% nor 20% alerts
    const at10 = evaluateLowPettyCashAlerts({
      company: COMPANY,
      funds,
      lowPettyCashPercent: 10,
    });
    expect(at10).toHaveLength(0);

    // Raise threshold to 30%: 15%, 20%, and 25% all alert
    const at30 = evaluateLowPettyCashAlerts({
      company: COMPANY,
      funds,
      lowPettyCashPercent: 30,
    });
    expect(at30.map((a) => a.entityId)).toEqual(['fund-low', 'fund-exact', 'fund-ok']);
  });

  it('evaluates budget_overrun only for active projects with positive budgeted categories exceeded by actuals', () => {
    const alerts = evaluateBudgetOverrunAlerts({
      company: OWNER_COMPANY,
      projects: [
        {
          id: 'proj-over',
          code: 'PRJ-01',
          name: 'Skyline Tower',
          status: 'active',
          budgets: { material: 5_000_000, labour: 2_000_000, travel: 0 },
          entries: [
            { category: 'material', amountPaise: 6_500_000 }, // 30% overspend
            { category: 'labour', amountPaise: 2_000_000 }, // on budget
            { category: 'travel', amountPaise: 500_000 }, // unbudgeted (0) -> not overrun
          ],
        },
        {
          id: 'proj-closed',
          code: 'PRJ-02',
          name: 'Finished Block',
          status: 'closed',
          budgets: { material: 1_000_000 },
          entries: [{ category: 'material', amountPaise: 2_000_000 }],
        },
      ],
    });

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      alertType: 'budget_overrun',
      severity: 'error',
      entityId: 'proj-over',
      amountPaise: 1_500_000,
      metricLabel: '30% overspend',
      link: '/c/comp-1/projects/proj-over',
    });
    expect(alerts[0]!.message).toContain('Material');
    expect(alerts[0]!.message).toContain('₹15,000.00');
  });

  it('evaluates alerts across assigned company records for Accountant and Owner', () => {
    const pmCompany: AlertCompanyContext = { ...COMPANY, role: 'accountant' };
    const assigned = new Set(['proj-assigned']);

    expect(
      evaluateBudgetOverrunAlerts({
        company: pmCompany,
        assignedProjectIds: assigned,
        projects: [
          {
            id: 'proj-assigned',
            code: 'P1',
            name: 'Assigned',
            status: 'active',
            budgets: { material: 100 },
            entries: [{ category: 'material', amountPaise: 200 }],
          },
          {
            id: 'proj-other',
            code: 'P2',
            name: 'Unassigned',
            status: 'active',
            budgets: { material: 100 },
            entries: [{ category: 'material', amountPaise: 200 }],
          },
        ],
      }).map((a) => a.entityId),
    ).toEqual(['proj-assigned', 'proj-other']);

    expect(
      evaluateLowPettyCashAlerts({
        company: pmCompany,
        assignedProjectIds: assigned,
        funds: [
          {
            id: 'f1',
            name: 'Assigned Fund',
            authorizedFloatPaise: 1000,
            expectedBalancePaise: 100,
            active: true,
            projectId: 'proj-assigned',
            lastReconciledDate: null,
            entries: [],
          },
          {
            id: 'f2',
            name: 'Unassigned Fund',
            authorizedFloatPaise: 1000,
            expectedBalancePaise: 100,
            active: true,
            projectId: 'proj-other',
            lastReconciledDate: null,
            entries: [],
          },
        ],
      }).map((a) => a.entityId),
    ).toEqual(['f1', 'f2']);
  });
});

describe('digest, preferences, muting and email alerts', () => {
  it('validates preference updates and filters muted alerts while preserving summary counts', () => {
    expect(validateAlertPreferenceUpdate({ alertType: 'low_petty_cash', lowPettyCashPercent: 0 }))
      .toHaveProperty('lowPettyCashPercent');
    expect(validateAlertPreferenceUpdate({ alertType: 'low_petty_cash', lowPettyCashPercent: 91 }))
      .toHaveProperty('lowPettyCashPercent');
    expect(validateAlertPreferenceUpdate({ alertType: 'low_petty_cash', lowPettyCashPercent: 15 }))
      .toEqual({});

    const rawAlerts = [
      ...evaluateLowPettyCashAlerts({
        company: COMPANY,
        funds: [
          {
            id: 'f1',
            name: 'Site Cash',
            authorizedFloatPaise: 1_000_000,
            expectedBalancePaise: 100_000,
            active: true,
            projectId: null,
            lastReconciledDate: null,
          },
        ],
      }),
      ...evaluateBudgetOverrunAlerts({
        company: COMPANY,
        projects: [
          {
            id: 'p1',
            code: 'PRJ-1',
            name: 'Bridge',
            status: 'active',
            budgets: { material: 100_000 },
            entries: [{ category: 'material', amountPaise: 150_000 }],
          },
        ],
      }),
    ];

    const prefs = mergeAlertPreferenceUpdates(
      defaultUserAlertPreferences(),
      [{ alertType: 'low_petty_cash', inAppEnabled: false }],
      '2026-11-20T12:00:00.000Z',
    );
    expect(prefs).toHaveLength(ALERT_TYPES.length);

    const digest = buildAlertDigest({
      asAtDate: '2026-11-20',
      alerts: rawAlerts,
      preferences: prefs,
    });

    expect(digest.activeCount).toBe(1);
    expect(digest.totalUnfilteredCount).toBe(2);
    expect(digest.mutedCount).toBe(1);
    expect(digest.mutedAlertsCount).toBe(1);
    expect(digest.mutedTypesCount).toBe(1);
    expect(digest.mutedByType.low_petty_cash).toBe(1);
    expect(digest.alerts.map((a) => a.alertType)).toEqual(['budget_overrun']);
    expect(
      digest.allAlertsSummaryByType.find((s) => s.alertType === 'low_petty_cash'),
    ).toMatchObject({ totalCount: 1, activeCount: 0, muted: true });
  });

  it('builds email digest only for unmuted types with emailEnabled=true and returns null when empty', () => {
    const alerts = [
      ...evaluateLowPettyCashAlerts({
        company: COMPANY,
        funds: [
          {
            id: 'f1',
            name: 'Office <Box>',
            authorizedFloatPaise: 1_000_000,
            expectedBalancePaise: 100_000,
            active: true,
            projectId: null,
            lastReconciledDate: null,
          },
        ],
      }),
      ...evaluateBudgetOverrunAlerts({
        company: COMPANY,
        projects: [
          {
            id: 'p1',
            code: 'PRJ-1',
            name: 'Bridge',
            status: 'active',
            budgets: { material: 100_000 },
            entries: [{ category: 'material', amountPaise: 150_000 }],
          },
        ],
      }),
    ];

    // Muted low_petty_cash + email disabled on budget_overrun -> null
    const nonePrefs = mergeAlertPreferenceUpdates(
      defaultUserAlertPreferences(),
      [
        { alertType: 'low_petty_cash', inAppEnabled: false, emailEnabled: true },
        { alertType: 'budget_overrun', inAppEnabled: true, emailEnabled: false },
      ],
      '2026-11-20T12:00:00.000Z',
    );
    expect(
      buildEmailAlertDigest({
        user: { email: 'user@example.com', displayName: 'Asha' },
        alerts,
        preferences: nonePrefs,
        appBaseUrl: 'https://localhost:8443/',
      }),
    ).toBeNull();

    // Unmuted low_petty_cash with emailEnabled=true -> 1 alert included, HTML escaped
    const onePref = mergeAlertPreferenceUpdates(
      defaultUserAlertPreferences(),
      [{ alertType: 'budget_overrun', emailEnabled: false }],
      '2026-11-20T12:00:00.000Z',
    );
    const email = buildEmailAlertDigest({
      user: { email: 'user@example.com', displayName: 'Asha' },
      alerts,
      preferences: onePref,
      appBaseUrl: 'https://localhost:8443/',
    });
    expect(email).not.toBeNull();
    expect(email!.alertCount).toBe(1);
    expect(email!.subject).toContain('1 alert');
    expect(email!.text).toContain('https://localhost:8443/c/comp-1/petty-cash/f1');
    expect(email!.html).toContain('Office &#60;Box&#62;');
    expect(email!.html).not.toContain('Bridge');
  });
});
