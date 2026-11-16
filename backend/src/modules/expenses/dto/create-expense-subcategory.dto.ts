import {
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
  IsOptional,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateExpenseSubcategoryDto {
  @ApiProperty({
    example: 'Electricity',
    description: 'Name of the expense subcategory',
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(50)
  name: string;

  @ApiProperty({
    example: 'Monthly electrical utility bills',
    description: 'Description of the subcategory',
    required: false,
  })
  @IsString()
  @IsOptional()
  @MaxLength(300)
  description?: string;
}

