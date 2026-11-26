import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../prisma/prisma.module';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { AiGeneratorService } from './ai-generator.service';
import { AiChatService } from './ai-chat.service';
import { AiContentFilterService } from './ai-content-filter.service';
import { AiUsageService } from './ai-usage.service';
import { AiCostService } from './ai-cost.service';
import { OpenAIProvider } from './openai.provider';
import { RoadmapLayoutTransformer } from './roadmap-layout-transformer.service';
import { RoadmapLinker } from './roadmap-linker.service';

@Module({
  imports: [ConfigModule, PrismaModule],
  controllers: [AiController],
  providers: [
    OpenAIProvider,
    AiCostService,
    AiUsageService,
    AiContentFilterService,
    RoadmapLayoutTransformer,
    RoadmapLinker,
    AiGeneratorService,
    AiChatService,
    AiService,
  ],
  exports: [AiService],
})
export class AiModule {}
