import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { generateFolioNumber } from '../../common/utils/folio.util';
import {
  startOfDayInTz,
  parseCalendarDate,
} from '../../common/utils/timezone.util';
import { NotificationsService } from '../notifications/notifications.service';
import { WebsocketsGateway } from '../websockets/websockets.gateway';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { MailService } from '../mail/mail.service';
import { CreateWorkOrderDto, UpdateWorkOrderDto } from './dto';
import {
  WorkOrderStatus,
  UserRole,
  UserStatus,
  ProcessStatus,
  ProcessActivityAction,
} from '@prisma/client';

@Injectable()
export class WorkOrdersService implements OnModuleInit {
  private readonly logger = new Logger(WorkOrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
    private readonly auditLogsService: AuditLogsService,
    private readonly websocketsGateway: WebsocketsGateway,
    private readonly mailService: MailService,
  ) {}

  async onModuleInit() {
    try {
      // Only recalculate work orders that have at least one process with
      // actual activity (not all NOT_STARTED). This prevents overwriting
      // intentionally-set statuses (e.g. CREATED) on work orders where
      // no process work has begun yet.
      const activeWorkOrders = await this.prisma.workOrder.findMany({
        where: {
          status: {
            notIn: [WorkOrderStatus.COMPLETED, WorkOrderStatus.CANCELLED],
          },
        },
        select: { id: true },
        // Require at least one process that has progressed beyond NOT_STARTED
        // to avoid recalculating work orders with no in-flight activity.
      });

      let recalculatedCount = 0;
      let skippedCount = 0;

      for (const wo of activeWorkOrders) {
        const processes = await this.prisma.workOrderProcess.findMany({
          where: { workOrderId: wo.id },
          select: { status: true },
        });

        // Skip recalculation if no processes exist or ALL processes are
        // still NOT_STARTED — the current status was set intentionally
        // (e.g. via "create" action) and should not be overridden.
        const hasInFlightProcess = processes.some(
          (p) => p.status !== ProcessStatus.NOT_STARTED,
        );

        if (!hasInFlightProcess) {
          skippedCount++;
          continue;
        }

        await this.updateWorkOrderStatus(wo.id);
        recalculatedCount++;
      }

      this.logger.log(
        `Startup status sync: recalculated ${recalculatedCount}, skipped ${skippedCount} (no in-flight processes) out of ${activeWorkOrders.length} active work orders.`,
      );
    } catch (err) {
      this.logger.error(
        'Failed to recalculate work order statuses on startup',
        err,
      );
    }
  }

