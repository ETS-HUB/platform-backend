import { IsInt, IsEnum, IsString, IsOptional, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';

export class ContentFilterDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @IsOptional()
  @IsEnum(['ROADMAP', 'COURSE', 'GUIDE', 'QUIZ'])
  contentType?: 'ROADMAP' | 'COURSE' | 'GUIDE' | 'QUIZ';

  @IsOptional()
  @IsString()
  search?: string;
}
