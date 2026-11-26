import { Injectable } from '@nestjs/common';

// ============ Interfaces ============

export interface RoadmapSubtopic {
  id: string;
  label: string;
  legend: 'personal' | 'alternative';
  side: 'left' | 'right';
}

export interface RoadmapTopic {
  id: string;
  title: string;
  section?: string;
  subtopics: RoadmapSubtopic[];
  paragraph?: string;
}

export interface RoadmapAIContent {
  title: string;
  description: string;
  keywords: string[];
  relatedTopics?: string[]; // AI-suggested adjacent topics
  topics: RoadmapTopic[];
}

export interface ReactFlowNodeData {
  label: string;
  style?: Record<string, any>;
  legend?: {
    id: string;
    color: string;
    label: string;
    position: string;
  };
  href?: string;
  links?: Array<{ id: string; label: string; url: string }>;
  backgroundColor?: string;
  borderColor?: string;
  oldId?: string;
}

export interface ReactFlowNode {
  id: string;
  type:
    | 'title'
    | 'topic'
    | 'subtopic'
    | 'section'
    | 'vertical'
    | 'horizontal'
    | 'paragraph'
    | 'button'
    | 'linksgroup'
    | 'label';
  position: { x: number; y: number };
  data: ReactFlowNodeData;
  width?: number;
  height?: number;
  zIndex?: number;
  style?: Record<string, any>;
  selected?: boolean;
  dragging?: boolean;
  resizing?: boolean;
  focusable?: boolean;
  selectable?: boolean;
  measured?: { width: number; height: number };
}

export interface ReactFlowEdge {
  id: string;
  source: string;
  sourceHandle?: string;
  target: string;
  targetHandle?: string;
  data: { edgeStyle: 'solid' | 'dashed' };
  style: {
    strokeDasharray: string;
    strokeLinecap: string;
    strokeWidth: number;
    stroke: string;
  };
  selected?: boolean;
  focusable?: boolean;
  selectable?: boolean;
}

export interface ReactFlowRoadmap {
  nodes: ReactFlowNode[];
  edges: ReactFlowEdge[];
}

// ============ Layout Constants ============

const LAYOUT = {
  CENTER_X: -138,
  TITLE_Y: -100,
  FIRST_TOPIC_Y: 68,
  TOPIC_SPACING: 300,
  SUBTOPIC_SPACING: 53,
  LEFT_SUBTOPIC_X: -528,
  RIGHT_SUBTOPIC_X: 233,
  PARAGRAPH_X: -540,
  CONNECTOR_WIDTH: 20,
  CONNECTOR_HEIGHT: 85,
  SECTION_PADDING: 20,
  TITLE_WIDTH: 166,
  TITLE_HEIGHT: 68,
  TOPIC_WIDTH: 240,
  TOPIC_HEIGHT: 49,
  SUBTOPIC_WIDTH: 240,
  SUBTOPIC_HEIGHT: 49,
  STROKE_COLOR: '#2B78E4',
  STROKE_WIDTH: 3.5,
  STROKE_SOLID: '0',
  STROKE_DASHED: '0.8 8',
  LEGEND_PERSONAL_COLOR: '#874efe',
  LEGEND_ALTERNATIVE_COLOR: '#4f7a28',
  LEGEND_PERSONAL_LABEL: 'Personal Recommendation',
  LEGEND_ALTERNATIVE_LABEL: 'Alternative Option',
  Z_INDEX: 999,
};

// ============ Service ============

