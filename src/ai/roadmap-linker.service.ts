import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type {
  ReactFlowNode,
  ReactFlowEdge,
} from './roadmap-layout-transformer.service';

export interface RelatedRoadmapEntry {
  id: string;
  title: string;
  url: string; // internal platform URL
  source: 'admin' | 'community' | 'suggested';
}

const RELATED_ROADMAP_MAX = 8;
const BUTTON_HEIGHT = 49;
const BUTTON_WIDTH = 220;
const BUTTON_X_START = -300;
const BUTTON_X_STEP = 240;
const Z_INDEX = 999;

// Admin-created roadmaps use blue, community roadmaps use purple, AI-suggested use teal
const BUTTON_COLORS: Record<string, string> = {
  admin: '#2a79e4',
  community: '#7C3AED',
  suggested: '#0F766E',
};

@Injectable()
export class RoadmapLinker {
  private readonly logger = new Logger(RoadmapLinker.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Find related roadmaps from two sources, merged with AI-suggested topics:
   * 1. Roadmap table (admin-created)
   * 2. AIGeneratedContent table (public user roadmaps)
   * 3. AI-suggested relatedTopics (fallback — always produces results)
   */
  async findRelatedRoadmaps(
    keywords: string[],
    currentContentId?: string,
    aiSuggestedTopics?: string[],
  ): Promise<RelatedRoadmapEntry[]> {
    if (!keywords || keywords.length === 0) {
      // Fall back to AI suggestions only
      return this.buildAiSuggestedEntries(aiSuggestedTopics ?? []);
    }

    try {
      const results: RelatedRoadmapEntry[] = [];
      const seen = new Set<string>();

      // ── Source 1: Admin-created Roadmap table ──────────────────────────
      for (const keyword of keywords) {
        if (results.length >= RELATED_ROADMAP_MAX) break;
        const adminRoadmaps = await this.prisma.roadmap.findMany({
          where: {
            isPublished: true,
            OR: [
              { title: { contains: keyword, mode: 'insensitive' } },
              { slug: { contains: keyword, mode: 'insensitive' } },
            ],
          },
          select: { id: true, slug: true, title: true },
          take: 3,
        });
        for (const r of adminRoadmaps) {
          const key = `roadmap:${r.id}`;
          if (!seen.has(key) && results.length < RELATED_ROADMAP_MAX) {
            seen.add(key);
            results.push({
              id: r.id,
              title: r.title,
              url: `/roadmaps/${r.slug}`,
              source: 'admin',
            });
          }
        }
      }

      // ── Source 2: Public AI-generated roadmaps ─────────────────────────
      for (const keyword of keywords) {
        if (results.length >= RELATED_ROADMAP_MAX) break;
        const aiRoadmaps = await this.prisma.aIGeneratedContent.findMany({
          where: {
            isPublic: true,
            contentType: 'ROADMAP',
            ...(currentContentId ? { id: { not: currentContentId } } : {}),
            OR: [
              { title: { contains: keyword, mode: 'insensitive' } },
              { description: { contains: keyword, mode: 'insensitive' } },
            ],
          },
          select: { id: true, title: true },
          orderBy: { viewCount: 'desc' },
          take: 3,
        });
        for (const r of aiRoadmaps) {
          const key = `ai:${r.id}`;
          if (!seen.has(key) && results.length < RELATED_ROADMAP_MAX) {
            seen.add(key);
            results.push({
              id: r.id,
              title: r.title,
              url: `/ai/roadmap/${r.id}`,
              source: 'community',
            });
          }
        }
      }

      // ── Source 3: AI-suggested topics (fill remaining slots) ───────────
      // These always work — no DB dependency. Link to generate or search.
      if (aiSuggestedTopics && aiSuggestedTopics.length > 0) {
        const aiEntries = this.buildAiSuggestedEntries(aiSuggestedTopics, seen);
        for (const entry of aiEntries) {
          if (results.length >= RELATED_ROADMAP_MAX) break;
          results.push(entry);
        }
      }

      this.logger.log(
        `Found ${results.length} related roadmaps (${results.filter((r) => r.source === 'admin').length} admin, ${results.filter((r) => r.source === 'community').length} community, ${results.filter((r) => r.source === 'suggested').length} suggested)`,
      );
      return results;
    } catch (error) {
      this.logger.error('Failed to query related roadmaps:', error);
      // Graceful degradation: return AI suggestions only
      return this.buildAiSuggestedEntries(aiSuggestedTopics ?? []);
    }
  }

  /**
   * Build entries from AI-suggested topic names.
   * Links to community search or roadmap generation page.
   */
  private buildAiSuggestedEntries(
    topics: string[],
    seen?: Set<string>,
  ): RelatedRoadmapEntry[] {
    return topics
      .filter((t) => {
        const key = `suggested:${t.toLowerCase()}`;
        if (seen?.has(key)) return false;
        seen?.add(key);
        return true;
      })
      .slice(0, RELATED_ROADMAP_MAX)
      .map((title) => ({
        id: `suggested-${title.toLowerCase().replace(/\s+/g, '-')}`,
        title,
        // Link to community search first; frontend can fall back to generate
        url: `/ai/community?search=${encodeURIComponent(title)}&generate=true`,
        source: 'suggested' as const,
      }));
  }

  /**
   * Create button nodes and a linksgroup node from related roadmap entries.
   * Admin roadmaps shown in blue, community roadmaps in purple.
   */
  createRelatedNodes(
    related: RelatedRoadmapEntry[],
    startY: number,
  ): { nodes: ReactFlowNode[]; edges: ReactFlowEdge[] } {
    if (!related || related.length === 0) {
      return { nodes: [], edges: [] };
    }

    const nodes: ReactFlowNode[] = [];

    // Individual button nodes (up to 4)
    const buttonEntries = related.slice(0, 4);
    for (let i = 0; i < buttonEntries.length; i++) {
      const entry = buttonEntries[i];
      const bgColor = BUTTON_COLORS[entry.source] ?? '#2a79e4';

      const buttonNode: ReactFlowNode = {
        id: crypto.randomUUID(),
        type: 'button',
        position: {
          x: BUTTON_X_START + i * BUTTON_X_STEP,
          y: startY + 60,
        },
        data: {
          label: entry.title,
          href: entry.url,
          style: { fontSize: 17 },
          backgroundColor: bgColor,
          borderColor: bgColor,
        },
        width: BUTTON_WIDTH,
        height: BUTTON_HEIGHT,
        zIndex: Z_INDEX,
        measured: { width: BUTTON_WIDTH, height: BUTTON_HEIGHT },
        selected: false,
        dragging: false,
        focusable: true,
        selectable: true,
        resizing: false,
      };
      nodes.push(buttonNode);
    }

    // Linksgroup node with all entries
    const linksgroupNode: ReactFlowNode = {
      id: crypto.randomUUID(),
      type: 'linksgroup',
      position: {
        x: BUTTON_X_START - 10,
        y: startY + 130,
      },
      data: {
        label: 'Related Roadmaps',
        links: related.map((r) => ({
          id: r.id,
          label: `${r.title}${r.source === 'community' ? ' ↗' : ''}`,
          url: r.url,
        })),
      },
      width: 270,
      height: 50 + related.length * 30,
      zIndex: Z_INDEX,
      measured: { width: 270, height: 50 + related.length * 30 },
      selected: false,
      dragging: false,
      focusable: true,
      selectable: true,
      resizing: false,
    };
    nodes.push(linksgroupNode);

    return { nodes, edges: [] };
  }
}
