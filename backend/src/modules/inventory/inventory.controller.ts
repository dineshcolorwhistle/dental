import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { InventoryService } from './inventory.service';
import {
  CreateInventoryDto,
  UpdateInventoryDto,
  CreateCategoryDto,
  IncreaseQuantityDto,
  QueryInventoryAuditLogDto,
} from './dto';
import { Roles, CurrentUser } from '../../common/decorators';

@ApiTags('Inventory')
@ApiBearerAuth()
@Controller('inventory')
@Roles(UserRole.ADMIN, UserRole.OWNER)
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  // ─── Categories ──────────────────────────────────────────

  @Post('categories')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new inventory category' })
  async createCategory(
    @CurrentUser('tenantId') tenantId: string,
    @Body() dto: CreateCategoryDto,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Organization context is required.');
    }
    return this.inventoryService.createCategory(tenantId, dto);
  }

  @Get('categories')
  @ApiOperation({ summary: 'List all inventory categories' })
  async findAllCategories(@CurrentUser('tenantId') tenantId: string) {
    if (!tenantId) {
      throw new BadRequestException('Organization context is required.');
    }
    return this.inventoryService.findAllCategories(tenantId);
  }

  @Patch('categories/:id')
  @ApiOperation({ summary: 'Update an inventory category' })
  async updateCategory(
    @CurrentUser('tenantId') tenantId: string,
    @Param('id') id: string,
    @Body() dto: CreateCategoryDto,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Organization context is required.');
    }
    return this.inventoryService.updateCategory(tenantId, id, dto);
  }

  @Delete('categories/:id')
  @Roles(UserRole.OWNER, UserRole.SUPER_ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete an inventory category' })
  async removeCategory(
    @CurrentUser('tenantId') tenantId: string,
    @Param('id') id: string,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Organization context is required.');
    }
    return this.inventoryService.removeCategory(tenantId, id);
  }

  // ─── Inventory Items ─────────────────────────────────────

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new inventory item' })
  async create(
    @CurrentUser('tenantId') tenantId: string,
    @CurrentUser('branchId') branchIdContext: string | null,
    @CurrentUser('role') userRole: string,
    @CurrentUser() currentUser: any,
    @Body() dto: CreateInventoryDto,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Organization context is required.');
    }
    return this.inventoryService.createItem(
      tenantId,
      branchIdContext,
      userRole,
      dto,
      currentUser,
    );
  }

  @Get()
  @ApiOperation({ summary: 'List all inventory items' })
  async findAll(
    @CurrentUser('tenantId') tenantId: string,
    @CurrentUser('branchId') branchIdContext: string | null,
    @CurrentUser('role') userRole: string,
    @Query('branchId') branchIdFilter?: string,
    @Query('categoryId') categoryIdFilter?: string,
    @Query('status') statusFilter?: string,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Organization context is required.');
    }
    return this.inventoryService.findAllItems(
      tenantId,
      branchIdContext,
      userRole,
      branchIdFilter,
      categoryIdFilter,
      statusFilter,
    );
  }

  @Get('audit-logs')
  @ApiOperation({ summary: 'Get inventory audit logs' })
  async getAuditLogs(
    @CurrentUser('tenantId') tenantId: string,
    @Query() query: QueryInventoryAuditLogDto,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Organization context is required.');
    }
    return this.inventoryService.getAuditLogs(tenantId, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get details of a specific inventory item' })
  async findOne(
    @CurrentUser('tenantId') tenantId: string,
    @CurrentUser('branchId') branchIdContext: string | null,
    @CurrentUser('role') userRole: string,
    @Param('id') id: string,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Organization context is required.');
    }
    const branchContext = userRole === 'ADMIN' ? branchIdContext : null;
    return this.inventoryService.findOneItem(tenantId, id, branchContext);
  }

  @Get(':id/audit-logs')
  @ApiOperation({ summary: 'Get audit logs for a specific inventory item' })
  async getItemAuditLogs(
    @CurrentUser('tenantId') tenantId: string,
    @Param('id') id: string,
    @Query() query: QueryInventoryAuditLogDto,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Organization context is required.');
    }
    return this.inventoryService.getAuditLogs(tenantId, {
      ...query,
      itemId: id,
    });
  }

  @Patch(':id')
  @ApiOperation({ summary: "Update an inventory item's details" })
  async update(
    @CurrentUser('tenantId') tenantId: string,
    @CurrentUser('branchId') branchIdContext: string | null,
    @CurrentUser('role') userRole: string,
    @CurrentUser() currentUser: any,
    @Param('id') id: string,
    @Body() dto: UpdateInventoryDto,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Organization context is required.');
    }
    return this.inventoryService.updateItem(
      tenantId,
      id,
      branchIdContext,
      userRole,
      dto,
      currentUser,
    );
  }

  @Patch(':id/increase-stock')
  @ApiOperation({ summary: 'Increase the stock quantity of an inventory item' })
  async increaseStock(
    @CurrentUser('tenantId') tenantId: string,
    @CurrentUser('branchId') branchIdContext: string | null,
    @CurrentUser('role') userRole: string,
    @CurrentUser() currentUser: any,
    @Param('id') id: string,
    @Body() dto: IncreaseQuantityDto,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Organization context is required.');
    }
    return this.inventoryService.increaseStock(
      tenantId,
      id,
      branchIdContext,
      userRole,
      dto.quantityToAdd,
      currentUser,
    );
  }

  @Delete(':id')
  @Roles(UserRole.OWNER, UserRole.SUPER_ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete an inventory item' })
  async remove(
    @CurrentUser('tenantId') tenantId: string,
    @CurrentUser('branchId') branchIdContext: string | null,
    @CurrentUser('role') userRole: string,
    @CurrentUser() currentUser: any,
    @Param('id') id: string,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Organization context is required.');
    }
    const branchContext = userRole === 'ADMIN' ? branchIdContext : null;
    return this.inventoryService.removeItem(
      tenantId,
      id,
      branchContext,
      currentUser,
    );
  }
}
