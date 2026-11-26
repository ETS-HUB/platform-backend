import { IsOptional, IsEnum, IsString, IsInt, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { ProjectType, ProjectDifficulty, ProjectStatus } from '@prisma/client';

export class ProjectFilterDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  roadmapId?: string;

  @ApiPropertyOptional({ enum: ProjectDifficulty })
  @IsOptional()
  @IsEnum(ProjectDifficulty)
  difficulty?: ProjectDifficulty;

  @ApiPropertyOptional({ enum: ProjectType })
  @IsOptional()
  @IsEnum(ProjectType)
  projectType?: ProjectType;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}

export class AdminFilterDto extends ProjectFilterDto {
  @ApiPropertyOptional({ enum: ProjectStatus })
  @IsOptional()
  @IsEnum(ProjectStatus)
  status?: ProjectStatus;
}
