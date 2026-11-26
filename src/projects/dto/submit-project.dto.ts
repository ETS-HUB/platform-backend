import { IsUrl } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class SubmitProjectDto {
  @ApiProperty({ example: 'https://github.com/user/my-todo-app' })
  @IsUrl()
  solutionUrl: string;
}
