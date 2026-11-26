import {
  IsUUID,
  IsString,
  MinLength,
  MaxLength,
  IsOptional,
  IsArray,
} from 'class-validator';

export class ChatMessageDto {
  @IsUUID()
  contentId: string;

  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  message: string;

  // Allow messages array for compatibility but ignore it
  @IsOptional()
  @IsArray()
  messages?: any[];
}
