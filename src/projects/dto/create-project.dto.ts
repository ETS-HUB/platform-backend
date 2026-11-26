import {
  IsString,
  IsEnum,
  IsArray,
  MinLength,
  MaxLength,
  ArrayMinSize,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { ProjectType, ProjectDifficulty } from '@prisma/client';

export class CreateProjectDto {
  @ApiProperty({ example: 'Build a Todo App' })
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title: string;

  @ApiProperty({ description: 'Markdown description of the project' })
  @IsString()
  @MinLength(10)
  description: string;

  @ApiProperty({ description: 'Markdown requirements for the project' })
  @IsString()
  @MinLength(10)
  requirements: string;

  @ApiProperty({
    type: [String],
    description: 'Ordered list of submission steps',
  })
  @IsArray()
  @IsString({ each: true })
  @ArrayMinSize(1)
  submissionSteps: string[];

  @ApiProperty({ enum: ProjectType })
  @IsEnum(ProjectType)
  projectType: ProjectType;

  @ApiProperty({ enum: ProjectDifficulty })
  @IsEnum(ProjectDifficulty)
  difficulty: ProjectDifficulty;

  @ApiProperty({ description: 'Roadmap UUID or slug' })
  @IsString()
  @MinLength(1)
  roadmapId: string;
}
