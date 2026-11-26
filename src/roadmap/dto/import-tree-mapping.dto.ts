import { IsString, IsOptional, IsArray, IsBoolean } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class TreeNodeDto {
  @ApiProperty({ description: 'Node ID' })
  @IsString()
  nodeId: string;

  @ApiProperty({ description: 'Node text/path' })
  @IsString()
  text: string;

  @ApiPropertyOptional({ description: 'Subjects array' })
  @IsOptional()
  @IsArray()
  subjects?: any[];

  @ApiPropertyOptional({ description: 'Guides array' })
  @IsOptional()
  @IsArray()
  guides?: any[];

  @ApiPropertyOptional({ description: 'Lesson packs array' })
  @IsOptional()
  @IsArray()
  lessonPacks?: any[];

  @ApiPropertyOptional({ description: 'Videos array' })
  @IsOptional()
  @IsArray()
  videos?: any[];

  @ApiPropertyOptional({ description: 'Whether node is optional' })
  @IsOptional()
  @IsBoolean()
  isOptional?: boolean;

  // Allow any additional properties
  [key: string]: any;
}

export class ImportTreeMappingDto {
  @ApiProperty({ description: 'Roadmap slug' })
  @IsString()
  roadmapSlug: string;

  @ApiProperty({ description: 'Tree mapping nodes array', type: [TreeNodeDto] })
  @IsArray()
  nodes: TreeNodeDto[];
}
