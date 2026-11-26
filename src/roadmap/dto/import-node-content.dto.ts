import { IsString, IsOptional, IsArray } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ImportNodeContentDto {
  @ApiPropertyOptional({ description: 'Node content ID from external source' })
  @IsOptional()
  @IsString()
  _id?: string;

  @ApiProperty({ description: 'The roadmap slug' })
  @IsString()
  roadmapSlug: string;

  @ApiProperty({ description: 'The node ID' })
  @IsString()
  nodeId: string;

  @ApiPropertyOptional({ description: 'Markdown description/content' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ description: 'Array of resource objects' })
  @IsOptional()
  @IsArray()
  resources?: any[];

  @ApiPropertyOptional({ description: 'Array of lesson pack objects' })
  @IsOptional()
  @IsArray()
  lessonPacks?: any[];

  @ApiPropertyOptional({ description: 'Array of video objects' })
  @IsOptional()
  @IsArray()
  videos?: any[];

  @ApiPropertyOptional({ description: 'Array of paid resource objects' })
  @IsOptional()
  @IsArray()
  paidResources?: any[];

  @ApiPropertyOptional({ description: 'GitHub contribution URL' })
  @IsOptional()
  @IsString()
  contribution?: string;

  @ApiPropertyOptional({ description: 'Created date from external source' })
  @IsOptional()
  createdAt?: any;

  @ApiPropertyOptional({ description: 'Updated date from external source' })
  @IsOptional()
  updatedAt?: any;
}