@Injectable()
export class RoadmapLayoutTransformer {
  /**
   * Transform simplified AI content structure into full roadmap.sh React Flow format.
   */
  transform(aiContent: RoadmapAIContent): ReactFlowRoadmap {
    const nodes: ReactFlowNode[] = [];
    const edges: ReactFlowEdge[] = [];
    let currentY = LAYOUT.FIRST_TOPIC_Y;
    let prevTopicId: string | null = null;

    // 1. Title node at top center
    const titleNode = this.createTitleNode(aiContent.title);
    nodes.push(titleNode);

    // 2. Legend labels at top-left
    nodes.push(
      this.createLegendLabelNode(
        LAYOUT.LEGEND_PERSONAL_LABEL,
        LAYOUT.LEGEND_PERSONAL_COLOR,
        -550,
        -150,
      ),
    );
    nodes.push(
      this.createLegendLabelNode(
        LAYOUT.LEGEND_ALTERNATIVE_LABEL,
        LAYOUT.LEGEND_ALTERNATIVE_COLOR,
        -550,
        -100,
      ),
    );

    // 3. Process each topic
    for (const topic of aiContent.topics) {
      const topicNode = this.createTopicNode(
        topic.title,
        LAYOUT.CENTER_X,
        currentY,
      );
      nodes.push(topicNode);

      // Connect to title or previous topic (direct solid edge — no connector waypoints)
      if (prevTopicId === null) {
        edges.push(this.createSolidEdge(titleNode.id, topicNode.id));
      } else {
        // Add vertical connector node as a visual element only (no edges through it)
        const connectorY = currentY - 150;
        const vConnector = this.createVerticalConnector(
          LAYOUT.CENTER_X - 10,
          connectorY,
        );
        nodes.push(vConnector);
        // Connect directly: prevTopic → topicNode (bypasses the visual connector)
        edges.push(this.createSolidEdge(prevTopicId, topicNode.id));
      }

      // Optional paragraph — disabled (no paragraphs in current prompt)
      // if (topic.paragraph) { ... }

      // Subtopics — connect directly topic → subtopic (no connector waypoints)
      const totalSubs = topic.subtopics.length;
      for (let i = 0; i < totalSubs; i++) {
        const subtopic = topic.subtopics[i];
        const subX =
          subtopic.side === 'left'
            ? LAYOUT.LEFT_SUBTOPIC_X
            : LAYOUT.RIGHT_SUBTOPIC_X;
        const subY = currentY + (i - totalSubs / 2) * LAYOUT.SUBTOPIC_SPACING;

        const subtopicNode = this.createSubtopicNode(subtopic, subX, subY);
        nodes.push(subtopicNode);

        // Add horizontal connector as a visual node only (no edges through it)
        const hX =
          subtopic.side === 'left'
            ? LAYOUT.CENTER_X - (LAYOUT.CENTER_X - subX) / 2
            : LAYOUT.CENTER_X + (subX - LAYOUT.CENTER_X) / 2;
        const hWidth = Math.abs(subX - LAYOUT.CENTER_X) / 2;
        const hConnector = this.createHorizontalConnector(
          hX - hWidth / 2,
          subY,
          hWidth,
        );
        nodes.push(hConnector);

        // Direct dashed edge: topic → subtopic
        edges.push(this.createDashedEdge(topicNode.id, subtopicNode.id));
      }

      // Optional section rectangle grouping subtopics
      if (topic.section) {
        const sectionNode = this.createSectionNode(topic, currentY);
        nodes.push(sectionNode);
      }

      prevTopicId = topicNode.id;
      currentY +=
        LAYOUT.TOPIC_SPACING +
        topic.subtopics.length * LAYOUT.SUBTOPIC_SPACING * 0.5;
    }

    // 4. "Continue Learning" paragraph at bottom
    nodes.push(
      this.createParagraphNode(
        'Continue Learning with following relevant tracks',
        LAYOUT.CENTER_X - 200,
        currentY + 100,
      ),
    );

    return { nodes, edges };
  }

  private generateNodeId(): string {
    return crypto.randomUUID();
  }

  private createTitleNode(label: string): ReactFlowNode {
    return {
      id: this.generateNodeId(),
      type: 'title',
      position: { x: LAYOUT.CENTER_X, y: LAYOUT.TITLE_Y },
      data: {
        label,
        style: {
          fontSize: 28,
          justifyContent: 'flex-start',
          textAlign: 'center',
        },
      },
      width: LAYOUT.TITLE_WIDTH,
      height: LAYOUT.TITLE_HEIGHT,
      zIndex: LAYOUT.Z_INDEX,
      measured: { width: LAYOUT.TITLE_WIDTH, height: LAYOUT.TITLE_HEIGHT },
      selected: false,
      dragging: false,
      focusable: true,
      selectable: true,
    };
  }