  /**
   * Triggers the external verification notification flow for a process step.
   * If the associated doctor is an integrated doctor, it notifies the clinic portal
   * and sends an email. It skips the internal admin notifications.
   * If the doctor is local, it runs the standard admin notifications and email.
   */
  async triggerExternalVerification(
    tenantId: string,
    workOrderId: string,
    processId: string,
    processName: string,
  ) {
    const workOrder = await this.prisma.workOrder.findUnique({
      where: { id: workOrderId },
      include: {
        doctor: {
          include: {
            clinic: true,
          },
        },
        tenant: true,
      },
    });

    if (!workOrder) return;

    const doctor = workOrder.doctor;
    const isIntegrated = doctor && doctor.clinicId && doctor.clinic?.url;

    // 1. Send email notification to doctor's registered email address (applicable to both local and integrated)
    if (doctor && doctor.email) {
      await this.mailService.sendExternalVerificationPending(
        doctor.email,
        doctor.name,
        workOrder.patient || '',
        workOrder.folioNumber,
        processName,
        workOrder.tenant.name,
      );
    }

    if (isIntegrated) {
      // 2. For Integrated Doctors: Notify via Clinic Portal HTTP POST call
      const clinicUrl = doctor.clinic!.url;
      const notificationUrl = `${clinicUrl}/api/integration/notifications`;

      this.logger.log(
        `Notifying integrated clinic at ${notificationUrl} for WO ${workOrder.folioNumber}`,
      );

      const apiKeyRecord = workOrder.branchId
        ? await this.prisma.apiKey.findFirst({
            where: {
              branchId: workOrder.branchId,
              isActive: true,
            },
          })
        : null;
      const apiKey = apiKeyRecord ? apiKeyRecord.key : '';

      try {
        const response = await (global as any).fetch(notificationUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(apiKey && { 'X-API-Key': apiKey }),
          },
          body: JSON.stringify({
            event: 'EXTERNAL_VERIFICATION_REQUESTED',
            workOrderId: workOrder.id,
            folioNumber: workOrder.folioNumber,
            patient: workOrder.patient,
            processName: processName,
            doctor: {
              id: doctor.id,
              name: doctor.name,
              email: doctor.email,
            },
          }),
        });

        if (!response.ok) {
          this.logger.error(
            `Failed to notify clinic: ${response.status} - ${response.statusText}`,
          );
        } else {
          this.logger.log(`Successfully notified clinic at ${notificationUrl}`);
        }
      } catch (err: any) {
        this.logger.error(
          `Error sending notification to clinic at ${notificationUrl}: ${err.message}`,
        );
      }
    } else {
      // 3. For Local Doctors: Notify all active branch admins
      const branchAdmins = await this.prisma.user.findMany({
        where: {
          tenantId,
          branchId: workOrder.branchId,
          role: UserRole.ADMIN,
          status: UserStatus.ACTIVE,
        },
      });

      for (const admin of branchAdmins) {
        await this.notificationsService.create({
          tenantId,
          userId: admin.id,
          title: 'Verification Pending',
          message: `WO "${workOrder.folioNumber}"${workOrder.boxNumber ? ` (Box: ${workOrder.boxNumber})` : ''} requires verification "${processName}".`,
          type: 'VERIFICATION_PENDING',
          referenceId: workOrderId,
        });

        await this.auditLogsService.log({
          tenantId,
          action: 'NOTIFICATION_TRIGGERED',
          entityName: 'NOTIFICATION',
          entityId: workOrderId,
          details: {
            userId: admin.id,
            title: 'Verification Pending Alert',
          },
        });
      }
    }
  }

  /**
   * Notifies an integrated clinic when a new Work Order is created for one of its doctors.
   */
  async notifyClinicWorkOrderCreated(
    workOrder: any,
    doctor: any,
    clinic: any,
    prosthesisTypeName?: string,
  ) {
    if (!clinic?.url) return;
    const notificationUrl = `${clinic.url}/api/integration/notifications`;
    this.logger.log(
      `Notifying integrated clinic at ${notificationUrl} for new WO ${workOrder.folioNumber}`,
    );

    const apiKeyRecord = workOrder.branchId
      ? await this.prisma.apiKey.findFirst({
          where: {
            branchId: workOrder.branchId,
            isActive: true,
          },
        })
      : null;
    const apiKey = apiKeyRecord ? apiKeyRecord.key : '';

    try {
      const response = await (global as any).fetch(notificationUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey && { 'X-API-Key': apiKey }),
        },
        body: JSON.stringify({
          event: 'WORK_ORDER_CREATED',
          workOrderId: workOrder.id,
          folioNumber: workOrder.folioNumber,
          patient: workOrder.patient,
          prosthesisTypeName: prosthesisTypeName || null,
          color: workOrder.color,
          deliveryDate: workOrder.deliveryDate,
          status: workOrder.status,
          doctor: {
            id: doctor.id,
            name: doctor.name,
            email: doctor.email,
          },
          createdAt: workOrder.createdAt,
        }),
      });

      if (!response.ok) {
        this.logger.error(
          `Failed to notify clinic about new WO: ${response.status} - ${response.statusText}`,
        );
      } else {
        this.logger.log(
          `Successfully notified clinic at ${notificationUrl} about new WO ${workOrder.folioNumber}`,
        );
      }
    } catch (err: any) {
      this.logger.error(
        `Error notifying clinic about new WO at ${notificationUrl}: ${err.message}`,
      );
    }
  }

  /**
   * Helper to calculate overall Work Order status from underlying processes.
   */
  private calculateWorkOrderStatus(
    processes: {
      isVerification: boolean;
      technicianId: string | null;
      status: ProcessStatus;
      sequence?: number;
    }[],
  ): WorkOrderStatus {
    if (!processes || processes.length === 0) {
      return WorkOrderStatus.CREATED;
    }

    const sorted = [...processes].sort(
      (a, b) => (a.sequence ?? 0) - (b.sequence ?? 0),
    );

    // 1. If any process is FAILED -> FAILED
    if (sorted.some((p) => p.status === ProcessStatus.FAILED)) {
      return WorkOrderStatus.FAILED;
    }

    // 2. If any process is CANCELLED -> CANCELLED
    if (sorted.some((p) => p.status === ProcessStatus.CANCELLED)) {
      return WorkOrderStatus.CANCELLED;
    }

    // 3. If all processes are COMPLETED -> COMPLETED
    if (sorted.every((p) => p.status === ProcessStatus.COMPLETED)) {
      return WorkOrderStatus.COMPLETED;
    }

    // 4. If any process is IN_PROGRESS or PAUSED (active work takes precedence)
    const inProgressProc = sorted.find(
      (p) =>
        p.status === ProcessStatus.IN_PROGRESS ||
        p.status === ProcessStatus.PAUSED,
    );
    if (inProgressProc) {
      if (inProgressProc.isVerification) {
        return inProgressProc.technicianId
          ? WorkOrderStatus.INTERNAL_VERIFICATION
          : WorkOrderStatus.EXTERNAL_VERIFICATION;
      }
      return WorkOrderStatus.IN_PROGRESS;
    }

    // 5. Find the next pending process step in sequence (first step not completed/failed/cancelled)
    const nextStep = sorted.find(
      (p) =>
        p.status !== ProcessStatus.COMPLETED &&
        p.status !== ProcessStatus.FAILED &&
        p.status !== ProcessStatus.CANCELLED,
    );

    if (nextStep && nextStep.isVerification) {
      return nextStep.technicianId
        ? WorkOrderStatus.INTERNAL_VERIFICATION
        : WorkOrderStatus.EXTERNAL_VERIFICATION;
    }

    // 6. Otherwise, check initial assignments
    const allNotStarted = sorted.every(
      (p) => p.status === ProcessStatus.NOT_STARTED,
    );
    if (allNotStarted) {
      const allAssigned =
        sorted.length > 0 &&
        sorted.every((p) => {
          if (p.isVerification && !p.technicianId) {
            return true;
          }
          return (
            p.technicianId !== null &&
            p.technicianId !== undefined &&
            p.technicianId !== ''
          );
        });
      return allAssigned ? WorkOrderStatus.ASSIGNED : WorkOrderStatus.CREATED;
    }

    // Default fallback
    return WorkOrderStatus.IN_PROGRESS;
  }

  // Standard includes for returning full work order data
  private readonly fullInclude: any = {
    doctor: {
      select: { id: true, name: true, clinicName: true, email: true },
    },
    prosthesisType: {
      select: { id: true, name: true },
    },
    branch: {
      select: { id: true, name: true, code: true, defaultAdminId: true },
    },
    createdBy: {
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        role: true,
      },
    },
    notesList: {
      orderBy: { createdAt: 'asc' as const },
      include: {
        author: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            role: true,
          },
        },
      },
    },
    processes: {
      orderBy: { sequence: 'asc' as const },
      include: {
        technician: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            role: true,
          },
        },
        activityLogs: {
          orderBy: { timestamp: 'asc' as const },
        },
      },
    },
    reworkLogs: {
      orderBy: { initiatedAt: 'desc' as const },
      include: {
        initiatedBy: {
          select: { id: true, firstName: true, lastName: true },
        },
        technician: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    },
    repetitionLogs: {
      orderBy: { initiatedAt: 'desc' as const },
      include: {
        initiatedBy: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    },
  };

  private mapWorkOrder(wo: any) {
    if (!wo) return wo;
    const fallbackCreatedBy = wo.createdBy || {
      id: '',
      firstName: 'System',
      lastName: '',
      role: 'ADMIN',
      email: '',
    };
    if (wo.isExternal && wo.doctor) {
      return {
        ...wo,
        createdBy: {
          id: wo.doctor.id,
          firstName: wo.doctor.name,
          lastName: '',
          role: 'DOCTOR',
          email: wo.doctor.email || '',
        },
      };
    }
    return {
      ...wo,
      createdBy: fallbackCreatedBy,
    };
  }

  private mapWorkOrders(wos: any[]) {
    if (!Array.isArray(wos)) return [];
    return wos.map((wo) => this.mapWorkOrder(wo));
  }

  /**
   * Generate the next folio number for a branch.
   * Format: <BranchCode><4-digit sequential> e.g. BRN0001
   */
  private async generateFolioNumber(
    tenantId: string,
    branchId: string,
  ): Promise<string> {
    return generateFolioNumber(this.prisma, tenantId, branchId);
  }

  async create(
    tenantId: string,
    branchIdContext: string | null,
    userId: string,
    userRole: string,
    dto: CreateWorkOrderDto,
  ) {
    const {
      doctorId,
      patient,
      boxNumber,
      fileNumber,
      prosthesisTypeId,
      specification,
      color,
      notes,
      totalQuote,
      initialPayment,
      paymentReferenceNumber,
      branchId,
      action,
      processes,
    } = dto;

    // Force branch for Administrators
    let finalBranchId = branchId;
    if (userRole === 'ADMIN') {
      if (!branchIdContext) {
        throw new BadRequestException(
          'Branch context is required for administrators.',
        );
      }
      finalBranchId = branchIdContext;
    }

    if (!finalBranchId) {
      throw new BadRequestException(
        'Branch is required to create a work order.',
      );
    }

    // 1. Verify branch belongs to tenant
    const branchRecord = await this.prisma.branch.findFirst({
      where: { id: finalBranchId, tenantId },
    });
    if (!branchRecord) {
      throw new NotFoundException(
        `Branch with ID "${finalBranchId}" does not exist in your organization.`,
      );
    }

    // 2. Verify doctor belongs to tenant
    const doctor = await this.prisma.doctor.findFirst({
      where: { id: doctorId, tenantId },
      include: { clinic: true },
    });
    if (!doctor) {
      throw new NotFoundException(`Doctor with ID "${doctorId}" not found.`);
    }

    const isIntegrated = Boolean(
      doctor && doctor.clinicId && doctor.clinic?.url,
    );

    // 3. Verify prosthesis type belongs to tenant
    const prosthesisType = await this.prisma.prosthesisType.findFirst({
      where: { id: prosthesisTypeId, tenantId },
    });
    if (!prosthesisType) {
      throw new NotFoundException(
        `Prosthesis type with ID "${prosthesisTypeId}" not found.`,
      );
    }

    // 4. Generate folio number
    const folioNumber = await this.generateFolioNumber(tenantId, finalBranchId);

    // 5. Determine processes and status
    const mappedProcesses = await Promise.all(
      processes.map(async (p) => {
        const isVerification = p.isVerification || false;
        let validTechnicianId: string | null = null;

        if (p.technicianId) {
          const userExists = await this.prisma.user.findFirst({
            where: { id: p.technicianId, tenantId },
          });
          if (userExists) {
            validTechnicianId = userExists.id;
          }
        }

        const isExternalVerification = isVerification && !validTechnicianId;
        const processName =
          p.processName ||
          (isExternalVerification
            ? 'Verification (External)'
            : 'Verification (Internal)');

        return {
          processName,
          technicianId: validTechnicianId,
          sequence: p.sequence,
          isVerification,
          status: (p as any).status || ProcessStatus.NOT_STARTED,
        };
      }),
    );

    if (action === 'createAndAssign') {
      if (!mappedProcesses || mappedProcesses.length === 0) {
        throw new BadRequestException(
          'Cannot assign Work Order: At least one process step is required.',
        );
      }
      const unassigned = mappedProcesses.find((p) => {
        const isExternal = p.isVerification && !p.technicianId;
        if (isExternal) return false;
        return !p.technicianId;
      });
      if (unassigned) {
        throw new BadRequestException(
          `Cannot assign Work Order: All process steps must have an assigned person. Process "${unassigned.processName}" is not assigned.`,
        );
      }
    }

    const status =
      action === 'create'
        ? WorkOrderStatus.CREATED
        : this.calculateWorkOrderStatus(mappedProcesses);

    // 6. Strip specification if user is not ADMIN
    const finalSpecification = userRole === 'ADMIN' ? specification : undefined;

    // 7. Create work order with processes and initial note in a transaction
    const workOrder = await this.prisma.workOrder.create({
      data: {
        tenantId,
        branchId: finalBranchId,
        folioNumber,
        fileNumber: fileNumber || null,
        doctorId,
        patient: patient || null,
        boxNumber: boxNumber || null,
        prosthesisTypeId,
        specification: finalSpecification || null,
        color,
        notes: notes || null,
        deliveryDate: dto.deliveryDate
          ? parseCalendarDate(dto.deliveryDate)
          : null,
        totalQuote:
          totalQuote !== undefined && totalQuote !== null
            ? totalQuote
            : (prosthesisType.price ?? 0),
        initialPayment: initialPayment ?? null,
        paymentReferenceNumber: paymentReferenceNumber || null,
        paymentReferenceNumbers:
          dto.paymentReferenceNumbers ||
          (paymentReferenceNumber ? [paymentReferenceNumber] : []),
        status,
        createdById: userId,
        isExternal: isIntegrated,
        processes: {
          create: mappedProcesses,
        },
        notesList: notes
          ? {
              create: {
                authorId: userId,
                content: notes,
              },
            }
          : undefined,
      },
      include: this.fullInclude,
    });

    // 8. If createAndAssign, notify the first process's technician
    if (action === 'createAndAssign' && workOrder.processes.length > 0) {
      // Find the first process step (lowest sequence)
      const sortedProcesses = [...workOrder.processes].sort(
        (a: any, b: any) => a.sequence - b.sequence,
      );
      const firstProcess: any = sortedProcesses[0];

      if (firstProcess.technicianId) {
        const isInternalVerify = firstProcess.isVerification;
        await this.notificationsService.create({
          tenantId,
          userId: firstProcess.technicianId,
          title: isInternalVerify ? 'Verification Pending' : 'WO Assigned',
          message: isInternalVerify
            ? `WO "${workOrder.folioNumber}"${workOrder.boxNumber ? ` (Box: ${workOrder.boxNumber})` : ''} requires verification "${firstProcess.processName}".`
            : `Assigned to "${firstProcess.processName}" for WO ${folioNumber} (${patient})${boxNumber ? ` (Box: ${boxNumber})` : ''}.`,
          type: isInternalVerify ? 'VERIFICATION_PENDING' : 'WORK_ORDER',
          referenceId: workOrder.id,
        });

        // Audit Log for notification
        await this.auditLogsService.log({
          tenantId,
          userId,
          action: 'NOTIFICATION_TRIGGERED',
          entityName: 'NOTIFICATION',
          entityId: workOrder.id,
          details: {
            userId: firstProcess.technicianId,
            title: isInternalVerify
              ? 'Internal Verification Pending Alert'
              : 'New Work Order Assigned',
            message: isInternalVerify
              ? `Work Order "${workOrder.folioNumber}"${workOrder.boxNumber ? ` (Box: ${workOrder.boxNumber})` : ''} requires internal verification step "${firstProcess.processName}".`
              : `You have been assigned to "${firstProcess.processName}" for work order ${folioNumber} (Patient: ${patient})${boxNumber ? ` (Box: ${boxNumber})` : ''}.`,
          },
        });
      } else if (firstProcess.isVerification && !firstProcess.technicianId) {
        // Notify clinic doctor / admins via triggerExternalVerification helper
        await this.triggerExternalVerification(
          tenantId,
          workOrder.id,
          firstProcess.id,
          firstProcess.processName,
        );

        const updatedWO = await this.findOne(
          tenantId,
          workOrder.id,
          null,

          userRole,
        );
        return updatedWO;
      }
    }

    // Write Audit Log for WO creation
    await this.auditLogsService.log({
      tenantId,
      userId,
      action: action === 'createAndAssign' ? 'CREATE_AND_ASSIGN' : 'CREATE',
      entityName: 'WORK_ORDER',
      entityId: workOrder.id,
      details: {
        folioNumber,
        patient,
        prosthesisTypeId,
        status,
        processesCount: mappedProcesses.length,
      },
    });

    this.logger.log(
      `Work order created: ${folioNumber} (${workOrder.id}) for tenant ${tenantId}`,
    );

    this.websocketsGateway.sendToTenant(tenantId, 'work_order_created', {
      id: workOrder.id,
      folioNumber,
      patient,
      status: workOrder.status,
      branchId: finalBranchId,
    });

    this.websocketsGateway.sendToBranch(
      tenantId,
      finalBranchId,
      'work_order_created',
      {
        id: workOrder.id,
        folioNumber,
        patient,
        status: workOrder.status,
      },
    );

    if (isIntegrated && doctor && doctor.clinic) {
      this.notifyClinicWorkOrderCreated(
        workOrder,
        doctor,
        doctor.clinic,
        prosthesisType.name,
      ).catch((err) =>
        this.logger.error(
          `Failed to notify clinic about new WO: ${err.message}`,
        ),
      );
    }

    return this.mapWorkOrder(workOrder);
  }

  async findAll(
    tenantId?: string,
    branchIdFilter?: string,
    statusFilter?: string,
  ) {
    const validStatuses = Object.values(WorkOrderStatus) as string[];
    const normalizedStatus = statusFilter
      ? statusFilter.toUpperCase().trim()
      : undefined;
    const isStatusValid =
      normalizedStatus &&
      normalizedStatus !== 'ALL' &&
      validStatuses.includes(normalizedStatus);

    const isBranchValid =
      branchIdFilter && branchIdFilter.toUpperCase().trim() !== 'ALL';

    const where: any = {};
    if (tenantId) {
      where.tenantId = tenantId;
    }
    if (isBranchValid) {
      where.branchId = branchIdFilter;
    }
    if (isStatusValid) {
      where.status = normalizedStatus as WorkOrderStatus;
    }

    let list: any[] = [];
    try {
      list = await this.prisma.workOrder.findMany({
        where,
        include: this.fullInclude,
        orderBy: { createdAt: 'desc' },
      });
    } catch (fullIncludeError: any) {
      this.logger.warn(
        `findAll fullInclude error: ${fullIncludeError?.message}. Falling back to core include.`,
      );
      try {
        list = await this.prisma.workOrder.findMany({
          where,
          include: {
            doctor: {
              select: { id: true, name: true, clinicName: true, email: true },
            },
            prosthesisType: { select: { id: true, name: true } },
            branch: { select: { id: true, name: true, code: true } },
            createdBy: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                role: true,
              },
            },
            processes: {
              orderBy: { sequence: 'asc' },
              include: {
                technician: {
                  select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    email: true,
                    role: true,
                  },
                },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        });
      } catch (coreIncludeError: any) {
        this.logger.error(
          `findAll coreInclude error: ${coreIncludeError?.message}. Falling back to raw query.`,
          coreIncludeError?.stack,
        );
        try {
          list = await this.prisma.workOrder.findMany({
            where,
            orderBy: { createdAt: 'desc' },
          });
        } catch (rawError: any) {
          this.logger.error(
            `findAll rawError: ${rawError?.message}`,
            rawError?.stack,
          );
          list = [];
        }
      }
    }

    return this.mapWorkOrders(list);
  }

  async findOne(
    tenantId: string,
    id: string,
    branchIdContext?: string | null,
    userRole?: string,
  ) {
    let workOrder: any = null;
    try {
      workOrder = await this.prisma.workOrder.findFirst({
        where: {
          id,
          tenantId,
          ...(branchIdContext && { branchId: branchIdContext }),
        },
        include: this.fullInclude,
      });
    } catch (fullErr: any) {
      this.logger.warn(
        `findOne fullInclude error: ${fullErr?.message}. Falling back to core include.`,
      );
      try {
        workOrder = await this.prisma.workOrder.findFirst({
          where: {
            id,
            tenantId,
            ...(branchIdContext && { branchId: branchIdContext }),
          },
          include: {
            doctor: {
              select: { id: true, name: true, clinicName: true, email: true },
            },
            prosthesisType: { select: { id: true, name: true } },
            branch: { select: { id: true, name: true, code: true } },
            createdBy: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                role: true,
              },
            },
            processes: {
              orderBy: { sequence: 'asc' },
              include: {
                technician: {
                  select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    email: true,
                    role: true,
                  },
                },
              },
            },
          },
        });
      } catch (coreErr: any) {
        this.logger.error(`findOne coreInclude error: ${coreErr?.message}`);
        workOrder = await this.prisma.workOrder.findFirst({
          where: {
            id,
            tenantId,
            ...(branchIdContext && { branchId: branchIdContext }),
          },
        });
      }
    }

    if (!workOrder) {
      throw new NotFoundException(`Work order with ID "${id}" not found.`);
    }

    // Sanitize financial details for technicians and delivery staff
    if (userRole === 'TECHNICIAN' || userRole === 'DELIVERY') {
      const sanitized = { ...workOrder };
      sanitized.totalQuote = null;
      sanitized.initialPayment = null;
      return this.mapWorkOrder(sanitized);
    }

    return this.mapWorkOrder(workOrder);
  }

  async findOneByQrToken(
    tenantId: string,
    qrToken: string,
    branchIdContext?: string | null,
    userRole?: string,
  ) {
    const workOrder = await this.prisma.workOrder.findFirst({
      where: {
        qrToken,
        tenantId,
        ...(branchIdContext && { branchId: branchIdContext }),
      },
      include: this.fullInclude,
    });

    if (!workOrder) {
      throw new NotFoundException(`Work order with QR token not found.`);
    }

    // Sanitize financial details for technicians, delivery, or general QR scans
    if (userRole === 'TECHNICIAN' || userRole === 'DELIVERY') {
      const sanitized = { ...workOrder } as any;
      sanitized.totalQuote = null;
      sanitized.initialPayment = null;
      return this.mapWorkOrder(sanitized);
    }

    return this.mapWorkOrder(workOrder);
  }

  async update(
    tenantId: string,
    id: string,
    dto: UpdateWorkOrderDto,
    branchIdContext?: string | null,
    userId?: string,
  ) {
    // Verify existence
    const existing = await this.findOne(tenantId, id, branchIdContext);

    // Completed work orders cannot be modified (view-only), except for recording pure payments/settlements
    if (existing.status === WorkOrderStatus.COMPLETED) {
      const isPaymentOnlyUpdate =
        dto.doctorId === undefined &&
        dto.patient === undefined &&
        dto.boxNumber === undefined &&
        dto.fileNumber === undefined &&
        dto.prosthesisTypeId === undefined &&
        dto.specification === undefined &&
        dto.color === undefined &&
        dto.deliveryDate === undefined &&
        dto.processes === undefined &&
        dto.status === undefined;

      if (!isPaymentOnlyUpdate) {
        throw new BadRequestException(
          'Completed work orders are view-only and cannot be modified.',
        );
      }
    }

    const {
      doctorId,
      patient,
      boxNumber,
      prosthesisTypeId,
      specification,
      color,
      notes,
      totalQuote,
      initialPayment,
      processes,
      status,
    } = dto;

    // Sequential and status validation (Conditions 1, 2, 4)
    if (processes) {
      // 1. Ensure no already started process is deleted
      for (const ep of existing.processes) {
        if (ep.status !== ProcessStatus.NOT_STARTED) {
          const p = processes.find(
            (item) =>
              (item.id && item.id === ep.id) ||
              ((item.isVerification || false) === ep.isVerification &&
                (item.sequence === ep.sequence ||
                  item.processName.trim().toLowerCase() ===
                    ep.processName.trim().toLowerCase())),
          );
          if (!p) {
            throw new BadRequestException(
              `Cannot delete already started process step "${ep.processName}".`,
            );
          }
        }
      }

      // Condition 1: If WO status is CREATED, admin cannot change process status, but CAN change technician
      if (
        existing.status === WorkOrderStatus.CREATED &&
        status !== WorkOrderStatus.ASSIGNED
      ) {
        for (const p of processes) {
          if (p.status && p.status !== ProcessStatus.NOT_STARTED) {
            throw new BadRequestException(
              'Cannot change process status when work order is in Created status.',
            );
          }
        }
      } else {
        // Condition 2 & 4: Subsequent process status cannot be changed until previous process is COMPLETED or FAILED
        const sortedProcesses = [...processes].sort(
          (a, b) => a.sequence - b.sequence,
        );
        for (let i = 0; i < sortedProcesses.length; i++) {
          const p = sortedProcesses[i];
          const ep = existing.processes.find(
            (item: any) =>
              (p.id && item.id === p.id) ||
              ((item.isVerification || false) === (p.isVerification || false) &&
                (item.sequence === p.sequence ||
                  item.processName.trim().toLowerCase() ===
                    p.processName.trim().toLowerCase())),
          );
          const currentStatus = p.status || ProcessStatus.NOT_STARTED;
          const oldStatus = ep ? ep.status : ProcessStatus.NOT_STARTED;

          // Rule: If process is COMPLETED, status cannot be changed unless marked for rework
          if (
            oldStatus === ProcessStatus.COMPLETED &&
            currentStatus !== ProcessStatus.COMPLETED
          ) {
            const isRework = p.rework === true || ep?.reworkActive === true;
            if (!isRework) {
              throw new BadRequestException(
                `Completed process step "${p.processName}" cannot be modified unless marked for rework.`,
              );
            }
          }

          // If status has changed on step i > 0
          if (currentStatus !== oldStatus && i > 0) {
            const prevProcess = sortedProcesses[i - 1];
            const prevStatus = prevProcess.status || ProcessStatus.NOT_STARTED;
            if (
              prevStatus !== ProcessStatus.COMPLETED &&
              prevStatus !== ProcessStatus.FAILED
            ) {
              throw new BadRequestException(
                `Cannot change status of step "${p.processName}" because the previous process "${prevProcess.processName}" is not Completed or Failed.`,
              );
            }
          }
        }
      }
    }

    // Verify doctor if updated
    if (doctorId) {
      const doctor = await this.prisma.doctor.findFirst({
        where: { id: doctorId, tenantId },
      });
      if (!doctor) {
        throw new NotFoundException(`Doctor with ID "${doctorId}" not found.`);
      }
    }

    // Verify prosthesis type if updated
    if (prosthesisTypeId) {
      if (
        prosthesisTypeId !== existing.prosthesisTypeId &&
        existing.status !== WorkOrderStatus.CREATED
      ) {
        throw new BadRequestException(
          'Prosthesis type can only be changed when work order is in Created status.',
        );
      }
      const pt = await this.prisma.prosthesisType.findFirst({
        where: { id: prosthesisTypeId, tenantId },
      });
      if (!pt) {
        throw new NotFoundException(
          `Prosthesis type with ID "${prosthesisTypeId}" not found.`,
        );
      }
    }

    let minReworkSeq = Infinity;
    let mappedProcesses = undefined;

    if (processes) {
      // Validate technicianIds are actual User records (prevent FK violations from doctor IDs, etc.)
      for (const p of processes) {
        if (p.technicianId) {
          const userExists = await this.prisma.user.findFirst({
            where: { id: p.technicianId, tenantId },
          });
          if (!userExists) {
            this.logger.warn(
              `technicianId "${p.technicianId}" for process "${p.processName}" is not a valid User. Setting to null.`,
            );
            p.technicianId = undefined;
          }
        }
      }

      // Find reworked steps
      const reworkedItems = processes.filter((p) => p.rework === true);
      if (reworkedItems.length > 0) {
        minReworkSeq = Math.min(...reworkedItems.map((p) => p.sequence));
      }

      const matchedIds = new Set<string>();

      mappedProcesses = processes.map((p) => {
        const ep =
          existing.processes.find((item: any) => {
            if (matchedIds.has(item.id)) return false;
            if (p.id && item.id === p.id) return true;
            if (p.isVerification) {
              return (
                item.isVerification &&
                (item.sequence === p.sequence ||
                  item.processName.trim().toLowerCase() ===
                    p.processName.trim().toLowerCase())
              );
            }
            return (
              (item.processName.trim().toLowerCase() ===
                p.processName.trim().toLowerCase() ||
                item.sequence === p.sequence) &&
              !item.isVerification
            );
          }) ||
          existing.processes.find((item: any) => {
            if (matchedIds.has(item.id)) return false;
            if (p.isVerification) return item.isVerification;
            return (
              item.processName.trim().toLowerCase() ===
                p.processName.trim().toLowerCase() && !item.isVerification
            );
          });
        if (ep) {
          matchedIds.add(ep.id);
        }
        const isReworked =
          p.rework === true &&
          ep &&
          ep.status === ProcessStatus.COMPLETED &&
          !ep.reworkActive;

        let statusVal = (p as any).status || ProcessStatus.NOT_STARTED;
        let startedAt = ep ? ep.startedAt : null;
        let endedAt = ep ? ep.endedAt : null;
        let verificationStatus = ep ? ep.verificationStatus : null;
        let reworkCount = ep ? ep.reworkCount : 0;
        let reworkActive = ep ? ep.reworkActive : false;

        if (isReworked) {
          statusVal = ProcessStatus.NOT_STARTED;
          startedAt = null;
          endedAt = null;
          verificationStatus = null;
          reworkCount = reworkCount + 1;
          reworkActive = true;
        } else if (p.isVerification && p.sequence > minReworkSeq) {
          statusVal = ProcessStatus.NOT_STARTED;
          startedAt = null;
          endedAt = null;
          verificationStatus = null;
          reworkActive = false;
        } else if (p.rework === false && ep && ep.reworkActive === true) {
          reworkActive = false;
        }

        if (statusVal === ProcessStatus.IN_PROGRESS && !startedAt) {
          startedAt = new Date();
        } else if (
          (statusVal === ProcessStatus.COMPLETED ||
            statusVal === ProcessStatus.FAILED) &&
          !endedAt
        ) {
          endedAt = new Date();
          if (!startedAt) startedAt = new Date();
        } else if (statusVal === ProcessStatus.NOT_STARTED && !isReworked) {
          startedAt = null;
          endedAt = null;
        }

        return {
          id: ep?.id || null, // Preserve ID if it exists
          processName:
            p.isVerification || false
              ? p.processName ||
                (p.technicianId
                  ? 'Verification (Internal)'
                  : 'Verification (External)')
              : p.processName,
          technicianId: p.technicianId || null,
          sequence: p.sequence,
          isVerification: p.isVerification || false,
          status: statusVal,
          startedAt,
          endedAt,
          verificationStatus,
          reworkCount,
          reworkActive,
          isReworked,
        };
      });
    }

    let finalStatus: WorkOrderStatus;
    if (existing.status === WorkOrderStatus.CREATED) {
      if (status === WorkOrderStatus.ASSIGNED) {
        const checkList = mappedProcesses || existing.processes;
        if (!checkList || checkList.length === 0) {
          throw new BadRequestException(
            'Cannot assign Work Order: At least one process step is required.',
          );
        }
        const unassigned = checkList.find((p: any) => {
          const isExternal = p.isVerification && !p.technicianId;
          if (isExternal) return false;
          return !p.technicianId;
        });
        if (unassigned) {
          throw new BadRequestException(
            `Cannot assign Work Order: All process steps must have an assigned person. Process "${unassigned.processName}" is not assigned.`,
          );
        }
        finalStatus = mappedProcesses
          ? this.calculateWorkOrderStatus(mappedProcesses)
          : this.calculateWorkOrderStatus(existing.processes);
        if (finalStatus === WorkOrderStatus.CREATED) {
          finalStatus = WorkOrderStatus.ASSIGNED;
        }
      } else {
        finalStatus = WorkOrderStatus.CREATED;
      }
    } else {
      finalStatus = mappedProcesses
        ? this.calculateWorkOrderStatus(mappedProcesses)
        : this.calculateWorkOrderStatus(existing.processes);
    }

    if (
      finalStatus === WorkOrderStatus.FAILED ||
      finalStatus === WorkOrderStatus.CANCELLED
    ) {
      const targetStatus =
        finalStatus === WorkOrderStatus.FAILED
          ? ProcessStatus.FAILED
          : ProcessStatus.CANCELLED;
      if (mappedProcesses) {
        mappedProcesses = mappedProcesses.map((p) => ({
          ...p,
          status: targetStatus,
        }));
      } else {
        await this.prisma.workOrderProcess.updateMany({
          where: { workOrderId: id },
          data: { status: targetStatus },
        });
      }
    }

    // Transition from CREATED to ASSIGNED triggers assignment logic
    const isTransitioningToAssigned =
      existing.status === WorkOrderStatus.CREATED &&
      finalStatus !== WorkOrderStatus.CREATED;

    const actualFinalStatus = isTransitioningToAssigned
      ? WorkOrderStatus.ASSIGNED
      : finalStatus;

    const updated = await this.prisma.$transaction(async (tx) => {
      // 1. Delete processes that are not in incoming mappedProcesses list (only if NOT_STARTED)
      if (mappedProcesses) {
        const incomingIds = mappedProcesses.map((p) => p.id).filter(Boolean);
        const toDelete = existing.processes.filter(
          (ep: any) =>
            !incomingIds.includes(ep.id) &&
            ep.status === ProcessStatus.NOT_STARTED,
        );
        for (const ep of toDelete) {
          await tx.workOrderProcess.delete({
            where: { id: ep.id },
          });
        }

        // 2. Update existing and create new processes
        for (const p of mappedProcesses) {
          if (p.id) {
            await tx.workOrderProcess.update({
              where: { id: p.id },
              data: {
                processName: p.processName,
                technicianId: p.technicianId,
                sequence: p.sequence,
                isVerification: p.isVerification,
                status: p.status,
                startedAt: p.startedAt,
                endedAt: p.endedAt,
                verificationStatus: p.verificationStatus,
                reworkCount: p.reworkCount,
                reworkActive: p.reworkActive,
              },
            });

            if (p.isReworked) {
              const triggeringVerification = existing.processes
                .filter(
                  (ep: any) => ep.isVerification && ep.sequence > p.sequence,
                )
                .sort((a: any, b: any) => a.sequence - b.sequence)[0];
              const verificationStage = triggeringVerification
                ? triggeringVerification.processName
                : 'Verification';

              await tx.reworkLog.create({
                data: {
                  workOrderId: id,
                  processName: p.processName,
                  reworkCount: p.reworkCount,
                  initiatedById: userId || '',
                  verificationStage,
                  technicianId: p.technicianId,
                  status: 'Pending',
                },
              });
            }
          } else {
            await tx.workOrderProcess.create({
              data: {
                workOrderId: id,
                processName: p.processName,
                technicianId: p.technicianId,
                sequence: p.sequence,
                isVerification: p.isVerification,
                status: p.status,
                startedAt: p.startedAt,
                endedAt: p.endedAt,
                verificationStatus: p.verificationStatus,
                reworkCount: p.reworkCount,
                reworkActive: p.reworkActive,
              },
            });
          }
        }
      } else if (
        finalStatus === WorkOrderStatus.FAILED ||
        finalStatus === WorkOrderStatus.CANCELLED
      ) {
        const targetStatus =
          finalStatus === WorkOrderStatus.FAILED
            ? ProcessStatus.FAILED
            : ProcessStatus.CANCELLED;
        await tx.workOrderProcess.updateMany({
          where: { workOrderId: id },
          data: { status: targetStatus },
        });
      }

      // 3. Update work order details and status
      return tx.workOrder.update({
        where: { id },
        data: {
          ...(doctorId && { doctorId }),
          ...(patient !== undefined && { patient: patient || null }),
          ...(boxNumber !== undefined && { boxNumber: boxNumber || null }),
          ...(dto.fileNumber !== undefined && {
            fileNumber: dto.fileNumber || null,
          }),
          ...(prosthesisTypeId && { prosthesisTypeId }),
          ...(specification !== undefined && {
            specification: specification || null,
          }),
          ...(color !== undefined && { color }),
          ...(notes !== undefined && { notes: notes || null }),
          ...(dto.deliveryDate !== undefined && {
            deliveryDate: dto.deliveryDate
              ? parseCalendarDate(dto.deliveryDate)
              : null,
          }),
          ...(totalQuote !== undefined && { totalQuote }),
          ...(initialPayment !== undefined && { initialPayment }),
          ...(dto.paymentReferenceNumber !== undefined && {
            paymentReferenceNumber: dto.paymentReferenceNumber || null,
          }),
          ...(dto.paymentReferenceNumbers !== undefined && {
            paymentReferenceNumbers: dto.paymentReferenceNumbers,
          }),
          status: actualFinalStatus,
        },
        include: this.fullInclude,
      });
    });

    // Write Rework Audit Logs and Trigger Notifications
    if (minReworkSeq !== Infinity && mappedProcesses) {
      const sortedReworked = mappedProcesses
        .filter((p: any) => p.isReworked)
        .sort((a: any, b: any) => a.sequence - b.sequence);
      const firstReworked: any = sortedReworked[0];

      if (firstReworked && firstReworked.technicianId) {
        await this.notificationsService.create({
          tenantId,
          userId: firstReworked.technicianId,
          title: 'WO Rework Flagged',
          message: `WO "${updated.folioNumber}" flagged for rework at step "${firstReworked.processName}".`,
          type: 'WORK_ORDER',
          referenceId: updated.id,
        });

        await this.auditLogsService.log({
          tenantId,
          userId,
          action: 'NOTIFICATION_TRIGGERED',
          entityName: 'NOTIFICATION',
          entityId: updated.id,
          details: {
            userId: firstReworked.technicianId,
            title: 'Work Order Flagged for Rework',
          },
        });
      }

      for (const p of sortedReworked) {
        await this.auditLogsService.log({
          tenantId,
          userId,
          action: 'REWORK_TRIGGERED',
          entityName: 'PROCESS',
          entityId: p.id || updated.id,
          details: {
            workOrderId: updated.id,
            processName: p.processName,
            initiatedBy: userId,
            reworkCount: p.reworkCount,
            previousStatus: 'COMPLETED',
            updatedStatus: 'NOT_STARTED',
          },
        });
      }
    }

    // Write Audit Log for update
    await this.auditLogsService.log({
      tenantId,
      userId,
      action: 'UPDATE',
      entityName: 'WORK_ORDER',
      entityId: updated.id,
      details: {
        oldStatus: existing.status,
        newStatus: updated.status,
        updatedFields: Object.keys(dto),
      },
    });

    // Condition 3: When a process step is completed, notify the next step technician
    if (mappedProcesses && !isTransitioningToAssigned) {
      const sortedExisting = [...existing.processes].sort(
        (a: any, b: any) => a.sequence - b.sequence,
      );
      const sortedUpdated = [...(mappedProcesses as any[])].sort(
        (a: any, b: any) => a.sequence - b.sequence,
      );

      for (let i = 0; i < sortedUpdated.length; i++) {
        const curr = sortedUpdated[i];
        const old = sortedExisting.find(
          (ep: any) =>
            ep.id === curr.id ||
            (ep.processName === curr.processName &&
              ep.sequence === curr.sequence),
        );
        const wasCompleted = old && old.status === ProcessStatus.COMPLETED;

        if (curr.status === ProcessStatus.COMPLETED && !wasCompleted) {
          // Process at step i just completed! Notify next process technician if exists
          if (i + 1 < sortedUpdated.length) {
            const nextStep = sortedUpdated[i + 1];
            if (nextStep && nextStep.technicianId) {
              await this.notificationsService.create({
                tenantId,
                userId: nextStep.technicianId,
                title: 'WO Step Ready',
                message: `WO "${updated.folioNumber}"${updated.boxNumber ? ` (Box: ${updated.boxNumber})` : ''} is ready. Previous step "${curr.processName}" completed.`,
                type: 'WORK_ORDER',
                referenceId: updated.id,
              });

              await this.auditLogsService.log({
                tenantId,
                userId,
                action: 'NOTIFICATION_TRIGGERED',
                entityName: 'NOTIFICATION',
                entityId: updated.id,
                details: {
                  userId: nextStep.technicianId,
                  title: 'New Active Work Order Step',
                  stepName: nextStep.processName,
                  completedStep: curr.processName,
                },
              });
            } else if (
              nextStep &&
              nextStep.isVerification &&
              !nextStep.technicianId
            ) {
              await this.triggerExternalVerification(
                tenantId,
                updated.id,
                nextStep.id || '',
                nextStep.processName,
              );
            }
          }
        }

        // Reassignment Detection: Technician changed on a NOT_STARTED step
        const oldTechId = old?.technicianId || null;
        const newTechId = curr.technicianId || null;
        if (
          oldTechId !== newTechId &&
          newTechId &&
          curr.status === ProcessStatus.NOT_STARTED
        ) {
          const precedingSteps = sortedUpdated.filter(
            (p: any) => p.sequence < curr.sequence,
          );
          const isPrecedingCompleted =
            precedingSteps.length === 0 ||
            precedingSteps.every(
              (p: any) => p.status === ProcessStatus.COMPLETED,
            );

          if (isPrecedingCompleted) {
            // Notify new assignee immediately because previous step is already completed
            const isInternalVerify = curr.isVerification;
            await this.notificationsService.create({
              tenantId,
              userId: newTechId,
              title: isInternalVerify
                ? 'Verification Pending'
                : 'WO Step Ready',
              message: isInternalVerify
                ? `WO "${updated.folioNumber}"${updated.boxNumber ? ` (Box: ${updated.boxNumber})` : ''} requires verification "${curr.processName}".`
                : `WO "${updated.folioNumber}"${updated.boxNumber ? ` (Box: ${updated.boxNumber})` : ''} is ready. Step "${curr.processName}" assigned to you.`,
              type: isInternalVerify ? 'VERIFICATION_PENDING' : 'WORK_ORDER',
              referenceId: updated.id,
            });

            await this.auditLogsService.log({
              tenantId,
              userId,
              action: 'NOTIFICATION_TRIGGERED',
              entityName: 'NOTIFICATION',
              entityId: updated.id,
              details: {
                userId: newTechId,
                title: 'WO Step Ready (Reassigned)',
                stepName: curr.processName,
                previousTechnicianId: oldTechId,
              },
            });

            // Clean up unread notifications for the previous assignee for this WO
            if (oldTechId) {
              await this.prisma.notification.updateMany({
                where: {
                  tenantId,
                  userId: oldTechId,
                  referenceId: updated.id,
                  isRead: false,
                },
                data: {
                  isRead: true,
                },
              });
            }
          }

          // Audit log for reassignment
          await this.auditLogsService.log({
            tenantId,
            userId,
            action: 'PROCESS_REASSIGNED',
            entityName: 'PROCESS',
            entityId: curr.id || updated.id,
            details: {
              workOrderId: updated.id,
              processName: curr.processName,
              previousTechnicianId: oldTechId,
              newTechnicianId: newTechId,
              isReadyToStart: isPrecedingCompleted,
            },
          });
        }
      }
    }

    // If transitioned to ASSIGNED, notify the first process technician
    if (isTransitioningToAssigned) {
      const sorted = [...((updated as any).processes || [])].sort(
        (a: any, b: any) => a.sequence - b.sequence,
      );
      const firstProcess: any = sorted[0];

      if (firstProcess && firstProcess.technicianId) {
        const isInternalVerify = firstProcess.isVerification;
        await this.notificationsService.create({
          tenantId,
          userId: firstProcess.technicianId,
          title: isInternalVerify ? 'Verification Pending' : 'WO Assigned',
          message: isInternalVerify
            ? `WO "${updated.folioNumber}"${updated.boxNumber ? ` (Box: ${updated.boxNumber})` : ''} requires verification "${firstProcess.processName}".`
            : `Assigned to "${firstProcess.processName}" for WO ${updated.folioNumber} (${updated.patient})${updated.boxNumber ? ` (Box: ${updated.boxNumber})` : ''}.`,
          type: isInternalVerify ? 'VERIFICATION_PENDING' : 'WORK_ORDER',
          referenceId: updated.id,
        });

        await this.auditLogsService.log({
          tenantId,
          userId,
          action: 'NOTIFICATION_TRIGGERED',
          entityName: 'NOTIFICATION',
          entityId: updated.id,
          details: {
            userId: firstProcess.technicianId,
            title: isInternalVerify
              ? 'Internal Verification Pending Alert'
              : 'New Work Order Assigned',
          },
        });
      } else if (
        firstProcess &&
        firstProcess.isVerification &&
        !firstProcess.technicianId
      ) {
        // Notify clinic doctor / admins via triggerExternalVerification helper
        await this.triggerExternalVerification(
          tenantId,
          updated.id,
          firstProcess.id,
          firstProcess.processName,
        );
      }

      await this.auditLogsService.log({
        tenantId,
        userId,
        action: 'ASSIGN',
        entityName: 'WORK_ORDER',
        entityId: updated.id,
        details: {
          folioNumber: updated.folioNumber,
          assignedStepsCount: sorted.length,
        },
      });
    }

    this.logger.log(
      `Work order updated: ${updated.folioNumber} (${updated.id})`,
    );

    this.websocketsGateway.sendToTenant(tenantId, 'work_order_updated', {
      id: updated.id,
      folioNumber: updated.folioNumber,
      patient: updated.patient,
      status: updated.status,
      branchId: updated.branchId,
    });

    if (updated.branchId) {
      this.websocketsGateway.sendToBranch(
        tenantId,
        updated.branchId,
        'work_order_updated',
        {
          id: updated.id,
          folioNumber: updated.folioNumber,
          patient: updated.patient,
          status: updated.status,
        },
      );
    }

    return this.findOne(tenantId, id, branchIdContext);
  }

  async getNextFolioNumber(tenantId: string, branchId: string) {
    const folioNumber = await this.generateFolioNumber(tenantId, branchId);
    return { folioNumber };
  }

  async remove(tenantId: string, id: string, branchIdContext?: string | null) {
    await this.findOne(tenantId, id, branchIdContext);

    await this.prisma.workOrder.delete({
      where: { id },
    });

    this.logger.log(`Work order deleted: ${id} inside tenant ${tenantId}`);
    return { success: true };
  }

  async updateWorkOrderStatus(workOrderId: string) {
    const workOrder = await this.prisma.workOrder.findUnique({
      where: { id: workOrderId },
      include: {
        processes: {
          orderBy: { sequence: 'asc' },
        },
      },
    });

    if (!workOrder) return;

    const status = this.calculateWorkOrderStatus(workOrder.processes);

    const updated = await this.prisma.workOrder.update({
      where: { id: workOrderId },
      data: { status },
    });

    this.websocketsGateway.sendToTenant(
      updated.tenantId,
      'work_order_updated',
      {
        id: updated.id,
        folioNumber: updated.folioNumber,
        patient: updated.patient,
        status: updated.status,
        branchId: updated.branchId,
      },
    );

    if (updated.branchId) {
      this.websocketsGateway.sendToBranch(
        updated.tenantId,
        updated.branchId,
        'work_order_updated',
        {
          id: updated.id,
          folioNumber: updated.folioNumber,
          patient: updated.patient,
          status: updated.status,
        },
      );
    }
  }

  /**
   * Fetch all ready verification process tasks (Internal & External) ordered by most recent.
   */
  private async getReadyVerificationTasks(
    tenantId: string,
    branchIdContext: string | null,
  ) {
    const alerts = await this.prisma.workOrderProcess.findMany({
      where: {
        isVerification: true,
        status: {
          in: [
            ProcessStatus.NOT_STARTED,
            ProcessStatus.IN_PROGRESS,
            ProcessStatus.PAUSED,
          ],
        },
        workOrder: {
          tenantId,
          ...(branchIdContext && { branchId: branchIdContext }),
        },
      },
      include: {
        workOrder: {
          select: {
            id: true,
            folioNumber: true,
            boxNumber: true,
            patient: true,
            status: true,
            deliveryDate: true,
            repetitionCount: true,
            createdAt: true,
            updatedAt: true,
            doctor: {
              select: {
                id: true,
                name: true,
                clinicName: true,
                phone: true,
                user: { select: { phone: true } },
              },
            },
            prosthesisType: {
              select: { id: true, name: true },
            },
            branch: {
              select: { id: true, name: true, defaultAdminId: true },
            },
            processes: {
              orderBy: { sequence: 'asc' },
              select: { sequence: true, status: true },
            },
          },
        },
        technician: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
          },
        },
      },
      orderBy: [
        { workOrder: { updatedAt: 'desc' } },
        { createdAt: 'desc' },
        { sequence: 'asc' },
      ],
    });

    const readyAlerts = alerts.filter((a) => {
      if (!a.workOrder) return false;
      if (
        a.status === ProcessStatus.IN_PROGRESS ||
        a.status === ProcessStatus.PAUSED
      ) {
        return true;
      }
      const sortedProcs = (a.workOrder.processes || []) as any[];
      const preceding = sortedProcs.filter((p: any) => p.sequence < a.sequence);
      return preceding.every((p: any) => p.status === ProcessStatus.COMPLETED);
    });

    return readyAlerts.map((a) => ({
      id: a.id,
      workOrderId: a.workOrderId,
      folioNumber: a.workOrder?.folioNumber || '',
      boxNumber: a.workOrder?.boxNumber || null,
      patient: a.workOrder?.patient || '',
      doctorName: a.workOrder?.doctor?.name || '',
      doctorClinicName: a.workOrder?.doctor?.clinicName || null,
      doctorPhone:
        a.workOrder?.doctor?.phone || a.workOrder?.doctor?.user?.phone || null,
      prosthesisName: a.workOrder?.prosthesisType?.name || null,
      deliveryDate: a.workOrder?.deliveryDate || null,
      processName: a.processName,
      sequence: a.sequence,
      isVerification: true,
      type: a.technicianId ? ('INTERNAL' as const) : ('EXTERNAL' as const),
      status: a.status,
      startedAt: a.startedAt,
      createdAt: a.createdAt,
      updatedAt: a.workOrder?.updatedAt || a.createdAt,
      technicianId: a.technicianId || null,
      assignedTo:
        a.technicianId && a.technician
          ? `${a.technician.firstName || ''} ${a.technician.lastName || ''}`.trim()
          : a.workOrder?.doctor
            ? a.workOrder.doctor.name
            : 'Doctor',
      defaultAdminId: a.workOrder?.branch?.defaultAdminId || null,
      externalDoctorStatus: (a as any).externalDoctorStatus || null,
      externalDoctorNotes: (a as any).externalDoctorNotes || null,
      externalDoctorSubmittedAt: (a as any).externalDoctorSubmittedAt || null,
    }));
  }

  /**
   * Fetch all ready production process steps assigned to the current user ordered by most recent.
   */
  private async getReadyProductionTasks(
    tenantId: string,
    branchIdContext: string | null,
    userId?: string,
  ) {
    if (!userId) return [];

    const myProcesses = await this.prisma.workOrderProcess.findMany({
      where: {
        technicianId: userId,
        isVerification: false,
        status: {
          in: [
            ProcessStatus.NOT_STARTED,
            ProcessStatus.IN_PROGRESS,
            ProcessStatus.PAUSED,
          ],
        },
        workOrder: {
          tenantId,
          ...(branchIdContext && { branchId: branchIdContext }),
        },
      },
      include: {
        workOrder: {
          select: {
            id: true,
            folioNumber: true,
            boxNumber: true,
            patient: true,
            status: true,
            deliveryDate: true,
            repetitionCount: true,
            createdAt: true,
            updatedAt: true,
            doctor: {
              select: {
                id: true,
                name: true,
                clinicName: true,
                phone: true,
                user: { select: { phone: true } },
              },
            },
            prosthesisType: {
              select: { id: true, name: true },
            },
            processes: {
              orderBy: { sequence: 'asc' },
              select: {
                id: true,
                sequence: true,
                status: true,
                processName: true,
              },
            },
          },
        },
      },
      orderBy: [
        { workOrder: { updatedAt: 'desc' } },
        { createdAt: 'desc' },
        { sequence: 'asc' },
      ],
    });

    return myProcesses
      .filter((proc) => {
        if (!proc.workOrder) return false;
        if (
          proc.status === ProcessStatus.IN_PROGRESS ||
          proc.status === ProcessStatus.PAUSED
        ) {
          return true;
        }
        const procs = (proc.workOrder.processes || []) as any[];
        const preceding = procs.filter((p: any) => p.sequence < proc.sequence);
        return preceding.every(
          (p: any) => p.status === ProcessStatus.COMPLETED,
        );
      })
      .map((proc) => ({
        id: proc.id,
        workOrderId: proc.workOrderId,
        folioNumber: proc.workOrder.folioNumber,
        boxNumber: proc.workOrder.boxNumber,
        patient: proc.workOrder.patient,
        doctorName: proc.workOrder.doctor?.name || '',
        doctorClinicName: proc.workOrder.doctor?.clinicName || null,
        doctorPhone:
          proc.workOrder.doctor?.phone ||
          proc.workOrder.doctor?.user?.phone ||
          null,
        prosthesisName: proc.workOrder.prosthesisType?.name || null,
        deliveryDate: proc.workOrder.deliveryDate || null,
        processName: proc.processName,
        sequence: proc.sequence,
        status: proc.status,
        startedAt: proc.startedAt,
        lastPausedAt: proc.lastPausedAt,
        totalPauseDuration: proc.totalPauseDuration,
        pauseCount: proc.pauseCount,
        isVerification: false,
        isRework: proc.reworkActive,
        isRepetition: (proc.workOrder.repetitionCount || 0) > 0,
        createdAt: proc.createdAt,
        updatedAt: proc.workOrder.updatedAt,
      }));
  }

  /**
   * Fetch all active in-progress work orders in the branch ordered by most recent update.
   */
  private async getInProgressWorkOrderTasks(
    tenantId: string,
    branchIdContext: string | null,
  ) {
    return this.prisma.workOrder.findMany({
      where: {
        tenantId,
        status: WorkOrderStatus.IN_PROGRESS,
        ...(branchIdContext && { branchId: branchIdContext }),
      },
      include: {
        doctor: {
          select: {
            id: true,
            name: true,
            clinicName: true,
            phone: true,
            user: { select: { phone: true } },
          },
        },
        prosthesisType: { select: { id: true, name: true } },
        processes: {
          orderBy: { sequence: 'asc' },
          include: {
            technician: {
              select: { id: true, firstName: true, lastName: true, role: true },
            },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  /**
   * Fetch all categorized tasks for the dedicated Lab Admin Tasks page.
   */
  async getAllTasks(
    tenantId: string,
    branchIdContext: string | null,
    userId?: string,
  ) {
    const [productionTasks, inProgressTasks, verificationTasks] =
      await Promise.all([
        this.getReadyProductionTasks(tenantId, branchIdContext, userId),
        this.getInProgressWorkOrderTasks(tenantId, branchIdContext),
        this.getReadyVerificationTasks(tenantId, branchIdContext),
      ]);

    return {
      productionTasks,
      inProgressTasks,
      verificationTasks,
    };
  }

  /**
   * Fetch branch-scoped operational dashboard statistics for admins.
   */
  async getDashboardStats(
    tenantId: string,
    branchIdContext: string | null,
    userId?: string,
  ) {
    try {
      // Use tenant timezone for "today" calculation
      const tenantSettings = await this.prisma.tenantSettings.findUnique({
        where: { tenantId },
        select: { timezone: true },
      });
      const tz = tenantSettings?.timezone || 'America/Mexico_City';
      const startOfToday = startOfDayInTz(tz);

      // 1. Fetch Verification & Production Tasks (capped at top 3 most recent for dashboard)
      const [allVerificationAlerts, allProductionSteps] = await Promise.all([
        this.getReadyVerificationTasks(tenantId, branchIdContext),
        this.getReadyProductionTasks(tenantId, branchIdContext, userId),
      ]);

      const verificationAlerts = allVerificationAlerts.slice(0, 3);
      const assignedProductionSteps = allProductionSteps.slice(0, 3);
      const verificationSummary = {
        total: allVerificationAlerts.length,
        internal: allVerificationAlerts.filter((a) => a.type === 'INTERNAL')
          .length,
        external: allVerificationAlerts.filter((a) => a.type === 'EXTERNAL')
          .length,
      };
      const productionTasksCount = allProductionSteps.length;

      // 2. Fetch WO Status counts
      const woCounts = await this.prisma.workOrder.groupBy({
        by: ['status'],
        where: {
          tenantId,
          ...(branchIdContext && { branchId: branchIdContext }),
        },
        _count: {
          id: true,
        },
      });

      const woStatusSummary = {
        CREATED: 0,
        ASSIGNED: 0,
        IN_PROGRESS: 0,
        INTERNAL_VERIFICATION: 0,
        EXTERNAL_VERIFICATION: 0,
        COMPLETED: 0,
        FAILED: 0,
        CANCELLED: 0,
      };

      woCounts.forEach((c) => {
        woStatusSummary[c.status] = c._count.id;
      });

      // 3. Fetch Pending Processes (Ready steps not started)
      const allPendingProcesses = await this.prisma.workOrderProcess.findMany({
        where: {
          status: ProcessStatus.NOT_STARTED,
          isVerification: false,
          workOrder: {
            tenantId,
            status: {
              in: [WorkOrderStatus.ASSIGNED, WorkOrderStatus.IN_PROGRESS],
            },
            ...(branchIdContext && { branchId: branchIdContext }),
          },
        },
        include: {
          workOrder: {
            select: {
              folioNumber: true,
              patient: true,
              processes: {
                orderBy: { sequence: 'asc' },
                select: { sequence: true, status: true },
              },
            },
          },
          technician: {
            select: { firstName: true, lastName: true },
          },
        },
      });

      const readyPending = allPendingProcesses.filter((p) => {
        if (!p.workOrder) return false;
        if (p.sequence === 0) return true;
        const sortedProcs = (p.workOrder.processes || []) as any[];
        const prev = sortedProcs.find(
          (sp: any) => sp.sequence === p.sequence - 1,
        );
        return prev && prev.status === ProcessStatus.COMPLETED;
      });

      const pendingProcesses = readyPending.map((p) => ({
        id: p.id,
        workOrderId: p.workOrderId,
        folioNumber: p.workOrder?.folioNumber || '',
        patient: p.workOrder?.patient || '',
        processName: p.processName,
        technicianName: p.technician
          ? `${p.technician.firstName || ''} ${p.technician.lastName || ''}`.trim()
          : 'Unassigned',
      }));

      // 4. In Progress WO count
      const inProgressWorkOrders = await this.prisma.workOrder.count({
        where: {
          tenantId,
          status: {
            in: [
              WorkOrderStatus.IN_PROGRESS,
              WorkOrderStatus.INTERNAL_VERIFICATION,
              WorkOrderStatus.EXTERNAL_VERIFICATION,
            ],
          },
          ...(branchIdContext && { branchId: branchIdContext }),
        },
      });

      // 5. Completed WO count today
      const completedWorkOrders = await this.prisma.workOrder.count({
        where: {
          tenantId,
          status: WorkOrderStatus.COMPLETED,
          updatedAt: { gte: startOfToday },
          ...(branchIdContext && { branchId: branchIdContext }),
        },
      });

      // 6. Technician Activity Overview
      const techniciansInBranch = await this.prisma.user.findMany({
        where: {
          tenantId,
          role: UserRole.TECHNICIAN,
          status: UserStatus.ACTIVE,
          ...(branchIdContext && { branchId: branchIdContext }),
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          assignedWoProcesses: {
            where: {
              workOrder: { tenantId },
            },
            include: {
              workOrder: {
                select: {
                  id: true,
                  folioNumber: true,
                  patient: true,
                  repetitionCount: true,
                  repetitionLogs: {
                    select: {
                      id: true,
                      repetitionCount: true,
                      initiatedAt: true,
                      verificationStage: true,
                      initiatedBy: {
                        select: {
                          firstName: true,
                          lastName: true,
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          technicianReworks: {
            select: {
              id: true,
              processName: true,
              reworkCount: true,
              status: true,
              initiatedAt: true,
              verificationStage: true,
              workOrder: {
                select: {
                  id: true,
                  folioNumber: true,
                  patient: true,
                },
              },
            },
          },
        },
      });

      const technicianActivityOverview = techniciansInBranch.map((tech) => {
        const activeStep = tech.assignedWoProcesses.find(
          (p) =>
            p.status === ProcessStatus.IN_PROGRESS ||
            p.status === ProcessStatus.PAUSED,
        );
        const completedToday = tech.assignedWoProcesses.filter(
          (p) =>
            p.status === ProcessStatus.COMPLETED &&
            p.endedAt &&
            p.endedAt >= startOfToday,
        ).length;

        // Calculate Rework metrics
        const reworkCount = tech.technicianReworks.length;
        const reworkDetails = tech.technicianReworks
          .filter((r) => r.workOrder)
          .map((r) => ({
            id: r.id,
            workOrderId: r.workOrder?.id || '',
            folioNumber: r.workOrder?.folioNumber || '',
            patient: r.workOrder?.patient || '',
            processName: r.processName,
            reworkCount: r.reworkCount,
            status: r.status,
            initiatedAt: r.initiatedAt,
            verificationStage: r.verificationStage,
          }));

        // Calculate Repetition metrics
        const uniqueRepetitionWOsMap = new Map<string, any>();
        (tech.assignedWoProcesses || []).forEach((p) => {
          const wo = p.workOrder;
          if (wo && wo.repetitionCount > 0) {
            if (!uniqueRepetitionWOsMap.has(wo.id)) {
              uniqueRepetitionWOsMap.set(wo.id, {
                id: wo.id,
                folioNumber: wo.folioNumber || '',
                patient: wo.patient || '',
                repetitionCount: wo.repetitionCount,
                repetitionLogs: (wo.repetitionLogs || []).map((log) => ({
                  id: log.id,
                  repetitionCount: log.repetitionCount,
                  initiatedAt: log.initiatedAt,
                  verificationStage: log.verificationStage,
                  initiatedBy: log.initiatedBy
                    ? `${log.initiatedBy.firstName || ''} ${log.initiatedBy.lastName || ''}`.trim()
                    : 'System',
                })),
              });
            }
          }
        });
        const repetitionDetails = Array.from(uniqueRepetitionWOsMap.values());
        const repetitionCount = repetitionDetails.length;

        return {
          id: tech.id,
          name: `${tech.firstName} ${tech.lastName}`,
          activeStep:
            activeStep && activeStep.workOrder
              ? `${activeStep.processName} (${activeStep.workOrder.folioNumber})`
              : 'Idle',
          completedToday,
          reworkCount,
          reworkDetails,
          repetitionCount,
          repetitionDetails,
        };
      });

      // Fetch repetition logs for dashboard
      const repetitionLogs = await this.prisma.repetitionLog.findMany({
        where: {
          workOrder: {
            tenantId,
            ...(branchIdContext && { branchId: branchIdContext }),
          },
        },
        include: {
          workOrder: {
            select: {
              id: true,
              folioNumber: true,
              patient: true,
            },
          },
          initiatedBy: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
            },
          },
        },
        orderBy: { initiatedAt: 'desc' },
      });

      return {
        verificationAlerts,
        verificationSummary,
        assignedProductionSteps,
        productionTasksCount,
        woStatusSummary,
        pendingProcesses,
        inProgressWorkOrders,
        completedWorkOrders,
        technicianActivityOverview,
        repetitionLogs,
      };
    } catch (error: any) {
      this.logger.error(
        `Error in getDashboardStats for tenant ${tenantId}: ${error?.message || error}`,
        error?.stack,
      );
      return {
        verificationAlerts: [],
        verificationSummary: { total: 0, internal: 0, external: 0 },
        assignedProductionSteps: [],
        productionTasksCount: 0,
        woStatusSummary: {
          CREATED: 0,
          ASSIGNED: 0,
          IN_PROGRESS: 0,
          INTERNAL_VERIFICATION: 0,
          EXTERNAL_VERIFICATION: 0,
          COMPLETED: 0,
          FAILED: 0,
          CANCELLED: 0,
        },
        pendingProcesses: [],
        inProgressWorkOrders: 0,
        completedWorkOrders: 0,
        technicianActivityOverview: [],
        repetitionLogs: [],
      };
    }
  }

  /**
   * Start a verification process.
   */
  async startVerification(
    tenantId: string,
    workOrderId: string,
    processId: string,
    userId: string,
  ) {
    const process = await this.prisma.workOrderProcess.findFirst({
      where: { id: processId, workOrderId },
      include: { workOrder: true },
    });

    if (!process || process.workOrder.tenantId !== tenantId) {
      throw new NotFoundException('Verification step not found.');
    }

    if (!process.isVerification) {
      throw new BadRequestException(
        'This process step is not a verification step.',
      );
    }

    if (process.status !== ProcessStatus.NOT_STARTED) {
      throw new BadRequestException(
        `Verification has already been started or completed.`,
      );
    }

    if (process.isVerification && !process.technicianId) {
      if (!process.workOrder.branchId) {
        throw new BadRequestException(
          'Work order is not assigned to a branch.',
        );
      }
      const executingAdmin = await this.prisma.user.findFirst({
        where: {
          id: userId,
          tenantId,
          role: { in: [UserRole.ADMIN, UserRole.OWNER, UserRole.SUPER_ADMIN] },
          status: UserStatus.ACTIVE,
        },
      });
      if (!executingAdmin) {
        throw new BadRequestException(
          'Only a branch Administrator or Owner can start this External Verification process.',
        );
      }
      if (
        executingAdmin.role === UserRole.ADMIN &&
        executingAdmin.branchId &&
        executingAdmin.branchId !== process.workOrder.branchId
      ) {
        throw new BadRequestException(
          'You are not an administrator of the branch assigned to this work order.',
        );
      }
    }

    // Verify sequence: previous steps completed
    const precedingProcesses = await this.prisma.workOrderProcess.findMany({
      where: {
        workOrderId,
        sequence: { lt: process.sequence },
      },
    });

    if (precedingProcesses.some((p) => p.status !== ProcessStatus.COMPLETED)) {
      throw new BadRequestException(
        'Cannot start verification: previous process steps are not completed.',
      );
    }

    const now = new Date();
    const updated = await this.prisma.workOrderProcess.update({
      where: { id: processId },
      data: {
        status: ProcessStatus.IN_PROGRESS,
        startedAt: now,
        activityLogs: {
          create: {
            action: ProcessActivityAction.START,
            timestamp: now,
            notes: 'Verification started by administrator',
          },
        },
      },
    });

    await this.updateWorkOrderStatus(workOrderId);

    // Audit log
    await this.auditLogsService.log({
      tenantId,
      userId,
      action: 'VERIFICATION_START',
      entityName: 'PROCESS',
      entityId: processId,
      details: {
        workOrderId,
        processName: process.processName,
        type: process.technicianId ? 'INTERNAL' : 'EXTERNAL',
      },
    });

    return updated;
  }

  /**
   * End a verification process with outcome (SUCCESS / REWORK).
   */
  async endVerification(
    tenantId: string,
    workOrderId: string,
    processId: string,
    outcome: 'SUCCESS' | 'REWORK' | 'REPETITION',
    userId: string,
    reworkProcessNames?: string[],
  ) {
    const process = await this.prisma.workOrderProcess.findFirst({
      where: { id: processId, workOrderId },
      include: { workOrder: true },
    });

    if (!process || process.workOrder.tenantId !== tenantId) {
      throw new NotFoundException('Verification step not found.');
    }

    if (!process.isVerification) {
      throw new BadRequestException(
        'This process step is not a verification step.',
      );
    }

    let executingAdmin: any = null;
    if (process.isVerification && !process.technicianId) {
      if (!process.workOrder.branchId) {
        throw new BadRequestException(
          'Work order is not assigned to a branch.',
        );
      }
      executingAdmin = await this.prisma.user.findFirst({
        where: {
          id: userId,
          tenantId,
          role: { in: [UserRole.ADMIN, UserRole.OWNER, UserRole.SUPER_ADMIN] },
          status: UserStatus.ACTIVE,
        },
      });
      if (!executingAdmin) {
        throw new BadRequestException(
          'Only a branch Administrator or Owner can complete this External Verification process.',
        );
      }
      if (
        executingAdmin.role === UserRole.ADMIN &&
        executingAdmin.branchId &&
        executingAdmin.branchId !== process.workOrder.branchId
      ) {
        throw new BadRequestException(
          'You are not an administrator of the branch assigned to this work order.',
        );
      }
    } else {
      executingAdmin = await this.prisma.user.findUnique({
        where: { id: userId },
      });
    }

    if (
      process.status !== ProcessStatus.IN_PROGRESS &&
      process.status !== ProcessStatus.PAUSED
    ) {
      throw new BadRequestException('Verification is not active.');
    }

    const now = new Date();
    const startedAt = process.startedAt || now;
    const totalActive = Math.max(
      0,
      Math.round((now.getTime() - startedAt.getTime()) / 1000),
    );
    const newTotalActive = (process.totalActiveDuration || 0) + totalActive;

    const adminName = executingAdmin
      ? `${executingAdmin.firstName} ${executingAdmin.lastName}`.trim()
      : 'Admin';
    const durationNote =
      totalActive < 60
        ? `${totalActive}s`
        : totalActive % 60 !== 0
          ? `${Math.floor(totalActive / 60)}m ${totalActive % 60}s`
          : `${Math.round(totalActive / 60)} minutes`;
    const activityNote = !process.technicianId
      ? `External verification resolved by Admin (${adminName}) with outcome ${outcome}.${(process as any).externalDoctorStatus ? ` Doctor status: ${(process as any).externalDoctorStatus}${(process as any).externalDoctorNotes ? ` (Notes: ${(process as any).externalDoctorNotes})` : ''}` : ''}`
      : outcome === 'REWORK'
        ? `Verification flagged for rework by ${adminName}. Reworking steps: ${reworkProcessNames?.join(', ') || 'Preceding step'}.`
        : `Verification ended by ${adminName} with outcome ${outcome}. Duration: ${durationNote}.`;

    const updated = await this.prisma.workOrderProcess.update({
      where: { id: processId },
      data: {
        status:
          outcome === 'REWORK'
            ? ProcessStatus.NOT_STARTED
            : ProcessStatus.COMPLETED,
        startedAt: outcome === 'REWORK' ? null : startedAt,
        endedAt: outcome === 'REWORK' ? null : now,
        totalActiveDuration: newTotalActive,
        verificationStatus: outcome,
        verificationResolvedById: userId,
        activityLogs: {
          create: {
            action: ProcessActivityAction.END,
            timestamp: now,
            notes: activityNote,
          },
        },
      } as any,
    });

    // Write Audit Log
    await this.auditLogsService.log({
      tenantId,
      userId,
      userEmail: executingAdmin?.email || undefined,
      action: !process.technicianId
        ? 'VERIFICATION_ADMIN_RESOLVED'
        : 'VERIFICATION_END',
      entityName: 'PROCESS',
      entityId: processId,
      details: {
        workOrderId,
        processName: process.processName,
        outcome,
        durationSeconds: totalActive,
        totalActiveDuration: newTotalActive,
        adminUserId: userId,
        adminUserEmail: executingAdmin?.email,
        adminRole: executingAdmin?.role,
        doctorStatus: (process as any).externalDoctorStatus || null,
        doctorNotes: (process as any).externalDoctorNotes || null,
        reworkProcessNames: reworkProcessNames || [],
      },
    });

    if (outcome === 'REWORK') {
      let targetNames = reworkProcessNames;
      if (!targetNames || targetNames.length === 0) {
        const prevStep = await this.prisma.workOrderProcess.findFirst({
          where: {
            workOrderId,
            sequence: { lt: process.sequence },
            isVerification: false,
          },
          orderBy: { sequence: 'desc' },
        });
        if (prevStep) {
          targetNames = [prevStep.processName];
        }
      }

      if (targetNames && targetNames.length > 0) {
        const allProcs = await this.prisma.workOrderProcess.findMany({
          where: { workOrderId },
        });

        const processesToRework = allProcs.filter(
          (p) => targetNames.includes(p.processName) && !p.isVerification,
        );

        if (processesToRework.length > 0) {
          // Find the minimum sequence of reworked processes
          const minReworkSeq = Math.min(
            ...processesToRework.map((p) => p.sequence),
          );

          // Reset intermediate verification steps that come after any reworked process
          // but before the triggering verification step
          const intermediateVerifications = allProcs.filter(
            (p) =>
              p.isVerification &&
              p.id !== processId &&
              p.sequence > minReworkSeq &&
              p.sequence < process.sequence &&
              p.status !== ProcessStatus.NOT_STARTED,
          );

          for (const v of intermediateVerifications) {
            await this.prisma.workOrderProcess.update({
              where: { id: v.id },
              data: {
                status: ProcessStatus.NOT_STARTED,
                startedAt: null,
                endedAt: null,
                verificationStatus: null,
                lastPausedAt: null,
                pauseCount: 0,
                totalPauseDuration: 0,
                reworkActive: false,
              },
            });

            await this.auditLogsService.log({
              tenantId,
              userId,
              action: 'VERIFICATION_REWORK_RESET',
              entityName: 'PROCESS',
              entityId: v.id,
              details: {
                processName: v.processName,
                reason:
                  'Dependent verification reset due to rework of preceding process',
                reworkedProcesses: targetNames,
                triggerVerificationStage: process.processName,
              },
            });
          }
        }

        for (const p of processesToRework) {
          await this.prisma.workOrderProcess.update({
            where: { id: p.id },
            data: {
              status: ProcessStatus.NOT_STARTED,
              startedAt: null,
              endedAt: null,
              verificationStatus: null,
              lastPausedAt: null,
              pauseCount: 0,
              totalPauseDuration: 0,
              reworkCount: p.reworkCount + 1,
              reworkActive: true,
            },
          });

          await this.prisma.reworkLog.create({
            data: {
              workOrderId,
              processName: p.processName,
              reworkCount: p.reworkCount + 1,
              initiatedById: userId,
              verificationStage: process.processName,
              technicianId: p.technicianId || null,
              status: 'Pending',
            },
          });

          await this.auditLogsService.log({
            tenantId,
            userId,
            action: 'PROCESS_REWORK_RESET',
            entityName: 'PROCESS',
            entityId: p.id,
            details: {
              processName: p.processName,
              reworkCount: p.reworkCount + 1,
              verificationStage: process.processName,
            },
          });
        }

        const sortedReworked = [...processesToRework].sort(
          (a: any, b: any) => a.sequence - b.sequence,
        );
        const firstReworked: any = sortedReworked[0];
        if (firstReworked && firstReworked.technicianId) {
          await this.notificationsService.create({
            tenantId,
            userId: firstReworked.technicianId,
            title: 'WO Rework Flagged',
            message: `WO "${process.workOrder.folioNumber}" flagged for rework at step "${firstReworked.processName}".`,
            type: 'WORK_ORDER',
            referenceId: workOrderId,
          });

          await this.auditLogsService.log({
            tenantId,
            userId,
            action: 'NOTIFICATION_TRIGGERED',
            entityName: 'NOTIFICATION',
            entityId: workOrderId,
            details: {
              userId: firstReworked.technicianId,
              title: 'Work Order Flagged for Rework',
            },
          });
        }

        await this.auditLogsService.log({
          tenantId,
          userId,
          action: 'REWORK_TRIGGERED',
          entityName: 'WORK_ORDER',
          entityId: workOrderId,
          details: {
            initiatedBy: userId,
            verificationStage: process.processName,
            affectedProcesses: processesToRework.map((p) => p.processName),
          },
        });

        await this.auditLogsService.log({
          tenantId,
          userId,
          action: 'VERIFICATION_REWORK_TRIGGERED',
          entityName: 'PROCESS',
          entityId: process.id,
          details: {
            workOrderId,
            verificationStage: process.processName,
            affectedProcesses: processesToRework.map((p) => p.processName),
          },
        });
      }
    }

    if (outcome === 'REPETITION') {
      const allProcs = await this.prisma.workOrderProcess.findMany({
        where: { workOrderId },
        orderBy: { sequence: 'asc' },
      });

      // Track completed steps (excluding the triggering verification itself) before resetting
      const completedProcs = allProcs.filter(
        (p) => p.status === ProcessStatus.COMPLETED && p.id !== processId,
      );
      const completedStepsStr = completedProcs
        .map((p) => p.processName)
        .join(', ');

      // 1. Reset all processes to NOT_STARTED, clear dates and tracking flags
      for (const p of allProcs) {
        await this.prisma.workOrderProcess.update({
          where: { id: p.id },
          data: {
            status: ProcessStatus.NOT_STARTED,
            startedAt: null,
            endedAt: null,
            verificationStatus: null,
            lastPausedAt: null,
            pauseCount: 0,
            totalPauseDuration: 0,
            reworkActive: false,
          },
        });

        // Log repetition reset for each completed process step (excluding the triggering verification itself)
        if (p.id !== processId && p.status === ProcessStatus.COMPLETED) {
          await this.auditLogsService.log({
            tenantId,
            userId,
            action: 'PROCESS_REPETITION_RESET',
            entityName: 'PROCESS',
            entityId: p.id,
            details: {
              processName: p.processName,
              previousStatus: 'COMPLETED',
              updatedStatus: 'REPETITION',
              status: 'REPETITION',
            },
          });
        }
      }

      // 2. Increment repetitionCount on the WorkOrder
      const updatedWO = await this.prisma.workOrder.update({
        where: { id: workOrderId },
        data: {
          repetitionCount: { increment: 1 },
        },
      });

      // Write repetition log to database
      await this.prisma.repetitionLog.create({
        data: {
          workOrderId,
          repetitionCount: updatedWO.repetitionCount,
          initiatedById: userId,
          verificationStage: process.processName,
          completedSteps: completedStepsStr || 'None',
        },
      });

      // 3. Notify first process's technician
      const firstProcess = allProcs[0];
      if (firstProcess && firstProcess.technicianId) {
        await this.notificationsService.create({
          tenantId,
          userId: firstProcess.technicianId,
          title: 'WO Repetition Triggered',
          message: `WO "${process.workOrder.folioNumber}" restarted from step "${process.processName}". Restart step "${firstProcess.processName}".`,
          type: 'WORK_ORDER',
          referenceId: workOrderId,
        });

        await this.auditLogsService.log({
          tenantId,
          userId,
          action: 'NOTIFICATION_TRIGGERED',
          entityName: 'NOTIFICATION',
          entityId: workOrderId,
          details: {
            userId: firstProcess.technicianId,
            title: 'Work Order Repetition Triggered',
          },
        });
      }

      // 4. Log overall repetition event
      await this.auditLogsService.log({
        tenantId,
        userId,
        action: 'REPETITION_TRIGGERED',
        entityName: 'WORK_ORDER',
        entityId: workOrderId,
        details: {
          initiatedBy: userId,
          verificationStage: process.processName,
          repetitionCount: updatedWO.repetitionCount,
          affectedCompletedProcesses: completedProcs.map((p) => p.processName),
        },
      });

      await this.auditLogsService.log({
        tenantId,
        userId,
        action: 'VERIFICATION_REPETITION_TRIGGERED',
        entityName: 'PROCESS',
        entityId: process.id,
        details: {
          workOrderId,
          verificationStage: process.processName,
          repetitionCount: updatedWO.repetitionCount,
          affectedCompletedProcesses: completedProcs.map((p) => p.processName),
        },
      });
    }

    if (outcome === 'SUCCESS') {
      // Find preceding processes with active rework flags
      const activeReworks = await this.prisma.workOrderProcess.findMany({
        where: {
          workOrderId,
          reworkActive: true,
        },
      });

      if (activeReworks.length > 0) {
        await this.prisma.workOrderProcess.updateMany({
          where: {
            id: { in: activeReworks.map((p) => p.id) },
          },
          data: {
            reworkActive: false,
          },
        });

        await this.prisma.reworkLog.updateMany({
          where: {
            workOrderId,
            processName: { in: activeReworks.map((p) => p.processName) },
            approvedAt: null,
          },
          data: {
            status: 'Approved',
            approvedAt: now,
          },
        });

        await this.auditLogsService.log({
          tenantId,
          userId,
          action: 'REWORK_COMPLETED',
          entityName: 'WORK_ORDER',
          entityId: workOrderId,
          details: {
            clearedProcesses: activeReworks.map((p) => p.processName),
            completedAtVerificationStep: process.processName,
          },
        });
      }

      // Find and activate next step
      const nextProcess = await this.prisma.workOrderProcess.findFirst({
        where: {
          workOrderId,
          sequence: { gt: process.sequence },
        },
        orderBy: { sequence: 'asc' },
      });

      if (nextProcess) {
        if (nextProcess.isVerification) {
          if (!nextProcess.technicianId) {
            // Trigger clinic notification or email / admin notifications via helper
            await this.triggerExternalVerification(
              tenantId,
              workOrderId,
              nextProcess.id,
              nextProcess.processName,
            );
          } else {
            // Internal Verification step assigned to an admin/technician
            await this.notificationsService.create({
              tenantId,
              userId: nextProcess.technicianId,
              title: 'Verification Pending',
              message: `WO "${process.workOrder.folioNumber}"${process.workOrder.boxNumber ? ` (Box: ${process.workOrder.boxNumber})` : ''} requires verification "${nextProcess.processName}".`,
              type: 'VERIFICATION_PENDING',
              referenceId: workOrderId,
            });

            await this.auditLogsService.log({
              tenantId,
              action: 'NOTIFICATION_TRIGGERED',
              entityName: 'NOTIFICATION',
              entityId: workOrderId,
              details: {
                userId: nextProcess.technicianId,
                title: 'Internal Verification Pending Alert',
              },
            });
          }
        } else if (nextProcess.technicianId) {
          // Notify next technician
          await this.notificationsService.create({
            tenantId,
            userId: nextProcess.technicianId,
            title: 'WO Step Ready',
            message: `WO "${process.workOrder.folioNumber}"${process.workOrder.boxNumber ? ` (Box: ${process.workOrder.boxNumber})` : ''} is ready. Previous step completed.`,
            type: 'WORK_ORDER',
            referenceId: workOrderId,
          });

          await this.auditLogsService.log({
            tenantId,
            action: 'NOTIFICATION_TRIGGERED',
            entityName: 'NOTIFICATION',
            entityId: workOrderId,
            details: {
              userId: nextProcess.technicianId,
              title: 'New Active Work Order Step',
            },
          });
        }
      } else {
        // No more steps -> Mark WO as completed!
        const branchAdmins = await this.prisma.user.findMany({
          where: {
            tenantId,
            branchId: process.workOrder.branchId,
            role: UserRole.ADMIN,
            status: UserStatus.ACTIVE,
          },
        });

        for (const admin of branchAdmins) {
          await this.notificationsService.create({
            tenantId,
            userId: admin.id,
            title: 'WO Completed',
            message: `WO "${process.workOrder.folioNumber}"${process.workOrder.boxNumber ? ` (Box: ${process.workOrder.boxNumber})` : ''} completed!`,
            type: 'WORK_ORDER_COMPLETED',
            referenceId: workOrderId,
          });

          await this.auditLogsService.log({
            tenantId,
            action: 'NOTIFICATION_TRIGGERED',
            entityName: 'NOTIFICATION',
            entityId: workOrderId,
            details: {
              userId: admin.id,
              title: 'Work Order Completed',
            },
          });
        }
      }
    }

    await this.updateWorkOrderStatus(workOrderId);
    return updated;
  }

  /**
   * Helper to retrieve a production process step and verify it belongs to the user and tenant.
   */
  private async getVerifiedProductionProcess(
    tenantId: string,
    workOrderId: string,
    processId: string,
    userId: string,
  ) {
    const process = await this.prisma.workOrderProcess.findFirst({
      where: { id: processId, workOrderId },
      include: {
        workOrder: true,
      },
    });

    if (!process || process.workOrder.tenantId !== tenantId) {
      throw new NotFoundException(
        `Process step with ID "${processId}" not found.`,
      );
    }

    if (process.isVerification) {
      throw new BadRequestException(
        'This endpoint is for production processes. Use verification endpoints for verification steps.',
      );
    }

    if (process.technicianId !== userId) {
      throw new BadRequestException(
        'You are not assigned to this production process step.',
      );
    }

    return process;
  }

  /**
   * Start a production process step assigned to an admin/owner.
   */
  async startProcess(
    tenantId: string,
    workOrderId: string,
    processId: string,
    userId: string,
  ) {
    const process = await this.getVerifiedProductionProcess(
      tenantId,
      workOrderId,
      processId,
      userId,
    );

    if (process.status !== ProcessStatus.NOT_STARTED) {
      throw new BadRequestException(
        `Cannot start process: current status is ${process.status}.`,
      );
    }

    // Strict sequential execution check
    const precedingProcesses = await this.prisma.workOrderProcess.findMany({
      where: {
        workOrderId,
        sequence: { lt: process.sequence },
      },
    });

    if (precedingProcesses.some((p) => p.status !== ProcessStatus.COMPLETED)) {
      throw new BadRequestException(
        'Cannot start process: previous process steps are not completed yet.',
      );
    }

    // Prevent duplicate active process execution
    const activeProcesses = await this.prisma.workOrderProcess.findMany({
      where: {
        workOrderId,
        status: { in: [ProcessStatus.IN_PROGRESS, ProcessStatus.PAUSED] },
      },
    });

    if (activeProcesses.length > 0) {
      throw new BadRequestException(
        'Cannot start process: another step in this work order is already active or paused.',
      );
    }

    const now = new Date();

    const updatedProcess = await this.prisma.workOrderProcess.update({
      where: { id: processId },
      data: {
        status: ProcessStatus.IN_PROGRESS,
        startedAt: now,
        activityLogs: {
          create: {
            action: ProcessActivityAction.START,
            timestamp: now,
            notes: 'Process started by administrator',
          },
        },
      },
      include: {
        activityLogs: { orderBy: { timestamp: 'desc' } },
      },
    });

    if (process.reworkActive) {
      await this.prisma.reworkLog.updateMany({
        where: {
          workOrderId,
          processName: process.processName,
          status: 'Pending',
        },
        data: {
          status: 'In Progress',
        },
      });
    }

    await this.updateWorkOrderStatus(workOrderId);

    // Write Audit Log
    await this.auditLogsService.log({
      tenantId,
      userId,
      action: 'PROCESS_START',
      entityName: 'PROCESS',
      entityId: process.id,
      details: {
        workOrderId,
        processName: process.processName,
        role: 'ADMIN',
      },
    });

    this.logger.log(`Process ${processId} started by admin ${userId}`);
    return updatedProcess;
  }

  /**
   * Pause an in-progress production process step.
   */
  async pauseProcess(
    tenantId: string,
    workOrderId: string,
    processId: string,
    userId: string,
  ) {
    const process = await this.getVerifiedProductionProcess(
      tenantId,
      workOrderId,
      processId,
      userId,
    );

    if (process.status !== ProcessStatus.IN_PROGRESS) {
      throw new BadRequestException(
        'Cannot pause process: process is not in progress.',
      );
    }

    const now = new Date();

    const updatedProcess = await this.prisma.workOrderProcess.update({
      where: { id: processId },
      data: {
        status: ProcessStatus.PAUSED,
        lastPausedAt: now,
        pauseCount: { increment: 1 },
        activityLogs: {
          create: {
            action: ProcessActivityAction.PAUSE,
            timestamp: now,
            notes: 'Process paused by administrator',
          },
        },
      },
      include: {
        activityLogs: { orderBy: { timestamp: 'desc' } },
      },
    });

    await this.updateWorkOrderStatus(workOrderId);

    await this.auditLogsService.log({
      tenantId,
      userId,
      action: 'PROCESS_PAUSE',
      entityName: 'PROCESS',
      entityId: process.id,
      details: {
        workOrderId,
        processName: process.processName,
        role: 'ADMIN',
      },
    });

    this.logger.log(`Process ${processId} paused by admin ${userId}`);
    return updatedProcess;
  }

  /**
   * Resume a paused production process step.
   */
  async resumeProcess(
    tenantId: string,
    workOrderId: string,
    processId: string,
    userId: string,
  ) {
    const process = await this.getVerifiedProductionProcess(
      tenantId,
      workOrderId,
      processId,
      userId,
    );

    if (process.status !== ProcessStatus.PAUSED) {
      throw new BadRequestException(
        'Cannot resume process: process is not paused.',
      );
    }

    const now = new Date();
    const lastPaused = process.lastPausedAt || now;
    const pauseDuration = Math.round(
      (now.getTime() - lastPaused.getTime()) / 1000,
    );

    const updatedProcess = await this.prisma.workOrderProcess.update({
      where: { id: processId },
      data: {
        status: ProcessStatus.IN_PROGRESS,
        totalPauseDuration: { increment: pauseDuration },
        lastPausedAt: null,
        activityLogs: {
          create: {
            action: ProcessActivityAction.RESUME,
            timestamp: now,
            notes: `Process resumed by administrator (paused for ${pauseDuration}s)`,
          },
        },
      },
      include: {
        activityLogs: { orderBy: { timestamp: 'desc' } },
      },
    });

    await this.updateWorkOrderStatus(workOrderId);

    await this.auditLogsService.log({
      tenantId,
      userId,
      action: 'PROCESS_RESUME',
      entityName: 'PROCESS',
      entityId: process.id,
      details: {
        workOrderId,
        processName: process.processName,
        pauseDuration,
        role: 'ADMIN',
      },
    });

    this.logger.log(`Process ${processId} resumed by admin ${userId}`);
    return updatedProcess;
  }

  /**
   * End and complete a production process step.
   */
  async endProcess(
    tenantId: string,
    workOrderId: string,
    processId: string,
    userId: string,
  ) {
    const process = await this.getVerifiedProductionProcess(
      tenantId,
      workOrderId,
      processId,
      userId,
    );

    if (
      process.status !== ProcessStatus.IN_PROGRESS &&
      process.status !== ProcessStatus.PAUSED
    ) {
      throw new BadRequestException(
        'Cannot end process: process is not active.',
      );
    }

    const now = new Date();
    let totalPause = process.totalPauseDuration;

    if (process.status === ProcessStatus.PAUSED && process.lastPausedAt) {
      const pauseDuration = Math.round(
        (now.getTime() - process.lastPausedAt.getTime()) / 1000,
      );
      totalPause += pauseDuration;
    }

    const startedAt = process.startedAt || now;
    const totalTime = Math.round((now.getTime() - startedAt.getTime()) / 1000);
    const totalActive = Math.max(0, totalTime - totalPause);
    const newTotalActive = (process.totalActiveDuration || 0) + totalActive;

    const durationNote =
      totalActive < 60
        ? `${totalActive}s`
        : totalActive % 60 !== 0
          ? `${Math.floor(totalActive / 60)}m ${totalActive % 60}s`
          : `${Math.round(totalActive / 60)} minutes`;

    const updatedProcess = await this.prisma.workOrderProcess.update({
      where: { id: processId },
      data: {
        status: ProcessStatus.COMPLETED,
        endedAt: now,
        totalPauseDuration: totalPause,
        totalActiveDuration: newTotalActive,
        lastPausedAt: null,
        reworkActive: false,
        activityLogs: {
          create: {
            action: ProcessActivityAction.END,
            timestamp: now,
            notes: `Process completed by administrator. Active time: ${durationNote}.`,
          },
        },
      },
      include: {
        activityLogs: { orderBy: { timestamp: 'desc' } },
      },
    });

    if (process.reworkActive) {
      await this.prisma.reworkLog.updateMany({
        where: {
          workOrderId,
          processName: process.processName,
          status: { in: ['Pending', 'In Progress'] },
        },
        data: {
          status: 'Completed',
          completedAt: now,
        },
      });
    }

    // Write Audit Log
    await this.auditLogsService.log({
      tenantId,
      userId,
      action: 'PROCESS_END',
      entityName: 'PROCESS',
      entityId: process.id,
      details: {
        workOrderId,
        processName: process.processName,
        totalActiveDuration: newTotalActive,
        sessionActiveDuration: totalActive,
        totalPauseDuration: totalPause,
        role: 'ADMIN',
      },
    });

    // Automatically enable next process step and alert next technician/admin
    const nextProcess = await this.prisma.workOrderProcess.findFirst({
      where: {
        workOrderId,
        sequence: { gt: process.sequence },
      },
      orderBy: { sequence: 'asc' },
    });

    if (nextProcess) {
      if (nextProcess.isVerification) {
        if (!nextProcess.technicianId) {
          await this.triggerExternalVerification(
            tenantId,
            workOrderId,
            nextProcess.id,
            nextProcess.processName,
          );
        } else {
          // Internal Verification step assigned to an admin/technician
          await this.notificationsService.create({
            tenantId,
            userId: nextProcess.technicianId,
            title: 'Verification Pending',
            message: `WO "${process.workOrder.folioNumber}"${process.workOrder.boxNumber ? ` (Box: ${process.workOrder.boxNumber})` : ''} requires verification "${nextProcess.processName}".`,
            type: 'VERIFICATION_PENDING',
            referenceId: workOrderId,
          });

          await this.auditLogsService.log({
            tenantId,
            action: 'NOTIFICATION_TRIGGERED',
            entityName: 'NOTIFICATION',
            entityId: workOrderId,
            details: {
              userId: nextProcess.technicianId,
              title: 'Internal Verification Pending Alert',
            },
          });
        }
      } else if (nextProcess.technicianId) {
        // Normal process step assigned to a technician or admin
        await this.notificationsService.create({
          tenantId,
          userId: nextProcess.technicianId,
          title: 'WO Step Ready',
          message: `WO "${process.workOrder.folioNumber}"${process.workOrder.boxNumber ? ` (Box: ${process.workOrder.boxNumber})` : ''} is ready. Previous step "${process.processName}" completed.`,
          type: 'WORK_ORDER',
          referenceId: workOrderId,
        });

        await this.auditLogsService.log({
          tenantId,
          action: 'NOTIFICATION_TRIGGERED',
          entityName: 'NOTIFICATION',
          entityId: workOrderId,
          details: {
            userId: nextProcess.technicianId,
            title: 'New Active Work Order Step',
          },
        });
      }
    } else {
      // Work order has no more steps, so it is fully completed!
      const wo = await this.prisma.workOrder.findUnique({
        where: { id: workOrderId },
        select: { branchId: true, folioNumber: true, boxNumber: true },
      });

      if (wo) {
        const branchAdmins = await this.prisma.user.findMany({
          where: {
            tenantId,
            branchId: wo.branchId,
            role: UserRole.ADMIN,
            status: 'ACTIVE',
          },
        });

        for (const admin of branchAdmins) {
          await this.notificationsService.create({
            tenantId,
            userId: admin.id,
            title: 'WO Completed',
            message: `WO "${wo.folioNumber}"${wo.boxNumber ? ` (Box: ${wo.boxNumber})` : ''} completed!`,
            type: 'WORK_ORDER_COMPLETED',
            referenceId: workOrderId,
          });
        }
      }
    }

    await this.updateWorkOrderStatus(workOrderId);

    this.logger.log(`Process ${processId} ended by admin ${userId}`);
    return updatedProcess;
  }

  // ─── Work Order Note Management ─────────────────────────

  async getNotes(workOrderId: string) {
    return this.prisma.workOrderNote.findMany({
      where: { workOrderId },
      orderBy: { createdAt: 'asc' },
      include: {
        author: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            role: true,
          },
        },
      },
    });
  }

  async addNote(workOrderId: string, userId: string, content: string) {
    const workOrder = await this.prisma.workOrder.findUnique({
      where: { id: workOrderId },
    });
    if (!workOrder) {
      throw new NotFoundException(
        `Work Order with ID "${workOrderId}" not found.`,
      );
    }

    if (!content || !content.trim()) {
      throw new BadRequestException('Note content cannot be empty.');
    }

    return this.prisma.workOrderNote.create({
      data: {
        workOrderId,
        authorId: userId,
        content: content.trim(),
      },
      include: {
        author: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            role: true,
          },
        },
      },
    });
  }

  async updateNote(
    noteId: string,
    userId: string,
    userRole: string,
    content: string,
  ) {
    const note = await this.prisma.workOrderNote.findUnique({
      where: { id: noteId },
    });
    if (!note) {
      throw new NotFoundException(`Note with ID "${noteId}" not found.`);
    }

    // Permission check: Technicians can only edit their own notes
    if (userRole === UserRole.TECHNICIAN && note.authorId !== userId) {
      throw new ForbiddenException(
        'Technicians can only edit their own notes.',
      );
    }

    if (!content || !content.trim()) {
      throw new BadRequestException('Note content cannot be empty.');
    }

    return this.prisma.workOrderNote.update({
      where: { id: noteId },
      data: {
        content: content.trim(),
      },
      include: {
        author: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            role: true,
          },
        },
      },
    });
  }

  async deleteNote(noteId: string, userId: string, userRole: string) {
    const note = await this.prisma.workOrderNote.findUnique({
      where: { id: noteId },
    });
    if (!note) {
      throw new NotFoundException(`Note with ID "${noteId}" not found.`);
    }

    // Permission check: Technicians can only delete their own notes
    if (userRole === UserRole.TECHNICIAN && note.authorId !== userId) {
      throw new ForbiddenException(
        'Technicians can only delete their own notes.',
      );
    }

    await this.prisma.workOrderNote.delete({
      where: { id: noteId },
    });

    return { success: true };
  }
}
