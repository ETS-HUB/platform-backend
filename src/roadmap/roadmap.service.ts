import {
  Injectable,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import axios from 'axios';
import { PrismaService } from '../prisma/prisma.service';
import { OpenAIProvider } from '../ai/openai.provider';
import { ConfigService } from '@nestjs/config';
import { RoadmapNodeStatus, Prisma } from '@prisma/client';

@Injectable()
export class RoadmapService {
  private readonly logger = new Logger(RoadmapService.name);

  constructor(
    private prisma: PrismaService,
    private openAIProvider: OpenAIProvider,
    private configService: ConfigService,
  ) {}

  // ============== PUBLIC ==============

  async getAllRoadmaps() {
    return this.prisma.roadmap.findMany({
      where: { isPublished: true },
      select: {
        id: true,
        slug: true,
        title: true,
        description: true,
        type: true,
        relatedRoadmaps: true,
        aiCourses: true,
        seo: true,
        createdAt: true,
      },
      orderBy: { title: 'asc' },
    });
  }

  async getRoadmapBySlug(slug: string) {
    const roadmap = await this.prisma.roadmap.findUnique({
      where: { slug },
      select: {
        id: true,
        slug: true,
        title: true,
        description: true,
        type: true,
        nodes: true,
        edges: true,
        questions: true,
        relatedRoadmaps: true,
        aiCourses: true,
        seo: true,
        isPublished: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!roadmap) throw new NotFoundException('Roadmap not found');
    return roadmap;
  }

  async getRoadmapWithProgress(slug: string, userId: string) {
    const roadmap = await this.getRoadmapBySlug(slug);

    const progress = await this.prisma.roadmapProgress.findMany({
      where: { userId, roadmapId: roadmap.id },
      select: { nodeId: true, status: true, updatedAt: true },
    });

    const progressMap = Object.fromEntries(
      progress.map((p) => [
        p.nodeId,
        { status: p.status, updatedAt: p.updatedAt },
      ]),
    );

    // Count stats
    const doneCount = progress.filter((p) => p.status === 'DONE').length;
    const inProgressCount = progress.filter(
      (p) => p.status === 'IN_PROGRESS',
    ).length;
    const skipCount = progress.filter((p) => p.status === 'SKIP').length;

    // Count total interactive nodes (topic + subtopic only)
    const nodes = roadmap.nodes as any[];
    const interactiveNodes = nodes.filter(
      (n) => n.type === 'topic' || n.type === 'subtopic',
    ).length;

    return {
      ...roadmap,
      progress: progressMap,
      stats: {
        totalNodes: interactiveNodes,
        done: doneCount,
        inProgress: inProgressCount,
        skipped: skipCount,
        percentage:
          interactiveNodes > 0
            ? Math.round((doneCount / interactiveNodes) * 100)
            : 0,
      },
    };
  }

  // ============== USER PROGRESS ==============

  async setNodeStatus(
    userId: string,
    slug: string,
    nodeId: string,
    status: RoadmapNodeStatus,
  ) {
    const roadmap = await this.prisma.roadmap.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (!roadmap) throw new NotFoundException('Roadmap not found');

    return this.prisma.roadmapProgress.upsert({
      where: {
        userId_roadmapId_nodeId: {
          userId,
          roadmapId: roadmap.id,
          nodeId,
        },
      },
      update: { status },
      create: {
        userId,
        roadmapId: roadmap.id,
        nodeId,
        status,
      },
    });
  }

  async removeNodeStatus(userId: string, slug: string, nodeId: string) {
    const roadmap = await this.prisma.roadmap.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (!roadmap) throw new NotFoundException('Roadmap not found');

    await this.prisma.roadmapProgress.deleteMany({
      where: { userId, roadmapId: roadmap.id, nodeId },
    });

    return { message: 'Node status removed' };
  }

  async clearRoadmapProgress(userId: string, slug: string) {
    const roadmap = await this.prisma.roadmap.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (!roadmap) throw new NotFoundException('Roadmap not found');

    await this.prisma.roadmapProgress.deleteMany({
      where: { userId, roadmapId: roadmap.id },
    });

    return { message: 'Progress cleared' };
  }

  // ============== ADMIN ==============

  async createRoadmap(data: {
    slug: string;
    title: string;
    description?: string;
    type?: string;
    nodes: any[];
    edges: any[];
    questions?: any;
    relatedRoadmaps?: string[];
    aiCourses?: string[];
    seo?: any;
    isPublished?: boolean;
  }) {
    const existing = await this.prisma.roadmap.findUnique({
      where: { slug: data.slug },
    });
    if (existing) throw new ConflictException('Roadmap slug already exists');

    return this.prisma.roadmap.create({
      data: {
        ...data,
        nodes: data.nodes || [],
        edges: data.edges || [],
      },
    });
  }

  async updateRoadmap(slug: string, data: any) {
    const roadmap = await this.prisma.roadmap.findUnique({ where: { slug } });
    if (!roadmap) throw new NotFoundException('Roadmap not found');

    return this.prisma.roadmap.update({ where: { slug }, data });
  }

  async deleteRoadmap(slug: string) {
    const roadmap = await this.prisma.roadmap.findUnique({ where: { slug } });
    if (!roadmap) throw new NotFoundException('Roadmap not found');

    await this.prisma.roadmap.delete({ where: { slug } });
    return { message: 'Roadmap deleted' };
  }

  async getAllRoadmapsAdmin() {
    return this.prisma.roadmap.findMany({
      select: {
        id: true,
        slug: true,
        title: true,
        type: true,
        isPublished: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { nodeStatuses: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ============== SYNC FROM ROADMAP.SH ==============

  async syncFromRoadmapSh(slug: string) {
    const url = `https://roadmap.sh/${slug}.json`;

    let data: any;
    try {
      const response = await axios.get(url, {
        timeout: 10000,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
        validateStatus: () => true, // Accept any status code without throwing
      });

      if (response.status !== 200) {
        throw new NotFoundException(
          `Roadmap not found on roadmap.sh (HTTP ${response.status}): ${url}`,
        );
      }

      data = response.data;
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      const errorMsg = error.response
        ? `HTTP ${error.response.status}: ${error.response.statusText}`
        : error.message || 'Unknown error';
      throw new NotFoundException(
        `Could not fetch roadmap from roadmap.sh: ${url}. ${errorMsg}`,
      );
    }

    const payload = {
      slug: data.slug || slug,
      title:
        typeof data.title === 'object'
          ? data.title.page || data.title.card
          : data.title || slug,
      description: data.description || null,
      type: data.type || 'role',
      nodes: data.nodes || [],
      edges: data.edges || [],
      questions: data.questions || null,
      relatedRoadmaps: data.relatedRoadmaps || [],
      aiCourses: data.aiCourses || [],
      seo: data.seo || null,
      isPublished: false, // admin reviews before publishing
    };

    const existing = await this.prisma.roadmap.findUnique({
      where: { slug: payload.slug },
    });

    if (existing) {
      return this.prisma.roadmap.update({
        where: { slug: payload.slug },
        data: payload,
      });
    }

    return this.prisma.roadmap.create({ data: payload });
  }

  // ============== NODE CONTENT ==============

  async getNodeContent(slug: string, nodeId: string) {
    // Accept both slug and UUID for the roadmap identifier
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        slug,
      );
    const roadmap = await this.prisma.roadmap.findUnique({
      where: isUuid ? { id: slug } : { slug },
      select: { id: true, title: true, nodes: true },
    });
    if (!roadmap) throw new NotFoundException('Roadmap not found');

    const existing = await this.prisma.roadmapNodeContent.findUnique({
      where: { roadmapId_nodeId: { roadmapId: roadmap.id, nodeId } },
    });

    // Return cached content if it exists and has actual content
    if (existing && existing.description) return existing;

    // Delete empty cached record so we can regenerate
    if (existing && !existing.description) {
      await this.prisma.roadmapNodeContent.delete({
        where: { roadmapId_nodeId: { roadmapId: roadmap.id, nodeId } },
      });
    }

    // Find the node label from the roadmap nodes array
    const nodes = roadmap.nodes as any[];
    const node = nodes.find((n: any) => n.id === nodeId);
    const nodeLabel = node?.data?.label || nodeId;

    // Generate AI content (max 150 words)
    this.logger.log(
      `Generating AI content for node "${nodeLabel}" in roadmap "${roadmap.title}"`,
    );

    let description: string;
    try {
      const response = await this.openAIProvider.completion({
        messages: [
          {
            role: 'system',
            content:
              'You are a concise technical educator. Write clear, accurate explanations in plain English. Maximum 150 words.',
          },
          {
            role: 'user',
            content: `Write a concise explanation of "${nodeLabel}" in the context of "${roadmap.title}". Cover what it is, why it matters, and one practical tip. Maximum 150 words. Use markdown formatting with a brief intro paragraph and 2-3 bullet points.`,
          },
        ],
        model: 'tencent/hy4-flash', // hardcoded for reliability — node content needs short, reliable output
        temperature: 0.5,
        maxTokens: 400,
      });
      description = response.content.trim();
      this.logger.log(
        `Generated ${description.length} chars for node "${nodeLabel}". Raw preview: "${response.content.slice(0, 150)}"`,
      );
      // Strip <think> tags that some models (e.g. NVIDIA Nemotron) emit
      if (description.includes('<think>')) {
        description = description
          .replace(/<think>[\s\S]*?<\/think>/g, '')
          .trim();
      }
      if (!description) {
        description = `# ${nodeLabel}\n\nContent is being generated for this topic.`;
      }
    } catch (error) {
      this.logger.error(
        `Failed to generate node content for ${nodeId}:`,
        error,
      );
      description = `# ${nodeLabel}\n\nContent for this topic is being prepared.`;
    }

    // Save to DB (cached for future requests)
    return this.prisma.roadmapNodeContent.create({
      data: {
        roadmapId: roadmap.id,
        nodeId,
        description,
        resources: Prisma.JsonNull,
        lessonPacks: Prisma.JsonNull,
        videos: Prisma.JsonNull,
        paidResources: Prisma.JsonNull,
        contributionUrl: null,
      },
    });
  }

  async syncNodeContentFromRoadmapSh(slug: string, nodeId: string) {
    // First, find the roadmap
    const roadmap = await this.prisma.roadmap.findUnique({
      where: { slug },
      select: { id: true, nodes: true },
    });
    if (!roadmap) throw new NotFoundException('Roadmap not found');

    // Extract the node from the roadmap to find its full identifier
    const nodes = roadmap.nodes as any[];
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) throw new NotFoundException('Node not found in roadmap');

    // Construct the URL using the node's full identifier if available
    // Format: https://roadmap.sh/{slug}/{nodeId}@{fullIdentifier}.json
    let url: string;
    if (node.data?.identifier) {
      url = `https://roadmap.sh/${slug}/${nodeId}@${node.data.identifier}.json`;
    } else {
      // Fallback to just nodeId if no identifier
      url = `https://roadmap.sh/${slug}/${nodeId}.json`;
    }

    let data: any;
    try {
      const response = await axios.get(url, {
        timeout: 10000,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
        validateStatus: () => true,
      });

      if (response.status !== 200) {
        throw new NotFoundException(
          `Node content not found on roadmap.sh (HTTP ${response.status}): ${url}`,
        );
      }

      data = response.data;
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      const errorMsg = error.response
        ? `HTTP ${error.response.status}: ${error.response.statusText}`
        : error.message || 'Unknown error';
      throw new NotFoundException(
        `Could not fetch node content from roadmap.sh: ${url}. ${errorMsg}`,
      );
    }

    const payload = {
      roadmapId: roadmap.id,
      nodeId,
      description: data.description || null,
      resources: data.resources ? data.resources : Prisma.JsonNull,
      lessonPacks: data.lessonPacks ? data.lessonPacks : Prisma.JsonNull,
      videos: data.videos ? data.videos : Prisma.JsonNull,
      paidResources: data.paidResources ? data.paidResources : Prisma.JsonNull,
      contributionUrl: data.contribution || null,
    };

    // Upsert the node content
    return this.prisma.roadmapNodeContent.upsert({
      where: {
        roadmapId_nodeId: {
          roadmapId: roadmap.id,
          nodeId,
        },
      },
      update: payload,
      create: payload,
    });
  }

  async syncAllNodeContents(slug: string) {
    const roadmap = await this.prisma.roadmap.findUnique({
      where: { slug },
      select: { id: true, nodes: true },
    });
    if (!roadmap) throw new NotFoundException('Roadmap not found');

    const nodes = roadmap.nodes as any[];
    const results = {
      total: nodes.length,
      synced: 0,
      failed: 0,
      errors: [] as string[],
    };

    for (const node of nodes) {
      try {
        await this.syncNodeContentFromRoadmapSh(slug, node.id);
        results.synced++;
      } catch (error) {
        results.failed++;
        results.errors.push(`${node.id}: ${error.message}`);
      }
    }

    return results;
  }

  // ============== ADMIN NODE CONTENT MANAGEMENT ==============

  async createNodeContent(data: {
    roadmapSlug: string;
    nodeId: string;
    description?: string;
    resources?: any[];
    lessonPacks?: any[];
    videos?: any[];
    paidResources?: any[];
    contributionUrl?: string;
  }) {
    const roadmap = await this.prisma.roadmap.findUnique({
      where: { slug: data.roadmapSlug },
      select: { id: true },
    });
    if (!roadmap) throw new NotFoundException('Roadmap not found');

    // Check if content already exists
    const existing = await this.prisma.roadmapNodeContent.findUnique({
      where: {
        roadmapId_nodeId: {
          roadmapId: roadmap.id,
          nodeId: data.nodeId,
        },
      },
    });

    if (existing) {
      throw new ConflictException('Node content already exists');
    }

    return this.prisma.roadmapNodeContent.create({
      data: {
        roadmapId: roadmap.id,
        nodeId: data.nodeId,
        description: data.description || null,
        resources: data.resources ? data.resources : Prisma.JsonNull,
        lessonPacks: data.lessonPacks ? data.lessonPacks : Prisma.JsonNull,
        videos: data.videos ? data.videos : Prisma.JsonNull,
        paidResources: data.paidResources
          ? data.paidResources
          : Prisma.JsonNull,
        contributionUrl: data.contributionUrl || null,
      },
    });
  }

  async updateNodeContent(
    slug: string,
    nodeId: string,
    data: {
      description?: string;
      resources?: any[];
      lessonPacks?: any[];
      videos?: any[];
      paidResources?: any[];
      contributionUrl?: string;
    },
  ) {
    const roadmap = await this.prisma.roadmap.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (!roadmap) throw new NotFoundException('Roadmap not found');

    const existing = await this.prisma.roadmapNodeContent.findUnique({
      where: {
        roadmapId_nodeId: {
          roadmapId: roadmap.id,
          nodeId,
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('Node content not found');
    }

    return this.prisma.roadmapNodeContent.update({
      where: {
        roadmapId_nodeId: {
          roadmapId: roadmap.id,
          nodeId,
        },
      },
      data: {
        description:
          data.description !== undefined ? data.description : undefined,
        resources:
          data.resources !== undefined
            ? data.resources || Prisma.JsonNull
            : undefined,
        lessonPacks:
          data.lessonPacks !== undefined
            ? data.lessonPacks || Prisma.JsonNull
            : undefined,
        videos:
          data.videos !== undefined
            ? data.videos || Prisma.JsonNull
            : undefined,
        paidResources:
          data.paidResources !== undefined
            ? data.paidResources || Prisma.JsonNull
            : undefined,
        contributionUrl:
          data.contributionUrl !== undefined ? data.contributionUrl : undefined,
      },
    });
  }

  async deleteNodeContent(slug: string, nodeId: string) {
    const roadmap = await this.prisma.roadmap.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (!roadmap) throw new NotFoundException('Roadmap not found');

    const existing = await this.prisma.roadmapNodeContent.findUnique({
      where: {
        roadmapId_nodeId: {
          roadmapId: roadmap.id,
          nodeId,
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('Node content not found');
    }

    await this.prisma.roadmapNodeContent.delete({
      where: {
        roadmapId_nodeId: {
          roadmapId: roadmap.id,
          nodeId,
        },
      },
    });

    return { message: 'Node content deleted' };
  }

  async getAllNodeContentsForRoadmap(slug: string) {
    const roadmap = await this.prisma.roadmap.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (!roadmap) throw new NotFoundException('Roadmap not found');

    return this.prisma.roadmapNodeContent.findMany({
      where: { roadmapId: roadmap.id },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ============== BULK IMPORT ==============

  async importRoadmapFromJson(data: any) {
    const payload = {
      slug: data.slug,
      title:
        typeof data.title === 'object'
          ? data.title.page || data.title.card
          : data.title || data.slug,
      description: data.description || null,
      type: data.type || 'role',
      nodes: data.nodes || [],
      edges: data.edges || [],
      questions: data.questions || Prisma.JsonNull,
      relatedRoadmaps: data.relatedRoadmaps || [],
      aiCourses: data.aiCourses || [],
      seo: data.seo || Prisma.JsonNull,
      isPublished: data.isPublished ?? false,
    };

    const existing = await this.prisma.roadmap.findUnique({
      where: { slug: payload.slug },
    });

    if (existing) {
      return this.prisma.roadmap.update({
        where: { slug: payload.slug },
        data: payload,
      });
    }

    return this.prisma.roadmap.create({ data: payload });
  }

  async importNodeContentFromJson(data: {
    roadmapSlug: string;
    nodeId: string;
    description?: string;
    resources?: any[];
    lessonPacks?: any[];
    videos?: any[];
    paidResources?: any[];
    contribution?: string;
  }) {
    const roadmap = await this.prisma.roadmap.findUnique({
      where: { slug: data.roadmapSlug },
      select: { id: true },
    });
    if (!roadmap) throw new NotFoundException('Roadmap not found');

    const payload = {
      roadmapId: roadmap.id,
      nodeId: data.nodeId,
      description: data.description || null,
      resources: data.resources ? data.resources : Prisma.JsonNull,
      lessonPacks: data.lessonPacks ? data.lessonPacks : Prisma.JsonNull,
      videos: data.videos ? data.videos : Prisma.JsonNull,
      paidResources: data.paidResources ? data.paidResources : Prisma.JsonNull,
      contributionUrl: data.contribution || null,
    };

    // Upsert: create if doesn't exist, update if it does
    return this.prisma.roadmapNodeContent.upsert({
      where: {
        roadmapId_nodeId: {
          roadmapId: roadmap.id,
          nodeId: data.nodeId,
        },
      },
      update: payload,
      create: payload,
    });
  }

  async bulkImportNodeContents(items: any[]) {
    const results = {
      total: items.length,
      imported: 0,
      failed: 0,
      errors: [] as string[],
    };

    for (const item of items) {
      try {
        await this.importNodeContentFromJson(item);
        results.imported++;
      } catch (error) {
        results.failed++;
        results.errors.push(`${item.nodeId}: ${error.message}`);
      }
    }

    return results;
  }

  // ============== TREE MAPPING IMPORT ==============

  async importTreeMapping(roadmapSlug: string, treeNodes: any[]) {
    const roadmap = await this.prisma.roadmap.findUnique({
      where: { slug: roadmapSlug },
      select: { id: true },
    });
    if (!roadmap) throw new NotFoundException('Roadmap not found');

    const results = {
      total: treeNodes.length,
      imported: 0,
      updated: 0,
      failed: 0,
      errors: [] as string[],
    };

    for (const node of treeNodes) {
      try {
        const existing = await this.prisma.roadmapNodeContent.findUnique({
          where: {
            roadmapId_nodeId: {
              roadmapId: roadmap.id,
              nodeId: node.nodeId,
            },
          },
        });

        // Merge tree mapping data with existing content
        const payload = {
          roadmapId: roadmap.id,
          nodeId: node.nodeId,
          description:
            existing?.description ||
            `# ${node.text}\n\nNode path: ${node.text}`,
          resources: existing?.resources || Prisma.JsonNull,
          lessonPacks:
            node.lessonPacks && node.lessonPacks.length > 0
              ? node.lessonPacks
              : existing?.lessonPacks || Prisma.JsonNull,
          videos:
            node.videos && node.videos.length > 0
              ? node.videos
              : existing?.videos || Prisma.JsonNull,
          paidResources: existing?.paidResources || Prisma.JsonNull,
          contributionUrl: existing?.contributionUrl || null,
        };

        const result = await this.prisma.roadmapNodeContent.upsert({
          where: {
            roadmapId_nodeId: {
              roadmapId: roadmap.id,
              nodeId: node.nodeId,
            },
          },
          update: payload,
          create: payload,
        });

        if (existing) {
          results.updated++;
        } else {
          results.imported++;
        }
      } catch (error) {
        results.failed++;
        results.errors.push(`${node.nodeId}: ${error.message}`);
      }
    }

    return results;
  }

  async syncTreeMappingFromRoadmapSh(slug: string) {
    const url = `https://roadmap.sh/api/v1-roadmap-tree-mapping/${slug}`;

    let data: any[];
    try {
      const response = await axios.get(url, {
        timeout: 10000,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
        validateStatus: () => true,
      });

      if (response.status !== 200) {
        throw new NotFoundException(
          `Tree mapping not found on roadmap.sh (HTTP ${response.status}): ${url}`,
        );
      }

      data = response.data;
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      const errorMsg = error.response
        ? `HTTP ${error.response.status}: ${error.response.statusText}`
        : error.message || 'Unknown error';
      throw new NotFoundException(
        `Could not fetch tree mapping from roadmap.sh: ${url}. ${errorMsg}`,
      );
    }

    return this.importTreeMapping(slug, data);
  }
}