  private createTopicNode(label: string, x: number, y: number): ReactFlowNode {
    return {
      id: this.generateNodeId(),
      type: 'topic',
      position: { x, y },
      data: {
        label,
        style: {
          fontSize: 17,
          justifyContent: 'flex-start',
          textAlign: 'center',
        },
      },
      width: LAYOUT.TOPIC_WIDTH,
      height: LAYOUT.TOPIC_HEIGHT,
      zIndex: LAYOUT.Z_INDEX,
      measured: { width: LAYOUT.TOPIC_WIDTH, height: LAYOUT.TOPIC_HEIGHT },
      selected: false,
      dragging: false,
      focusable: true,
      selectable: true,
      resizing: false,
    };
  }

  private createSubtopicNode(
    subtopic: RoadmapSubtopic,
    x: number,
    y: number,
  ): ReactFlowNode {
    const isPersonal = subtopic.legend === 'personal';
    return {
      id: this.generateNodeId(),
      type: 'subtopic',
      position: { x, y },
      data: {
        label: subtopic.label,
        style: {
          fontSize: 17,
          justifyContent: 'flex-start',
          textAlign: 'center',
        },
        legend: {
          id: this.generateNodeId(),
          color: isPersonal
            ? LAYOUT.LEGEND_PERSONAL_COLOR
            : LAYOUT.LEGEND_ALTERNATIVE_COLOR,
          label: isPersonal
            ? LAYOUT.LEGEND_PERSONAL_LABEL
            : LAYOUT.LEGEND_ALTERNATIVE_LABEL,
          position: subtopic.side === 'left' ? 'left-center' : 'right-center',
        },
      },
      width: LAYOUT.SUBTOPIC_WIDTH,
      height: LAYOUT.SUBTOPIC_HEIGHT,
      zIndex: LAYOUT.Z_INDEX,
      measured: {
        width: LAYOUT.SUBTOPIC_WIDTH,
        height: LAYOUT.SUBTOPIC_HEIGHT,
      },
      selected: false,
      dragging: false,
      focusable: true,
      selectable: true,
      resizing: false,
      style: { width: LAYOUT.SUBTOPIC_WIDTH, height: LAYOUT.SUBTOPIC_HEIGHT },
    };
  }

  private createParagraphNode(
    label: string,
    x: number,
    y: number,
  ): ReactFlowNode {
    return {
      id: this.generateNodeId(),
      type: 'paragraph',
      position: { x, y },
      data: {
        label,
        style: {
          fontSize: 17,
          borderColor: 'transparent',
          backgroundColor: 'transparent',
          color: '#000000',
          textAlign: 'left',
          justifyContent: 'flex-start',
          padding: 16,
        },
      },
      width: 316,
      height: 100,
      zIndex: LAYOUT.Z_INDEX,
      measured: { width: 316, height: 100 },
      selected: false,
      dragging: false,
      focusable: true,
      selectable: true,
      resizing: false,
    };
  }

  private createSectionNode(
    topic: RoadmapTopic,
    topicY: number,
  ): ReactFlowNode {
    const totalSubs = topic.subtopics.length;
    const sectionHeight =
      totalSubs * LAYOUT.SUBTOPIC_SPACING + LAYOUT.SECTION_PADDING * 2;
    const sectionY = topicY - sectionHeight / 2;

    // Determine x based on subtopic sides
    const hasLeft = topic.subtopics.some((s) => s.side === 'left');
    const sectionX = hasLeft
      ? LAYOUT.LEFT_SUBTOPIC_X - LAYOUT.SECTION_PADDING
      : LAYOUT.RIGHT_SUBTOPIC_X - LAYOUT.SECTION_PADDING;

    return {
      id: this.generateNodeId(),
      type: 'section',
      position: { x: sectionX, y: sectionY },
      data: {
        label: topic.section || '',
        style: {
          fontSize: 17,
          backgroundColor: '#ffffff',
          borderColor: '#000000',
        },
      },
      width: LAYOUT.SUBTOPIC_WIDTH + LAYOUT.SECTION_PADDING * 2,
      height: sectionHeight,
      zIndex: -999,
      measured: {
        width: LAYOUT.SUBTOPIC_WIDTH + LAYOUT.SECTION_PADDING * 2,
        height: sectionHeight,
      },
      selected: false,
      dragging: false,
      focusable: true,
      resizing: false,
    };
  }

