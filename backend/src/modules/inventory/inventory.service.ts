import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreateInventoryDto,
  UpdateInventoryDto,
  CreateCategoryDto,
  QueryInventoryAuditLogDto,
} from './dto';

interface AuditUser {
  id: string | null;
  name: string;
  email: string | null;
}

export function extractAuditUser(currentUser?: any): AuditUser {
  if (!currentUser) {
    return { id: null, name: 'System', email: null };
  }
  const name = [currentUser.firstName, currentUser.lastName]
    .filter(Boolean)
    .join(' ')
    .trim();
  return {
    id: currentUser.id || currentUser.sub || null,
    name: name || currentUser.name || currentUser.email || 'User',
    email: currentUser.email || null,
  };
}

export function calculateInventoryStatus(
  currentQuantity: number,
  minQuantity: number,
  currentOrRequestedStatus?: string,
): string {
  if (currentOrRequestedStatus === 'DISCONTINUED') {
    return 'DISCONTINUED';
  }
  if (currentQuantity <= 0) {
    return 'OUT_OF_STOCK';
  }
  if (currentQuantity <= minQuantity) {
    return 'LOW_STOCK';
  }
  return 'IN_STOCK';
}

@Injectable()
export class InventoryService implements OnModuleInit {
  private readonly logger = new Logger(InventoryService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      await this.prisma.$executeRawUnsafe(`
        UPDATE "inventory_items"
        SET "status" = 'OUT_OF_STOCK'
        WHERE "status" != 'DISCONTINUED' AND "current_quantity" <= 0;
      `);
      await this.prisma.$executeRawUnsafe(`
        UPDATE "inventory_items"
        SET "status" = 'LOW_STOCK'
        WHERE "status" != 'DISCONTINUED' AND "current_quantity" > 0 AND "current_quantity" <= "min_quantity";
      `);
      await this.prisma.$executeRawUnsafe(`
        UPDATE "inventory_items"
        SET "status" = 'IN_STOCK'
        WHERE "status" != 'DISCONTINUED' AND "current_quantity" > "min_quantity";
      `);
      this.logger.log(
        'Inventory item statuses successfully synchronized with quantities.',
      );
    } catch (err: any) {
      this.logger.warn(
        `Initial inventory status sync notice: ${err?.message || err}`,
      );
    }
  }

  // ─── Categories ──────────────────────────────────────────

  async createCategory(tenantId: string, dto: CreateCategoryDto) {
    const { name, description, status, productType } = dto;

    const existing = await this.prisma.inventoryCategory.findUnique({
      where: {
        tenantId_name: {
          tenantId,
          name,
        },
      },
    });

    if (existing) {
      throw new ConflictException(`Category "${name}" already exists.`);
    }

    return this.prisma.inventoryCategory.create({
      data: {
        tenantId,
        name,
        description,
        status: status || 'active',
        productType: productType || 'for_use',
      },
    });
  }

  async findAllCategories(tenantId: string) {
    return this.prisma.inventoryCategory.findMany({
      where: { tenantId },
      orderBy: { name: 'asc' },
    });
  }

  async updateCategory(tenantId: string, id: string, dto: CreateCategoryDto) {
    const { name, description, status, productType } = dto;

    const category = await this.prisma.inventoryCategory.findFirst({
      where: { id, tenantId },
    });

    if (!category) {
      throw new NotFoundException(`Category not found.`);
    }

    const existing = await this.prisma.inventoryCategory.findFirst({
      where: {
        tenantId,
        name,
        id: { not: id },
      },
    });

    if (existing) {
      throw new ConflictException(`Category "${name}" already exists.`);
    }

    return this.prisma.inventoryCategory.update({
      where: { id },
      data: {
        name,
        description,
        status,
        productType,
      },
    });
  }

  async removeCategory(tenantId: string, id: string) {
    const category = await this.prisma.inventoryCategory.findFirst({
      where: { id, tenantId },
    });

    if (!category) {
      throw new NotFoundException(`Category not found.`);
    }

    // Check if category is in use
    const inUse = await this.prisma.inventoryItem.count({
      where: { categoryId: id },
    });

    if (inUse > 0) {
      throw new BadRequestException(
        'Cannot delete category because it is in use by inventory items.',
      );
    }

    return this.prisma.inventoryCategory.delete({
      where: { id },
    });
  }

  // ─── Inventory Items ─────────────────────────────────────

  async createItem(
    tenantId: string,
    branchIdContext: string | null,
    userRole: string,
    dto: CreateInventoryDto,
    currentUser?: any,
  ) {
    const {
      name,
      sku,
      categoryId,
      status,
      currentQuantity,
      minQuantity,
      unitPrice,
      brand,
      supplier,
      expiryDate,
      description,
      branchId,
    } = dto;

    // Resolve branch ID
    let finalBranchId = branchId;
    if (userRole === 'ADMIN') {
      if (!branchIdContext) {
        throw new BadRequestException(
          'Branch context is required for administrators.',
        );
      }
      finalBranchId = branchIdContext;
    }

    // Check category exists in tenant
    const category = await this.prisma.inventoryCategory.findFirst({
      where: { id: categoryId, tenantId },
    });
    if (!category) {
      throw new NotFoundException(
        `Category with ID "${categoryId}" not found.`,
      );
    }

    // Verify branch belongs to tenant
    if (finalBranchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: finalBranchId, tenantId },
      });
      if (!branch) {
        throw new NotFoundException(
          `Branch with ID "${finalBranchId}" not found in your organization.`,
        );
      }
    }

    // Check SKU uniqueness per tenant & branch
    const existingSku = await this.prisma.inventoryItem.findFirst({
      where: {
        tenantId,
        branchId: finalBranchId || null,
        sku,
      },
    });

    if (existingSku) {
      throw new ConflictException(
        `An inventory item with SKU "${sku}" already exists in the selected branch.`,
      );
    }

    const finalStatus = calculateInventoryStatus(
      currentQuantity ?? 0,
      minQuantity ?? 5,
      status,
    );

    const item = await this.prisma.inventoryItem.create({
      data: {
        tenantId,
        branchId: finalBranchId || null,
        name,
        sku,
        categoryId,
        status: finalStatus,
        currentQuantity,
        minQuantity,
        unitPrice,
        brand,
        supplier,
        expiryDate: expiryDate ? new Date(expiryDate) : null,
        description,
      },
      include: {
        category: true,
        branch: {
          select: { id: true, name: true },
        },
      },
    });

    try {
      const auditUser = extractAuditUser(currentUser);
      await this.prisma.inventoryAuditLog.create({
        data: {
          tenantId,
          itemId: item.id,
          itemName: item.name,
          itemSku: item.sku,
          action: 'ITEM_CREATED',
          userId: auditUser.id,
          userName: auditUser.name,
          userEmail: auditUser.email,
          quantityBefore: 0,
          quantityAfter: item.currentQuantity,
          quantityChange: item.currentQuantity,
          changes: [
            {
              field: 'name',
              label: 'Item Name',
              oldValue: null,
              newValue: item.name,
            },
            { field: 'sku', label: 'SKU', oldValue: null, newValue: item.sku },
            {
              field: 'categoryId',
              label: 'Category',
              oldValue: null,
              newValue: category.name,
            },
            {
              field: 'currentQuantity',
              label: 'Initial Quantity',
              oldValue: null,
              newValue: item.currentQuantity,
            },
            {
              field: 'minQuantity',
              label: 'Minimum Quantity',
              oldValue: null,
              newValue: item.minQuantity,
            },
            {
              field: 'unitPrice',
              label: 'Unit Price',
              oldValue: null,
              newValue: item.unitPrice,
            },
            {
              field: 'status',
              label: 'Status',
              oldValue: null,
              newValue: item.status,
            },
            ...(item.brand
              ? [
                  {
                    field: 'brand',
                    label: 'Brand',
                    oldValue: null,
                    newValue: item.brand,
                  },
                ]
              : []),
            ...(item.supplier
              ? [
                  {
                    field: 'supplier',
                    label: 'Supplier',
                    oldValue: null,
                    newValue: item.supplier,
                  },
                ]
              : []),
            ...(item.expiryDate
              ? [
                  {
                    field: 'expiryDate',
                    label: 'Expiry Date',
                    oldValue: null,
                    newValue: item.expiryDate.toISOString().slice(0, 10),
                  },
                ]
              : []),
            ...(item.description
              ? [
                  {
                    field: 'description',
                    label: 'Description',
                    oldValue: null,
                    newValue: item.description,
                  },
                ]
              : []),
          ],
          notes: 'Product created',
        },
      });
    } catch (auditErr: any) {
      this.logger.warn(
        `Failed to create inventory audit log: ${auditErr?.message}`,
      );
    }

    return item;
  }

  async findAllItems(
    tenantId: string,
    branchIdContext: string | null,
    userRole: string,
    branchIdFilter?: string,
    categoryIdFilter?: string,
    statusFilter?: string,
  ) {
    // If logged in as ADMIN, restrict queries to their branch
    let finalBranchIdFilter = branchIdFilter;
    if (userRole === 'ADMIN') {
      finalBranchIdFilter = branchIdContext || undefined;
    }

    const items = await this.prisma.inventoryItem.findMany({
      where: {
        tenantId,
        ...(finalBranchIdFilter &&
          finalBranchIdFilter !== 'ALL' && { branchId: finalBranchIdFilter }),
        ...(categoryIdFilter &&
          categoryIdFilter !== 'ALL' && { categoryId: categoryIdFilter }),
        ...(statusFilter && statusFilter !== 'ALL' && { status: statusFilter }),
      },
      include: {
        category: true,
        branch: {
          select: { id: true, name: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const mapped = items.map((item) => ({
      ...item,
      status: calculateInventoryStatus(
        item.currentQuantity,
        item.minQuantity,
        item.status,
      ),
    }));

    return mapped.sort((a, b) => {
      const isDiscA = a.status === 'DISCONTINUED';
      const isDiscB = b.status === 'DISCONTINUED';
      if (isDiscA && !isDiscB) return 1;
      if (!isDiscA && isDiscB) return -1;
      return 0;
    });
  }

  async findOneItem(
    tenantId: string,
    id: string,
    branchIdContext?: string | null,
  ) {
    const item = await this.prisma.inventoryItem.findFirst({
      where: {
        id,
        tenantId,
        ...(branchIdContext && { branchId: branchIdContext }),
      },
      include: {
        category: true,
        branch: {
          select: { id: true, name: true },
        },
      },
    });

    if (!item) {
      throw new NotFoundException(`Inventory item not found.`);
    }

    return {
      ...item,
      status: calculateInventoryStatus(
        item.currentQuantity,
        item.minQuantity,
        item.status,
      ),
    };
  }

  async updateItem(
    tenantId: string,
    id: string,
    branchIdContext: string | null,
    userRole: string,
    dto: UpdateInventoryDto,
    currentUser?: any,
  ) {
    // Ensure item exists & user has access
    const item = await this.findOneItem(
      tenantId,
      id,
      userRole === 'ADMIN' ? branchIdContext : null,
    );

    const {
      name,
      sku,
      categoryId,
      status,
      currentQuantity,
      minQuantity,
      unitPrice,
      brand,
      supplier,
      expiryDate,
      description,
      branchId,
    } = dto;

    const finalCurrentQuantity =
      currentQuantity !== undefined ? currentQuantity : item.currentQuantity;
    const finalMinQuantity =
      minQuantity !== undefined ? minQuantity : item.minQuantity;
    const targetStatus = status !== undefined ? status : item.status;
    const finalStatus = calculateInventoryStatus(
      finalCurrentQuantity,
      finalMinQuantity,
      targetStatus,
    );

    let finalBranchId = branchId !== undefined ? branchId : item.branchId;
    if (userRole === 'ADMIN') {
      finalBranchId = branchIdContext; // Admins cannot change the branch of an item to another branch
    }

    // Verify category if changed
    let newCategoryName: string | null = null;
    if (categoryId) {
      const category = await this.prisma.inventoryCategory.findFirst({
        where: { id: categoryId, tenantId },
      });
      if (!category) {
        throw new NotFoundException(`Category not found.`);
      }
      newCategoryName = category.name;
    }

    // Verify branch if changed
    let newBranchName: string | null = null;
    if (finalBranchId && finalBranchId !== item.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: finalBranchId, tenantId },
      });
      if (!branch) {
        throw new NotFoundException(`Branch not found.`);
      }
      newBranchName = branch.name;
    }

    // Verify SKU uniqueness if SKU or Branch changed
    if (sku && (sku !== item.sku || finalBranchId !== item.branchId)) {
      const existingSku = await this.prisma.inventoryItem.findFirst({
        where: {
          id: { not: id },
          tenantId,
          branchId: finalBranchId || null,
          sku,
        },
      });

      if (existingSku) {
        throw new ConflictException(
          `An inventory item with SKU "${sku}" already exists in the selected branch.`,
        );
      }
    }

    // Track field differences for audit log
    const changes: Array<{
      field: string;
      label: string;
      oldValue: any;
      newValue: any;
    }> = [];

    if (name && name !== item.name) {
      changes.push({
        field: 'name',
        label: 'Item Name',
        oldValue: item.name,
        newValue: name,
      });
    }
    if (sku && sku !== item.sku) {
      changes.push({
        field: 'sku',
        label: 'SKU',
        oldValue: item.sku,
        newValue: sku,
      });
    }
    if (categoryId && categoryId !== item.categoryId) {
      changes.push({
        field: 'categoryId',
        label: 'Category',
        oldValue: item.category?.name || item.categoryId,
        newValue: newCategoryName || categoryId,
      });
    }
    if (
      userRole !== 'ADMIN' &&
      branchId !== undefined &&
      finalBranchId !== item.branchId
    ) {
      changes.push({
        field: 'branchId',
        label: 'Branch',
        oldValue: item.branch?.name || 'All Branches',
        newValue: newBranchName || (finalBranchId ? 'Branch' : 'All Branches'),
      });
    }
    if (
      currentQuantity !== undefined &&
      currentQuantity !== item.currentQuantity
    ) {
      changes.push({
        field: 'currentQuantity',
        label: 'Current Quantity',
        oldValue: item.currentQuantity,
        newValue: currentQuantity,
      });
    }
    if (minQuantity !== undefined && minQuantity !== item.minQuantity) {
      changes.push({
        field: 'minQuantity',
        label: 'Minimum Quantity',
        oldValue: item.minQuantity,
        newValue: minQuantity,
      });
    }
    if (unitPrice !== undefined && unitPrice !== item.unitPrice) {
      changes.push({
        field: 'unitPrice',
        label: 'Unit Price',
        oldValue: item.unitPrice,
        newValue: unitPrice,
      });
    }
    if (brand !== undefined && (brand || '') !== (item.brand || '')) {
      changes.push({
        field: 'brand',
        label: 'Brand',
        oldValue: item.brand || '-',
        newValue: brand || '-',
      });
    }
    if (supplier !== undefined && (supplier || '') !== (item.supplier || '')) {
      changes.push({
        field: 'supplier',
        label: 'Supplier',
        oldValue: item.supplier || '-',
        newValue: supplier || '-',
      });
    }
    if (expiryDate !== undefined) {
      const oldExp = item.expiryDate
        ? new Date(item.expiryDate).toISOString().slice(0, 10)
        : '-';
      const newExp = expiryDate
        ? new Date(expiryDate).toISOString().slice(0, 10)
        : '-';
      if (oldExp !== newExp) {
        changes.push({
          field: 'expiryDate',
          label: 'Expiry Date',
          oldValue: oldExp,
          newValue: newExp,
        });
      }
    }
    if (
      description !== undefined &&
      (description || '') !== (item.description || '')
    ) {
      changes.push({
        field: 'description',
        label: 'Description',
        oldValue: item.description || '-',
        newValue: description || '-',
      });
    }
    if (finalStatus !== item.status) {
      changes.push({
        field: 'status',
        label: 'Status',
        oldValue: item.status,
        newValue: finalStatus,
      });
    }

    const updated = await this.prisma.inventoryItem.update({
      where: { id },
      data: {
        ...(name && { name }),
        ...(sku && { sku }),
        ...(categoryId && { categoryId }),
        status: finalStatus,
        ...(currentQuantity !== undefined && { currentQuantity }),
        ...(minQuantity !== undefined && { minQuantity }),
        ...(unitPrice !== undefined && { unitPrice }),
        ...(brand !== undefined && { brand }),
        ...(supplier !== undefined && { supplier }),
        ...(expiryDate !== undefined && {
          expiryDate: expiryDate ? new Date(expiryDate) : null,
        }),
        ...(description !== undefined && { description }),
        ...(userRole !== 'ADMIN' &&
          branchId !== undefined && { branchId: finalBranchId }),
      },
      include: {
        category: true,
        branch: {
          select: { id: true, name: true },
        },
      },
    });

    if (changes.length > 0) {
      try {
        const auditUser = extractAuditUser(currentUser);
        const qtyChanged =
          currentQuantity !== undefined &&
          currentQuantity !== item.currentQuantity;
        const action =
          qtyChanged && changes.length === 1 ? 'STOCK_UPDATED' : 'ITEM_UPDATED';

        await this.prisma.inventoryAuditLog.create({
          data: {
            tenantId,
            itemId: item.id,
            itemName: updated.name,
            itemSku: updated.sku,
            action,
            userId: auditUser.id,
            userName: auditUser.name,
            userEmail: auditUser.email,
            quantityBefore: item.currentQuantity,
            quantityAfter: updated.currentQuantity,
            quantityChange: updated.currentQuantity - item.currentQuantity,
            changes,
            notes: qtyChanged
              ? `Stock quantity updated from ${item.currentQuantity} to ${updated.currentQuantity}`
              : `Product details updated (${changes.map((c) => c.label).join(', ')})`,
          },
        });
      } catch (auditErr: any) {
        this.logger.warn(
          `Failed to create inventory audit log: ${auditErr?.message}`,
        );
      }
    }

    return updated;
  }

  async increaseStock(
    tenantId: string,
    id: string,
    branchIdContext: string | null,
    userRole: string,
    quantityToAdd: number,
    currentUser?: any,
  ) {
    if (!quantityToAdd || quantityToAdd <= 0) {
      throw new BadRequestException('Quantity to add must be greater than 0.');
    }

    const item = await this.findOneItem(
      tenantId,
      id,
      userRole === 'ADMIN' ? branchIdContext : null,
    );

    const newQuantity = item.currentQuantity + quantityToAdd;
    const finalStatus = calculateInventoryStatus(
      newQuantity,
      item.minQuantity,
      item.status,
    );

    const updated = await this.prisma.inventoryItem.update({
      where: { id },
      data: {
        currentQuantity: newQuantity,
        status: finalStatus,
      },
      include: {
        category: true,
        branch: {
          select: { id: true, name: true },
        },
      },
    });

    try {
      const auditUser = extractAuditUser(currentUser);
      await this.prisma.inventoryAuditLog.create({
        data: {
          tenantId,
          itemId: item.id,
          itemName: item.name,
          itemSku: item.sku,
          action: 'STOCK_INCREASED',
          userId: auditUser.id,
          userName: auditUser.name,
          userEmail: auditUser.email,
          quantityBefore: item.currentQuantity,
          quantityAfter: newQuantity,
          quantityChange: quantityToAdd,
          changes: [
            {
              field: 'currentQuantity',
              label: 'Stock Quantity',
              oldValue: item.currentQuantity,
              newValue: newQuantity,
            },
            ...(item.status !== finalStatus
              ? [
                  {
                    field: 'status',
                    label: 'Status',
                    oldValue: item.status,
                    newValue: finalStatus,
                  },
                ]
              : []),
          ],
          notes: `Added ${quantityToAdd} units to stock`,
        },
      });
    } catch (auditErr: any) {
      this.logger.warn(
        `Failed to create inventory audit log: ${auditErr?.message}`,
      );
    }

    return updated;
  }

  async removeItem(
    tenantId: string,
    id: string,
    branchIdContext?: string | null,
    currentUser?: any,
  ) {
    const item = await this.findOneItem(tenantId, id, branchIdContext);

    try {
      const auditUser = extractAuditUser(currentUser);
      await this.prisma.inventoryAuditLog.create({
        data: {
          tenantId,
          itemId: item.id,
          itemName: item.name,
          itemSku: item.sku,
          action: 'ITEM_DELETED',
          userId: auditUser.id,
          userName: auditUser.name,
          userEmail: auditUser.email,
          quantityBefore: item.currentQuantity,
          quantityAfter: 0,
          quantityChange: -item.currentQuantity,
          notes: `Product "${item.name}" deleted`,
        },
      });
    } catch (auditErr: any) {
      this.logger.warn(
        `Failed to create inventory audit log: ${auditErr?.message}`,
      );
    }

    return this.prisma.inventoryItem.delete({
      where: { id: item.id },
    });
  }

  // ─── Inventory Audit Logs ─────────────────────────────────

  async getAuditLogs(tenantId: string, query: QueryInventoryAuditLogDto) {
    const {
      itemId,
      action,
      startDate,
      endDate,
      search,
      page = 0,
      limit = 20,
    } = query;
    const skip = Math.max(0, page) * limit;

    const where: any = {
      tenantId,
      ...(itemId && itemId !== 'ALL' && { itemId }),
      ...(action && action !== 'ALL' && { action }),
      ...(startDate &&
        endDate && {
          createdAt: {
            gte: new Date(
              startDate.length === 10
                ? `${startDate}T00:00:00.000Z`
                : startDate,
            ),
            lte: new Date(
              endDate.length === 10 ? `${endDate}T23:59:59.999Z` : endDate,
            ),
          },
        }),
      ...(search && {
        OR: [
          { itemName: { contains: search, mode: 'insensitive' } },
          { itemSku: { contains: search, mode: 'insensitive' } },
          { userName: { contains: search, mode: 'insensitive' } },
          { userEmail: { contains: search, mode: 'insensitive' } },
          { notes: { contains: search, mode: 'insensitive' } },
        ],
      }),
    };

    const [total, logs] = await Promise.all([
      this.prisma.inventoryAuditLog.count({ where }),
      this.prisma.inventoryAuditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          item: {
            select: {
              id: true,
              name: true,
              sku: true,
              status: true,
              currentQuantity: true,
              category: { select: { id: true, name: true } },
            },
          },
        },
      }),
    ]);

    return {
      data: logs,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }
}
