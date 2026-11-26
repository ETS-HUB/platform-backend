export interface TrackCostParams {
  userId: string;
  operationType: 'GENERATION' | 'CHAT';
  model: string;
  promptTokens: number;
  completionTokens: number;
}
