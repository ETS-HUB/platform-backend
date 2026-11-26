import {
  IsEnum,
  IsString,
  IsInt,
  IsOptional,
  MinLength,
  MaxLength,
  Min,
  Max,
} from 'class-validator';

export class GenerateContentDto {
  // Accepts 'contentType' (backend standard) OR 'type' (frontend shorthand)
  // Controller normalises before validation — see ai.controller.ts generate()
  @IsOptional()
  @IsEnum(['ROADMAP', 'COURSE', 'GUIDE', 'QUIZ'])
  contentType?: 'ROADMAP' | 'COURSE' | 'GUIDE' | 'QUIZ';

  // Accepts 'type' as alias for contentType
  @IsOptional()
  @IsString()
  type?: string;

  // Accepts 'topic' (backend standard) OR 'prompt' (frontend shorthand)
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  topic?: string;

  // Accepts 'prompt' as alias for topic
  @IsOptional()
  @IsString()
  prompt?: string;

  // Frontend may send these; ignore them
  @IsOptional()
  @IsString()
  level?: string;

  @IsOptional()
  @IsString()
  targetAudience?: string;

  @IsOptional()
  @IsString()
  difficultyLevel?: string;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(50)
  questionCount?: number;
}
