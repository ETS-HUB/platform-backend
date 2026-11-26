import { IsString, MinLength, MaxLength } from 'class-validator';

export class GeneralChatDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  message: string;
}
