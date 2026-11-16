import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreateExpenseCategoryDto,
  CreateExpenseSubcategoryDto,
  CreateExpenseDto,
} from './dto';

@Injectable()
export class ExpensesService {
  constructor(private readonly prisma: PrismaService) {}

  // ─── Expense Categories ───────────────────────────────────

  async createCategory(tenantId: string, dto: CreateExpenseCategoryDto) {
    const { name, description } = dto;

    // Check if category name already exists for this tenant
    const existing = await this.prisma.expenseCategory.findFirst({
      where: {
        tenantId,
        name: { equals: name, mode: 'insensitive' },
      },
    });

    if (existing) {
      throw new ConflictException(`Expense category "${name}" already exists.`);
    }

    return this.prisma.expenseCategory.create({
      data: {
        tenantId,
        name,
        description,
      },
    });
  }

  async findAllCategories(tenantId: string) {
    return this.prisma.expenseCategory.findMany({
      where: { tenantId },
      include: {
        subcategories: {
          orderBy: { name: 'asc' },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  async updateCategory(
    tenantId: string,
    id: string,
    dto: CreateExpenseCategoryDto,
  ) {
    const { name, description } = dto;

    const category = await this.prisma.expenseCategory.findFirst({
      where: { id, tenantId },
    });

    if (!category) {
      throw new NotFoundException(`Expense category not found.`);
    }

    // Check name conflict
    const existing = await this.prisma.expenseCategory.findFirst({
      where: {
        tenantId,
        name: { equals: name, mode: 'insensitive' },
        id: { not: id },
      },
    });

    if (existing) {
      throw new ConflictException(`Expense category "${name}" already exists.`);
    }

    return this.prisma.expenseCategory.update({
      where: { id },
      data: { name, description },
    });
  }

  async removeCategory(tenantId: string, id: string) {
    const category = await this.prisma.expenseCategory.findFirst({
      where: { id, tenantId },
    });

    if (!category) {
      throw new NotFoundException(`Expense category not found.`);
    }

    // Check if category is in use by expenses
    const inUse = await this.prisma.expense.count({
      where: { categoryId: id },
    });

    if (inUse > 0) {
      throw new BadRequestException(
        'Cannot delete category because it is in use by expenses.',
      );
    }

    return this.prisma.expenseCategory.delete({
      where: { id },
    });
  }

  // ─── Expense Subcategories ────────────────────────────────

  async createSubcategory(
    tenantId: string,
    categoryId: string,
    dto: CreateExpenseSubcategoryDto,
  ) {
    const { name, description } = dto;

    // Verify parent category exists in this tenant
    const category = await this.prisma.expenseCategory.findFirst({
      where: { id: categoryId, tenantId },
    });
    if (!category) {
      throw new NotFoundException(`Expense category not found.`);
    }

    // Check if subcategory name already exists under this category
    const existing = await this.prisma.expenseSubcategory.findFirst({
      where: {
        categoryId,
        name: { equals: name, mode: 'insensitive' },
      },
    });

    if (existing) {
      throw new ConflictException(
        `Subcategory "${name}" already exists under category "${category.name}".`,
      );
    }

    return this.prisma.expenseSubcategory.create({
      data: {
        tenantId,
        categoryId,
        name,
        description,
      },
    });
  }

  async findAllSubcategories(tenantId: string, categoryId?: string) {
    return this.prisma.expenseSubcategory.findMany({
      where: {
        tenantId,
        ...(categoryId && categoryId !== 'ALL' && { categoryId }),
      },
      include: {
        category: {
          select: { id: true, name: true },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  async updateSubcategory(
    tenantId: string,
    id: string,
    dto: CreateExpenseSubcategoryDto,
  ) {
    const { name, description } = dto;

    const subcategory = await this.prisma.expenseSubcategory.findFirst({
      where: { id, tenantId },
    });

    if (!subcategory) {
      throw new NotFoundException(`Expense subcategory not found.`);
    }

    // Check name conflict within same category
    const existing = await this.prisma.expenseSubcategory.findFirst({
      where: {
        categoryId: subcategory.categoryId,
        name: { equals: name, mode: 'insensitive' },
        id: { not: id },
      },
    });

    if (existing) {
      throw new ConflictException(`Subcategory "${name}" already exists in this category.`);
    }

    return this.prisma.expenseSubcategory.update({
      where: { id },
      data: { name, description },
    });
  }

  async removeSubcategory(tenantId: string, id: string) {
    const subcategory = await this.prisma.expenseSubcategory.findFirst({
      where: { id, tenantId },
    });

    if (!subcategory) {
      throw new NotFoundException(`Expense subcategory not found.`);
    }

    // Check if subcategory is in use by expenses
    const inUse = await this.prisma.expense.count({
      where: { subcategoryId: id },
    });

    if (inUse > 0) {
      throw new BadRequestException(
        'Cannot delete subcategory because it is in use by expenses.',
      );
    }

    return this.prisma.expenseSubcategory.delete({
      where: { id },
    });
  }

  // ─── Expenses ─────────────────────────────────────────────

  async createExpense(
    tenantId: string,
    branchIdContext: string | null,
    userRole: string,
    dto: CreateExpenseDto,
  ) {
    const {
      title,
      description,
      amount,
      date,
      paymentMethod,
      categoryId,
      subcategoryId,
      branchId,
    } = dto;

    // Resolve and enforce branch ID based on role
    let finalBranchId = branchId;
    if (userRole === 'ADMIN') {
      if (!branchIdContext) {
        throw new BadRequestException(
          'Branch context is required for administrators.',
        );
      }
      finalBranchId = branchIdContext;
    }

    // Verify category exists in this tenant
    const category = await this.prisma.expenseCategory.findFirst({
      where: { id: categoryId, tenantId },
    });
    if (!category) {
      throw new NotFoundException(`Expense category not found.`);
    }

    // Verify subcategory belongs to category and tenant if provided
    let finalSubcategoryId = subcategoryId || null;
    if (finalSubcategoryId) {
      const subcategory = await this.prisma.expenseSubcategory.findFirst({
        where: { id: finalSubcategoryId, categoryId, tenantId },
      });
      if (!subcategory) {
        throw new BadRequestException(
          'Selected subcategory does not belong to the selected category.',
        );
      }
    }

    // Verify branch belongs to tenant if specified
    if (finalBranchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: finalBranchId, tenantId },
      });
      if (!branch) {
        throw new NotFoundException(`Branch not found in this organization.`);
      }
    }

    return this.prisma.expense.create({
      data: {
        tenantId,
        branchId: finalBranchId || null,
        categoryId,
        subcategoryId: finalSubcategoryId,
        title,
        description,
        amount,
        date: new Date(date),
        paymentMethod,
      },
      include: {
        category: true,
        subcategory: true,
        branch: {
          select: { id: true, name: true },
        },
      },
    });
  }

  async findAllExpenses(
    tenantId: string,
    branchIdContext: string | null,
    userRole: string,
    filters: {
      branchId?: string;
      categoryId?: string;
      subcategoryId?: string;
      startDate?: string;
      endDate?: string;
      search?: string;
    },
  ) {
    // Restrict ADMIN queries to their own branch
    let finalBranchId = filters.branchId;
    if (userRole === 'ADMIN') {
      finalBranchId = branchIdContext || undefined;
    }

    return this.prisma.expense.findMany({
      where: {
        tenantId,
        ...(finalBranchId &&
          finalBranchId !== 'ALL' && { branchId: finalBranchId }),
        ...(filters.categoryId &&
          filters.categoryId !== 'ALL' && { categoryId: filters.categoryId }),
        ...(filters.subcategoryId &&
          filters.subcategoryId !== 'ALL' && {
            subcategoryId: filters.subcategoryId,
          }),
        ...(filters.startDate &&
          filters.endDate && {
            date: {
              gte: new Date(
                filters.startDate.length === 10
                  ? `${filters.startDate}T00:00:00.000Z`
                  : filters.startDate,
              ),
              lte: new Date(
                filters.endDate.length === 10
                  ? `${filters.endDate}T23:59:59.999Z`
                  : filters.endDate,
              ),
            },
          }),
        ...(filters.search && {
          OR: [
            { title: { contains: filters.search, mode: 'insensitive' } },
            { description: { contains: filters.search, mode: 'insensitive' } },
            {
              paymentMethod: { contains: filters.search, mode: 'insensitive' },
            },
          ],
        }),
      },
      include: {
        category: true,
        subcategory: true,
        branch: {
          select: { id: true, name: true },
        },
      },
      orderBy: { date: 'desc' },
    });
  }

  async findOneExpense(
    tenantId: string,
    id: string,
    branchIdContext?: string | null,
  ) {
    const expense = await this.prisma.expense.findFirst({
      where: {
        id,
        tenantId,
        ...(branchIdContext && { branchId: branchIdContext }),
      },
      include: {
        category: true,
        subcategory: true,
        branch: {
          select: { id: true, name: true },
        },
      },
    });

    if (!expense) {
      throw new NotFoundException(`Expense not found.`);
    }

    return expense;
  }

  async updateExpense(
    tenantId: string,
    id: string,
    branchIdContext: string | null,
    userRole: string,
    dto: CreateExpenseDto,
  ) {
    const {
      title,
      description,
      amount,
      date,
      paymentMethod,
      categoryId,
      subcategoryId,
      branchId,
    } = dto;

    // Enforce branch context if ADMIN
    let finalBranchId = branchId;
    if (userRole === 'ADMIN') {
      if (!branchIdContext) {
        throw new BadRequestException(
          'Branch context is required for administrators.',
        );
      }
      finalBranchId = branchIdContext;
    }

    // Verify expense exists and belongs to correct tenant/branch context
    const expense = await this.prisma.expense.findFirst({
      where: {
        id,
        tenantId,
        ...(userRole === 'ADMIN' && { branchId: branchIdContext }),
      },
    });

    if (!expense) {
      throw new NotFoundException(`Expense not found.`);
    }

    // Verify category exists
    const category = await this.prisma.expenseCategory.findFirst({
      where: { id: categoryId, tenantId },
    });
    if (!category) {
      throw new NotFoundException(`Expense category not found.`);
    }

    // Verify subcategory belongs to category and tenant if provided
    let finalSubcategoryId = subcategoryId || null;
    if (finalSubcategoryId) {
      const subcategory = await this.prisma.expenseSubcategory.findFirst({
        where: { id: finalSubcategoryId, categoryId, tenantId },
      });
      if (!subcategory) {
        throw new BadRequestException(
          'Selected subcategory does not belong to the selected category.',
        );
      }
    }

    // Verify branch belongs to tenant
    if (finalBranchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: finalBranchId, tenantId },
      });
      if (!branch) {
        throw new NotFoundException(`Branch not found in this organization.`);
      }
    }

    return this.prisma.expense.update({
      where: { id },
      data: {
        title,
        description,
        amount,
        date: new Date(date),
        paymentMethod,
        categoryId,
        subcategoryId: finalSubcategoryId,
        branchId: finalBranchId || null,
      },
      include: {
        category: true,
        subcategory: true,
        branch: {
          select: { id: true, name: true },
        },
      },
    });
  }

  async removeExpense(
    tenantId: string,
    id: string,
    branchIdContext: string | null,
    userRole: string,
  ) {
    const expense = await this.prisma.expense.findFirst({
      where: {
        id,
        tenantId,
        ...(userRole === 'ADMIN' && { branchId: branchIdContext }),
      },
    });

    if (!expense) {
      throw new NotFoundException(`Expense not found.`);
    }

    return this.prisma.expense.delete({
      where: { id },
    });
  }

  // ─── Expense Summary / Breakdown ─────────────────────────

  async getExpenseSummary(
    tenantId: string,
    branchIdContext: string | null,
    userRole: string,
    filters: {
      branchId?: string;
      categoryId?: string;
      subcategoryId?: string;
      startDate?: string;
      endDate?: string;
    },
  ) {
    const expenses = await this.findAllExpenses(
      tenantId,
      branchIdContext,
      userRole,
      filters,
    );

    const totalAmount = expenses.reduce((sum, e) => sum + e.amount, 0);

    const categoryMap = new Map<
      string,
      {
        id: string;
        name: string;
        totalAmount: number;
        count: number;
        subcategoriesMap: Map<
          string,
          {
            id: string | null;
            name: string;
            totalAmount: number;
            count: number;
          }
        >;
      }
    >();

    for (const exp of expenses) {
      const catId = exp.categoryId;
      const catName = exp.category?.name || 'Uncategorized';
      if (!categoryMap.has(catId)) {
        categoryMap.set(catId, {
          id: catId,
          name: catName,
          totalAmount: 0,
          count: 0,
          subcategoriesMap: new Map(),
        });
      }

      const catEntry = categoryMap.get(catId)!;
      catEntry.totalAmount += exp.amount;
      catEntry.count += 1;

      const subId = exp.subcategoryId || 'uncategorized';
      const subName = exp.subcategory?.name || 'General / None';

      if (!catEntry.subcategoriesMap.has(subId)) {
        catEntry.subcategoriesMap.set(subId, {
          id: exp.subcategoryId,
          name: subName,
          totalAmount: 0,
          count: 0,
        });
      }

      const subEntry = catEntry.subcategoriesMap.get(subId)!;
      subEntry.totalAmount += exp.amount;
      subEntry.count += 1;
    }

    const categoriesBreakdown = Array.from(categoryMap.values()).map(
      (cat) => ({
        id: cat.id,
        name: cat.name,
        totalAmount: cat.totalAmount,
        count: cat.count,
        percentage: totalAmount > 0 ? (cat.totalAmount / totalAmount) * 100 : 0,
        subcategories: Array.from(cat.subcategoriesMap.values()).map(
          (sub) => ({
            id: sub.id,
            name: sub.name,
            totalAmount: sub.totalAmount,
            count: sub.count,
            percentage:
              cat.totalAmount > 0
                ? (sub.totalAmount / cat.totalAmount) * 100
                : 0,
          }),
        ),
      }),
    );

    return {
      totalAmount,
      totalCount: expenses.length,
      categories: categoriesBreakdown,
    };
  }
}
