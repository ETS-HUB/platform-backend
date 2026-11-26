import {
  IsString,
  IsOptional,
  IsArray,
  IsBoolean,
  IsObject,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ImportRoadmapDto {
  @ApiPropertyOptional({ description: 'Roadmap ID from external source' })
  @IsOptional()
  @IsString()
  _id?: string;

  @ApiProperty({ description: 'Roadmap slug (URL identifier)' })
  @IsString()
  slug: string;

  @ApiProperty({
    description: 'Title (can be string or object with page/card)',
    example: { page: 'Backend Developer', card: 'Backend' },
  })
  title: any;

  @ApiPropertyOptional({ description: 'Roadmap description' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ description: 'Roadmap type (role, skill, etc.)' })
  @IsOptional()
  @IsString()
  type?: string;

  @ApiProperty({ description: 'React Flow nodes array' })
  @IsArray()
  nodes: any[];

  @ApiPropertyOptional({ description: 'React Flow edges array' })
  @IsOptional()
  @IsArray()
  edges?: any[];

  @ApiPropertyOptional({ description: 'FAQ and article content' })
  @IsOptional()
  questions?: any;

  @ApiPropertyOptional({ description: 'Related roadmap slugs' })
  @IsOptional()
  @IsArray()
  relatedRoadmaps?: string[];

  @ApiPropertyOptional({ description: 'AI course suggestions' })
  @IsOptional()
  @IsArray()
  aiCourses?: string[];

  @ApiPropertyOptional({ description: 'SEO metadata' })
  @IsOptional()
  @IsObject()
  seo?: any;

  @ApiPropertyOptional({ description: 'Publication status', default: false })
  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;
}
