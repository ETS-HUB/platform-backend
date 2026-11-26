import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { RoadmapController } from './roadmap.controller';
import { RoadmapService } from './roadmap.service';
import { PrismaModule } from '../prisma/prisma.module';
import { OpenAIProvider } from '../ai/openai.provider';

@Module({
  imports: [PrismaModule, ConfigModule],
  controllers: [RoadmapController],
  providers: [RoadmapService, OpenAIProvider],
  exports: [RoadmapService],
})
export class RoadmapModule {}
