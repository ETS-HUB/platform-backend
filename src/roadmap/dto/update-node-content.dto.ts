import { PartialType } from '@nestjs/swagger';
import { CreateNodeContentDto } from './create-node-content.dto';
import { OmitType } from '@nestjs/swagger';

export class UpdateNodeContentDto extends PartialType(
  OmitType(CreateNodeContentDto, ['roadmapSlug', 'nodeId'] as const),
) {}
