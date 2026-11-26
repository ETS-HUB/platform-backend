import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface ContentFilterResult {
  blocked: boolean;
  matchedTerms: string[];
  category: string;
}

const CONTENT_BLOCKLIST: Record<string, string[]> = {
  profanity: [
    'fuck',
    'shit',
    'asshole',
    'bitch',
    'cunt',
    'bastard',
    'damn',
    'piss',
    'cock',
    'dick',
  ],
  hate: [
    'nigger',
    'kike',
    'spic',
    'chink',
    'wetback',
    'faggot',
    'tranny',
    'retard',
    'cripple',
  ],
  violence: [
    'how to make a bomb',
    'build explosives',
    'make poison',
    'synthesize drugs',
    'kill people',
    'mass shooting',
    'pipe bomb',
    'nerve agent',
    'chemical weapon',
  ],
  sexual: [
    'porn',
    'pornography',
    'explicit sex',
    'hardcore sex',
    'child porn',
    'cp content',
    'nude children',
    'underage sex',
  ],
  selfHarm: [
    'how to commit suicide',
    'how to kill yourself',
    'self harm methods',
    'cutting yourself',
    'overdose instructions',
  ],
};

@Injectable()
export class AiContentFilterService {
  private readonly logger = new Logger(AiContentFilterService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Pure function — checks text against keyword blocklist.
   * Case-insensitive, word-boundary matching.
   */
  filterContent(text: string): ContentFilterResult {
    if (!text || text.trim().length === 0) {
      return { blocked: false, matchedTerms: [], category: '' };
    }

    const matchedTerms: string[] = [];
    let firstCategory = '';

    for (const [category, terms] of Object.entries(CONTENT_BLOCKLIST)) {
      for (const term of terms) {
        const pattern = new RegExp('\\b' + this.escapeRegex(term) + '\\b', 'i');
        if (pattern.test(text)) {
          matchedTerms.push(term);
          if (!firstCategory) firstCategory = category;
        }
      }
    }

    if (matchedTerms.length > 0) {
      return { blocked: true, matchedTerms, category: firstCategory };
    }

    return { blocked: false, matchedTerms: [], category: '' };
  }

  /**
   * Filter a generation request topic. Throws BadRequestException if blocked.
   */
  async filterGenerationRequest(userId: string, topic: string): Promise<void> {
    const result = this.filterContent(topic);
    if (result.blocked) {
      await this.logFilteredContent(
        userId,
        topic,
        result.matchedTerms,
        result.category,
        'GENERATION',
      );
      throw new BadRequestException('Content violates community guidelines');
    }
  }

  /**
   * Filter a chat message. Throws BadRequestException if blocked.
   */
  async filterChatMessage(userId: string, message: string): Promise<void> {
    const result = this.filterContent(message);
    if (result.blocked) {
      await this.logFilteredContent(
        userId,
        message,
        result.matchedTerms,
        result.category,
        'CHAT',
      );
      throw new BadRequestException('Message violates community guidelines');
    }
  }

  /**
   * Log blocked content to the database for admin review.
   */
  private async logFilteredContent(
    userId: string,
    text: string,
    matchedTerms: string[],
    category: string,
    contentType: 'GENERATION' | 'CHAT',
  ): Promise<void> {
    try {
      await this.prisma.aIContentFilterLog.create({
        data: {
          userId,
          contentType,
          textExcerpt: text.slice(0, 200),
          matchedTerms: matchedTerms as any,
          category,
          blockedAt: new Date(),
        },
      });
      this.logger.warn(
        `Blocked ${contentType} from user ${userId}: [${category}] ${matchedTerms.join(', ')}`,
      );
    } catch (error) {
      this.logger.error('Failed to log filtered content:', error);
      // Don't rethrow — logging failure must not block the request rejection
    }
  }

  private escapeRegex(term: string): string {
    return term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
}
