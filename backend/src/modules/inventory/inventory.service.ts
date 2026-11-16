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
} from './dto';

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
      this.logger.log('Inventory item statuses successfully synchronized with quantities.');
    } catch (err: any) {
      this.logger.warn(`Initial inventory status sync notice: ${err?.message || err}`);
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

    return this.prisma.inventoryItem.create({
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
    if (categoryId) {
      const category = await this.prisma.inventoryCategory.findFirst({
        where: { id: categoryId, tenantId },
      });
      if (!category) {
        throw new NotFoundException(`Category not found.`);
      }
    }

    // Verify branch if changed
    if (finalBranchId && finalBranchId !== item.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: finalBranchId, tenantId },
      });
      if (!branch) {
        throw new NotFoundException(`Branch not found.`);
      }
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

    return this.prisma.inventoryItem.update({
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
  }

  async increaseStock(
    tenantId: string,
    id: string,
    branchIdContext: string | null,
    userRole: string,
    quantityToAdd: number,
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

    return this.prisma.inventoryItem.update({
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
  }

  async removeItem(
    tenantId: string,
    id: string,
    branchIdContext?: string | null,
  ) {
    const item = await this.findOneItem(tenantId, id, branchIdContext);
    return this.prisma.inventoryItem.delete({
      where: { id: item.id },
    });
  }
}
