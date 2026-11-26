import {
  IsInt,
  IsArray,
  IsString,
  IsOptional,
  Min,
  Max,
} from 'class-validator';

export class UpdateProgressDto {
  @IsInt()
  @Min(0)
  @Max(100)
  completionPercentage: number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  completedSections?: string[];
}
