import { IsBoolean, IsOptional } from 'class-validator';
import { Type } from 'class-transformer';
import { ContentFilterDto } from './content-filter.dto';

export class CommunityFilterDto extends ContentFilterDto {
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  excludeOwn?: boolean;
}
