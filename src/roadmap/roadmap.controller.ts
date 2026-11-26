import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoadmapService } from './roadmap.service';
import { JwtAuthGuard, RolesGuard } from '../common/guards';
import { CurrentUser, Roles } from '../common/decorators';
import { Role, RoadmapNodeStatus } from '@prisma/client';
import {
  CreateNodeContentDto,
  UpdateNodeContentDto,
  ImportRoadmapDto,
  ImportNodeContentDto,
} from './dto';

@ApiTags('Roadmap')
@Controller('roadmap')
export class RoadmapController {
  constructor(private roadmapService: RoadmapService) {}

  // ============== PUBLIC ==============

  @Get()
  @ApiOperation({ summary: 'Get all published roadmaps (public)' })
  async getAllRoadmaps() {
    return this.roadmapService.getAllRoadmaps();
  }

  // ============== ADMIN ==============

  @Get('admin/all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get all roadmaps including unpublished (Admin)' })
  async getAllAdmin() {
    return this.roadmapService.getAllRoadmapsAdmin();
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create a new roadmap (Admin)' })
  async create(@Body() data: any) {
    return this.roadmapService.createRoadmap(data);
  }

  // ============== BULK IMPORT (Must come before :slug routes) ==============

  @Post('import/roadmap')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Import/update roadmap from JSON (Admin)',
    description:
      'Paste full roadmap JSON from roadmap.sh or custom source to create/update',
  })
  async importRoadmap(
    @Body(new ValidationPipe({ whitelist: false, forbidNonWhitelisted: false }))
    dto: any,
  ) {
    return this.roadmapService.importRoadmapFromJson(dto);
  }

  @Post('import/node-content')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Import/update single node content from JSON (Admin)',
    description: 'Paste node content JSON to create/update a single node',
  })
  async importNodeContent(
    @Body(new ValidationPipe({ whitelist: false, forbidNonWhitelisted: false }))
    dto: any,
  ) {
    return this.roadmapService.importNodeContentFromJson(dto);
  }

  @Post('import/node-contents/bulk')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Bulk import multiple node contents from JSON array (Admin)',
    description:
      'Paste array of node content JSON objects to import multiple at once',
  })
  async bulkImportNodeContents(
    @Body(new ValidationPipe({ whitelist: false, forbidNonWhitelisted: false }))
    items: any[],
  ) {
    return this.roadmapService.bulkImportNodeContents(items);
  }

  @Post('import/tree-mapping')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Import tree mapping from JSON (Admin)',
    description:
      'Import hierarchical tree structure with lesson packs and videos',
  })
  async importTreeMapping(
    @Body(new ValidationPipe({ whitelist: false, forbidNonWhitelisted: false }))
    body: {
      roadmapSlug: string;
      nodes: any[];
    },
  ) {
    return this.roadmapService.importTreeMapping(body.roadmapSlug, body.nodes);
  }

  @Post('sync/:slug')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Import/sync roadmap from roadmap.sh by slug (Admin)',
  })
  async syncFromRoadmapSh(@Param('slug') slug: string) {
    return this.roadmapService.syncFromRoadmapSh(slug);
  }

  @Post('sync/:slug/tree-mapping')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Sync tree mapping from roadmap.sh (Admin)',
    description: 'Fetch and import tree mapping from roadmap.sh API',
  })
  async syncTreeMapping(@Param('slug') slug: string) {
    return this.roadmapService.syncTreeMappingFromRoadmapSh(slug);
  }

  @Post('sync/:slug/node/:nodeId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Sync a single node content from roadmap.sh (Admin)',
  })
  async syncNodeContent(
    @Param('slug') slug: string,
    @Param('nodeId') nodeId: string,
  ) {
    return this.roadmapService.syncNodeContentFromRoadmapSh(slug, nodeId);
  }

  @Post('sync/:slug/nodes/all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Sync all node contents for a roadmap from roadmap.sh (Admin)',
  })
  async syncAllNodeContents(@Param('slug') slug: string) {
    return this.roadmapService.syncAllNodeContents(slug);
  }

  @Post('node-content')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create node content manually (Admin)' })
  async createNodeContent(@Body() dto: CreateNodeContentDto) {
    return this.roadmapService.createNodeContent(dto);
  }

  // ============== PUBLIC & PARAMETERIZED ROUTES (Must come after specific routes) ==============

  @Get(':slug')
  @ApiOperation({ summary: 'Get full roadmap data by slug (public)' })
  async getRoadmap(@Param('slug') slug: string) {
    return this.roadmapService.getRoadmapBySlug(slug);
  }

  @Get(':slug/node/:nodeId/content')
  @ApiOperation({ summary: 'Get detailed content for a specific roadmap node' })
  async getNodeContent(
    @Param('slug') slug: string,
    @Param('nodeId') nodeId: string,
  ) {
    return this.roadmapService.getNodeContent(slug, nodeId);
  }

  @Get(':slug/node-contents/all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get all node contents for a roadmap (Admin)' })
  async getAllNodeContents(@Param('slug') slug: string) {
    return this.roadmapService.getAllNodeContentsForRoadmap(slug);
  }

  // ============== AUTHENTICATED ==============

  @Get(':slug/my-progress')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Get roadmap with current user node progress overlaid',
  })
  async getRoadmapWithProgress(
    @CurrentUser('id') userId: string,
    @Param('slug') slug: string,
  ) {
    return this.roadmapService.getRoadmapWithProgress(slug, userId);
  }

  @Post(':slug/:nodeId/status')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark a roadmap node as done/in-progress/skip' })
  async setNodeStatus(
    @CurrentUser('id') userId: string,
    @Param('slug') slug: string,
    @Param('nodeId') nodeId: string,
    @Body('status') status: RoadmapNodeStatus,
  ) {
    return this.roadmapService.setNodeStatus(userId, slug, nodeId, status);
  }

  @Delete(':slug/:nodeId/status')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Remove a node status (unmark)' })
  async removeNodeStatus(
    @CurrentUser('id') userId: string,
    @Param('slug') slug: string,
    @Param('nodeId') nodeId: string,
  ) {
    return this.roadmapService.removeNodeStatus(userId, slug, nodeId);
  }

  @Delete(':slug/progress/clear')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Clear all progress on a roadmap' })
  async clearProgress(
    @CurrentUser('id') userId: string,
    @Param('slug') slug: string,
  ) {
    return this.roadmapService.clearRoadmapProgress(userId, slug);
  }

  @Patch(':slug')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update a roadmap (Admin)' })
  async update(@Param('slug') slug: string, @Body() data: any) {
    return this.roadmapService.updateRoadmap(slug, data);
  }

  @Delete(':slug')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete a roadmap (Admin)' })
  async delete(@Param('slug') slug: string) {
    return this.roadmapService.deleteRoadmap(slug);
  }

  @Patch(':slug/node/:nodeId/content')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update node content manually (Admin)' })
  async updateNodeContent(
    @Param('slug') slug: string,
    @Param('nodeId') nodeId: string,
    @Body() dto: UpdateNodeContentDto,
  ) {
    return this.roadmapService.updateNodeContent(slug, nodeId, dto);
  }

  @Delete(':slug/node/:nodeId/content')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete node content (Admin)' })
  async deleteNodeContent(
    @Param('slug') slug: string,
    @Param('nodeId') nodeId: string,
  ) {
    return this.roadmapService.deleteNodeContent(slug, nodeId);
  }
}
