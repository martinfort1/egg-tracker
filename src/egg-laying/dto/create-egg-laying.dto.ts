import { IsNumber, IsNotEmpty, IsString, IsOptional, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateEggLayingDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @IsNotEmpty()
  date!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  boxes?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  cartons?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  Extra?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  N1?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  N2?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  N3?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  N4?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  brokenEggs?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  lossEggs?: number;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  chickenId?: string;
}
