import { ProcessStatus, WorkOrderStatus } from '@prisma/client';
import { WorkOrdersService } from './work-orders.service';

describe('WorkOrdersService dashboard & tasks queries', () => {
  let service: WorkOrdersService;
  let mockPrisma: any;

  const makeVerificationProc = (idx: number, overrides: Partial<any> = {}) => ({
    id: `ver-${idx}`,
    workOrderId: `wo-ver-${idx}`,
    processName: `Verification ${idx}`,
    technicianId: idx % 2 === 0 ? `tech-${idx}` : null,
    sequence: 1,
    isVerification: true,
    status: ProcessStatus.NOT_STARTED,
    startedAt: null,
    createdAt: new Date(`2026-11-${10 + idx}T10:00:00Z`),
    technician:
      idx % 2 === 0
        ? { id: `tech-${idx}`, firstName: 'Eva', lastName: `${idx}` }
        : null,
    workOrder: {
      id: `wo-ver-${idx}`,
      folioNumber: `MAIN000${idx}`,
      boxNumber: `B-${idx}`,
      patient: `Patient V${idx}`,
      status: WorkOrderStatus.INTERNAL_VERIFICATION,
      deliveryDate: null,
      repetitionCount: 0,
      createdAt: new Date(`2026-11-${10 + idx}T10:00:00Z`),
      updatedAt: new Date(`2026-11-${10 + idx}T12:00:00Z`),
      doctor: {
        id: `doc-${idx}`,
        name: `Dr. Test ${idx}`,
        clinicName: 'Dental Clinic',
        phone: null,
        user: { phone: `+52550000000${idx}` },
      },
      prosthesisType: { id: 'pt-1', name: 'Crown' },
      branch: { id: 'branch-1', name: 'Main', defaultAdminId: 'admin-1' },
      processes: [
        { sequence: 0, status: ProcessStatus.COMPLETED },
        { sequence: 1, status: ProcessStatus.NOT_STARTED },
      ],
    },
    ...overrides,
  });

  const makeProductionProc = (idx: number, overrides: Partial<any> = {}) => ({
    id: `prod-${idx}`,
    workOrderId: `wo-prod-${idx}`,
    processName: `Finishing ${idx}`,
    technicianId: 'admin-1',
    sequence: 1,
    isVerification: false,
    status: ProcessStatus.NOT_STARTED,
    startedAt: null,
    lastPausedAt: null,
    totalPauseDuration: 0,
    pauseCount: 0,
    reworkActive: idx === 1,
    createdAt: new Date(`2026-11-${10 + idx}T10:00:00Z`),
    workOrder: {
      id: `wo-prod-${idx}`,
      folioNumber: `MAIN010${idx}`,
      boxNumber: `P-${idx}`,
      patient: `Patient P${idx}`,
      status: WorkOrderStatus.IN_PROGRESS,
      deliveryDate: null,
      repetitionCount: idx === 2 ? 1 : 0,
      createdAt: new Date(`2026-11-${10 + idx}T10:00:00Z`),
      updatedAt: new Date(`2026-11-${10 + idx}T12:00:00Z`),
      doctor: {
        id: `doc-${idx}`,
        name: `Dr. Prod ${idx}`,
        clinicName: 'Smile Care',
        phone: idx === 1 ? '+525511112222' : null,
        user: { phone: '+525599998888' },
      },
      prosthesisType: { id: 'pt-1', name: 'Zirconia' },
      processes: [
        {
          id: `step-0-${idx}`,
          sequence: 0,
          status: ProcessStatus.COMPLETED,
          processName: 'Design',
        },
        {
          id: `prod-${idx}`,
          sequence: 1,
          status: ProcessStatus.NOT_STARTED,
          processName: `Finishing ${idx}`,
        },
      ],
    },
    ...overrides,
  });

  beforeEach(() => {
    mockPrisma = {
      tenantSettings: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ timezone: 'America/Mexico_City' }),
      },
      workOrderProcess: { findMany: jest.fn() },
      workOrder: {
        groupBy: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
      },
      user: { findMany: jest.fn().mockResolvedValue([]) },
      repetitionLog: { findMany: jest.fn().mockResolvedValue([]) },
    };

    service = new WorkOrdersService(
      mockPrisma,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
  });

  it('caps dashboard verificationAlerts and assignedProductionSteps at 3 while preserving total counts and omitting duplicate WO lists', async () => {
    const verificationRows = [
      makeVerificationProc(1),
      makeVerificationProc(2),
      makeVerificationProc(3),
      makeVerificationProc(4),
      // Blocked step whose preceding step is not completed should be filtered out
      makeVerificationProc(5, {
        workOrder: {
          ...makeVerificationProc(5).workOrder,
          processes: [
            { sequence: 0, status: ProcessStatus.IN_PROGRESS },
            { sequence: 1, status: ProcessStatus.NOT_STARTED },
          ],
        },
      }),
    ];

    const productionRows = [
      makeProductionProc(1),
      makeProductionProc(2),
      makeProductionProc(3),
      makeProductionProc(4),
    ];

    mockPrisma.workOrderProcess.findMany.mockImplementation(
      async (args: any) => {
        if (args?.where?.isVerification === true) {
          return verificationRows;
        }
        if (args?.where?.technicianId === 'admin-1') {
          return productionRows;
        }
        return [];
      },
    );

    const result: any = await service.getDashboardStats(
      'tenant-1',
      'branch-1',
      'admin-1',
    );

    expect(result.verificationAlerts).toHaveLength(3);
    expect(result.verificationSummary).toEqual({
      total: 4,
      internal: 2,
      external: 2,
    });
    expect(result.assignedProductionSteps).toHaveLength(3);
    expect(result.productionTasksCount).toBe(4);
    expect(result.assignedProductionSteps[0]).toMatchObject({
      id: 'prod-1',
      isRework: true,
      isRepetition: false,
      doctorPhone: '+525511112222',
    });
    expect(result.assignedProductionSteps[1]).toMatchObject({
      id: 'prod-2',
      isRework: false,
      isRepetition: true,
      doctorPhone: '+525599998888',
    });
    expect(result.inProgressWOs).toBeUndefined();
    expect(result.verificationWOs).toBeUndefined();

    const prodFindCall = mockPrisma.workOrderProcess.findMany.mock.calls.find(
      (c: any[]) => c[0]?.where?.technicianId === 'admin-1',
    );
    expect(prodFindCall[0].orderBy).toEqual([
      { workOrder: { updatedAt: 'desc' } },
      { createdAt: 'desc' },
      { sequence: 'asc' },
    ]);
  });

  it('returns un-capped categorized productionTasks, inProgressTasks, and verificationTasks from getAllTasks', async () => {
    const verificationRows = [
      makeVerificationProc(1),
      makeVerificationProc(2),
      makeVerificationProc(3),
      makeVerificationProc(4),
    ];
    const productionRows = [
      makeProductionProc(1),
      makeProductionProc(2),
      makeProductionProc(3),
      makeProductionProc(4),
    ];
    const inProgressRows = [
      {
        id: 'wo-ip-1',
        folioNumber: 'MAIN0201',
        status: WorkOrderStatus.IN_PROGRESS,
        processes: [],
      },
      {
        id: 'wo-ip-2',
        folioNumber: 'MAIN0202',
        status: WorkOrderStatus.IN_PROGRESS,
        processes: [],
      },
    ];

    mockPrisma.workOrderProcess.findMany.mockImplementation(
      async (args: any) => {
        if (args?.where?.isVerification === true) {
          return verificationRows;
        }
        if (args?.where?.technicianId === 'admin-1') {
          return productionRows;
        }
        return [];
      },
    );
    mockPrisma.workOrder.findMany.mockResolvedValue(inProgressRows);

    const result = await service.getAllTasks('tenant-1', 'branch-1', 'admin-1');

    expect(result.productionTasks).toHaveLength(4);
    expect(result.inProgressTasks).toHaveLength(2);
    expect(result.verificationTasks).toHaveLength(4);
  });
});