  private createLegendLabelNode(
    label: string,
    color: string,
    x: number,
    y: number,
  ): ReactFlowNode {
    return {
      id: this.generateNodeId(),
      type: 'label',
      position: { x, y },
      data: {
        label,
        style: { fontSize: 14, color, justifyContent: 'flex-start' },
      },
      width: 220,
      height: 32,
      zIndex: LAYOUT.Z_INDEX,
      measured: { width: 220, height: 32 },
      selected: false,
      dragging: false,
      focusable: true,
      selectable: true,
    };
  }

  private createVerticalConnector(x: number, y: number): ReactFlowNode {
    return {
      id: this.generateNodeId(),
      type: 'vertical',
      position: { x, y },
      data: {
        label: 'vertical node',
        style: {
          strokeDasharray: LAYOUT.STROKE_DASHED,
          strokeLinecap: 'round',
          strokeWidth: LAYOUT.STROKE_WIDTH,
          stroke: LAYOUT.STROKE_COLOR,
        },
      },
      width: LAYOUT.CONNECTOR_WIDTH,
      height: LAYOUT.CONNECTOR_HEIGHT,
      zIndex: LAYOUT.Z_INDEX,
      measured: {
        width: LAYOUT.CONNECTOR_WIDTH,
        height: LAYOUT.CONNECTOR_HEIGHT,
      },
      selected: false,
      dragging: false,
      focusable: true,
      selectable: true,
      resizing: false,
    };
  }

  private createHorizontalConnector(
    x: number,
    y: number,
    width: number,
  ): ReactFlowNode {
    return {
      id: this.generateNodeId(),
      type: 'horizontal',
      position: { x, y },
      data: {
        label: 'horizontal node',
        style: {
          strokeDasharray: LAYOUT.STROKE_DASHED,
          strokeLinecap: 'round',
          strokeWidth: LAYOUT.STROKE_WIDTH,
          stroke: LAYOUT.STROKE_COLOR,
        },
      },
      width: Math.max(width, 20),
      height: LAYOUT.CONNECTOR_WIDTH,
      zIndex: LAYOUT.Z_INDEX,
      measured: { width: Math.max(width, 20), height: LAYOUT.CONNECTOR_WIDTH },
      selected: false,
      dragging: false,
      focusable: true,
      selectable: true,
      resizing: false,
    };
  }

  private createSolidEdge(source: string, target: string): ReactFlowEdge {
    return {
      id: this.generateNodeId(),
      source,
      target,
      data: { edgeStyle: 'solid' },
      style: {
        strokeDasharray: LAYOUT.STROKE_SOLID,
        strokeLinecap: 'round',
        strokeWidth: LAYOUT.STROKE_WIDTH,
        stroke: LAYOUT.STROKE_COLOR,
      },
      selected: false,
      focusable: true,
      selectable: true,
    };
  }

  private createDashedEdge(source: string, target: string): ReactFlowEdge {
    return {
      id: this.generateNodeId(),
      source,
      target,
      data: { edgeStyle: 'dashed' },
      style: {
        strokeDasharray: LAYOUT.STROKE_DASHED,
        strokeLinecap: 'round',
        strokeWidth: LAYOUT.STROKE_WIDTH,
        stroke: LAYOUT.STROKE_COLOR,
      },
      selected: false,
      focusable: true,
      selectable: true,
    };
  }
}
