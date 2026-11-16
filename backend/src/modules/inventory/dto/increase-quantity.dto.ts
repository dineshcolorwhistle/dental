import { IsInt, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class IncreaseQuantityDto {
  @ApiProperty({
    example: 10,
    description: 'Quantity to add to the product stock',
  })
  @IsInt()
  @Min(1)
  quantityToAdd: number;
}

