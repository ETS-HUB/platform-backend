import { IsString, IsOptional, IsArray, IsObject } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateNodeContentDto {
  @ApiProperty({ description: 'The roadmap slug' })
  @IsString()
  roadmapSlug: string;

  @ApiProperty({ description: 'The node ID from the roadmap' })
  @IsString()
  nodeId: string;

  @ApiPropertyOptional({ description: 'Markdown description/content' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({
    description: 'Array of resource objects',
    example: [
      { type: 'article', title: 'Learn JavaScript', url: 'https://...' },
    ],
  })
  @IsOptional()
  @IsArray()
  resources?: any[];

  @ApiPropertyOptional({
    description: 'Array of lesson pack objects',
  })
  @IsOptional()
  @IsArray()
  lessonPacks?: any[];

  @ApiPropertyOptional({
    description: 'Array of video objects',
  })
  @IsOptional()
  @IsArray()
  videos?: any[];

  @ApiPropertyOptional({
    description: 'Array of paid resource objects',
  })
  @IsOptional()
  @IsArray()
  paidResources?: any[];

  @ApiPropertyOptional({
    description: 'GitHub contribution URL',
  })
  @IsOptional()
  @IsString()
  contributionUrl?: string;
}
