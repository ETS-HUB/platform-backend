import { IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class GenerateLessonDto {
  @ApiProperty({
    example: 'module-1',
    description: 'Module ID from the course content',
  })
  @IsString()
  moduleId: string;

  @ApiProperty({
    example: 'lesson-1',
    description: 'Lesson ID from the module',
  })
  @IsString()
  lessonId: string;
}
